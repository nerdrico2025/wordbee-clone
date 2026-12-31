import { describe, it, expect } from "vitest";
import { agendadoPara, textoDoResultado } from "./publicacao";

describe("agendadoPara", () => {
  const agora = Date.parse("2026-12-31T18:00:00Z");
  it("só vale para PUBLICADO com data no futuro", () => {
    expect(agendadoPara("PUBLICADO", "2027-01-13T09:00:00Z", agora)).toBe("13/01/2027");
    expect(agendadoPara("PUBLICADO", "2026-12-31T17:00:00Z", agora)).toBeNull();
    expect(agendadoPara("RASCUNHO", "2027-01-13T09:00:00Z", agora)).toBeNull();
    expect(agendadoPara("PUBLICADO", null, agora)).toBeNull();
  });
});

describe("textoDoResultado", () => {
  it("publicado mostra o link; agendado e rascunho mostram aviso", () => {
    expect(textoDoResultado({ situacao: "PUBLICADO" })).toEqual({ passo: "Publicado", aviso: null });
    expect(textoDoResultado({ situacao: "AGENDADO", agendadoPara: "2027-01-13T09:00:00.000Z" }).passo).toBe("Agendado para 13/01/2027");
    expect(textoDoResultado({ situacao: "AGENDADO" }).passo).toBe("Agendado");
    expect(textoDoResultado({ situacao: "RASCUNHO" }).aviso).toContain("rascunho");
  });
});
