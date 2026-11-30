import json

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from opsatlas.api import create_app
from opsatlas.config import Settings
from opsatlas.db import Audit, Chunk, Document, Outbox, QueryLog
from opsatlas.retrieval import index_document

POPS = 17


@pytest.fixture
def client(tmp_path):
    app = create_app(Settings(database_url=f"sqlite:///{tmp_path}/test.db"))
    with TestClient(app) as client:
        yield client


def test_operator_journey(client):
    assert client.get("/health/ready").status_code == 200
    assert client.post("/api/demo/seed").status_code == 200
    assert len(client.get("/api/documents").json()) == POPS
    result = client.post(
        "/api/ask", json={"question": "o pão está saindo claro", "station": "forno"}
    )
    assert result.status_code == 200
    body = result.json()
    assert body["citations"][0]["source"] == "pops/POP-FOR-001"
    assert not body["abstained"] and body["emergency"] is None
    pop = body["pop"]
    assert pop["code"] == "POP-FOR-001" and pop["revision"] == "3"
    assert pop["approved_by"] == "Coordenação de Qualidade"
    assert len(pop["passos"]) == 5 and pop["passos"][2].startswith("Pão claro")
    assert pop["se_nao_resolver"].startswith("Três ajustes")
    assert "Luva térmica" in pop["ppe"]
    assert result.headers["X-Request-ID"]
    report = client.post("/api/evaluations").json()
    assert report["passed"] == report["total"] == 30
    assert "opsatlas_answers_total" in client.get("/metrics").text


def test_emergency_card_is_fixed_and_names_its_pop(client):
    client.post("/api/demo/seed")
    body = client.post("/api/ask", json={"question": "o colega prensou a mão na divisora"}).json()
    assert body["emergency"]["id"] == "ferido"
    assert body["emergency"]["passos"][0] == "Aperte a parada de emergência da máquina."
    # The search ranks a dough POP first ("mão", "divisora"); the screen shows the card's POP.
    assert body["pop"]["code"] == "POP-GER-001"
    assert body["related"] == []  # no "also see: soft dough" under an injury card
    gaps = client.get("/api/insights").json()["gaps"]
    assert not any("prensou" in g["question"] for g in gaps)  # the card answered it


@pytest.mark.parametrize(
    "question",
    ["como se chama a peça da divisora?", "massa presa nos rolos", "o tempo de forno é curto"],
)
def test_everyday_words_do_not_raise_an_emergency(client, question):
    client.post("/api/demo/seed")
    assert client.post("/api/ask", json={"question": question}).json()["emergency"] is None


def test_unknown_question_abstains(client):
    client.post("/api/demo/seed")
    for question in ["Intergalactic chess championship", "qual é o horário do refeitório?"]:
        result = client.post("/api/ask", json={"question": question}).json()
        assert result["abstained"]
        assert result["citations"] == [] and result["pop"] is None


@pytest.mark.parametrize(
    "question",
    [
        "Qual é a capital da França?",
        "Quem descobriu o Brasil?",
        "Por que o céu é azul?",
        "Onde fica a Torre Eiffel?",
        "Quantos dias tem um ano bissexto?",
        "What is the capital of France?",
    ],
)
def test_question_sharing_only_function_words_abstains(client, question):
    client.post("/api/demo/seed")
    result = client.post("/api/ask", json={"question": question}).json()
    assert result["abstained"]
    assert result["citations"] == []


def test_line_exposes_stations_and_cards(client):
    line = client.get("/api/line").json()
    assert [s["id"] for s in line["estacoes"]][:2] == ["masseira", "divisora"]
    assert {c["id"] for c in line["emergencias"]} >= {"fogo", "ferido", "gas"}
    assert line["aviso"]


