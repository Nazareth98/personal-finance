/**
 * Sincroniza uma conexão: `{ itemId }` logo depois de conectar um banco, ou `{ connectionId, trigger? }` depois.
 * O trabalho é do caso de uso (packages/application); aqui só autenticação e adapters.
 */
import { synchronizeConnection, type SyncTrigger } from '../../../packages/application/src/index.ts';
import { json, serve } from '../_shared/http.ts';
import { PluggyClient } from '../_shared/pluggy.ts';
import { SupabaseStore } from '../_shared/store.ts';
import { pluggyCredentials, requireOwner, serviceClient } from '../_shared/supabase.ts';

const triggers: readonly SyncTrigger[] = ['manual', 'open', 'resume'];

Deno.serve(serve(async request => {
  const database = serviceClient();
  const ownerId = await requireOwner(request, database);
  const body = await request.json().catch(() => ({})) as { itemId?: unknown; connectionId?: unknown; trigger?: unknown };
  const { clientId, clientSecret } = await pluggyCredentials(database, ownerId);
  const provider = new PluggyClient(clientId, clientSecret);
  const store = new SupabaseStore(database);
  const now = new Date();
  if (typeof body.itemId === 'string') {
    if (!/^[A-Za-z0-9_-]{6,160}$/.test(body.itemId)) return json({ error: 'invalid_item' }, 400);
    return json(await synchronizeConnection(provider, store, { ownerId, itemId: body.itemId, trigger: 'initial', now }));
  }
  if (typeof body.connectionId !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.connectionId)) return json({ error: 'invalid_connection' }, 400);
  const trigger = triggers.includes(body.trigger as SyncTrigger) ? body.trigger as SyncTrigger : 'manual';
  return json(await synchronizeConnection(provider, store, { ownerId, connectionId: body.connectionId, trigger, now }));
}));
