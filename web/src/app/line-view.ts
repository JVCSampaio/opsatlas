import {
  Component,
  OnDestroy,
  computed,
  inject,
  input,
  signal,
} from "@angular/core";
import { Icon, StationArt } from "./art";
import { EmergencyView, PopCard } from "./cards";
import { Store } from "./state";

/** The line as the product's map: stations in the order the bread flows. */
@Component({
  selector: "ops-line-map",
  standalone: true,
  imports: [StationArt],
  template: `
    <nav class="line-map" aria-label="Estações da linha">
      <ul class="stations">
        @for (s of store.stations(); track s.id) {
          <li>
            <button
              type="button"
              class="station"
              [class.station-all]="s.id === 'geral'"
              [attr.aria-pressed]="
                selectable()
                  ? selected() === (s.id === 'geral' ? '' : s.id)
                  : null
              "
              (click)="pick(s.id)"
            >
              <span class="station-disc">
                <ops-station-art [station]="s.id" />
                @if (badges()[s.id]; as n) {
                  <span
                    class="station-badge"
                    [attr.aria-label]="n + ' perguntas sem POP'"
                    >{{ n }}</span
                  >
                }
              </span>
              {{ s.nome }}
            </button>
          </li>
        }
      </ul>
    </nav>
  `,
})
export class LineMap {
  store = inject(Store);
  /** Station id -> number shown on the disc (the manager panel uses it for gaps). */
  badges = input<Record<string, number>>({});
  /** On the manager panel the map reports, it does not hold the operator's selection. */
  selectable = input(true);
  selected = computed(() => this.store.station());

  pick(id: string) {
    this.store.station.set(id === "geral" ? "" : id);
    this.store.clear();
    if (!this.selectable()) this.store.go("linha");
  }
}

interface Recognition {
  lang: string;
  interimResults: boolean;
  onresult:
    | ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void)
    | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
}

@Component({
  selector: "ops-line-view",
  standalone: true,
  imports: [Icon, PopCard, EmergencyView],
  template: `
    <form
      class="ask"
      role="search"
      (submit)="$event.preventDefault(); store.ask()"
    >
      <!-- The mic sits outside the label, or the field would be named "Pergunta Perguntar falando". -->
      <div class="ask-field">
        <ops-icon name="search" />
        <label class="sr-only" for="question">Pergunta</label>
        <input
          id="question"
          type="text"
          name="question"
          autocomplete="off"
          enterkeyhint="search"
          [placeholder]="placeholder()"
          [value]="store.question()"
          (input)="store.question.set($any($event.target).value)"
        />
        @if (voice) {
          <button
            type="button"
            class="mic"
            [attr.aria-pressed]="listening()"
            [attr.aria-label]="
              listening() ? 'Parar de ouvir' : 'Perguntar falando'
            "
            (click)="toggleVoice()"
          >
            <ops-icon name="mic" />
          </button>
        }
      </div>
      <button class="btn btn-primary" type="submit" [disabled]="store.busy()">
        {{ store.busy() ? "Buscando" : "Buscar" }}
      </button>
    </form>
    @if (voiceError()) {
      <p class="notice voice-error">{{ voiceError() }}</p>
    }

    <div class="suggestions" aria-label="Perguntas comuns nesta estação">
      @for (q of suggestions(); track q) {
        <button type="button" class="chip" (click)="store.ask(q)">
          <ops-icon name="arrow-up-right" />{{ q }}
        </button>
      }
    </div>

    @if (store.answer(); as a) {
      <section
        class="result"
        aria-live="polite"
        [attr.aria-label]="'Resposta para: ' + store.asked()"
      >
        @if (a.emergency) {
          <ops-emergency [card]="a.emergency" />
        }
        @if (a.pop) {
          <!-- One card per POP: a new POP starts from zero ticks, with no bar animating down. -->
          @for (pop of [a.pop]; track pop.document_id) {
            <ops-pop-card
              [pop]="pop"
              [citations]="a.emergency ? [] : a.citations"
              [related]="a.related"
              (open)="store.openDocument($event)"
              (report)="store.report(store.asked())"
            />
          }
        } @else if (a.abstained) {
          <div class="abstain">
            <span class="abstain-mark" aria-hidden="true"
              ><ops-icon name="hand"
            /></span>
            <div>
              <h2>Não achei isso nos POPs da {{ store.line()?.nome }}.</h2>
              <p>
                Pare e chame o líder do turno. Sua pergunta entrou na lista de
                POPs que faltam, que a gerência vê no painel.
              </p>
              <div class="actions">
                <button
                  type="button"
                  class="btn btn-primary"
                  (click)="store.report(store.asked())"
                >
                  <ops-icon name="message-plus" />Registrar ocorrência
                </button>
                <button type="button" class="btn" (click)="store.clear()">
                  <ops-icon name="reset" />Fazer outra pergunta
                </button>
              </div>
            </div>
          </div>
        }
      </section>
    } @else {
      <h2 class="section-title">
        POPs {{ fromStation() }}
        <small>{{ library().length }} documentos</small>
      </h2>
      <div class="pop-grid">
        @for (d of library(); track d.document_id) {
          <button
            type="button"
            class="pop-tile"
            (click)="store.openDocument(d.document_id)"
          >
            <span class="row">
              <span class="code">{{ d.code }}</span>
              <span [class]="'kind-' + d.kind">{{ kindName(d.kind) }}</span>
            </span>
            <strong>{{ d.title }}</strong>
          </button>
        }
      </div>
    }
  `,
})
export class LineView implements OnDestroy {
  store = inject(Store);
  readonly listening = signal(false);
  readonly voiceError = signal("");
  private recognition: Recognition | null = null;
  private readonly Speech =
    (window as unknown as Record<string, unknown>)["SpeechRecognition"] ??
    (window as unknown as Record<string, unknown>)["webkitSpeechRecognition"];
  readonly voice = typeof this.Speech === "function";

