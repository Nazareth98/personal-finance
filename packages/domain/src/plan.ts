import { addCompetenceMonths, supersededProjections, type CardInstallment } from './cards.ts';
import { normalizeClassificationText } from './classification.ts';
import type { CategoryBudget, SavingsBox, SavingsMovement, TransactionContract } from './finance.ts';
import { fixedItemExpectedBasis, fixedItemLastValue, type FixedItem, type FixedItemLink } from './fixed.ts';
import { buildSavingsPlans, recurringIncomeEstimate } from './forecast.ts';

/** D-084: o que já está comprometido numa categoria no mês — fixos (último valor) e parcelas de cartão. */
export type CategoryCommitment = {
  categoryId: string | null;
  fixedCents: bigint;
  installmentsCents: bigint;
  totalCents: bigint;
  /** `basis`: de onde veio o valor do fixo (manual ou o mês `basisCompetence`); parcela traz número, total e situação. */
  items: { label: string; cents: bigint; kind: 'fixed' | 'installment'; fixedItemId?: string; basis?: 'manual' | 'month'; basisCompetence?: string;
    number?: number; total?: number; status?: CardInstallment['status'] }[];
};

export type MonthPlan = {
  competence: string;
  incomeCents: bigint;
  /** `fixed`: soma dos fixos de receita; `estimate`: sem fixos de receita, média das categorias recorrentes. */
  incomeSource: 'fixed' | 'estimate';
  savingsCents: bigint;
  /** Receita prevista − aportes. */
  distributableCents: bigint;
  budgetsCents: bigint;
  /** Comprometido em categorias sem meta (entra no plano mesmo sem meta). */
  unbudgetedCommittedCents: bigint;
  /** Por categoria, o maior entre meta e comprometido; mais o comprometido sem meta. */
  plannedCents: bigint;
  /** Pode distribuir − planejado. Negativa: o mês não fecha. */
  leftoverCents: bigint;
  commitments: CategoryCommitment[];
};

export type MonthPlanInput = {
  competence: string;
  /**
   * Hoje (AAAA-MM-DD). Meses futuros usam a mesma base dos meses fechados: a estimativa de receita olha os seis meses
   * até o mês atual e os aportes contam a partir do próximo mês, sem que meses ainda vazios puxem a média para baixo.
   */
  today?: string;
  transactions: readonly TransactionContract[];
  fixedItems: readonly FixedItem[];
  fixedItemLinks: readonly FixedItemLink[];
  budgets: readonly CategoryBudget[];
  installments: readonly CardInstallment[];
  savingsBoxes: readonly SavingsBox[];
  savingsMovements: readonly SavingsMovement[];
};

const installmentKey = (item: Pick<CardInstallment, 'cardId' | 'description' | 'total' | 'amountCents'>) =>
  `${item.cardId}|${normalizeClassificationText(item.description.replace(/\d+\s*\/\s*\d+/g, ' '))}|${item.total}|${item.amountCents}`;

/**
 * Plano de uma competência (D-084): receita prevista (fixos de receita, ou estimativa), aportes, quanto se pode
 * distribuir, metas e o que já está comprometido por categoria. Metas incluem fixos: a categoria pesa o maior entre
 * a meta e o comprometido.
 */
