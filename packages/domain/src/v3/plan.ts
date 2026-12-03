/** R8/R9 — Plano do mês e previsão de 12 meses (PLA-01…07, PRE-01…04, FIX-08). */
import { addMonths, competenceOfDate, explained, max, median, sum, type Cents, type Competence, type Explained, type IsoDate, type Part } from './core.ts';
import { expenseByCategory, UNCATEGORIZED, type Budget } from './budgets.ts';
import { activeIn, expectedValue, type FixedItem } from './fixed.ts';
import type { ProjectedInstallment, Purchase } from './installments.ts';
import type { Entry } from './ledger.ts';
import { plannedContributions, type SavingsBox } from './savings.ts';

export type PlanInput = {
  today: IsoDate;
  /** Lançamentos do livro, já com `settleReimbursements`. */
  entries: readonly Entry[];
  fixedItems: readonly FixedItem[];
  budgets: readonly Budget[];
  purchases: readonly Purchase[];
  projections: readonly ProjectedInstallment[];
  savingsBoxes: readonly SavingsBox[];
  /** Categorias de receita recorrente (salário, outras recorrentes) para a estimativa (PLA-01). */
  recurringIncomeCategories: ReadonlySet<string>;
};

export type CategoryPlan = { categoryId: string; budgetCents?: Cents; committed: Explained; planned: Explained };
export type MonthPlan = {
  competence: Competence;
  income: Explained;
  incomeSource: 'fixed' | 'estimate' | 'none';
  savings: Explained;
  distributableCents: Cents;
  categories: CategoryPlan[];
  plannedCents: Cents;
  leftoverCents: Cents;
};

/** PLA-01 (estimativa): mediana dos 3 últimos meses completos com receita recorrente confirmada. */
export function incomeEstimate(input: Pick<PlanInput, 'entries' | 'recurringIncomeCategories' | 'today'>): { cents?: Cents; months: Competence[] } {
  const current = competenceOfDate(input.today);
  const months = new Map<Competence, Cents>();
  for (const entry of input.entries) {
    if (entry.effect !== 'income' || entry.categoryState !== 'confirmed' || !entry.categoryId || !input.recurringIncomeCategories.has(entry.categoryId)) continue;
    if (entry.competence >= current || entry.competence < addMonths(current, -3)) continue;
    months.set(entry.competence, (months.get(entry.competence) ?? 0n) + entry.amountCents);
  }
  const value = median([...months.values()]);
  return { ...(value !== undefined ? { cents: value } : {}), months: [...months.keys()].sort() };
}

/** Compras parceladas que são um fixo: contam como fixo, nunca também como parcela (FIX-08). */
function fixedPurchaseKeys(purchases: readonly Purchase[], entries: readonly Entry[]): Set<string> {
  const fixedIds = new Set(entries.filter(entry => entry.fixedItemId).map(entry => entry.id));
  return new Set(purchases.filter(purchase => purchase.posted.some(item => fixedIds.has(item.id))).map(purchase => purchase.key));
}

/** PLA-01…05: plano de uma competência atual ou futura. */
export function monthPlan(input: PlanInput, competence: Competence): MonthPlan {
  const current = competenceOfDate(input.today);
  const active = input.fixedItems.filter(item => activeIn(item, competence));
  const valued = (item: FixedItem) => expectedValue(item, input.entries, competence, current).part;
  const incomeParts = active.filter(item => item.nature === 'income').flatMap(item => valued(item) ?? []);
  const estimate = incomeParts.length ? undefined : incomeEstimate(input);
  const income = incomeParts.length ? explained(incomeParts)
    : explained(estimate?.cents !== undefined ? [{ label: 'Estimativa de receita', cents: estimate.cents, origin: 'estimate', rule: 'PLA-01' }] : []);
  const savings = explained(input.savingsBoxes.flatMap(box => {
    const cents = plannedContributions([box], competence);
    return cents ? [{ label: box.name, cents, origin: 'savings' as const, rule: 'CAI-04', refId: box.id }] : [];
  }));

  // PLA-03: comprometido = fixos de despesa (FIX-04) + parcelas lançadas e previstas da competência, sem as que são fixo.
  const committed = new Map<string, Part[]>();
  const add = (categoryId: string | undefined, part: Part) => {
    const key = categoryId ?? UNCATEGORIZED;
    committed.set(key, [...(committed.get(key) ?? []), part]);
  };
  for (const item of active.filter(entry => entry.nature === 'expense')) {
    const part = valued(item);
    if (part && part.cents > 0n) add(item.categoryId, part);
  }
  const skip = fixedPurchaseKeys(input.purchases, input.entries);
  for (const purchase of input.purchases) {
    if (skip.has(purchase.key)) continue;
    for (const posted of purchase.posted.filter(item => item.competence === competence)) {
      add(purchase.categoryId ?? posted.categoryId, { label: `${purchase.description} (${posted.number}/${posted.total})`, cents: posted.amountCents, origin: 'installment', rule: 'PLA-03:lancada', refId: posted.id });
    }
  }
  for (const projection of input.projections) {
    if (projection.status !== 'projected' || projection.competence !== competence || skip.has(projection.purchaseKey)) continue;
    add(projection.categoryId, { label: `${projection.description} (${projection.number}/${projection.total})`, cents: projection.amountCents, origin: 'installment', rule: 'PLA-03:prevista', refId: projection.purchaseKey });
  }

  // PLA-04: com meta, o maior entre meta e comprometido; sem meta, o comprometido (inclusive “Sem categoria”).
  const categories: CategoryPlan[] = [];
  for (const budget of input.budgets) {
    const committedValue = explained(committed.get(budget.categoryId) ?? []);
    const planned = committedValue.cents > budget.monthlyLimitCents ? explained(committedValue.parts.map(part => ({ ...part, rule: `${part.rule}>meta` })))
      : explained([...committedValue.parts, { label: 'Meta (resto do teto)', cents: budget.monthlyLimitCents - committedValue.cents, origin: 'budget', rule: 'PLA-04', refId: budget.categoryId }]);
    categories.push({ categoryId: budget.categoryId, budgetCents: budget.monthlyLimitCents, committed: committedValue, planned });
  }
  for (const [categoryId, parts] of committed) {
    if (input.budgets.some(budget => budget.categoryId === categoryId)) continue;
    categories.push({ categoryId, committed: explained(parts), planned: explained(parts) });
  }
  const plannedCents = sum(categories.map(item => item.planned.cents));
  const distributableCents = income.cents - savings.cents;
  return { competence, income, incomeSource: incomeParts.length ? 'fixed' : income.parts.length ? 'estimate' : 'none', savings, distributableCents,
    categories: categories.sort((a, b) => Number(b.planned.cents - a.planned.cents)), plannedCents, leftoverCents: distributableCents - plannedCents };
}

