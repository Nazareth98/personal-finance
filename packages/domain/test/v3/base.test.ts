import test from 'node:test';
import assert from 'node:assert/strict';
import { addMonthsToDate, ceilDiv, explained, median, sum } from '../../src/v3/core.ts';
import { autoMayDecide, currentDecision, proposeAuto, type Decided } from '../../src/v3/decisions.ts';
import { categoryFits, effectOf, isNeutral, natures } from '../../src/v3/natures.ts';
import {
  accountKind, bankFromAccountName, cardFundedPixSide, cardSignedCents, centsFromProvider, cleanDescription, externalKey,
  inheritedCardBank, initialAccountNature, initialCardNature, isTransferText, knownBanks, occurredAt, recognizeByBank
} from '../../src/v3/importing.ts';
import { normalizeText, textTokens } from '../../src/v3/text.ts';

test('GER-01 dinheiro em centavos, arredondamento explícito', () => {
  assert.equal(centsFromProvider(10.1), 1010n);
  assert.equal(centsFromProvider('-0,05'), -5n);
  assert.equal(centsFromProvider(0.1 + 0.2), 30n);
  assert.equal(ceilDiv(1000n, 3n), 334n);
  assert.equal(median([300n, 100n]), 200n);
  assert.equal(median([1n, 2n]), 1n, 'média de dois arredonda para baixo');
  assert.equal(median([5n, 1n, 9n]), 5n);
  assert.throws(() => centsFromProvider('1.234'));
});

test('GER-02 decisão é registro separado; o fato não muda', () => {
  const fact = Object.freeze({ id: 'f1', description: 'PIX X', amountCents: -100n });
  const history = proposeAuto<string>([], 'own_transfer', '2026-12-01T10:00:00Z', 'LIV-02');
  const corrected = [...history, { value: 'expense', author: 'owner', at: '2026-12-02T10:00:00Z' } as Decided<string>];
  assert.equal(currentDecision(corrected)?.value, 'expense');
  assert.equal(corrected.length, 2, 'o histórico guarda as duas, dá para desfazer');
  assert.deepEqual(fact, { id: 'f1', description: 'PIX X', amountCents: -100n });
});

test('GER-03 decisão do dono vence a automática, mesmo mais nova', () => {
  const owner: Decided<string> = { value: 'expense', author: 'owner', at: '2026-01-01T00:00:00Z' };
  const history = [owner, { value: 'income', author: 'auto', at: '2026-12-01T00:00:00Z' } as Decided<string>];
  assert.equal(currentDecision(history)?.value, 'expense');
  assert.equal(autoMayDecide(history), false);
  assert.deepEqual(proposeAuto([owner], 'income', '2026-12-02T00:00:00Z', 'x'), [owner], 'automática recusada');
  assert.equal(currentDecision<string>([])?.value, undefined);
});

test('GER-04 chave externa única por provedor e id', () => {
  assert.equal(externalKey('pluggy', 'abc'), 'pluggy:abc');
  assert.equal(externalKey('pluggy', 'abc'), externalKey('pluggy', 'abc'));
});

test('GER-05 neutros não somam receita nem despesa', () => {
  for (const nature of ['own_transfer', 'card_payment', 'savings_contribution', 'savings_withdrawal', 'adjustment'] as const) assert.ok(isNeutral(nature));
  assert.ok(!isNeutral('expense'));
});

test('GER-07 número com composição: valor é a soma das partes', () => {
  const value = explained([{ label: 'Aluguel', cents: 150000n, origin: 'fixed', rule: 'FIX-04' }, { label: 'Meta', cents: 5000n, origin: 'budget', rule: 'PLA-04' }]);
  assert.equal(value.cents, 155000n);
  assert.equal(value.parts.length, 2);
  assert.equal(sum([]), 0n);
});

test('LIV-01 naturezas e efeito; categoria precisa combinar', () => {
  assert.ok(natures.includes('reimbursement'));
  assert.equal(effectOf('income'), 'income');
  for (const nature of ['expense', 'refund', 'reimbursement'] as const) assert.equal(effectOf(nature), 'expense');
  assert.equal(effectOf('own_transfer'), 'neutral');
  assert.ok(categoryFits('expense', 'refund'));
  assert.ok(!categoryFits('income', 'expense'));
});

test('CON-01 tipo da conta pelo tipo do provedor', () => {
  assert.equal(accountKind('CREDIT', 'CREDIT_CARD'), 'credit_card');
  assert.equal(accountKind('BANK', 'SAVINGS_ACCOUNT'), 'savings');
  assert.equal(accountKind('INVESTMENT', null), 'investment');
  assert.equal(accountKind('BANK', 'CHECKING_ACCOUNT'), 'checking');
});

