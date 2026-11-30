import { Component, computed, inject, signal } from "@angular/core";
import { Icon } from "./art";
import { LineMap } from "./line-view";
import { Store } from "./state";

const WEEKDAY = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** One stacked column per day: answered from a POP, then without a POP. */
@Component({
  selector: "ops-day-chart",
  standalone: true,
  template: `
    <div class="chart" (mouseleave)="hover.set(-1)">
      <svg
        [attr.viewBox]="'0 0 ' + W + ' ' + H"
        role="img"
        [attr.aria-label]="summary()"
      >
        @for (t of ticks(); track t) {
          <line
            class="grid"
            [attr.x1]="PAD_L"
            [attr.x2]="W"
            [attr.y1]="y(t)"
            [attr.y2]="y(t)"
          />
          <text [attr.x]="PAD_L - 8" [attr.y]="y(t) + 4" text-anchor="end">
            {{ t }}
          </text>
        }
        <line
          class="baseline"
          [attr.x1]="PAD_L"
          [attr.x2]="W"
          [attr.y1]="y(0)"
          [attr.y2]="y(0)"
        />
        @for (d of days(); track d.date; let i = $index) {
          <g>
            <!-- Hit target is the whole band, wider than the 24px mark. -->
            <rect
              [attr.x]="bandX(i)"
              [attr.y]="PAD_T"
              [attr.width]="band()"
              [attr.height]="y(0) - PAD_T"
              fill="transparent"
              (mouseenter)="hover.set(i)"
              (click)="hover.set(i)"
            />
            <path
              [attr.d]="bar(i, 0, d.total - d.abstained, d.abstained === 0)"
              fill="var(--series-answered)"
            />
            @if (d.abstained) {
              <path
                [attr.d]="bar(i, d.total - d.abstained, d.total, true)"
                fill="var(--series-gap)"
              />
            }
            <text [attr.x]="cx(i)" [attr.y]="H - 6" text-anchor="middle">
              {{ label(d.date) }}
            </text>
            @if (i === peak()) {
              <text
                [attr.x]="cx(i)"
                [attr.y]="y(d.total) - 8"
                text-anchor="middle"
                style="fill: var(--ink); font-weight: 600"
              >
                {{ d.total }}
              </text>
            }
          </g>
        }
      </svg>
      @if (hover() >= 0 && days()[hover()]; as d) {
        <div
          class="tooltip"
          [style.left.%]="(cx(hover()) / W) * 100"
          [style.top.px]="tipTop(d.total)"
        >
          <b>{{ longLabel(d.date) }}</b>
          <span
            ><span>Respondidas</span
            ><strong>{{ d.total - d.abstained }}</strong></span
          >
          <span
            ><span>Sem POP</span><strong>{{ d.abstained }}</strong></span
          >
        </div>
      }
    </div>
  `,
})
export class DayChart {
  private store = inject(Store);
  readonly W = 640;
  readonly H = 240;
  readonly PAD_L = 36;
  readonly PAD_T = 20;
  readonly PAD_B = 26;
  readonly hover = signal(-1);
  readonly days = computed(() => this.store.insights()?.by_day ?? []);
  readonly max = computed(() => {
    const top = Math.max(1, ...this.days().map((d) => d.total));
    const step = top > 20 ? 10 : 5;
    return Math.ceil(top / step) * step;
  });
  readonly ticks = computed(() => {
    const step = this.max() / 2;
    return [0, step, this.max()];
  });
  readonly band = computed(
    () => (this.W - this.PAD_L) / Math.max(1, this.days().length),
  );
  readonly peak = computed(() => {
    const totals = this.days().map((d) => d.total);
    return totals.indexOf(Math.max(...totals));
  });
  readonly summary = computed(
    () =>
      `Perguntas por dia nos últimos ${this.days().length} dias. ` +
      this.days()
        .map(
          (d) =>
            `${this.longLabel(d.date)}: ${d.total - d.abstained} respondidas, ${d.abstained} sem POP`,
        )
        .join("; "),
  );

