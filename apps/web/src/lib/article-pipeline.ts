import "server-only";
import { prisma } from "@wordbee/db";
import type { AiProviderName, ArticleTypeSlug, NoticiaReal, WpCreatePostResult } from "@wordbee/shared";
import {
  createTextProvider,
  createImageProvider,
  resolveModelId,
  AiProviderError,
  WordPressError,
  uploadMedia,
  createPost,
  listCategories,
  camposDaPublicacao,
  pesquisarNoticia,
  gerarArtigoDeNoticia,
  tituloFinal,
} from "@wordbee/shared";
import { getDecryptedApiKey } from "@/lib/api-keys";
import { getSiteCredentials } from "@/lib/wp-sites";
import { getAiModelSettings } from "@/lib/ai-model-settings";

export interface UnitPipelineParams {
  userId: string;
  wpSiteId: string;
  categoriaWpId?: number;
  iaTexto: AiProviderName;
  iaImagem: AiProviderName;
  tipo: ArticleTypeSlug;
  tema: string;
  titulo?: string;
  promptCustomizado?: string;
  statusWp: "PUBLISH" | "DRAFT";
}

export type PipelineEvent =
  | { step: "noticia"; status: "start" }
  | { step: "noticia"; status: "done"; acontecimento: string; veiculos: string[] }
  | { step: "titulo"; status: "start" }
  | { step: "titulo"; status: "done"; titulo: string }
  | { step: "conteudo"; status: "start" }
  | { step: "conteudo"; status: "done" }
  | { step: "imagem"; status: "start" }
  | { step: "imagem"; status: "done" }
  | { step: "publicando"; status: "start" }
  | { step: "publicando"; status: "done"; articleId: string; wpUrl: string; situacao: WpCreatePostResult["situacao"]; agendadoPara?: string }
  | { step: string; status: "error"; message: string };

function buildImagePrompt(titulo: string, tema: string): string {
  return `Imagem destacada para um artigo de blog em português sobre "${titulo}" (tema: ${tema}). Fotografia realista, boa iluminação, alta qualidade, sem texto ou letras sobrepostas na imagem.`;
}

