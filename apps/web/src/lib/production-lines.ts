import "server-only";
import { prisma } from "@wordbee/db";
import type { AiProviderName, ArticleTypeSlug } from "@wordbee/shared";
import {
  createTextProvider,
  resolveModelId,
  getStorageDriver,
  AiProviderError,
  pickLeastRecentlyUsedTema,
  recentArticleTypes,
  AUTO_ARTICLE_TYPE_FALLBACK,
  SEMANAL_INTERVAL_MIN,
  primeiroDisparoSemanal,
  proximoDisparoSemanal,
} from "@wordbee/shared";
import { getDecryptedApiKey } from "@/lib/api-keys";
import { getAiModelSettings } from "@/lib/ai-model-settings";

const MAX_REFERENCE_IMAGES = 5;

export async function addReferenceImage(userId: string, lineId: string, filename: string, mimeType: string, buffer: Buffer) {
  const line = await prisma.productionLine.findFirst({ where: { id: lineId, userId }, include: { referenceImages: true } });
  if (!line) throw new Error("Linha não encontrada.");
  if (line.referenceImages.length >= MAX_REFERENCE_IMAGES) {
    throw new Error(`Máximo de ${MAX_REFERENCE_IMAGES} imagens de referência por linha.`);
  }
  if (!/^image\/(png|jpe?g|webp)$/.test(mimeType)) {
    throw new Error("Tipo de arquivo não suportado. Envie PNG, JPEG ou WEBP.");
  }
  if (buffer.length > 5 * 1024 * 1024) {
    throw new Error("Imagem muito grande (máximo 5MB).");
  }

  const driver = getStorageDriver();
  const { key } = await driver.save({ buffer, filename });
  return prisma.lineReferenceImage.create({
    data: { lineId, storageUrl: driver.publicUrl(key), ordem: line.referenceImages.length },
  });
}

export async function deleteReferenceImage(userId: string, lineId: string, imageId: string) {
  const line = await prisma.productionLine.findFirst({ where: { id: lineId, userId } });
  if (!line) throw new Error("Linha não encontrada.");

  const image = await prisma.lineReferenceImage.findFirst({ where: { id: imageId, lineId } });
  if (!image) throw new Error("Imagem não encontrada.");

  const driver = getStorageDriver();
  const key = image.storageUrl.replace("/api/uploads/", "");
  await driver.delete(key).catch(() => undefined);
  await prisma.lineReferenceImage.delete({ where: { id: imageId } });
}

export interface CreateProductionLineInput {
  nome: string;
  wpSiteId: string;
  categoriaWpId?: number;
  categoriaWpNome?: string;
  categoriaAutomatica?: boolean;
  iaTexto: AiProviderName;
  iaImagem: AiProviderName;
  /** Obrigatório quando tipoAutomatico não é true. */
  tipoArtigo?: ArticleTypeSlug;
  tipoAutomatico?: boolean;
  temas: string[];
  intervaloMin: number;
  /** Linha semanal: 0 = domingo, e horário "HH:mm" de Brasília. */
  diaSemana?: number;
  horario?: string;
  maxArtigos?: number;
  statusWp: "PUBLISH" | "DRAFT";
  promptCustomizado?: string;
  rateLimitBehavior?: "ADIAR" | "PAUSAR";
}

// Include usado em toda mutação de ProductionLine que devolve a linha pro
// frontend, pra sempre bater com o formato que a listagem/detalhe retornam
// (ProductionLineSummary.wpSite é obrigatório) — ver DECISIONS.md sobre o
// bug de "l.wpSite.nome is undefined" causado por endpoints de mutação que
// deixavam esse include de fora.
const WP_SITE_INCLUDE = { wpSite: { select: { nome: true } } } as const;

