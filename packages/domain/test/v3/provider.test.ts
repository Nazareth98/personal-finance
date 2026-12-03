import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAccount, normalizeTransaction, providerDay, type PluggyTransaction } from '../../src/v3/provider.ts';

test('IMP-01 item vai inteiro para o bruto, inclusive de cartão sem ciclo', () => {
  const transaction: PluggyTransaction = { id: 'tx-1', description: '  LOJA*X  01/03 ', amount: 120.5, date: '2026-11-20T15:04:00.000Z', type: 'DEBIT',
    category: { name: 'Shopping' }, merchant: 'Loja X', creditCardMetadata: { installmentNumber: 1, totalInstallments: 3, billId: 'bill-9' }, extra: { qualquer: 'coisa' } };
  const item = normalizeTransaction(transaction, 'credit_card')!;
  assert.deepEqual(item.payload, transaction, 'bruto inteiro, campos desconhecidos inclusive');
  assert.deepEqual(item.fact, { description: 'LOJA*X 01/03', date: '2026-11-20', amountCents: -12050n, occurredAt: '2026-11-20T15:04:00.000Z',
    providerCategory: 'Shopping', merchant: 'Loja X', billExternalId: 'bill-9', installment: { number: 1, total: 3 } });
  assert.equal(normalizeTransaction({ id: 'z', amount: 0, date: '2026-11-20' }, 'checking'), undefined, 'valor zero não vira fato');
  const credit = normalizeTransaction({ id: 'c', description: 'ESTORNO', amount: -30, date: '2026-11-21', type: 'CREDIT', creditCardMetadata: { originalTransactionId: 'tx-1' } }, 'credit_card')!;
  assert.deepEqual([credit.fact.amountCents, credit.fact.originalExternalId], [3000n, 'tx-1']);
  assert.equal(normalizeTransaction({ id: 'p', description: 'PIX', amount: -10, date: '2026-11-21' }, 'checking')?.fact.amountCents, -1000n);
});

test('CON-03 ciclo e limite do provedor na conta de cartão', () => {
  assert.equal(providerDay('2026-11-08T00:00:00Z'), 8);
  assert.equal(providerDay('15'), 15);
  assert.equal(providerDay(40), undefined);
  const card = normalizeAccount({ id: 'a', name: 'Nu Pagamentos S.A.', type: 'CREDIT', subtype: 'CREDIT_CARD',
    creditData: { balanceCloseDate: '2026-11-08', balanceDueDate: '2026-11-15', creditLimit: 5000, availableCreditLimit: 3200.5 } }, 'Banco');
  assert.deepEqual([card.name, card.kind, card.bankId, card.cycle, card.limitCents, card.availableCents], ['Nubank', 'credit_card', 212, { closingDay: 8, dueDay: 15 }, 500000n, 320050n]);
  const account = normalizeAccount({ id: 'b', name: '', type: 'BANK', subtype: 'CHECKING_ACCOUNT' }, 'Banco Conectado');
  assert.deepEqual([account.name, account.kind, account.cycle], ['Banco Conectado', 'checking', undefined]);
});
