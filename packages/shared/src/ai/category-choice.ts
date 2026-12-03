import type { WpCategory } from "../wordpress/client.js";
import type { ChooseCategoryInput } from "./types.js";

/**
 * Escolha automática de categoria (linha de produção com
 * `categoriaAutomatica`). Prompt, filtro e leitura da resposta vivem só
 * aqui: cada provedor de texto só sabe fazer a chamada HTTP e delega o resto
 * para `chooseCategoryWith` — mesmo padrão de `distribution-copy.ts`.
 *
 * Regras (ver DECISIONS.md "categoria automática"):
 * - "Sem categoria"/"Uncategorized" nunca é candidata.
 * - Sobrou uma só: usa sem chamar a IA. Não sobrou nenhuma: falha.
 * - A IA responde só com o ID, e o ID precisa estar na lista enviada —
 *   nunca se cria categoria nova nem se aceita um ID inventado.
 */

const SEM_CATEGORIA = new Set(["sem categoria", "uncategorized", "uncategorised", "sin categoria"]);

function normalizar(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
}

export function assignableCategories(categorias: WpCategory[]): WpCategory[] {
  return categorias.filter((c) => !SEM_CATEGORIA.has(normalizar(c.name)));
}

function limparDescricao(descricao: string | undefined): string | undefined {
  if (!descricao) return undefined;
  const texto = descricao.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  if (!texto) return undefined;
  return texto.length > 200 ? `${texto.slice(0, 200)}…` : texto;
}

export function buildCategoryChoicePrompt(input: ChooseCategoryInput): { system: string; user: string } {
  const linhas = input.categorias.map((c) => {
    const desc = limparDescricao(c.description);
    return desc ? `- ${c.id}: ${c.name} — ${desc}` : `- ${c.id}: ${c.name}`;
  });

  const partes = [`Título do artigo: ${input.titulo}`];
  if (input.tema?.trim()) partes.push(`Tema: ${input.tema.trim()}`);
  if (input.excerpt?.trim()) partes.push(`Resumo: ${input.excerpt.trim()}`);
  partes.push(``, `Categorias disponíveis (ID: nome):`, ...linhas, ``);
  partes.push(`Responda APENAS com o número do ID da categoria mais adequada, sem texto, sem aspas, sem explicação.`);

  return {
    system: "Você classifica artigos de blog em português do Brasil na categoria mais adequada, escolhendo obrigatoriamente uma das categorias da lista.",
    user: partes.join("\n"),
  };
}

/** Lê a resposta (só o ID) e garante que o ID está entre as opções enviadas. */
export function parseCategoryChoiceResponse(content: string, opcoes: WpCategory[]): WpCategory {
  const limpo = content.replace(/```[a-z]*|```/gi, "").trim();
  const match = limpo.match(/^\D*?(\d+)\D*$/);
  if (!match) {
    throw new Error(`A IA não respondeu com um ID de categoria válido (resposta: "${limpo.slice(0, 60)}").`);
  }
  const id = Number(match[1]);
  const escolhida = opcoes.find((c) => c.id === id);
  if (!escolhida) {
    throw new Error(`A IA escolheu a categoria ${id}, que não está entre as categorias do site.`);
  }
  return escolhida;
}

/**
 * Implementação compartilhada de `TextProvider.chooseCategory`. `ask` é a
 * chamada de texto do provedor (system, user) → resposta crua.
 */
export async function chooseCategoryWith(
  input: ChooseCategoryInput,
  ask: (system: string, user: string) => Promise<string>
): Promise<WpCategory> {
  const opcoes = assignableCategories(input.categorias);
  if (opcoes.length === 0) {
    throw new Error(
      'O site não tem nenhuma categoria além de "Sem categoria". Crie ao menos uma categoria no site para usar a categoria automática.'
    );
  }
  if (opcoes.length === 1) return opcoes[0]!;

  const { system, user } = buildCategoryChoicePrompt({ ...input, categorias: opcoes });
  const content = await ask(system, user);
  return parseCategoryChoiceResponse(content, opcoes);
}