export async function createProductionLine(userId: string, input: CreateProductionLineInput) {
  // Linha automática: tipo_artigo (obrigatório no banco) recebe só a reserva.
  const tipoArtigo = input.tipoAutomatico ? AUTO_ARTICLE_TYPE_FALLBACK : input.tipoArtigo;
  if (!tipoArtigo) throw new Error("Selecione o tipo de artigo.");

  const line = await prisma.productionLine.create({
    data: {
      userId,
      wpSiteId: input.wpSiteId,
      nome: input.nome,
      // Automática: a categoria é escolhida por artigo, nunca fixa na linha.
      categoriaAutomatica: input.categoriaAutomatica ?? false,
      categoriaWpId: input.categoriaAutomatica ? null : input.categoriaWpId,
      categoriaWpNome: input.categoriaAutomatica ? null : input.categoriaWpNome,
      iaTexto: input.iaTexto,
      iaImagem: input.iaImagem,
      tipoArtigo,
      tipoAutomatico: input.tipoAutomatico ?? false,
      temas: input.temas,
      intervaloMin: input.intervaloMin,
      maxArtigos: input.maxArtigos,
      statusWp: input.statusWp,
      promptCustomizado: input.promptCustomizado,
      rateLimitBehavior: input.rateLimitBehavior ?? "ADIAR",
      status: "ATIVA",
      nextRunAt:
        input.intervaloMin === SEMANAL_INTERVAL_MIN && input.diaSemana !== undefined && input.horario
          ? primeiroDisparoSemanal(input.diaSemana, input.horario)
          : new Date(),
    },
    include: WP_SITE_INCLUDE,
  });

  // Nada a agendar explicitamente: o scheduler cron+Postgres do worker
  // reivindica qualquer linha ATIVA com nextRunAt vencido sozinho, a cada
  // tick (até ~1-2min de latência) — ver DECISIONS.md "scheduler
  // cron+Postgres".
  return line;
}

export async function pauseProductionLine(userId: string, lineId: string) {
  const line = await prisma.productionLine.findFirst({ where: { id: lineId, userId } });
  if (!line) throw new Error("Linha não encontrada.");

  // Sem cancelamento explícito de fila: o scheduler só reivindica linhas com
  // status=ATIVA, então uma linha PAUSADA nunca é reivindicada de novo.
  return prisma.productionLine.update({
    where: { id: lineId },
    data: { status: "PAUSADA", pauseReason: "Pausada manualmente pelo usuário." },
    include: WP_SITE_INCLUDE,
  });
}

export async function resumeProductionLine(userId: string, lineId: string) {
  const line = await prisma.productionLine.findFirst({ where: { id: lineId, userId } });
  if (!line) throw new Error("Linha não encontrada.");
  if (line.maxArtigos && line.geradosCount >= line.maxArtigos) {
    throw new Error("Esta linha já atingiu o máximo de artigos configurado.");
  }

  // Semanal retoma no dia escolhido, não na hora do clique.
  const nextRunAt =
    line.intervaloMin === SEMANAL_INTERVAL_MIN && line.nextRunAt ? proximoDisparoSemanal(line.nextRunAt, line.consecutiveFailures) : new Date();
  const updated = await prisma.productionLine.update({
    where: { id: lineId },
    data: { status: "ATIVA", pauseReason: null, consecutiveFailures: 0, nextRunAt },
    include: WP_SITE_INCLUDE,
  });
  return updated;
}

export async function deleteProductionLine(userId: string, lineId: string) {
  const line = await prisma.productionLine.findFirst({ where: { id: lineId, userId } });
  if (!line) throw new Error("Linha não encontrada.");

  await prisma.productionLine.delete({ where: { id: lineId } });
}

/** Mesma regra do worker (`line-pipeline.ts`): tema usado há mais tempo, considerando fila e artigos. */
async function getTemaUsos(lineId: string) {
  const [fila, artigos] = await Promise.all([
    prisma.titleQueueItem.groupBy({ by: ["tema"], where: { lineId }, _max: { createdAt: true } }),
    prisma.article.groupBy({ by: ["tema"], where: { lineId }, _max: { createdAt: true } }),
  ]);
  return [...fila, ...artigos].map((g) => ({ tema: g.tema, at: g._max?.createdAt ?? null }));
}

