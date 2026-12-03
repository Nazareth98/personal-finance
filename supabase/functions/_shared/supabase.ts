/** Cliente do banco com service_role e verificação do proprietário a partir do JWT de quem chamou. */
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.119.0';

function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`missing_${name.toLowerCase()}`);
  return value;
}

export const serviceClient = (): SupabaseClient =>
  createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });

/** Só o proprietário da instância (config.profiles) passa. */
export async function requireOwner(request: Request, database: SupabaseClient): Promise<string> {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) throw new Error('authentication_required');
  const { data, error } = await database.auth.getUser(token);
  if (error || !data.user) throw new Error('authentication_required');
  const owner = await database.rpc('internal_owner');
  if (owner.error) throw owner.error;
  if (owner.data !== data.user.id) throw new Error('owner_required');
  return data.user.id;
}

/** Chaves do Pluggy do dono, guardadas pelo app (D-064). */
export async function pluggyCredentials(database: SupabaseClient, ownerId: string): Promise<{ clientId: string; clientSecret: string }> {
  const stored = await database.rpc('internal_get_pluggy_credentials', { p_owner: ownerId });
  if (stored.error) throw stored.error;
  const row = (stored.data as { client_id: string; client_secret: string }[] | null)?.[0];
  if (!row?.client_id || !row.client_secret) throw new Error('pluggy_not_configured');
  return { clientId: row.client_id, clientSecret: row.client_secret };
}