  readonly suggestions = computed(() => {
    const line = this.store.line();
    if (!line) return [];
    const id = this.store.station();
    return id
      ? (line.estacoes.find((s) => s.id === id)?.perguntas ?? [])
      : [
          line.estacoes[4]?.perguntas[0],
          line.estacoes[7]?.perguntas[1],
          line.geral.perguntas[0],
        ].filter((q): q is string => !!q);
  });
  readonly current = computed(() =>
    this.store
      .stations()
      .find((s) => s.id === (this.store.station() || "geral")),
  );
  readonly placeholder = computed(
    () => `O que está acontecendo ${this.current()?.local ?? "na linha"}?`,
  );
  /** "no forno" -> "do forno", "na masseira" -> "da masseira". */
  readonly fromStation = computed(() =>
    (this.current()?.local ?? "na linha").replace(/^n([oa]) /, "d$1 "),
  );
  readonly library = computed(() => {
    const id = this.store.station();
    return this.store
      .documents()
      .filter((d) => !id || d.station === id || (d.station === "geral" && !id))
      .sort((a, b) => a.code.localeCompare(b.code));
  });

  kindName(kind: string) {
    return (
      (
        {
          qualidade: "Qualidade",
          seguranca: "Segurança",
          operacao: "Operação",
          limpeza: "Limpeza",
          dica: "Dica de operador",
        } as Record<string, string>
      )[kind] ?? kind
    );
  }

  toggleVoice() {
    if (this.listening()) {
      this.recognition?.stop();
      return;
    }
    this.voiceError.set("");
    const recognition = new (this.Speech as new () => Recognition)();
    recognition.lang = "pt-BR";
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      const results = Array.from(event.results);
      this.store.question.set(results.map((r) => r[0].transcript).join(" "));
    };
    recognition.onerror = (event) =>
      this.voiceError.set(
        event.error === "not-allowed"
          ? "O microfone está bloqueado neste navegador. Libere nas configurações do site."
          : "Não deu para ouvir. Tente de novo ou digite a pergunta.",
      );
    recognition.onend = () => {
      this.listening.set(false);
      // Spoken question: search as soon as the person stops talking.
      if (this.store.question().trim().length >= 3 && !this.voiceError())
        void this.store.ask();
    };
    this.recognition = recognition;
    this.listening.set(true);
    recognition.start();
  }

  ngOnDestroy() {
    this.recognition?.stop();
  }
}
