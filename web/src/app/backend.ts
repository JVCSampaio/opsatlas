import { Engine, IndexedChunk, IndexedDoc, SearchConfig } from "./engine";
import type {
  Answer,
  Backend,
  Contribution,
  ContributionKind,
  DocumentSummary,
  Insights,
  Line,
  Pop,
} from "./types";

async function json<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.detail ?? `Erro ${response.status}`);
  }
  return response.json() as Promise<T>;
}

/** The FastAPI service: the full version, with database, audit and metrics. */
export class HttpBackend implements Backend {
  readonly demo = false;
  private headers = { "Content-Type": "application/json", "X-Tenant": "demo" };

  private get<T>(path: string) {
    return fetch(path, { headers: this.headers }).then((r) => json<T>(r));
  }

  private post<T>(path: string, body: unknown = {}) {
    return fetch(path, {
      method: "POST",
      headers: this.headers,
      body: JSON.stringify(body),
    }).then((r) => json<T>(r));
  }

  async seed() {
    await this.post("/api/demo/seed");
  }
  line() {
    return this.get<Line>("/api/line");
  }
  async documentCount() {
    return (await this.get<unknown[]>("/api/documents")).length;
  }
  async documents() {
    const rows =
      await this.get<(Omit<DocumentSummary, "document_id"> & { id: string })[]>(
        "/api/documents",
      );
    return rows.map(({ id, ...rest }) => ({ document_id: id, ...rest }));
  }
  ask(question: string, station: string) {
    return this.post<Answer>("/api/ask", { question, station });
  }
  document(id: string) {
    return this.get<Pop>(`/api/documents/${encodeURIComponent(id)}`);
  }
  contribute(input: {
    kind: ContributionKind;
    station: string;
    text: string;
    author: string;
  }) {
    return this.post<Contribution>("/api/contributions", input);
  }
  contributions() {
    return this.get<Contribution[]>("/api/contributions");
  }
  review(
    id: string,
    decision: "aprovar" | "recusar" | "tratar",
    reviewer: string,
  ) {
    return this.post<Contribution>(
      `/api/contributions/${encodeURIComponent(id)}/review`,
      {
        decision,
        reviewer,
      },
    );
  }
  insights() {
    return this.get<Insights>("/api/insights");
  }
}

interface DemoData {
  search: SearchConfig;
  line: Line;
  glossary: { termos: Record<string, string[]> };
  documents: IndexedDoc[];
  chunks: IndexedChunk[];
  history: {
    question: string;
    station: string;
    abstained: boolean;
    emergency: string;
    document_id: string;
    minutes_ago: number;
  }[];
  contributions: {
    id: string;
    kind: ContributionKind;
    station: string;
    text: string;
    author: string;
    minutes_ago: number;
  }[];
}

interface LoggedQuery {
  question: string;
  station: string;
  abstained: boolean;
  emergency: string;
  document_id: string;
  at: number;
  simulated: boolean;
}

interface Saved {
  queries: LoggedQuery[];
  contributions: Contribution[];
  docs: IndexedDoc[];
  chunks: IndexedChunk[];
}

const STORE = "opsatlas-demo-v1";
const MINUTE = 60_000;

/**
 * The static demo: the same search in the browser over the exported index, with what
 * people add kept in this browser's localStorage. Nothing leaves the device.
 */
export class DemoBackend implements Backend {
  readonly demo = true;
  private data!: DemoData;
  engine!: Engine;
  private saved!: Saved;
  private ready: Promise<void>;

  constructor(private readonly url: string) {
    this.ready = this.load();
  }

  private async load() {
    this.data = await fetch(this.url).then((r) => json<DemoData>(r));
    const loaded = JSON.parse(
      localStorage.getItem(STORE) ?? "null",
    ) as Saved | null;
    this.saved = loaded ?? {
      queries: [],
      contributions: [],
      docs: [],
      chunks: [],
    };
    if (!loaded) {
      const now = Date.now();
      this.saved.contributions = this.data.contributions.map((c) => ({
        ...c,
        status: "pendente",
        reviewer: "",
        note: "",
        document_id: "",
        simulated: true,
        created_at: new Date(now - c.minutes_ago * MINUTE).toISOString(),
        reviewed_at: null,
      }));
    }
    const docs = new Map(
      [...this.data.documents, ...this.saved.docs].map((d) => [
        d.document_id,
        d,
      ]),
    );
    this.engine = new Engine(
      this.data.search,
      docs,
      [...this.data.chunks, ...this.saved.chunks],
      this.data.glossary.termos,
      this.data.line.emergencias,
    );
    (window as unknown as { opsatlasDemo: Engine }).opsatlasDemo = this.engine;
  }

