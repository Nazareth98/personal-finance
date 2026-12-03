import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, confirmationPlan, exportRules, learnAlias, type ClassificationRule } from '../../src/v3/classification.ts';
import { activeIn, earlierSimilar, expectedValue, fixedItemFrom, fixedStatus, probableFixed, type FixedItem } from '../../src/v3/fixed.ts';
import { buildLedger, type Entry, type FactDecisions } from '../../src/v3/ledger.ts';
import { receivableTotal, receivables, settleReimbursements, suggestReimbursements } from '../../src/v3/reimbursement.ts';
import { inReviewPeriod, pendingCount, pendingReason, reviewable, reviewQueue, validReviewStart } from '../../src/v3/review.ts';
import { boxBalance, linkProblem, plannedContributions, projectBox, type SavingsBox } from '../../src/v3/savings.ts';
import { accounts, auto, categories, category, fact, nature, owner } from './fixtures.ts';

const ledger = (facts: ReturnType<typeof fact>[], decisions = new Map<string, FactDecisions>()) => buildLedger({ accounts, facts, decisions, categories });
const rule = (id: string, categoryId: string, kind: ClassificationRule['kind'], value: string, weight: number): ClassificationRule => ({ id, categoryId, kind, value, weightBasisPoints: weight });
const candidate = { description: 'SUPERMERCADO BOM PRECO 1234', accountId: 'corrente', nature: 'expense' as const };

test('CLA-02 pontuação: ≥ 90% automática, 70–89% sugerida, empate sem categoria', () => {
  assert.equal(classify(candidate, [rule('a', 'mercado', 'alias', 'supermercado bom preco', 9000)]).status, 'automatic');
  const suggested = classify(candidate, [rule('a', 'mercado', 'token', 'supermercado', 5000), rule('b', 'mercado', 'nature', 'expense', 2500)]);
  assert.deepEqual([suggested.status, suggested.categoryId, suggested.confidenceBasisPoints], ['suggested', 'mercado', 7500]);
  assert.equal(classify(candidate, [rule('a', 'mercado', 'token', 'supermercado', 6000)]).status, 'uncategorized');
  assert.equal(classify(candidate, [rule('a', 'mercado', 'token', 'bom', 9500), rule('b', 'casa', 'token', 'preco', 9500)]).status, 'uncategorized', 'empate');
  assert.equal(classify(candidate, [rule('a', 'mercado', 'token', 'bom', 6000), rule('b', 'mercado', 'token', 'preco', 6000)]).confidenceBasisPoints, 10000, 'máx. 100%');
});

test('CLA-03 confirmar ensina um alias de 90% e passa a automática aos iguais abertos', () => {
  const rules = learnAlias([rule('old', 'casa', 'alias', 'Supermercado Bom Preço', 9000)], 'SUPERMERCADO BOM PRECO 5678', 'mercado', 'new');
  assert.deepEqual(rules, [{ id: 'new', categoryId: 'mercado', kind: 'alias', value: 'supermercado bom preco', weightBasisPoints: 9000, origin: 'feedback' }]);
  assert.equal(classify(candidate, rules).categoryId, 'mercado');
  const facts = [fact('corrente', '2026-11-01', -100n, 'MERCADO X', { id: 'a' }), fact('corrente', '2026-11-02', -200n, 'MERCADO X', { id: 'b' }),
    fact('corrente', '2026-11-03', -300n, 'MERCADO X', { id: 'c' })];
  const entries = ledger(facts, new Map([['c', category('casa')]]));
  assert.deepEqual(confirmationPlan(entries, entries[0]!, 'mercado', 'onlyThis'), { confirm: ['a'], automatic: ['b'] });
});

