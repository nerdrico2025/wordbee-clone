import { SEMANAL_INTERVAL_MIN, novaTentativaSemanal, proximoDisparoSemanal } from "@wordbee/shared";
import { jitteredMs } from "./jitter.js";

export const DAILY_INTERVAL_MIN = 1440;
const DAY_MS = 24 * 60 * 60_000;

/**
 * Próximo disparo de uma linha após sucesso ou falha comum.
 *
 * - Intervalo de 24h: soma 24h ao `nextRunAt` anterior (de 24 em 24h até
 *   ficar no futuro), sem jitter — o artigo diário sai sempre no mesmo
 *   horário em vez de andar até ~2h24 por ciclo com o jitter de ±10%.
 * - Semanal: volta sempre ao dia e horário escolhidos. Com `falhou`, tenta no
 *   dia seguinte (`falhas` = falhas seguidas antes deste disparo). Ver
 *   `semanal.ts` em packages/shared.
 * - Demais intervalos: `agora + intervalo` com jitter de ±10%, como antes
 *   (evita linhas criadas juntas convergirem para o mesmo minuto).
 *
 * O adiamento por rate limit NÃO passa por aqui (fixo em 15 min). Ver
 * DECISIONS.md "categoria automática" (agendamento diário).
 */
export function computeNextRunAt(
  intervaloMin: number,
  previousNextRunAt: Date | null | undefined,
  now: Date = new Date(),
  { falhas = 0, falhou = false }: { falhas?: number; falhou?: boolean } = {}
): Date {
  if (intervaloMin === SEMANAL_INTERVAL_MIN && previousNextRunAt) {
    return falhou ? novaTentativaSemanal(previousNextRunAt) : proximoDisparoSemanal(previousNextRunAt, falhas, now);
  }
  if (intervaloMin === DAILY_INTERVAL_MIN && previousNextRunAt) {
    let next = previousNextRunAt.getTime() + DAY_MS;
    while (next <= now.getTime()) next += DAY_MS;
    return new Date(next);
  }
  return new Date(now.getTime() + jitteredMs(intervaloMin * 60_000));
}
