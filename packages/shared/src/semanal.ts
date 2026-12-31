/** Linha de produção semanal: dia e horário fixos, em Brasília (UTC-3, sem horário de verão). */
export const SEMANAL_INTERVAL_MIN = 7 * 24 * 60;
const DIA_MS = 24 * 60 * 60_000;
const BRASILIA_MS = 3 * 60 * 60_000;

/**
 * Próximo disparo no dia escolhido. Não há coluna para o dia: vale sempre
 * `nextRunAt = dia escolhido + consecutiveFailures dias`, porque cada falha
 * adia só 1 dia (a linha pausa na 5ª). Descontar as falhas devolve o dia certo.
 */
export function proximoDisparoSemanal(nextRunAt: Date, falhas: number, agora: Date = new Date()): Date {
  let t = nextRunAt.getTime() - falhas * DIA_MS;
  while (t <= agora.getTime()) t += 7 * DIA_MS;
  return new Date(t);
}

/** Depois de uma falha: tenta de novo no dia seguinte, em vez de perder a semana. */
export function novaTentativaSemanal(nextRunAt: Date): Date {
  return new Date(nextRunAt.getTime() + DIA_MS);
}

/** Primeira vez que cai `diaSemana` (0 = domingo) às `hora` ("HH:mm") depois de `agora`. */
export function primeiroDisparoSemanal(diaSemana: number, hora: string, agora: Date = new Date()): Date {
  const [h, m] = hora.split(":").map(Number);
  const local = new Date(agora.getTime() - BRASILIA_MS); // campos UTC = relógio de Brasília
  const alvo = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + ((diaSemana - local.getUTCDay() + 7) % 7), h, m);
  return proximoDisparoSemanal(new Date(alvo + BRASILIA_MS), 0, agora);
}
