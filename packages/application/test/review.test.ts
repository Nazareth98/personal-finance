import test from 'node:test';
import assert from 'node:assert/strict';
import { fromSnapshotJson, type DecisionRow, type SnapshotJson } from '../src/snapshot.ts';
import { aliasFor, decisionHistory, reviewModel, suggestionDecisions } from '../src/review.ts';

const at = (day: number) => `2026-11-${String(day).padStart(2, '0')}T10:00:00Z`;
const fact = (id: string, account: string, cents: string, date: string, description: string, extra: Partial<SnapshotJson['facts'][number]> = {}) =>
  ({ id, account_id: account, source: 'pluggy' as const, description, amount_cents: cents, date, ...extra });
const auto = (row: Omit<DecisionRow, 'author' | 'created_at'>, day = 20): DecisionRow => ({ ...row, author: 'auto', created_at: at(day) });
const owner = (row: Omit<DecisionRow, 'author' | 'created_at'>, day = 21): DecisionRow => ({ ...row, author: 'owner', created_at: at(day) });

const base: SnapshotJson = {
  profile: { holder_name: 'Maria Silva' },
  accounts: [{ id: 'conta', kind: 'checking' }, { id: 'cartao', kind: 'credit_card', closing_day: 5, due_day: 12 }],
  categories: [{ id: 'groceries', applicability: 'expense' }, { id: 'restaurants', applicability: 'expense' }, { id: 'fees_interest', applicability: 'expense' },
    { id: 'housing', applicability: 'expense' }],
  rules: [],
  fixed_items: [{ id: 'fx-aluguel', name: 'Aluguel', nature: 'expense', category_id: 'housing', match_key: 'aluguel imobiliaria' }],
  facts: [
    fact('boleto', 'conta', '-123456', '2026-11-12', 'PAGAMENTO FATURA CARTAO'),
    fact('mercado', 'conta', '-8740', '2026-11-15', 'MERCADO BOM PRECO'),
    fact('aluguel', 'conta', '-180000', '2026-11-05', 'ALUGUEL IMOBILIARIA'),
    fact('pix-cobranca', 'cartao', '-44905', '2026-11-08', 'PIX NO CREDITO'),
    fact('restaurante', 'conta', '-18000', '2026-11-10', 'RESTAURANTE SABOR'),
    fact('pix-ana', 'conta', '6000', '2026-11-16', 'PIX RECEBIDO ANA COSTA'),
    fact('padaria', 'conta', '-2350', '2026-11-14', 'PADARIA DO BAIRRO'),
    { ...fact('padaria-manual', 'conta', '-2300', '2026-11-13', 'Padaria'), source: 'manual' as const },
    fact('estorno', 'cartao', '7990', '2026-11-02', 'ESTORNO LOJA ONLINE'),
    fact('antigo', 'conta', '-1000', '2026-09-01', 'COISA ANTIGA')
  ],
  decisions: [
    auto({ fact_id: 'boleto', kind: 'nature', nature: 'card_payment', reason: 'FAT-05' }),
    auto({ fact_id: 'mercado', kind: 'category', category_id: 'groceries', confidence_bp: 8200, reason: 'CLA-02' }),
    auto({ fact_id: 'aluguel', kind: 'category', category_id: 'housing', confidence_bp: 9500, reason: 'CLA-02' }),
    auto({ fact_id: 'aluguel', kind: 'fixed', fixed_item_id: 'fx-aluguel', reason: 'FIX-03:fora-da-faixa' }),
    auto({ fact_id: 'pix-cobranca', kind: 'nature', nature: 'own_transfer', split_transfer_cents: '40000', split_category_id: 'fees_interest', reason: 'LIV-05' }),
    owner({ fact_id: 'restaurante', kind: 'category', category_id: 'restaurants' }),
    owner({ fact_id: 'restaurante', kind: 'receivable', receivable_cents: '6000' }),
    owner({ fact_id: 'padaria-manual', kind: 'category', category_id: 'groceries' })
  ],
  statement_marks: []
};

