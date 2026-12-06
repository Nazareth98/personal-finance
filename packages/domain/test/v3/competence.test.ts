import test from 'node:test';
import assert from 'node:assert/strict';
import { competences, cycleCompetence, statementDates, type CompetenceAccount, type CompetenceItem } from '../../src/v3/competence.ts';
import { groupPurchases, projectInstallments, projectedCents, purchaseDescription, type PostedInstallment } from '../../src/v3/installments.ts';

const cycle = { closingDay: 8, dueDay: 15 };
const accounts = new Map<string, CompetenceAccount>([
  ['conta', { kind: 'checking' }], ['cartao', { kind: 'credit_card', cycle }], ['semciclo', { kind: 'credit_card' }]
]);
const item = (id: string, accountId: string, date: string, extra: Partial<CompetenceItem> = {}): CompetenceItem => ({ id, accountId, date, description: 'LOJA', ...extra });
const run = (...items: CompetenceItem[]) => competences(items, accounts);

test('COMP-01 conta corrente: mês da data', () => {
  assert.deepEqual(run(item('a', 'conta', '2026-09-30')).get('a'), { competence: '2026-09', estimated: false, rule: 'COMP-01' });
});

test('COMP-02 cartão pelo ciclo', () => {
  assert.equal(cycleCompetence('2026-09-09', cycle), '2026-10', 'exemplo do catálogo: 09/09 fecha 08/10, vence 15/10');
  assert.equal(cycleCompetence('2026-09-08', cycle), '2026-09');
  assert.equal(cycleCompetence('2026-09-09', { closingDay: 25, dueDay: 5 }), '2026-10', 'vencimento antes do fechamento: mês seguinte');
  assert.equal(cycleCompetence('2026-02-28', { closingDay: 30, dueDay: 10 }), '2026-03', 'fechamento 30 em fevereiro = dia 28');
  assert.equal(run(item('a', 'cartao', '2026-09-09')).get('a')?.rule, 'COMP-02');
});

test('COMP-03 fatura do banco: vencimento oficial; sem ele, a maior competência do lote', () => {
  assert.equal(run(item('a', 'cartao', '2026-01-02', { billId: 'b', billDueDate: '2026-12-15' })).get('a')?.competence, '2026-12');
  const result = run(item('a', 'cartao', '2026-06-01', { billId: 'b' }), item('b', 'cartao', '2026-10-20', { billId: 'b' }));
  assert.equal(result.get('a')?.competence, '2026-11');
  assert.equal(result.get('a')?.rule, 'COMP-03');
});

test('COMP-04 parcelas juntas sem fatura vão cada uma ao seu mês', () => {
  const parcels = [1, 2, 3].map(number => item(`p${number}`, 'cartao', '2026-11-10', { description: `LOJA*X0${number}/03`, installment: { number, total: 3 } }));
  const result = run(...parcels);
  assert.deepEqual(['p1', 'p2', 'p3'].map(id => result.get(id)?.competence), ['2026-12', '2027-01', '2027-02']);
  assert.equal(run(item('s', 'cartao', '2026-11-10', { installment: { number: 2, total: 3 } })).get('s')?.competence, '2026-12', 'sozinha fica pela data');
});

test('COMP-05 cartão sem ciclo: mês seguinte, estimada', () => {
  assert.deepEqual(run(item('a', 'semciclo', '2026-11-20')).get('a'), { competence: '2026-12', estimated: true, rule: 'COMP-05' });
});

test('COMP-06 estorno ligado conta na competência da compra', () => {
  const result = run(item('compra', 'cartao', '2026-09-01'), item('estorno', 'cartao', '2026-11-20', { linkedToId: 'compra' }), item('solto', 'cartao', '2026-11-20'));
  assert.equal(result.get('estorno')?.competence, '2026-09');
  assert.equal(result.get('estorno')?.rule, 'COMP-06');
  assert.equal(result.get('solto')?.competence, '2026-12', 'sem compra: ciclo da própria data');
});

test('COMP-07 manual segue a conta escolhida', () => {
  assert.equal(run(item('m', 'conta', '2026-11-20')).get('m')?.competence, '2026-11');
  assert.equal(run(item('m', 'cartao', '2026-11-20')).get('m')?.competence, '2026-12');
});

test('COMP-08 uma só função para o lote inteiro', () => {
  const result = run(item('a', 'conta', '2026-01-01'), item('b', 'cartao', '2026-01-01'), item('c', 'semciclo', '2026-01-01'));
  assert.equal(result.size, 3);
  assert.ok([...result.values()].every(value => /^\d{4}-\d{2}$/.test(value.competence)));
});

