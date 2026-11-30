"""Run a checked-in question set against the local extractive API, end to end.

Uses the demo line POPs, SQLite and lexical search. Does not call an LLM.

    uv run python scripts/eval_retrieval.py                     # evals/retrieval.json
    uv run python scripts/eval_retrieval.py evals/holdout.json  # never used for tuning
"""

import json
import platform
import statistics
import sys
import tempfile
from pathlib import Path

from fastapi.testclient import TestClient

from opsatlas.api import create_app
from opsatlas.config import Settings

ROOT = Path(__file__).resolve().parents[1]
SET_PATH = ROOT / "evals" / "retrieval.json"


def load_set(path: Path = SET_PATH) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def run_set(data: dict | None = None) -> dict:
    data = data or load_set()
    with tempfile.TemporaryDirectory() as directory:
        app = create_app(
            Settings(
                database_url=f"sqlite:///{directory}/eval.db",
                ingestion_mode="inline",
                llm_mode="extractive",
                embedding_model="",
                api_key="",
                llm_api_key="",
                otlp_endpoint="",
            )
        )
        with TestClient(app) as client:
            seeded = client.post("/api/demo/seed")
            seeded.raise_for_status()
            overview = client.get("/api/overview").json()
            rows = []
            for case in data["cases"]:
                response = client.post(
                    "/api/ask",
                    json={"question": case["question"], "station": case.get("station", "")},
                )
                response.raise_for_status()
                payload = response.json()
                citations = payload["citations"]
                obtained = citations[0]["source"] if citations else None
                card = (payload["emergency"] or {}).get("id")
                expected_card = case.get("expected_emergency")
                if "expected_source" not in case:
                    # Emergency case: the card is what the operator acts on.
                    passed = card == expected_card
                elif case["expected_source"] is None:
                    passed = payload["abstained"] is True and obtained is None and card is None
                else:
                    passed = (
                        obtained == case["expected_source"]
                        and payload["abstained"] is False
                        and card == expected_card
                    )
                rows.append(
                    {
                        "id": case["id"],
                        "question": case["question"],
                        "kind": (
                            "emergency"
                            if "expected_source" not in case
                            else "abstention"
                            if case["expected_source"] is None
                            else "source"
                        ),
                        "expected_source": case.get("expected_source"),
                        "obtained_source": obtained,
                        "expected_emergency": expected_card,
                        "obtained_emergency": card,
                        "abstained": payload["abstained"],
                        "passed": passed,
                        "latency_ms": payload["latency_ms"],
                        "mode": payload["mode"],
                    }
                )
    latencies = [row["latency_ms"] for row in rows]
    with_source = [row for row in rows if row["kind"] == "source"]
    abstentions = [row for row in rows if row["kind"] == "abstention"]
    emergencies = [row for row in rows if row["kind"] == "emergency"]
    return {
        "set": data["name"],
        "python": platform.python_version(),
        "documents_ready": overview["documents"],
        "embedding_mode": overview["embedding_mode"],
        "llm_mode": overview["llm_mode"],
        "ingestion_mode": overview["ingestion_mode"],
        "total": len(rows),
        "with_expected_source": len(with_source),
        "source_hits": sum(row["passed"] for row in with_source),
        "abstention_cases": len(abstentions),
        "abstention_hits": sum(row["passed"] for row in abstentions),
        "emergency_cases": len(emergencies),
        "emergency_hits": sum(row["passed"] for row in emergencies),
        "passed": sum(row["passed"] for row in rows),
        "latency_ms": {
            "min": min(latencies),
            "max": max(latencies),
            "mean": round(statistics.fmean(latencies), 2),
            "median": round(statistics.median(latencies), 2),
        },
        "cases": rows,
    }


def _source(value: str | None) -> str:
    return value or "(nenhuma)"


def render(report: dict) -> str:
    lines = [
        "OpsAtlas: avaliacao de busca",
        f"python: {report['python']}",
        f"conjunto: {report['set']}",
        f"documentos indexados: {report['documents_ready']}",
        f"modo de resposta: {report['llm_mode']}",
        f"modo de busca: {report['embedding_mode']}",
        f"ingestao: {report['ingestion_mode']}",
        "",
        f"{'id':<22} {'resultado':<9} {'ms':>7}  {'esperado':<24} obtido",
    ]
    for row in report["cases"]:
        result = "PASSOU" if row["passed"] else "FALHOU"
        if row["kind"] == "emergency":
            expected, obtained = (
                f"cartao {row['expected_emergency']}",
                f"cartao {row['obtained_emergency'] or '(nenhum)'}",
            )
        else:
            expected, obtained = (
                _source(row["expected_source"]),
                _source(row["obtained_source"]),
            )
        lines.append(
            f"{row['id']:<22} {result:<9} {row['latency_ms']:>7.2f}  {expected:<24} {obtained}"
        )
    latency = report["latency_ms"]
    lines.extend(
        [
            "",
            f"acerto da fonte no primeiro trecho: {report['source_hits']}/{report['with_expected_source']}",
            f"abstencao correta: {report['abstention_hits']}/{report['abstention_cases']}",
            f"cartao de emergencia certo: {report['emergency_hits']}/{report['emergency_cases']}",
            f"aprovados: {report['passed']}/{report['total']}",
            (
                "latencia ms (campo latency_ms): "
                f"min={latency['min']:.2f} mediana={latency['median']:.2f} "
                f"media={latency['mean']:.2f} max={latency['max']:.2f}"
            ),
        ]
    )
    return "\n".join(lines)


def main() -> None:
    report = run_set(load_set(Path(sys.argv[1])) if len(sys.argv) > 1 else None)
    print(render(report))
    print()
    print(json.dumps({key: value for key, value in report.items() if key != "cases"}, indent=2))


if __name__ == "__main__":
    main()
