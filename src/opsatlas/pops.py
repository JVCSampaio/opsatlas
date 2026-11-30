"""POP documents: front matter, sections, steps and the emergency cards of a line.

A POP is Markdown with a small front matter block (``chave: valor``). Plain documents
without front matter keep working as before: they have no sections and no steps.
"""

import json
import re
import unicodedata
from functools import lru_cache
from pathlib import Path

DEFAULT_CONTENT = Path(__file__).resolve().parents[2] / "content" / "linha-pao-de-forma"

# Section names as written in the POP template. Matching is accent- and case-free.
SECTION_KEYS = {
    "quando usar": "quando_usar",
    "passos": "passos",
    "atencao": "atencao",
    "se nao resolver": "se_nao_resolver",
}


def fold(text: str) -> str:
    """Lowercase without accents, for matching only (never for display)."""
    normalized = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in normalized if not unicodedata.combining(c))


def split_front_matter(text: str) -> tuple[dict, str]:
    match = re.match(r"^---\s*\n(.*?)\n---\s*\n?", text, re.DOTALL)
    if not match:
        return {}, text
    meta = {}
    for line in match.group(1).splitlines():
        key, sep, value = line.partition(":")
        if sep and key.strip():
            meta[key.strip()] = value.strip()
    return meta, text[match.end() :]


def sections(body: str) -> list[tuple[str, str]]:
    """``## Title`` blocks in order. Text before the first block is dropped (the H1)."""
    parts = re.split(r"^##\s+(.+?)\s*$", body, flags=re.MULTILINE)
    return [(parts[i].strip(), parts[i + 1].strip()) for i in range(1, len(parts) - 1, 2)]


def steps(text: str) -> list[str]:
    return [m.group(1).strip() for m in re.finditer(r"^\s*\d+[.)]\s+(.+)$", text, re.MULTILINE)]


def structure(content: str) -> dict:
    """The parts of a POP the screen shows. Unknown sections are kept under ``outras``."""
    meta, body = split_front_matter(content)
    card = {"meta": meta, "passos": [], "outras": []}
    for title, text in sections(body):
        key = SECTION_KEYS.get(fold(title))
        if key == "passos":
            card["passos"] = steps(text) or [text]
        elif key:
            card[key] = text
        else:
            card["outras"].append({"titulo": title, "texto": text})
    return card


def is_pop(content: str) -> bool:
    return bool(split_front_matter(content)[0])


def chunks(content: str, title: str) -> list[tuple[str, str]]:
    """One chunk per section, as (section, text). Plain documents return []."""
    if not is_pop(content):
        return []
    _, body = split_front_matter(content)
    return [(name, text) for name, text in sections(body) if text]


@lru_cache(maxsize=4)
def load_line(content_dir: str = "") -> dict:
    base = Path(content_dir) if content_dir else DEFAULT_CONTENT
    line = json.loads((base / "linha.json").read_text(encoding="utf-8"))
    cards = json.loads((base / "emergencias.json").read_text(encoding="utf-8"))
    glossary_file = base / "glossario.json"
    glossary = (
        json.loads(glossary_file.read_text(encoding="utf-8"))
        if glossary_file.exists()
        else {"aviso": "", "termos": {}}
    )
    pops = []
    for path in sorted((base / "pops").glob("*.md")):
        text = path.read_text(encoding="utf-8")
        meta, _ = split_front_matter(text)
        pops.append(
            {
                "source": f"pops/{meta.get('codigo', path.stem)}",
                "title": meta.get("titulo", path.stem),
                "content": text,
            }
        )
    return {"line": line, "emergencies": cards, "glossary": glossary, "pops": pops}


def match_emergency(question: str, cards: list[dict]) -> dict | None:
    """Fixed, approved cards picked by trigger words. Never generated text.

    Triggers are whole words or phrases, so "como se chama" does not raise the fire card
    and "massa presa nos rolos" does not raise the injury card.
    """
    folded = " " + " ".join(re.findall(r"\w+", fold(question))) + " "
    for card in cards:
        if any(f" {fold(trigger)} " in folded for trigger in card["gatilhos"]):
            return card
    return None