test('CON-02 banco pelo nome da conta, sem chute; cartão herda do pagador', () => {
  assert.equal(bankFromAccountName('LATAM PASS ITAU VISA GOLD')?.name, 'Itaú');
  assert.equal(bankFromAccountName('Nu Pagamentos S.A. - Instituição de Pagamento')?.name, 'Nubank');
  assert.equal(bankFromAccountName('Cartão gold'), undefined);
  assert.equal(bankFromAccountName('Itaú e Bradesco'), undefined, 'dois bancos possíveis → nenhum');
  const nubank = knownBanks.find(bank => bank.name === 'Nubank');
  assert.equal(inheritedCardBank(undefined, [undefined, nubank])?.name, 'Nubank');
});

test('IMP-02 descrição limpa', () => {
  assert.equal(cleanDescription('  PIX   RECEBIDO  '), 'PIX RECEBIDO');
  assert.equal(cleanDescription(''), 'Lançamento importado');
  assert.equal(cleanDescription('x'.repeat(200)).length, 120);
});

test('IMP-03 natureza inicial em conta', () => {
  assert.equal(initialAccountNature({ description: 'PAGAMENTO DE FATURA', amountCents: -100n }), 'card_payment');
  assert.equal(initialAccountNature({ description: 'Valor recebido de investimentos', amountCents: 100n }), 'savings_withdrawal');
  assert.equal(initialAccountNature({ description: 'RESGATE CDB', amountCents: 100n }), 'savings_withdrawal');
  assert.equal(initialAccountNature({ description: 'APLICACAO RDB', amountCents: -100n }), 'savings_contribution');
  assert.equal(initialAccountNature({ description: 'MERCADO', amountCents: -100n }), 'expense');
  assert.equal(initialAccountNature({ description: 'VENDA', amountCents: 100n }), 'income');
});

test('IMP-04 “transferência” do provedor não vira transferência própria', () => {
  assert.equal(initialAccountNature({ description: 'PIX ENVIADO FULANO', providerCategory: 'Transfer', amountCents: -100n }), 'expense');
  assert.equal(initialAccountNature({ description: 'PIX RECEBIDO', providerCategory: 'Transferência', amountCents: 100n }), 'income');
});

test('IMP-05 natureza inicial no cartão', () => {
  assert.equal(initialCardNature({ description: 'TOTAL DA FATURA ANTERIOR', amountCents: 500n }), 'adjustment');
  assert.equal(initialCardNature({ description: 'PGTO BOLETO 123', amountCents: -500n, providerType: 'CREDIT' }), 'adjustment');
  assert.equal(initialCardNature({ description: 'PAG*LOJA', amountCents: -500n, providerType: 'CREDIT' }), 'refund');
  assert.equal(initialCardNature({ description: 'AUT. PGTO. BOLETO REGISTRADO', amountCents: -25053n, providerType: 'CREDIT' }), 'adjustment', 'Caixa: autorização do pagamento do boleto da fatura');
  assert.equal(initialCardNature({ description: 'AUTO POSTO CENTRAL', amountCents: -500n, providerType: 'CREDIT' }), 'refund', 'aut sozinho não é pagamento');
  assert.equal(initialCardNature({ description: 'LOJA', amountCents: 500n, providerType: 'DEBIT' }), 'expense');
  assert.equal(cardSignedCents({ amountCents: 500n }, 'expense'), -500n);
  assert.equal(cardSignedCents({ amountCents: -500n }, 'refund'), 500n);
});

test('IMP-06 reconhecedores por banco', () => {
  assert.deepEqual(recognizeByBank({ description: 'PAGTO SALARIO', amountCents: 100n, bankId: 201 })?.categoryId, 'salary');
  assert.equal(recognizeByBank({ description: 'PAGTO SALARIO', amountCents: 100n, bankId: 212 }), undefined, 'só no banco reconhecido');
  assert.equal(cardFundedPixSide('PIX ENVIADO COM CARTAO 1234'), 'out');
  assert.equal(cardFundedPixSide('Valor adicionado na conta por cartão de crédito'), 'in');
  assert.ok(isTransferText('Transferência recebida | NOME'));
  assert.ok(!isTransferText('Transfernet'));
});

test('IMP-07 hora só quando o provedor manda', () => {
  assert.equal(occurredAt('2026-11-22T17:32:00.000Z'), '2026-11-22T17:32:00.000Z');
  assert.equal(occurredAt('2026-11-22'), undefined);
});

test('CLA-01 normalização e tokens', () => {
  assert.equal(normalizeText('Pão de Açúcar 12345 - SP'), 'pao de acucar sp');
  assert.deepEqual(textTokens('Pão de Açúcar de SP'), ['pao', 'acucar', 'sp']);
  assert.equal(addMonthsToDate('2026-01-31', 1), '2026-02-28');
});