export async function* runUnitArticlePipeline(params: UnitPipelineParams): AsyncGenerator<PipelineEvent> {
  const textKey = await getDecryptedApiKey(params.userId, params.iaTexto, "TEXTO");
  if (!textKey) {
    yield { step: "titulo", status: "error", message: "Nenhuma chave de IA de texto configurada para este provedor." };
    return;
  }
  const imageKey = await getDecryptedApiKey(params.userId, params.iaImagem, "IMAGEM");
  if (!imageKey) {
    yield { step: "titulo", status: "error", message: "Nenhuma chave de IA de imagem configurada para este provedor." };
    return;
  }

  // Lido a cada geração: trocar o modelo no painel vale já na próxima.
  const modelSettings = await getAiModelSettings(params.userId);
  const modeloTexto = resolveModelId("text", params.iaTexto, modelSettings);
  const modeloImagem = resolveModelId("image", params.iaImagem, modelSettings);
  const textProvider = createTextProvider(params.iaTexto, textKey, modeloTexto);
  const imageProvider = createImageProvider(params.iaImagem, imageKey, modeloImagem);

  // 0. Notícia: acha um acontecimento real antes de qualquer texto.
  let noticia: NoticiaReal | undefined;
  let chaveBusca: string | null = null;
  if (params.tipo === "NOTICIAS") {
    yield { step: "noticia", status: "start" };
    try {
      chaveBusca = await getDecryptedApiKey(params.userId, "OPENROUTER", "TEXTO");
      noticia = await pesquisarNoticia(chaveBusca, { tema: params.tema, titulo: params.titulo });
    } catch (err) {
      yield { step: "noticia", status: "error", message: toUserMessage(err) };
      return;
    }
    yield { step: "noticia", status: "done", acontecimento: noticia.acontecimento, veiculos: [...new Set(noticia.fontes.map((f) => f.veiculo))] };
  }

  // 1. Título
  yield { step: "titulo", status: "start" };
  let titulo = params.titulo?.trim();
  try {
    if (!titulo) {
      const sugestoes = await textProvider.generateTitles({ tipo: params.tipo, tema: params.tema, quantidade: 1, noticia });
      titulo = sugestoes[0];
      if (!titulo) throw new AiProviderError("unknown", params.iaTexto.toLowerCase(), "nenhum título sugerido");
    }
  } catch (err) {
    yield { step: "titulo", status: "error", message: toUserMessage(err) };
    return;
  }
  yield { step: "titulo", status: "done", titulo };

  const article = await prisma.article.create({
    data: {
      userId: params.userId,
      wpSiteId: params.wpSiteId,
      titulo,
      tipo: params.tipo,
      origem: "MANUAL",
      status: "PROCESSANDO",
      iaTexto: params.iaTexto,
      iaImagem: params.iaImagem,
      modeloTexto,
      modeloImagem,
      categoriaWpId: params.categoriaWpId,
      wpStatusAlvo: params.statusWp,
      tema: params.tema,
      promptCustomizado: params.promptCustomizado,
    },
  });

  async function fail(step: string, err: unknown) {
    const message = toUserMessage(err);
    await prisma.article.update({ where: { id: article.id }, data: { status: "FALHA", erroMsg: message } });
    return { step, status: "error" as const, message };
  }

  // 2. Conteúdo
  yield { step: "conteudo", status: "start" };
  let contentHtml: string;
  let excerpt: string;
  let finalTitulo = titulo;
  let slug: string;
  try {
    const entrada = { tipo: params.tipo, tema: params.tema, titulo, promptCustomizado: params.promptCustomizado };
    const gerado = noticia
      ? await gerarArtigoDeNoticia(textProvider, chaveBusca!, { ...entrada, noticia })
      : await textProvider.generateArticle(entrada);
    contentHtml = gerado.contentHtml;
    excerpt = gerado.excerpt;
    slug = gerado.slug;
    finalTitulo = tituloFinal(params.tipo, titulo, gerado.metaTitle);
  } catch (err) {
    yield await fail("conteudo", err);
    return;
  }
  // Persiste o que já foi gerado — permite reenvio sem regerar o conteúdo à toa.
  await prisma.article.update({ where: { id: article.id }, data: { titulo: finalTitulo, contentHtml, excerpt, slug } });
  yield { step: "conteudo", status: "done" };

  // 3. Imagem + upload
  yield { step: "imagem", status: "start" };
  let media: { id: number; sourceUrl: string };
  try {
    const imagem = await imageProvider.generateImage({ prompt: buildImagePrompt(finalTitulo, params.tema) });
    const creds = await getSiteCredentials(params.userId, params.wpSiteId);
    const ext = imagem.mimeType === "image/jpeg" ? "jpg" : "png";
    media = await uploadMedia(creds, { filename: `${slug || "imagem"}.${ext}`, mimeType: imagem.mimeType, data: Buffer.from(imagem.base64, "base64") });
  } catch (err) {
    yield await fail("imagem", err);
    return;
  }
  await prisma.article.update({ where: { id: article.id }, data: { imageUrl: media.sourceUrl, wpMediaId: media.id } });
  yield { step: "imagem", status: "done" };

  // 4. Publicando
  yield { step: "publicando", status: "start" };
  try {
    const creds = await getSiteCredentials(params.userId, params.wpSiteId);
    const post = await createPost(creds, {
      title: finalTitulo,
      contentHtml,
      status: params.statusWp === "PUBLISH" ? "publish" : "draft",
      excerpt,
      slug,
      categoryId: params.categoriaWpId,
      featuredMediaId: media.id,
    });

    await prisma.article.update({
      where: { id: article.id },
      data: camposDaPublicacao(post),
    });

    yield { step: "publicando", status: "done", articleId: article.id, wpUrl: post.link, situacao: post.situacao, agendadoPara: post.agendadoPara?.toISOString() };
  } catch (err) {
    yield await fail("publicando", err);
  }
}

function toUserMessage(err: unknown): string {
  if (err instanceof AiProviderError) return err.userMessage;
  if (err instanceof WordPressError) return err.userMessage;
  if (err instanceof Error) return err.message;
  return "Erro inesperado ao gerar o artigo.";
}

/**
 * Reenvia um artigo com falha (RF-32). Reaproveita o que já foi gerado
 * (conteúdo, imagem já enviada ao WordPress) em vez de regerar à toa —
 * só refaz a etapa que efetivamente falhou da última vez.
 */
