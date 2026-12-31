import { describe, it, expect } from "vitest";
import { computeNextRunAt } from "./next-run.js";

const H = 60 * 60_000;

describe("computeNextRunAt", () => {
  const now = new Date("2026-12-03T12:00:00Z");

  it("1440 min: soma 24h ao disparo anterior, sem jitter (horário não desloca)", () => {
    const anterior = new Date("2026-12-03T11:55:00Z");
    for (let i = 0; i < 20; i++) {
      expect(computeNextRunAt(1440, anterior, now).toISOString()).toBe("2026-12-04T11:55:00.000Z");
    }
  });

  it("1440 min: avança de 24 em 24h até ficar no futuro", () => {
    const anterior = new Date("2026-11-29T09:00:00Z");
    expect(computeNextRunAt(1440, anterior, now).toISOString()).toBe("2026-12-04T09:00:00.000Z");
  });

  it("1440 min sem disparo anterior: cai no comportamento com jitter", () => {
    const next = computeNextRunAt(1440, null, now).getTime() - now.getTime();
    expect(next).toBeGreaterThanOrEqual(24 * H * 0.9);
    expect(next).toBeLessThanOrEqual(24 * H * 1.1);
  });

  it("outros intervalos: agora + intervalo com jitter de ±10% (inalterado)", () => {
    const next = computeNextRunAt(60, new Date("2026-12-03T11:00:00Z"), now).getTime() - now.getTime();
    expect(next).toBeGreaterThanOrEqual(0.9 * H);
    expect(next).toBeLessThanOrEqual(1.1 * H);
  });
});

describe("computeNextRunAt — semanal", () => {
  const segunda = new Date("2027-01-04T11:00:00Z");
  it("sucesso volta ao mesmo dia e horário; falha tenta no dia seguinte", () => {
    const agora = new Date("2027-01-04T11:03:00Z");
    expect(computeNextRunAt(10080, segunda, agora).toISOString()).toBe("2027-01-11T11:00:00.000Z");
    const terca = computeNextRunAt(10080, segunda, agora, { falhou: true });
    expect(terca.toISOString()).toBe("2027-01-05T11:00:00.000Z");
    expect(computeNextRunAt(10080, terca, new Date("2027-01-05T11:05:00Z"), { falhas: 1 }).toISOString()).toBe("2027-01-11T11:00:00.000Z");
  });
});