test('CLA-04 “este e os iguais”: confirma todos; confirmados em outra categoria só se marcar', () => {
  const facts = [fact('corrente', '2026-11-01', -100n, 'MERCADO X', { id: 'a' }), fact('corrente', '2026-11-02', -200n, 'Mercado  x', { id: 'b' }),
    fact('corrente', '2026-11-03', -300n, 'MERCADO X', { id: 'c' }), fact('corrente', '2026-11-03', 300n, 'MERCADO X', { id: 'receita' })];
  const entries = ledger(facts, new Map([['c', category('casa')]]));
  assert.deepEqual(confirmationPlan(entries, entries[0]!, 'mercado', 'allSimilar').confirm, ['a', 'b']);
  assert.deepEqual(confirmationPlan(entries, entries[0]!, 'mercado', 'allSimilar', true).confirm, ['a', 'b', 'c']);
});

test('CLA-06 explicação reproduzível e regras exportáveis', () => {
  const result = classify(candidate, [rule('a', 'mercado', 'alias', 'supermercado bom preco', 9000)]);
  assert.deepEqual(result.explanation, { normalizedDescription: 'supermercado bom preco', evidence: [{ ruleId: 'a', kind: 'alias', value: 'supermercado bom preco', weightBasisPoints: 9000 }], version: 'rules-v3' });
  const exported = JSON.parse(exportRules([rule('a', 'mercado', 'alias', 'x', 9000)]));
  assert.deepEqual(exported.rules, [{ categoryId: 'mercado', kind: 'alias', value: 'x', weightBasisPoints: 9000, origin: 'manual' }]);
});

test('REV-01 entram importados, sem estornos, ajustes e manuais', () => {
  const entries = ledger([fact('corrente', '2026-11-01', -100n, 'A'), fact('cartao', '2026-11-01', 100n, 'ESTORNO'), fact('cartao', '2026-11-01', 100n, 'TOTAL DA FATURA ANTERIOR'),
    fact('corrente', '2026-11-01', -100n, 'Manual', { source: 'manual' })]);
  assert.equal(reviewable(entries).length, 1);
});

test('REV-02 pendente: vínculo antes de categoria', () => {
  const facts = [fact('corrente', '2026-11-01', -100n, 'PAGAMENTO DE FATURA', { id: 'pag' }), fact('corrente', '2026-11-02', -100n, 'MERCADO', { id: 'm' }),
    fact('corrente', '2026-11-03', -100n, 'APLICACAO CDB', { id: 'cdb' }), fact('corrente', '2026-11-04', -100n, 'MERCADO', { id: 'ok' }),
    fact('corrente', '2026-11-05', -100n, 'MERCADO', { id: 'sug' })];
  const entries = ledger(facts, new Map([['ok', category('mercado')], ['sug', category('mercado', 'auto', 8000)]]));
  const reasons = Object.fromEntries(entries.map(entry => [entry.factId, pendingReason(entry)]));
  assert.deepEqual(reasons, { pag: 'link', m: 'category', cdb: 'link', ok: undefined, sug: 'category' });
  assert.deepEqual(reviewQueue(entries, []).map(item => item.entry.factId), ['cdb', 'pag', 'sug', 'm']);
});

test('REV-03 sugestões aparecem na fila sem deixar o lançamento pendente', () => {
  const entries = ledger([fact('corrente', '2026-11-04', -100n, 'ALUGUEL', { id: 'a' })], new Map([['a', category('casa')]]));
  const queue = reviewQueue(entries, [{ kind: 'fixed', factId: 'a', fixedItemId: 'f', outOfRange: false }]);
  assert.equal(queue.length, 1);
  assert.equal(queue[0]?.reason, undefined);
  assert.equal(pendingCount(queue), 0);
});

test('REV-04 período: conta pela data, cartão pela fatura; data futura recusada', () => {
  const [account, card] = ledger([fact('corrente', '2026-10-30', -100n), fact('cartao', '2026-10-30', -100n)]);
  assert.equal(inReviewPeriod(account!, { startDate: '2026-11-01' }), false);
  assert.equal(inReviewPeriod(card!, { startDate: '2026-11-01' }), true, 'compra de 30/10 cai na fatura de novembro');
  assert.equal(validReviewStart('2026-12-31', '2026-12-03'), false);
  assert.equal(validReviewStart(null, '2026-12-03'), true);
});

