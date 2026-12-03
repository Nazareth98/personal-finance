/**
 * Balanço v3 — base do domínio: dinheiro em centavos (GER-01), datas de calendário sem fuso e composição de números
 * (GER-07). Tudo puro: sem I/O, sem relógio; "hoje" sempre chega como parâmetro.
 */

/** Valor em centavos. Saída de dinheiro é negativa, entrada positiva, no sinal do banco. */
export type Cents = bigint;
/** Data de calendário `AAAA-MM-DD`. */
export type IsoDate = string;
/** Mês de competência `AAAA-MM`. */
export type Competence = string;

export const abs = (value: Cents): Cents => (value < 0n ? -value : value);
export const max = (a: Cents, b: Cents): Cents => (a > b ? a : b);
export const min = (a: Cents, b: Cents): Cents => (a < b ? a : b);

export function sum(values: Iterable<Cents>): Cents {
  let total = 0n;
  for (const value of values) total += value;
  return total;
}

/** Divisão de positivos arredondando para cima (GER-01: arredondamento sempre explícito). */
export function ceilDiv(value: Cents, divisor: Cents): Cents {
  if (divisor <= 0n || value < 0n) throw new RangeError('ceilDiv aceita só valor ≥ 0 e divisor > 0.');
  return (value + divisor - 1n) / divisor;
}

/** Mediana; com quantidade par, a média dos dois do meio arredondada para baixo. Sem valores, `undefined` (GER-06). */
export function median(values: readonly Cents[]): Cents | undefined {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2n;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const COMPETENCE = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function isIsoDate(value: string): boolean {
  const match = DATE.exec(value);
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toISOString().slice(0, 10) === value;
}

export function requireDate(value: string): IsoDate {
  if (!isIsoDate(value)) throw new RangeError(`Data inválida: ${value}`);
  return value;
}

export function requireCompetence(value: string): Competence {
  if (!COMPETENCE.test(value)) throw new RangeError(`Competência inválida: ${value}`);
  return value;
}

const monthIndex = (competence: Competence) => Number(competence.slice(0, 4)) * 12 + Number(competence.slice(5, 7)) - 1;
const fromIndex = (index: number): Competence => `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;

export const competenceOfDate = (date: IsoDate): Competence => requireDate(date).slice(0, 7);
export const addMonths = (competence: Competence, offset: number): Competence => fromIndex(monthIndex(requireCompetence(competence)) + offset);
export const monthsBetween = (from: Competence, to: Competence): number => monthIndex(to) - monthIndex(from);

export function daysInMonth(competence: Competence): number {
  const index = monthIndex(requireCompetence(competence));
  return new Date(Date.UTC(Math.floor(index / 12), (index % 12) + 1, 0)).getUTCDate();
}

/** Dia `day` da competência; em mês mais curto, o último dia (CON-03). */
export function dayOf(competence: Competence, day: number): IsoDate {
  return `${competence}-${String(Math.min(day, daysInMonth(competence))).padStart(2, '0')}`;
}

const utc = (date: IsoDate) => {
  requireDate(date);
  return Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
};
export const daysBetween = (from: IsoDate, to: IsoDate): number => Math.round((utc(to) - utc(from)) / 86_400_000);
export const addDays = (date: IsoDate, days: number): IsoDate => new Date(utc(date) + days * 86_400_000).toISOString().slice(0, 10);
/** Mesma data `offset` meses depois (ou antes), presa ao último dia do mês. */
export const addMonthsToDate = (date: IsoDate, offset: number): IsoDate => dayOf(addMonths(competenceOfDate(date), offset), Number(date.slice(8, 10)));

/** De onde vem uma parte de um número (GER-07). */
export type PartOrigin = 'transaction' | 'fixed' | 'installment' | 'budget' | 'suggestion' | 'savings' | 'estimate' | 'receivable';
export type Part = { label: string; cents: Cents; origin: PartOrigin; rule: string; refId?: string };
/** Número com a própria composição: `cents` é sempre a soma de `parts`. */
export type Explained = { cents: Cents; parts: Part[] };

export const explained = (parts: readonly Part[]): Explained => ({ cents: sum(parts.map(part => part.cents)), parts: [...parts] });
export const emptyExplained = (): Explained => ({ cents: 0n, parts: [] });
