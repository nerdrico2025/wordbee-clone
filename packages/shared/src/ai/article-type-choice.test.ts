import { describe, it, expect, vi } from "vitest";
import {
  AUTO_ARTICLE_TYPES,
  buildArticleTypeChoicePrompt,
  chooseArticleTypeWith,
  parseArticleTypeChoiceResponse,
  recentArticleTypes,
} from "./article-type-choice.js";

describe("chooseArticleTypeWith", () => {
  it("escolha válida: devolve o código respondido pela IA", async () => {
    const ask = vi.fn(async () => "LISTICLE");
    await expect(chooseArticleTypeWith({ tema: "Dicas de produtividade" }, ask)).resolves.toBe("LISTICLE");
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("tipo fora da lista permitida (ex.: NOTICIAS): lança erro claro em português", async () => {
    await expect(chooseArticleTypeWith({ tema: "X" }, async () => "NOTICIAS")).rejects.toThrow(
      'A IA escolheu o tipo "NOTICIAS", que não é permitido no tipo automático.'
    );
  });

  it("código inexistente também é rejeitado", async () => {
    await expect(chooseArticleTypeWith({ tema: "X" }, async () => "ENSAIO")).rejects.toThrow(/não é permitido/);
  });
});

describe("parseArticleTypeChoiceResponse", () => {
  it("tolera espaços, aspas, ponto final, caixa e bloco de código", () => {
    expect(parseArticleTypeChoiceResponse(" faq.\n")).toBe("FAQ");
    expect(parseArticleTypeChoiceResponse('"PASSO_A_PASSO"')).toBe("PASSO_A_PASSO");
    expect(parseArticleTypeChoiceResponse("```\nGUIA_COMPLETO\n```")).toBe("GUIA_COMPLETO");
    expect(parseArticleTypeChoiceResponse("passo a passo")).toBe("PASSO_A_PASSO");
  });

  it("rejeita todos os tipos que ficam fora do automático", () => {
    for (const tipo of ["NOTICIAS", "NOVIDADES", "REVIEWS", "ESTUDO_DE_CASO", "OPINIAO", "ANALISE"]) {
      expect(() => parseArticleTypeChoiceResponse(tipo)).toThrow(/não é permitido/);
    }
  });

  it("rejeita resposta vazia ou com texto além do código", () => {
    expect(() => parseArticleTypeChoiceResponse("  ")).toThrow(/não respondeu/);
    expect(() => parseArticleTypeChoiceResponse("Escolho TUTORIAL")).toThrow(/não é permitido/);
  });
});

describe("buildArticleTypeChoicePrompt", () => {
  it("lista só os tipos permitidos, com a restrição de RECEITA, os recentes e o prompt da linha", () => {
    const { user } = buildArticleTypeChoicePrompt({
      tema: "Jardinagem",
      tiposRecentes: ["LISTICLE", "FAQ"],
      promptCustomizado: "Prefira conteúdo prático.",
    });
    for (const t of AUTO_ARTICLE_TYPES) expect(user).toContain(`- ${t}:`);
    expect(user).not.toContain("NOTICIAS");
    expect(user).toMatch(/RECEITA:.*SOMENTE se o tema for culinário/);
    expect(user).toContain("Formatos dos artigos mais recentes desta linha: LISTICLE, FAQ.");
    expect(user).toContain("não force um formato que não combine com o tema");
    expect(user).toContain("Prefira conteúdo prático.");
  });

  it("sem histórico, não menciona tipos recentes", () => {
    expect(buildArticleTypeChoicePrompt({ tema: "X" }).user).not.toContain("mais recentes");
  });
});

describe("recentArticleTypes", () => {
  it("junta artigos e fila, ignora sem tipo e devolve os 3 mais recentes", () => {
    const d = (dia: number) => new Date(2026, 11, dia);
    expect(
      recentArticleTypes([
        { tipo: "FAQ", createdAt: d(1) },
        { tipo: "LISTICLE", createdAt: d(4) },
        { tipo: null, createdAt: d(5) },
        { tipo: "TUTORIAL", createdAt: d(3) },
        { tipo: "COMPARATIVO", createdAt: d(2) },
      ])
    ).toEqual(["LISTICLE", "TUTORIAL", "COMPARATIVO"]);
  });
});