  y(value: number) {
    return (
      this.PAD_T + (1 - value / this.max()) * (this.H - this.PAD_T - this.PAD_B)
    );
  }
  bandX(i: number) {
    return this.PAD_L + i * this.band();
  }
  cx(i: number) {
    return this.bandX(i) + this.band() / 2;
  }
  /** A column segment from value a to b: square at the bottom, 4px rounded top on the last one. */
  bar(i: number, a: number, b: number, roundTop: boolean) {
    if (b <= a) return "";
    const w = Math.min(24, this.band() * 0.6);
    const x = this.cx(i) - w / 2;
    // 2px surface gap between stacked segments.
    const y0 = this.y(a) - (a > 0 ? 2 : 0);
    const y1 = this.y(b);
    const r = roundTop ? Math.min(4, (y0 - y1) / 2) : 0;
    return `M${x},${y0}V${y1 + r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 + r}V${y0}Z`;
  }
  tipTop(total: number) {
    return (this.y(total) / this.H) * 240;
  }
  label(date: string) {
    return WEEKDAY[new Date(date + "T12:00:00").getDay()];
  }
  longLabel(date: string) {
    const [, m, d] = date.split("-");
    return `${this.label(date)} ${d}/${m}`;
  }
}

@Component({
  selector: "ops-insights",
  standalone: true,
  imports: [Icon, DayChart, LineMap],
  template: `
    @if (store.insights(); as i) {
      <div class="chart-head" style="margin-bottom: 16px">
        <h1 class="section-title" style="margin: 0">
          Últimos {{ i.days }} dias na {{ store.line()?.nome }}
        </h1>
        @if (i.simulated) {
          <span class="sim"
            ><ops-icon name="alert" />{{ i.simulated }} perguntas simuladas para
            a demonstração</span
          >
        }
      </div>

      <dl class="kpis">
        <div class="kpi">
          <dt>Perguntas feitas</dt>
          <dd>{{ i.questions }}</dd>
          <p>{{ perDay() }} por dia, em média</p>
        </div>
        <div class="kpi">
          <dt>Respondidas com POP</dt>
          <dd>
            {{ i.answered }}<small>{{ rate() }}%</small>
          </dd>
          <p>Com código e revisão citados</p>
        </div>
        <div class="kpi">
          <dt>Sem POP que responda</dt>
          <dd>{{ i.abstained }}</dd>
          <p>{{ i.gaps.length }} assuntos diferentes</p>
        </div>
        <div class="kpi">
          <dt>Cartões de emergência</dt>
          <dd>{{ i.emergencies }}</dd>
          <p>Abertos a partir de uma pergunta</p>
        </div>
      </dl>

      <div class="board">
        <section class="panel">
          <div class="chart-head">
            <h2 class="side-title" style="margin: 0">Perguntas por dia</h2>
            <div class="legend" aria-hidden="true">
              <span
                ><i style="background: var(--series-answered)"></i
                >Respondidas</span
              >
              <span><i style="background: var(--series-gap)"></i>Sem POP</span>
            </div>
          </div>
          <ops-day-chart />
          <button
            type="button"
            class="btn btn-quiet table-toggle"
            [attr.aria-expanded]="table()"
            (click)="table.set(!table())"
          >
            {{ table() ? "Esconder tabela" : "Ver como tabela" }}
          </button>
          @if (table()) {
            <table class="data">
              <thead>
                <tr>
                  <th>Dia</th>
                  <th>Respondidas</th>
                  <th>Sem POP</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                @for (d of i.by_day; track d.date) {
                  <tr>
                    <td>{{ d.date }}</td>
                    <td>{{ d.total - d.abstained }}</td>
                    <td>{{ d.abstained }}</td>
                    <td>{{ d.total }}</td>
                  </tr>
                }
              </tbody>
            </table>
          }
        </section>

        <section class="panel">
          <h2 class="side-title">POPs que faltam escrever</h2>
          <p class="notice" style="margin-bottom: 6px">
            Perguntas da linha que nenhum POP respondeu.
          </p>
          @if (i.gaps.length) {
            <ol class="gaps">
              @for (g of i.gaps; track g.question) {
                <li>
                  <span class="n" [attr.aria-label]="g.count + ' vezes'">{{
                    g.count
                  }}</span>
                  <span>
                    <span class="q">{{ g.question }}</span
                    ><br />
                    <span class="where">{{ stationName(g.station) }}</span>
                  </span>
                </li>
              }
            </ol>
          } @else {
            <p>Nenhuma pergunta ficou sem resposta no período.</p>
          }
        </section>
      </div>

      <section class="panel" style="margin-top: 20px; padding: 22px 0 6px">
        <div class="chart-head" style="padding: 0 28px">
          <h2 class="side-title" style="margin: 0">
            Onde faltam POPs na linha
          </h2>
          <span class="legend"
            ><span
              ><i style="background: var(--series-gap)"></i>perguntas sem POP na
              estação</span
            ></span
          >
        </div>
        <ops-line-map [badges]="gapBadges()" [selectable]="false" />
      </section>

      <div class="board">
        <section class="panel">
          <h2 class="side-title">POPs mais consultados</h2>
          <div class="bar-list">
            @for (p of i.top_pops; track p.document_id) {
              <div class="bar-row">
                <span class="label"
                  ><b>{{ p.code }}</b
                  >{{ p.title }}</span
                >
                <span class="value">{{ p.count }}</span>
                <span class="bar-track"
                  ><span [style.width.%]="(p.count / topMax()) * 100"></span
                ></span>
              </div>
            }
          </div>
        </section>
        <section class="panel">
          <h2 class="side-title">Contribuições da linha</h2>
          <dl
            class="kpis"
            style="grid-template-columns: repeat(3, minmax(0, 1fr)); border: 0"
          >
            <div class="kpi" style="padding: 8px 0">
              <dt>Esperando</dt>
              <dd>{{ i.contributions.pendente ?? 0 }}</dd>
            </div>
            <div class="kpi" style="padding: 8px 16px">
              <dt>Aprovadas</dt>
              <dd>{{ i.contributions.aprovada ?? 0 }}</dd>
            </div>
            <div class="kpi" style="padding: 8px 16px">
              <dt>Tratadas</dt>
              <dd>{{ i.contributions.tratada ?? 0 }}</dd>
            </div>
          </dl>
          @if (i.contributions.pendente) {
            <button
              type="button"
              class="btn"
              style="margin-top: 14px"
              (click)="store.go('revisar')"
            >
              <ops-icon name="clipboard" />Abrir a fila de revisão
            </button>
          }
        </section>
      </div>
    } @else if (!store.error()) {
      <p class="notice">Carregando o painel.</p>
    }
  `,
})
export class InsightsView {
  store = inject(Store);
  readonly table = signal(false);
  readonly rate = computed(() => {
    const i = this.store.insights();
    return i && i.questions ? Math.round((i.answered / i.questions) * 100) : 0;
  });
  readonly perDay = computed(() => {
    const i = this.store.insights();
    return i ? Math.round(i.questions / i.days) : 0;
  });
  readonly topMax = computed(() =>
    Math.max(1, ...(this.store.insights()?.top_pops.map((p) => p.count) ?? [])),
  );
  readonly gapBadges = computed(() =>
    Object.fromEntries(
      (this.store.insights()?.stations ?? []).map((s) => [s.id, s.gaps]),
    ),
  );

  stationName(id: string) {
    return (
      this.store.stations().find((s) => s.id === id)?.nome ?? "Toda a linha"
    );
  }
}
