import assert from 'node:assert/strict';
import test from 'node:test';
import type { SnapshotJson } from '@personal-finance/application';
import { buildMigrationReport } from './migration-report.ts';

const fact = (id: string, date: string, cents: string) =>
  ({ id, account_id: 'conta', source: 'pluggy' as const, description: 'MERCADO', amount_cents: cents, date });
const snapshot: SnapshotJson = {
  profile: null,
  accounts: [{ id: 'conta', kind: 'checking' }],
  categories: [{ id: 'groceries', applicability: 'expense' }],
  rules: [], fixed_items: [], statement_marks: [],
  facts: [fact('a', '2026-09-20', '-500'), fact('b', '2026-10-05', '-1000'), fact('c', '2026-11-03', '-2000')],
  decisions: ['a', 'b', 'c'].map(id => ({ fact_id: id, kind: 'category' as const, author: 'owner' as const, created_at: '2026-12-01T00:00:00Z', category_id: 'groceries' }))
};

test('MIG-03 na web: compara meses completos e aponta só o que mudou', () => {
  const report = buildMigrationReport({
    applied_at: '2026-12-03T00:00:00Z',
    report: { category: 3, category_unmatched: 1 },
    totals: [['2026-09', 'expense', 'groceries', '-9999'], ['2026-10', 'expense', 'groceries', '-1000'], ['2026-11', 'expense', 'groceries', '-1500']]
  }, snapshot);
  assert.deepEqual(report.months, ['2026-10', '2026-11']);
  assert.equal(report.unmatched.category, 1);
  assert.equal(report.diffs.length, 1);
  assert.deepEqual(report.diffs[0], { competence: '2026-11', effect: 'expense', category: 'groceries', v2Cents: -1500n, v3Cents: -2000n, diffCents: -500n });
});
