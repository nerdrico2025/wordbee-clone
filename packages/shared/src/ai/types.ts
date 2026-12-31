import type { ArticleTypeSlug } from "../article-types.js";
import type { WpCategory } from "../wordpress/client.js";

/** Casing igual ao enum AiProvider do Prisma (packages/db), para evitar camada de tradução. */
export type AiProviderName = "OPENAI" | "GEMINI" | "GROK" | "STABILITY" | "OPENROUTER";

/** Notícia real achada na web. Só `pesquisarNoticia` (noticia.ts) cria uma. */
export interface NoticiaReal {
  acontecimento: string;
  /** Dia do acontecimento, AAAA-MM-DD. */
  data: string;
  fatos: string[];
  fontes: { url: string; titulo: string; veiculo: string; trecho: string }[];
}

export interface GenerateTitlesInput {
  tipo: ArticleTypeSlug;
  tema: string;
  quantidade?: number;
  titulosExistentes?: string[];
  /** Também não repete o assunto central (mesma pessoa, evento...) dos títulos existentes. */
  assuntoNovo?: boolean;
  /** Obrigatória no tipo NOTICIAS: os títulos saem dela. */
  noticia?: NoticiaReal;
}

export interface GenerateArticleInput {
  tipo: ArticleTypeSlug;
  tema: string;
  titulo: string;
  promptCustomizado?: string;
  /** Obrigatória no tipo NOTICIAS: única base permitida para o texto. */
  noticia?: NoticiaReal;
  /** Problemas achados na conferência da versão anterior da notícia. */
  correcoes?: string[];
}

export interface GeneratedArticle {
  contentHtml: string;
  excerpt: string;
  slug: string;
  metaTitle: string;
}

/**
 * Copy de um pacote de distribuição (post de captação para Página do
 * Facebook). `tipoLabel` é o rótulo do tipo de artigo (ex.: "Receita"),
 * reaproveitado de `ARTICLE_TYPE_PROMPTS`.
 */
export interface GenerateDistributionCopyInput {
  titulo: string;
  tema?: string;
  tipoLabel: string;
  tipoPacote: "CAPTACAO" | "DIRETO_SITE";
  /**
   * Quantas variações de copy gerar numa única chamada (padrão 1). Mais de
   * uma permite ao usuário escolher qual usar sem gastar outra chamada de
   * IA — e variar a palavra-chave pedida entre elas ajuda o engajamento.
   */
  quantidade?: number;
}

export interface GeneratedDistributionCopy {
  /** Legenda do post na Página. Nunca contém link (ver prompts/distribution.ts). */
  copyDescricao: string;
  /** Texto do primeiro comentário. O link é anexado pelo código, não pelo modelo. */
  copyComentario: string;
  /** Palavra-chave que o post pede para a pessoa comentar (ex.: "QUERO"). */
  palavraChave: string;
}

/** Entrada de `TextProvider.chooseCategory`: categorias vêm do site, na hora. */
export interface ChooseCategoryInput {
  titulo: string;
  tema?: string;
  excerpt?: string;
  categorias: WpCategory[];
}

/** Entrada de `TextProvider.chooseArticleType` (linha com tipo automático). */
export interface ChooseArticleTypeInput {
  tema: string;
  /** Tipos dos últimos artigos/itens da fila da linha, do mais novo para o mais antigo. */
  tiposRecentes?: ArticleTypeSlug[];
  promptCustomizado?: string;
}

export interface TextProvider {
  generateTitles(input: GenerateTitlesInput): Promise<string[]>;
  generateArticle(input: GenerateArticleInput): Promise<GeneratedArticle>;
  /**
   * Gera a copy de distribuição de um artigo. Vive no `TextProvider` (e não
   * num módulo separado que chame um provedor fixo) para continuar valendo
   * a mesma regra do resto do projeto: qualquer provedor de texto com chave
   * configurada serve, sem `if` por nome de provedor espalhado no código.
   *
   * Devolve sempre um array (com `quantidade` itens, mínimo 1) — a primeira
   * variação é a padrão, as demais ficam guardadas no pacote para o usuário
   * trocar sem gastar outra chamada de IA.
   */
  generateDistributionCopy(input: GenerateDistributionCopyInput): Promise<GeneratedDistributionCopy[]>;
  /**
   * Escolhe, entre as categorias que já existem no site, a mais adequada ao
   * artigo. Nunca cria categoria; lança erro se a IA devolver um ID fora da
   * lista. Prompt e regras em `category-choice.ts` (um lugar só).
   */
  chooseCategory(input: ChooseCategoryInput): Promise<WpCategory>;
  /**
   * Escolhe o tipo de artigo que melhor combina com o tema, entre os
   * permitidos no automático. Lança erro se a IA devolver outro código.
   * Prompt e regras em `article-type-choice.ts` (um lugar só).
   */
  chooseArticleType(input: ChooseArticleTypeInput): Promise<ArticleTypeSlug>;
}

export interface ReferenceImageInput {
  base64: string;
  mimeType: string;
}

export interface GenerateImageInput {
  prompt: string;
  referenceImages?: ReferenceImageInput[];
}

export interface GeneratedImage {
  base64: string;
  mimeType: string;
}

export interface ImageProvider {
  generateImage(input: GenerateImageInput): Promise<GeneratedImage>;
}

/** Chamada barata para validar se uma chave de API é válida. Lança AiProviderError se não for. */
export type ValidateKeyFn = (apiKey: string) => Promise<void>;
