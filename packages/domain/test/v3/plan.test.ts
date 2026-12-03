import test from 'node:test';
import assert from 'node:assert/strict';
import { belowCommitted, budgetPace, budgetUsage, expenseByCategory, incomeTotal, sortBudgets, unbudgetedSpend, UNCATEGORIZED, type Budget } from '../../src/v3/budgets.ts';
import type { FixedItem } from '../../src/v3/fixed.ts';
import { groupPurchases, projectInstallments } from '../../src/v3/installments.ts';
import { buildLedger, type Entry, type FactDecisions } from '../../src/v3/ledger.ts';
import { availableThisMonth, categoryComposition, compare, netWorth } from '../../src/v3/overview.ts';
import { chartMonths, currentIncomeBase, currentMonthOutlook, forecast, incomeEstimate, monthPlan, realizedMonth, type PlanInput } from '../../src/v3/plan.ts';
import { settleReimbursements } from '../../src/v3/reimbursement.ts';
import { accounts, categories, category, fact, nature, owner } from './fixtures.ts';

const today = '2026-12-03';
const ledger = (facts: ReturnType<typeof fact>[], decisions = new Map<string, FactDecisions>()) =>
  settleReimbursements(buildLedger({ accounts, facts, decisions, categories }));
const spend = (id: string, date: string, cents: bigint, categoryId: string, who: 'owner' | 'auto' = 'owner', confidence?: number) =>
  [fact('corrente', date, -cents, `GASTO ${id}`, { id }), category(categoryId, who, confidence)] as const;
const build = (rows: (readonly [ReturnType<typeof fact>, FactDecisions])[]) => ledger(rows.map(([item]) => item), new Map(rows.map(([item, decision]) => [item.id, decision])));
const planInput = (entries: Entry[], extra: Partial<PlanInput> = {}): PlanInput => ({ today, entries, fixedItems: [], budgets: [], purchases: [], projections: [], savingsBoxes: [],
  recurringIncomeCategories: new Set(['salary']), ...extra });

test('SUG-01 sugestão entra no total, separada', () => {
  const total = expenseByCategory(build([spend('a', '2026-12-01', 1000n, 'mercado'), spend('b', '2026-12-02', 500n, 'mercado', 'auto', 8000)]), '2026-12').get('mercado')!;
  assert.deepEqual([total.confirmedCents, total.suggestedCents, total.totalCents], [1000n, 500n, 1500n]);
  assert.equal(total.composition.parts.find(part => part.refId === 'b')?.origin, 'suggestion');
});

test('SUG-02 despesa sem categoria vai para “Sem categoria”, nunca some', () => {
  const totals = expenseByCategory(ledger([fact('corrente', '2026-12-01', -700n, 'X')]), '2026-12');
  assert.equal(totals.get(UNCATEGORIZED)?.totalCents, 700n);
});

test('SUG-03 automática ≥ 90% conta como confirmada', () => {
  const total = expenseByCategory(build([spend('a', '2026-12-01', 1000n, 'mercado', 'auto', 9500)]), '2026-12').get('mercado')!;
  assert.deepEqual([total.confirmedCents, total.suggestedCents], [1000n, 0n]);
});

const market: Budget = { categoryId: 'mercado', monthlyLimitCents: 10000n };

test('MET-01 teto mensal; ano = 12×; não acumula', () => {
  assert.equal(budgetUsage(market, [], '2026').limitCents, 120000n);
  assert.equal(budgetUsage(market, build([spend('a', '2026-11-01', 2000n, 'mercado')]), '2026-12').remainingCents, 10000n, 'sobra de novembro não passa');
});

test('MET-02 uso abate estornos e reembolsos recebidos e inclui sugestões', () => {
  const rows = [spend('a', '2026-12-01', 8000n, 'mercado'), spend('b', '2026-12-02', 1000n, 'mercado', 'auto', 7500)];
  const reimbursement = fact('corrente', '2026-12-05', 3000n, 'PIX', { id: 'r' });
  const entries = ledger([...rows.map(([item]) => item), reimbursement],
    new Map<string, FactDecisions>([...rows.map(([item, decision]) => [item.id, decision] as const), ['r', nature({ nature: 'reimbursement', linkedToFactId: 'a' })]]));
  const usage = budgetUsage(market, entries, '2026-12');
  assert.deepEqual([usage.totalCents, usage.suggestedCents], [6000n, 1000n]);
});

