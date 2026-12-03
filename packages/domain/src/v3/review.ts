/** Revisão: o que precisa de você e em que ordem (REV-01…04). */
import { competenceOfDate, isIsoDate, type IsoDate } from './core.ts';
import type { Entry } from './ledger.ts';

/** REV-01: importados, exceto estornos e ajustes; manuais não entram. */
export const reviewable = (entries: readonly Entry[]): Entry[] =>
  entries.filter(entry => entry.source === 'pluggy' && entry.nature !== 'refund' && entry.nature !== 'adjustment');

export type ReviewReason = 'link' | 'category';
/** REV-02: falta vínculo (vem primeiro, sem ele o valor conta duas vezes) ou falta categoria. */
export function pendingReason(entry: Entry): ReviewReason | undefined {
  const { link } = entry;
  const missingLink = (entry.nature === 'own_transfer' && !link.counterpartFactId && !link.outsideApp && !link.awaitingCounterpart && !entry.id.endsWith(':transfer'))
    || (entry.nature === 'card_payment' && !link.statement)
    || ((entry.nature === 'savings_contribution' || entry.nature === 'savings_withdrawal') && !link.savingsBoxId)
    || (entry.nature === 'reimbursement' && !link.linkedToFactId);
  if (missingLink) return 'link';
  if ((entry.effect === 'income' || entry.nature === 'expense') && entry.categoryState !== 'confirmed') return 'category';
  return undefined;
}

export type ReviewSuggestion =
  | { kind: 'fixed'; factId: string; fixedItemId: string; outOfRange: boolean }
  | { kind: 'manual-duplicate'; factId: string; manualFactId: string }
  | { kind: 'reimbursement'; factId: string; expenseFactId: string };

export type ReviewItem = { entry: Entry; reason?: ReviewReason; suggestions: ReviewSuggestion[] };

/**
 * Fila da Revisão: pendências (vínculo antes de categoria) e sugestões abertas. REV-03: sugestão não deixa o lançamento
 * pendente; aparece junto para você confirmar.
 */
export function reviewQueue(entries: readonly Entry[], suggestions: readonly ReviewSuggestion[], period: ReviewPeriod = {}): ReviewItem[] {
  const byFact = new Map<string, ReviewSuggestion[]>();
  for (const suggestion of suggestions) byFact.set(suggestion.factId, [...(byFact.get(suggestion.factId) ?? []), suggestion]);
  return reviewable(entries).filter(entry => inReviewPeriod(entry, period))
    .map(entry => ({ entry, ...(pendingReason(entry) ? { reason: pendingReason(entry)! } : {}), suggestions: byFact.get(entry.factId) ?? [] }))
    .filter(item => item.reason || item.suggestions.length)
    .sort((a, b) => Number(Boolean(b.reason === 'link')) - Number(Boolean(a.reason === 'link')) || b.entry.date.localeCompare(a.entry.date));
}

export const pendingCount = (queue: readonly ReviewItem[]): number => queue.filter(item => item.reason).length;

export type ReviewPeriod = { startDate?: IsoDate };
/** REV-04: conta corrente pela data; cartão pelo mês da fatura (compras anteriores da fatura entram). */
export function inReviewPeriod(entry: Entry, period: ReviewPeriod): boolean {
  if (!period.startDate) return true;
  return entry.accountKind === 'credit_card' ? entry.competence >= competenceOfDate(period.startDate) : entry.date >= period.startDate;
}

/** REV-04: início válido e nunca no futuro (esconderia a fila inteira). */
export const validReviewStart = (value: IsoDate | null, today: IsoDate): boolean => value === null || (isIsoDate(value) && value <= today);