  private persist() {
    localStorage.setItem(STORE, JSON.stringify(this.saved));
  }

  async seed() {
    await this.ready;
  }
  async line() {
    await this.ready;
    return this.data.line;
  }
  async documentCount() {
    await this.ready;
    return this.engine.docs.size;
  }
  async documents(): Promise<DocumentSummary[]> {
    await this.ready;
    return [...this.engine.docs.values()].map(
      ({ document_id, source, code, title, station, kind }) => ({
        document_id,
        source,
        code,
        title,
        station,
        kind,
      }),
    );
  }

  async ask(question: string, station: string): Promise<Answer> {
    await this.ready;
    const started = performance.now();
    const emergency = this.engine.matchEmergency(question);
    const sources = await this.engine.retrieve(question, station);
    const docs = [...this.engine.docs.values()];
    const top = emergency
      ? docs.find((d) => d.source === `pops/${emergency.pop}`)
      : sources.length
        ? this.engine.docs.get(sources[0].document_id)
        : undefined;
    const seen = new Set(top ? [top.document_id] : []);
    const related = sources
      .filter(
        (s) => !seen.has(s.document_id) && (seen.add(s.document_id), true),
      )
      .map((s) => ({
        document_id: s.document_id,
        code: s.code,
        title: s.title,
      }))
      .slice(0, 2);
    const abstained = !sources.length;
    const pop = top && (emergency || !abstained) ? this.strip(top) : null;
    this.saved.queries.push({
      question: question.slice(0, 300),
      station,
      // As in the API: "no POP" means the person got no procedure; a card counts as one.
      abstained: !pop,
      emergency: emergency?.id ?? "",
      document_id: pop?.document_id ?? "",
      at: Date.now(),
      simulated: false,
    });
    this.persist();
    return {
      answer: abstained
        ? "Não encontrei essa resposta nos procedimentos cadastrados."
        : sources[0].text,
      citations: abstained ? [] : [sources[0]],
      abstained,
      mode: "extractive",
      latency_ms: Math.round((performance.now() - started) * 100) / 100,
      pop,
      related: abstained || emergency ? [] : related,
      emergency,
    };
  }

  private strip(doc: IndexedDoc): Pop {
    const { symptom: _symptom, ...pop } = doc;
    return pop;
  }

  async document(id: string) {
    await this.ready;
    const doc = this.engine.docs.get(id);
    if (!doc) throw new Error("Documento não encontrado");
    return this.strip(doc);
  }

  async contribute(input: {
    kind: ContributionKind;
    station: string;
    text: string;
    author: string;
  }) {
    await this.ready;
    const row: Contribution = {
      id: crypto.randomUUID(),
      ...input,
      status: "pendente",
      reviewer: "",
      note: "",
      document_id: "",
      simulated: false,
      created_at: new Date().toISOString(),
      reviewed_at: null,
    };
    this.saved.contributions.unshift(row);
    this.persist();
    return row;
  }

  async contributions() {
    await this.ready;
    return [...this.saved.contributions].sort((a, b) =>
      b.created_at.localeCompare(a.created_at),
    );
  }

