import test from 'node:test';
import assert from 'node:assert/strict';
import {
  accountBalance, buildLedger, manualDuplicateSuggestions, natureDecisionProblem, proposeCardFundedPix, proposeOwnTransfers, proposeRefundLinks, withProposals,
  type FactDecisions
} from '../../src/v3/ledger.ts';
import { accounts, categories, category, fact, nature, owner } from './fixtures.ts';

const ledger = (facts: ReturnType<typeof fact>[], decisions = new Map<string, FactDecisions>()) => buildLedger({ accounts, facts, decisions, categories });
const at = '2026-12-02T00:00:00Z';

test('LIV-02 transferência própria: par entre contas próprias; com nome do titular e sem par, aguarda', () => {
  const sent = fact('corrente', '2026-11-10', -50000n, 'PIX ENVIADO');
  const received = fact('outra', '2026-11-11', 50000n, 'Transferência recebida | MARIA SILVA');
  // V3-012: mesmo valor e datas próximas, mas sem o nome do titular: são duas pessoas, não um par.
  const toFriend = fact('corrente', '2026-11-20', -5000n, 'PIX ENVIADO JOSE PEREIRA');
  const fromOther = fact('outra', '2026-11-21', 5000n, 'Transferência recebida | ANA COSTA');
  const truncated = fact('outra', '2026-11-13', 7000n, 'Transferência recebida | MARIA DA SIL');
  const lonely = fact('corrente', '2026-11-12', -7000n, 'PIX ENVIADO MARIA SOUZA SILVA');
  const lastNameOnly = fact('corrente', '2026-11-12', -8000n, 'PIX ENVIADO JOAO SILVA');
  const card = fact('cartao', '2026-11-10', 50000n, 'PIX CARTAO');
  const proposals = proposeOwnTransfers({ accounts, facts: [sent, received, lonely, lastNameOnly, card], decisions: new Map(), holderName: 'Maria Silva' });
  assert.deepEqual(proposals.find(item => item.factId === sent.id)?.value, { nature: 'own_transfer', counterpartFactId: received.id });
  assert.deepEqual(proposals.find(item => item.factId === lonely.id)?.value, { nature: 'own_transfer', awaitingCounterpart: true });
  assert.equal(proposals.find(item => item.factId === lastNameOnly.id), undefined, 'só o sobrenome não basta');
  const strangers = proposeOwnTransfers({ accounts, facts: [toFriend, fromOther], decisions: new Map(), holderName: 'Maria Silva' });
  assert.equal(strangers.length, 0, 'proximidade de valor não é evidência');
  const cut = proposeOwnTransfers({ accounts, facts: [truncated], decisions: new Map(), holderName: 'Maria da Silva Souza' });
  assert.equal(cut.length, 0, 'nome cortado sem sobrenome completo não basta');
  const partial = proposeOwnTransfers({ accounts, facts: [fact('outra', '2026-11-14', 7000n, 'Transferência enviada pelo Pix|MARIA DA SILVA ')], decisions: new Map(), holderName: 'Maria da Silva Souza' });
  assert.equal(partial.length, 1, 'nome e um sobrenome bastam (o banco corta a descrição)');
  const owned = proposeOwnTransfers({ accounts, facts: [sent, received], decisions: new Map([[sent.id, nature({ nature: 'expense' })]]) });
  assert.equal(owned.length, 0, 'nunca sobre decisão do dono');
  const entries = ledger([sent, received], withProposals(new Map(), proposals, at));
  assert.ok(entries.every(entry => entry.effect === 'neutral'));
});

test('LIV-03 transferência manual exige o outro lado ou conta fora do app', () => {
  assert.match(natureDecisionProblem({ nature: 'own_transfer' }) ?? '', /outro lado/);
  assert.equal(natureDecisionProblem({ nature: 'own_transfer', outsideApp: true }), undefined);
  assert.equal(natureDecisionProblem({ nature: 'own_transfer', counterpartFactId: 'x' }), undefined);
});

test('LIV-04 Pix pago com cartão para terceiro: os dois lados na conta são neutros, o gasto é a cobrança', () => {
  const out = fact('corrente', '2026-11-10', -10000n, 'PIX ENVIADO COM CARTAO');
  const credit = fact('corrente', '2026-11-10', 10000n, 'CREDITO LIBERADO PARA PIX GOLD');
  const charge = fact('cartao', '2026-11-10', -10500n, 'PIX CREDITO');
  const proposals = proposeCardFundedPix({ accounts, facts: [out, credit, charge], decisions: new Map() }, 'juros');
  assert.deepEqual(proposals.map(item => [item.factId, item.value.nature]).sort(), [[credit.id, 'adjustment'], [out.id, 'adjustment']].sort());
  const entries = ledger([out, credit, charge], withProposals(new Map(), proposals, at));
  assert.equal(entries.find(entry => entry.factId === charge.id)?.effect, 'expense');
});