export async function resendArticle(userId: string, articleId: string): Promise<{ ok: true; wpUrl: string } | { ok: false; message: string }> {
  const article = await prisma.article.findFirst({ where: { id: articleId, userId } });
  if (!article) return { ok: false, message: "Artigo não encontrado." };
  if (article.status !== "FALHA") return { ok: false, message: "Só é possível reenviar artigos com falha." };

  try {
    let contentHtml = article.contentHtml;
    let excerpt = article.excerpt;
    let slug = article.slug;
    let titulo = article.titulo;
    const modelSettings = await getAiModelSettings(userId);

    if (!contentHtml) {
      if (!article.iaTexto) throw new Error("Não é possível reenviar: provedor de texto original não registrado.");
      const textKey = await getDecryptedApiKey(userId, article.iaTexto, "TEXTO");
      if (!textKey) throw new AiProviderError("invalid_key", article.iaTexto.toLowerCase(), "chave não configurada");
      const modeloTexto = resolveModelId("text", article.iaTexto, modelSettings);
      const textProvider = createTextProvider(article.iaTexto, textKey, modeloTexto);
      const entrada = { tipo: article.tipo, tema: article.tema ?? titulo, titulo, promptCustomizado: article.promptCustomizado ?? undefined };
      let gerado;
      if (article.tipo === "NOTICIAS") {
        const chaveBusca = await getDecryptedApiKey(userId, "OPENROUTER", "TEXTO");
        const noticia = await pesquisarNoticia(chaveBusca, { tema: entrada.tema, titulo });
        gerado = await gerarArtigoDeNoticia(textProvider, chaveBusca!, { ...entrada, noticia });
      } else {
        gerado = await textProvider.generateArticle(entrada);
      }
      contentHtml = gerado.contentHtml;
      excerpt = gerado.excerpt;
      slug = gerado.slug;
      titulo = tituloFinal(article.tipo, titulo, gerado.metaTitle);
      await prisma.article.update({ where: { id: article.id }, data: { titulo, contentHtml, excerpt, slug, modeloTexto } });
    }

    let wpMediaId = article.wpMediaId;
    if (!wpMediaId) {
      if (!article.iaImagem) throw new Error("Não é possível reenviar: provedor de imagem original não registrado.");
      const imageKey = await getDecryptedApiKey(userId, article.iaImagem, "IMAGEM");
      if (!imageKey) throw new AiProviderError("invalid_key", article.iaImagem.toLowerCase(), "chave não configurada");
      const modeloImagem = resolveModelId("image", article.iaImagem, modelSettings);
      const imageProvider = createImageProvider(article.iaImagem, imageKey, modeloImagem);
      const imagem = await imageProvider.generateImage({ prompt: buildImagePrompt(titulo, article.tema ?? titulo) });
      const creds = await getSiteCredentials(userId, article.wpSiteId);
      const ext = imagem.mimeType === "image/jpeg" ? "jpg" : "png";
      const media = await uploadMedia(creds, { filename: `${slug || "imagem"}.${ext}`, mimeType: imagem.mimeType, data: Buffer.from(imagem.base64, "base64") });
      wpMediaId = media.id;
      await prisma.article.update({ where: { id: article.id }, data: { imageUrl: media.sourceUrl, wpMediaId, modeloImagem } });
    }

    // Artigo de linha com categoria automática que falhou antes de ter a
    // categoria escolhida: escolhe agora, com a mesma regra do worker, e
    // grava — nunca publica sem categoria.
    let categoriaWpId = article.categoriaWpId;
    if (!categoriaWpId && article.lineId) {
      const line = await prisma.productionLine.findUnique({ where: { id: article.lineId }, select: { categoriaAutomatica: true } });
      if (line?.categoriaAutomatica) {
        if (!article.iaTexto) throw new Error("Não é possível escolher a categoria: provedor de texto original não registrado.");
        const textKey = await getDecryptedApiKey(userId, article.iaTexto, "TEXTO");
        if (!textKey) throw new AiProviderError("invalid_key", article.iaTexto.toLowerCase(), "chave não configurada");
        const textProvider = createTextProvider(article.iaTexto, textKey, resolveModelId("text", article.iaTexto, modelSettings));
        const categorias = await listCategories(await getSiteCredentials(userId, article.wpSiteId));
        const escolhida = await textProvider.chooseCategory({ titulo, tema: article.tema ?? undefined, excerpt: excerpt ?? undefined, categorias });
        categoriaWpId = escolhida.id;
        await prisma.article.update({ where: { id: article.id }, data: { categoriaWpId } });
      }
    }

    const creds = await getSiteCredentials(userId, article.wpSiteId);
    const post = await createPost(creds, {
      title: titulo,
      contentHtml,
      status: article.wpStatusAlvo === "DRAFT" ? "draft" : "publish",
      excerpt: excerpt ?? undefined,
      slug: slug ?? undefined,
      categoryId: categoriaWpId ?? undefined,
      featuredMediaId: wpMediaId,
    });

    await prisma.article.update({
      where: { id: article.id },
      data: {
        ...camposDaPublicacao(post),
        erroMsg: null,
      },
    });

    return { ok: true, wpUrl: post.link };
  } catch (err) {
    const message = toUserMessage(err);
    await prisma.article.update({ where: { id: article.id }, data: { status: "FALHA", erroMsg: message } });
    return { ok: false, message };
  }
}
