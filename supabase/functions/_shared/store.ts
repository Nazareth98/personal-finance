/** Porta do banco do caso de uso de sincronização, pelas funções internas (só service_role). */
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.119.0';
import {
  autoDecisionRow, fromSnapshotJson, type AutoDecision, type Connection, type ProviderItem, type SnapshotJson, type StorePort, type SyncCounts,
  type SyncedAccount, type SyncTrigger
} from '../../../packages/application/src/index.ts';
import type { NormalizedAccount, NormalizedItem } from '../../../packages/domain/src/v3/index.ts';

/** JSON com bigint como texto (centavos exatos). */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value, (_, item) => (typeof item === 'bigint' ? item.toString() : item)));
const BATCH = 200;

type ConnectionRow = { id: string; item_id: string; last_success_at: string | null; full_backfill_at: string | null };
const connectionOf = (row: ConnectionRow): Connection => ({ id: row.id, itemId: row.item_id, lastSuccessAt: row.last_success_at, fullBackfillAt: row.full_backfill_at });

export class SupabaseStore implements StorePort {
  constructor(private readonly database: SupabaseClient) {}

  private async call<T>(name: string, args: Record<string, unknown>): Promise<T> {
    const result = await this.database.rpc(name, args);
    if (result.error) throw new Error(result.error.message);
    return result.data as T;
  }

  async upsertConnection(ownerId: string, item: ProviderItem): Promise<Connection> {
    return connectionOf(await this.call<ConnectionRow>('internal_upsert_connection', { p_owner: ownerId, p_item_id: item.id,
      p_connector_id: item.connector?.id ?? null, p_institution_name: item.connector?.name ?? null, p_source_updated_at: item.lastUpdatedAt ?? null }));
  }

  async getConnection(ownerId: string, connectionId: string): Promise<Connection> {
    const rows = await this.call<ConnectionRow[]>('internal_get_connection', { p_owner: ownerId, p_connection: connectionId });
    if (!rows?.[0]) throw new Error('invalid_connection');
    return connectionOf(rows[0]);
  }

  startSync(ownerId: string, connectionId: string, trigger: SyncTrigger): Promise<string> {
    return this.call('internal_start_sync', { p_owner: ownerId, p_connection: connectionId, p_trigger: trigger });
  }

  async finishSync(runId: string, counts: SyncCounts, error?: string): Promise<void> {
    await this.call('internal_finish_sync', { p_run: runId, p_counts: counts, p_error: error ?? null });
  }

  async syncAccounts(ownerId: string, connectionId: string, accounts: NormalizedAccount[]): Promise<SyncedAccount[]> {
    const rows = await this.call<{ external_id: string; account_id: string; provider_account_id: string; kind: SyncedAccount['kind'] }[]>('internal_sync_accounts', {
      p_owner: ownerId, p_connection: connectionId,
      p_accounts: plain(accounts.map(account => ({ external_id: account.externalId, name: account.name, kind: account.kind, bank_id: account.bankId,
        closing_day: account.cycle?.closingDay, due_day: account.cycle?.dueDay, limit_cents: account.limitCents, available_cents: account.availableCents,
        payload: account.payload })))
    });
    return rows.map(row => ({ externalId: row.external_id, accountId: row.account_id, providerAccountId: row.provider_account_id, kind: row.kind }));
  }

  async syncBills(ownerId: string, providerAccountId: string, bills: { externalId: string; dueDate?: string; payload: unknown }[]): Promise<void> {
    await this.call('internal_sync_bills', { p_owner: ownerId, p_provider_account: providerAccountId,
      p_bills: plain(bills.map(bill => ({ external_id: bill.externalId, due_date: bill.dueDate, payload: bill.payload }))) });
  }

  async syncItems(ownerId: string, providerAccountId: string, items: NormalizedItem[]): Promise<{ created: number; updated: number }> {
    const total = { created: 0, updated: 0 };
    for (let offset = 0; offset < items.length; offset += BATCH) {
      const rows = items.slice(offset, offset + BATCH).map(item => ({ external_id: item.externalId, payload: item.payload, fact: {
        description: item.fact.description, amount_cents: item.fact.amountCents, date: item.fact.date, occurred_at: item.fact.occurredAt,
        provider_category: item.fact.providerCategory, operation_type: item.fact.operationType, merchant: item.fact.merchant,
        bill_external_id: item.fact.billExternalId, installment_number: item.fact.installment?.number, installment_total: item.fact.installment?.total,
        original_external_id: item.fact.originalExternalId } }));
      const result = await this.call<{ created: number; updated: number }>('internal_sync_items', { p_owner: ownerId, p_provider_account: providerAccountId, p_items: plain(rows) });
      total.created += result.created;
      total.updated += result.updated;
    }
    return total;
  }

  async openPendingItems(ownerId: string, providerAccountId: string): Promise<string[]> {
    return (await this.call<string[] | null>('internal_open_pending_items', { p_owner: ownerId, p_provider_account: providerAccountId })) ?? [];
  }

  markItemsDeleted(ownerId: string, externalIds: string[]): Promise<number> {
    return this.call('internal_mark_items_deleted', { p_owner: ownerId, p_external_ids: externalIds });
  }

  async snapshot(ownerId: string) {
    return fromSnapshotJson(await this.call<SnapshotJson>('internal_ledger_snapshot', { p_owner: ownerId }));
  }

  async recordAutoDecisions(ownerId: string, decisions: AutoDecision[]): Promise<number> {
    let total = 0;
    for (let offset = 0; offset < decisions.length; offset += BATCH) {
      total += await this.call<number>('internal_record_auto_decisions', { p_owner: ownerId, p_items: plain(decisions.slice(offset, offset + BATCH).map(autoDecisionRow)) });
    }
    return total;
  }
}
