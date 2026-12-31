import { describe, it, expect, vi, beforeEach } from "vitest";

const generateTitles = vi.fn();
const generateArticle = vi.fn();
const generateImage = vi.fn();
const uploadMedia = vi.fn();
const createPost = vi.fn();
const chooseCategory = vi.fn();
const chooseArticleType = vi.fn();
const listCategories = vi.fn();

const pesquisarNoticia = vi.fn();
const gerarArtigoDeNoticia = vi.fn();

const storageRead = vi.fn();

vi.mock("@wordbee/shared", async () => {
  const actual = await vi.importActual<typeof import("@wordbee/shared")>("@wordbee/shared");
  return {
    ...actual,
    createTextProvider: vi.fn(() => ({ generateTitles, generateArticle, chooseCategory, chooseArticleType })),
    createImageProvider: vi.fn(() => ({ generateImage })),
    uploadMedia,
    createPost,
    listCategories,
    pesquisarNoticia,
    gerarArtigoDeNoticia,
    getStorageDriver: vi.fn(() => ({ read: storageRead, save: vi.fn(), delete: vi.fn(), publicUrl: vi.fn() })),
  };
});

const getDecryptedApiKey = vi.fn(async () => "fake-key");
vi.mock("./api-keys.js", () => ({ getDecryptedApiKey }));

vi.mock("./wp-sites.js", () => ({
  getSiteCredentials: vi.fn(async () => ({ url: "https://blog.test", usuario: "admin", appPassword: "xxxx" })),
}));

const db = {
  productionLine: { findUnique: vi.fn(), update: vi.fn() },
  titleQueueItem: { findFirst: vi.fn(), update: vi.fn(), create: vi.fn(), count: vi.fn(), findMany: vi.fn(), groupBy: vi.fn() },
  article: { findUnique: vi.fn(), create: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn(), findMany: vi.fn(), groupBy: vi.fn() },
  lineReferenceImage: { findMany: vi.fn() },
  aiModelSettings: { findUnique: vi.fn() },
};

vi.mock("@wordbee/db", () => ({ prisma: db }));

const { runProductionLine } = await import("./line-pipeline.js");
const { clearAiModelSettingsCache } = await import("./ai-model-settings.js");
const shared = await import("@wordbee/shared");
const { AiProviderError, NoticiaError } = await import("@wordbee/shared");

const BASE_LINE = {
  id: "line-1",
  userId: "user-1",
  wpSiteId: "site-1",
  nome: "Linha de teste",
  categoriaWpId: null as number | null,
  categoriaAutomatica: false,
  tipoAutomatico: false,
  iaTexto: "GEMINI",
  iaImagem: "GEMINI",
  tipoArtigo: "TUTORIAL",
  temas: ["Tema A", "Tema B"],
  intervaloMin: 10,
  maxArtigos: null as number | null,
  geradosCount: 0,
  statusWp: "PUBLISH",
  promptCustomizado: null,
  status: "ATIVA",
  pauseReason: null,
  rateLimitBehavior: "ADIAR",
  consecutiveFailures: 0,
  nextRunAt: new Date(),
  lastRunAt: null,
};

const fakeRedis = { eval: vi.fn(async () => 1), decr: vi.fn(async () => 0) };

function noopLog() {
  /* silencia logs nos testes */
}

beforeEach(() => {
  vi.clearAllMocks();
  clearAiModelSettingsCache();
  db.aiModelSettings.findUnique.mockResolvedValue(null);
  db.titleQueueItem.count.mockResolvedValue(0);
  db.titleQueueItem.findMany.mockResolvedValue([]);
  db.article.findMany.mockResolvedValue([]);
  db.titleQueueItem.groupBy.mockResolvedValue([]);
  db.article.groupBy.mockResolvedValue([]);
  db.lineReferenceImage.findMany.mockResolvedValue([]);
  generateTitles.mockResolvedValue(["Título gerado pela IA"]);
});

describe("runProductionLine — imagens de referência", () => {
  function setUpArticleForImageGeneration() {
    db.titleQueueItem.findFirst.mockResolvedValue(null);
    db.article.findUnique.mockResolvedValue(null);
    db.article.create.mockResolvedValue({ id: "article-1" });
    db.article.findUniqueOrThrow.mockResolvedValue({
      id: "article-1",
      contentHtml: "<p>já gerado</p>",
      excerpt: "resumo",
      slug: "titulo",
      titulo: "Título gerado pela IA",
      wpMediaId: null,
    });
    generateImage.mockResolvedValue({ base64: "AAAA", mimeType: "image/png" });
    uploadMedia.mockResolvedValue({ id: 42, sourceUrl: "https://blog.test/img.png" });
    createPost.mockResolvedValue({ id: 99, link: "https://blog.test/post" });
    db.lineReferenceImage.findMany.mockResolvedValue([
      { id: "ref-1", lineId: "line-1", storageUrl: "/api/uploads/ref1.jpg", ordem: 0, createdAt: new Date() },
    ]);
    storageRead.mockResolvedValue(Buffer.from("fake-image-bytes"));
  }

  it("iaImagem=OPENROUTER: carrega e envia as imagens de referência cadastradas (registry declara suportaImagensReferencia)", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, iaImagem: "OPENROUTER" });
    setUpArticleForImageGeneration();

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(generateImage).toHaveBeenCalledTimes(1);
    expect(storageRead).toHaveBeenCalledTimes(1);
    const [{ referenceImages }] = generateImage.mock.calls[0] as [{ referenceImages?: { base64: string; mimeType: string }[] }];
    expect(referenceImages).toHaveLength(1);
    expect(referenceImages![0]).toEqual({ base64: Buffer.from("fake-image-bytes").toString("base64"), mimeType: "image/jpeg" });
  });

  it("iaImagem=OPENAI (sem suporte a imagens de referência no registry): não carrega do storage e envia referenceImages undefined", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, iaImagem: "OPENAI" });
    setUpArticleForImageGeneration();

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(generateImage).toHaveBeenCalledTimes(1);
    const [{ referenceImages }] = generateImage.mock.calls[0] as [{ referenceImages?: unknown[] }];
    expect(referenceImages).toBeUndefined();
    expect(storageRead).not.toHaveBeenCalled();
  });

  it("iaImagem=GEMINI: continua carregando e enviando as imagens de referência (comportamento anterior preservado)", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, iaImagem: "GEMINI" });
    setUpArticleForImageGeneration();

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(generateImage).toHaveBeenCalledTimes(1);
    const [{ referenceImages }] = generateImage.mock.calls[0] as [{ referenceImages?: unknown[] }];
    expect(referenceImages).toHaveLength(1);
    expect(referenceImages![0]).toMatchObject({ mimeType: "image/jpeg" });
  });
});

