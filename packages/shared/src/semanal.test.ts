import { describe, it, expect } from "vitest";
import { novaTentativaSemanal, primeiroDisparoSemanal, proximoDisparoSemanal } from "./semanal.js";

// 31/12/2026 é quinta.
const agora = new Date("2026-12-31T18:00:00Z"); // 15h em Brasília

describe("linha semanal", () => {
  it("primeiro disparo no dia e horário de Brasília", () => {
    expect(primeiroDisparoSemanal(1, "08:00", agora).toISOString()).toBe("2027-01-04T11:00:00.000Z");
    expect(primeiroDisparoSemanal(4, "16:00", agora).toISOString()).toBe("2026-12-31T19:00:00.000Z");
    expect(primeiroDisparoSemanal(4, "15:00", agora).toISOString()).toBe("2027-01-07T18:00:00.000Z");
    // 23h de quinta em Brasília já é sexta em UTC
    expect(primeiroDisparoSemanal(4, "23:30", new Date("2027-01-01T02:00:00Z")).toISOString()).toBe("2027-01-01T02:30:00.000Z");
  });
  it("falhas adiam 1 dia e o sucesso volta ao dia escolhido", () => {
    const segunda = new Date("2027-01-04T11:00:00Z");
    const quarta = novaTentativaSemanal(novaTentativaSemanal(segunda));
    expect(quarta.toISOString()).toBe("2027-01-06T11:00:00.000Z");
    expect(proximoDisparoSemanal(quarta, 2, new Date("2027-01-06T11:02:00Z")).toISOString()).toBe("2027-01-11T11:00:00.000Z");
  });
  it("pula semanas perdidas e mantém uma data que ainda não chegou", () => {
    const segunda = new Date("2027-01-04T11:00:00Z");
    expect(proximoDisparoSemanal(segunda, 0, new Date("2027-01-20T00:00:00Z")).toISOString()).toBe("2027-01-25T11:00:00.000Z");
    expect(proximoDisparoSemanal(segunda, 0, agora)).toEqual(segunda);
  });
});
