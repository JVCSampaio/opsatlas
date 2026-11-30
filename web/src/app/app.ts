import { Component, OnInit, effect, inject } from "@angular/core";
import { environment } from "../environments/environment";
import { DemoBackend } from "./backend";
import { Icon, IconName, Mark } from "./art";
import { EmergencySheet, PopCard } from "./cards";
import { InsightsView } from "./insights-view";
import { LineMap, LineView } from "./line-view";
import { Store, View } from "./state";
import { Contribute, Review } from "./work-views";

@Component({
  selector: "app-root",
  standalone: true,
  imports: [
    Icon,
    Mark,
    LineMap,
    LineView,
    Contribute,
    Review,
    InsightsView,
    EmergencySheet,
    PopCard,
  ],
  host: { "(document:keydown.escape)": "store.drawer.set(null)" },
  template: `
    <header class="top">
      <a
        class="brand"
        href="./"
        (click)="$event.preventDefault(); store.go('linha'); store.clear()"
      >
        <ops-mark />
        <span class="brand-name">OpsAtlas</span>
      </a>
      @if (store.line(); as line) {
        <span class="brand-line"
          ><strong>{{ line.nome }}</strong
          >{{ line.produto }}</span
        >
      }
      <nav class="tabs" aria-label="Seções">
        @for (t of tabs; track t.id) {
          <button
            type="button"
            class="tab"
            [attr.aria-current]="store.view() === t.id ? 'page' : null"
            (click)="store.go(t.id)"
          >
            <ops-icon [name]="t.icon" />{{ t.label }}
            @if (t.id === "revisar" && store.pending()) {
              <span
                class="count"
                [attr.aria-label]="store.pending() + ' esperando'"
                >{{ store.pending() }}</span
              >
            }
          </button>
        }
      </nav>
      <button type="button" class="sos" (click)="store.sos.set(true)">
        <ops-icon name="siren" />Emergência
      </button>
    </header>

    @if (store.view() === "linha") {
      <ops-line-map />
    }

    <main class="page">
      @if (store.error()) {
        <p class="error" role="alert">{{ store.error() }}</p>
      }
      @switch (store.view()) {
        @case ("linha") {
          <ops-line-view />
        }
        @case ("registrar") {
          <h1 class="section-title" style="margin-top: 0">
            Registrar na linha
          </h1>
          <ops-contribute />
        }
        @case ("revisar") {
          <h1 class="section-title" style="margin-top: 0">Revisão do líder</h1>
          <ops-review />
        }
        @case ("painel") {
          <ops-insights />
        }
      }
    </main>

    <footer class="foot">
      <span class="notice"
        ><ops-icon name="alert" />{{ store.line()?.aviso }}</span
      >
      <span>
        @if (demo) {
          Demonstração no navegador: nada sai deste aparelho.
          <button type="button" class="btn btn-quiet" (click)="reset()">
            Apagar o que fiz aqui
          </button>
        }
        <a
          href="https://github.com/JVCSampaio/opsatlas"
          target="_blank"
          rel="noopener"
          >Código no GitHub</a
        >
      </span>
    </footer>

    @if (store.drawer(); as pop) {
      <div class="drawer" (click)="store.drawer.set(null)">
        <div
          class="drawer-panel"
          role="dialog"
          aria-modal="true"
          [attr.aria-label]="pop.title"
          (click)="$event.stopPropagation()"
        >
          <div class="drawer-head">
            <button type="button" class="btn" (click)="store.drawer.set(null)">
              <ops-icon name="x" />Fechar
            </button>
          </div>
          <ops-pop-card
            [pop]="pop"
            (report)="store.drawer.set(null); store.report(pop.title)"
          />
        </div>
      </div>
    }

    @if (store.sos()) {
      <ops-emergency-sheet />
    }
  `,
})
export class App implements OnInit {
  store = inject(Store);
  demo = environment.demo;
  tabs: { id: View; label: string; icon: IconName }[] = [
    { id: "linha", label: "Linha", icon: "search" },
    { id: "registrar", label: "Registrar", icon: "message-plus" },
    { id: "revisar", label: "Revisar", icon: "clipboard" },
    { id: "painel", label: "Painel", icon: "chart" },
  ];

  constructor() {
    // The POP drawer is modal: focus goes in when it opens, back to the page when it closes.
    let opener: HTMLElement | null = null;
    effect(() => {
      if (this.store.drawer()) {
        opener ??= document.activeElement as HTMLElement | null;
        setTimeout(() =>
          document.querySelector<HTMLElement>(".drawer-head .btn")?.focus(),
        );
      } else if (opener) {
        opener.focus();
        opener = null;
      }
    });
  }

  ngOnInit() {
    void this.store.start();
  }

  reset() {
    if (this.store.backend instanceof DemoBackend) this.store.backend.reset();
  }
}