describe("runProductionLine — máximo atingido", () => {
  it("pausa a linha como CONCLUIDA e não chama nenhuma IA quando geradosCount já atingiu maxArtigos", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, maxArtigos: 5, geradosCount: 5 });

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(db.productionLine.update).toHaveBeenCalledWith({
      where: { id: "line-1" },
      data: { status: "CONCLUIDA", pauseReason: "Máximo de artigos atingido." },
    });
    expect(generateTitles).not.toHaveBeenCalled();
    expect(generateArticle).not.toHaveBeenCalled();
  });
});

describe("runProductionLine — rate limit", () => {
  it("com rateLimitBehavior=ADIAR, adia o próximo disparo sem contar como falha", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, rateLimitBehavior: "ADIAR" });
    db.titleQueueItem.findFirst.mockResolvedValue(null);
    generateTitles.mockRejectedValue(new AiProviderError("rate_limit", "gemini"));

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    const updateCalls = db.productionLine.update.mock.calls.map((c: unknown[]) => c[0]);
    const finalUpdate = updateCalls.at(-1) as { data: Record<string, unknown> };
    expect(finalUpdate.data.status).toBeUndefined();
    expect(finalUpdate.data.nextRunAt).toBeInstanceOf(Date);
  });

  it("com rateLimitBehavior=PAUSAR, pausa a linha imediatamente", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, rateLimitBehavior: "PAUSAR" });
    db.titleQueueItem.findFirst.mockResolvedValue(null);
    generateTitles.mockRejectedValue(new AiProviderError("rate_limit", "gemini"));

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(db.productionLine.update).toHaveBeenCalledWith({
      where: { id: "line-1" },
      data: { status: "PAUSADA", pauseReason: "Pausada: limite de uso do provedor de IA atingido." },
    });
  });
});

describe("runProductionLine — falha e retry", () => {
  it("tenta de novo após falha determinística e publica com sucesso na 3ª tentativa", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE });
    db.titleQueueItem.findFirst.mockResolvedValue(null);
    db.article.findUnique.mockResolvedValue(null);
    db.article.create.mockResolvedValue({ id: "article-1" });
    db.article.findUniqueOrThrow.mockResolvedValue({ id: "article-1", contentHtml: null, excerpt: null, slug: null, titulo: "Título gerado pela IA", wpMediaId: null });

    generateArticle
      .mockRejectedValueOnce(new Error("erro transitório 1"))
      .mockRejectedValueOnce(new Error("erro transitório 2"))
      .mockResolvedValueOnce({ contentHtml: "<p>ok</p>", excerpt: "resumo", slug: "titulo", metaTitle: "Título Final" });
    generateImage.mockResolvedValue({ base64: "AAAA", mimeType: "image/png" });
    uploadMedia.mockResolvedValue({ id: 42, sourceUrl: "https://blog.test/img.png" });
    createPost.mockResolvedValue({ id: 99, link: "https://blog.test/post" });

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(generateArticle).toHaveBeenCalledTimes(3);
    expect(createPost).toHaveBeenCalledTimes(1);
    const successUpdate = db.article.update.mock.calls.find((c: unknown[]) => (c[0] as { data: Record<string, unknown> }).data.status === "PUBLICADO");
    expect(successUpdate).toBeTruthy();
  }, 15_000);

  it("após esgotar as 3 tentativas, marca o artigo como FALHA e incrementa consecutiveFailures", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, consecutiveFailures: 1 });
    db.titleQueueItem.findFirst.mockResolvedValue(null);
    db.article.findUnique.mockResolvedValue(null);
    db.article.create.mockResolvedValue({ id: "article-2" });
    db.article.findUniqueOrThrow.mockResolvedValue({ id: "article-2", contentHtml: null, excerpt: null, slug: null, titulo: "Título gerado pela IA", wpMediaId: null });

    generateArticle.mockRejectedValue(new Error("sempre falha"));

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(generateArticle).toHaveBeenCalledTimes(3);
    expect(db.article.update).toHaveBeenCalledWith({
      where: { id: "article-2" },
      data: { status: "FALHA", erroMsg: "sempre falha" },
    });
    expect(db.productionLine.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ consecutiveFailures: 2 }) })
    );
  }, 15_000);

  it("pausa a linha após atingir 5 falhas consecutivas", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, consecutiveFailures: 4 });
    db.titleQueueItem.findFirst.mockResolvedValue(null);
    db.article.findUnique.mockResolvedValue(null);
    db.article.create.mockResolvedValue({ id: "article-3" });
    db.article.findUniqueOrThrow.mockResolvedValue({ id: "article-3", contentHtml: null, excerpt: null, slug: null, titulo: "Título gerado pela IA", wpMediaId: null });

    generateArticle.mockRejectedValue(new Error("falha final"));

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(db.productionLine.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "PAUSADA", consecutiveFailures: 5 }) })
    );
  }, 15_000);
});

