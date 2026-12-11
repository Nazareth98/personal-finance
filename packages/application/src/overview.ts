/**
 * Visão geral e Relatórios v3 (V3-016): números do mês com a parte sugerida separada (SUG-01), a receber de reembolsos
 * (REE-03), comparação com o mês anterior (VIS-01), disponível no mês (VIS-02), compromissos de cartão e a previsão de
 * 12 meses com o mês atual em realizado + restante (PRE-01…03). Puro: monta o que as telas mostram.
 */
import {
  addMonths, availableThisMonth, buildLedger, cardStatements, compare, competenceOfDate, countingProjections, currentMonthOutlook, dueOpenCents,
  accountBalance, expenseByCategory, forecast, incomeTotal, monthPlan, netWorth, receivableTotal, receivables, sum, UNCATEGORIZED,
  type Available, type Cents, type Comparison, type Competence, type IsoDate, type MonthPlan
} from '../../domain/src/v3/index.ts';
import { budgetsModel, fixedModel, planInputOf, type BudgetsExtra, type FixedRow } from './budgets.ts';
import { currentCardCompetences } from './auto-decisions.ts';
import { ledgerEntries, settledEntries, type LedgerSnapshot } from './snapshot.ts';

export type SplitTotal = { confirmedCents: Cents; suggestedCents: Cents; totalCents: Cents };
export type FlowMonth = { competence: Competence; incomeCents: Cents; expenseCents: Cents };
export type CardMonth = { competence: Competence; cents: Cents; projected: boolean };

export type OverviewModel = {
  competence: Competence;
  previous: Competence;
  current: boolean;
  netWorthCents: Cents;
  netWorthDelta: Comparison;
  income: SplitTotal;
  incomeDelta: Comparison;
  expense: SplitTotal;
  expenseDelta: Comparison;
  netCents: Cents;
  receivable: { cents: Cents; count: number };
  /** Seis meses até a competência escolhida. */
  flow: FlowMonth[];
  /** Só no mês atual (VIS-02). */
  available?: Available & { plan: MonthPlan; toPay: FixedRow[]; toReceive: FixedRow[]; hasFixed: boolean; hasBudgets: boolean };
  goals: { exceeded: number; approaching: number; within: number; highest?: { categoryId: string; usageBasisPoints: bigint } };
  cards: { hasCards: boolean; openCents: Cents; series: CardMonth[]; next?: CardMonth };
};

const endOf = (competence: Competence): IsoDate => `${competence}-31`; // comparação de texto: cobre o mês inteiro

function expenseTotal(entries: Parameters<typeof expenseByCategory>[0], competence: Competence): SplitTotal {
  const rows = [...expenseByCategory(entries, competence).values()];
  return { confirmedCents: sum(rows.map(row => row.confirmedCents)), suggestedCents: sum(rows.map(row => row.suggestedCents)), totalCents: sum(rows.map(row => row.totalCents)) };
}

export type BreakdownRow = { key: string; cents: Cents; suggestedCents: Cents; count: number };
export type OverviewBreakdown = { income: BreakdownRow[]; expense: BreakdownRow[]; worth: { accountId: string; cents: Cents }[] };

/**
 * GER-07: o que compõe os indicadores da Visão geral, com os mesmos lançamentos e a mesma regra de cada total:
 * receitas e despesas por categoria (sugeridas à parte), patrimônio por conta no fim do mês. Ordem: maior primeiro.
 */
