/** Respostas HTTP das Edge Functions: JSON, CORS e erro sem detalhes internos. */
export const corsHeaders = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS'
};

export const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'content-type': 'application/json; charset=utf-8' } });

/** Mensagem segura para o app e para `ops.sync_runs`: sem URL, sem quebra de linha, até 240 caracteres. */
export function safeError(error: unknown): string {
  const message = error instanceof Error ? error.message
    : typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string' ? error.message : 'unexpected_error';
  const clean = message.replace(/[\r\n]+/g, ' ');
  return /https?:\/\/|error sending request/i.test(clean) ? 'upstream_request_failed' : clean.slice(0, 240);
}

/** Status HTTP de um erro conhecido. */
export function errorStatus(message: string): number {
  if (message === 'authentication_required' || message === 'owner_required') return 401;
  if (message === 'pluggy_not_configured' || message === 'sync_already_running') return 409;
  if (message.startsWith('invalid_')) return 400;
  return 502;
}

/** Envelope comum: CORS, só POST, erro tratado. */
export const serve = (handler: (request: Request) => Promise<Response>) => (request: Request): Promise<Response> | Response => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  return handler(request).catch(error => {
    const message = safeError(error);
    return json({ error: message }, errorStatus(message));
  });
};
