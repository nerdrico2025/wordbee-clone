import { describe, it, expect, vi, beforeEach } from "vitest";
import { fetch as undiciFetch } from "undici";
import { blocoFontes, gerarArtigoDeNoticia, montarNoticia, NoticiaError, pesquisarNoticia, tituloFinal } from "./noticia.js";
import { createTextProvider } from "./index.js";
import { buildArticleSystemPrompt } from "../prompts/common.js";

vi.mock("undici", async () => ({ ...(await vi.importActual<typeof import("undici")>("undici")), fetch: vi.fn() }));
const fetchMock = undiciFetch as unknown as ReturnType<typeof vi.fn>;

const AGORA = new Date("2026-12-31T18:00:00Z");
const anotacao = (url: string, content = "trecho") => ({ type: "url_citation", url_citation: { url, title: `Título de ${url}`, content } });
const ANOTACOES = [anotacao("http://www.a.com/x/", "um"), anotacao("https://a.com/x?utm=1", "dois"), anotacao("https://b.com/y")];
const resposta = (extra = {}) => ({
  encontrou: true,
  acontecimento: "Fulano venceu",
  data: "2026-12-28",
  fatos: [
    { fato: "f1", urls: ["https://a.com/x"] },
    { fato: "f2", urls: ["https://b.com/y"] },
    { fato: "f3", urls: ["https://b.com/y"] },
    { fato: "sem fonte real", urls: ["https://inventado.com/z"] },
  ],
  ...extra,
});
const chat = (conteudo: unknown, annotations: unknown[] = []) =>
  new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(conteudo), annotations } }] }), { status: 200 });

beforeEach(() => {
  fetchMock.mockReset();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("montarNoticia", () => {
  it("descarta fato cujo endereço não veio da busca e junta a mesma página", () => {
    const n = montarNoticia(resposta(), ANOTACOES, AGORA);
    expect(n.fatos).toEqual(["f1", "f2", "f3"]);
    expect(n.fontes.map((f) => [f.veiculo, f.trecho])).toEqual([["a.com", "um\ndois"], ["b.com", "trecho"]]);
    expect(n.fontes[0]!.url).toBe("https://www.a.com/x/");
  });
  it("recusa um veículo só, notícia velha e data ausente", () => {
    expect(() => montarNoticia(resposta(), [anotacao("https://b.com/y")], AGORA)).toThrow(NoticiaError);
    expect(() => montarNoticia(resposta({ data: "2026-10-01" }), ANOTACOES, AGORA)).toThrow(/últimos 30 dias/);
    expect(() => montarNoticia(resposta({ data: undefined }), ANOTACOES, AGORA)).toThrow(NoticiaError);
  });
});

describe("pesquisarNoticia", () => {
  it("sem chave do OpenRouter explica o que falta, sem chamar a rede", async () => {
    await expect(pesquisarNoticia(null, { tema: "xadrez" })).rejects.toThrow(/chave do OpenRouter/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("tenta de novo uma vez e, sem notícia, lança erro", async () => {
    fetchMock.mockImplementation(async () => chat({ encontrou: false }));
    await expect(pesquisarNoticia("k", { tema: "xadrez" }, AGORA)).rejects.toThrow(/Não encontrei notícia real/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("usa a busca na web e devolve a notícia", async () => {
    fetchMock.mockResolvedValueOnce(chat(resposta(), ANOTACOES));
    expect((await pesquisarNoticia("k", { tema: "xadrez" }, AGORA)).fontes).toHaveLength(2);
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body).tools[0].type).toBe("openrouter:web_search");
  });
});

describe("gerarArtigoDeNoticia", () => {
  const noticia = montarNoticia(resposta(), ANOTACOES, AGORA);
  const entrada = { tipo: "NOTICIAS" as const, tema: "x", titulo: "t", noticia };
  const artigo = { contentHtml: "<p>a</p>", excerpt: "e", slug: "t", metaTitle: "m" };

  it("reescreve com os problemas achados e acrescenta as fontes", async () => {
    const generateArticle = vi.fn(async () => artigo);
    fetchMock.mockResolvedValueOnce(chat({ semApoio: ["nome do hotel"] })).mockResolvedValueOnce(chat({ semApoio: [] }));
    const final = await gerarArtigoDeNoticia({ generateArticle }, "k", entrada);
    expect(generateArticle).toHaveBeenLastCalledWith(expect.objectContaining({ correcoes: ["nome do hotel"] }));
    expect(final.contentHtml).toContain("<h2>Fontes</h2>");
  });
  it("não devolve texto que continua sem apoio, nem conferência sem lista", async () => {
    const generateArticle = vi.fn(async () => artigo);
    fetchMock.mockImplementation(async () => chat({ semApoio: ["x"] }));
    await expect(gerarArtigoDeNoticia({ generateArticle }, "k", entrada)).rejects.toThrow(NoticiaError);
    fetchMock.mockImplementation(async () => chat({}));
    await expect(gerarArtigoDeNoticia({ generateArticle }, "k", entrada)).rejects.toThrow();
  });
  it("escapa o que vem das páginas", () => {
    const html = blocoFontes({ ...noticia, fontes: [{ url: 'https://a.com/"x', titulo: "<b>oi</b>", veiculo: "a.com", trecho: "" }] });
    expect(html).toContain("&lt;b&gt;oi");
    expect(html).toContain("https://a.com/&quot;x");
  });
  it("as regras da notícia vêm depois das instruções do usuário", () => {
    const p = buildArticleSystemPrompt({ tipoLabel: "notícias", estrutura: "", tema: "x", titulo: "t", promptCustomizado: "PEDIDO", noticia });
    expect(p.indexOf("REGRAS DA NOTÍCIA")).toBeGreaterThan(p.indexOf("PEDIDO"));
  });
});

it("nenhum provedor escreve notícia sem pesquisa", async () => {
  for (const nome of ["OPENAI", "GEMINI", "GROK", "OPENROUTER"] as const) {
    const p = createTextProvider(nome, "k");
    await expect(p.generateTitles({ tipo: "NOTICIAS", tema: "x" })).rejects.toThrow(NoticiaError);
    await expect(p.generateArticle({ tipo: "NOTICIAS", tema: "x", titulo: "t" })).rejects.toThrow(NoticiaError);
  }
  expect(fetchMock).not.toHaveBeenCalled();
});

it("tituloFinal: limite de 60 só fora de notícia", () => {
  const longo = "a".repeat(80);
  expect(tituloFinal("TUTORIAL", "t", longo)).toBe("t");
  expect(tituloFinal("NOTICIAS", "t", longo)).toBe(longo);
});