export function overviewBreakdown(snapshot: LedgerSnapshot, extra: BudgetsExtra, competence: Competence, today: IsoDate): OverviewBreakdown {
  const entries = planInputOf(snapshot, extra, today).entries;
  const byValue = (a: { cents: Cents }, b: { cents: Cents }) => (b.cents > a.cents ? 1 : b.cents < a.cents ? -1 : 0);
  const income = new Map<string, BreakdownRow>();
  for (const entry of entries) {
    if (entry.effect !== 'income' || entry.competence !== competence) continue;
    const key = entry.categoryState !== 'none' && entry.categoryId ? entry.categoryId : UNCATEGORIZED;
    const row = income.get(key) ?? { key, cents: 0n, suggestedCents: 0n, count: 0 };
    income.set(key, { key, cents: row.cents + entry.amountCents, suggestedCents: row.suggestedCents + (entry.categoryState === 'suggested' ? entry.amountCents : 0n), count: row.count + 1 });
  }
  const expense = [...expenseByCategory(entries, competence).values()]
    .map(row => ({ key: row.categoryId, cents: row.totalCents, suggestedCents: row.suggestedCents, count: row.composition.parts.length }));
  const until = endOf(competence);
  const facts = snapshot.facts.filter(fact => fact.date <= until);
  const worth = snapshot.accounts.filter(account => account.kind !== 'credit_card')
    .map(account => ({ accountId: account.id, cents: accountBalance(account, facts) })).filter(row => row.cents !== 0n);
  return { income: [...income.values()].sort(byValue), expense: expense.sort(byValue), worth: worth.sort(byValue) };
}

/** VIS-01…03 para uma competência. */
export function overviewModel(snapshot: LedgerSnapshot, extra: BudgetsExtra, competence: Competence, today: IsoDate): OverviewModel {
  const input = planInputOf(snapshot, extra, today);
  const entries = input.entries;
  const raw = ledgerEntries(snapshot);
  const thisMonth = competenceOfDate(today);
  const previous = addMonths(competence, -1);
  const income = incomeTotal(entries, competence);
  const expense = expenseTotal(entries, competence);
  const previousIncome = incomeTotal(entries, previous).totalCents;
  const previousExpense = expenseTotal(entries, previous).totalCents;
  const worth = netWorth(snapshot.accounts, snapshot.facts, endOf(competence));
  const pending = receivables(raw, snapshot.decisions).filter(item => item.pendingCents > 0n);

  const flow = Array.from({ length: 6 }, (_, index) => addMonths(competence, index - 5)).map(month => ({
    competence: month, incomeCents: incomeTotal(entries, month).totalCents, expenseCents: expenseTotal(entries, month).totalCents
  }));

  const budgets = budgetsModel(snapshot, extra, competence, today);
  const all = [...budgets.goals.exceeded, ...budgets.goals.approaching, ...budgets.goals.within];
  const highest = all.sort((a, b) => Number(b.usageBasisPoints - a.usageBasisPoints))[0];

  let available: OverviewModel['available'];
  if (competence === thisMonth) {
    const plan = monthPlan(input, competence);
    const fixed = fixedModel(snapshot, competence, today);
    available = { ...availableThisMonth(plan, extra.budgets, entries, snapshot.fixedItems, today), plan,
      toPay: fixed.toSettle.filter(row => row.item.nature === 'expense'), toReceive: fixed.toSettle.filter(row => row.item.nature === 'income'),
      hasFixed: snapshot.fixedItems.some(item => !item.endedAt), hasBudgets: extra.budgets.some(budget => budget.monthlyLimitCents > 0n) };
  }

  const cardsList = snapshot.accounts.filter(account => account.kind === 'credit_card');
  const statements = cardsList.flatMap(card => cardStatements(card, raw, snapshot.settled));
  const nowByCard = currentCardCompetences(snapshot.accounts, today);
  const cardNow = [...nowByCard.values()].sort()[0] ?? thisMonth;
  const projections = countingProjections(input.projections);
  const series = Array.from({ length: 9 }, (_, index) => addMonths(competence, index - 2)).map(month => {
    const posted = sum(statements.filter(statement => statement.competence === month).map(statement => statement.purchasesCents - statement.refundsCents));
    const future = sum(projections.filter(item => item.competence === month).map(item => item.amountCents));
    return { competence: month, cents: posted + future, projected: month > cardNow || future > 0n };
  });
  const next = series.find(item => item.competence >= thisMonth && item.cents > 0n);

  return {
    competence, previous, current: competence === thisMonth,
    netWorthCents: worth, netWorthDelta: compare(netWorth(snapshot.accounts, snapshot.facts, endOf(previous)), worth),
    income, incomeDelta: compare(previousIncome, income.totalCents), expense, expenseDelta: compare(previousExpense, expense.totalCents),
    netCents: income.totalCents - expense.totalCents,
    receivable: { cents: receivableTotal(pending), count: pending.length },
    flow,
    ...(available ? { available } : {}),
    goals: { exceeded: budgets.goals.exceeded.length, approaching: budgets.goals.approaching.length, within: budgets.goals.within.length,
      ...(highest ? { highest: { categoryId: highest.categoryId, usageBasisPoints: highest.usageBasisPoints } } : {}) },
    cards: { hasCards: cardsList.length > 0, openCents: sum(cardsList.map(card => dueOpenCents(statements.filter(s => s.cardAccountId === card.id), nowByCard.get(card.id) ?? thisMonth).cents)),
      series, ...(next ? { next } : {}) }
  };
}