describe("runProductionLine — idempotência / duplicidade", () => {
  it("não gera nem publica de novo se já existe um artigo não-FALHA com a mesma idempotencyKey", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE });
    db.titleQueueItem.findFirst.mockResolvedValue({ id: "title-1", titulo: "Título já na fila", previstoPara: new Date() });
    db.article.findUnique.mockResolvedValue({ id: "article-existente", status: "PUBLICADO" });

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(db.article.create).not.toHaveBeenCalled();
    expect(generateArticle).not.toHaveBeenCalled();
    expect(createPost).not.toHaveBeenCalled();
  });
});

describe("runProductionLine — rede de segurança contra exceção inesperada", () => {
  it("erro fora do try/catch dos providers (ex.: getDecryptedApiKey lançando de verdade) nunca escapa: registra falha genérica", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, consecutiveFailures: 1 });
    db.titleQueueItem.findFirst.mockResolvedValue(null);
    getDecryptedApiKey.mockRejectedValueOnce(new Error("Postgres indisponível"));

    // A garantia central: um erro totalmente inesperado nunca pode escapar
    // de runProductionLine — o scheduler cron+Postgres precisa liberar o
    // lock da linha (`releaseLine`, no `finally` de `line-scheduler.ts`)
    // não importa o que aconteça aqui dentro; se isso lançasse, a linha
    // ficaria travada (locked_at preso) até o timeout de lock morto. Ver
    // DECISIONS.md.
    await expect(runProductionLine(fakeRedis as never, "line-1", noopLog)).resolves.toBeUndefined();

    expect(db.productionLine.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ consecutiveFailures: 2 }) })
    );
  });

  it("se até a releitura da linha no catch falhar (Postgres realmente fora do ar), ainda assim resolve sem lançar", async () => {
    db.productionLine.findUnique.mockResolvedValueOnce({ ...BASE_LINE }).mockRejectedValueOnce(new Error("Postgres indisponível"));
    db.titleQueueItem.findFirst.mockResolvedValue(null);
    getDecryptedApiKey.mockRejectedValueOnce(new Error("timeout de rede"));

    await expect(runProductionLine(fakeRedis as never, "line-1", noopLog)).resolves.toBeUndefined();
  });
});

describe("runProductionLine — modelo de IA configurável pelo painel", () => {
  function setUpSuccessfulRun() {
    db.titleQueueItem.findFirst.mockResolvedValue(null);
    db.article.findUnique.mockResolvedValue(null);
    db.article.create.mockResolvedValue({ id: "article-1" });
    db.article.findUniqueOrThrow.mockResolvedValue({
      id: "article-1",
      contentHtml: null,
      excerpt: null,
      slug: null,
      titulo: "Título gerado pela IA",
      wpMediaId: null,
    });
    generateArticle.mockResolvedValue({ contentHtml: "<p>x</p>", excerpt: "e", slug: "s", metaTitle: "Meta" });
    generateImage.mockResolvedValue({ base64: "AAAA", mimeType: "image/png" });
    uploadMedia.mockResolvedValue({ id: 42, sourceUrl: "https://blog.test/img.png" });
    createPost.mockResolvedValue({ id: 99, link: "https://blog.test/post" });
  }

  it("configuração alterada no banco entre dois ticks: o segundo tick usa o modelo novo, sem restart", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-11-25T12:00:00Z"));
      db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, iaTexto: "OPENROUTER", iaImagem: "OPENROUTER" });
      setUpSuccessfulRun();
      db.aiModelSettings.findUnique.mockResolvedValue({
        textProvider: "OPENROUTER",
        textModel: "modelo/antigo",
        imageProvider: "OPENROUTER",
        imageModel: "imagem/antiga",
      });

      await runProductionLine(fakeRedis as never, "line-1", noopLog);

      // Usuário troca o modelo no painel; próximo tick do scheduler (90s depois).
      db.aiModelSettings.findUnique.mockResolvedValue({
        textProvider: "OPENROUTER",
        textModel: "modelo/novo",
        imageProvider: "OPENROUTER",
        imageModel: "imagem/nova",
      });
      vi.setSystemTime(new Date("2026-11-25T12:01:30Z"));

      await runProductionLine(fakeRedis as never, "line-1", noopLog);

      const textCalls = vi.mocked(shared.createTextProvider).mock.calls;
      const imageCalls = vi.mocked(shared.createImageProvider).mock.calls;
      expect(textCalls[0]).toEqual(["OPENROUTER", "fake-key", "modelo/antigo"]);
      expect(textCalls[1]).toEqual(["OPENROUTER", "fake-key", "modelo/novo"]);
      expect(imageCalls[0]).toEqual(["OPENROUTER", "fake-key", "imagem/antiga"]);
      expect(imageCalls[1]).toEqual(["OPENROUTER", "fake-key", "imagem/nova"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("grava no artigo o model id usado (modeloTexto/modeloImagem)", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, iaTexto: "OPENROUTER", iaImagem: "OPENROUTER" });
    setUpSuccessfulRun();
    db.aiModelSettings.findUnique.mockResolvedValue({ textProvider: "OPENROUTER", textModel: "t/x", imageProvider: "OPENROUTER", imageModel: "i/y" });

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    const [createArgs] = db.article.create.mock.calls[0] as [{ data: { modeloTexto: string; modeloImagem: string } }];
    expect(createArgs.data.modeloTexto).toBe("t/x");
    expect(createArgs.data.modeloImagem).toBe("i/y");
  });

  it("modelo salvo para o OpenRouter não vaza para uma linha que usa Gemini", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, iaTexto: "GEMINI", iaImagem: "GEMINI" });
    setUpSuccessfulRun();
    db.aiModelSettings.findUnique.mockResolvedValue({ textProvider: "OPENROUTER", textModel: "t/x", imageProvider: "OPENROUTER", imageModel: "i/y" });

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    const [, , modelId] = vi.mocked(shared.createTextProvider).mock.calls[0]!;
    expect(modelId).not.toBe("t/x");
    expect(modelId).toBe(shared.resolveModelId("text", "GEMINI"));
  });
});

