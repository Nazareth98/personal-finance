/**
 * V3-025: liga (ou religa, com segredo novo) a atualização automática. Tenta criar o webhook “all” pela API do Pluggy;
 * sem “API management” no time (403), devolve endereço, cabeçalho e segredo para você cadastrar no painel do Pluggy.
 * O segredo só aparece nesta resposta, no modo manual; o banco guarda só o hash.
 */
import { json, serve } from '../_shared/http.ts';
import { PluggyClient } from '../_shared/pluggy.ts';
import { pluggyCredentials, requireOwner, serviceClient } from '../_shared/supabase.ts';
import { WEBHOOK_SECRET_HEADER, randomSecret, sha256Hex, webhookUrl } from '../_shared/webhook.ts';

Deno.serve(serve(async request => {
  const database = serviceClient();
  const ownerId = await requireOwner(request, database);
  const { clientId, clientSecret } = await pluggyCredentials(database, ownerId);
  const provider = new PluggyClient(clientId, clientSecret);
  const url = webhookUrl();
  const secret = randomSecret();
  let mode: 'api' | 'manual' = 'manual';
  let webhookId: string | null = null;
  try {
    const existing = await provider.listWebhooks().catch(() => []);
    const created = await provider.createWebhook('all', url, { [WEBHOOK_SECRET_HEADER]: secret });
    mode = 'api';
    webhookId = created.id ?? null;
    // Os antigos deste mesmo endereço (segredo anterior) saem; os de outros endereços não são tocados.
    for (const old of existing.filter(item => item.url === url && item.id !== webhookId)) await provider.deleteWebhook(old.id).catch(() => undefined);
  } catch (error) {
    if (!(error instanceof Error && error.message === 'pluggy_request_403')) throw error;
  }
  const saved = await database.rpc('internal_set_webhook', { p_owner: ownerId, p_secret_hash: await sha256Hex(secret), p_mode: mode, p_pluggy_webhook_id: webhookId });
  if (saved.error) throw new Error(saved.error.message);
  return json(mode === 'api' ? { mode, url } : { mode, url, headerName: WEBHOOK_SECRET_HEADER, secret, event: 'all' });
}));
