import test from 'node:test';
import assert from 'node:assert/strict';
import { fromSnapshotJson, type DecisionRow, type SnapshotJson } from '../src/snapshot.ts';
import { computeAutoDecisions } from '../src/auto-decisions.ts';

const fact = (id: string, account: string, cents: string, date: string, description: string) => ({ id, account_id: account, source: 'pluggy' as const, description, amount_cents: cents, date });
const auto = (row: Omit<DecisionRow, 'author' | 'created_at'>): DecisionRow => ({ ...row, author: 'auto', created_at: '2026-12-11T10:00:00Z' });

// Cartão fecha dia 6 e vence dia 15: compras de novembro vão para a fatura de dezembro (vence 15/12).
const base = (decisions: DecisionRow[]): SnapshotJson => ({
  profile: null,
  accounts: [{ id: 'conta', kind: 'checking', connection_id: 'banco' }, { id: 'cartao', kind: 'credit_card', connection_id: 'banco', closing_day: 6, due_day: 15 }],
  categories: [], rules: [], statement_marks: [], fixed_items: [],
  facts: [
    fact('compra-1', 'cartao', '-60000', '2026-11-20', 'LOJA A'),
    fact('compra-2', 'cartao', '-40000', '2026-11-25', 'LOJA B'),
    fact('pagou', 'conta', '-100000', '2026-12-11', 'Pagamento de fatura Fatura Paga'),
    fact('agendado', 'conta', '-100000', '2026-12-15', 'Debito automatico FATURA CARTAO')
  ],
  decisions
});
const natureOf = (rows: ReturnType<typeof computeAutoDecisions>, factId: string) => rows.find(row => row.factId === factId && row.kind === 'nature');

test('FAT-05 um pagamento por fatura: o débito automático agendado de mesmo valor não quita a fatura de novo', () => {
  const rows = computeAutoDecisions(fromSnapshotJson(base([])), '2026-12-11', '2026-12-11T12:00:00Z');
  const paid = natureOf(rows, 'pagou');
  assert.equal(paid?.reason, 'FAT-05');
  assert.deepEqual(paid?.value, { nature: 'card_payment', statement: { cardAccountId: 'cartao', competence: '2026-12' } });
  assert.deepEqual(natureOf(rows, 'agendado'), { factId: 'agendado', kind: 'nature', reason: 'FAT-05:ja-paga', value: { nature: 'card_payment' } },
    'o segundo não quita a fatura de novo nem vira gasto: fica pagamento de fatura sem fatura (Revisão)');
});

test('FAT-05 fatura paga em dobro por vínculos automáticos: o mais recente sai e volta para a Revisão', () => {
  const linked = (factId: string) => auto({ fact_id: factId, kind: 'nature', nature: 'card_payment', reason: 'FAT-05', statement_card_account_id: 'cartao', statement_competence: '2026-12' });
  const rows = computeAutoDecisions(fromSnapshotJson(base([linked('pagou'), linked('agendado')])), '2026-12-11', '2026-12-11T12:00:00Z');
  const retracted = natureOf(rows, 'agendado');
  assert.equal(retracted?.reason, 'FAT-05:ja-paga');
  assert.deepEqual(retracted?.value, { nature: 'card_payment' }, 'nunca vira despesa');
  assert.equal(natureOf(rows, 'pagou'), undefined, 'o pagamento que quita fica como está');
});

test('FAT-05 pagamentos parciais que somam a fatura continuam todos ligados', () => {
  const linked = (factId: string) => auto({ fact_id: factId, kind: 'nature', nature: 'card_payment', reason: 'FAT-05', statement_card_account_id: 'cartao', statement_competence: '2026-12' });
  const json = base([linked('pagou'), linked('agendado')]);
  json.facts = json.facts.map(item => item.id === 'pagou' ? { ...item, amount_cents: '-40000' } : item.id === 'agendado' ? { ...item, amount_cents: '-60000' } : item);
  const rows = computeAutoDecisions(fromSnapshotJson(json), '2026-12-11', '2026-12-11T12:00:00Z');
  assert.equal(rows.filter(row => row.reason === 'FAT-05:ja-paga').length, 0);
});

test('FAT-05 fatura paga a mais sem pagamento gêmeo (começo do histórico) não muda', () => {
  const linked = (factId: string) => auto({ fact_id: factId, kind: 'nature', nature: 'card_payment', reason: 'FAT-05', statement_card_account_id: 'cartao', statement_competence: '2026-12' });
  const json = base([linked('pagou'), linked('agendado')]);
  json.facts = json.facts.map(item => item.id === 'agendado' ? { ...item, amount_cents: '-18800' } : item);
  const rows = computeAutoDecisions(fromSnapshotJson(json), '2026-12-11', '2026-12-11T12:00:00Z');
  assert.equal(rows.filter(row => row.reason === 'FAT-05:ja-paga').length, 0);
});
