import test from 'node:test';
import assert from 'node:assert/strict';
import { groupPurchases, projectInstallments } from '../../src/v3/installments.ts';
import { buildLedger, type FactDecisions } from '../../src/v3/ledger.ts';
import { effectOf } from '../../src/v3/natures.ts';
import {
  buildStatement, cardStatements, currentStatementCompetence, defaultStatement, dueOpenCents, limitUsage, matchCardPayment, statementKey, statementTiming
} from '../../src/v3/statements.ts';
import { accounts, categories, fact, nature } from './fixtures.ts';

const card = accounts.find(account => account.id === 'cartao')!;
const ledger = (facts: ReturnType<typeof fact>[], decisions = new Map<string, FactDecisions>()) => buildLedger({ accounts, facts, decisions, categories });

test('FAT-01 fatura = compras − estornos − pagamentos vinculados, com composição', () => {
  const facts = [fact('cartao', '2026-10-01', -30000n), fact('cartao', '2026-10-02', 5000n, 'ESTORNO'), fact('cartao', '2026-10-03', 20000n, 'TOTAL DA FATURA ANTERIOR'),
    fact('corrente', '2026-10-15', -10000n, 'PAGAMENTO FATURA', { id: 'pag' })];
  const entries = ledger(facts, new Map([['pag', nature({ nature: 'card_payment', statement: { cardAccountId: 'cartao', competence: '2026-10' } })]]));
  const statement = buildStatement(card, '2026-10', entries);
  assert.deepEqual([statement.purchasesCents, statement.refundsCents, statement.paymentsCents, statement.openCents], [30000n, 5000n, 10000n, 15000n]);
  assert.equal(statement.composition.cents, statement.openCents, 'GER-07: composição bate com o pendente');
});

test('FAT-03 situação: aberta, parcial, paga; e em relação a hoje', () => {
  const entries = ledger([fact('cartao', '2026-10-01', -30000n)]);
  const open = buildStatement(card, '2026-10', entries);
  assert.equal(open.status, 'open');
  assert.deepEqual(statementTiming(open, '2026-10-05'), { tone: 'open', days: 3 });
  assert.deepEqual(statementTiming(open, '2026-10-10'), { tone: 'closed', days: 5 });
  assert.deepEqual(statementTiming(open, '2026-10-20'), { tone: 'overdue', days: 5 });
  const withPayment = ledger([fact('cartao', '2026-10-01', -30000n), fact('corrente', '2026-10-15', -30000n, 'PAGAMENTO FATURA', { id: 'p2' })],
    new Map([['p2', nature({ nature: 'card_payment', statement: { cardAccountId: 'cartao', competence: '2026-10' } })]]));
  assert.equal(buildStatement(card, '2026-10', withPayment).status, 'paid');
});

test('FAT-04 faturas em aberto: só até a atual', () => {
  const entries = ledger([fact('cartao', '2026-10-01', -10000n), fact('cartao', '2026-11-01', -20000n), fact('cartao', '2027-01-01', -40000n)]);
  const statements = cardStatements(card, entries);
  const current = currentStatementCompetence(card, '2026-11-01');
  assert.equal(current, '2026-11');
  assert.equal(dueOpenCents(statements, current).cents, 30000n);
});

test('FAT-05 pagamento automático: mesmo banco, janela de vencimento, evidência única', () => {
  const purchases = [fact('cartao', '2026-10-01', -25000n), fact('cartao-c2', '2026-10-01', -25000n)];
  const payment = fact('corrente', '2026-10-14', -25000n, 'PAGAMENTO BOLETO CARTAO');
  const entries = ledger([...purchases, payment]);
  const statementsByCard = new Map(accounts.filter(account => account.kind === 'credit_card').map(item => [item.id, cardStatements(item, entries)]));
  const paymentEntry = entries.find(entry => entry.factId === payment.id)!;
  assert.deepEqual(matchCardPayment(paymentEntry, accounts, statementsByCard, entries), { cardAccountId: 'cartao', competence: '2026-10' }, 'cartão de outra conexão não conta');
  const wrongValue = ledger([...purchases, fact('corrente', '2026-10-14', -1000n, 'PAGAMENTO BOLETO', { id: 'pv' })]);
  assert.equal(matchCardPayment(wrongValue.find(entry => entry.factId === 'pv')!, accounts, statementsByCard, wrongValue), undefined);
  const late = ledger([...purchases, fact('corrente', '2026-10-30', -25000n, 'PAGAMENTO FATURA', { id: 'pl' })]);
  assert.equal(matchCardPayment(late.find(entry => entry.factId === 'pl')!, accounts, statementsByCard, late), undefined, 'mais de 3 dias depois do vencimento');
  const owned = { ...paymentEntry, natureAuthor: 'owner' as const };
  assert.equal(matchCardPayment(owned, accounts, statementsByCard, entries), undefined, 'nunca sobre decisão do dono');
});

test('FAT-06 pagamento de fatura é neutro', () => {
  assert.equal(effectOf('card_payment'), 'neutral');
});

test('FAT-07 marcar como paga tira das pendências e dá para desfazer', () => {
  const entries = ledger([fact('cartao', '2026-10-01', -30000n)]);
  const key = statementKey({ cardAccountId: 'cartao', competence: '2026-10' });
  const settled = buildStatement(card, '2026-10', entries, new Set([key]));
  assert.deepEqual([settled.status, settled.openCents, settled.settledManually], ['paid', 0n, true]);
  assert.equal(buildStatement(card, '2026-10', entries, new Set()).openCents, 30000n);
});

test('FAT-08 fatura inicial do detalhe', () => {
  const entries = ledger([fact('cartao', '2026-09-01', -1000n), fact('cartao', '2026-10-01', -1000n), fact('cartao', '2026-12-01', -1000n)]);
  const statements = cardStatements(card, entries, new Set([statementKey({ cardAccountId: 'cartao', competence: '2026-09' })]));
  assert.equal(defaultStatement(statements, '2026-11')?.competence, '2026-10', 'pendente mais antiga até a atual');
  assert.equal(defaultStatement(statements.filter(item => item.competence !== '2026-10'), '2026-12')?.competence, '2026-12');
});

test('CON-03 ciclo do cartão: dono corrige, mês curto usa o último dia', () => {
  const edited = { ...card, cycle: { closingDay: 31, dueDay: 10 } };
  assert.equal(currentStatementCompetence(edited, '2026-02-28'), '2026-03');
  assert.equal(buildStatement(edited, '2026-03', []).closingDate, '2026-02-28');
});

test('CON-04 limite: banco primeiro; senão estimativa com parcelas previstas', () => {
  const entries = ledger([fact('cartao', '2026-11-01', -10000n, 'LOJA 01/03', { card: { installment: { number: 1, total: 3 } } })]);
  const statements = cardStatements(card, entries);
  const purchases = groupPurchases(entries.filter(entry => entry.installment).map(entry => ({ id: entry.id, cardAccountId: entry.accountId, description: entry.description,
    amountCents: -entry.amountCents, date: entry.date, competence: entry.competence, number: entry.installment!.number, total: entry.installment!.total })));
  const projections = projectInstallments(purchases, new Map([['cartao', '2026-11']]));
  assert.deepEqual(limitUsage({ ...card, limitCents: 500000n }, statements, projections, '2026-11'), { usedCents: 30000n, source: 'estimate', freeCents: 470000n });
  assert.deepEqual(limitUsage({ ...card, limitCents: 500000n, availableCents: 400000n }, statements, projections, '2026-11'), { usedCents: 100000n, source: 'bank', freeCents: 400000n });
});