export type RealizedMonth = { competence: Competence; incomeCents: Cents; expenseByCategory: Map<string, Cents>; expenseCents: Cents; savingsNetCents: Cents };
/** PLA-07: mês passado usa o realizado: receitas, despesas por categoria, aportes − resgates. */
export function realizedMonth(entries: readonly Entry[], competence: Competence): RealizedMonth {
  const byCategory = new Map([...expenseByCategory(entries, competence)].map(([key, value]) => [key, value.totalCents]));
  const ofMonth = entries.filter(entry => entry.competence === competence);
  return {
    competence,
    incomeCents: sum(ofMonth.filter(entry => entry.effect === 'income').map(entry => entry.amountCents)),
    expenseByCategory: byCategory,
    expenseCents: sum(byCategory.values()),
    savingsNetCents: sum(ofMonth.filter(entry => entry.nature === 'savings_contribution').map(entry => -entry.amountCents))
      - sum(ofMonth.filter(entry => entry.nature === 'savings_withdrawal').map(entry => entry.amountCents))
  };
}

/** PLA-06: no mês em curso, a base dos gráficos é o maior entre o recebido e o previsto. */
export const currentIncomeBase = (realized: RealizedMonth, plan: MonthPlan): { cents: Cents; expected: boolean } =>
  plan.income.cents > realized.incomeCents ? { cents: plan.income.cents, expected: true } : { cents: realized.incomeCents, expected: false };

/** PRE-01/PRE-02: os 12 meses seguintes ao atual, cada um pelo plano dele; resultado = sobra. */
export const forecast = (input: PlanInput): MonthPlan[] =>
  Array.from({ length: 12 }, (_, index) => monthPlan(input, addMonths(competenceOfDate(input.today), index + 1)));

export type CurrentMonthCategory = { categoryId: string; realizedCents: Cents; remainingCents: Cents };
/** PRE-03: mês atual = realizado até hoje + restante previsto por categoria (planejado − realizado, quando positivo). */
export function currentMonthOutlook(input: PlanInput): { realized: RealizedMonth; categories: CurrentMonthCategory[]; remainingCents: Cents } {
  const current = competenceOfDate(input.today);
  const realized = realizedMonth(input.entries, current);
  const plan = monthPlan(input, current);
  const keys = new Set([...realized.expenseByCategory.keys(), ...plan.categories.map(item => item.categoryId)]);
  const categories = [...keys].map(categoryId => {
    const realizedCents = realized.expenseByCategory.get(categoryId) ?? 0n;
    const planned = plan.categories.find(item => item.categoryId === categoryId)?.planned.cents ?? 0n;
    return { categoryId, realizedCents, remainingCents: max(0n, planned - realizedCents) };
  });
  return { realized, categories, remainingCents: sum(categories.map(item => item.remainingCents)) };
}

/** PRE-04: gráfico de categorias — 6 meses realizados (até o atual) + 6 previstos. */
export const chartMonths = (today: IsoDate): { competence: Competence; projected: boolean }[] =>
  Array.from({ length: 12 }, (_, index) => ({ competence: addMonths(competenceOfDate(today), index - 5), projected: index > 5 }));
