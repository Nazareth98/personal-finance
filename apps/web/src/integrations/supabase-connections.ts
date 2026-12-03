import type { SupabaseClient } from '@supabase/supabase-js';
import type { SnapshotJson } from '@personal-finance/application';
import { loadV3Snapshot } from '../ledger/v3-snapshot';
import type { StoredImport } from '../lib/migration-report';
import type { ConnectionsData, ConnectionsRepository, PluggyConnection, PluggyCredentialsError, PluggyCredentialsStatus, SyncRun } from './contracts';

type ConnectionRow = {
  id: string; institution_name: string; status: PluggyConnection['status']; last_source_updated_at: string | null; last_attempt_at: string | null;
  last_success_at: string | null; last_error: string | null;
};
type CredentialsRow = { configured: boolean; client_id_suffix: string | null; tested_at: string | null };
type RunRow = {
  id: string; connection_id: string; status: SyncRun['status']; trigger: SyncRun['trigger'] | 'open';
  items_received: number; facts_created: number; facts_updated: number; skipped: number; created_at: string;
};

/** Conexões na v3: views `connections` e `sync_runs`, RPC `pluggy_credentials_status` e as Edge Functions v3. */
export class SupabaseConnectionsRepository implements ConnectionsRepository {
  constructor(private readonly client: SupabaseClient) {}

  async load(): Promise<ConnectionsData> {
    const [connectionsResult, runsResult, credentialsResult] = await Promise.all([
      this.client.from('connections').select('id,institution_name,status,last_source_updated_at,last_attempt_at,last_success_at,last_error').order('created_at', { ascending: false }),
      this.client.from('sync_runs').select('id,connection_id,status,trigger,items_received,facts_created,facts_updated,skipped,created_at').order('created_at', { ascending: false }).limit(30),
      this.client.rpc('pluggy_credentials_status')
    ]);
    const error = connectionsResult.error ?? runsResult.error ?? credentialsResult.error;
    if (error) throw error;
    const credentialsRow = (Array.isArray(credentialsResult.data) ? credentialsResult.data[0] : null) as CredentialsRow | null;
    const credentials: PluggyCredentialsStatus = credentialsRow?.configured
      ? { configured: true, ...(credentialsRow.client_id_suffix ? { clientIdSuffix: credentialsRow.client_id_suffix } : {}), ...(credentialsRow.tested_at ? { testedAt: credentialsRow.tested_at } : {}) }
      : { configured: false };
    return {
      credentials,
      connections: ((connectionsResult.data ?? []) as ConnectionRow[]).map(row => ({
        id: row.id,
        institutionName: row.institution_name,
        status: row.status,
        ...(row.last_source_updated_at ? { lastSourceUpdatedAt: row.last_source_updated_at } : {}),
        ...(row.last_attempt_at ? { lastAttemptAt: row.last_attempt_at } : {}),
        ...(row.last_success_at ? { lastSuccessAt: row.last_success_at } : {}),
        ...(row.last_error ? { lastError: row.last_error } : {})
      })),
      runs: ((runsResult.data ?? []) as RunRow[]).map(row => ({
        id: row.id,
        connectionId: row.connection_id,
        status: row.status,
        // Sincronização ao abrir o app conta como manual na tela.
        trigger: row.trigger === 'open' ? 'manual' : row.trigger,
        itemsReceived: row.items_received,
        importedAccounts: 0,
        importedTransactions: row.facts_created,
        skippedTransactions: row.skipped + row.facts_updated,
        createdAt: row.created_at
      }))
    };
  }

  async createConnectToken(): Promise<string> {
    const { data, error } = await this.client.functions.invoke('pluggy-connect-token', { body: {} });
    if (error) throw error;
    const token = (data as { connectToken?: unknown } | null)?.connectToken;
    if (typeof token !== 'string' || !token) throw new Error('connect token missing');
    return token;
  }

  async syncConnection(connectionId: string): Promise<void> {
    const { error } = await this.client.functions.invoke('pluggy-sync', { body: { connectionId } });
    if (error) throw error;
  }

  async saveCredentials(clientId: string, clientSecret: string): Promise<PluggyCredentialsStatus> {
    const { data, error } = await this.client.functions.invoke('pluggy-credentials', { body: { clientId, clientSecret } });
    if (error) {
      const context = (error as { context?: unknown }).context;
      const body = context instanceof Response ? await context.clone().json().catch(() => null) as { error?: string } | null : null;
      const reason: PluggyCredentialsError = body?.error === 'pluggy_credentials_rejected' ? 'rejected'
        : body?.error === 'invalid_pluggy_credentials_format' ? 'format' : 'unavailable';
      throw new Error(reason);
    }
    const saved = data as { clientIdSuffix?: string; testedAt?: string } | null;
    return { configured: true, ...(saved?.clientIdSuffix ? { clientIdSuffix: saved.clientIdSuffix } : {}), ...(saved?.testedAt ? { testedAt: saved.testedAt } : {}) };
  }

  async syncItem(itemId: string): Promise<void> {
    const { error } = await this.client.functions.invoke('pluggy-sync', { body: { itemId } });
    if (error) throw error;
  }

  async loadV2Import(): Promise<StoredImport | null> {
    const { data, error } = await this.client.rpc('v2_import_report');
    if (error) throw error;
    return (data ?? null) as StoredImport | null;
  }

  loadLedgerSnapshot(): Promise<SnapshotJson> {
    return loadV3Snapshot(this.client);
  }
}
