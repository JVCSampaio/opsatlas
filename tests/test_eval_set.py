import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EVALS = ROOT / "evals"
LINE = ROOT / "content" / "linha-pao-de-forma"
POPS = {f"pops/{p.stem}" for p in (LINE / "pops").glob("*.md")}
CARDS = {
    c["id"] for c in json.loads((LINE / "emergencias.json").read_text(encoding="utf-8"))["cartoes"]
}


def load_runner():
    spec = importlib.util.spec_from_file_location(
        "eval_retrieval", ROOT / "scripts" / "eval_retrieval.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_sets_are_labeled_from_the_demo_line():
    runner = load_runner()
    for name in ("retrieval.json", "holdout.json", "holdout-v2.json"):
        data = runner.load_set(EVALS / name)
        ids = [case["id"] for case in data["cases"]]
        assert len(ids) == len(set(ids)), name
        for case in data["cases"]:
            assert case["question"].strip()
            assert case.get("expected_source") is None or case["expected_source"] in POPS
            assert case.get("expected_emergency") is None or case["expected_emergency"] in CARDS
            assert "expected_source" in case or "expected_emergency" in case


def test_tuning_set_measured_outcome():
    report = load_runner().run_set()
    assert report["set"] == "pops-linha-2-v1"
    assert report["embedding_mode"] == "lexical-hash-v3"
    assert report["llm_mode"] == "extractive"
    assert report["documents_ready"] == len(POPS)
    assert (report["with_expected_source"], report["abstention_cases"]) == (22, 4)
    assert report["emergency_cases"] == 4
    assert [row["id"] for row in report["cases"] if not row["passed"]] == []


def test_holdout_v2_measured_outcome():
    # Written after the last change to the search and run once; the README publishes it.
    runner = load_runner()
    report = runner.run_set(runner.load_set(EVALS / "holdout-v2.json"))
    assert report["passed"] == report["total"] == 18
