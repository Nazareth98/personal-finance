import test from 'node:test';
import assert from 'node:assert/strict';
import type { Entry } from '../../domain/src/v3/index.ts';
import { compareTotals } from '../src/migration.ts';

const entry = (competence: string, amountCents: bigint, categoryId?: string, effect: Entry['effect'] = amountCents > 0n ? 'income' : 'expense'): Entry => ({
  id: `${competence}${amountCents}`, factId: 'f', accountId: 'a', accountKind: 'checking', source: 'pluggy', description: 'x', date: `${competence}-01`,
  amountCents, nature: effect === 'income' ? 'income' : effect === 'expense' ? 'expense' : 'own_transfer', effect, natureAuthor: 'initial', link: {},
  competence, competenceEstimated: false, competenceRule: 'COMP-01', categoryState: categoryId ? 'confirmed' : 'none', ...(categoryId ? { categoryId } : {})
});

test('MIG-03 conferência: diferenças por mês, efeito e categoria', () => {
  const v2 = [['2026-11', 'expense', 'groceries', '-1000'], ['2026-11', 'income', 'salary', '500000'], ['2026-10', 'expense', 'leisure', '-300']] as const;
  const entries = [entry('2026-11', -1000n, 'groceries'), entry('2026-11', 480000n, 'salary'), entry('2026-11', -200n), entry('2026-11', -50000n, undefined, 'neutral')];
  const diffs = compareTotals(v2.map(row => [...row]) as never, entries);
  assert.deepEqual(diffs.map(item => [item.competence, item.category, item.diffCents]), [['2026-11', 'salary', -20000n], ['2026-10', 'leisure', 300n], ['2026-11', 'uncategorized', -200n]]);
  assert.equal(compareTotals(v2.map(row => [...row]) as never, entries, { months: new Set(['2026-10']) }).length, 1);
  assert.equal(compareTotals(v2.map(row => [...row]) as never, entries, { toleranceCents: 1000000n }).length, 0);
});
