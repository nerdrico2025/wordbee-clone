/** Dia no horário de Brasília (servidor e navegador podem estar em outro fuso). */
function dia(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

/**
 * Artigo que o site agendou: PUBLICADO com data no futuro (ver
 * `camposDaPublicacao`). Até lá o link dá "não encontrado", então as telas
 * mostram a data no lugar dele. Devolve "13/01/2027" ou null.
 */
export function agendadoPara(status: string, publishedAt: string | null, agora = Date.now()): string | null {
  return status === "PUBLICADO" && publishedAt && Date.parse(publishedAt) > agora ? dia(publishedAt) : null;
}

export interface ResultadoPublicacao {
  situacao: "PUBLICADO" | "AGENDADO" | "RASCUNHO";
  agendadoPara?: string;
}

/** Texto do último passo e aviso mostrado com ele (o link só aparece em PUBLICADO). */
export function textoDoResultado(r: ResultadoPublicacao): { passo: string; aviso: string } {
  if (r.situacao === "RASCUNHO") {
    return { passo: "Rascunho enviado", aviso: "O artigo está no site como rascunho, para você revisar. A página só abre depois de publicada." };
  }
  if (r.situacao === "AGENDADO") {
    const quando = r.agendadoPara ? dia(r.agendadoPara) : null;
    return {
      passo: quando ? `Agendado para ${quando}` : "Agendado",
      aviso: `O site recebeu o artigo e vai publicar sozinho${quando ? ` em ${quando}` : " na data dele"}. Até lá a página não abre.`,
    };
  }
  return { passo: "Publicado", aviso: "Em alguns blogs a página leva alguns minutos para abrir." };
}
