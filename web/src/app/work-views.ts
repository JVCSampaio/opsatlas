import { Component, computed, inject, signal } from "@angular/core";
import { Icon, StationArt } from "./art";
import { Store } from "./state";
import type { Contribution, ContributionKind } from "./types";

export function ago(iso: string): string {
  const minutes = Math.max(
    0,
    Math.round((Date.now() - new Date(iso).getTime()) / 60_000),
  );
  if (minutes < 1) return "agora";
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  return `há ${Math.round(hours / 24)} d`;
}

/** What the operator knows and the POP does not say yet. */
@Component({
  selector: "ops-contribute",
  standalone: true,
  imports: [Icon, StationArt],
  template: `
    @if (sent(); as row) {
      <div class="done" role="status">
        <ops-icon name="circle-check" />
        <div>
          <h2>
            {{
              row.kind === "dica"
                ? "Dica enviada para o líder"
                : "Ocorrência registrada"
            }}
          </h2>
          <p>
            {{
              row.kind === "dica"
                ? "Ela só aparece nas respostas depois que o líder ou a Qualidade aprovar."
                : "O líder do turno vê na fila de revisão e marca quando tratar."
            }}
          </p>
          <div class="actions">
            <button
              type="button"
              class="btn btn-primary"
              (click)="store.go('linha')"
            >
              Voltar para a linha
            </button>
            <button type="button" class="btn" (click)="reset()">
              Registrar outra
            </button>
          </div>
        </div>
      </div>
    } @else {
      <form class="panel" (submit)="$event.preventDefault(); send()">
        <div class="choice" role="group" aria-label="Tipo">
          <button
            type="button"
            [attr.aria-pressed]="kind() === 'ocorrencia'"
            (click)="kind.set('ocorrencia')"
          >
            <ops-icon name="alert" />
            <span
              ><b>Ocorrência</b
              ><span class="sub">Algo que aconteceu na linha agora</span></span
            >
          </button>
          <button
            type="button"
            [attr.aria-pressed]="kind() === 'dica'"
            (click)="kind.set('dica')"
          >
            <ops-icon name="lightbulb" />
            <span
              ><b>Dica</b
              ><span class="sub"
                >Algo que funciona e devia virar regra</span
              ></span
            >
          </button>
        </div>

        <div class="field">
          <span id="station-label">Estação</span>
          <div
            class="station-chips"
            role="group"
            aria-labelledby="station-label"
          >
            @for (s of store.stations(); track s.id) {
              <button
                type="button"
                class="chip"
                [attr.aria-pressed]="station() === s.id"
                (click)="station.set(s.id)"
              >
                <ops-station-art [station]="s.id" [size]="24" />{{ s.nome }}
              </button>
            }
          </div>
        </div>

        <label class="field">
          {{
            kind() === "dica" ? "O que você faz e por quê" : "O que aconteceu"
          }}
          <textarea
            name="text"
            [value]="text()"
            (input)="text.set($any($event.target).value)"
            [placeholder]="
              kind() === 'dica'
                ? 'Ex.: antes de mexer na zona 3, confiro o exaustor, porque...'
                : 'Ex.: alarme 31 no painel do forno às 14h, esteira parou duas vezes'
            "
          ></textarea>
        </label>

        <label class="field">
          Turno
          <select
            name="author"
            [value]="author()"
            (change)="author.set($any($event.target).value)"
          >
            <option value="">Não informar</option>
            <option>Turno A</option>
            <option>Turno B</option>
            <option>Turno C</option>
          </select>
        </label>

        @if (error()) {
          <p class="error form-error" role="alert">{{ error() }}</p>
        }
        <div class="actions">
          <button type="submit" class="btn btn-primary" [disabled]="busy()">
            <ops-icon name="send" />{{
              kind() === "dica" ? "Enviar para o líder" : "Registrar ocorrência"
            }}
          </button>
        </div>
      </form>
    }
  `,
})
export class Contribute {
  store = inject(Store);
  readonly kind = signal<ContributionKind>("ocorrencia");
  readonly station = signal("geral");
  readonly text = signal("");
  readonly author = signal("");
  readonly busy = signal(false);
  readonly error = signal("");
  readonly sent = signal<Contribution | null>(null);

  constructor() {
    const prefill = this.store.prefill();
    if (prefill) {
      this.kind.set(prefill.kind);
      this.station.set(prefill.station);
      this.text.set(`Perguntei "${prefill.text}" e não havia POP. `);
      this.store.prefill.set(null);
    }
  }

  async send() {
    if (this.text().trim().length < 10) {
      this.error.set(
        "Escreva pelo menos uma frase, para o líder entender sem ter que perguntar.",
      );
      return;
    }
    this.busy.set(true);
    this.error.set("");
    try {
      const row = await this.store.backend.contribute({
        kind: this.kind(),
        station: this.station(),
        text: this.text().trim(),
        author: this.author(),
      });
      this.sent.set(row);
      await this.store.loadContributions();
    } catch (e) {
      this.error.set(
        e instanceof Error ? e.message : "Não foi possível enviar.",
      );
    } finally {
      this.busy.set(false);
    }
  }

  reset() {
    this.sent.set(null);
    this.text.set("");
  }
}