def test_tip_needs_review_before_it_answers(client):
    client.post("/api/demo/seed")
    tip = {
        "kind": "dica",
        "station": "embalagem",
        "text": "Quando a bobina de filme acaba, troque pelo carretel reserva da prateleira azul.",
        "author": "Turno B",
    }
    created = client.post("/api/contributions", json=tip)
    assert created.status_code == 201 and created.json()["status"] == "pendente"
    question = {"question": "acabou a bobina de filme, onde está o carretel reserva?"}
    assert client.post("/api/ask", json=question).json()["abstained"]
    reviewed = client.post(
        f"/api/contributions/{created.json()['id']}/review",
        json={"decision": "aprovar", "reviewer": "Líder Turno B"},
    ).json()
    assert reviewed["status"] == "aprovada" and reviewed["document_id"]
    answer = client.post("/api/ask", json=question).json()
    assert answer["pop"]["origin"] == "operador"
    assert answer["pop"]["approved_by"] == "Líder Turno B"
    again = client.post(
        f"/api/contributions/{created.json()['id']}/review",
        json={"decision": "recusar", "reviewer": "Outra pessoa"},
    )
    assert again.status_code == 409


def test_occurrence_is_treated_not_approved(client):
    client.post("/api/demo/seed")
    row = client.post(
        "/api/contributions",
        json={"kind": "ocorrencia", "station": "forno", "text": "Alarme 31 na zona 2 às 14h."},
    ).json()
    wrong = client.post(
        f"/api/contributions/{row['id']}/review", json={"decision": "aprovar", "reviewer": "Ana"}
    )
    assert wrong.status_code == 422
    done = client.post(
        f"/api/contributions/{row['id']}/review", json={"decision": "tratar", "reviewer": "Ana"}
    )
    assert done.json()["status"] == "tratada"
    unknown = client.post(
        "/api/contributions",
        json={"kind": "ocorrencia", "station": "marte", "text": "Estação que não existe."},
    )
    assert unknown.status_code == 422


def test_insights_count_what_happened(client):
    client.post("/api/demo/seed")

    def refeitorio(data):
        return next((g["count"] for g in data["gaps"] if "refeitório" in g["question"]), 0)

    before = client.get("/api/insights").json()
    client.post("/api/ask", json={"question": "qual é o horário do refeitório?"})
    client.post("/api/ask", json={"question": "Qual é o horário do refeitório"})
    client.post("/api/ask", json={"question": "cheiro de gás perto do forno"})
    data = client.get("/api/insights").json()
    with client.app.state.sessions() as session:
        logged = list(session.scalars(select(QueryLog)))
    assert data["questions"] == len(logged) == before["questions"] + 3
    assert data["simulated"] == sum(q.simulated for q in logged) == 140
    assert data["answered"] + data["abstained"] == data["questions"]
    # The same question, case and punctuation aside, is one gap.
    assert refeitorio(data) == refeitorio(before) + 2
    assert data["emergencies"] == before["emergencies"] + 1
    assert data["contributions"]["pendente"] == 3
    assert {s["id"] for s in data["stations"]} >= {"forno", "geral"}


def test_seed_is_idempotent(client):
    client.post("/api/demo/seed")
    client.post("/api/demo/seed")
    with client.app.state.sessions() as session:
        assert len(list(session.scalars(select(QueryLog)))) == 140
        assert len(list(session.scalars(select(Document)))) == POPS


def test_tenant_isolation(client):
    client.post("/api/demo/seed", headers={"X-Tenant": "alpha"})
    assert client.get("/api/documents", headers={"X-Tenant": "beta"}).json() == []
    result = client.post(
        "/api/ask", headers={"X-Tenant": "beta"}, json={"question": "pão saindo claro do forno"}
    )
    assert result.json()["abstained"]
    assert client.get("/api/overview", headers={"X-Tenant": "beta"}).json()["chunks"] == 0
    assert client.get("/api/insights", headers={"X-Tenant": "beta"}).json()["simulated"] == 0


def test_revision_and_duplicate_submission(client):
    payload = {
        "title": "Rollback",
        "source": "runbooks/rollback",
        "content": "Rollback threshold is five minutes.",
    }
    first = client.post("/api/documents", json=payload).json()
    repeat = client.post("/api/documents", json=payload).json()
    assert repeat["unchanged"] and repeat["revision"] == 1
    payload["content"] = "Rollback threshold is ten minutes."
    second = client.post("/api/documents", json=payload).json()
    assert second["id"] == first["id"] and second["revision"] == 2
    answer = client.post("/api/ask", json={"question": "Rollback threshold"}).json()
    assert "ten minutes" in answer["answer"]
    assert answer["citations"][0]["revision"] == 2
    with client.app.state.sessions() as session:
        assert len(list(session.scalars(select(Chunk)))) == 1