describe("runProductionLine — categoria automática", () => {
  const CATEGORIAS = [
    { id: 1, name: "Sem categoria" },
    { id: 7, name: "Receitas" },
    { id: 9, name: "Viagens" },
  ];

  function setUpReadyArticle(overrides: Record<string, unknown> = {}) {
    db.titleQueueItem.findFirst.mockResolvedValue(null);
    db.article.findUnique.mockResolvedValue(null);
    db.article.create.mockResolvedValue({ id: "article-cat" });
    db.article.findUniqueOrThrow.mockResolvedValue({
      id: "article-cat",
      contentHtml: "<p>pronto</p>",
      excerpt: "resumo",
      slug: "titulo",
      titulo: "Bolo de cenoura fofinho",
      wpMediaId: 42,
      categoriaWpId: null,
      ...overrides,
    });
    createPost.mockResolvedValue({ id: 99, link: "https://blog.test/post" });
    listCategories.mockResolvedValue(CATEGORIAS);
  }

  it("escolha válida: busca as categorias do site, grava no artigo, publica nela e registra categoria_escolhida", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, categoriaAutomatica: true });
    setUpReadyArticle();
    chooseCategory.mockResolvedValue({ id: 7, name: "Receitas" });
    const events: { event: string; detail?: string }[] = [];

    await runProductionLine(fakeRedis as never, "line-1", (l) => events.push(l));

    expect(listCategories).toHaveBeenCalledTimes(1);
    expect(chooseCategory).toHaveBeenCalledWith(
      expect.objectContaining({ titulo: "Bolo de cenoura fofinho", excerpt: "resumo", categorias: CATEGORIAS })
    );
    expect(db.article.update).toHaveBeenCalledWith({ where: { id: "article-cat" }, data: { categoriaWpId: 7 } });
    expect(createPost).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ categoryId: 7 }));
    expect(events).toContainEqual(expect.objectContaining({ event: "categoria_escolhida", detail: "Receitas" }));
    expect(events.at(-1)?.event).not.toBe("categoria_escolhida");
    expect(events.map((e) => e.event)).toContain("publicado");
  });

  it("ID fora da lista: não publica, marca o artigo como FALHA e conta falha da linha", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, categoriaAutomatica: true });
    setUpReadyArticle();
    // Usa a implementação real do shared: o provedor "responde" 999.
    const { chooseCategoryWith } = shared;
    chooseCategory.mockImplementation((input) => chooseCategoryWith(input, async () => "999"));

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(createPost).not.toHaveBeenCalled();
    expect(db.article.update).toHaveBeenCalledWith({
      where: { id: "article-cat" },
      data: { status: "FALHA", erroMsg: "A IA escolheu a categoria 999, que não está entre as categorias do site." },
    });
    expect(db.productionLine.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ consecutiveFailures: 1 }) })
    );
  }, 15_000);

  it("rate limit na escolha da categoria segue o tratamento atual (ADIAR, sem contar falha)", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, categoriaAutomatica: true });
    setUpReadyArticle();
    chooseCategory.mockRejectedValue(new AiProviderError("rate_limit", "gemini"));

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(createPost).not.toHaveBeenCalled();
    const finalUpdate = db.productionLine.update.mock.calls.at(-1)![0] as { data: Record<string, unknown> };
    expect(finalUpdate.data.consecutiveFailures).toBeUndefined();
    expect(finalUpdate.data.nextRunAt).toBeInstanceOf(Date);
  });

  it("categoria fixa: comportamento inalterado (não lista categorias nem chama a IA)", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, categoriaWpId: 5 });
    setUpReadyArticle({ categoriaWpId: 5 });

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(listCategories).not.toHaveBeenCalled();
    expect(chooseCategory).not.toHaveBeenCalled();
    expect(db.article.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ categoriaWpId: 5 }) }));
    expect(createPost).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ categoryId: 5 }));
  });

  it("sem categoria: continua publicando sem categoria", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE });
    setUpReadyArticle();

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(chooseCategory).not.toHaveBeenCalled();
    expect(createPost).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ categoryId: undefined }));
  });

  it("nova tentativa reaproveita a categoria já gravada no artigo, sem escolher de novo", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, categoriaAutomatica: true });
    // Artigo da fila que falhou antes (mesma idempotencyKey) e já tem categoria escolhida.
    db.titleQueueItem.findFirst.mockResolvedValue({ id: "title-9", titulo: "Bolo de cenoura fofinho", tema: "Tema B", previstoPara: new Date() });
    db.article.findUnique.mockResolvedValue({ id: "article-cat", status: "FALHA" });
    db.article.findUniqueOrThrow.mockResolvedValue({
      id: "article-cat",
      contentHtml: "<p>pronto</p>",
      excerpt: "resumo",
      slug: "titulo",
      titulo: "Bolo de cenoura fofinho",
      wpMediaId: 42,
      categoriaWpId: 9,
    });
    createPost.mockResolvedValue({ id: 99, link: "https://blog.test/post" });

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(db.article.create).not.toHaveBeenCalled();
    expect(listCategories).not.toHaveBeenCalled();
    expect(chooseCategory).not.toHaveBeenCalled();
    expect(createPost).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ categoryId: 9 }));
  });

  it("dentro do mesmo tick, falha depois da escolha não escolhe de novo na tentativa seguinte", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, categoriaAutomatica: true });
    setUpReadyArticle();
    // 1ª leitura: sem categoria; depois da escolha gravada, as releituras já a trazem.
    db.article.findUniqueOrThrow
      .mockResolvedValueOnce({ id: "article-cat", contentHtml: "<p>pronto</p>", excerpt: "resumo", slug: "t", titulo: "T", wpMediaId: 42, categoriaWpId: null })
      .mockResolvedValue({ id: "article-cat", contentHtml: "<p>pronto</p>", excerpt: "resumo", slug: "t", titulo: "T", wpMediaId: 42, categoriaWpId: 7 });
    chooseCategory.mockResolvedValue({ id: 7, name: "Receitas" });
    createPost.mockRejectedValueOnce(new Error("WordPress caiu")).mockResolvedValue({ id: 99, link: "https://blog.test/post" });

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(chooseCategory).toHaveBeenCalledTimes(1);
    expect(createPost).toHaveBeenCalledTimes(2);
    expect(createPost).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ categoryId: 7 }));
  }, 15_000);
});

