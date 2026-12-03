import { ARTICLE_TYPE_LABELS, type ArticleTypeSlug } from "../article-types.js";
import type { ChooseArticleTypeInput } from "./types.js";

/**
 * Escolha automática do tipo de artigo (linha de produção com
 * `tipoAutomatico`). Prompt, lista permitida e leitura da resposta vivem só
 * aqui; cada provedor de texto só faz a chamada HTTP e delega para
 * `chooseArticleTypeWith`. Mesmo padrão de `category-choice.ts`.
 *
 * Ficam FORA do automático: NOTICIAS, NOVIDADES, REVIEWS, ESTUDO_DE_CASO,
 * OPINIAO e ANALISE. Eles pedem fatos atuais, dados ou experiência própria,
 * e a IA tenderia a inventar. Ver DECISIONS.md "tipo de artigo automático".
 */
export const AUTO_ARTICLE_TYPES = [
  "TUTORIAL",
  "PASSO_A_PASSO",
  "GUIA_COMPLETO",
  "LISTICLE",
  "FAQ",
  "CURIOSIDADES",
  "COMPARATIVO",
  "RECEITA",
] as const satisfies readonly ArticleTypeSlug[];

export type AutoArticleType = (typeof AUTO_ARTICLE_TYPES)[number];

/**
 * Valor gravado em `production_lines.tipo_artigo` (coluna obrigatória) numa
 * linha automática. É só reserva: nunca aparece na tela nem é usado para gerar.
 */
export const AUTO_ARTICLE_TYPE_FALLBACK: ArticleTypeSlug = "GUIA_COMPLETO";

const DESCRICOES: Record<AutoArticleType, string> = {
  TUTORIAL: "ensina a fazer algo, com explicação e exemplos",
  PASSO_A_PASSO: "sequência numerada de etapas práticas",
  GUIA_COMPLETO: "visão ampla e aprofundada de um assunto",
  LISTICLE: "lista de itens (dicas, ideias, opções)",
  FAQ: "perguntas e respostas sobre o assunto",
  CURIOSIDADES: "fatos interessantes e pouco conhecidos",
  COMPARATIVO: "compara duas ou mais opções",
  RECEITA: "receita culinária com ingredientes e modo de preparo. Use SOMENTE se o tema for culinário (comida, bebida, cozinha)",
};

export function buildArticleTypeChoicePrompt(input: ChooseArticleTypeInput): { system: string; user: string } {
  const partes = [`Tema do próximo artigo: ${input.tema}`, ``, `Formatos permitidos (código: descrição):`];
  for (const tipo of AUTO_ARTICLE_TYPES) partes.push(`- ${tipo}: ${ARTICLE_TYPE_LABELS[tipo]} — ${DESCRICOES[tipo]}`);

  const recentes = input.tiposRecentes?.filter(Boolean) ?? [];
  if (recentes.length > 0) {
    partes.push(
      ``,
      `Formatos dos artigos mais recentes desta linha: ${recentes.join(", ")}.`,
      `Prefira variar em relação a eles, mas não force um formato que não combine com o tema.`
    );
  }
  if (input.promptCustomizado?.trim()) {
    partes.push(``, `Instruções do usuário para esta linha (considere se indicarem preferência de formato):`, input.promptCustomizado.trim());
  }
  partes.push(``, `Responda APENAS com o código do formato escolhido (ex.: TUTORIAL), sem texto, sem aspas, sem explicação.`);

  return {
    system: "Você escolhe o formato de artigo de blog em português do Brasil que melhor combina com o tema, obrigatoriamente entre os formatos da lista.",
    user: partes.join("\n"),
  };
}

/** Lê a resposta (só o código) e garante que é um dos tipos permitidos no automático. */
export function parseArticleTypeChoiceResponse(content: string): AutoArticleType {
  const limpo = content
    .replace(/```[a-z]*|```/gi, "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .replace(/^["'`*\s]+|["'`*.\s]+$/g, "")
    .toUpperCase()
    .replace(/[\s-]+/g, "_");
  if (!limpo) throw new Error("A IA não respondeu com um tipo de artigo.");
  const tipo = AUTO_ARTICLE_TYPES.find((t) => t === limpo);
  if (!tipo) {
    throw new Error(`A IA escolheu o tipo "${limpo.slice(0, 40)}", que não é permitido no tipo automático.`);
  }
  return tipo;
}

/** Implementação compartilhada de `TextProvider.chooseArticleType`. */
export async function chooseArticleTypeWith(
  input: ChooseArticleTypeInput,
  ask: (system: string, user: string) => Promise<string>
): Promise<AutoArticleType> {
  const { system, user } = buildArticleTypeChoicePrompt(input);
  return parseArticleTypeChoiceResponse(await ask(system, user));
}

/**
 * Tipos dos `n` registros mais recentes da linha (artigos e itens ainda na
 * fila), do mais novo para o mais antigo. Entrada de `tiposRecentes`.
 */
export function recentArticleTypes(
  registros: { tipo: ArticleTypeSlug | null; createdAt: Date }[],
  n = 3
): ArticleTypeSlug[] {
  return registros
    .filter((r): r is { tipo: ArticleTypeSlug; createdAt: Date } => !!r.tipo)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, n)
    .map((r) => r.tipo);
}