const aluguel = (id: string, date: string, cents: bigint, who: 'owner' | 'auto' = 'owner') =>
  [fact('corrente', date, -cents, 'ALUGUEL APTO', { id }), { fixed: [who === 'owner' ? owner({ fixedItemId: 'fx' }) : auto({ fixedItemId: 'fx' })] }] as const;
function fixedLedger(rows: (readonly [ReturnType<typeof fact>, FactDecisions])[], extra: ReturnType<typeof fact>[] = []): Entry[] {
  return ledger([...rows.map(([item]) => item), ...extra], new Map(rows.map(([item, decision]) => [item.id, decision])));
}
const item: FixedItem = { id: 'fx', name: 'Aluguel', nature: 'expense', matchKey: 'aluguel apto' };

test('FIX-01 fixo nasce de um lançamento, nome tirado da descrição', () => {
  const [entry] = ledger([fact('corrente', '2026-11-05', -150000n, 'ALUGUEL APTO 1234')], new Map());
  assert.deepEqual(fixedItemFrom(entry!, 'novo'), { id: 'novo', name: 'Aluguel Apto', nature: 'expense', matchKey: 'aluguel apto' });
});

test('FIX-02 oferece os iguais anteriores sem fixo', () => {
  const entries = ledger([fact('corrente', '2026-09-05', -1n, 'ALUGUEL APTO', { id: 'a' }), fact('corrente', '2026-10-05', -1n, 'ALUGUEL APTO', { id: 'b' }),
    fact('corrente', '2026-11-05', -1n, 'ALUGUEL APTO', { id: 'c' }), fact('corrente', '2026-10-05', 1n, 'ALUGUEL APTO', { id: 'receita' })]);
  assert.deepEqual(earlierSimilar(entries, item, entries.find(entry => entry.factId === 'c')!).map(entry => entry.factId), ['b', 'a']);
});

test('FIX-03 provável fixo: sugestão, destacada fora da faixa habitual', () => {
  const entries = fixedLedger([aluguel('s', '2026-08-05', 100000n), aluguel('o', '2026-09-05', 100000n), aluguel('n', '2026-10-05', 100000n)],
    [fact('corrente', '2026-11-05', -100000n, 'ALUGUEL APTO', { id: 'normal' }), fact('corrente', '2026-11-06', -200000n, 'ALUGUEL APTO', { id: 'alto' })]);
  assert.deepEqual(probableFixed(entries, [item], '2026-11'), [{ factId: 'normal', fixedItemId: 'fx', outOfRange: false }, { factId: 'alto', fixedItemId: 'fx', outOfRange: true }]);
  const suggested = fixedLedger([aluguel('x', '2026-11-05', 100000n, 'auto')]);
  assert.equal(suggested[0]?.fixedState, 'suggested');
});

test('FIX-04 valor previsto: manual > mediana de 3 meses completos > último mês', () => {
  const entries = fixedLedger([aluguel('a', '2026-07-05', 999n), aluguel('b', '2026-08-05', 100n), aluguel('c', '2026-09-05', 300n), aluguel('d', '2026-10-05', 200n)]);
  assert.deepEqual([expectedValue(item, entries, '2026-12', '2026-11').cents, expectedValue(item, entries, '2026-12', '2026-11').basis], [200n, 'median']);
  assert.equal(expectedValue({ ...item, expectedCents: 5000n }, entries, '2026-12', '2026-11').cents, 5000n);
  assert.equal(expectedValue(item, fixedLedger([aluguel('a', '2026-09-05', 100n), aluguel('b', '2026-10-05', 301n)]), '2026-11', '2026-11').cents, 200n, 'com 2, média para baixo');
  const onlyCurrent = expectedValue(item, fixedLedger([aluguel('a', '2026-11-05', 700n)]), '2026-12', '2026-11');
  assert.deepEqual([onlyCurrent.cents, onlyCurrent.basis], [700n, 'last']);
  assert.deepEqual(expectedValue(item, entries, '2026-09', '2026-11').cents, 300n, 'mês passado: o que caiu');
  assert.equal(expectedValue(item, [], '2026-12', '2026-11').cents, undefined, 'GER-06: sem valor, não zero');
  assert.equal(expectedValue(item, entries, '2026-12', '2026-11').part?.rule, 'FIX-04:median');
});

