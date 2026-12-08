/**
 * V3-025: recebe os avisos do Pluggy. Confere o segredo do cabeçalho (401 se faltar ou estiver errado, sem nova tentativa
 * do Pluggy), ignora avisos de outra aplicação, registra uma vez por `eventId`, responde 202 em seguida (o Pluggy exige
 * resposta em até 10 s) e processa depois: os dados vêm da API do Pluggy, pela mesma sincronização de “Sincronizar agora”.
 */
import { synchronizeConnection, webhookAction, webhookEnvelope, WEBHOOK_SYNC_COOLDOWN_MS } from '../../../packages/application/src/index.ts';
import { json, safeError } from '../_shared/http.ts';
import { PluggyClient } from '../_shared/pluggy.ts';
import { SupabaseStore } from '../_shared/store.ts';
import { pluggyCredentials, serviceClient } from '../_shared/supabase.ts';
import { WEBHOOK_SECRET_HEADER, sha256Hex } from '../_shared/webhook.ts';

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };
type Database = ReturnType<typeof serviceClient>;

async function setStatus(database: Database, eventId: string, status: string, error: string | null = null) {
  await database.rpc('internal_update_webhook_event', { p_event_id: eventId, p_status: status, p_error: error });
}

async function processEvent(database: Database, ownerId: string, eventId: string, payload: Record<string, unknown>) {
  const action = webhookAction(payload);
  try {
    if (action.kind === 'ignore') { await setStatus(database, eventId, 'ignored', action.reason); return; }
    const connection = await database.rpc('internal_connection_by_item', { p_owner: ownerId, p_item_id: action.itemId });
    if (connection.error) throw connection.error;
    if (!connection.data) { await setStatus(database, eventId, 'ignored', 'conexao_desconhecida'); return; }
    await setStatus(database, eventId, 'processing');
    if (action.kind === 'delete') {
      const deleted = await database.rpc('internal_mark_items_deleted', { p_owner: ownerId, p_external_ids: action.transactionIds });
      if (deleted.error) throw deleted.error;
      await setStatus(database, eventId, 'processed');
      return;
    }
    const store = new SupabaseStore(database);
    const current = await store.getConnection(ownerId, connection.data as string);
    // Vários avisos chegam juntos a cada atualização do banco: uma sincronização basta.
    if (current.lastSuccessAt && Date.now() - new Date(current.lastSuccessAt).getTime() < WEBHOOK_SYNC_COOLDOWN_MS) {
      await setStatus(database, eventId, 'ignored', 'sincronizado_agora'); return;
    }
    const { clientId, clientSecret } = await pluggyCredentials(database, ownerId);
    await synchronizeConnection(new PluggyClient(clientId, clientSecret), store, { ownerId, connectionId: current.id, trigger: 'webhook', now: new Date() });
    await setStatus(database, eventId, 'processed');
  } catch (error) {
    const message = safeError(error);
    await setStatus(database, eventId, message === 'sync_already_running' ? 'ignored' : 'failed', message).catch(() => undefined);
  }
}

Deno.serve(async request => {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const raw = await request.text();
  const database = serviceClient();
  const check = await database.rpc('internal_check_webhook_secret', { p_secret: request.headers.get(WEBHOOK_SECRET_HEADER) });
  if (check.error) return json({ error: 'webhook_unavailable' }, 503);
  const owner = (check.data as { owner_id: string; client_id: string | null }[] | null)?.[0];
  if (!owner) return json({ error: 'invalid_webhook_secret' }, 401);
  let payload: Record<string, unknown>;
  try { payload = JSON.parse(raw) as Record<string, unknown>; } catch { return json({ error: 'invalid_json' }, 400); }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return json({ error: 'invalid_json' }, 400);
  const envelope = webhookEnvelope(payload);
  // Aviso de outra aplicação do Pluggy: não é desta instância.
  if (owner.client_id && envelope.clientId && envelope.clientId !== owner.client_id) return json({ accepted: false, ignored: 'other_client' }, 202);
  const eventId = envelope.eventId || `sha256:${await sha256Hex(raw)}`;
  const stored = await database.rpc('internal_register_webhook_event', { p_event_id: eventId, p_event_type: envelope.eventType, p_item_id: envelope.itemId, p_payload: payload });
  if (stored.error) return json({ error: 'webhook_persistence_failed' }, 503);
  if (stored.data !== 'new') return json({ accepted: true, duplicate: true }, 202);
  EdgeRuntime.waitUntil(processEvent(database, owner.owner_id, eventId, payload));
  return json({ accepted: true }, 202);
});
