/** Visão geral: comparação entre meses, disponível no mês e composição de qualquer faixa (VIS-01…03). */
import { explained, max, sum, type Cents, type Competence, type Explained, type IsoDate } from './core.ts';
import { budgetUsage, expenseByCategory, type Budget } from './budgets.ts';
import { activeIn, fixedStatus, type FixedItem, type FixedStatus } from './fixed.ts';
import { accountBalance, type Account, type Entry, type Fact } from './ledger.ts';
import type { MonthPlan } from './plan.ts';

export type Comparison = { deltaCents: Cents; basisPoints?: bigint };
/** VIS-01: percentual só entre dois valores positivos; senão, só a diferença em reais. */
export function compare(previous: Cents, current: Cents): Comparison {
  const deltaCents = current - previous;
  return previous > 0n && current > 0n ? { deltaCents, basisPoints: deltaCents * 10000n / previous } : { deltaCents };
}

/** VIS-01: patrimônio em contas, sem cartões, até uma data. */
export const netWorth = (accounts: readonly Account[], facts: readonly Fact[], until: IsoDate): Cents =>
  sum(accounts.filter(account => account.kind !== 'credit_card').map(account => accountBalance(account, facts.filter(fact => fact.date <= until))));

export type Available = { leftoverCents: Cents; planCloses: boolean; fitsInBudgetsCents: Cents; fixedToSettle: { item: FixedItem; status: FixedStatus }[] };
/** VIS-02: sobra do plano, quanto ainda cabe nas metas, fixos que faltam; avisa quando o plano não fecha. */
export function availableThisMonth(plan: MonthPlan, budgets: readonly Budget[], entries: readonly Entry[], fixedItems: readonly FixedItem[], today: IsoDate): Available {
  const fitsInBudgetsCents = sum(budgets.map(budget => max(0n, budgetUsage(budget, entries, plan.competence).remainingCents)));
  const fixedToSettle = fixedItems.filter(item => activeIn(item, plan.competence))
    .map(item => ({ item, status: fixedStatus(item, entries, plan.competence, today) }))
    .filter(row => row.status !== 'done');
  return { leftoverCents: plan.leftoverCents, planCloses: plan.leftoverCents >= 0n, fitsInBudgetsCents, fixedToSettle };
}

export type Composition = { categoryId: string; competence: Competence; projected: boolean; value: Explained; rule: string };
/**
 * VIS-03 (GER-07): o que compõe a faixa de uma categoria. Previsto: fixos, parcelas e meta, com a regra que decidiu o
 * valor; realizado: os lançamentos.
 */
export function categoryComposition(categoryId: string, competence: Competence, projected: boolean, entries: readonly Entry[], plan?: MonthPlan): Composition {
  if (projected && plan) {
    const category = plan.categories.find(item => item.categoryId === categoryId);
    const rule = !category ? 'sem-plano' : category.budgetCents === undefined ? 'PLA-04:sem-meta'
      : category.committed.cents > category.budgetCents ? 'PLA-04:comprometido-passa-da-meta' : 'PLA-04:vale-a-meta';
    return { categoryId, competence, projected, value: category?.planned ?? explained([]), rule };
  }
  const realized = expenseByCategory(entries, competence).get(categoryId);
  return { categoryId, competence, projected, value: realized?.composition ?? explained([]), rule: 'PLA-07' };
}