const REVIEWER = "opsatlas-reviewer";

/** The leader's queue: a tip becomes knowledge only here. */
@Component({
  selector: "ops-review",
  standalone: true,
  imports: [Icon],
  template: `
    <div class="reviewer">
      <label class="field">
        Quem está revisando
        <input
          name="reviewer"
          autocomplete="name"
          placeholder="Nome e função, ex.: Carla, líder do turno B"
          [value]="reviewer()"
          (input)="setReviewer($any($event.target).value)"
        />
      </label>
      @if (!canReview()) {
        <p class="notice">
          <ops-icon name="alert" />O nome fica registrado em cada decisão.
        </p>
      }
    </div>
    @if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    }

    <h2 class="section-title" style="margin-top:0">
      Esperando revisão <small>{{ pending().length }}</small>
    </h2>
    @if (pending().length) {
      <div class="queue">
        @for (c of pending(); track c.id) {
          <article class="item">
            <div>
              <div class="item-head">
                <span
                  class="kind"
                  [class.kind-tip]="c.kind === 'dica'"
                  [class.kind-event]="c.kind === 'ocorrencia'"
                >
                  <ops-icon
                    [name]="c.kind === 'dica' ? 'lightbulb' : 'alert'"
                  />{{ c.kind === "dica" ? "Dica" : "Ocorrência" }}
                </span>
                <span>{{ stationName(c.station) }}</span>
                <span
                  >· {{ c.author || "Sem turno" }} ·
                  {{ when(c.created_at) }}</span
                >
                @if (c.simulated) {
                  <span class="sim">exemplo</span>
                }
              </div>
              <p class="item-text">{{ c.text }}</p>
            </div>
            <div class="item-actions">
              @if (c.kind === "dica") {
                <button
                  type="button"
                  class="btn"
                  [disabled]="!canReview() || busy()"
                  (click)="decide(c, 'recusar')"
                >
                  <ops-icon name="x" />Recusar
                </button>
                <button
                  type="button"
                  class="btn btn-safe"
                  [disabled]="!canReview() || busy()"
                  (click)="decide(c, 'aprovar')"
                >
                  <ops-icon name="check" />Aprovar
                </button>
              } @else {
                <button
                  type="button"
                  class="btn btn-safe"
                  [disabled]="!canReview() || busy()"
                  (click)="decide(c, 'tratar')"
                >
                  <ops-icon name="check" />Marcar como tratada
                </button>
              }
            </div>
          </article>
        }
      </div>
    } @else {
      <div class="empty">
        <ops-icon name="circle-check" />
        <strong>Fila zerada</strong>
        <p>Nada esperando revisão agora.</p>
      </div>
    }

    @if (reviewed().length) {
      <h2 class="section-title">
        Revisadas <small>{{ reviewed().length }}</small>
      </h2>
      <div class="queue">
        @for (c of reviewed(); track c.id) {
          <article class="item">
            <div>
              <div class="item-head">
                <span
                  class="kind"
                  [class.kind-tip]="c.kind === 'dica'"
                  [class.kind-event]="c.kind === 'ocorrencia'"
                >
                  {{ c.kind === "dica" ? "Dica" : "Ocorrência" }}
                </span>
                <span>{{ stationName(c.station) }}</span>
              </div>
              <p class="item-text">{{ c.text }}</p>
            </div>
            <span
              class="status"
              [class.status-ok]="c.status !== 'recusada'"
              [class.status-no]="c.status === 'recusada'"
            >
              <ops-icon
                [name]="c.status === 'recusada' ? 'x' : 'circle-check'"
              />
              {{ label(c) }}
            </span>
          </article>
        }
      </div>
    }
  `,
})
export class Review {
  store = inject(Store);
  readonly reviewer = signal(localStorage.getItem(REVIEWER) ?? "");
  readonly busy = signal(false);
  readonly error = signal("");
  readonly canReview = computed(() => this.reviewer().trim().length >= 2);
  readonly pending = computed(() =>
    this.store.contributions().filter((c) => c.status === "pendente"),
  );
  readonly reviewed = computed(() =>
    this.store.contributions().filter((c) => c.status !== "pendente"),
  );
  when = ago;

  setReviewer(value: string) {
    this.reviewer.set(value);
    localStorage.setItem(REVIEWER, value);
  }

  stationName(id: string) {
    return this.store.stations().find((s) => s.id === id)?.nome ?? id;
  }

  label(c: Contribution) {
    const verb = {
      aprovada: "Aprovada",
      tratada: "Tratada",
      recusada: "Recusada",
      pendente: "",
    }[c.status];
    const tail = c.status === "aprovada" ? " · já aparece nas respostas" : "";
    return `${verb} por ${c.reviewer}${tail}`;
  }

  async decide(c: Contribution, decision: "aprovar" | "recusar" | "tratar") {
    this.busy.set(true);
    this.error.set("");
    try {
      await this.store.backend.review(c.id, decision, this.reviewer().trim());
      await Promise.all([
        this.store.loadContributions(),
        this.store.loadDocuments(),
      ]);
    } catch (e) {
      this.error.set(
        e instanceof Error ? e.message : "Não foi possível salvar a decisão.",
      );
    } finally {
      this.busy.set(false);
    }
  }
}