test('FAT-02 datas da fatura pelo ciclo, vencimento do banco vence', () => {
  assert.deepEqual(statementDates('2026-10', cycle), { closingDate: '2026-10-08', dueDate: '2026-10-15' });
  assert.deepEqual(statementDates('2026-10', { closingDay: 25, dueDay: 5 }), { closingDate: '2026-09-25', dueDate: '2026-10-05' });
  assert.equal(statementDates('2026-10', cycle, '2026-10-16').dueDate, '2026-10-16');
});

const posted = (id: string, number: number, extra: Partial<PostedInstallment> = {}): PostedInstallment => ({
  id, cardAccountId: 'cartao', description: `LOJA*X0${number}/10`, amountCents: 10000n, date: '2026-09-05', competence: `2026-${String(8 + number).padStart(2, '0')}`,
  number, total: 10, ...extra
});

test('PAR-01 mesma compra: descrição sem NN/MM, total, data, R$ 1,00 de tolerância', () => {
  assert.equal(purchaseDescription('LOJA*X01/10'), 'loja*x');
  assert.equal(purchaseDescription('Loja X 01/10'), 'loja x');
  const purchases = groupPurchases([posted('a', 1, { amountCents: 10007n }), posted('b', 2), posted('c', 1, { date: '2026-10-20' })]);
  assert.equal(purchases.length, 2, 'outra compra igual em outra data é outra compra');
  assert.equal(purchases.find(p => p.posted.length === 2)?.posted.length, 2);
  const spaced = groupPurchases([posted('a', 1, { date: '2026-09-05' }), posted('b', 2, { date: '2026-10-06' }), posted('c', 3, { date: '2026-11-04' })]);
  assert.equal(spaced.length, 1, 'datas espaçadas mês a mês: data − (N − 1) meses, ±3 dias');
  assert.equal(spaced[0]?.date, '2026-09-05', 'com a 1ª parcela, vale a data dela');
  assert.equal(groupPurchases([posted('b', 2, { date: '2026-10-06' }), posted('c', 3, { date: '2026-11-04' })])[0]?.date, '2026-09-04', 'sem a 1ª: data − (N − 1) meses');
  assert.equal(groupPurchases([posted('a', 1), posted('b', 1)]).length, 2, 'duas parcelas 1 são duas compras');
});

test('PAR-01 sequência de faturas: banco que muda a data no meio da compra não duplica parcelas nem previstas', () => {
  // 1ª a 6ª com a data da compra; da 7ª em diante, com a data do fechamento (padrão real do Itaú); 7…10 caem em faturas seguidas.
  const mixed = [1, 2, 3, 4, 5, 6].map(number => posted(`m${number}`, number, { date: '2026-03-13', competence: `2026-${String(3 + number).padStart(2, '0')}` }))
    .concat([posted('m7', 7, { date: '2026-10-05', competence: '2026-10' }), posted('m8', 8, { date: '2026-11-06', competence: '2026-11' }),
      posted('m9', 9, { date: '2026-12-06', competence: '2026-12' }), posted('m10', 10, { date: '2027-01-06', competence: '2027-01' })]);
  const purchases = groupPurchases(mixed);
  assert.equal(purchases.length, 1);
  assert.equal(purchases[0]?.date, '2026-03-13', 'a data da compra é a da 1ª parcela');
  assert.equal(projectInstallments(purchases, new Map([['cartao', '2026-12']])).length, 0, 'todas lançadas: nenhuma prevista nem “não recebida”');
  // 1ª com a data da compra, demais no fechamento, com uma parcela que o banco não mandou (4).
  const gap = groupPurchases([posted('g1', 1, { date: '2026-05-14', competence: '2026-06' }), posted('g2', 2, { date: '2026-07-06', competence: '2026-07' }),
    posted('g3', 3, { date: '2026-08-05', competence: '2026-08' }), posted('g5', 5, { date: '2026-10-05', competence: '2026-10' })]);
  assert.equal(gap.length, 1);
  const projected = projectInstallments(gap, new Map([['cartao', '2026-11']]));
  assert.deepEqual(projected.map(item => item.number), [6, 7, 8, 9, 10], 'só depois da maior lançada');
  // Sequência que não fecha (outra compra igual um mês depois) continua separada.
  assert.equal(groupPurchases([posted('x1', 1, { date: '2026-03-13', competence: '2026-04' }), posted('y2', 2, { date: '2026-06-06', competence: '2026-06' })]).length, 2);
});

