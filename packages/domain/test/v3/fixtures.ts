import type { Decided } from '../../src/v3/decisions.ts';
import type { Account, CategoryValue, Fact, FactDecisions, NatureValue } from '../../src/v3/ledger.ts';
import type { Effect } from '../../src/v3/natures.ts';

/** Dados sintéticos: nenhum dado real (AGENTS.md). */
export const accounts: Account[] = [
  { id: 'corrente', kind: 'checking', openingBalanceCents: 100000n, connectionId: 'c1', bankId: 201 },
  { id: 'outra', kind: 'checking', openingBalanceCents: 0n, connectionId: 'c2' },
  { id: 'cartao', kind: 'credit_card', connectionId: 'c1', cycle: { closingDay: 8, dueDay: 15 } },
  { id: 'cartao-c2', kind: 'credit_card', connectionId: 'c2', cycle: { closingDay: 8, dueDay: 15 } }
];

export const categories = new Map<string, Effect>([
  ['mercado', 'expense'], ['lazer', 'expense'], ['casa', 'expense'], ['juros', 'expense'], ['salary', 'income'], ['outras-receitas', 'income']
]);

let sequence = 0;
export function fact(accountId: string, date: string, amountCents: bigint, description = 'LOJA', extra: Partial<Fact> = {}): Fact {
  sequence += 1;
  return { id: extra.id ?? `f${sequence}`, accountId, source: 'pluggy', description, amountCents, date, ...extra };
}

export const owner = <T>(value: T, at = '2026-12-01T12:00:00Z'): Decided<T> => ({ value, author: 'owner', at });
export const auto = <T>(value: T, at = '2026-12-01T12:00:00Z', reason = 'teste'): Decided<T> => ({ value, author: 'auto', at, reason });
export const nature = (value: NatureValue, who: 'owner' | 'auto' = 'owner'): FactDecisions => ({ nature: [who === 'owner' ? owner(value) : auto(value)] });
export const category = (categoryId: string, who: 'owner' | 'auto' = 'owner', confidence?: number): FactDecisions =>
  ({ category: [who === 'owner' ? owner<CategoryValue>({ categoryId }) : auto<CategoryValue>({ categoryId, ...(confidence ? { confidence } : {}) })] });
