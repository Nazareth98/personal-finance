/** Token do Pluggy Connect para o app conectar um banco; as chaves ficam no backend. */
import { json, serve } from '../_shared/http.ts';
import { PluggyClient } from '../_shared/pluggy.ts';
import { pluggyCredentials, requireOwner, serviceClient } from '../_shared/supabase.ts';

Deno.serve(serve(async request => {
  const database = serviceClient();
  const ownerId = await requireOwner(request, database);
  const { clientId, clientSecret } = await pluggyCredentials(database, ownerId);
  const token = await new PluggyClient(clientId, clientSecret).createConnectToken(ownerId);
  return json({ connectToken: token.accessToken });
}));