test('PAR-03 trava: prevista nunca repete parcela já lançada, mesmo com a compra partida', () => {
  // Compra partida em duas (parcela 4 lançada duas faturas depois da 3: nem data nem sequência fecham).
  const split = [posted('s1', 1, { date: '2026-03-13', competence: '2026-04' }), posted('s2', 2, { date: '2026-03-13', competence: '2026-05' }),
    posted('s3', 3, { date: '2026-03-13', competence: '2026-06' }), posted('s4', 4, { date: '2026-08-06', competence: '2026-08' })];
  const purchases = groupPurchases(split);
  assert.equal(purchases.length, 2, 'o agrupamento não fecha neste caso');
  const projected = projectInstallments(purchases, new Map([['cartao', '2026-08']]));
  assert.ok(!projected.some(item => item.number === 4), 'a 4 já lançada não volta como prevista nem como não recebida');
  assert.deepEqual(projected.map(item => item.number).sort((a, b) => a - b), [5, 6, 7, 8, 9, 10], 'cada número uma vez só, sem prevista repetida');
  assert.ok(projected.every(item => item.purchaseKey === purchases.find(p => p.posted.some(x => x.number === 4))!.key), 'fica a da parte mais adiantada');
  // Duas compras iguais em meses distantes continuam com as previstas de cada uma.
  const twice = groupPurchases([posted('a1', 1, { date: '2026-01-10', competence: '2026-02' }), posted('a2', 2, { date: '2026-01-10', competence: '2026-03' }),
    posted('a3', 3, { date: '2026-01-10', competence: '2026-04' }), posted('b1', 1, { date: '2026-06-10', competence: '2026-07' })]);
  const later = projectInstallments(twice, new Map([['cartao', '2026-07']])).filter(item => item.purchaseKey === twice.find(p => p.posted.length === 1)!.key);
  assert.deepEqual(later.map(item => item.number), [2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

const now = new Map([['cartao', '2026-11']]);

test('PAR-02 previstas: da lançada K até N, mês a mês, com o último valor', () => {
  const projections = projectInstallments(groupPurchases([posted('a', 1), posted('b', 2, { amountCents: 9999n })]), now);
  assert.equal(projections.length, 8);
  assert.deepEqual(projections[0], { purchaseKey: projections[0]!.purchaseKey, cardAccountId: 'cartao', description: 'LOJA*X', number: 3, total: 10,
    competence: '2026-11', amountCents: 9999n, status: 'projected' });
  assert.equal(projections.at(-1)?.competence, '2027-06');
});

test('PAR-03 prevista some quando a real chega, sem limpeza', () => {
  const before = projectInstallments(groupPurchases([posted('a', 1), posted('b', 2)]), now);
  const after = projectInstallments(groupPurchases([posted('a', 1), posted('b', 2), posted('c', 3)]), now);
  assert.equal(before.length - after.length, 1);
  assert.ok(!after.some(item => item.number === 3));
});

test('PAR-04 prevista de fatura passada não conta', () => {
  const projections = projectInstallments(groupPurchases([posted('a', 1)]), new Map([['cartao', '2026-12']]));
  assert.equal(projections.find(item => item.number === 2)?.status, 'missing');
  assert.equal(projections.filter(item => item.status === 'missing').length, 2);
  assert.equal(projectedCents(projections), 10000n * 7n, 'só as 7 a partir da atual contam');
});

test('PAR-05 previstas herdam a categoria mais recente', () => {
  const projections = projectInstallments(groupPurchases([
    posted('a', 1, { categoryId: 'lazer', categoryDecidedAt: '2026-09-10' }), posted('b', 2, { categoryId: 'casa', categoryDecidedAt: '2026-10-10' })
  ]), now);
  assert.ok(projections.every(item => item.categoryId === 'casa'));
});

test('PAR-06 estorno que cobre o restante cancela as previstas', () => {
  const purchases = groupPurchases([posted('a', 1), posted('b', 2)]);
  const key = purchases[0]!.key;
  assert.ok(projectInstallments(purchases, now, new Map([[key, 80000n]])).every(item => item.status === 'cancelled'));
  assert.ok(projectInstallments(purchases, now, new Map([[key, 10000n]])).every(item => item.status === 'projected'), 'estorno menor não cancela');
});
