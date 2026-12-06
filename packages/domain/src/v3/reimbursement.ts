/** R7 — Reembolso e rateio: o recebido abate a despesa; o previsto fica “a receber” (REE-01…05). */
import { abs, daysBetween, sum, type Cents, type Competence } from './core.ts';
import { currentDecision } from './decisions.ts';
import type { Entry, FactDecisions } from './ledger.ts';

/** Reembolsos de cada despesa, em ordem de data (índice montado uma vez: evita varrer o livro por despesa). */
function reimbursementIndex(entries: readonly Entry[]): Map<string, Entry[]> {
  const index = new Map<string, Entry[]>();
  for (const entry of entries) {
    const target = entry.nature === 'reimbursement' ? entry.link.linkedToFactId : undefined;
    if (target) index.set(target, [...(index.get(target) ?? []), entry]);
  }
  for (const list of index.values()) list.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  return index;
}

/**
 * REE-01/REE-04: reembolsos abatem a despesa (efeito de despesa, sinal positivo, na competência dela — REE-02). Somados,
 * o que passar do valor da despesa vira receita (lançamento `:excess`).
 */
export function settleReimbursements(entries: readonly Entry[]): Entry[] {
  const expenses = new Map(entries.filter(entry => entry.nature === 'expense').map(entry => [entry.factId, entry]));
  const adjusted = new Map<string, Entry[]>();
  const index = reimbursementIndex(entries);
  for (const [factId, expense] of expenses) {
    let room = abs(expense.amountCents);
    for (const entry of index.get(factId) ?? []) {
      const abated = entry.amountCents < room ? entry.amountCents : room;
      room -= abated;
      const excess = entry.amountCents - abated;
      const parts: Entry[] = abated > 0n ? [{ ...entry, amountCents: abated }] : [];
      if (excess > 0n) {
        parts.push({ ...entry, id: `${entry.id}:excess`, amountCents: excess, nature: 'income', effect: 'income', competence: entry.date.slice(0, 7),
          categoryState: 'none', link: {} });
      }
      adjusted.set(entry.id, parts);
    }
  }
  return entries.flatMap(entry => adjusted.get(entry.id) ?? [entry]);
}

export type Receivable = { expenseFactId: string; competence: Competence; expectedCents: Cents; receivedCents: Cents; pendingCents: Cents };

/** REE-03: a receber = esperado − recebido; o previsto não abate a meta antes de chegar. */
export function receivables(entries: readonly Entry[], decisions: ReadonlyMap<string, FactDecisions>): Receivable[] {
  const index = reimbursementIndex(entries);
  return entries.filter(entry => entry.nature === 'expense').flatMap(expense => {
    const value = currentDecision(decisions.get(expense.factId)?.receivable)?.value;
    if (!value) return [];
    const expectedCents = value.cents ?? abs(expense.amountCents) * BigInt(value.basisPoints ?? 0) / 10000n;
    if (expectedCents <= 0n) return [];
    const receivedCents = sum((index.get(expense.factId) ?? []).map(entry => entry.amountCents));
    return [{ expenseFactId: expense.factId, competence: expense.competence, expectedCents, receivedCents,
      pendingCents: expectedCents > receivedCents ? expectedCents - receivedCents : 0n }];
  });
}

export const receivableTotal = (items: readonly Receivable[]): Cents => sum(items.map(item => item.pendingCents));

/** REE-05: recebimento (sem decisão do dono) que bate com o “a receber” (até R$ 1,00) nos 60 dias seguintes à despesa. */
export function suggestReimbursements(entries: readonly Entry[], items: readonly Receivable[]): { factId: string; expenseFactId: string }[] {
  const expenses = new Map(entries.map(entry => [entry.factId, entry]));
  const used = new Set<string>();
  return items.filter(item => item.pendingCents > 0n).flatMap(item => {
    const expense = expenses.get(item.expenseFactId)!;
    const match = entries.find(entry => !used.has(entry.factId) && entry.nature === 'income' && entry.natureAuthor !== 'owner'
      && abs(entry.amountCents - item.pendingCents) <= 100n && daysBetween(expense.date, entry.date) >= 0 && daysBetween(expense.date, entry.date) <= 60);
    if (!match) return [];
    used.add(match.factId);
    return [{ factId: match.factId, expenseFactId: item.expenseFactId }];
  });
}