describe("runProductionLine — temas", () => {
  function setUpPublish() {
    db.article.findUnique.mockResolvedValue(null);
    db.article.create.mockResolvedValue({ id: "article-t" });
    db.article.findUniqueOrThrow.mockResolvedValue({ id: "article-t", contentHtml: null, excerpt: null, slug: null, titulo: "T", wpMediaId: 42, categoriaWpId: null });
    generateArticle.mockResolvedValue({ contentHtml: "<p>ok</p>", excerpt: "r", slug: "t", metaTitle: "" });
    createPost.mockResolvedValue({ id: 99, link: "https://blog.test/post" });
  }

  it("título da fila usa o tema gravado no item (não sorteia)", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, temas: ["Tema A", "Tema B", "Tema C"] });
    db.titleQueueItem.findFirst.mockResolvedValue({ id: "title-1", titulo: "Da fila", tema: "Tema C", previstoPara: new Date() });
    setUpPublish();

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(generateArticle).toHaveBeenCalledWith(expect.objectContaining({ tema: "Tema C", titulo: "Da fila" }));
    expect(db.article.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ tema: "Tema C" }) }));
  });

  it("título novo usa o tema usado há mais tempo (fila + artigos) e a reposição da fila grava o tema", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, temas: ["Tema A", "Tema B", "Tema C"] });
    db.titleQueueItem.findFirst.mockResolvedValue(null);
    db.titleQueueItem.groupBy.mockResolvedValue([{ tema: "Tema A", _max: { createdAt: new Date("2026-12-02") } }]);
    db.article.groupBy.mockResolvedValue([
      { tema: "Tema B", _max: { createdAt: new Date("2026-11-01") } },
      { tema: "Tema C", _max: { createdAt: new Date("2026-12-01") } },
    ]);
    setUpPublish();

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(generateTitles.mock.calls[0]![0]).toEqual(expect.objectContaining({ tema: "Tema B" }));
    expect(db.titleQueueItem.create).toHaveBeenCalledWith({ data: expect.objectContaining({ tema: "Tema B", status: "NA_FILA" }) });
  });
});