test('REV-03 pendências por motivo, sugestões em grupos próprios e período', () => {
  const model = reviewModel(fromSnapshotJson(base), '2026-12-01', { startDate: '2026-10-01' });
  assert.deepEqual(model.pending.link.map(entry => entry.factId), ['boleto'], 'pagamento sem fatura é vínculo (REV-02)');
  assert.ok(model.pending.category.some(entry => entry.factId === 'mercado'), 'sugestão 82% continua em Categorizar');
  assert.ok(!model.pending.category.some(entry => entry.factId === 'antigo'), 'fora do período');
  assert.equal(model.earlierPending, 1);
  assert.deepEqual(model.suggestions.fixed.map(item => [item.entry.factId, item.outOfRange]), [['aluguel', true]]);
  assert.deepEqual(model.suggestions.cardPix.map(item => [item.entry.factId, item.transferCents, item.interestCents, item.interestCategoryId]),
    [['pix-cobranca', 40000n, 4905n, 'fees_interest']]);
  assert.deepEqual(model.suggestions.reimbursement.map(item => [item.entry.factId, item.expense.factId, item.pendingCents]), [['pix-ana', 'restaurante', 6000n]]);
  assert.deepEqual(model.suggestions.duplicate.map(item => [item.entry.factId, item.manual.factId]), [['padaria', 'padaria-manual']]);
  assert.deepEqual(model.suggestions.refund.map(entry => entry.factId), ['estorno']);
  assert.equal(model.suggestionCount, 5);
});

test('REV-05 confirmar e recusar viram decisões do dono; recusa tira a sugestão', () => {
  const model = reviewModel(fromSnapshotJson(base), '2026-12-01');
  const [fixed] = model.suggestions.fixed; const [pix] = model.suggestions.cardPix;
  const [refund] = model.suggestions.refund; const [reimb] = model.suggestions.reimbursement; const [dup] = model.suggestions.duplicate;
  assert.deepEqual(suggestionDecisions.fixed(fixed!, false), [{ fact_id: 'aluguel', kind: 'fixed', reason: 'REV', fixed_item_id: null }]);
  assert.deepEqual(suggestionDecisions.cardPix(pix!, true)[0], { fact_id: 'pix-cobranca', kind: 'nature', reason: 'REV', nature: 'own_transfer',
    split_transfer_cents: '40000', split_category_id: 'fees_interest' });
  const rows = [
    ...suggestionDecisions.fixed(fixed!, false), ...suggestionDecisions.cardPix(pix!, false), ...suggestionDecisions.reimbursement(reimb!, false),
    ...suggestionDecisions.duplicate(dup!, false), ...suggestionDecisions.refund(refund!)
  ].map((row, index) => ({ ...row, author: 'owner' as const, created_at: at(25 + index) }));
  const after = reviewModel(fromSnapshotJson({ ...base, decisions: [...base.decisions, ...rows] }), '2026-12-01');
  assert.equal(after.suggestionCount, 0, 'nenhuma sugestão recusada volta');
  assert.ok(after.pending.category.some(entry => entry.factId === 'pix-cobranca'), 'Pix recusado vira despesa a categorizar');
  const history = decisionHistory(fromSnapshotJson({ ...base, decisions: [...base.decisions, ...rows] }), 'aluguel');
  assert.deepEqual(history.map(item => [item.kind, item.author]), [['category', 'auto'], ['fixed', 'auto'], ['fixed', 'owner']]);
});

test('CLA-03 alias pela descrição normalizada', () => {
  assert.deepEqual(aliasFor('MERCADO  Bom Preço', 'groceries'), { value: 'mercado bom preco', weightBasisPoints: 9000 });
  assert.equal(aliasFor('   ', 'groceries'), undefined);
});
