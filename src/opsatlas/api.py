import hmac
import json
import logging
import random
import re
import time
import uuid
from collections import Counter, defaultdict
from contextlib import asynccontextmanager
from datetime import timedelta
from pathlib import Path
from typing import Annotated, Literal

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest
from pydantic import BaseModel, Field
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError

from opsatlas import pops, telemetry
from opsatlas.config import Settings, get_settings
from opsatlas.db import (
    Audit,
    Chunk,
    Contribution,
    Document,
    Outbox,
    QueryLog,
    connect,
    now,
)
from opsatlas.llm import answer
from opsatlas.retrieval import fold_question, index_document, profile, retrieve

EVAL_PATH = Path(__file__).resolve().parents[2] / "evals" / "retrieval.json"
STATION = r"^[a-z0-9_-]{0,40}$"


class DocumentInput(BaseModel):
    source: str = Field(min_length=1, max_length=200, pattern=r"^[\w./-]+$")
    title: str = Field(min_length=1, max_length=200)
    content: str = Field(min_length=1, max_length=100_000)


class Question(BaseModel):
    question: str = Field(min_length=3, max_length=2000)
    station: str = Field(default="", pattern=STATION)


class ContributionInput(BaseModel):
    kind: Literal["dica", "ocorrencia"]
    station: str = Field(min_length=1, pattern=STATION)
    text: str = Field(min_length=10, max_length=2000)
    author: str = Field(default="", max_length=80)


class Review(BaseModel):
    decision: Literal["aprovar", "recusar", "tratar"]
    reviewer: str = Field(min_length=2, max_length=80)
    note: str = Field(default="", max_length=1000)