test('MET-03 situação 80%/100% e ordem', () => {
  const near = budgetUsage(market, build([spend('a', '2026-12-01', 8000n, 'mercado')]), '2026-12');
  const over = budgetUsage({ categoryId: 'lazer', monthlyLimitCents: 100n }, build([spend('b', '2026-12-01', 200n, 'lazer')]), '2026-12');
  const within = budgetUsage({ categoryId: 'casa', monthlyLimitCents: 100n }, [], '2026-12');
  assert.deepEqual([near.status, over.status, within.status], ['approaching', 'exceeded', 'within']);
  assert.deepEqual(sortBudgets([within, near, over]).map(item => item.status), ['exceeded', 'approaching', 'within']);
});

test('MET-04 ritmo: restante ÷ dias que faltam, só no mês atual e sem estouro', () => {
  const usage = budgetUsage(market, build([spend('a', '2026-12-01', 4200n, 'mercado')]), '2026-12');
  assert.deepEqual(budgetPace(usage, '2026-12', today), { perDayCents: 200n, days: 29 });
  assert.equal(budgetPace(usage, '2026-11', today), undefined);
});

test('MET-05 aviso quando o teto fica abaixo do comprometido', () => {
  assert.equal(belowCommitted(market, 15000n), 5000n);
  assert.equal(belowCommitted(market, 5000n), undefined);
});

test('MET-06 gastos sem meta listados à parte', () => {
  const result = unbudgetedSpend(build([spend('a', '2026-12-01', 100n, 'mercado'), spend('b', '2026-12-01', 300n, 'lazer'), spend('c', '2026-12-01', 200n, 'casa')]), [market], '2026-12');
  assert.deepEqual([result.items.map(item => item.categoryId), result.totalCents], [['lazer', 'casa'], 500n]);
});

const salaryFixed: FixedItem = { id: 'sal', name: 'Salário', nature: 'income', categoryId: 'salary', matchKey: 'salario' };
const rentFixed: FixedItem = { id: 'alu', name: 'Aluguel', nature: 'expense', categoryId: 'casa', matchKey: 'aluguel' };
function planLedger() {
  const rows: (readonly [ReturnType<typeof fact>, FactDecisions])[] = [];
  for (const [month, salary] of [['09', 500000n], ['10', 520000n], ['11', 510000n]] as const) {
    rows.push([fact('corrente', `2026-${month}-05`, salary, 'SALARIO', { id: `s${month}` }), { ...category('salary'), fixed: [owner({ fixedItemId: 'sal' })] }]);
    rows.push([fact('corrente', `2026-${month}-10`, -150000n, 'ALUGUEL', { id: `a${month}` }), { ...category('casa'), fixed: [owner({ fixedItemId: 'alu' })] }]);
  }
  return build(rows);
}

test('PLA-01 receita prevista pelos fixos; sem fixos, estimativa pela mediana de 3 meses', () => {
  const entries = planLedger();
  const plan = monthPlan(planInput(entries, { fixedItems: [salaryFixed] }), '2026-12');
  assert.deepEqual([plan.income.cents, plan.incomeSource], [510000n, 'fixed']);
  const estimated = monthPlan(planInput(entries), '2026-12');
  assert.deepEqual([estimated.income.cents, estimated.incomeSource], [510000n, 'estimate']);
  assert.deepEqual(incomeEstimate(planInput(entries)).months, ['2026-09', '2026-10', '2026-11']);
  assert.equal(monthPlan(planInput([]), '2026-12').incomeSource, 'none', 'GER-06/GER-08');
});

