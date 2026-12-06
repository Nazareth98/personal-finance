/**
 * Orçamentos e Caixinhas v3 (V3-015): plano do mês, metas por situação, gastos sem meta, fixos com o valor previsto e a
 * origem, caixinhas com a projeção pelo aporte definido. Puro: monta o que as telas mostram a partir do livro carregado.
 */
import {
  abs, addMonths, belowCommitted, budgetPace, budgetUsage, buildLedger, competenceOfDate, expectedValue, fixedStatus, groupPurchases, linkedEntries,
  monthPlan, projectBox, projectInstallments, realizedIn, settleReimbursements, sortBudgets, sum, unbudgetedSpend,
  type Budget, type BudgetUsage, type BoxProjection, type Cents, type CategoryTotal, type Competence, type Entry, type ExpectedValue,
  type FixedItem, type FixedStatus, type IsoDate, type MonthPlan, type PlanInput, type PostedInstallment, type SavingsBox
} from '../../domain/src/v3/index.ts';
import { currentCardCompetences } from './auto-decisions.ts';
import { ledgerEntries, settledEntries, type LedgerSnapshot } from './snapshot.ts';

export type BudgetsExtra = { budgets: readonly Budget[]; savingsBoxes: readonly SavingsBox[]; recurringIncomeCategories: ReadonlySet<string> };

const ledgerOf = ledgerEntries;

/** Parcelas de cartão lançadas, no formato do domínio (PAR-01/02). */
export function postedInstallments(entries: readonly Entry[]): PostedInstallment[] {
  return entries.filter(entry => entry.accountKind === 'credit_card' && entry.installment && entry.nature === 'expense' && entry.id === entry.factId)
    .map(entry => ({ id: entry.id, cardAccountId: entry.accountId, description: entry.description, amountCents: abs(entry.amountCents), date: entry.date,
      competence: entry.competence, number: entry.installment!.number, total: entry.installment!.total,
      ...(entry.categoryState !== 'none' && entry.categoryId ? { categoryId: entry.categoryId } : {}),
      ...(entry.categoryDecidedAt ? { categoryDecidedAt: entry.categoryDecidedAt } : {}) }));
}

const inputCache = new WeakMap<LedgerSnapshot, WeakMap<BudgetsExtra, Map<IsoDate, PlanInput>>>();

/** Entrada do plano, calculada uma vez por snapshot, extra e dia (desempenho). */
export function planInputOf(snapshot: LedgerSnapshot, extra: BudgetsExtra, today: IsoDate): PlanInput {
  let byExtra = inputCache.get(snapshot);
  if (!byExtra) { byExtra = new WeakMap(); inputCache.set(snapshot, byExtra); }
  let byDay = byExtra.get(extra);
  if (!byDay) { byDay = new Map(); byExtra.set(extra, byDay); }
  const cached = byDay.get(today);
  if (cached) return cached;
  const entries = settledEntries(snapshot);
  const purchases = groupPurchases(postedInstallments(entries));
  const input: PlanInput = { today, entries, fixedItems: snapshot.fixedItems, budgets: extra.budgets, purchases,
    projections: projectInstallments(purchases, currentCardCompetences(snapshot.accounts, today)), savingsBoxes: extra.savingsBoxes,
    recurringIncomeCategories: extra.recurringIncomeCategories };
  byDay.set(today, input);
  return input;
}

export type GoalCard = BudgetUsage & { committedCents: Cents; reimbursedCents: Cents; pace?: { perDayCents: Cents; days: number }; belowCommittedCents?: Cents };
export type BudgetsModel = {
  competence: Competence;
  /** Mês passado: o plano não se aplica, só o realizado (PLA-07). */
  past: boolean;
  plan?: MonthPlan;
  goals: { exceeded: GoalCard[]; approaching: GoalCard[]; within: GoalCard[] };
  unbudgeted: { items: CategoryTotal[]; totalCents: Cents };
};

/** MET-01…06 e PLA-01…05 para uma competência. */
export function budgetsModel(snapshot: LedgerSnapshot, extra: BudgetsExtra, competence: Competence, today: IsoDate): BudgetsModel {
  const input = planInputOf(snapshot, extra, today);
  const past = competence < competenceOfDate(today);
  const plan = past ? undefined : monthPlan(input, competence);
  const reimbursed = (categoryId: string) => sum(input.entries.filter(entry => (entry.nature === 'reimbursement' || entry.nature === 'refund')
    && entry.effect === 'expense' && entry.competence === competence && entry.categoryId === categoryId && entry.amountCents > 0n).map(entry => entry.amountCents));
  const cards = sortBudgets(extra.budgets.filter(budget => budget.monthlyLimitCents > 0n).map(budget => budgetUsage(budget, input.entries, competence)))
    .map((usage): GoalCard => {
      const committedCents = plan?.categories.find(item => item.categoryId === usage.categoryId)?.committed.cents ?? 0n;
      const budget = extra.budgets.find(item => item.categoryId === usage.categoryId)!;
      const pace = budgetPace(usage, competence, today);
      const below = belowCommitted(budget, committedCents);
      return { ...usage, committedCents, reimbursedCents: reimbursed(usage.categoryId), ...(pace ? { pace } : {}), ...(below ? { belowCommittedCents: below } : {}) };
    });
  return {
    competence, past, ...(plan ? { plan } : {}),
    goals: { exceeded: cards.filter(card => card.status === 'exceeded'), approaching: cards.filter(card => card.status === 'approaching'), within: cards.filter(card => card.status === 'within') },
    unbudgeted: unbudgetedSpend(input.entries, extra.budgets, competence)
  };
}