/** Mesma regra do worker (`chooseTipo` em line-pipeline.ts): últimos 3 entre artigos e itens na fila. */
async function getRecentTipos(lineId: string): Promise<ArticleTypeSlug[]> {
  const [artigos, fila] = await Promise.all([
    prisma.article.findMany({ where: { lineId }, orderBy: { createdAt: "desc" }, take: 3, select: { tipo: true, createdAt: true } }),
    prisma.titleQueueItem.findMany({
      where: { lineId, status: "NA_FILA", tipo: { not: null } },
      orderBy: { createdAt: "desc" },
      take: 3,
      select: { tipo: true, createdAt: true },
    }),
  ]);
  return recentArticleTypes([...artigos, ...fila] as { tipo: ArticleTypeSlug | null; createdAt: Date }[]);
}

export async function generateTitlesForLine(userId: string, lineId: string, quantidade = 3): Promise<void> {
  const line = await prisma.productionLine.findFirst({ where: { id: lineId, userId } });
  if (!line) throw new Error("Linha não encontrada.");

  if (line.tipoArtigo === "NOTICIAS" && !line.tipoAutomatico) {
    throw new Error("Linha de Notícias não usa fila de títulos: a notícia é pesquisada na hora de publicar, para sair atual.");
  }

  const apiKey = await getDecryptedApiKey(userId, line.iaTexto as AiProviderName, "TEXTO");
  if (!apiKey) throw new AiProviderError("invalid_key", line.iaTexto.toLowerCase(), "chave não configurada");

  const [existingQueue, publishedTitles] = await Promise.all([
    prisma.titleQueueItem.findMany({ where: { lineId, status: "NA_FILA" }, select: { titulo: true, previstoPara: true }, orderBy: { previstoPara: "desc" }, take: 1 }),
    prisma.article.findMany({ where: { lineId }, select: { titulo: true } }),
  ]);

  const modelId = resolveModelId("text", line.iaTexto as AiProviderName, await getAiModelSettings(userId));
  const provider = createTextProvider(line.iaTexto as AiProviderName, apiKey, modelId);
  const titulosExistentes = [...publishedTitles.map((a) => a.titulo)];
  const allQueueTitles = await prisma.titleQueueItem.findMany({ where: { lineId, status: "NA_FILA" }, select: { titulo: true } });
  titulosExistentes.push(...allQueueTitles.map((t) => t.titulo));

  const previstoBase = existingQueue[0]?.previstoPara ?? line.nextRunAt ?? new Date();
  const startOffset = existingQueue.length > 0 ? 1 : 0;

  const usos = await getTemaUsos(lineId);
  // Tipo automático: tipos recentes da linha (artigos + fila), atualizados a
  // cada título do lote para o próximo variar também.
  const tiposRecentes = line.tipoAutomatico ? await getRecentTipos(lineId) : [];
  const novosTitulos: { titulo: string; tema: string; tipo: ArticleTypeSlug | null }[] = [];
  for (let i = 0; i < quantidade; i++) {
    const tema = pickLeastRecentlyUsedTema(line.temas, usos);
    // Conta já este uso, para o próximo título do lote pegar outro tema.
    usos.push({ tema, at: new Date() });
    // Ordem: tema → tipo → título.
    let tipo: ArticleTypeSlug | null = null;
    if (line.tipoAutomatico) {
      tipo = await provider.chooseArticleType({
        tema,
        tiposRecentes: tiposRecentes.slice(0, 3),
        promptCustomizado: line.promptCustomizado ?? undefined,
      });
      tiposRecentes.unshift(tipo);
    }
    const sugestoes = await provider.generateTitles({
      tipo: tipo ?? (line.tipoArtigo as ArticleTypeSlug),
      tema,
      quantidade: 1,
      titulosExistentes: [...titulosExistentes, ...novosTitulos.map((n) => n.titulo)],
      assuntoNovo: line.intervaloMin === SEMANAL_INTERVAL_MIN,
    });
    const titulo = sugestoes[0];
    if (titulo) novosTitulos.push({ titulo, tema, tipo });
  }

  await prisma.$transaction(
    novosTitulos.map(({ titulo, tema, tipo }, index) => {
      const previstoPara = new Date(previstoBase.getTime() + (index + startOffset) * line.intervaloMin * 60_000);
      return prisma.titleQueueItem.create({ data: { lineId, titulo, tema, tipo, previstoPara, status: "NA_FILA" } });
    })
  );
}
