import test from 'node:test';
import assert from 'node:assert/strict';
import { fromSnapshotJson, type DecisionRow, type SnapshotJson } from '../src/snapshot.ts';
import { budgetsModel, categoryAverage, fixedModel, savingsModel } from '../src/budgets.ts';
import { manualPlan } from '../src/transactions.ts';
import { overviewBreakdown, overviewModel, reportsModel } from '../src/overview.ts';
import { categoryIncomeComposition, categoryIncomeMonth, categoryIncomeYear } from '../src/category-income.ts';

const fact = (id: string, account: string, cents: string, date: string, description: string) => ({ id, account_id: account, source: 'pluggy' as const, description, amount_cents: cents, date });
const owner = (row: Omit<DecisionRow, 'author' | 'created_at'>): DecisionRow => ({ ...row, author: 'owner', created_at: '2026-11-17T10:00:00Z' });
const auto = (row: Omit<DecisionRow, 'author' | 'created_at'>): DecisionRow => ({ ...row, author: 'auto', created_at: '2026-11-16T10:00:00Z' });
const months = ['2026-08', '2026-09', '2026-10'];

const json: SnapshotJson = {
  profile: null,
  accounts: [{ id: 'conta', kind: 'checking' }],
  categories: [{ id: 'salary', applicability: 'income' }, { id: 'restaurants', applicability: 'expense' }, { id: 'groceries', applicability: 'expense' },
    { id: 'housing', applicability: 'expense' }, { id: 'health', applicability: 'expense' }, { id: 'home_bills', applicability: 'expense' }],
  rules: [], statement_marks: [],
  fixed_items: [
    { id: 'fx-sal', name: 'Salário', nature: 'income', category_id: 'salary', match_key: 'salario', expected_cents: '500000' },
    { id: 'fx-luz', name: 'Luz', nature: 'expense', category_id: 'home_bills', match_key: 'luz' }
  ],
  facts: [
    ...months.map((month, index) => fact(`luz-${index}`, 'conta', ['-18000', '-19000', '-21000'][index]!, `${month}-10`, 'LUZ')),
    fact('sal', 'conta', '500000', '2026-11-05', 'SALARIO'),
    fact('rest', 'conta', '-68420', '2026-11-08', 'RESTAURANTE'),
    fact('rest-back', 'conta', '6000', '2026-11-12', 'PIX DEVOLVIDO'),
    fact('merc', 'conta', '-101000', '2026-11-09', 'MERCADO'),
    fact('farm', 'conta', '-23000', '2026-11-03', 'FARMACIA'),
    fact('cdb', 'conta', '-50000', '2026-11-02', 'APLICACAO')
  ],
  decisions: [
    ...months.map((_, index) => owner({ fact_id: `luz-${index}`, kind: 'fixed', fixed_item_id: 'fx-luz' })),
    ...months.map((_, index) => owner({ fact_id: `luz-${index}`, kind: 'category', category_id: 'home_bills' })),
    owner({ fact_id: 'sal', kind: 'category', category_id: 'salary' }), owner({ fact_id: 'sal', kind: 'fixed', fixed_item_id: 'fx-sal' }),
    owner({ fact_id: 'rest', kind: 'category', category_id: 'restaurants' }),
    owner({ fact_id: 'rest-back', kind: 'nature', nature: 'reimbursement', linked_to_fact_id: 'rest' }),
    auto({ fact_id: 'merc', kind: 'category', category_id: 'groceries', confidence_bp: 8000 }),
    owner({ fact_id: 'farm', kind: 'category', category_id: 'health' }),
    owner({ fact_id: 'cdb', kind: 'nature', nature: 'savings_contribution', savings_box_id: 'box-viagem' })
  ]
};
const snapshot = fromSnapshotJson(json);
const boxes = [
  { id: 'box-viagem', name: 'Viagem', openingBalanceCents: 385000n, targetCents: 800000n, targetDate: '2027-06-30', monthlyContributionCents: 50000n },
  { id: 'box-reserva', name: 'Reserva', openingBalanceCents: 800000n, targetCents: 1500000n, targetDate: '2027-12-31' },
  { id: 'box-game', name: 'Videogame', openingBalanceCents: 200000n, targetCents: 450000n },
  { id: 'box-feita', name: 'Celular', openingBalanceCents: 300000n, targetCents: 300000n, targetDate: '2026-10-01' }
];
const extra = { budgets: [{ categoryId: 'restaurants', monthlyLimitCents: 60000n }, { categoryId: 'groceries', monthlyLimitCents: 120000n }, { categoryId: 'home_bills', monthlyLimitCents: 30000n }],
  savingsBoxes: boxes, recurringIncomeCategories: new Set(['salary']) };

