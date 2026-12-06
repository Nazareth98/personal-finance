import type { SupabaseClient } from '@supabase/supabase-js';
import type { SnapshotJson } from '@personal-finance/application';

const PAGE = 1000;

/** Lê todas as páginas de uma view (o PostgREST devolve no máximo 1000 linhas por vez). */
async function all<T>(client: SupabaseClient, view: string, columns: string, order: string): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client.from(view).select(columns).order(order).order('id').range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data as T[]));
    if (!data || data.length < PAGE) return rows;
  }
}

type AccountRow = { id: string; kind: SnapshotJson['accounts'][number]['kind']; bank_id: number | null; connection_id: string | null; name: string; opening_balance_cents: number | string };
type CardRow = { account_id: string; closing_day: number | null; due_day: number | null; limit_cents: number | string | null; available_cents: number | string | null };
const text = (value: number | string | null) => (value === null ? null : String(value));

/**
 * Livro da v3 lido pelas views do dono, no mesmo formato de `internal_ledger_snapshot` (V3-011), para o domínio
 * calcular na web exatamente o que calcula nas Edge Functions. Centavos viram texto para não perder precisão.
 */
export async function loadV3Snapshot(client: SupabaseClient): Promise<SnapshotJson> {
  const [profile, accounts, cards, categories, rules, fixedItems, facts, decisions, marks] = await Promise.all([
    client.from('profile').select('holder_name').maybeSingle(),
    client.from('accounts').select('id,kind,bank_id,connection_id,name,opening_balance_cents'),
    client.from('cards').select('account_id,closing_day,due_day,limit_cents,available_cents'),
    client.from('categories').select('id,applicability').is('archived_at', null),
    all<SnapshotJson['rules'][number] & { enabled: boolean }>(client, 'classification_rules', 'id,category_id,kind,value,weight_bp,enabled', 'id'),
    client.from('fixed_items').select('id,name,nature,category_id,match_key,expected_cents,ended_at'),
    all<SnapshotJson['facts'][number]>(client, 'facts', 'id,account_id,source,description,amount_cents,date,provider_category,operation_type,merchant,bill_external_id,bill_due_date,installment_number,installment_total,original_fact_id', 'date'),
    all<SnapshotJson['decisions'][number]>(client, 'decisions', 'id,fact_id,kind,author,reason,created_at,nature,counterpart_fact_id,outside_app,awaiting_counterpart,statement_card_account_id,statement_competence,savings_box_id,linked_to_fact_id,split_transfer_cents,split_category_id,category_id,confidence_bp,fixed_item_id,receivable_cents,receivable_bp,same_as_fact_id', 'created_at'),
    client.from('statement_marks').select('card_account_id,competence')
  ]);
  const error = profile.error ?? accounts.error ?? cards.error ?? categories.error ?? fixedItems.error ?? marks.error;
  if (error) throw error;
  const cycle = new Map(((cards.data ?? []) as CardRow[]).map(row => [row.account_id, row]));
  type FixedRow = Omit<SnapshotJson['fixed_items'][number], 'expected_cents'> & { expected_cents: number | string | null };
  return {
    profile: profile.data as SnapshotJson['profile'],
    accounts: ((accounts.data ?? []) as AccountRow[]).map(row => {
      const card = cycle.get(row.id);
      return { ...row, opening_balance_cents: text(row.opening_balance_cents), closing_day: card?.closing_day ?? null, due_day: card?.due_day ?? null,
        limit_cents: text(card?.limit_cents ?? null), available_cents: text(card?.available_cents ?? null) };
    }),
    categories: (categories.data ?? []) as SnapshotJson['categories'],
    rules: rules.filter(rule => rule.enabled),
    fixed_items: ((fixedItems.data ?? []) as FixedRow[]).map(row => ({ ...row, expected_cents: text(row.expected_cents) })),
    facts: facts.map(row => ({ ...row, amount_cents: String(row.amount_cents) })),
    decisions: decisions.map(row => ({ ...row,
      split_transfer_cents: text(row.split_transfer_cents ?? null), receivable_cents: text(row.receivable_cents ?? null) })),
    statement_marks: (marks.data ?? []) as SnapshotJson['statement_marks']
  };
}
