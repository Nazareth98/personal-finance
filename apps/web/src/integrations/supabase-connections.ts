import type { SupabaseClient } from '@supabase/supabase-js';
import type { SnapshotJson } from '@personal-finance/application';
import { loadV3Snapshot } from '../ledger/v3-snapshot';
import { bankIdOf, bankName } from '../lib/bank-logos';
import type { StoredImport } from '../lib/migration-report';
import type { ConnectionsData, ConnectionsRepository, PluggyConnection, PluggyCredentialsError, PluggyCredentialsStatus, SyncRun, WebhookSetup, WebhookStatus } from './contracts';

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

  async setupWebhook(): Promise<WebhookSetup> {
    const { data, error } = await this.client.functions.invoke('pluggy-webhook-setup', { body: {} });
    if (error || !data || typeof data !== 'object' || !('mode' in data)) throw new Error('webhook_setup_failed');
    return data as WebhookSetup;
  }

  async load(): Promise<ConnectionsData> {
    const [connectionsResult, runsResult, credentialsResult, webhookResult, accountsResult] = await Promise.all([
      this.client.from('connections').select('id,institution_name,status,last_source_updated_at,last_attempt_at,last_success_at,last_error').order('created_at', { ascending: false }),
      this.client.from('sync_runs').select('id,connection_id,status,trigger,items_received,facts_created,facts_updated,skipped,created_at').order('created_at', { ascending: false }).limit(30),
      this.client.rpc('pluggy_credentials_status'),
      this.client.rpc('webhook_status'),
      this.client.from('accounts').select('connection_id,bank_id,name').is('archived_at', null)
    ]);
    // V3-028: o banco de cada conexão é o das contas dela (o mais comum), reconhecido pelo bank_id ou pelo nome.
    const banksByConnection = new Map<string, number[]>();
    for (const row of (accountsResult.error ? [] : accountsResult.data ?? []) as { connection_id: string | null; bank_id: number | null; name: string }[]) {
      const bankId = row.connection_id ? bankIdOf(row.bank_id, row.name) : undefined;
      if (row.connection_id && bankId) banksByConnection.set(row.connection_id, [...(banksByConnection.get(row.connection_id) ?? []), bankId]);
    }
    const bankOf = (connectionId: string) => {
      const ids = banksByConnection.get(connectionId) ?? [];
      return ids.sort((a, b) => ids.filter(id => id === b).length - ids.filter(id => id === a).length)[0];
    };
    const error = connectionsResult.error ?? runsResult.error ?? credentialsResult.error;
    if (error) throw error;
    const credentialsRow = (Array.isArray(credentialsResult.data) ? credentialsResult.data[0] : null) as CredentialsRow | null;
    const credentials: PluggyCredentialsStatus = credentialsRow?.configured
      ? { configured: true, ...(credentialsRow.client_id_suffix ? { clientIdSuffix: credentialsRow.client_id_suffix } : {}), ...(credentialsRow.tested_at ? { testedAt: credentialsRow.tested_at } : {}) }
      : { configured: false };
    type WebhookRow = { configured: boolean; mode: 'api' | 'manual' | null; configured_at: string | null; last_event_at: string | null;
      last_event_type: string | null; last_event_status: WebhookStatus['lastEventStatus'] | null; events_7d: number | string };
    // Sem a migration do webhook (instância atrasada), a tela segue sem o card.
    const webhookRow = (!webhookResult.error && Array.isArray(webhookResult.data) ? webhookResult.data[0] : null) as WebhookRow | null;
    const webhook: WebhookStatus | undefined = webhookRow ? {
      configured: webhookRow.configured, events7d: Number(webhookRow.events_7d ?? 0),
      ...(webhookRow.mode ? { mode: webhookRow.mode } : {}), ...(webhookRow.configured_at ? { configuredAt: webhookRow.configured_at } : {}),
      ...(webhookRow.last_event_at ? { lastEventAt: webhookRow.last_event_at } : {}), ...(webhookRow.last_event_type ? { lastEventType: webhookRow.last_event_type } : {}),
      ...(webhookRow.last_event_status ? { lastEventStatus: webhookRow.last_event_status } : {})
    } : undefined;
    return {
      credentials,
      ...(webhook ? { webhook } : {}),
      connections: ((connectionsResult.data ?? []) as ConnectionRow[]).map(row => ({
        id: row.id,
        institutionName: bankName(bankOf(row.id)) ?? row.institution_name,
        ...(bankOf(row.id) ? { bankId: bankOf(row.id)! } : {}),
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
