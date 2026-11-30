"""Black-box integration smoke; works with Compose, Kubernetes or a local server."""

import argparse
import json
import time

import httpx

POPS = 17


def run(base_url, key=""):
    headers = {"X-Tenant": "smoke"}
    if key:
        headers["Authorization"] = "Bearer " + key
    with httpx.Client(base_url=base_url, headers=headers, timeout=90) as client:
        client.get("/health/ready").raise_for_status()
        client.post("/api/demo/seed").raise_for_status()
        for _ in range(60):
            documents = client.get("/api/documents").json()
            if len(documents) == POPS and all(d["status"] == "ready" for d in documents):
                break
            time.sleep(2)
        else:
            raise RuntimeError("Documents did not become ready")
        # With Kafka ingestion the simulated history is recorded once the POPs are indexed.
        client.post("/api/demo/seed").raise_for_status()
        result = client.post(
            "/api/ask", json={"question": "o pão está saindo claro", "station": "forno"}
        )
        result.raise_for_status()
        payload = result.json()
        assert payload["citations"][0]["source"] == "pops/POP-FOR-001"
        assert payload["pop"]["passos"] and not payload["abstained"]
        unknown = client.post("/api/ask", json={"question": "qual é o horário do refeitório?"})
        assert unknown.json()["abstained"] and not unknown.json()["citations"]
        emergency = client.post("/api/ask", json={"question": "cheiro de gás perto do forno"})
        assert emergency.json()["emergency"]["id"] == "gas"
        insights = client.get("/api/insights").json()
        assert insights["simulated"] == 140 and insights["answered"] > insights["abstained"]
        report = client.post("/api/evaluations").json()
        assert report["passed"] == report["total"] == 30
        print(
            json.dumps(
                {
                    "status": "passed",
                    "documents": len(documents),
                    "evaluation": {k: report[k] for k in ("suite", "passed", "total")},
                    "answer_mode": payload["mode"],
                    "latency_ms": payload["latency_ms"],
                },
                indent=2,
            )
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://127.0.0.1:8000")
    parser.add_argument("--key", default="")
    args = parser.parse_args()
    run(args.url, args.key)
