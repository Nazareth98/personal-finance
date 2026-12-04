/**
 * “Despesas por categoria x receita” na v3 (V3-019, volta da D-085): cada categoria como fatia da receita do mês.
 * Meses até o atual: realizado (sugerido incluso e marcado, reembolsos abatidos); meses futuros: o plano (PLA-04).
 * Mês em curso: base é o maior entre o recebido e a receita prevista (PLA-06). Puro; cores e nomes ficam na tela.
 */
import {
  categoryComposition, chartMonths, competenceOfDate, expenseByCategory, incomeTotal, monthPlan, realizedMonth, sum,
  type Cents, type Competence, type Composition, type IsoDate, type MonthPlan
} from '../../domain/src/v3/index.ts';
import { planInputOf, type BudgetsExtra } from './budgets.ts';
import type { LedgerSnapshot } from './snapshot.ts';

export type CategoryShareRow = { categoryId: string; valueCents: Cents; suggestedCents: Cents; fixedCents: Cents; installmentsCents: Cents; metaCents?: Cents };
export type CategoryIncomeMonth = {
  competence: Competence;
  projected: boolean;
  /** Mês em curso ainda sem toda a receita: a base é a prevista. */
  expectedIncome: boolean;
  incomeCents: Cents;
  shares: CategoryShareRow[];
  savingsCents: Cents;
  /** Receita − despesas − aportes, nunca negativa (o excedente aparece acima de 100%). */
  leftoverCents: Cents;
};

const committedBy = (plan: MonthPlan, categoryId: string, origin: 'fixed' | 'installment') =>
  sum((plan.categories.find(item => item.categoryId === categoryId)?.committed.parts ?? []).filter(part => part.origin === origin).map(part => part.cents));

function monthOf(input: ReturnType<typeof planInputOf>, extra: BudgetsExtra, competence: Competence, current: Competence): CategoryIncomeMonth {
  const plan = monthPlan(input, competence);
  const projected = competence > current;
  const metas = new Map(extra.budgets.filter(budget => budget.monthlyLimitCents > 0n).map(budget => [budget.categoryId, budget.monthlyLimitCents]));
  let values: { categoryId: string; valueCents: Cents; suggestedCents: Cents }[];
  let incomeCents: Cents;
  let savingsCents: Cents;
  if (projected) {
    values = plan.categories.map(item => ({ categoryId: item.categoryId, valueCents: item.planned.cents, suggestedCents: 0n }));
    incomeCents = plan.income.cents;
    savingsCents = plan.savings.cents;
  } else {
    values = [...expenseByCategory(input.entries, competence).values()].map(item => ({ categoryId: item.categoryId, valueCents: item.totalCents, suggestedCents: item.suggestedCents }));
    incomeCents = incomeTotal(input.entries, competence).totalCents;
    savingsCents = realizedMonth(input.entries, competence).savingsNetCents;
  }
  const expectedIncome = !projected && competence === current && plan.income.cents > incomeCents;
  if (expectedIncome) incomeCents = plan.income.cents;
  if (savingsCents < 0n) savingsCents = 0n;
  const shares = values.filter(item => item.valueCents > 0n).map((item): CategoryShareRow => ({ ...item,
    fixedCents: committedBy(plan, item.categoryId, 'fixed'), installmentsCents: committedBy(plan, item.categoryId, 'installment'),
    ...(metas.has(item.categoryId) ? { metaCents: metas.get(item.categoryId)! } : {}) }))
    .sort((a, b) => Number(b.valueCents - a.valueCents) || a.categoryId.localeCompare(b.categoryId));
  const used = sum(shares.map(item => item.valueCents)) + savingsCents;
  return { competence, projected, expectedIncome, incomeCents: incomeCents > 0n ? incomeCents : 0n, shares, savingsCents,
    leftoverCents: incomeCents > used ? incomeCents - used : 0n };
}

export function categoryIncomeMonth(snapshot: LedgerSnapshot, extra: BudgetsExtra, competence: Competence, today: IsoDate): CategoryIncomeMonth {
  return monthOf(planInputOf(snapshot, extra, today), extra, competence, competenceOfDate(today));
}

/** PRE-04: seis meses realizados (até o atual) e seis previstos. */
export function categoryIncomeYear(snapshot: LedgerSnapshot, extra: BudgetsExtra, today: IsoDate): (CategoryIncomeMonth & { current: boolean })[] {
  const input = planInputOf(snapshot, extra, today);
  const current = competenceOfDate(today);
  return chartMonths(today).map(({ competence }) => ({ ...monthOf(input, extra, competence, current), current: competence === current }));
}

/** VIS-03 (GER-07): o que compõe a faixa: no previsto, fixos, parcelas e meta com a regra; no realizado, os lançamentos. */
export function categoryIncomeComposition(snapshot: LedgerSnapshot, extra: BudgetsExtra, competence: Competence, categoryId: string, today: IsoDate): Composition {
  const input = planInputOf(snapshot, extra, today);
  const projected = competence > competenceOfDate(today);
  return categoryComposition(categoryId, competence, projected, input.entries, monthPlan(input, competence));
}
