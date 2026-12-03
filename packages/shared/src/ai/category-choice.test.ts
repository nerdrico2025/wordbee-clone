import { describe, it, expect, vi } from "vitest";
import { assignableCategories, buildCategoryChoicePrompt, chooseCategoryWith, parseCategoryChoiceResponse } from "./category-choice.js";

const CATS = [
  { id: 1, name: "Sem categoria" },
  { id: 2, name: "Uncategorized" },
  { id: 7, name: "Receitas", description: "<p>Receitas doces e salgadas</p>" },
  { id: 9, name: "Viagens" },
];

describe("chooseCategoryWith", () => {
  it("escolha válida: devolve a categoria cujo ID a IA respondeu", async () => {
    const ask = vi.fn(async () => "9");
    await expect(chooseCategoryWith({ titulo: "Roteiro em Lisboa", categorias: CATS }, ask)).resolves.toEqual({ id: 9, name: "Viagens" });
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("ID fora da lista: lança erro (nunca aceita categoria inventada)", async () => {
    await expect(chooseCategoryWith({ titulo: "X", categorias: CATS }, async () => "42")).rejects.toThrow(
      "A IA escolheu a categoria 42, que não está entre as categorias do site."
    );
  });

  it("ID de 'Sem categoria' também é rejeitado, mesmo existindo no site", async () => {
    await expect(chooseCategoryWith({ titulo: "X", categorias: CATS }, async () => "1")).rejects.toThrow(/não está entre/);
  });

  it("só uma categoria além de 'Sem categoria': usa sem chamar a IA", async () => {
    const ask = vi.fn();
    const result = await chooseCategoryWith({ titulo: "X", categorias: [CATS[0]!, CATS[3]!] }, ask);
    expect(result).toEqual({ id: 9, name: "Viagens" });
    expect(ask).not.toHaveBeenCalled();
  });

  it("nenhuma categoria utilizável: falha com mensagem clara em português", async () => {
    const ask = vi.fn();
    await expect(chooseCategoryWith({ titulo: "X", categorias: [CATS[0]!, CATS[1]!] }, ask)).rejects.toThrow(/Crie ao menos uma categoria/);
    expect(ask).not.toHaveBeenCalled();
  });
});

describe("parseCategoryChoiceResponse", () => {
  const opcoes = assignableCategories(CATS);
  it("aceita o ID com espaços, aspas ou bloco de código", () => {
    expect(parseCategoryChoiceResponse(" 7\n", opcoes).id).toBe(7);
    expect(parseCategoryChoiceResponse('"7"', opcoes).id).toBe(7);
    expect(parseCategoryChoiceResponse("```\n7\n```", opcoes).id).toBe(7);
  });
  it("rejeita resposta sem número ou com mais de um número", () => {
    expect(() => parseCategoryChoiceResponse("Receitas", opcoes)).toThrow(/não respondeu com um ID/);
    expect(() => parseCategoryChoiceResponse("7 ou 9", opcoes)).toThrow(/não respondeu com um ID/);
  });
});

describe("buildCategoryChoicePrompt", () => {
  it("lista IDs, nomes e descrição (sem HTML) quando existe", () => {
    const { user } = buildCategoryChoicePrompt({ titulo: "Bolo", tema: "Doces", excerpt: "resumo", categorias: assignableCategories(CATS) });
    expect(user).toContain("- 7: Receitas — Receitas doces e salgadas");
    expect(user).toContain("- 9: Viagens\n");
    expect(user).toContain("Tema: Doces");
    expect(user).not.toContain("Sem categoria");
  });
});