test('PLA-02 pode distribuir = receita − aportes definidos', () => {
  const plan = monthPlan(planInput(planLedger(), { fixedItems: [salaryFixed], savingsBoxes: [{ id: 'cx', name: 'Reserva', openingBalanceCents: 0n, monthlyContributionCents: 50000n }] }), '2026-12');
  assert.equal(plan.distributableCents, 460000n);
});

function installmentInput(entries: Entry[]) {
  const purchases = groupPurchases(entries.filter(entry => entry.installment).map(entry => ({ id: entry.id, cardAccountId: entry.accountId, description: entry.description,
    amountCents: -entry.amountCents, date: entry.date, competence: entry.competence, number: entry.installment!.number, total: entry.installment!.total,
    ...(entry.categoryId ? { categoryId: entry.categoryId } : {}) })));
  return { purchases, projections: projectInstallments(purchases, new Map([['cartao', '2026-12']])) };
}

test('PLA-03 comprometido = fixos + parcelas lançadas e previstas', () => {
  const tv = fact('cartao', '2026-11-20', -30000n, 'TV 01/10', { id: 'tv', card: { installment: { number: 1, total: 10 } } });
  const entries = ledger([tv], new Map([['tv', category('casa')]]));
  const all = [...planLedger(), ...entries];
  const plan = monthPlan(planInput(all, { fixedItems: [rentFixed], ...installmentInput(all) }), '2027-01');
  const casa = plan.categories.find(item => item.categoryId === 'casa')!;
  assert.equal(casa.committed.cents, 180000n);
  assert.deepEqual(casa.committed.parts.map(part => part.rule), ['FIX-04:median', 'PLA-03:prevista']);
});

test('FIX-08 parcela que é fixo conta uma vez', () => {
  const parcel = fact('cartao', '2026-11-20', -30000n, 'CURSO 01/10', { id: 'curso', card: { installment: { number: 1, total: 10 } } });
  const entries = ledger([parcel], new Map([['curso', { ...category('casa'), fixed: [owner({ fixedItemId: 'cur' })] }]]));
  const plan = monthPlan(planInput(entries, { fixedItems: [{ id: 'cur', name: 'Curso', nature: 'expense', categoryId: 'casa', matchKey: 'curso' }], ...installmentInput(entries) }), '2027-01');
  assert.equal(plan.categories.find(item => item.categoryId === 'casa')?.committed.cents, 30000n);
});

test('PLA-04 por categoria, o maior entre meta e comprometido; sem meta, o comprometido', () => {
  const entries = planLedger();
  const plan = monthPlan(planInput(entries, { fixedItems: [rentFixed], budgets: [{ categoryId: 'casa', monthlyLimitCents: 100000n }, market] }), '2026-12');
  assert.equal(plan.categories.find(item => item.categoryId === 'casa')?.planned.cents, 150000n);
  assert.equal(plan.categories.find(item => item.categoryId === 'mercado')?.planned.cents, 10000n);
  const noBudget = monthPlan(planInput(entries, { fixedItems: [rentFixed] }), '2026-12');
  assert.equal(noBudget.plannedCents, 150000n);
});

test('PLA-05 sobra = pode distribuir − planejado; negativa não fecha', () => {
  const plan = monthPlan(planInput(planLedger(), { fixedItems: [salaryFixed, rentFixed], budgets: [{ categoryId: 'mercado', monthlyLimitCents: 400000n }] }), '2026-12');
  assert.equal(plan.leftoverCents, 510000n - 150000n - 400000n);
  assert.ok(plan.leftoverCents < 0n);
});

test('PLA-06 mês em curso: base é o maior entre recebido e previsto', () => {
  const entries = planLedger();
  const plan = monthPlan(planInput(entries, { fixedItems: [salaryFixed] }), '2026-12');
  assert.deepEqual(currentIncomeBase(realizedMonth(entries, '2026-12'), plan), { cents: 510000n, expected: true });
});

test('PLA-07 meses passados usam o realizado', () => {
  const realized = realizedMonth(planLedger(), '2026-10');
  assert.deepEqual([realized.incomeCents, realized.expenseByCategory.get('casa')], [520000n, 150000n]);
});

