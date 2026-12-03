/** Metas e totais por categoria, com a parte sugerida separada (SUG-01…03, MET-01…06). */
import { daysInMonth, explained, sum, type Cents, type Explained, type IsoDate } from './core.ts';
import type { Entry } from './ledger.ts';

export const UNCATEGORIZED = 'uncategorized';
export type Budget = { categoryId: string; monthlyLimitCents: Cents };
/** Período: mês `AAAA-MM` ou ano `AAAA`. */
export type Period = string;
const inPeriod = (entry: Entry, period: Period) => (period.length === 4 ? entry.competence.startsWith(`${period}-`) : entry.competence === period);

export type CategoryTotal = { categoryId: string; confirmedCents: Cents; suggestedCents: Cents; totalCents: Cents; composition: Explained };

/**
 * SUG-01/02/03: despesa líquida por categoria (estornos e reembolsos abatem). Sugestão entra, separada; automática ≥ 90%
 * conta como confirmada; sem categoria vai para “Sem categoria”. Passe os lançamentos já com `settleReimbursements`.
 */
export function expenseByCategory(entries: readonly Entry[], period: Period): Map<string, CategoryTotal> {
  const result = new Map<string, CategoryTotal>();
  for (const entry of entries) {
    if (entry.effect !== 'expense' || !inPeriod(entry, period)) continue;
    const categoryId = entry.categoryState !== 'none' && entry.categoryId ? entry.categoryId : UNCATEGORIZED;
    const cents = -entry.amountCents;
    const suggested = entry.categoryState === 'suggested';
    const current = result.get(categoryId) ?? { categoryId, confirmedCents: 0n, suggestedCents: 0n, totalCents: 0n, composition: explained([]) };
    const parts = [...current.composition.parts, { label: entry.description, cents, origin: suggested ? 'suggestion' as const : 'transaction' as const,
      rule: suggested ? 'SUG-01' : categoryId === UNCATEGORIZED ? 'SUG-02' : 'MET-02', refId: entry.id }];
    result.set(categoryId, { categoryId, confirmedCents: current.confirmedCents + (suggested ? 0n : cents), suggestedCents: current.suggestedCents + (suggested ? cents : 0n),
      totalCents: current.totalCents + cents, composition: explained(parts) });
  }
  return result;
}

export type BudgetStatus = 'exceeded' | 'approaching' | 'within';
export type BudgetUsage = CategoryTotal & { limitCents: Cents; remainingCents: Cents; usageBasisPoints: bigint; status: BudgetStatus };

/** MET-01/MET-02/MET-03: teto mensal (ano = 12×), uso com sugestões marcadas, situação 80%/100%. */
export function budgetUsage(budget: Budget, entries: readonly Entry[], period: Period): BudgetUsage {
  if (budget.monthlyLimitCents <= 0n) throw new RangeError('O teto da meta deve ser maior que zero.');
  const limitCents = budget.monthlyLimitCents * (period.length === 4 ? 12n : 1n);
  const total = expenseByCategory(entries, period).get(budget.categoryId) ?? { categoryId: budget.categoryId, confirmedCents: 0n, suggestedCents: 0n, totalCents: 0n, composition: explained([]) };
  const status: BudgetStatus = total.totalCents > limitCents ? 'exceeded' : total.totalCents * 100n >= limitCents * 80n ? 'approaching' : 'within';
  return { ...total, limitCents, remainingCents: limitCents - total.totalCents, usageBasisPoints: total.totalCents * 10000n / limitCents, status };
}

const statusOrder: readonly BudgetStatus[] = ['exceeded', 'approaching', 'within'];
/** MET-03: ordem na tela — estourada, perto, dentro; dentro de cada, mais usada primeiro. */
export const sortBudgets = (items: readonly BudgetUsage[]): BudgetUsage[] =>
  [...items].sort((a, b) => statusOrder.indexOf(a.status) - statusOrder.indexOf(b.status) || Number(b.usageBasisPoints - a.usageBasisPoints));

/** MET-04: no mês atual e sem estouro, restante ÷ dias que faltam (incluindo hoje). */
export function budgetPace(usage: BudgetUsage, period: Period, today: IsoDate): { perDayCents: Cents; days: number } | undefined {
  if (period.length !== 7 || today.slice(0, 7) !== period || usage.status === 'exceeded') return undefined;
  const days = daysInMonth(period) - Number(today.slice(8, 10)) + 1;
  return { perDayCents: usage.remainingCents / BigInt(days), days };
}

/** MET-05: teto abaixo do comprometido (fixos + parcelas) gera aviso, sem bloquear. */
export const belowCommitted = (budget: Budget, committedCents: Cents): Cents | undefined =>
  committedCents > budget.monthlyLimitCents ? committedCents - budget.monthlyLimitCents : undefined;

/** MET-06: despesas em categorias sem meta (e sem categoria), maior primeiro, com total. */
export function unbudgetedSpend(entries: readonly Entry[], budgets: readonly Budget[], period: Period): { items: CategoryTotal[]; totalCents: Cents } {
  const budgeted = new Set(budgets.map(budget => budget.categoryId));
  const items = [...expenseByCategory(entries, period).values()].filter(item => !budgeted.has(item.categoryId) && item.totalCents > 0n)
    .sort((a, b) => Number(b.totalCents - a.totalCents) || a.categoryId.localeCompare(b.categoryId));
  return { items, totalCents: sum(items.map(item => item.totalCents)) };
}

export type IncomeTotal = { confirmedCents: Cents; suggestedCents: Cents; totalCents: Cents };
/** Receita do período, com sugestão separada (SUG-01). */
export function incomeTotal(entries: readonly Entry[], period: Period): IncomeTotal {
  const rows = entries.filter(entry => entry.effect === 'income' && inPeriod(entry, period));
  const suggestedCents = sum(rows.filter(entry => entry.categoryState === 'suggested').map(entry => entry.amountCents));
  const totalCents = sum(rows.map(entry => entry.amountCents));
  return { confirmedCents: totalCents - suggestedCents, suggestedCents, totalCents };
}