test('LIV-05 Pix no crédito para si mesmo: cobrança vira transferência e o resto é juros (decisão de divisão)', () => {
  const credit = fact('corrente', '2026-11-10', 10000n, 'Valor adicionado na conta por cartão de crédito');
  const out = fact('corrente', '2026-11-10', -10000n, 'Transferência enviada | MARIA SILVA');
  const arrival = fact('outra', '2026-11-11', 10000n, 'PIX RECEBIDO');
  const charge = fact('cartao', '2026-11-10', -11200n, 'PIX CREDITO');
  const proposals = proposeCardFundedPix({ accounts, facts: [credit, out, arrival, charge], decisions: new Map(), holderName: 'Maria Silva' }, 'juros');
  const entries = ledger([credit, out, arrival, charge], withProposals(new Map(), proposals, at));
  const parts = entries.filter(entry => entry.factId === charge.id);
  assert.deepEqual(parts.map(entry => [entry.nature, entry.amountCents, entry.categoryId]), [['own_transfer', -10000n, undefined], ['expense', -1200n, 'juros']]);
  assert.ok(entries.filter(entry => entry.factId !== charge.id).every(entry => entry.effect === 'neutral'));
  const tooExpensive = fact('cartao', '2026-11-10', -16000n, 'PIX CREDITO');
  const none = proposeCardFundedPix({ accounts, facts: [credit, out, arrival, tooExpensive], decisions: new Map(), holderName: 'Maria Silva' }, 'juros');
  assert.ok(!none.some(item => item.factId === tooExpensive.id), 'acima de 150% não é a cobrança');
  const third = fact('corrente', '2026-11-10', -10000n, 'Transferência enviada | JOSE PEREIRA');
  const strangerIn = fact('outra', '2026-11-11', 10000n, 'PIX RECEBIDO ANA COSTA');
  const other = proposeCardFundedPix({ accounts, facts: [credit, third, strangerIn, charge], decisions: new Map(), holderName: 'Maria Silva' }, 'juros');
  assert.ok(!other.some(item => item.factId === strangerIn.id || item.factId === charge.id), 'entrada de outra pessoa com o mesmo valor não prova que é para si');
  const namedCharge = fact('cartao', '2026-11-10', -11200n, 'MARIA SILVA');
  const viaCharge = proposeCardFundedPix({ accounts, facts: [credit, fact('corrente', '2026-11-10', -10000n, 'PIX ENVIADO'), arrival, namedCharge], decisions: new Map(), holderName: 'Maria Silva' }, 'juros');
  assert.equal(viaCharge.find(item => item.factId === namedCharge.id)?.value.nature, 'own_transfer', 'nome do titular na cobrança do cartão também prova');
});

test('LIV-06 estorno com compra original fica ligado e herda a categoria', () => {
  const purchase = fact('cartao', '2026-09-01', -5000n, 'LOJA');
  const refund = fact('cartao', '2026-11-20', 5000n, 'ESTORNO LOJA', { card: { originalFactId: purchase.id } });
  const proposals = proposeRefundLinks({ accounts, facts: [purchase, refund], decisions: new Map() });
  assert.deepEqual(proposals[0]?.value, { nature: 'refund', linkedToFactId: purchase.id });
  const decisions = withProposals(new Map([[purchase.id, category('lazer')]]), proposals, at);
  const entry = ledger([purchase, refund], decisions).find(item => item.factId === refund.id)!;
  assert.equal(entry.categoryId, 'lazer');
  assert.equal(entry.competence, '2026-09', 'COMP-06');
  assert.equal(entry.statementCompetence, '2026-12', 'na fatura, aparece na atual');
});

test('LIV-07 ajuste é lançamento separado, ligado, que conta como o original; o importado não muda', () => {
  const imported = fact('corrente', '2026-11-10', -5000n, 'TARIFA');
  const adjustment = fact('corrente', '2026-11-10', -500n, 'Ajuste: TARIFA', { source: 'manual' });
  const decisions = new Map([[imported.id, category('mercado')],
    [adjustment.id, { ...nature({ nature: 'expense', linkedToFactId: imported.id }), ...category('mercado') }]]);
  const entries = ledger([imported, adjustment], decisions);
  assert.equal(entries.find(entry => entry.factId === imported.id)?.amountCents, -5000n);
  const adjusted = entries.find(entry => entry.factId === adjustment.id)!;
  assert.deepEqual([adjusted.effect, adjusted.categoryId, adjusted.competence, adjusted.link.linkedToFactId], ['expense', 'mercado', '2026-11', imported.id]);
});

test('LIV-08 manual parecido com importado: pergunta; confirmado, o manual sai e passa as decisões', () => {
  const manual = fact('corrente', '2026-11-10', -3000n, 'Padaria', { source: 'manual' });
  const imported = fact('corrente', '2026-11-12', -3050n, 'PADARIA X');
  const far = fact('corrente', '2026-11-20', -3000n, 'OUTRA');
  assert.deepEqual(manualDuplicateSuggestions({ facts: [manual, imported, far], decisions: new Map() }), [{ importedFactId: imported.id, manualFactId: manual.id }]);
  const decisions = new Map<string, FactDecisions>([[manual.id, category('mercado')], [imported.id, { sameAs: [owner({ manualFactId: manual.id })] }]]);
  const entries = ledger([manual, imported], decisions);
  assert.deepEqual(entries.map(entry => [entry.factId, entry.categoryId]), [[imported.id, 'mercado']]);
  assert.deepEqual(manualDuplicateSuggestions({ facts: [manual, imported], decisions }), []);
});

test('CON-05 saldo da conta = inicial + todos os fatos, neutros inclusive', () => {
  const facts = [fact('corrente', '2026-11-01', -2000n, 'PIX ENVIADO'), fact('corrente', '2026-11-02', 500n), fact('outra', '2026-11-02', 900n)];
  assert.equal(accountBalance(accounts[0]!, facts), 98500n);
});

test('CLA-05 categoria incompatível com o efeito é descartada', () => {
  const income = fact('corrente', '2026-11-05', 100000n, 'VENDA');
  const [entry] = ledger([income], new Map([[income.id, category('mercado', 'auto', 9500)]]));
  assert.equal(entry?.categoryState, 'none');
});