export function buildMonthPlan(input: MonthPlanInput): MonthPlan {
  const active = input.fixedItems.filter(item => !item.endedAt);
  // Fixo de receita ainda sem lançamento vinculado não tem valor: sem nenhum com valor, vale a estimativa.
  // Com `today`, o mês em curso não serve de base (pode ter caído só parte); sem `today`, o último mês com vínculo.
  // Valor previsto manual vale do mês atual em diante; meses passados usam o que de fato caiu.
  const fixedBasis = (item: FixedItem): { cents: bigint; basis: 'manual' | 'month'; competence?: string } => {
    if (item.expectedCents && (!input.today || input.competence >= input.today.slice(0, 7))) return { cents: item.expectedCents, basis: 'manual' };
    const found = input.today
      ? fixedItemExpectedBasis(item.id, input.fixedItemLinks, input.transactions, input.competence, input.today.slice(0, 7))
      : fixedItemLastValue(item.id, input.fixedItemLinks, input.transactions);
    return { cents: found.cents, basis: 'month', ...(found.competence ? { competence: found.competence } : {}) };
  };
  const fixedValue = (item: FixedItem) => fixedBasis(item).cents;
  const fixedIncomeCents = active.filter(item => item.nature === 'income')
    .reduce((sum, item) => sum + fixedValue(item), 0n);
  const incomeSource = fixedIncomeCents > 0n ? 'fixed' as const : 'estimate' as const;
  const nextMonth = input.today ? addCompetenceMonths(input.today.slice(0, 7), 1) : input.competence;
  const base = input.competence < nextMonth ? input.competence : nextMonth;
  const incomeCents = fixedIncomeCents > 0n ? fixedIncomeCents : recurringIncomeEstimate(input.transactions, base);
  const savingsCents = buildSavingsPlans(input.savingsBoxes, input.savingsMovements, base)
    .filter(plan => input.competence <= plan.targetCompetence).reduce((sum, plan) => sum + plan.monthlyCents, 0n);

  const byCategory = new Map<string | null, CategoryCommitment>();
  const bucket = (categoryId: string | null) => {
    const existing = byCategory.get(categoryId);
    if (existing) return existing;
    const created: CategoryCommitment = { categoryId, fixedCents: 0n, installmentsCents: 0n, totalCents: 0n, items: [] };
    byCategory.set(categoryId, created);
    return created;
  };
  for (const item of active.filter(entry => entry.nature === 'expense')) {
    const basis = fixedBasis(item);
    const cents = basis.cents;
    if (cents <= 0n) continue;
    const target = bucket(item.categoryId ?? null);
    target.fixedCents += cents; target.totalCents += cents;
    target.items.push({ label: item.name, cents, kind: 'fixed', fixedItemId: item.id, basis: basis.basis, ...(basis.competence ? { basisCompetence: basis.competence } : {}) });
  }
  const transactionsById = new Map(input.transactions.map(transaction => [transaction.id, transaction]));
  // Categoria da compra vem de qualquer parcela lançada dela; sem a do mesmo valor exato (a 1ª costuma ter centavos
  // de arredondamento), vale a da mesma loja e total de parcelas.
  const categoryByPurchase = new Map<string, string>();
  const looseKey = (item: Pick<CardInstallment, 'cardId' | 'description' | 'total'>) => installmentKey({ ...item, amountCents: 0n });
  for (const item of input.installments) {
    const categoryId = item.transactionId ? transactionsById.get(item.transactionId)?.categoryId : undefined;
    if (categoryId) { categoryByPurchase.set(installmentKey(item), categoryId); categoryByPurchase.set(looseKey(item), categoryId); }
  }
  // Parcela já coberta por um fixo (o fixo é a própria compra) não conta duas vezes. Previsão duplicada da parcela
  // realizada (1ª parcela com centavos de diferença, antes de a sincronização limpar) também não.
  const activeFixed = new Set(active.map(item => item.id));
  const fixedTransactions = new Set(input.fixedItemLinks.filter(link => activeFixed.has(link.fixedItemId)).map(link => link.transactionId));
  const fixedPurchases = new Set(input.installments.filter(item => item.transactionId && fixedTransactions.has(item.transactionId)).map(installmentKey));
  const ofMonth = input.installments.filter(item => item.status !== 'refunded' && item.dueCompetence === input.competence);
  const duplicated = new Set(supersededProjections(ofMonth.map(item => ({ id: item.id, status: item.status, description: item.description,
    installmentNumber: item.number, totalInstallments: item.total, amountCents: item.amountCents, dueCompetence: item.dueCompetence })), ''));
  for (const item of ofMonth) {
    if (duplicated.has(item.id) || (item.transactionId && fixedTransactions.has(item.transactionId)) || fixedPurchases.has(installmentKey(item))) continue;
    const categoryId = (item.transactionId ? transactionsById.get(item.transactionId)?.categoryId : undefined)
      ?? categoryByPurchase.get(installmentKey(item)) ?? categoryByPurchase.get(looseKey(item)) ?? null;
    const target = bucket(categoryId);
    target.installmentsCents += item.amountCents; target.totalCents += item.amountCents;
    target.items.push({ label: `${item.description.replace(/\s*\d+\s*\/\s*\d+\s*$/, '')} (${item.number}/${item.total})`, cents: item.amountCents, kind: 'installment',
      number: item.number, total: item.total, status: item.status });
  }

  const budgetByCategory = new Map(input.budgets.map(budget => [budget.categoryId, budget.monthlyLimitCents]));
  const budgetsCents = input.budgets.reduce((sum, budget) => sum + budget.monthlyLimitCents, 0n);
  let plannedCents = 0n;
  let unbudgetedCommittedCents = 0n;
  for (const budget of input.budgets) {
    const committed = byCategory.get(budget.categoryId)?.totalCents ?? 0n;
    plannedCents += committed > budget.monthlyLimitCents ? committed : budget.monthlyLimitCents;
  }
  for (const commitment of byCategory.values()) {
    if (commitment.categoryId !== null && budgetByCategory.has(commitment.categoryId)) continue;
    unbudgetedCommittedCents += commitment.totalCents;
  }
  plannedCents += unbudgetedCommittedCents;
  const distributableCents = incomeCents - savingsCents;
  return {
    competence: input.competence, incomeCents, incomeSource, savingsCents,
    distributableCents, budgetsCents, unbudgetedCommittedCents, plannedCents, leftoverCents: distributableCents - plannedCents,
    commitments: [...byCategory.values()].sort((a, b) => (b.totalCents > a.totalCents ? 1 : b.totalCents < a.totalCents ? -1 : 0))
  };
}

/** Um mês da previsão de Relatórios pelo plano (D-084): a mesma conta de Orçamentos para o mesmo mês. */
export type PlanForecastMonth = {
  competence: string;
  incomeCents: bigint;
  incomeSource: MonthPlan['incomeSource'];
  /** Por categoria, o maior entre meta e comprometido; mais compromissos sem meta. */
  plannedCents: bigint;
  /** Informativos: quanto dos compromissos são fixos e parcelas. */
  fixedCents: bigint;
  installmentsCents: bigint;
  savingsCents: bigint;
  netCents: bigint;
};

/** Seis meses (ou `months`) a partir de `startCompetence`, cada um pelo plano do mês. */
export function buildPlanForecast(input: Omit<MonthPlanInput, 'competence'> & { startCompetence: string; months?: number }): PlanForecastMonth[] {
  return Array.from({ length: input.months ?? 6 }, (_, index) => {
    const competence = addCompetenceMonths(input.startCompetence, index);
    const plan = buildMonthPlan({ ...input, competence });
    return {
      competence, incomeCents: plan.incomeCents, incomeSource: plan.incomeSource, plannedCents: plan.plannedCents,
      fixedCents: plan.commitments.reduce((sum, item) => sum + item.fixedCents, 0n),
      installmentsCents: plan.commitments.reduce((sum, item) => sum + item.installmentsCents, 0n),
      savingsCents: plan.savingsCents, netCents: plan.leftoverCents
    };
  });
}