describe("runProductionLine — linha diária (1440 min)", () => {
  function setUp(line: Record<string, unknown>) {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, ...line });
    db.titleQueueItem.findFirst.mockResolvedValue(null);
    db.titleQueueItem.count.mockResolvedValue(3);
    db.article.findUnique.mockResolvedValue(null);
    db.article.create.mockResolvedValue({ id: "article-d" });
    db.article.findUniqueOrThrow.mockResolvedValue({ id: "article-d", contentHtml: "<p>ok</p>", excerpt: "r", slug: "t", titulo: "T", wpMediaId: 42, categoriaWpId: null });
  }

  it("após sucesso, o próximo disparo é o nextRunAt anterior + 24h, sem jitter", async () => {
    const anterior = new Date(Date.now() - 5 * 60_000);
    setUp({ intervaloMin: 1440, nextRunAt: anterior });
    createPost.mockResolvedValue({ id: 99, link: "https://blog.test/post" });

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    const final = db.productionLine.update.mock.calls.at(-1)![0] as { data: { nextRunAt: Date } };
    expect(final.data.nextRunAt.getTime()).toBe(anterior.getTime() + 24 * 60 * 60_000);
  });

  it("após falha comum, também ancora em 24h (avançando até ficar no futuro)", async () => {
    const anterior = new Date(Date.now() - (2 * 24 * 60 + 30) * 60_000); // atrasada 2 dias e meia hora
    setUp({ intervaloMin: 1440, nextRunAt: anterior });
    createPost.mockRejectedValue(new Error("WordPress caiu"));

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    const final = db.productionLine.update.mock.calls.at(-1)![0] as { data: { nextRunAt: Date } };
    expect(final.data.nextRunAt.getTime()).toBe(anterior.getTime() + 3 * 24 * 60 * 60_000);
  }, 15_000);
});

