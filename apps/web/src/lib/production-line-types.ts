export interface ProductionLineSummary {
  id: string;
  nome: string;
  status: "ATIVA" | "PAUSADA" | "CONCLUIDA";
  wpSite: { nome: string };
  tipoArtigo: string;
  /** true = a IA escolhe o tipo a cada artigo; tipoArtigo é só reserva e não deve ser exibido. */
  tipoAutomatico: boolean;
  /** Provedores da linha; o modelo de cada um é global (Modelos de IA) e resolvido a cada execução. */
  iaTexto: string;
  iaImagem: string;
  intervaloMin: number;
  temas: string[];
  maxArtigos: number | null;
  geradosCount: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
  pauseReason: string | null;
}

export interface ReferenceImageSummary {
  id: string;
  storageUrl: string;
  ordem: number;
}

export interface TitleQueueItemSummary {
  id: string;
  titulo: string;
  previstoPara: string;
  status: string;
  /** Tipo escolhido para o título (linha com tipo automático); null em linha de tipo fixo. */
  tipo: string | null;
}

export interface LineArticleSummary {
  id: string;
  titulo: string;
  tipo: string;
  status: string;
  wpUrl: string | null;
  publishedAt: string | null;
}

export interface ProductionLineDetail extends ProductionLineSummary {
  wpSiteId: string;
  categoriaWpId: number | null;
  categoriaWpNome: string | null;
  /** true = a IA escolhe uma categoria do site a cada artigo. */
  categoriaAutomatica: boolean;
  statusWp: "PUBLISH" | "DRAFT";
  promptCustomizado: string | null;
  rateLimitBehavior: string;
  consecutiveFailures: number;
  referenceImages: ReferenceImageSummary[];
  titleQueue: TitleQueueItemSummary[];
  articles: LineArticleSummary[];
}