test('FIX-05 mês em curso não é base enquanto não completa', () => {
  const entries = fixedLedger([aluguel('a', '2026-10-05', 100n), aluguel('b', '2026-11-05', 900n)]);
  assert.equal(expectedValue(item, entries, '2026-11', '2026-11').cents, 100n);
  assert.equal(expectedValue(item, entries, '2026-12', '2026-12').cents, 500n, 'completo, entra na mediana');
});

test('FIX-06 situação: feito, parcial, atrasado, pendente', () => {
  const entries = fixedLedger([aluguel('a', '2026-10-05', 100n), aluguel('a2', '2026-10-20', 100n), aluguel('b', '2026-11-05', 100n)]);
  assert.equal(fixedStatus(item, entries, '2026-11', '2026-11-10'), 'partial');
  assert.equal(fixedStatus(item, entries, '2026-10', '2026-11-10'), 'done');
  assert.equal(fixedStatus(item, entries, '2026-12', '2026-12-07'), 'pending');
  assert.equal(fixedStatus(item, entries, '2026-12', '2026-12-09'), 'late', 'dia habitual 5 + 3');
  assert.equal(fixedStatus(item, [], '2026-12', '2026-12-30'), 'pending');
});

test('FIX-07 fixo no cartão conta na fatura e o mês anterior não fica atrasado', () => {
  const entries = ledger([fact('cartao', '2026-11-20', -5000n, 'STREAMING', { id: 's' })], new Map([['s', { fixed: [owner({ fixedItemId: 'st' })] }]]));
  assert.equal(entries[0]?.competence, '2026-12');
  assert.equal(fixedStatus({ id: 'st', name: 'Streaming', nature: 'expense', matchKey: 'streaming' }, entries, '2026-11', '2026-11-25'), 'done');
});

test('FIX-09 encerrado sai das competências seguintes', () => {
  const ended = { ...item, endedAt: '2026-11-15' };
  assert.equal(activeIn(ended, '2026-11'), true);
  assert.equal(activeIn(ended, '2026-12'), false);
});

test('REE-01 reembolso abate a despesa, não é receita', () => {
  const entries = ledger([fact('corrente', '2026-11-01', -10000n, 'JANTAR', { id: 'd' }), fact('corrente', '2026-11-10', 5000n, 'PIX RECEBIDO', { id: 'r' })],
    new Map([['d', category('lazer')], ['r', nature({ nature: 'reimbursement', linkedToFactId: 'd' })]]));
  const reimbursement = entries.find(entry => entry.factId === 'r')!;
  assert.deepEqual([reimbursement.effect, reimbursement.categoryId], ['expense', 'lazer']);
});

test('REE-02 abatimento na competência da despesa', () => {
  const entries = ledger([fact('corrente', '2026-09-01', -10000n, 'JANTAR', { id: 'd' }), fact('corrente', '2026-11-10', 5000n, 'PIX', { id: 'r' })],
    new Map([['r', nature({ nature: 'reimbursement', linkedToFactId: 'd' })]]));
  assert.equal(entries.find(entry => entry.factId === 'r')?.competence, '2026-09');
});

test('REE-03 a receber: esperado − recebido; previsto não abate', () => {
  const facts = [fact('corrente', '2026-11-01', -10000n, 'JANTAR', { id: 'd' }), fact('corrente', '2026-11-10', 2000n, 'PIX', { id: 'r' })];
  const decisions = new Map<string, FactDecisions>([['d', { receivable: [owner({ basisPoints: 5000 })] }], ['r', nature({ nature: 'reimbursement', linkedToFactId: 'd' })]]);
  const items = receivables(ledger(facts, decisions), decisions);
  assert.deepEqual(items, [{ expenseFactId: 'd', competence: '2026-11', expectedCents: 5000n, receivedCents: 2000n, pendingCents: 3000n }]);
  assert.equal(receivableTotal(items), 3000n);
});