test('PLA-05 plano do mês: receita pelos fixos − aportes definidos = pode distribuir − planejado = sobra', () => {
  const model = budgetsModel(snapshot, extra, '2026-11', '2026-11-18');
  assert.equal(model.plan?.incomeSource, 'fixed');
  assert.equal(model.plan?.income.cents, 500000n);
  assert.equal(model.plan?.savings.cents, 50000n, 'só o aporte definido entra (CAI-04)');
  assert.equal(model.plan?.distributableCents, 450000n);
  assert.equal(model.plan?.leftoverCents, 450000n - 60000n - 120000n - 30000n);
  assert.equal(budgetsModel(snapshot, extra, '2026-10', '2026-11-18').plan, undefined, 'mês passado não tem plano (PLA-07)');
});

test('MET-02 metas por situação: reembolso abatido, sugestão incluída, ritmo e comprometido', () => {
  const { goals, unbudgeted } = budgetsModel(snapshot, extra, '2026-11', '2026-11-18');
  assert.deepEqual(goals.exceeded.map(goal => [goal.categoryId, goal.totalCents, goal.reimbursedCents]), [['restaurants', 62420n, 6000n]]);
  assert.deepEqual(goals.approaching.map(goal => [goal.categoryId, goal.suggestedCents]), [['groceries', 101000n]]);
  assert.equal(goals.approaching[0]?.pace?.days, 13);
  const bills = goals.within.find(goal => goal.categoryId === 'home_bills')!;
  assert.equal(bills.committedCents, 19000n, 'fixo pela mediana entra no comprometido (MET-05)');
  assert.deepEqual(unbudgeted.items.map(item => [item.categoryId, item.totalCents]), [['health', 23000n]]);
  assert.equal(categoryAverage(snapshot, 'home_bills', '2026-11-18'), 19333n);
});

test('FIX-04 fixos: previsto com a origem, situação no mês e histórico', () => {
  const model = fixedModel(snapshot, '2026-11', '2026-11-18');
  const luz = model.rows.find(row => row.item.id === 'fx-luz')!;
  assert.deepEqual([luz.expected.basis, luz.expected.cents, [...luz.expected.months].sort()], ['median', 19000n, months]);
  assert.equal(luz.status, 'late', 'dia habitual 10 + 3 já passou');
  assert.deepEqual(luz.history.map(item => item.cents), [18000n, 19000n, 21000n]);
  const salario = model.rows.find(row => row.item.id === 'fx-sal')!;
  assert.deepEqual([salario.expected.basis, salario.status], ['manual', 'done']);
  assert.deepEqual([model.incomeCents, model.expenseCents, model.toSettleCents], [500000n, 19000n, 19000n]);
});

test('CAI-03 caixinhas: chega, faltariam (inclusive sem aporte definido), sem data e concluídas', () => {
  const model = savingsModel(snapshot, boxes, '2026-11-18');
  assert.deepEqual(model.reaches.map(card => [card.box.id, card.projection.projectedCents]), [['box-viagem', 435000n + 50000n * 8n]]);
  assert.deepEqual(model.short.map(card => [card.box.id, card.projection.neededMonthlyCents, card.projection.shortfallCents]), [['box-reserva', 50000n, undefined]]);
  assert.deepEqual(model.noDate.map(card => card.box.id), ['box-game']);
  assert.deepEqual(model.done.map(card => card.box.id), ['box-feita']);
  assert.deepEqual([model.balanceCents, model.monthlyCents, model.monthIn], [435000n + 800000n + 200000n + 300000n, 50000n, 50000n]);
});

test('CAI-02 aporte manual sai da conta e já vem ligado à caixinha', () => {
  const plan = manualPlan({ kind: 'savings_contribution', accountId: 'conta', date: '2026-11-18', description: 'Aporte', amountCents: 30000n, savingsBoxId: 'box-reserva' }, () => 'a');
  assert.deepEqual([plan.facts[0]?.amount_cents, plan.decisions[0]?.nature, plan.decisions[0]?.savings_box_id], ['-30000', 'savings_contribution', 'box-reserva']);
  const back = manualPlan({ kind: 'savings_withdrawal', accountId: 'conta', date: '2026-11-18', description: 'Resgate', amountCents: 30000n, savingsBoxId: 'box-reserva' }, () => 'b');
  assert.equal(back.facts[0]?.amount_cents, '30000');
});