  async review(
    id: string,
    decision: "aprovar" | "recusar" | "tratar",
    reviewer: string,
  ) {
    await this.ready;
    const row = this.saved.contributions.find((c) => c.id === id);
    if (!row) throw new Error("Contribuição não encontrada");
    if (row.status !== "pendente")
      throw new Error("Essa contribuição já foi revisada");
    const allowed = row.kind === "dica" ? ["aprovar", "recusar"] : ["tratar"];
    if (!allowed.includes(decision)) {
      throw new Error("Decisão não vale para esse tipo de contribuição");
    }
    row.status = (
      { aprovar: "aprovada", recusar: "recusada", tratar: "tratada" } as const
    )[decision];
    row.reviewer = reviewer;
    row.reviewed_at = new Date().toISOString();
    if (decision === "aprovar") {
      // Same shape the API builds in review(): a tip, labelled as such, never a POP.
      const first = row.text.split(/(?<=[.:!?])\s/)[0];
      const title = `Dica de operador: ${first.slice(0, 80).replace(/[.:]+$/, "")}`;
      const doc: IndexedDoc = {
        document_id: crypto.randomUUID(),
        source: `dicas/${row.id.slice(0, 8)}`,
        code: `DICA-${row.id.slice(0, 6).toUpperCase()}`,
        title,
        station: row.station,
        kind: "dica",
        revision: "1",
        system_revision: 1,
        approved_by: reviewer,
        effective: new Date().toISOString().slice(0, 10),
        ppe: [],
        origin: "operador",
        passos: [],
        outras: [{ titulo: "Dica do operador", texto: row.text }],
        symptom: "",
      };
      const section = "Dica do operador";
      const chunk: IndexedChunk = {
        id: `${doc.document_id}:1:0`,
        document_id: doc.document_id,
        section,
        text: row.text,
        vector: await this.engine.vector(
          this.engine.evidence(doc, section, row.text),
        ),
      };
      this.saved.docs.push(doc);
      this.saved.chunks.push(chunk);
      this.engine.docs.set(doc.document_id, doc);
      this.engine.chunks.push(chunk);
      row.document_id = doc.document_id;
    }
    this.persist();
    return row;
  }

  async insights(): Promise<Insights> {
    await this.ready;
    const days = 7;
    const now = Date.now();
    const since = now - days * 24 * 60 * MINUTE;
    const queries: LoggedQuery[] = [
      ...this.data.history.map((q) => ({
        ...q,
        at: now - q.minutes_ago * MINUTE,
        simulated: true,
      })),
      ...this.saved.queries,
    ].filter((q) => q.at >= since);
    const abstained = queries.filter((q) => q.abstained);
    const byDay = new Map<string, { total: number; abstained: number }>();
    for (const q of queries) {
      const day = new Date(q.at).toISOString().slice(0, 10);
      const row = byDay.get(day) ?? { total: 0, abstained: 0 };
      row.total += 1;
      row.abstained += Number(q.abstained);
      byDay.set(day, row);
    }
    const top = new Map<string, number>();
    queries
      .filter((q) => q.document_id)
      .forEach((q) =>
        top.set(q.document_id, (top.get(q.document_id) ?? 0) + 1),
      );
    const gaps = new Map<
      string,
      { question: string; count: number; station: string }
    >();
    for (const q of [...abstained].sort((a, b) => a.at - b.at)) {
      const key = this.engine.foldQuestion(q.question);
      const gap = gaps.get(key) ?? { question: "", count: 0, station: "" };
      gaps.set(key, {
        question: q.question,
        count: gap.count + 1,
        station: q.station || "geral",
      });
    }
    const contributions = this.saved.contributions;
    const line = this.data.line;
    const statusCount: Insights["contributions"] = {};
    contributions.forEach(
      (c) => (statusCount[c.status] = (statusCount[c.status] ?? 0) + 1),
    );
    return {
      days,
      questions: queries.length,
      answered: queries.length - abstained.length,
      abstained: abstained.length,
      emergencies: queries.filter((q) => q.emergency).length,
      simulated: queries.filter((q) => q.simulated).length,
      by_day: [...byDay.entries()].sort().map(([date, v]) => ({ date, ...v })),
      top_pops: [...top.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .filter(([id]) => this.engine.docs.has(id))
        .map(([id, count]) => {
          const doc = this.engine.docs.get(id)!;
          return { document_id: id, code: doc.code, title: doc.title, count };
        }),
      gaps: [...gaps.values()].sort((a, b) => b.count - a.count).slice(0, 8),
      stations: [...line.estacoes, line.geral].map((s) => {
        const asked = queries.filter((q) => (q.station || "geral") === s.id);
        return {
          id: s.id,
          name: s.nome,
          questions: asked.length,
          gaps: asked.filter((q) => q.abstained).length,
          occurrences: contributions.filter(
            (c) => c.kind === "ocorrencia" && c.station === s.id,
          ).length,
        };
      }),
      contributions: statusCount,
    };
  }

  /** Back to the exported state: clears what this browser added. */
  reset() {
    localStorage.removeItem(STORE);
    location.reload();
  }
}