/** Média dos 3 últimos meses completos da categoria (sugestão ao definir a meta, como na v2). */
export function categoryAverage(snapshot: LedgerSnapshot, categoryId: string, today: IsoDate): Cents {
  const entries = settledEntries(snapshot);
  const current = competenceOfDate(today);
  const months = [1, 2, 3].map(back => addMonths(current, -back));
  const total = -sum(entries.filter(entry => entry.effect === 'expense' && entry.categoryId === categoryId && entry.categoryState !== 'none' && months.includes(entry.competence))
    .map(entry => entry.amountCents));
  return total > 0n ? total / 3n : 0n;
}

export type FixedRow = { item: FixedItem; status: FixedStatus; expected: ExpectedValue; realizedCents: Cents; lastCents?: Cents; history: { competence: Competence; cents: Cents }[] };
export type FixedModel = { rows: FixedRow[]; incomeCents: Cents; expenseCents: Cents; toSettleCents: Cents; toSettle: FixedRow[] };

/** FIX-04…09: cada fixo com a situação no mês, o previsto e a origem, e os últimos meses (para o diálogo). */
export function fixedModel(snapshot: LedgerSnapshot, competence: Competence, today: IsoDate): FixedModel {
  const entries = ledgerOf(snapshot);
  const current = competenceOfDate(today);
  const rows = snapshot.fixedItems.map((item): FixedRow => {
    const linked = linkedEntries(entries, item.id);
    const byMonth = new Map<Competence, Cents>();
    for (const entry of linked) byMonth.set(entry.competence, (byMonth.get(entry.competence) ?? 0n) + abs(entry.amountCents));
    const history = [...byMonth].sort(([a], [b]) => a.localeCompare(b)).slice(-6).map(([month, cents]) => ({ competence: month, cents }));
    const last = [...byMonth].filter(([month]) => month < current).sort(([a], [b]) => b.localeCompare(a))[0];
    return { item, status: fixedStatus(item, entries, competence, today), expected: expectedValue(item, entries, competence, current),
      realizedCents: realizedIn(entries, item.id, competence), ...(last ? { lastCents: last[1] } : {}), history };
  }).sort((a, b) => Number(Boolean(a.item.endedAt)) - Number(Boolean(b.item.endedAt)) || a.item.name.localeCompare(b.item.name, 'pt-BR'));
  const active = rows.filter(row => !row.item.endedAt);
  const toSettle = active.filter(row => row.status === 'late' || row.status === 'pending');
  const value = (list: FixedRow[]) => sum(list.map(row => row.expected.cents ?? 0n));
  return { rows, incomeCents: value(active.filter(row => row.item.nature === 'income')), expenseCents: value(active.filter(row => row.item.nature === 'expense')),
    toSettleCents: value(toSettle.filter(row => row.item.nature === 'expense')), toSettle };
}

export type BoxCard = { box: SavingsBox; projection: BoxProjection; movements: Entry[] };
export type SavingsModel = {
  reaches: BoxCard[]; short: BoxCard[]; noDate: BoxCard[]; done: BoxCard[];
  balanceCents: Cents; monthlyCents: Cents; monthIn: Cents; monthOut: Cents; monthCount: { in: number; out: number };
};

/** CAI-01…04 (V3-015): grupos por situação; com data e sem aporte definido vai para “Faltariam”, com o necessário. */
export function savingsModel(snapshot: LedgerSnapshot, boxes: readonly SavingsBox[], today: IsoDate): SavingsModel {
  const entries = ledgerOf(snapshot);
  const current = competenceOfDate(today);
  const cards = boxes.map((box): BoxCard => ({ box, projection: projectBox(box, entries, today),
    movements: entries.filter(entry => entry.link.savingsBoxId === box.id && (entry.nature === 'savings_contribution' || entry.nature === 'savings_withdrawal'))
      .sort((a, b) => b.date.localeCompare(a.date)) }));
  const done = cards.filter(card => card.box.targetCents !== undefined && card.projection.balanceCents >= card.box.targetCents);
  const open = cards.filter(card => !done.includes(card));
  const month = entries.filter(entry => entry.competence === current && entry.link.savingsBoxId);
  const ins = month.filter(entry => entry.nature === 'savings_contribution');
  const outs = month.filter(entry => entry.nature === 'savings_withdrawal');
  return {
    reaches: open.filter(card => card.box.targetDate && card.projection.reaches === true),
    short: open.filter(card => card.box.targetDate && card.box.targetCents !== undefined && card.projection.reaches !== true),
    noDate: open.filter(card => !card.box.targetDate || card.box.targetCents === undefined),
    done,
    balanceCents: sum(cards.map(card => card.projection.balanceCents)),
    monthlyCents: sum(boxes.map(box => box.monthlyContributionCents ?? 0n)),
    monthIn: sum(ins.map(entry => abs(entry.amountCents))), monthOut: sum(outs.map(entry => abs(entry.amountCents))),
    monthCount: { in: ins.length, out: outs.length }
  };
}