export type ForecastMonth = {
  competence: Competence;
  incomeCents: Cents;
  incomeSource: MonthPlan['incomeSource'];
  plannedCents: Cents;
  fixedCents: Cents;
  installmentsCents: Cents;
  savingsCents: Cents;
  netCents: Cents;
};
export type ReportsModel = {
  /** PRE-03: mês atual = realizado até hoje + restante previsto. */
  current: { competence: Competence; incomeCents: Cents; incomeExpected: boolean; realizedExpenseCents: Cents; remainingCents: Cents; savingsCents: Cents; netCents: Cents };
  months: ForecastMonth[];
  totalNetCents: Cents;
  negative: ForecastMonth[];
};

const partsBy = (plan: MonthPlan, origin: string) => sum(plan.categories.flatMap(category => category.committed.parts).filter(part => part.origin === origin).map(part => part.cents));

/** PRE-01…04: os 12 meses seguintes pelo plano e o mês atual em andamento. */
export function reportsModel(snapshot: LedgerSnapshot, extra: BudgetsExtra, today: IsoDate): ReportsModel {
  const input = planInputOf(snapshot, extra, today);
  const months = forecast(input).map((plan): ForecastMonth => ({
    competence: plan.competence, incomeCents: plan.income.cents, incomeSource: plan.incomeSource, plannedCents: plan.plannedCents,
    fixedCents: partsBy(plan, 'fixed'), installmentsCents: partsBy(plan, 'installment'), savingsCents: plan.savings.cents, netCents: plan.leftoverCents
  }));
  const outlook = currentMonthOutlook(input);
  const plan = monthPlan(input, outlook.realized.competence);
  const incomeExpected = plan.income.cents > outlook.realized.incomeCents;
  const incomeCents = incomeExpected ? plan.income.cents : outlook.realized.incomeCents;
  const savingsCents = plan.savings.cents > outlook.realized.savingsNetCents ? plan.savings.cents : outlook.realized.savingsNetCents;
  return {
    current: { competence: outlook.realized.competence, incomeCents, incomeExpected, realizedExpenseCents: outlook.realized.expenseCents,
      remainingCents: outlook.remainingCents, savingsCents, netCents: incomeCents - outlook.realized.expenseCents - outlook.remainingCents - savingsCents },
    months, totalNetCents: sum(months.map(month => month.netCents)), negative: months.filter(month => month.netCents < 0n)
  };
}

/** Categorias (V3-018): total do mês por categoria (valor absoluto, com reembolsos abatidos) e as usadas nos últimos meses. */
export function categoryUsage(snapshot: LedgerSnapshot, month: Competence, windowMonths = 6): { monthCents: Map<string, Cents>; recent: Set<string>; expenseCents: Cents } {
  const entries = planInputOf(snapshot, { budgets: [], savingsBoxes: [], recurringIncomeCategories: new Set() }, `${month}-01`).entries;
  const start = addMonths(month, 1 - windowMonths);
  const monthCents = new Map<string, Cents>();
  const recent = new Set<string>();
  let expenseCents = 0n;
  for (const entry of entries) {
    if (entry.effect === 'expense' && entry.competence === month) expenseCents -= entry.amountCents;
    if (entry.effect === 'neutral' || entry.categoryState === 'none' || !entry.categoryId) continue;
    if (entry.competence >= start && entry.competence <= month) recent.add(entry.categoryId);
    if (entry.competence !== month) continue;
    const signed = entry.effect === 'expense' ? -entry.amountCents : entry.amountCents;
    monthCents.set(entry.categoryId, (monthCents.get(entry.categoryId) ?? 0n) + signed);
  }
  return { monthCents, recent, expenseCents };
}