test('PRE-01 previsão: 12 meses seguintes ao atual, pelo calendário', () => {
  const months = forecast(planInput(planLedger(), { fixedItems: [salaryFixed] }));
  assert.equal(months.length, 12);
  assert.deepEqual([months[0]?.competence, months.at(-1)?.competence], ['2027-01', '2027-12']);
});

test('PRE-02 cada mês futuro é o plano dele; resultado = sobra', () => {
  const months = forecast(planInput(planLedger(), { fixedItems: [salaryFixed, rentFixed] }));
  assert.ok(months.every(month => month.leftoverCents === 510000n - 150000n));
});

test('PRE-03 mês atual: realizado + restante previsto por categoria', () => {
  const entries = [...planLedger(), ...build([spend('m', '2026-12-02', 4000n, 'mercado')])];
  const outlook = currentMonthOutlook(planInput(entries, { budgets: [market] }));
  assert.deepEqual(outlook.categories.find(item => item.categoryId === 'mercado'), { categoryId: 'mercado', realizedCents: 4000n, remainingCents: 6000n });
});

test('PRE-04 gráfico de categorias: 6 realizados + 6 previstos', () => {
  const months = chartMonths(today);
  assert.deepEqual([months[0], months[5], months[6], months.length], [{ competence: '2026-07', projected: false }, { competence: '2026-12', projected: false },
    { competence: '2027-01', projected: true }, 12]);
});

test('VIS-01 percentual só entre positivos; patrimônio sem cartões', () => {
  assert.deepEqual(compare(10000n, 12000n), { deltaCents: 2000n, basisPoints: 2000n });
  assert.deepEqual(compare(-4456n, -3458n), { deltaCents: 998n });
  const facts = [fact('corrente', '2026-11-01', -1000n), fact('cartao', '2026-11-01', -9999n)];
  assert.equal(netWorth(accounts, facts, '2026-11-30'), 100000n - 1000n);
});

test('VIS-02 disponível: sobra, cabe nas metas, fixos que faltam, plano que não fecha', () => {
  const entries = [...planLedger(), ...build([spend('m', '2026-12-02', 4000n, 'mercado')])];
  const plan = monthPlan(planInput(entries, { fixedItems: [salaryFixed, rentFixed], budgets: [market] }), '2026-12');
  const available = availableThisMonth(plan, [market], entries, [salaryFixed, rentFixed], today);
  assert.deepEqual([available.leftoverCents, available.planCloses, available.fitsInBudgetsCents], [510000n - 150000n - 10000n, true, 6000n]);
  assert.deepEqual(available.fixedToSettle.map(row => [row.item.id, row.status]), [['sal', 'pending'], ['alu', 'pending']]);
});

test('VIS-03 composição da faixa: previsto pela regra do plano, realizado pelos lançamentos', () => {
  const entries = planLedger();
  const plan = monthPlan(planInput(entries, { fixedItems: [rentFixed], budgets: [{ categoryId: 'casa', monthlyLimitCents: 200000n }] }), '2027-01');
  const projected = categoryComposition('casa', '2027-01', true, entries, plan);
  assert.equal(projected.rule, 'PLA-04:vale-a-meta');
  assert.equal(projected.value.cents, 200000n);
  const realized = categoryComposition('casa', '2026-10', false, entries);
  assert.deepEqual(realized.value.parts.map(part => part.refId), ['a10']);
});

test('GER-06 valor desconhecido não é zero', () => {
  assert.equal(incomeEstimate(planInput([])).cents, undefined);
  assert.equal(monthPlan(planInput([]), '2026-12').income.parts.length, 0);
});

test('GER-08 tudo funciona vazio', () => {
  const input = planInput([]);
  assert.equal(monthPlan(input, '2026-12').leftoverCents, 0n);
  assert.equal(forecast(input).length, 12);
  assert.equal(currentMonthOutlook(input).remainingCents, 0n);
  assert.deepEqual(incomeTotal([], '2026-12'), { confirmedCents: 0n, suggestedCents: 0n, totalCents: 0n });
  assert.equal(unbudgetedSpend([], [], '2026').totalCents, 0n);
});
