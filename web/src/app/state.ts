import { Injectable, computed, signal } from "@angular/core";
import { environment } from "../environments/environment";
import { DemoBackend, HttpBackend } from "./backend";
import type {
  Answer,
  Backend,
  Contribution,
  DocumentSummary,
  Insights,
  Line,
  Pop,
} from "./types";

const LINE_CACHE = "opsatlas-line";

export type View = "linha" | "registrar" | "revisar" | "painel";

@Injectable({ providedIn: "root" })
export class Store {
  readonly backend: Backend = environment.demo
    ? new DemoBackend("demo/data.json")
    : new HttpBackend();

  readonly view = signal<View>("linha");
  readonly line = signal<Line | null>(null);
  readonly station = signal("");
  readonly question = signal("");
  readonly answer = signal<Answer | null>(null);
  readonly asked = signal("");
  readonly busy = signal(false);
  readonly error = signal("");
  readonly sos = signal(false);
  readonly sosCard = signal<string>("");
  readonly drawer = signal<Pop | null>(null);
  readonly documents = signal<DocumentSummary[]>([]);
  readonly contributions = signal<Contribution[]>([]);
  readonly insights = signal<Insights | null>(null);
  readonly prefill = signal<{
    kind: "dica" | "ocorrencia";
    station: string;
    text: string;
  } | null>(null);

  readonly stations = computed(() => {
    const line = this.line();
    return line ? [line.geral, ...line.estacoes] : [];
  });
  readonly stationName = computed(
    () =>
      this.stations().find((s) => s.id === this.station())?.nome ??
      "Toda a linha",
  );
  readonly pending = computed(
    () => this.contributions().filter((c) => c.status === "pendente").length,
  );

  async start() {
    // The emergency cards must open even when the server is down: the last line this
    // tablet loaded is kept on the device and used until the server answers again.
    const cached = localStorage.getItem(LINE_CACHE);
    if (cached) this.line.set(JSON.parse(cached) as Line);
    try {
      // The demo line ships with the app: load it the first time someone opens it.
      if ((await this.backend.documentCount()) === 0) await this.backend.seed();
      const line = await this.backend.line();
      this.line.set(line);
      localStorage.setItem(LINE_CACHE, JSON.stringify(line));
      await Promise.all([this.loadDocuments(), this.loadContributions()]);
    } catch (e) {
      this.fail(e);
    }
  }

  private fail(e: unknown) {
    // fetch() rejects with an English TypeError when the network is down.
    const offline = e instanceof TypeError || !navigator.onLine;
    this.error.set(
      offline
        ? "Sem conexão com o servidor. Os cartões de emergência continuam no botão vermelho."
        : e instanceof Error
          ? e.message
          : "Algo deu errado. Tente de novo.",
    );
  }

  async loadDocuments() {
    this.documents.set(await this.backend.documents());
  }

  async loadContributions() {
    this.contributions.set(await this.backend.contributions());
  }

  async loadInsights() {
    try {
      this.insights.set(await this.backend.insights());
    } catch (e) {
      this.fail(e);
    }
  }

  async ask(question = this.question()) {
    const text = question.trim();
    if (text.length < 3) return;
    this.question.set(text);
    this.busy.set(true);
    this.error.set("");
    try {
      this.answer.set(await this.backend.ask(text, this.station()));
      this.asked.set(text);
    } catch (e) {
      this.fail(e);
    } finally {
      this.busy.set(false);
    }
  }

  async openDocument(id: string) {
    try {
      this.drawer.set(await this.backend.document(id));
    } catch (e) {
      this.fail(e);
    }
  }

  clear() {
    this.answer.set(null);
    this.asked.set("");
    this.question.set("");
  }

  go(view: View) {
    this.view.set(view);
    this.error.set("");
    if (view === "painel") void this.loadInsights();
    if (view === "revisar") void this.loadContributions();
    scrollTo({ top: 0 });
  }

  report(text: string) {
    this.prefill.set({
      kind: "ocorrencia",
      station: this.station() || "geral",
      text,
    });
    this.go("registrar");
  }
}
