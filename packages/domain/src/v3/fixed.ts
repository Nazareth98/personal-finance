/** R4/R5 — Fixos: o lançamento que se repete, o valor previsto e a situação no mês (FIX-01…09). */
import { abs, competenceOfDate, daysInMonth, median, sum, type Cents, type Competence, type IsoDate, type Part } from './core.ts';
import type { Entry } from './ledger.ts';
import { normalizeText } from './text.ts';

export type FixedItem = {
  id: string;
  name: string;
  nature: 'income' | 'expense';
  categoryId?: string;
  /** Descrição normalizada que identifica os iguais. */
  matchKey: string;
  /** Valor previsto manual, positivo (vence a mediana, FIX-04). */
  expectedCents?: Cents;
  /** Encerrado: sai das previsões a partir desta data (FIX-09). */
  endedAt?: IsoDate;
};

/** FIX-01: fixo nasce de um lançamento na Revisão; nome tirado da descrição. */
export function fixedItemFrom(entry: Entry, id: string): FixedItem {
  const words = entry.description.replace(/\b\d{3,}\b/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const name = words.map(word => (word.length <= 2 ? word : word[0]!.toUpperCase() + word.slice(1))).join(' ');
  return { id, name: (name ? name[0]!.toUpperCase() + name.slice(1) : 'Fixo').slice(0, 80), nature: entry.effect === 'income' ? 'income' : 'expense',
    ...(entry.categoryId ? { categoryId: entry.categoryId } : {}), matchKey: normalizeText(entry.description) };
}

const matchesItem = (entry: Entry, item: FixedItem) => entry.effect === item.nature && normalizeText(entry.description) === item.matchKey && item.matchKey !== '';

/** FIX-02: iguais anteriores ainda sem fixo, para vincular (a tela mostra valores e datas, desmarcados). */
export const earlierSimilar = (entries: readonly Entry[], item: FixedItem, origin: Entry): Entry[] =>
  entries.filter(entry => entry.id !== origin.id && !entry.fixedItemId && matchesItem(entry, item) && entry.date <= origin.date)
    .sort((a, b) => b.date.localeCompare(a.date));

/** Lançamentos vinculados (confirmados ou sugeridos) e o total por competência. */
export const linkedEntries = (entries: readonly Entry[], itemId: string) => entries.filter(entry => entry.fixedItemId === itemId);
function monthlyTotals(entries: readonly Entry[], itemId: string): Map<Competence, { cents: Cents; count: number }> {
  const months = new Map<Competence, { cents: Cents; count: number }>();
  for (const entry of linkedEntries(entries, itemId)) {
    const month = months.get(entry.competence) ?? { cents: 0n, count: 0 };
    months.set(entry.competence, { cents: month.cents + abs(entry.amountCents), count: month.count + 1 });
  }
  return months;
}

/** Mediana dos 3 últimos meses completos com valor (FIX-04, FIX-03). */
export function recentMedian(entries: readonly Entry[], itemId: string, currentCompetence: Competence): { cents?: Cents; months: Competence[] } {
  const months = [...monthlyTotals(entries, itemId)].filter(([month]) => month < currentCompetence).sort(([a], [b]) => b.localeCompare(a)).slice(0, 3);
  const value = median(months.map(([, total]) => total.cents));
  return { ...(value !== undefined ? { cents: value } : {}), months: months.map(([month]) => month) };
}

/**
 * FIX-03: lançamento novo com a mesma chave e efeito de um fixo ativo vira sugestão (“provável fixo”), destacada se o
 * valor sai da faixa habitual (mediana ± 30%). Só para lançamentos ainda sem decisão de fixo.
 */
export function probableFixed(entries: readonly Entry[], items: readonly FixedItem[], currentCompetence: Competence): { factId: string; fixedItemId: string; outOfRange: boolean }[] {
  return entries.filter(entry => !entry.fixedItemId).flatMap(entry => {
    const item = items.find(candidate => !candidate.endedAt && matchesItem(entry, candidate));
    if (!item) return [];
    const usual = recentMedian(entries, item.id, currentCompetence).cents;
    const value = abs(entry.amountCents);
    const outOfRange = usual !== undefined && (value * 100n > usual * 130n || value * 100n < usual * 70n);
    return [{ factId: entry.factId, fixedItemId: item.id, outOfRange }];
  });
}

export type ExpectedBasis = 'manual' | 'median' | 'last' | 'actual' | 'none';
export type ExpectedValue = { cents?: Cents; basis: ExpectedBasis; months: Competence[]; part?: Part };

/**
 * FIX-04/FIX-05: valor previsto. Mês passado: o que caiu. Atual ou futuro: manual; senão mediana dos 3 últimos meses
 * completos com valor; sem mês completo, o último mês com valor (inclusive o atual); sem nada, sem valor (GER-06).
 */
export function expectedValue(item: FixedItem, entries: readonly Entry[], competence: Competence, currentCompetence: Competence): ExpectedValue {
  const part = (cents: Cents, basis: ExpectedBasis, months: Competence[]): ExpectedValue =>
    ({ cents, basis, months, part: { label: item.name, cents, origin: 'fixed', rule: `FIX-04:${basis}`, refId: item.id } });
  const totals = monthlyTotals(entries, item.id);
  if (competence < currentCompetence) {
    const actual = totals.get(competence);
    return actual ? part(actual.cents, 'actual', [competence]) : { basis: 'none', months: [] };
  }
  if (item.expectedCents !== undefined) return part(item.expectedCents, 'manual', []);
  const recent = recentMedian(entries, item.id, currentCompetence);
  if (recent.cents !== undefined) return part(recent.cents, 'median', recent.months);
  const last = [...totals].sort(([a], [b]) => b.localeCompare(a))[0];
  return last ? part(last[1].cents, 'last', [last[0]]) : { basis: 'none', months: [] };
}

/** FIX-09: encerrado não entra em competências depois do mês em que acabou. */
export const activeIn = (item: FixedItem, competence: Competence): boolean => !item.endedAt || competence <= competenceOfDate(item.endedAt);

export type FixedStatus = 'done' | 'partial' | 'late' | 'pending';
/**
 * FIX-06: feito (há vínculo), parcial (menos vezes que no último mês completo), atrasado (hoje passou do dia habitual + 3;
 * dia habitual = menor dia com vínculo no último mês), pendente. Lançado para um mês seguinte (cartão) → feito.
 */
export function fixedStatus(item: FixedItem, entries: readonly Entry[], competence: Competence, today: IsoDate): FixedStatus {
  const totals = monthlyTotals(entries, item.id);
  const inMonth = totals.get(competence);
  const previous = [...totals].filter(([month]) => month < competence).sort(([a], [b]) => b.localeCompare(a))[0];
  if (inMonth) return previous && inMonth.count < previous[1].count ? 'partial' : 'done';
  const latest = [...totals.keys()].sort().at(-1);
  if (!latest) return 'pending';
  if (latest > competence) return 'done';
  const current = competenceOfDate(today);
  if (competence < current) return 'late';
  if (competence > current) return 'pending';
  const usualDay = Math.min(...linkedEntries(entries, item.id).filter(entry => entry.competence === latest).map(entry => Number(entry.date.slice(8, 10))));
  const dueDay = Math.min(usualDay, daysInMonth(competence));
  return Number(today.slice(8, 10)) > dueDay + 3 ? 'late' : 'pending';
}

/** Realizado do fixo no mês (FIX-05: aparece ao lado do previsto durante o mês). */
export const realizedIn = (entries: readonly Entry[], itemId: string, competence: Competence): Cents =>
  sum(linkedEntries(entries, itemId).filter(entry => entry.competence === competence).map(entry => abs(entry.amountCents)));