def pop_card(doc: Document) -> dict:
    card = pops.structure(doc.content)
    meta = card.pop("meta")
    return {
        "document_id": doc.id,
        "source": doc.source,
        "code": meta.get("codigo", ""),
        "title": doc.title,
        "station": meta.get("estacao", ""),
        "kind": meta.get("tipo", ""),
        # The controlled revision printed on the POP; system_revision counts edits here.
        "revision": meta.get("revisao") or str(doc.revision),
        "system_revision": doc.revision,
        "approved_by": meta.get("aprovado_por", ""),
        "effective": meta.get("vigencia", ""),
        "ppe": [p.strip() for p in meta.get("epi", "").split(",") if p.strip()],
        "origin": meta.get("origem", "pop"),
        **card,
    }


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    engine, sessions = connect(settings.database_url)
    tracer = telemetry.configure(settings.otlp_endpoint)

    def content() -> dict:
        return pops.load_line(settings.content_dir)

    @asynccontextmanager
    async def lifespan(app):
        yield
        engine.dispose()

    app = FastAPI(title="OpsAtlas", version="0.2.0", lifespan=lifespan)
    app.state.sessions = sessions

    def identity(
        authorization: Annotated[str | None, Header()] = None,
        x_tenant: Annotated[str, Header()] = "demo",
    ) -> str:
        if settings.api_key and not hmac.compare_digest(
            authorization or "", f"Bearer {settings.api_key}"
        ):
            raise HTTPException(401, "Chave da API inválida")
        if not re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", x_tenant):
            raise HTTPException(400, "Espaço de documentos inválido")
        # One deployment key grants access to all tenant namespaces. It is not
        # tenant authorization; production requires user-to-tenant identity mapping.
        return x_tenant

    Tenant = Annotated[str, Depends(identity)]

    @app.middleware("http")
    async def observe(request: Request, call_next):
        request_id = str(uuid.uuid4())
        started = time.perf_counter()
        with tracer.start_as_current_span(f"{request.method} {request.url.path}"):
            response = await call_next(request)
        route = getattr(request.scope.get("route"), "path", "unmatched")
        duration = time.perf_counter() - started
        telemetry.requests.labels(request.method, route, response.status_code).inc()
        telemetry.latency.labels(route).observe(duration)
        response.headers["X-Request-ID"] = request_id
        logging.info(
            json.dumps(
                {
                    "event": "http_request",
                    "request_id": request_id,
                    "route": route,
                    "status": response.status_code,
                    "duration_ms": round(duration * 1000, 2),
                }
            )
        )
        return response

    @app.get("/health/live")
    def live():
        return {"status": "ok"}

    @app.get("/health/ready")
    def ready():
        try:
            with engine.connect() as connection:
                connection.execute(text("SELECT 1"))
        except Exception as error:
            raise HTTPException(503, "Banco de dados indisponível") from error
        return {"status": "ok"}

    @app.get("/metrics")
    def metrics():
        return Response(
            generate_latest(telemetry.registry), headers={"Content-Type": CONTENT_TYPE_LATEST}
        )

    def save_document(data: DocumentInput, tenant: str):
        meta, _ = pops.split_front_matter(data.content)
        with sessions.begin() as session:
            doc = session.scalar(
                select(Document)
                .where(
                    Document.tenant == tenant,
                    Document.source == data.source,
                )
                .with_for_update()
            )
            if doc and doc.content == data.content and doc.title == data.title:
                return {
                    "id": doc.id,
                    "status": doc.status,
                    "revision": doc.revision,
                    "unchanged": True,
                }
            if doc:
                doc.revision += 1
                doc.title, doc.content, doc.meta, doc.status, doc.updated_at = (
                    data.title,
                    data.content,
                    meta,
                    "queued",
                    now(),
                )
            else:
                doc = Document(tenant=tenant, meta=meta, **data.model_dump())
                session.add(doc)
                session.flush()
            session.add(
                Outbox(payload={"document_id": doc.id, "revision": doc.revision, "tenant": tenant})
            )
            session.add(
                Audit(
                    tenant=tenant,
                    kind="document.submitted",
                    payload={"document_id": doc.id, "revision": doc.revision},
                )
            )
            doc_id, revision = doc.id, doc.revision
        if settings.ingestion_mode == "inline":
            with sessions.begin() as session:
                index_document(session, doc_id, revision, settings)
                # Match event identity, never mark a different request's event delivered.
                for event in session.scalars(select(Outbox).where(Outbox.published.is_(False))):
                    if (
                        event.payload["document_id"] == doc_id
                        and event.payload["revision"] == revision
                    ):
                        event.published = True
        return {
            "id": doc_id,
            "status": "ready" if settings.ingestion_mode == "inline" else "queued",
            "revision": revision,
            "unchanged": False,
        }

    @app.post("/api/documents", status_code=201)
    def submit(data: DocumentInput, tenant: Tenant):
        try:
            return save_document(data, tenant)
        except IntegrityError as error:
            raise HTTPException(
                409, "Atualização simultânea; envie o documento novamente"
            ) from error

    @app.get("/api/documents")
    def documents(tenant: Tenant):
        with sessions() as session:
            rows = session.scalars(
                select(Document).where(Document.tenant == tenant).order_by(Document.source)
            )
            return [
                {
                    "id": d.id,
                    "source": d.source,
                    "title": d.title,
                    "code": (d.meta or {}).get("codigo", ""),
                    "station": (d.meta or {}).get("estacao", ""),
                    "kind": (d.meta or {}).get("tipo", ""),
                    "status": d.status,
                    "revision": d.revision,
                    "indexed_revision": d.indexed_revision,
                }
                for d in rows
            ]

    @app.get("/api/documents/{document_id}")
    def document(document_id: str, tenant: Tenant):
        with sessions() as session:
            doc = session.get(Document, document_id)
            if not doc or doc.tenant != tenant:
                raise HTTPException(404, "Documento não encontrado")
            return pop_card(doc)

    @app.get("/api/line")
    def line(tenant: Tenant):
        data = content()
        return {
            **data["line"],
            "emergencias": data["emergencies"]["cartoes"],
            "aviso_emergencias": data["emergencies"]["aviso"],
        }

    def run_question(session, tenant: str, question: str, station: str = "") -> dict:
        emergency = pops.match_emergency(question, content()["emergencies"]["cartoes"])
        with tracer.start_as_current_span("rag.retrieve"):
            sources = retrieve(
                session,
                tenant,
                question,
                settings,
                station=station,
                glossary=content()["glossary"]["termos"],
            )
        return {"emergency": emergency, "sources": sources}

    def seed_history(tenant: str):
        """A simulated week of use, so the manager panel has something to read.

        Every simulated question runs through the real search, so answered, abstained
        and emergency counts are what the system would have said. Rows are flagged.
        """
        with sessions() as session:
            if session.scalar(
                select(func.count())
                .select_from(QueryLog)
                .where(QueryLog.tenant == tenant, QueryLog.simulated.is_(True))
            ):
                return
            # With Kafka ingestion the POPs index later; a history recorded now would say
            # "no answer" for everything. The next seed call, once indexed, records it.
            if session.scalar(
                select(func.count())
                .select_from(Document)
                .where(Document.tenant == tenant, Document.status != "ready")
            ):
                return
        rng = random.Random(42)
        cases = json.loads(EVAL_PATH.read_text(encoding="utf-8"))["cases"]
        pool = [(c["question"], c.get("station", "")) for c in cases] + [
            ("Qual a validade do fermento depois de aberto?", "masseira"),
            ("Quantas formas cabem no carrinho da fermentação?", "fermentacao"),
            ("Como trocar a bobina de filme da embaladora?", "embalagem"),
        ]
        # Questions without a POP repeat more, as they would on a real line.
        weights = [1 + (i >= len(cases)) for i in range(len(pool))]
        start = now() - timedelta(days=7)
        with sessions() as session:
            outcome = {key: run_question(session, tenant, *key) for key in set(pool)}
        rows = []
        for _ in range(140):
            key = rng.choices(pool, weights)[0]
            result = outcome[key]
            rows.append(
                QueryLog(
                    tenant=tenant,
                    question=key[0][:300],
                    station=key[1],
                    # "No POP" means the person got no procedure: a card counts as one.
                    abstained=not result["sources"] and not result["emergency"],
                    emergency=(result["emergency"] or {}).get("id", ""),
                    document_id=result["sources"][0]["document_id"] if result["sources"] else "",
                    simulated=True,
                    created_at=start + timedelta(minutes=rng.randrange(7 * 24 * 60)),
                )
            )
        examples = [
            (
                "dica",
                "forno",
                "Antes de mexer na zona 3, confira o exaustor: no máximo, ele deixa o pão "
                "claro mesmo com a temperatura certa.",
                "Turno A",
            ),
            (
                "dica",
                "fatiadora",
                "No primeiro ciclo do dia, passe dois pães de teste antes de liberar a "
                "embalagem: com as lâminas frias o miolo rasga.",
                "Turno B",
            ),
            (
                "ocorrencia",
                "embalagem",
                "Codificador apagando a data no fim da bobina. Limpei o cabeçote duas vezes "
                "e voltou a falhar depois de 20 minutos.",
                "Turno C",
            ),
        ]
        with sessions.begin() as session:
            session.add_all(rows)
            for kind, station, body, author in examples:
                session.add(
                    Contribution(
                        tenant=tenant,
                        kind=kind,
                        station=station,
                        text=body,
                        author=author,
                        simulated=True,
                        created_at=now() - timedelta(hours=rng.randrange(2, 30)),
                    )
                )

    @app.post("/api/demo/seed")
    def seed(tenant: Tenant):
        saved = [save_document(DocumentInput(**doc), tenant) for doc in content()["pops"]]
        seed_history(tenant)
        return {"documents": saved}

    @app.post("/api/ask")
    def ask(data: Question, tenant: Tenant):
        started = time.perf_counter()
        with sessions() as session:
            found = run_question(session, tenant, data.question, data.station)
            sources = found["sources"]
            if found["emergency"]:
                # With an emergency, the POP on screen is the one the approved card names,
                # never whatever the search ranked first ("mão" also appears in a dough POP).
                top = session.scalar(
                    select(Document).where(
                        Document.tenant == tenant,
                        Document.source == f"pops/{found['emergency']['pop']}",
                    )
                )
            else:
                top = session.get(Document, sources[0]["document_id"]) if sources else None
            card = pop_card(top) if top else None
        related, seen = [], {card["document_id"]} if card else set()
        for source in sources:
            if source["document_id"] not in seen:
                seen.add(source["document_id"])
                related.append(
                    {
                        "document_id": source["document_id"],
                        "code": source["code"],
                        "title": source["title"],
                    }
                )
        try:
            with tracer.start_as_current_span("rag.answer"):
                result = answer(data.question, sources, settings)
        except (httpx.HTTPError, ValueError, KeyError) as error:
            raise HTTPException(
                502, "O provedor LLM falhou ou retornou fontes inválidas"
            ) from error
        result["pop"] = card if found["emergency"] or not result["abstained"] else None
        # Under an emergency card, other POPs are noise: the card names its own.
        result["related"] = [] if result["abstained"] or found["emergency"] else related[:2]
        result["emergency"] = found["emergency"]
        result["latency_ms"] = round((time.perf_counter() - started) * 1000, 2)
        emergency_id = (found["emergency"] or {}).get("id", "")
        with sessions.begin() as session:
            session.add(
                QueryLog(
                    tenant=tenant,
                    question=data.question[:300],
                    station=data.station,
                    abstained=result["pop"] is None,
                    emergency=emergency_id,
                    document_id=result["pop"]["document_id"] if result["pop"] else "",
                )
            )
            session.add(
                Audit(
                    tenant=tenant,
                    kind="answer.created",
                    payload={
                        "abstained": result["abstained"],
                        "mode": result["mode"],
                        "emergency": emergency_id,
                        "citation_ids": [s["id"] for s in result["citations"]],
                        "latency_ms": result["latency_ms"],
                        "usage": result["usage"],
                    },
                )
            )
        telemetry.answers.labels(result["mode"], str(result["abstained"]).lower()).inc()
        for kind in ("prompt_tokens", "completion_tokens"):
            telemetry.tokens.labels(kind).inc(max(0, result["usage"].get(kind, 0)))
        return result

    def contribution_row(c: Contribution) -> dict:
        return {
            "id": c.id,
            "kind": c.kind,
            "station": c.station,
            "text": c.text,
            "author": c.author,
            "status": c.status,
            "reviewer": c.reviewer,
            "note": c.note,
            "document_id": c.document_id,
            "simulated": c.simulated,
            "created_at": c.created_at.isoformat(),
            "reviewed_at": c.reviewed_at.isoformat() if c.reviewed_at else None,
        }

    @app.post("/api/contributions", status_code=201)
    def contribute(data: ContributionInput, tenant: Tenant):
        stations = {s["id"] for s in content()["line"]["estacoes"]} | {"geral"}
        if data.station not in stations:
            raise HTTPException(422, "Estação desconhecida")
        with sessions.begin() as session:
            row = Contribution(tenant=tenant, **data.model_dump())
            session.add(row)
            session.flush()
            session.add(
                Audit(
                    tenant=tenant,
                    kind="contribution.created",
                    payload={"id": row.id, "kind": row.kind, "station": row.station},
                )
            )
            return contribution_row(row)

    @app.get("/api/contributions")
    def contributions(
        tenant: Tenant, status: Literal["pendente", "aprovada", "recusada", "tratada", ""] = ""
    ):
        with sessions() as session:
            query = select(Contribution).where(Contribution.tenant == tenant)
            if status:
                query = query.where(Contribution.status == status)
            return [
                contribution_row(c)
                for c in session.scalars(query.order_by(Contribution.created_at.desc()))
            ]

    @app.post("/api/contributions/{contribution_id}/review")
    def review(contribution_id: str, data: Review, tenant: Tenant):
        allowed = {"dica": {"aprovar", "recusar"}, "ocorrencia": {"tratar"}}
        with sessions.begin() as session:
            row = session.get(Contribution, contribution_id)
            if not row or row.tenant != tenant:
                raise HTTPException(404, "Contribuição não encontrada")
            if row.status != "pendente":
                raise HTTPException(409, "Essa contribuição já foi revisada")
            if data.decision not in allowed[row.kind]:
                raise HTTPException(422, "Decisão não vale para esse tipo de contribuição")
            row.status = {"aprovar": "aprovada", "recusar": "recusada", "tratar": "tratada"}[
                data.decision
            ]
            row.reviewer, row.note, row.reviewed_at = data.reviewer, data.note, now()
            station, body = row.station, row.text
            session.add(
                Audit(
                    tenant=tenant,
                    kind="contribution.reviewed",
                    payload={"id": row.id, "status": row.status},
                )
            )
        if data.decision == "aprovar":
            # An approved tip becomes searchable knowledge, labelled as an operator tip
            # and never mixed up with the controlled POP.
            first = re.split(r"(?<=[.:!?])\s", body, maxsplit=1)[0]
            title = f"Dica de operador: {first[:80].rstrip('.:')}"
            text_body = (
                f"---\ncodigo: DICA-{contribution_id[:6].upper()}\ntitulo: {title}\n"
                f"estacao: {station}\ntipo: dica\nrevisao: 1\naprovado_por: {data.reviewer}\n"
                f"vigencia: {now().date().isoformat()}\norigem: operador\n---\n"
                f"# {title}\n\n## Dica do operador\n{body}\n"
            )
            saved = save_document(
                DocumentInput(
                    source=f"dicas/{contribution_id[:8]}", title=title, content=text_body
                ),
                tenant,
            )
            with sessions.begin() as session:
                session.get(Contribution, contribution_id).document_id = saved["id"]
        with sessions() as session:
            return contribution_row(session.get(Contribution, contribution_id))

    @app.get("/api/insights")
    def insights(tenant: Tenant, days: int = 7):
        days = max(1, min(days, 90))
        since = now() - timedelta(days=days)
        line_data = content()["line"]
        with sessions() as session:
            queries = list(
                session.scalars(
                    select(QueryLog).where(QueryLog.tenant == tenant, QueryLog.created_at >= since)
                )
            )
            docs = {
                d.id: d for d in session.scalars(select(Document).where(Document.tenant == tenant))
            }
            contribs = list(
                session.scalars(select(Contribution).where(Contribution.tenant == tenant))
            )
        abstained = [q for q in queries if q.abstained]
        by_day = defaultdict(lambda: {"total": 0, "abstained": 0})
        for q in queries:
            day = by_day[q.created_at.date().isoformat()]
            day["total"] += 1
            day["abstained"] += q.abstained
        top = Counter(q.document_id for q in queries if q.document_id)
        gaps = defaultdict(lambda: {"count": 0, "question": "", "station": ""})
        for q in sorted(abstained, key=lambda q: q.created_at):
            gap = gaps[fold_question(q.question)]
            gap.update(count=gap["count"] + 1, question=q.question, station=q.station or "geral")
        stations = []
        for s in [*line_data["estacoes"], line_data["geral"]]:
            # A question asked with no station selected belongs to the whole line.
            asked = [q for q in queries if (q.station or "geral") == s["id"]]
            stations.append(
                {
                    "id": s["id"],
                    "name": s["nome"],
                    "questions": len(asked),
                    "gaps": sum(q.abstained for q in asked),
                    "occurrences": sum(
                        c.kind == "ocorrencia" and c.station == s["id"] for c in contribs
                    ),
                }
            )
        return {
            "days": days,
            "questions": len(queries),
            "answered": len(queries) - len(abstained),
            "abstained": len(abstained),
            "emergencies": sum(bool(q.emergency) for q in queries),
            "simulated": sum(q.simulated for q in queries),
            "by_day": [{"date": d, **v} for d, v in sorted(by_day.items())],
            "top_pops": [
                {
                    "document_id": doc_id,
                    "code": (docs[doc_id].meta or {}).get("codigo", ""),
                    "title": docs[doc_id].title,
                    "count": count,
                }
                for doc_id, count in top.most_common(5)
                if doc_id in docs
            ],
            "gaps": sorted(gaps.values(), key=lambda g: -g["count"])[:8],
            "stations": stations,
            "contributions": dict(Counter(c.status for c in contribs)),
        }

    @app.get("/api/overview")
    def overview(tenant: Tenant):
        with sessions() as session:

            def count(model):
                return session.scalar(
                    select(func.count()).select_from(model).where(model.tenant == tenant)
                )

            history = session.scalars(
                select(Audit)
                .where(Audit.tenant == tenant)
                .order_by(Audit.created_at.desc())
                .limit(12)
            )
            return {
                "documents": count(Document),
                "chunks": count(Chunk),
                "events": count(Audit),
                "llm_mode": settings.llm_mode,
                "embedding_mode": profile(settings),
                "ingestion_mode": settings.ingestion_mode,
                "activity": [
                    {"kind": a.kind, "created_at": a.created_at.isoformat(), "payload": a.payload}
                    for a in history
                ],
            }

    @app.post("/api/evaluations")
    def evaluate(tenant: Tenant, suite: Literal["demo"] = "demo"):
        data = json.loads(EVAL_PATH.read_text(encoding="utf-8"))
        with sessions.begin() as session:
            results = []
            for case in data["cases"]:
                found = run_question(session, tenant, case["question"], case.get("station", ""))
                first = found["sources"][0]["source"] if found["sources"] else None
                emergency = (found["emergency"] or {}).get("id")
                # Emergency cases check the card only: the POP shown comes from the card.
                source_ok = "expected_source" not in case or first == case["expected_source"]
                passed = source_ok and emergency == case.get("expected_emergency")
                results.append(
                    {
                        "id": case["id"],
                        "question": case["question"],
                        "expected_source": case.get("expected_source"),
                        "found_source": first,
                        "expected_emergency": case.get("expected_emergency"),
                        "found_emergency": emergency,
                        "passed": passed,
                    }
                )
            report = {
                "suite": data["name"],
                "passed": sum(r["passed"] for r in results),
                "total": len(results),
                "cases": results,
                "scope": "fonte certa no primeiro trecho, abstenção e cartão de emergência",
            }
            session.add(Audit(tenant=tenant, kind="evaluation.completed", payload=report))
            return report

    return app
