/** D-064: testa as chaves no Pluggy e só então guarda (Client Secret no Vault). Nunca devolve o segredo. */
import { json, serve } from '../_shared/http.ts';
import { pluggyAcceptsCredentials } from '../_shared/pluggy.ts';
import { requireOwner, serviceClient } from '../_shared/supabase.ts';

const valid = (value: unknown, max: number): value is string => typeof value === 'string' && value.length >= 8 && value.length <= max && !/\s/.test(value);

Deno.serve(serve(async request => {
  const database = serviceClient();
  const ownerId = await requireOwner(request, database);
  const body = await request.json().catch(() => ({})) as { clientId?: unknown; clientSecret?: unknown };
  const clientId = typeof body.clientId === 'string' ? body.clientId.trim() : body.clientId;
  const clientSecret = typeof body.clientSecret === 'string' ? body.clientSecret.trim() : body.clientSecret;
  if (!valid(clientId, 200) || !valid(clientSecret, 400)) return json({ error: 'invalid_pluggy_credentials_format' }, 400);
  if (!await pluggyAcceptsCredentials(clientId, clientSecret)) return json({ error: 'pluggy_credentials_rejected' }, 422);
  const saved = await database.rpc('internal_set_pluggy_credentials', { p_owner: ownerId, p_client_id: clientId, p_client_secret: clientSecret });
  if (saved.error) throw new Error(saved.error.message);
  return json({ configured: true, clientIdSuffix: clientId.slice(-4), testedAt: saved.data });
}));
