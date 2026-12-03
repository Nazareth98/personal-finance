/**
 * Decisões sobre fatos (GER-02, GER-03): o fato nunca muda; cada afirmação — sua (`owner`) ou do app (`auto`) — é um
 * registro à parte, com autor e data. A decisão vigente é a mais recente do dono; sem ela, a mais recente do app.
 */

export type Author = 'owner' | 'auto';
export type Decided<T> = {
  value: T;
  author: Author;
  /** Instante ISO da decisão; desempata as do mesmo autor. */
  at: string;
  /** Motivo da regra automática (ex.: `LIV-02`), para explicar e auditar. */
  reason?: string;
};

const newest = <T>(items: readonly Decided<T>[]) => [...items].sort((a, b) => b.at.localeCompare(a.at))[0];

/** Decisão vigente: a do dono sempre vence a do app, mesmo que a do app seja mais nova. */
export function currentDecision<T>(history: readonly Decided<T>[] | undefined): Decided<T> | undefined {
  if (!history?.length) return undefined;
  return newest(history.filter(item => item.author === 'owner')) ?? newest(history.filter(item => item.author === 'auto'));
}

/** Uma regra automática só pode decidir onde o dono ainda não decidiu (GER-03). */
export const autoMayDecide = <T>(history: readonly Decided<T>[] | undefined): boolean => !history?.some(item => item.author === 'owner');

/** Acrescenta uma decisão automática sem apagar nada; recusada onde há decisão do dono. */
export function proposeAuto<T>(history: readonly Decided<T>[] | undefined, value: T, at: string, reason: string): Decided<T>[] {
  const current = [...(history ?? [])];
  return autoMayDecide(current) ? [...current, { value, author: 'auto', at, reason }] : current;
}