describe("runProductionLine — tipo de artigo automático", () => {
  function setUpArticle(overrides: Record<string, unknown> = {}) {
    db.article.findUnique.mockResolvedValue(null);
    db.article.create.mockImplementation(async ({ data }: { data: { tipo: string } }) => ({ id: "article-tipo", tipo: data.tipo }));
    // O artigo relido traz o tipo gravado na criação.
    db.article.findUniqueOrThrow.mockImplementation(async () => ({
      id: "article-tipo",
      contentHtml: null,
      excerpt: null,
      slug: null,
      titulo: "T",
      wpMediaId: 42,
      categoriaWpId: null,
      tipo: (db.article.create.mock.calls.at(-1)?.[0] as { data: { tipo: string } } | undefined)?.data.tipo,
      ...overrides,
    }));
    generateArticle.mockResolvedValue({ contentHtml: "<p>ok</p>", excerpt: "resumo", slug: "t", metaTitle: "" });
    createPost.mockResolvedValue({ id: 99, link: "https://blog.test/post" });
  }

  it("escolha válida: tema → tipo → título → conteúdo, grava no artigo e registra tipo_escolhido", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, tipoAutomatico: true, tipoArtigo: "GUIA_COMPLETO", promptCustomizado: "Seja prático." });
    db.titleQueueItem.findFirst.mockResolvedValue(null);
    db.article.findMany.mockResolvedValue([{ tipo: "FAQ", createdAt: new Date("2026-12-01") }]);
    chooseArticleType.mockResolvedValue("LISTICLE");
    setUpArticle();
    const events: { event: string; detail?: string }[] = [];

    await runProductionLine(fakeRedis as never, "line-1", (l) => events.push(l));

    expect(chooseArticleType).toHaveBeenCalledWith({ tema: "Tema A", tiposRecentes: ["FAQ"], promptCustomizado: "Seja prático." });
    expect(chooseArticleType.mock.invocationCallOrder[0]!).toBeLessThan(generateTitles.mock.invocationCallOrder[0]!);
    expect(generateTitles.mock.calls[0]![0]).toEqual(expect.objectContaining({ tipo: "LISTICLE", tema: "Tema A" }));
    expect(db.article.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ tipo: "LISTICLE" }) }));
    expect(generateArticle).toHaveBeenCalledWith(expect.objectContaining({ tipo: "LISTICLE" }));
    expect(events).toContainEqual({ lineId: "line-1", event: "tipo_escolhido", detail: "LISTICLE" });
    expect(events.map((e) => e.event)).toContain("publicado");
  });

  it("tipo fora da lista: não gera título nem artigo e conta falha da linha", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, tipoAutomatico: true });
    db.titleQueueItem.findFirst.mockResolvedValue(null);
    const { chooseArticleTypeWith } = shared;
    chooseArticleType.mockImplementation((input) => chooseArticleTypeWith(input, async () => "NOTICIAS"));
    const events: { event: string; detail?: string }[] = [];

    await runProductionLine(fakeRedis as never, "line-1", (l) => events.push(l));

    expect(generateTitles).not.toHaveBeenCalled();
    expect(db.article.create).not.toHaveBeenCalled();
    expect(events).toContainEqual(
      expect.objectContaining({ event: "falha_tipo", detail: 'A IA escolheu o tipo "NOTICIAS", que não é permitido no tipo automático.' })
    );
    expect(db.productionLine.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ consecutiveFailures: 1 }) }));
  });

  it("rate limit na escolha do tipo segue o tratamento do título (ADIAR, sem contar falha)", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, tipoAutomatico: true });
    db.titleQueueItem.findFirst.mockResolvedValue(null);
    chooseArticleType.mockRejectedValue(new AiProviderError("rate_limit", "gemini"));

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(generateTitles).not.toHaveBeenCalled();
    const finalUpdate = db.productionLine.update.mock.calls.at(-1)![0] as { data: Record<string, unknown> };
    expect(finalUpdate.data.consecutiveFailures).toBeUndefined();
    expect(finalUpdate.data.nextRunAt).toBeInstanceOf(Date);
  });

  it("linha com tipo fixo: inalterada (não chama a IA para tipo; título, artigo e fila usam o tipo da linha)", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, tipoArtigo: "RECEITA" });
    db.titleQueueItem.findFirst.mockResolvedValue(null);
    setUpArticle();

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(chooseArticleType).not.toHaveBeenCalled();
    expect(generateTitles).toHaveBeenCalledWith(expect.objectContaining({ tipo: "RECEITA" }));
    expect(generateArticle).toHaveBeenCalledWith(expect.objectContaining({ tipo: "RECEITA" }));
    expect(db.titleQueueItem.create).toHaveBeenCalledWith({ data: expect.objectContaining({ tipo: null }) });
  });

  it("tipo da fila preservado do título até o conteúdo, sem escolher de novo", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, tipoAutomatico: true });
    db.titleQueueItem.findFirst.mockResolvedValue({ id: "title-1", titulo: "10 perguntas sobre X", tema: "Tema B", tipo: "FAQ", previstoPara: new Date() });
    db.titleQueueItem.count.mockResolvedValue(3);
    setUpArticle();

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(chooseArticleType).not.toHaveBeenCalled();
    expect(generateTitles).not.toHaveBeenCalled();
    expect(db.article.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ tipo: "FAQ", tema: "Tema B" }) }));
    expect(generateArticle).toHaveBeenCalledWith(expect.objectContaining({ tipo: "FAQ", tema: "Tema B", titulo: "10 perguntas sobre X" }));
  });

  it("item antigo da fila sem tipo em linha automática: escolhe na hora", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, tipoAutomatico: true });
    db.titleQueueItem.findFirst.mockResolvedValue({ id: "title-2", titulo: "Antigo", tema: null, tipo: null, previstoPara: new Date() });
    db.titleQueueItem.count.mockResolvedValue(3);
    chooseArticleType.mockResolvedValue("TUTORIAL");
    setUpArticle();

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(chooseArticleType).toHaveBeenCalledTimes(1);
    expect(generateArticle).toHaveBeenCalledWith(expect.objectContaining({ tipo: "TUTORIAL", titulo: "Antigo" }));
  });

  it("nova tentativa no mesmo tick reaproveita o tipo gravado (escolhe uma vez só)", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, tipoAutomatico: true });
    db.titleQueueItem.findFirst.mockResolvedValue(null);
    db.titleQueueItem.count.mockResolvedValue(3);
    chooseArticleType.mockResolvedValue("COMPARATIVO");
    setUpArticle();
    generateArticle
      .mockRejectedValueOnce(new Error("erro transitório"))
      .mockResolvedValue({ contentHtml: "<p>ok</p>", excerpt: "resumo", slug: "t", metaTitle: "" });

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(chooseArticleType).toHaveBeenCalledTimes(1);
    expect(generateArticle).toHaveBeenCalledTimes(2);
    for (const call of generateArticle.mock.calls) expect(call[0]).toEqual(expect.objectContaining({ tipo: "COMPARATIVO" }));
  }, 15_000);

  it("artigo existente com FALHA usa o tipo gravado nele no conteúdo", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, tipoAutomatico: true });
    db.titleQueueItem.findFirst.mockResolvedValue({ id: "title-3", titulo: "T", tema: "Tema A", tipo: "FAQ", previstoPara: new Date() });
    db.titleQueueItem.count.mockResolvedValue(3);
    setUpArticle({ tipo: "CURIOSIDADES" });
    db.article.findUnique.mockResolvedValue({ id: "article-tipo", status: "FALHA", tipo: "CURIOSIDADES" });

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(db.article.create).not.toHaveBeenCalled();
    expect(chooseArticleType).not.toHaveBeenCalled();
    expect(generateArticle).toHaveBeenCalledWith(expect.objectContaining({ tipo: "CURIOSIDADES" }));
  });

  it("reposição da fila em linha automática escolhe o tipo antes do título e grava no item", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, tipoAutomatico: true });
    db.titleQueueItem.findFirst.mockResolvedValue({ id: "title-4", titulo: "Da fila", tema: "Tema A", tipo: "FAQ", previstoPara: new Date() });
    chooseArticleType.mockResolvedValue("PASSO_A_PASSO");
    setUpArticle();

    await runProductionLine(fakeRedis as never, "line-1", noopLog);

    expect(chooseArticleType).toHaveBeenCalledTimes(1);
    expect(generateTitles).toHaveBeenCalledWith(expect.objectContaining({ tipo: "PASSO_A_PASSO" }));
    expect(db.titleQueueItem.create).toHaveBeenCalledWith({ data: expect.objectContaining({ tipo: "PASSO_A_PASSO", status: "NA_FILA" }) });
  });

  it("combinado com categoria automática: escolhe tipo e categoria, publica com os dois", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...BASE_LINE, tipoAutomatico: true, categoriaAutomatica: true });
    db.titleQueueItem.findFirst.mockResolvedValue(null);
    db.titleQueueItem.count.mockResolvedValue(3);
    chooseArticleType.mockResolvedValue("FAQ");
    listCategories.mockResolvedValue([{ id: 7, name: "Receitas" }, { id: 9, name: "Viagens" }]);
    chooseCategory.mockResolvedValue({ id: 9, name: "Viagens" });
    setUpArticle();
    const events: string[] = [];

    await runProductionLine(fakeRedis as never, "line-1", (l) => events.push(l.event));

    expect(generateArticle).toHaveBeenCalledWith(expect.objectContaining({ tipo: "FAQ" }));
    expect(createPost).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ categoryId: 9 }));
    expect(events.indexOf("tipo_escolhido")).toBeLessThan(events.indexOf("categoria_escolhida"));
    expect(events.indexOf("categoria_escolhida")).toBeLessThan(events.indexOf("publicado"));
  });
});

