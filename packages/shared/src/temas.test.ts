import { describe, it, expect } from "vitest";
import { pickLeastRecentlyUsedTema } from "./temas.js";

describe("pickLeastRecentlyUsedTema", () => {
  const temas = ["A", "B", "C"];

  it("tema nunca usado vem primeiro, na ordem cadastrada", () => {
    expect(pickLeastRecentlyUsedTema(temas, [{ tema: "A", at: new Date("2026-12-01") }])).toBe("B");
  });

  it("todos usados: escolhe o de uso mais antigo", () => {
    const usos = [
      { tema: "A", at: new Date("2026-12-02") },
      { tema: "B", at: new Date("2026-11-20") },
      { tema: "B", at: new Date("2026-11-25") },
      { tema: "C", at: new Date("2026-11-30") },
    ];
    expect(pickLeastRecentlyUsedTema(temas, usos)).toBe("B");
  });

  it("roda todos os temas antes de repetir", () => {
    const usos: { tema: string; at: Date }[] = [];
    const escolhidos: string[] = [];
    for (let i = 0; i < 6; i++) {
      const t = pickLeastRecentlyUsedTema(temas, usos);
      escolhidos.push(t);
      usos.push({ tema: t, at: new Date(2026, 0, 1, 0, i) });
    }
    expect(escolhidos).toEqual(["A", "B", "C", "A", "B", "C"]);
  });

  it("ignora usos sem tema (itens antigos) e temas que saíram da linha", () => {
    const usos = [
      { tema: null, at: new Date("2026-12-02") },
      { tema: "Z", at: new Date("2026-01-01") },
      { tema: "A", at: new Date("2026-12-01") },
    ];
    expect(pickLeastRecentlyUsedTema(["A", "B"], usos)).toBe("B");
  });
});
