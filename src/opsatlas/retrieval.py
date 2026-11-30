import hashlib
import math
import re
import unicodedata
from collections import Counter

import httpx
from sqlalchemy import delete, select

from opsatlas import pops
from opsatlas.db import Chunk, Document

# Function words are not evidence: a question that shares only "da" or "the" with a
# runbook must abstain. Entries are accent-free because terms() strips accents first.
STOP = set(
    """
    a an and are as at be by can do does for from how in is it of on or that the this
    to was what when where which who why with
    o os as um uma uns umas de do da dos das em no na nos nas num numa ao aos por pelo
    pela pelos pelas para pra com sem sob sobre entre ate apos ou mas nem que se como
    qual quais quanto quantos quando onde quem porque eu voce ele ela eles elas isso
    isto esse essa esses essas este esta estes estas meu minha seu sua seus suas sao
    ser foi estao ha tem nao
    """.split()
)


# Plural endings, applied after accents are removed ("porções" -> "porcoes" -> "porcao").
# The same rule runs on documents and questions, so consistency matters more than grammar.
PLURALS = (
    ("oes", "ao", 4),
    ("aes", "ao", 4),
    ("ais", "al", 5),
    ("eis", "el", 5),
    ("res", "r", 5),
    ("zes", "z", 5),
    ("ns", "m", 5),
)


def singular(token: str) -> str:
    for suffix, replacement, size in PLURALS:
        if len(token) >= size and token.endswith(suffix):
            return token[: -len(suffix)] + replacement
    if len(token) >= 5 and token.endswith("s") and not token.endswith(("ss", "us", "is")):
        return token[:-1]
    return token


def terms(text: str) -> list[str]:
    normalized = unicodedata.normalize("NFKD", text.lower())
    normalized = "".join(c for c in normalized if not unicodedata.combining(c))
    return [singular(t) for t in re.findall(r"\w+", normalized) if t not in STOP and len(t) > 1]


def glossary_map(glossary: dict[str, list[str]] | None) -> dict[str, set[str]]:
    """Shop-floor word -> the words the POPs use for it, normalized like any other term."""
    mapping: dict[str, set[str]] = {}
    for word, targets in (glossary or {}).items():
        for key in terms(word):
            mapping.setdefault(key, set()).update(t for target in targets for t in terms(target))
    return mapping


def fold_question(text: str) -> str:
    """Key that groups the same question asked with other accents, case or filler words."""
    return " ".join(sorted(set(terms(text))))


def lexical_vector(text: str) -> list[float]:
    """Offline lexical feature hashing; deliberately not a semantic embedding model."""
    vector = [0.0] * 256
    for token, count in Counter(terms(text)).items():
        bucket = int.from_bytes(hashlib.sha256(token.encode()).digest()[:4], "big") % 256
        vector[bucket] += count
    length = math.sqrt(sum(x * x for x in vector)) or 1
    return [x / length for x in vector]


def embed(texts: list[str], settings) -> list[list[float]]:
    if not settings.embedding_model:
        return [lexical_vector(text) for text in texts]
    response = httpx.post(
        f"{settings.llm_base_url.rstrip('/')}/embeddings",
        headers={"Authorization": f"Bearer {settings.llm_api_key}"},
        json={"model": settings.embedding_model, "input": texts},
        timeout=60,
    )
    response.raise_for_status()
    rows = sorted(response.json()["data"], key=lambda row: row["index"])
    if len(rows) != len(texts):
        raise ValueError("Embedding provider returned an incomplete batch")
    if [row["index"] for row in rows] != list(range(len(texts))):
        raise ValueError("Embedding provider returned invalid batch indices")
    vectors = [row["embedding"] for row in rows]
    if not vectors or any(not v or any(not math.isfinite(x) for x in v) for v in vectors):
        raise ValueError("Invalid embedding vector")
    if len({len(vector) for vector in vectors}) != 1:
        raise ValueError("Embedding provider returned inconsistent dimensions")
    return vectors


def profile(settings) -> str:
    # v3: POPs are indexed per section, with title and station as evidence, and plurals
    # reduced. Vectors from v2 were computed over other text and must be rebuilt.
    return settings.embedding_model or "lexical-hash-v3"


def evidence(doc_title: str, meta: dict, section: str, text: str, symptom: str = "") -> str:
    """What the search reads for a chunk: the words a person on the line would use.

    ``symptom`` is the POP's "Quando usar" text. It describes the problem the whole POP
    solves, so every section carries it: "massa fria" lives there, "água da batida" in
    the steps, and the question needs both to land on the right POP.
    """
    parts = (doc_title, meta.get("estacao", ""), section, text, symptom)
    return "\n".join(part for part in parts if part)


def symptom_of(content: str, section: str = "") -> str:
    card = pops.structure(content) if pops.is_pop(content) else {}
    text = card.get("quando_usar", "")
    return "" if pops.fold(section) == "quando usar" else text