describe("runProductionLine — notícias", () => {
  const NOTICIA = { acontecimento: "Fulano venceu", data: "2026-12-28", fatos: ["a", "b", "c"], fontes: [] };
  const LINHA = { ...BASE_LINE, tipoArtigo: "NOTICIAS" };

  beforeEach(() => {
    db.productionLine.findUnique.mockResolvedValue(LINHA);
    db.titleQueueItem.findFirst.mockResolvedValue(null);
    db.article.findUnique.mockResolvedValue(null);
    db.article.create.mockResolvedValue({ id: "article-1" });
    db.article.findUniqueOrThrow.mockResolvedValue({ id: "article-1", tipo: "NOTICIAS", contentHtml: null, titulo: "Título", wpMediaId: 7 });
    gerarArtigoDeNoticia.mockResolvedValue({ contentHtml: "<p>real</p>", excerpt: "r", slug: "s", metaTitle: "Título fiel às fontes" });
    createPost.mockResolvedValue({ id: 1, link: "https://blog.test/p", situacao: "PUBLICADO" });
    pesquisarNoticia.mockReset();
  });

  it("pesquisa antes do título, escreve pela notícia e não repõe a fila", async () => {
    pesquisarNoticia.mockResolvedValue(NOTICIA);
    await runProductionLine(fakeRedis as never, "line-1", noopLog);
    expect(generateTitles).toHaveBeenCalledTimes(1);
    expect(generateTitles.mock.calls[0]![0]).toMatchObject({ noticia: NOTICIA });
    expect(generateArticle).not.toHaveBeenCalled();
    expect(createPost.mock.calls[0]![1]).toMatchObject({ title: "Título fiel às fontes", contentHtml: "<p>real</p>" });
    expect(db.titleQueueItem.create).not.toHaveBeenCalled();
  });

  it("sem notícia real: não cria artigo nem publica, e conta como falha", async () => {
    pesquisarNoticia.mockRejectedValue(new NoticiaError("Não encontrei notícia real"));
    await runProductionLine(fakeRedis as never, "line-1", noopLog);
    expect(db.article.create).not.toHaveBeenCalled();
    expect(createPost).not.toHaveBeenCalled();
    expect(db.productionLine.update.mock.calls[0]![0].data).toMatchObject({ consecutiveFailures: 1 });
  });

  it("título da fila sem notícia que o confirme é descartado e a linha segue pelo tema", async () => {
    db.titleQueueItem.findFirst.mockResolvedValue({ id: "t1", titulo: "Inventado", tema: "Tema A", tipo: null });
    pesquisarNoticia.mockRejectedValueOnce(new NoticiaError("nada")).mockResolvedValueOnce(NOTICIA);
    await runProductionLine(fakeRedis as never, "line-1", noopLog);
    expect(db.titleQueueItem.update).toHaveBeenCalledWith({ where: { id: "t1" }, data: { status: "DESCARTADO" } });
    expect(createPost).toHaveBeenCalledTimes(1);
  });

  it("outros tipos não pesquisam", async () => {
    db.productionLine.findUnique.mockResolvedValue(BASE_LINE);
    generateArticle.mockResolvedValue({ contentHtml: "<p>x</p>", excerpt: "", slug: "s", metaTitle: "" });
    await runProductionLine(fakeRedis as never, "line-1", noopLog);
    expect(pesquisarNoticia).not.toHaveBeenCalled();
    expect(generateArticle).toHaveBeenCalledTimes(1);
  });
});

describe("runProductionLine — linha semanal", () => {
  const terca = new Date("2027-01-05T11:00:00Z");
  const LINHA = { ...BASE_LINE, intervaloMin: 10080, nextRunAt: terca };

  it("5ª falha pausa sem perder o dia escolhido", async () => {
    db.productionLine.findUnique.mockResolvedValue({ ...LINHA, consecutiveFailures: 4 });
    db.titleQueueItem.findFirst.mockResolvedValue(null);
    generateTitles.mockRejectedValue(new Error("x"));
    await runProductionLine(fakeRedis as never, "line-1", noopLog);
    expect(db.productionLine.update.mock.calls[0]![0].data).toMatchObject({ status: "PAUSADA", consecutiveFailures: 5, nextRunAt: new Date("2027-01-06T11:00:00Z") });
  });

  it("pede assunto novo no título; linha diária não", async () => {
    generateTitles.mockRejectedValue(new Error("x"));
    db.titleQueueItem.findFirst.mockResolvedValue(null);
    for (const [intervaloMin, esperado] of [[10080, true], [1440, false]] as const) {
      db.productionLine.findUnique.mockResolvedValue({ ...LINHA, intervaloMin });
      await runProductionLine(fakeRedis as never, "line-1", noopLog);
      expect(generateTitles.mock.lastCall![0].assuntoNovo).toBe(esperado);
    }
  });
});
