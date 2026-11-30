import assert from 'node:assert/strict';
import test from 'node:test';
import type { Category, TransactionContract } from '@personal-finance/domain';
import { categoryComposition } from './category-composition.ts';

const tx = (id: string, competence: string, amountCents: bigint, categoryId?: string, description = id): TransactionContract => ({
  id, accountId: 'a', description, amountCents, ...(categoryId ? { categoryId } : {}),
  nature: amountCents < 0n ? 'expense' : 'income', reporting: amountCents < 0n ? 'expense' : 'income',
  source: 'pluggy', eventDate: `${competence}-10`, competence, classificationStatus: 'confirmed'
});
const categories = [{ id: 'housing', name: 'Moradia', type: 'system', applicability: 'expense', iconKey: 'home', colorKey: 'chart-category-1' },
  { id: 'gifts', name: 'Presentes', type: 'system', applicability: 'expense', iconKey: 'gift', colorKey: 'chart-category-3' }] as Category[];
const transactions = [tx('s', '2026-11', 600000n, 'salary'), tx('rent', '2026-11', -199506n, 'housing', 'PIX ALUGUEL'), tx('tool', '2026-11', -1442n, 'housing', 'FERRAGEM'),
  tx('g1', '2026-12', -6953n, 'gifts', 'LOJA*X01/06')];
const input = { transactions, categories, today: '2026-11-30', savingsBoxes: [], savingsMovements: [],
  accounts: [{ id: 'a', name: 'Conta', type: 'checking' as const, openingBalanceCents: 0n }],
  fixedItems: [{ id: 'salary', name: 'Salário', nature: 'income' as const, matchKey: 'salario' }, { id: 'rent', name: 'Aluguel', nature: 'expense' as const, categoryId: 'housing', matchKey: 'aluguel' }],
  fixedItemLinks: [{ transactionId: 's', fixedItemId: 'salary', linkedBy: 'owner' as const }, { transactionId: 'rent', fixedItemId: 'rent', linkedBy: 'owner' as const }],
  installments: [{ id: 'i2', cardId: 'c', statementId: 'st', description: 'LOJA*X01/06', number: 2, total: 6, amountCents: 6951n, dueCompetence: '2027-01', status: 'projected' as const },
    { id: 'i1', cardId: 'c', statementId: 'st', transactionId: 'g1', description: 'LOJA*X01/06', number: 1, total: 6, amountCents: 6953n, dueCompetence: '2026-12', status: 'posted' as const }],
  budgets: [{ id: 'b', categoryId: 'housing', monthlyLimitCents: 220000n }] };

test('composição prevista: meta vale quando maior que o comprometido, com fixos e a base de cada valor', () => {
  const housing = categoryComposition(input, '2027-01', 'housing')!;
  assert.equal(housing.projected, true);
  assert.equal(housing.valueCents, 220000n);
  assert.match(housing.rule.text, /Vale a meta/);
  assert.deepEqual(housing.groups.map(group => [group.title, group.totalCents]), [['Fixos', 199506n], ['Meta', 220000n]]);
  assert.equal(housing.groups[0]!.items[0]!.detail, 'Valor de nov/2026');
  assert.equal(housing.action, 'edit-budget');
  const gifts = categoryComposition(input, '2027-01', 'gifts')!;
  assert.match(gifts.rule.text, /Sem meta/);
  assert.deepEqual(gifts.groups[0]!.items.map(item => [item.name, item.detail, item.valueCents]), [['LOJA*X', 'Parcela 2 de 6 · prevista', 6951n]]);
  assert.equal(gifts.action, 'new-budget');
});

test('composição realizada: fixos pagos e outros lançamentos; caixinhas e sobra não abrem', () => {
  const housing = categoryComposition(input, '2026-11', 'housing')!;
  assert.equal(housing.projected, false);
  assert.deepEqual(housing.groups.map(group => [group.title, group.totalCents]), [['Fixos pagos', 199506n], ['Outros lançamentos', 1442n]]);
  assert.equal(housing.groups[0]!.items[0]!.name, 'Aluguel');
  assert.match(housing.rule.text, /sobram/);
  assert.equal(categoryComposition(input, '2026-11', 'leftover'), undefined);
});
