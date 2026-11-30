export interface Station {
  id: string;
  nome: string;
  /** "no forno", "na masseira": how a sentence names the place. */
  local: string;
  perguntas: string[];
}

export interface EmergencyCard {
  id: string;
  titulo: string;
  gatilhos: string[];
  passos: string[];
  nao_faca: string[];
  chamar: { quem: string; ramal: string }[];
  pop: string;
}

export interface Line {
  id: string;
  nome: string;
  produto: string;
  aviso: string;
  estacoes: Station[];
  geral: Station;
  emergencias: EmergencyCard[];
  aviso_emergencias: string;
}

export interface Pop {
  document_id: string;
  source: string;
  code: string;
  title: string;
  station: string;
  kind: string;
  revision: string;
  system_revision: number;
  approved_by: string;
  effective: string;
  ppe: string[];
  origin: string;
  passos: string[];
  quando_usar?: string;
  atencao?: string;
  se_nao_resolver?: string;
  outras: { titulo: string; texto: string }[];
}

export interface DocumentSummary {
  document_id: string;
  source: string;
  code: string;
  title: string;
  station: string;
  kind: string;
}

export interface Citation {
  id: string;
  document_id: string;
  title: string;
  source: string;
  revision: number;
  section: string;
  code: string;
  station: string;
  kind: string;
  text: string;
  score: number;
}

export interface Answer {
  answer: string;
  citations: Citation[];
  abstained: boolean;
  mode: string;
  latency_ms: number;
  pop: Pop | null;
  related: { document_id: string; code: string; title: string }[];
  emergency: EmergencyCard | null;
}

export type ContributionKind = "dica" | "ocorrencia";
export type ContributionStatus =
  "pendente" | "aprovada" | "recusada" | "tratada";

export interface Contribution {
  id: string;
  kind: ContributionKind;
  station: string;
  text: string;
  author: string;
  status: ContributionStatus;
  reviewer: string;
  note: string;
  document_id: string;
  simulated: boolean;
  created_at: string;
  reviewed_at: string | null;
}

export interface Insights {
  days: number;
  questions: number;
  answered: number;
  abstained: number;
  emergencies: number;
  simulated: number;
  by_day: { date: string; total: number; abstained: number }[];
  top_pops: {
    document_id: string;
    code: string;
    title: string;
    count: number;
  }[];
  gaps: { question: string; count: number; station: string }[];
  stations: {
    id: string;
    name: string;
    questions: number;
    gaps: number;
    occurrences: number;
  }[];
  contributions: Partial<Record<ContributionStatus, number>>;
}

export interface Backend {
  readonly demo: boolean;
  seed(): Promise<void>;
  line(): Promise<Line>;
  documentCount(): Promise<number>;
  /** The library: code, title, station and kind of every document. */
  documents(): Promise<DocumentSummary[]>;
  ask(question: string, station: string): Promise<Answer>;
  document(id: string): Promise<Pop>;
  contribute(input: {
    kind: ContributionKind;
    station: string;
    text: string;
    author: string;
  }): Promise<Contribution>;
  contributions(): Promise<Contribution[]>;
  review(
    id: string,
    decision: "aprovar" | "recusar" | "tratar",
    reviewer: string,
  ): Promise<Contribution>;
  insights(): Promise<Insights>;
}
