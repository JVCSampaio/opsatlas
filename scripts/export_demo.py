"""Export what the API indexed into web/public/demo/data.json for the static demo.

The demo on GitHub Pages runs the same search in the browser (web/src/app/engine.ts).
Everything it needs comes from here: the POPs as the API structures them, each chunk
with the vector the API computed, the simulated week, and the search constants. The
e2e test runs the evaluation set through the browser engine and expects 30/30, so a
drift between this file and the Python search fails CI.

    uv run python scripts/export_demo.py
"""

import json
import logging
import sys
import tempfile
from datetime import UTC, datetime
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import select

from opsatlas import retrieval
from opsatlas.api import create_app, pop_card
from opsatlas.config import Settings
from opsatlas.db import Chunk, Contribution, Document, QueryLog, now
from opsatlas.pops import load_line

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "web" / "public" / "demo" / "data.json"


def minutes_before(reference: datetime, moment: datetime) -> int:
    # SQLite returns naive datetimes; the API stores UTC.
    moment = moment if moment.tzinfo else moment.replace(tzinfo=UTC)
    return int((reference - moment).total_seconds() // 60)


def export(out: Path = OUT) -> dict:
    logging.disable(logging.CRITICAL)
    with tempfile.TemporaryDirectory() as directory:
        settings = Settings(
            database_url=f"sqlite:///{directory}/demo.db",
            ingestion_mode="inline",
            llm_mode="extractive",
            embedding_model="",
            api_key="",
            otlp_endpoint="",
        )
        app = create_app(settings)
        with TestClient(app) as client:
            client.post("/api/demo/seed").raise_for_status()
            line = client.get("/api/line").json()
            with app.state.sessions() as session:
                docs = list(session.scalars(select(Document).order_by(Document.source)))
                chunks = list(session.scalars(select(Chunk).order_by(Chunk.id)))
                queries = list(session.scalars(select(QueryLog)))
                contributions = list(session.scalars(select(Contribution)))
                reference = now()
                data = {
                    "generated_by": "scripts/export_demo.py",
                    "search": {
                        "profile": retrieval.profile(settings),
                        "stop": sorted(retrieval.STOP),
                        "plurals": [list(rule) for rule in retrieval.PLURALS],
                        "min_evidence": retrieval.MIN_EVIDENCE,
                        "station_boost": retrieval.STATION_BOOST,
                        "dimensions": len(chunks[0].vector),
                    },
                    "line": line,
                    "glossary": load_line(settings.content_dir)["glossary"],
                    "documents": [
                        {**pop_card(d), "symptom": retrieval.symptom_of(d.content)} for d in docs
                    ],
                    "chunks": [
                        {
                            "id": c.id,
                            "document_id": c.document_id,
                            "section": c.section,
                            "text": c.text,
                            "vector": [round(x, 6) for x in c.vector],
                        }
                        for c in chunks
                    ],
                    # Minutes before export, so the demo always shows the last seven days.
                    "history": [
                        {
                            "question": q.question,
                            "station": q.station,
                            "abstained": q.abstained,
                            "emergency": q.emergency,
                            "document_id": q.document_id,
                            "minutes_ago": minutes_before(reference, q.created_at),
                        }
                        for q in queries
                    ],
                    "contributions": [
                        {
                            "id": c.id,
                            "kind": c.kind,
                            "station": c.station,
                            "text": c.text,
                            "author": c.author,
                            "minutes_ago": minutes_before(reference, c.created_at),
                        }
                        for c in contributions
                    ],
                    "evaluation": json.loads(
                        (ROOT / "evals" / "retrieval.json").read_text(encoding="utf-8")
                    ),
                }
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return data


if __name__ == "__main__":
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else OUT
    result = export(target)
    print(
        f"{target}: {len(result['documents'])} documentos, {len(result['chunks'])} trechos, "
        f"{len(result['history'])} perguntas simuladas, {target.stat().st_size // 1024} KB"
    )