test('VIS-01 visão geral: totais com o sugerido à parte, reembolso abatido e comparação com o mês anterior', () => {
  const model = overviewModel(snapshot, extra, '2026-11', '2026-11-18');
  assert.equal(model.income.totalCents, 500000n);
  assert.deepEqual(model.expense, { confirmedCents: 85420n, suggestedCents: 101000n, totalCents: 186420n }, 'restaurante 684,20 − 60,00 devolvidos; mercado sugerido');
  assert.equal(model.netCents, 313580n);
  assert.equal(model.expenseDelta.deltaCents, 186420n - 21000n);
  assert.equal(model.netWorthCents, 205580n);
  assert.equal(model.netWorthDelta.basisPoints, undefined, 'percentual só entre dois positivos');
  assert.equal(model.flow.length, 6);
  assert.equal(model.flow.at(-1)?.competence, '2026-11');
  assert.equal(model.available?.plan.leftoverCents, budgetsModel(snapshot, extra, '2026-11', '2026-11-18').plan?.leftoverCents, 'VIS-02 usa o mesmo plano de Orçamentos');
  assert.equal(overviewModel(snapshot, extra, '2026-10', '2026-11-18').available, undefined, 'disponível só no mês atual');
  assert.equal(model.goals.exceeded + model.goals.approaching + model.goals.within, 3);
});

test('PRE-03 relatórios: mês atual em realizado + restante; 12 meses seguintes pelo plano', () => {
  const model = reportsModel(snapshot, extra, '2026-11-18');
  const current = model.current;
  assert.equal(current.competence, '2026-11');
  assert.equal(current.netCents, current.incomeCents - current.realizedExpenseCents - current.remainingCents - current.savingsCents);
  assert.equal(model.months.length, 12);
  assert.equal(model.months[0]?.competence, '2026-12');
  assert.equal(model.months[0]?.incomeSource, 'fixed');
  assert.equal(model.totalNetCents, model.months.reduce((total, month) => total + month.netCents, 0n));
});

test('PRE-04 despesas por categoria x receita: mês realizado com sugerido marcado, previsto pelo plano e 12 meses', () => {
  const month = categoryIncomeMonth(snapshot, extra, '2026-11', '2026-11-18');
  assert.equal(month.projected, false);
  assert.equal(month.incomeCents, 500000n);
  const groceries = month.shares.find(row => row.categoryId === 'groceries');
  assert.deepEqual([groceries?.valueCents, groceries?.suggestedCents, groceries?.metaCents], [101000n, 101000n, 120000n]);
  assert.equal(month.shares.find(row => row.categoryId === 'restaurants')?.valueCents, 62420n, 'reembolso abate');
  assert.equal(month.savingsCents, 50000n);
  assert.equal(month.leftoverCents, 500000n - 186420n - 50000n);
  const next = categoryIncomeMonth(snapshot, extra, '2026-12', '2026-11-18');
  assert.equal(next.projected, true);
  assert.equal(next.shares.find(row => row.categoryId === 'home_bills')?.valueCents, 30000n, 'meta maior que a luz pela mediana');
  const year = categoryIncomeYear(snapshot, extra, '2026-11-18');
  assert.equal(year.length, 12);
  assert.deepEqual([year[5]?.competence, year[5]?.current, year[6]?.projected], ['2026-11', true, true]);
  const composition = categoryIncomeComposition(snapshot, extra, '2026-12', 'home_bills', '2026-11-18');
  assert.equal(composition.rule, 'PLA-04:vale-a-meta');
  assert.ok(composition.value.parts.some(part => part.origin === 'fixed'));
});

test('GER-07 composição dos indicadores: as partes somam exatamente o total de cada KPI', () => {
  for (const month of ['2026-10', '2026-11']) {
    const model = overviewModel(snapshot, extra, month, '2026-11-18');
    const parts = overviewBreakdown(snapshot, extra, month, '2026-11-18');
    const total = (rows: readonly { cents: bigint }[]) => rows.reduce((sum, row) => sum + row.cents, 0n);
    assert.equal(total(parts.income), model.income.totalCents, `receitas de ${month}`);
    assert.equal(total(parts.expense), model.expense.totalCents, `despesas de ${month}`);
    assert.equal(total(parts.worth), model.netWorthCents, `patrimônio de ${month}`);
    assert.equal(parts.expense.reduce((sum, row) => sum + row.suggestedCents, 0n), model.expense.suggestedCents, 'sugerido separado');
  }
});
