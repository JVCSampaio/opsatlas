import {
  Component,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from "@angular/core";
import { CARD_ICON, Icon } from "./art";
import { Store } from "./state";
import type { Citation, EmergencyCard, Pop } from "./types";

export function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return d && m && y ? `${d}/${m}/${y}` : iso;
}

/** The POP the operator came for: big numbered steps they can tick off with a glove. */
@Component({
  selector: "ops-pop-card",
  standalone: true,
  imports: [Icon],
  template: `
    <article class="pop" [attr.aria-label]="pop().code + ' ' + pop().title">
      <div class="pop-main">
        <div class="pop-code">
          <span class="tag" [class.tag-tip]="isTip()">{{ pop().code }}</span>
          <span>{{
            isTip() ? "Dica aprovada" : "Revisão " + pop().revision
          }}</span>
          <span aria-hidden="true">·</span>
          <span>{{ stationName() }}</span>
        </div>
        <h2 class="pop-title">{{ pop().title }}</h2>
        <p class="pop-meta">
          Aprovado por {{ pop().approved_by }}
          @if (pop().effective) {
            · vigente desde {{ date(pop().effective) }}
          }
        </p>

        @if (pop().passos.length) {
          <div class="progress" aria-live="polite">
            <span>{{ done().size }} de {{ pop().passos.length }} feitos</span>
            <span class="progress-bar" aria-hidden="true"
              ><span
                [style.width.%]="(done().size / pop().passos.length) * 100"
              ></span
            ></span>
          </div>
          <ol class="steps">
            @for (step of pop().passos; track $index) {
              <li>
                <button
                  type="button"
                  class="step"
                  [attr.aria-pressed]="done().has($index)"
                  (click)="toggle($index)"
                >
                  <span class="step-n" aria-hidden="true">{{
                    $index + 1
                  }}</span>
                  <span class="step-text">{{ step }}</span>
                  <span class="step-check" aria-hidden="true"
                    ><ops-icon name="check"
                  /></span>
                  <span class="sr-only">{{
                    done().has($index) ? "feito" : "a fazer"
                  }}</span>
                </button>
              </li>
            }
          </ol>
        } @else {
          @for (part of pop().outras; track part.titulo) {
            <p class="pop-body">{{ part.texto }}</p>
          }
        }
      </div>

      <aside class="pop-side">
        @if (pop().ppe.length) {
          <section>
            <h3 class="side-title">EPI obrigatório</h3>
            <div class="ppe">
              @for (item of pop().ppe; track item) {
                <span><ops-icon name="hard-hat" />{{ capital(item) }}</span>
              }
            </div>
          </section>
        }
        @if (pop().atencao) {
          <section class="caution">
            <h3 class="side-title"><ops-icon name="alert" />Atenção</h3>
            <p>{{ pop().atencao }}</p>
          </section>
        }
        @if (pop().se_nao_resolver) {
          <section class="escalate">
            <h3 class="side-title">Se não resolver</h3>
            <p>{{ pop().se_nao_resolver }}</p>
            <button type="button" class="btn" (click)="report.emit()">
              <ops-icon name="message-plus" />Registrar ocorrência
            </button>
          </section>
        }
        @if (citations().length) {
          <details class="sources">
            <summary>
              <ops-icon name="file" />De onde veio esta resposta
            </summary>
            @for (c of citations(); track c.id) {
              <div class="source">
                <strong>{{ c.code }} · {{ c.section || "Trecho" }}</strong
                >{{ c.text }}
              </div>
            }
          </details>
        }
        @if (related().length) {
          <section>
            <h3 class="side-title">Também pode ajudar</h3>
            <div class="related">
              @for (r of related(); track r.document_id) {
                <button
                  type="button"
                  class="link-row"
                  (click)="open.emit(r.document_id)"
                >
                  <span class="code">{{ r.code }}</span>
                  <span class="grow">{{ r.title }}</span>
                  <ops-icon name="arrow-up-right" />
                </button>
              }
            </div>
          </section>
        }
      </aside>
    </article>
  `,
})
export class PopCard {
  pop = input.required<Pop>();
  citations = input<Citation[]>([]);
  related = input<{ document_id: string; code: string; title: string }[]>([]);
  open = output<string>();
  report = output<void>();
  private store = inject(Store);

  readonly done = signal(new Set<number>());
  readonly isTip = computed(() => this.pop().origin === "operador");
  readonly stationName = computed(
    () =>
      this.store.stations().find((s) => s.id === this.pop().station)?.nome ??
      "Toda a linha",
  );
  date = formatDate;
  capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

  constructor() {
    // A new POP starts with nothing ticked.
    effect(() => {
      this.pop();
      this.done.set(new Set());
    });
  }

  toggle(index: number) {
    const next = new Set(this.done());
    if (next.has(index)) next.delete(index);
    else next.add(index);
    this.done.set(next);
  }
}