test('REE-04 vários recebimentos somam; o excedente vira receita', () => {
  const facts = [fact('corrente', '2026-11-01', -10000n, 'JANTAR', { id: 'd' }), fact('corrente', '2026-11-10', 6000n, 'PIX A', { id: 'a' }), fact('corrente', '2026-11-12', 6000n, 'PIX B', { id: 'b' })];
  const decisions = new Map<string, FactDecisions>([['a', nature({ nature: 'reimbursement', linkedToFactId: 'd' })], ['b', nature({ nature: 'reimbursement', linkedToFactId: 'd' })]]);
  const settled = settleReimbursements(ledger(facts, decisions));
  assert.deepEqual(settled.filter(entry => entry.factId !== 'd').map(entry => [entry.id, entry.nature, entry.amountCents]),
    [['a', 'reimbursement', 6000n], ['b', 'reimbursement', 4000n], ['b:excess', 'income', 2000n]]);
});

test('REE-05 sugere o recebimento que bate com o a receber em 60 dias', () => {
  const facts = [fact('corrente', '2026-11-01', -10000n, 'JANTAR', { id: 'd' }), fact('corrente', '2026-11-20', 5050n, 'PIX RECEBIDO', { id: 'r' }),
    fact('corrente', '2027-02-01', 5000n, 'PIX TARDE', { id: 'late' })];
  const decisions = new Map<string, FactDecisions>([['d', { receivable: [owner({ cents: 5000n })] }]]);
  const entries = ledger(facts, decisions);
  assert.deepEqual(suggestReimbursements(entries, receivables(entries, decisions)), [{ factId: 'r', expenseFactId: 'd' }]);
});

const box: SavingsBox = { id: 'cx', name: 'Viagem', openingBalanceCents: 10000n, targetCents: 100000n, targetDate: '2027-05-20' };
const boxEntries = () => ledger([fact('corrente', '2026-10-01', -20000n, 'APLICACAO CDB', { id: 'ap' }), fact('corrente', '2026-11-01', 5000n, 'RESGATE CDB', { id: 'rs' })],
  new Map([['ap', nature({ nature: 'savings_contribution', savingsBoxId: 'cx' })], ['rs', nature({ nature: 'savings_withdrawal', savingsBoxId: 'cx' })]]));

test('CAI-01 saldo pelos vínculos; resgate que deixaria negativo é recusado', () => {
  const entries = boxEntries();
  assert.equal(boxBalance(box, entries), 25000n);
  const [big] = ledger([fact('corrente', '2026-11-05', 30000n, 'RESGATE CDB', { id: 'big' })], new Map([['big', nature({ nature: 'savings_withdrawal' })]]));
  assert.match(linkProblem(box, entries, big!) ?? '', /negativo/);
});

test('CAI-02 aporte sem caixinha identificada fica para você escolher', () => {
  const [entry] = ledger([fact('corrente', '2026-11-01', -100n, 'APLICACAO RDB')]);
  assert.deepEqual([entry?.nature, entry?.link.savingsBoxId, pendingReason(entry!)], ['savings_contribution', undefined, 'link']);
});

test('CAI-03 aporte definido: chega ou faltariam R$ X', () => {
  const entries = boxEntries();
  assert.deepEqual(projectBox(box, entries, '2026-12-03'), { balanceCents: 25000n, months: 6, neededMonthlyCents: 12500n });
  const short = projectBox({ ...box, monthlyContributionCents: 10000n }, entries, '2026-12-03');
  assert.deepEqual([short.projectedCents, short.reaches, short.shortfallCents], [85000n, false, 15000n]);
  assert.equal(projectBox({ ...box, monthlyContributionCents: 12500n }, entries, '2026-12-03').reaches, true);
});

test('CAI-04 o plano usa o aporte definido até a data-alvo', () => {
  const boxes = [{ ...box, monthlyContributionCents: 10000n }, { id: 'sem', name: 'Sem aporte', openingBalanceCents: 0n }];
  assert.equal(plannedContributions(boxes, '2027-05'), 10000n);
  assert.equal(plannedContributions(boxes, '2027-06'), 0n);
});
