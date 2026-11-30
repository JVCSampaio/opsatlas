// Browser port of src/opsatlas/retrieval.py and pops.match_emergency, for the static demo.
// Constants and indexed vectors come from scripts/export_demo.py, so the rules live in
// Python; this file only re-runs them. The e2e test checks both give the same 30/30.
import type { Citation, EmergencyCard, Pop } from "./types";

export interface SearchConfig {
  profile: string;
  stop: string[];
  plurals: [string, string, number][];
  min_evidence: number;
  station_boost: number;
  dimensions: number;
}

export interface IndexedDoc extends Pop {
  symptom: string;
}

export interface IndexedChunk {
  id: string;
  document_id: string;
  section: string;
  text: string;
  vector: number[];
}

export function fold(text: string): string {
  return text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
}

export class Engine {
  private readonly stop: Set<string>;
  private readonly synonyms: Map<string, Set<string>>;
  private readonly hashCache = new Map<string, number>();

  constructor(
    readonly config: SearchConfig,
    readonly docs: Map<string, IndexedDoc>,
    readonly chunks: IndexedChunk[],
    glossary: Record<string, string[]>,
    readonly cards: EmergencyCard[],
  ) {
    this.stop = new Set(config.stop);
    this.synonyms = new Map();
    for (const [word, targets] of Object.entries(glossary)) {
      for (const key of this.terms(word)) {
        const set = this.synonyms.get(key) ?? new Set<string>();
        targets.forEach((target) =>
          this.terms(target).forEach((t) => set.add(t)),
        );
        this.synonyms.set(key, set);
      }
    }
  }

  singular(token: string): string {
    for (const [suffix, replacement, size] of this.config.plurals) {
      if (token.length >= size && token.endsWith(suffix)) {
        return token.slice(0, -suffix.length) + replacement;
      }
    }
    if (
      token.length >= 5 &&
      token.endsWith("s") &&
      !["ss", "us", "is"].some((end) => token.endsWith(end))
    ) {
      return token.slice(0, -1);
    }
    return token;
  }

  terms(text: string): string[] {
    const words = fold(text).match(/[\p{L}\p{N}_]+/gu) ?? [];
    return words
      .filter((t) => !this.stop.has(t) && t.length > 1)
      .map((t) => this.singular(t));
  }

  foldQuestion(text: string): string {
    return [...new Set(this.terms(text))].sort().join(" ");
  }

  private async bucket(token: string): Promise<number> {
    const cached = this.hashCache.get(token);
    if (cached !== undefined) return cached;
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(token),
    );
    const value =
      new DataView(digest).getUint32(0, false) % this.config.dimensions;
    this.hashCache.set(token, value);
    return value;
  }

  async vector(text: string): Promise<number[]> {
    const counts = new Map<string, number>();
    for (const t of this.terms(text)) counts.set(t, (counts.get(t) ?? 0) + 1);
    const vector = new Array<number>(this.config.dimensions).fill(0);
    for (const [token, count] of counts)
      vector[await this.bucket(token)] += count;
    const length = Math.sqrt(vector.reduce((sum, x) => sum + x * x, 0)) || 1;
    return vector.map((x) => x / length);
  }

  evidence(doc: IndexedDoc, section: string, text: string): string {
    const symptom = fold(section) === "quando usar" ? "" : doc.symptom;
    return [doc.title, doc.station, section, text, symptom]
      .filter(Boolean)
      .join("\n");
  }

  matchEmergency(question: string): EmergencyCard | null {
    const folded = ` ${(fold(question).match(/[\p{L}\p{N}_]+/gu) ?? []).join(" ")} `;
    return (
      this.cards.find((card) =>
        card.gatilhos.some((trigger) => folded.includes(` ${fold(trigger)} `)),
      ) ?? null
    );
  }

  async retrieve(
    question: string,
    station = "",
    limit = 4,
  ): Promise<Citation[]> {
    const queryTerms = [...new Set(this.terms(question))];
    if (!queryTerms.length) return [];
    const queryVector = await this.vector(question);
    const rows = this.chunks
      .map((chunk) => ({ chunk, doc: this.docs.get(chunk.document_id)! }))
      .filter((row) => row.doc);
    const bags = rows.map(
      ({ chunk, doc }) =>
        new Set(this.terms(this.evidence(doc, chunk.section, chunk.text))),
    );
    const options = new Map(
      queryTerms.map((t) => [t, new Set([t, ...(this.synonyms.get(t) ?? [])])]),
    );
    const hits = (t: string, bag: Set<string>) =>
      [...options.get(t)!].some((option) => bag.has(option));
    const df = new Map(
      queryTerms.map((t) => [t, bags.filter((bag) => hits(t, bag)).length]),
    );
    const weight = new Map(
      queryTerms.map((t) => [
        t,
        Math.log((bags.length + 1) / (df.get(t)! + 1)) + 1,
      ]),
    );
    const weightSum = [...weight.values()].reduce((a, b) => a + b, 0);
    const unknown = Math.max(
      0,
      ...queryTerms.filter((t) => df.get(t) === 0).map((t) => weight.get(t)!),
    );
    const queryNorm = queryVector.reduce((s, x) => s + x * x, 0);
    const scored: Citation[] = [];
    rows.forEach(({ chunk, doc }, i) => {
      const matched = queryTerms
        .filter((t) => hits(t, bags[i]))
        .reduce((sum, t) => sum + weight.get(t)!, 0);
      const overlap = matched / weightSum;
      if (overlap < this.config.min_evidence || matched <= unknown) return;
      const norm =
        Math.sqrt(queryNorm * chunk.vector.reduce((s, x) => s + x * x, 0)) || 1;
      const cosine =
        queryVector.reduce((s, x, k) => s + x * chunk.vector[k], 0) / norm;
      let score = 0.65 * overlap + 0.35 * Math.max(0, cosine);
      if (station && doc.station === station)
        score += this.config.station_boost;
      scored.push({
        id: chunk.id,
        document_id: doc.document_id,
        title: doc.title,
        source: doc.source,
        revision: doc.system_revision,
        section: chunk.section,
        code: doc.code,
        station: doc.station,
        kind: doc.kind,
        text: chunk.text,
        score: Math.round(score * 1e4) / 1e4,
      });
    });
    return scored
      .sort(
        (a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      )
      .slice(0, limit);
  }
}