def test_queued_ingestion_stale_and_duplicate_events(tmp_path):
    settings = Settings(database_url=f"sqlite:///{tmp_path}/queue.db", ingestion_mode="kafka")
    app = create_app(settings)
    with TestClient(app) as client:
        data = {"title": "Queue", "source": "queue", "content": "Queue original behavior"}
        doc = client.post("/api/documents", json=data).json()
        assert doc["status"] == "queued"
        data["content"] = "Queue updated behavior"
        client.post("/api/documents", json=data)
        with app.state.sessions.begin() as session:
            assert not index_document(session, doc["id"], 1, settings)
            assert index_document(session, doc["id"], 2, settings)
        with app.state.sessions.begin() as session:
            assert not index_document(session, doc["id"], 2, settings)
        assert (
            "updated"
            in client.post("/api/ask", json={"question": "Queue behavior"}).json()["answer"]
        )


def test_auth_and_validation(tmp_path):
    app = create_app(Settings(database_url=f"sqlite:///{tmp_path}/auth.db", api_key="test-key"))
    with TestClient(app) as client:
        assert client.get("/api/documents").status_code == 401
        assert (
            client.get("/api/documents", headers={"Authorization": "Bearer test-key"}).status_code
            == 200
        )
        assert (
            client.get(
                "/api/documents",
                headers={"Authorization": "Bearer test-key", "X-Tenant": "../escape"},
            ).status_code
            == 400
        )
        assert (
            client.post(
                "/api/ask", headers={"Authorization": "Bearer test-key"}, json={"question": ""}
            ).status_code
            == 422
        )


def provider_returning(content: dict):
    def provider(url, **kwargs):
        assert len(json.loads(kwargs["json"]["messages"][1]["content"])["evidence"]) > 0
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={
                "choices": [{"message": {"content": json.dumps(content)}}],
                "usage": {"prompt_tokens": 100, "completion_tokens": 20},
            },
        )

    return provider


def test_llm_citation_contract(tmp_path, monkeypatch):
    settings = Settings(database_url=f"sqlite:///{tmp_path}/llm.db", llm_mode="llm")
    app = create_app(settings)
    with TestClient(app) as client:
        client.post("/api/demo/seed")
        with app.state.sessions() as session:
            chunk_id = session.scalar(
                select(Chunk.id).where(Chunk.text.like("%Compare três pães seguidos%"))
            )
        monkeypatch.setattr(
            "opsatlas.llm.httpx.post",
            provider_returning(
                {
                    "answer": "Aumente a zona 3 em até 5 °C.",
                    "citation_ids": [chunk_id],
                    "abstained": False,
                }
            ),
        )
        result = client.post("/api/ask", json={"question": "pão saindo claro do forno"})
        assert result.status_code == 200 and result.json()["usage"]["completion_tokens"] == 20
        assert result.json()["pop"]["code"] == "POP-FOR-001"
        with app.state.sessions() as session:
            assert session.scalar(select(Audit).where(Audit.kind == "answer.created"))


def test_llm_rejects_invented_sources(tmp_path, monkeypatch):
    app = create_app(Settings(database_url=f"sqlite:///{tmp_path}/bad.db", llm_mode="llm"))
    with TestClient(app) as client:
        client.post("/api/demo/seed")
        monkeypatch.setattr(
            "opsatlas.llm.httpx.post",
            provider_returning(
                {"answer": "Inventado", "citation_ids": ["fake"], "abstained": False}
            ),
        )
        response = client.post("/api/ask", json={"question": "pão saindo claro do forno"})
        assert response.status_code == 502


def test_outbox_recorded_with_document(client):
    client.post("/api/demo/seed")
    with client.app.state.sessions() as session:
        events = list(session.scalars(select(Outbox)))
        assert len(events) == POPS and all(e.published for e in events)
