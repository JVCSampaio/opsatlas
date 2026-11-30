import { Component, computed, inject, input } from "@angular/core";
import { DomSanitizer } from "@angular/platform-browser";
import {
  ArrowLeft,
  ArrowUpRight,
  Ban,
  BookOpen,
  ChartColumn,
  Check,
  CircleCheck,
  ClipboardCheck,
  FileText,
  Hand,
  HardHat,
  Lightbulb,
  MessageSquarePlus,
  Mic,
  Phone,
  RotateCcw,
  Search,
  Send,
  Siren,
  TriangleAlert,
  X,
  Zap,
  Flame,
  Wind,
  Ambulance,
  ScanSearch,
  PowerOff,
} from "lucide-static";

// UI icons come from Lucide (ISC). Station pictograms below are product art, drawn here.
const ICONS = {
  "arrow-left": ArrowLeft,
  "arrow-up-right": ArrowUpRight,
  ban: Ban,
  book: BookOpen,
  chart: ChartColumn,
  check: Check,
  "circle-check": CircleCheck,
  clipboard: ClipboardCheck,
  file: FileText,
  hand: Hand,
  "hard-hat": HardHat,
  lightbulb: Lightbulb,
  "message-plus": MessageSquarePlus,
  mic: Mic,
  phone: Phone,
  reset: RotateCcw,
  search: Search,
  send: Send,
  siren: Siren,
  alert: TriangleAlert,
  x: X,
  zap: Zap,
  flame: Flame,
  wind: Wind,
  ambulance: Ambulance,
  scan: ScanSearch,
  "power-off": PowerOff,
} as const;

export type IconName = keyof typeof ICONS;

/** Emergency card id -> its icon. */
export const CARD_ICON: Record<string, IconName> = {
  fogo: "flame",
  ferido: "ambulance",
  gas: "wind",
  choque: "zap",
  "corpo-estranho": "scan",
  energia: "power-off",
};

@Component({
  selector: "ops-icon",
  standalone: true,
  template: `<span class="icon" aria-hidden="true" [innerHTML]="svg()"></span>`,
})
export class Icon {
  name = input.required<IconName>();
  private sanitizer = inject(DomSanitizer);
  // Constant SVG strings from the bundled library, never user input.
  svg = computed(() =>
    this.sanitizer.bypassSecurityTrustHtml(ICONS[this.name()]),
  );
}

/** The OpsAtlas mark: a route marker, the "you are here" of an atlas. */
@Component({
  selector: "ops-mark",
  standalone: true,
  template: `<svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true">
    <rect x="1" y="1" width="38" height="38" rx="10" fill="var(--ink)" />
    <path
      d="M20 8 32 20 20 32 8 20Z"
      fill="none"
      stroke="var(--surface)"
      stroke-width="1.5"
    />
    <path d="M20 14 26 20 20 26 14 20Z" fill="var(--crust)" />
  </svg>`,
})
export class Mark {}

/*
 * Station pictograms: each station drawn as its machine, in one 40px grid,
 * 1.5px strokes (a reason: below 1.5 they vanish on a scratched tablet at arm's length).
 */
const STATION_ART: Record<string, string> = {
  masseira:
    '<path d="M6 17h28l-3 13a4 4 0 0 1-4 3H13a4 4 0 0 1-4-3Z"/><path d="M20 6v13"/><path d="M20 19c-4 0-6 3-3 5s7 0 5-3"/>',
  divisora:
    '<path d="M10 6h20l-6 10h-8Z"/><path d="M20 16v5"/><rect x="7" y="25" width="7" height="7" rx="2"/><rect x="17" y="25" width="7" height="7" rx="2"/><rect x="27" y="25" width="7" height="7" rx="2"/>',
  modeladora:
    '<circle cx="14" cy="13" r="6"/><circle cx="26" cy="13" r="6"/><path d="M6 27h18"/><path d="M27 27a4 4 0 1 0 0-.1"/>',
  fermentacao:
    '<rect x="8" y="6" width="24" height="28" rx="3"/><path d="M8 20h24"/><path d="M14 15c0-2 2-2 2-4s-2-2-2-4"/><path d="M20 15c0-2 2-2 2-4s-2-2-2-4"/><path d="M26 15c0-2 2-2 2-4s-2-2-2-4"/><path d="M13 27h14"/>',
  forno:
    '<rect x="4" y="11" width="32" height="15" rx="3"/><path d="M4 30h32"/><circle cx="9" cy="33" r="1.5"/><circle cx="20" cy="33" r="1.5"/><circle cx="31" cy="33" r="1.5"/><path d="M12 22c0-3 3-3 3-6"/><path d="M20 22c0-3 3-3 3-6"/><path d="M28 22c0-3 3-3 3-6"/>',
  resfriamento:
    '<path d="M20 20m-3 0a3 3 0 1 1 6 0a6 6 0 1 1-12 0a9 9 0 1 1 18 0a12 12 0 1 1-24 0"/>',
  fatiadora:
    '<path d="M7 31V17a9 9 0 0 1 9-9h8a9 9 0 0 1 9 9v14Z"/><path d="M13 13v18"/><path d="M18 9v22"/><path d="M23 9v22"/><path d="M28 13v18"/>',
  embalagem:
    '<path d="M11 12h18l2 21H9Z"/><path d="M15 12c0-4 2-6 5-6s5 2 5 6"/><path d="M14 20h12"/>',
  geral:
    '<path d="M4 26h32"/><circle cx="10" cy="18" r="4"/><circle cx="20" cy="18" r="4"/><circle cx="30" cy="18" r="4"/><path d="M14 18h2M24 18h2"/>',
};

@Component({
  selector: "ops-station-art",
  standalone: true,
  template: `<span class="icon" aria-hidden="true" [innerHTML]="svg()"></span>`,
})
export class StationArt {
  station = input.required<string>();
  size = input(36);
  private sanitizer = inject(DomSanitizer);
  // Constant SVG from the table above, never user input.
  svg = computed(() =>
    this.sanitizer.bypassSecurityTrustHtml(
      `<svg width="${this.size()}" height="${this.size()}" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${STATION_ART[this.station()] ?? STATION_ART["geral"]}</svg>`,
    ),
  );
}
