import test from 'node:test';
import assert from 'node:assert/strict';
import { fromSnapshotJson, type SnapshotJson } from '../src/snapshot.ts';
import { accountsModel, cardsModel, linkPaymentDecision, paymentCandidates } from '../src/cards.ts';

const fact = (id: string, account: string, cents: string, date: string, description: string, extra: Record<string, unknown> = {}) =>
  ({ id, account_id: account, source: 'pluggy' as const, description, amount_cents: cents, date, ...extra });

const json: SnapshotJson = {
  profile: null,
  accounts: [{ id: 'conta', kind: 'checking', name: 'Conta', opening_balance_cents: '100000' }, { id: 'cartao', kind: 'credit_card', closing_day: 3, due_day: 10, limit_cents: '500000' }, { id: 'sem-ciclo', kind: 'credit_card' }],
  categories: [{ id: 'shopping', applicability: 'expense' }],
  rules: [], statement_marks: [{ card_account_id: 'cartao', competence: '2026-10' }], fixed_items: [],
  facts: [
    fact('tv-1', 'cartao', '-10000', '2026-08-05', 'LOJA TV 1/4', { installment_number: 1, installment_total: 4 }),
    fact('mercado', 'cartao', '-5000', '2026-11-10', 'MERCADO'),
    fact('pag', 'conta', '-10000', '2026-09-09', 'PAGAMENTO FATURA'),
    fact('livro', 'sem-ciclo', '-3000', '2026-11-12', 'LIVRARIA')
  ],
  decisions: []
};
const snapshot = fromSnapshotJson(json);
const model = cardsModel(snapshot, '2026-11-18');
const card = model.cards.find(view => view.card.id === 'cartao')!;

test('PAR-04 parcela não recebida: fatura já passou e o banco não mandou; não conta no limite', () => {
  const missing = card.statements.flatMap(view => view.missing.map(item => `${view.competence}:${item.number}`));
  assert.ok(missing.length > 0, 'há parcelas vencidas não recebidas');
  const projected = card.statements.flatMap(view => view.projected);
  assert.ok(projected.every(item => item.competence >= card.current), 'só as da fatura atual em diante contam');
  assert.equal(card.limit.source, 'estimate');
  assert.equal(card.limit.usedCents, card.openCents + projected.reduce((sum, item) => sum + item.amountCents, 0n));
});

test('COMP-05 cartão sem ciclo: compra em fatura estimada, marcada', () => {
  const other = model.cards.find(view => view.card.id === 'sem-ciclo')!;
  assert.equal(other.statements.reduce((count, view) => count + view.estimatedCount, 0), 1);
});

test('FAT-07 fatura marcada como paga sai do aberto; FAT-08 abre na pendente mais antiga', () => {
  const october = card.statements.find(view => view.competence === '2026-10');
  assert.equal(october?.statement?.settledManually ?? false, false, 'sem compras em outubro, a marca não muda nada');
  const firstOpen = card.statements.find(view => view.statement && view.statement.openCents > 0n && view.competence <= card.current);
  assert.equal(card.initial, firstOpen?.competence);
});

test('FAT-01 vincular pagamento: débito de conta perto do vencimento vira candidato e a decisão liga à fatura', () => {
  const september = card.statements.find(view => view.competence === '2026-09')!;
  assert.ok(september, 'a 1ª parcela caiu na fatura de setembro');
  const candidates = paymentCandidates(snapshot, september);
  assert.equal(candidates[0]?.factId, 'pag');
  assert.deepEqual(linkPaymentDecision('pag', 'cartao', '2026-09'), { fact_id: 'pag', kind: 'nature', reason: 'FAT-01', nature: 'card_payment',
    statement_card_account_id: 'cartao', statement_competence: '2026-09' });
});

test('CON-01 contas: saldo inicial + lançamentos, movimento do mês e faturas em aberto como em Cartões', () => {
  const accounts = accountsModel(snapshot, '2026-09', '2026-11-18');
  const conta = accounts.rows.find(row => row.accountId === 'conta')!;
  assert.equal(conta.balanceCents, 100000n - 10000n, 'saldo inicial menos o pagamento');
  assert.deepEqual([conta.inCents, conta.outCents], [0n, 10000n]);
  assert.equal(accounts.availableCents, 90000n, 'cartões ficam fora do disponível');
  assert.equal(accounts.openBillsCents, model.openCents);
  assert.equal(accounts.rows.find(row => row.accountId === 'cartao')?.bill?.competence, card.initial);
});
