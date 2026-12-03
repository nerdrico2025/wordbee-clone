/**
 * Rotação de temas de uma linha de produção: em vez de sortear, escolhe o
 * tema usado há mais tempo, para que todos rodem antes de algum repetir.
 *
 * `usos` são os registros que já carregam um tema (itens da fila e artigos
 * da linha), cada um com a data em que foi criado. Temas nunca usados vêm
 * primeiro, na ordem em que estão cadastrados na linha. Usos de temas que
 * não estão mais na linha são ignorados.
 */
export interface TemaUso {
  tema: string | null;
  at: Date | null;
}

export function pickLeastRecentlyUsedTema(temas: string[], usos: TemaUso[]): string {
  if (temas.length === 0) throw new Error("A linha não tem temas cadastrados.");

  const ultimoUso = new Map<string, number>();
  for (const uso of usos) {
    if (!uso.tema || !uso.at || !temas.includes(uso.tema)) continue;
    const t = uso.at.getTime();
    if ((ultimoUso.get(uso.tema) ?? -Infinity) < t) ultimoUso.set(uso.tema, t);
  }

  let escolhido = temas[0]!;
  let menor = ultimoUso.get(escolhido) ?? -Infinity;
  for (const tema of temas.slice(1)) {
    const t = ultimoUso.get(tema) ?? -Infinity;
    if (t < menor) {
      escolhido = tema;
      menor = t;
    }
  }
  return escolhido;
}