/** A fixed, approved emergency card. Never generated text. */
@Component({
  selector: "ops-emergency",
  standalone: true,
  imports: [Icon],
  template: `
    <article
      class="emergency"
      role="alert"
      [attr.aria-label]="'Emergência: ' + card().titulo"
    >
      <h2 class="emergency-head">
        <ops-icon [name]="icon()" />{{ card().titulo }}
      </h2>
      <div class="emergency-body">
        <ol class="steps">
          @for (step of card().passos; track $index) {
            <li>
              <div class="step">
                <span class="step-n" aria-hidden="true">{{ $index + 1 }}</span>
                <span class="step-text">{{ step }}</span>
              </div>
            </li>
          }
        </ol>
        <div class="calls">
          <h3 class="side-title">Chame agora</h3>
          @for (c of card().chamar; track c.quem) {
            <div class="call">
              <span>{{ c.quem }}</span
              ><b
                ><ops-icon name="phone" /><span class="sr-only">ramal</span
                >{{ c.ramal }}</b
              >
            </div>
          }
          <div class="dont">
            <h3 class="side-title"><ops-icon name="ban" /> Não faça</h3>
            <ul>
              @for (d of card().nao_faca; track d) {
                <li>{{ d }}</li>
              }
            </ul>
          </div>
        </div>
      </div>
    </article>
  `,
})
export class EmergencyView {
  card = input.required<EmergencyCard>();
  icon = computed(() => CARD_ICON[this.card().id] ?? "siren");
}

/** Full-screen sheet behind the red button: six cards, no typing needed. */
@Component({
  selector: "ops-emergency-sheet",
  standalone: true,
  imports: [Icon, EmergencyView],
  host: { "(document:keydown.escape)": "close()" },
  template: `
    <div
      class="sheet"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sos-title"
    >
      <div class="sheet-panel">
        <div class="sheet-head">
          @if (card()) {
            <button type="button" class="btn" (click)="store.sosCard.set('')">
              <ops-icon name="arrow-left" />Voltar
            </button>
          }
          <span id="sos-title">Emergência</span>
          <button
            type="button"
            class="btn"
            (click)="close()"
            aria-label="Fechar emergência"
          >
            <ops-icon name="x" />Fechar
          </button>
        </div>
        @if (card(); as c) {
          <div class="sheet-body">
            <ops-emergency [card]="c" />
            @if (c.pop) {
              <button
                type="button"
                class="btn sheet-pop"
                (click)="openPop(c.pop)"
              >
                <ops-icon name="book" />Ver o {{ c.pop }}
              </button>
            }
          </div>
        } @else if (store.line()?.emergencias?.length) {
          <div class="cards">
            @for (c of store.line()?.emergencias ?? []; track c.id) {
              <button
                type="button"
                class="card-btn"
                (click)="store.sosCard.set(c.id)"
              >
                <ops-icon [name]="iconFor(c.id)" />{{ c.titulo }}
              </button>
            }
          </div>
        } @else {
          <!-- Never an empty sheet: first use with the server down still says what to do. -->
          <div class="sheet-body">
            <div class="emergency" role="alert">
              <h2 class="emergency-head">
                <ops-icon name="siren" />Sem os cartões neste aparelho
              </h2>
              <div class="emergency-body offline">
                <ol class="steps">
                  <li>
                    <div class="step">
                      <span class="step-n" aria-hidden="true">1</span
                      ><span class="step-text"
                        >Aperte a parada de emergência da máquina, se for
                        seguro.</span
                      >
                    </div>
                  </li>
                  <li>
                    <div class="step">
                      <span class="step-n" aria-hidden="true">2</span
                      ><span class="step-text"
                        >Acione o alarme e ligue para a brigada pelo ramal do
                        quadro da linha.</span
                      >
                    </div>
                  </li>
                  <li>
                    <div class="step">
                      <span class="step-n" aria-hidden="true">3</span
                      ><span class="step-text">Avise o líder do turno.</span>
                    </div>
                  </li>
                </ol>
              </div>
            </div>
          </div>
        }
        <p class="notice sheet-note">
          <ops-icon name="alert" />{{ store.line()?.aviso_emergencias }}
        </p>
      </div>
    </div>
  `,
})
export class EmergencySheet {
  store = inject(Store);
  card = computed(
    () =>
      this.store
        .line()
        ?.emergencias.find((c) => c.id === this.store.sosCard()) ?? null,
  );
  iconFor = (id: string) => CARD_ICON[id] ?? "siren";
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    // A modal takes the focus with it, or keyboard and switch users stay behind it.
    afterNextRender(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>(".card-btn, .sheet-head .btn")
        ?.focus(),
    );
  }

  close() {
    this.store.sos.set(false);
    this.store.sosCard.set("");
    document.querySelector<HTMLElement>(".sos")?.focus();
  }

  openPop(code: string) {
    const doc = this.store.documents().find((d) => d.code === code);
    if (doc) void this.store.openDocument(doc.document_id);
  }
}
