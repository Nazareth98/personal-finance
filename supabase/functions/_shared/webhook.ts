/** V3-025: segredo do webhook. O Pluggy manda o valor neste cabeçalho em cada aviso; o banco guarda só o SHA-256. */
export const WEBHOOK_SECRET_HEADER = 'X-Webhook-Secret';

const hex = (bytes: Uint8Array) => [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');

export const randomSecret = (): string => hex(crypto.getRandomValues(new Uint8Array(32)));

export async function sha256Hex(value: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));
}

/** Endereço público da função que recebe os avisos (mesmo projeto Supabase). */
export function webhookUrl(): string {
  const base = Deno.env.get('SUPABASE_URL');
  if (!base) throw new Error('missing_supabase_url');
  return `${base.replace(/\/$/, '')}/functions/v1/pluggy-webhook`;
}
