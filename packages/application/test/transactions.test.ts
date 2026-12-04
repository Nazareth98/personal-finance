import test from 'node:test';
import assert from 'node:assert/strict';
import { fromSnapshotJson, type DecisionRow, type SnapshotJson } from '../src/snapshot.ts';
import { adjustedAmount, adjustmentPlan, filterRows, manualPlan, periodTotals, splitDecision, transactionRows } from '../src/transactions.ts';

const fact = (id: string, account: string, cents: string, date: string, description: string, extra: Partial<SnapshotJson['facts'][number]> = {}) =>
  ({ id, account_id: account, source: 'pluggy' as const, description, amount_cents: cents, date, ...extra });
const owner = (row: Omit<DecisionRow, 'author' | 'created_at'>, at = '2026-11-20T10:00:00Z'): DecisionRow => ({ ...row, author: 'owner', created_at: at });
const auto = (row: Omit<DecisionRow, 'author' | 'created_at'>): DecisionRow => ({ ...row, author: 'auto', created_at: '2026-11-19T10:00:00Z' });

const base: SnapshotJson = {
  profile: null,
  accounts: [{ id: 'conta', kind: 'checking' }, { id: 'cartao', kind: 'credit_card' }, { id: 'carteira', kind: 'checking' }],
  categories: [{ id: 'groceries', applicability: 'expense' }, { id: 'restaurants', applicability: 'expense' }, { id: 'salary', applicability: 'income' }],
  rules: [], fixed_items: [], statement_marks: [],
  facts: [
    fact('salario', 'conta', '500000', '2026-11-05', 'SALARIO'),
    fact('mercado', 'conta', '-8740', '2026-11-15', 'MERCADO'),
    fact('restaurante', 'conta', '-18000', '2026-11-10', 'RESTAURANTE SABOR'),
    fact('ana', 'conta', '6000', '2026-11-16', 'PIX ANA'),
    fact('posto', 'cartao', '-21000', '2026-11-03', 'POSTO'),
    { ...fact('feira', 'carteira', '-4500', '2026-11-02', 'Feira'), source: 'manual' as const }
  ],
  decisions: [
    owner({ fact_id: 'salario', kind: 'category', category_id: 'salary' }),
    auto({ fact_id: 'mercado', kind: 'category', category_id: 'groceries', confidence_bp: 8000 }),
    owner({ fact_id: 'restaurante', kind: 'category', category_id: 'restaurants' }),
    owner({ fact_id: 'restaurante', kind: 'receivable', receivable_cents: '9000' }),
    owner({ fact_id: 'ana', kind: 'nature', nature: 'reimbursement', linked_to_fact_id: 'restaurante' }),
    owner({ fact_id: 'feira', kind: 'category', category_id: 'groceries' })
  ]
};

test('LIV-08 lista: marcas de sugerido, a receber, estimado e manual; reembolso aponta a despesa', () => {
  const rows = transactionRows(fromSnapshotJson(base));
  const row = (id: string) => rows.find(item => item.entry.factId === id)!;
  assert.equal(row('mercado').suggested, true);
  assert.equal(row('restaurante').receivable?.pendingCents, 3000n);
  assert.equal(row('ana').reimburses?.factId, 'restaurante');
  assert.equal(row('posto').entry.competenceEstimated, true, 'cartão sem ciclo (COMP-05)');
  assert.deepEqual(filterRows(rows, { filter: 'manual' }).map(item => item.entry.factId), ['feira']);
  assert.deepEqual(filterRows(rows, { filter: 'receivable' }).map(item => item.entry.factId), ['restaurante']);
  assert.deepEqual(filterRows(rows, { filter: 'suggested', text: 'merc' }).map(item => item.entry.factId), ['mercado']);
});

test('REE-01 totais: reembolso abate a despesa e não é receita; sugerido fica à parte', () => {
  const totals = periodTotals(filterRows(transactionRows(fromSnapshotJson(base)), { period: '2026-11' }));
  assert.equal(totals.incomeCents, 500000n);
  assert.equal(totals.expenseCents, 8740n + 18000n - 6000n + 4500n, 'compra do cartão sem ciclo cai em dez (COMP-05)');
  assert.equal(totals.suggestedExpenseCents, 8740n);
  assert.deepEqual([totals.receivableCents, totals.receivableCount], [3000n, 1]);
});

test('LIV-03 nova movimentação: transferência com os dois lados ligados ou para fora do app', () => {
  let n = 0; const id = () => `id-${++n}`;
  const pair = manualPlan({ kind: 'own_transfer', accountId: 'conta', date: '2026-11-18', description: ' Saque ', amountCents: 30000n, target: { accountId: 'carteira' } }, id);
  assert.deepEqual(pair.facts.map(item => [item.account_id, item.amount_cents, item.description]), [['conta', '-30000', 'Saque'], ['carteira', '30000', 'Saque']]);
  assert.deepEqual(pair.decisions.map(item => [item.fact_id, item.counterpart_fact_id]), [['id-1', 'id-2'], ['id-2', 'id-1']]);
  const outside = manualPlan({ kind: 'own_transfer', accountId: 'conta', date: '2026-11-18', description: 'PJ', amountCents: 5000n, target: 'outside' }, id);
  assert.deepEqual([outside.facts.length, outside.decisions[0]?.outside_app], [1, true]);
});

test('PAR-02 parcelada à mão grava só a 1ª parcela, com o arredondamento, e o rateio vira a receber', () => {
  const plan = manualPlan({ kind: 'expense', accountId: 'cartao', date: '2026-11-10', description: 'Jantar', amountCents: 10000n, categoryId: 'restaurants',
    installments: 3, split: { cents: 4000n } }, () => 'j');
  assert.deepEqual(plan.facts, [{ id: 'j', account_id: 'cartao', date: '2026-11-10', amount_cents: '-3334', description: 'Jantar', installment_number: 1, installment_total: 3 }]);
  assert.deepEqual(plan.decisions.map(item => item.kind), ['nature', 'category', 'receivable']);
  assert.deepEqual(splitDecision('j', null), { fact_id: 'j', kind: 'receivable', reason: 'REE-03' });
});

test('LIV-07 ajustar valor: manual ligado, mesma categoria; conta os ajustes que já existem', () => {
  const rows = transactionRows(fromSnapshotJson(base));
  const restaurante = rows.find(item => item.entry.factId === 'restaurante')!;
  const plan = adjustmentPlan(restaurante, -19500n, () => 'aj')!;
  assert.deepEqual(plan.facts[0], { id: 'aj', account_id: 'conta', date: '2026-11-10', amount_cents: '-1500', description: 'Ajuste: RESTAURANTE SABOR' });
  assert.deepEqual(plan.decisions.map(item => [item.kind, item.nature ?? item.category_id, item.linked_to_fact_id]),
    [['nature', 'expense', 'restaurante'], ['category', 'restaurants', undefined]]);
  const after = fromSnapshotJson({ ...base, facts: [...base.facts, { ...plan.facts[0]!, source: 'manual' as const }],
    decisions: [...base.decisions, ...plan.decisions.map(item => ({ ...item, author: 'owner' as const, created_at: '2026-11-21T10:00:00Z' }))] });
  const updated = transactionRows(after).find(item => item.entry.factId === 'restaurante')!;
  assert.equal(adjustedAmount(updated), -19500n);
  assert.equal(adjustmentPlan(updated, -19500n, () => 'x'), undefined, 'sem diferença, nada a gravar');
});