def split_chunks(text: str, size: int = 900) -> list[str]:
    chunks, current = [], ""
    for paragraph in re.split(r"\n\s*\n", text.strip()):
        for offset in range(0, len(paragraph), size):
            part = paragraph[offset : offset + size]
            if len(current) + len(part) + 2 > size and current:
                chunks.append(current)
                current = ""
            current = (current + "\n\n" + part).strip()
    if current:
        chunks.append(current)
    return chunks


def index_document(session, document_id: str, revision: int, settings) -> bool:
    # Lock serializes duplicate deliveries and updates on PostgreSQL. A repeated
    # event for an indexed revision is a no-op; old events cannot overwrite it.
    doc = session.scalar(select(Document).where(Document.id == document_id).with_for_update())
    if not doc or doc.revision != revision or doc.indexed_revision == revision:
        return False
    parts = pops.chunks(doc.content, doc.title) or [("", t) for t in split_chunks(doc.content)]
    meta = doc.meta or {}
    vectors = embed(
        [
            evidence(doc.title, meta, name, text, symptom_of(doc.content, name))
            for name, text in parts
        ],
        settings,
    )
    session.execute(delete(Chunk).where(Chunk.document_id == doc.id))
    for i, ((name, text), vector) in enumerate(zip(parts, vectors, strict=True)):
        session.add(
            Chunk(
                id=f"{doc.id}:{revision}:{i}",
                document_id=doc.id,
                tenant=doc.tenant,
                revision=revision,
                section=name[:120],
                text=text,
                vector=vector,
                embedding_profile=profile(settings),
            )
        )
    doc.status, doc.indexed_revision = "ready", revision
    return True


# Below this share of the question's evidence (weighted by rarity), a chunk is not an
# answer. Measured on evals/retrieval.json; see the README results.
MIN_EVIDENCE = 0.35
STATION_BOOST = 0.15


def retrieve(
    session,
    tenant: str,
    question: str,
    settings,
    limit: int = 4,
    station: str = "",
    glossary: dict[str, list[str]] | None = None,
) -> list[dict]:
    query_terms = set(terms(question))
    if not query_terms:
        return []
    query_vector = embed([question], settings)[0]
    rows = session.execute(
        select(Chunk, Document)
        .join(Document, Chunk.document_id == Document.id)
        .where(
            Chunk.tenant == tenant,
            Document.tenant == tenant,
            Document.status == "ready",
            Chunk.revision == Document.revision,
            Chunk.embedding_profile == profile(settings),
        )
    ).all()
    symptoms: dict[str, str] = {}
    bags = []
    for chunk, doc in rows:
        if doc.id not in symptoms:
            symptoms[doc.id] = symptom_of(doc.content)
        symptom = "" if pops.fold(chunk.section) == "quando usar" else symptoms[doc.id]
        bags.append(
            set(terms(evidence(doc.title, doc.meta or {}, chunk.section, chunk.text, symptom)))
        )
    # Rarity weights over this tenant's chunks. A word in every POP ("pão", "registre")
    # says little; a word in no POP ("refeitório") weighs the most, so a question about
    # it cannot be answered by the common words it shares with the corpus.
    total = len(bags)
    # Each question word also matches the words the line glossary maps it to.
    synonyms = glossary_map(glossary)
    options = {t: {t} | synonyms.get(t, set()) for t in query_terms}
    df = {t: sum(bool(options[t] & bag) for bag in bags) for t in query_terms}
    weight = {t: math.log((total + 1) / (df[t] + 1)) + 1 for t in query_terms}
    weight_sum = sum(weight.values())
    # The question's topic is a word no document has ("refeitório"): the words it shares
    # with the corpus ("horário") must outweigh it, or the corpus has no answer.
    unknown = max((weight[t] for t in query_terms if df[t] == 0), default=0)
    scored = []
    for (chunk, doc), bag in zip(rows, bags, strict=True):
        if len(query_vector) != len(chunk.vector):
            continue
        matched = sum(weight[t] for t in query_terms if options[t] & bag)
        overlap = matched / weight_sum
        denominator = math.sqrt(sum(x * x for x in query_vector) * sum(x * x for x in chunk.vector))
        cosine = sum(a * b for a, b in zip(query_vector, chunk.vector, strict=True)) / (
            denominator or 1
        )
        # Offline mode requires real word evidence, avoiding hash-collision matches.
        if not settings.embedding_model and (overlap < MIN_EVIDENCE or matched <= unknown):
            continue
        if settings.embedding_model and overlap == 0 and cosine < 0.5:
            continue
        meta = doc.meta or {}
        score = 0.65 * overlap + 0.35 * max(0, cosine)
        if station and meta.get("estacao") == station:
            score += STATION_BOOST
        scored.append(
            {
                "id": chunk.id,
                "document_id": doc.id,
                "title": doc.title,
                "source": doc.source,
                "revision": chunk.revision,
                "section": chunk.section,
                "code": meta.get("codigo", ""),
                "station": meta.get("estacao", ""),
                "kind": meta.get("tipo", ""),
                "text": chunk.text,
                "score": round(score, 4),
            }
        )
    return sorted(scored, key=lambda row: (-row["score"], row["id"]))[:limit]
