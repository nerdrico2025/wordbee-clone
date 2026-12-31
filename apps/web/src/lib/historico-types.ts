import type { HistoricoModelos } from "./historico";

export interface HistoricoArticle extends HistoricoModelos {
  id: string;
  titulo: string;
  tipo: string;
  status: string;
  origem: "MANUAL" | "LINHA";
  lineNome: string | null;
  siteNome: string;
  wpUrl: string | null;
  erroMsg: string | null;
  createdAt: string;
  publishedAt: string | null;
}

export interface HistoricoFiltersValue {
  site?: string;
  status?: string;
  linha?: string;
  de?: string;
  ate?: string;
  busca?: string;
  page?: string;
}
