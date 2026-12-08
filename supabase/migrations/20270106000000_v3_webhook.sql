-- V3-025: webhook do Pluggy. O app gera um segredo por instância; o banco guarda só o hash (SHA-256). O Pluggy manda o
-- segredo num cabeçalho em cada aviso; a Edge Function `pluggy-webhook` confere aqui, registra o aviso (sem duplicar)
-- e sincroniza a conexão. Nada aqui é dado de uma pessoa: serve a qualquer instância, inclusive vazia.

create table private.webhook_config (
  owner_id uuid primary key references config.profiles(id) on delete cascade,
  secret_hash text not null check (secret_hash ~ '^[0-9a-f]{64}$'),
  -- api: criado pelo app com POST /webhooks; manual: cadastrado por você no painel do Pluggy.
  mode text not null check (mode in ('api', 'manual')),
  pluggy_webhook_id text,
  created_at timestamptz not null default now()
);
alter table private.webhook_config enable row level security;

-- Guarda o hash de um segredo novo (o anterior deixa de valer na hora).
create function public.internal_set_webhook(p_owner uuid, p_secret_hash text, p_mode text, p_pluggy_webhook_id text) returns void
language sql security definer set search_path = '' as $$
  insert into private.webhook_config (owner_id, secret_hash, mode, pluggy_webhook_id, created_at)
  values (p_owner, p_secret_hash, p_mode, p_pluggy_webhook_id, now())
  on conflict (owner_id) do update set secret_hash = excluded.secret_hash, mode = excluded.mode,
    pluggy_webhook_id = excluded.pluggy_webhook_id, created_at = now();
$$;

-- Confere o segredo recebido; devolve o dono e o Client ID guardado (para conferir `clientId` do aviso), ou nada.
create function public.internal_check_webhook_secret(p_secret text) returns table (owner_id uuid, client_id text)
language sql stable security definer set search_path = '' as $$
  select w.owner_id, c.client_id
  from private.webhook_config w
  left join private.pluggy_credentials c on c.owner_id = w.owner_id
  where p_secret is not null and char_length(p_secret) between 32 and 200
    and w.secret_hash = encode(sha256(convert_to(p_secret, 'UTF8')), 'hex');
$$;

-- Registra o aviso uma vez por `eventId`. 'new' = processar; 'duplicate' = já visto. Limpa avisos com mais de 90 dias.
create function public.internal_register_webhook_event(p_event_id text, p_event_type text, p_item_id text, p_payload jsonb) returns text
language plpgsql security definer set search_path = '' as $$
begin
  delete from ops.webhook_events where received_at < now() - interval '90 days';
  insert into ops.webhook_events (provider_event_id, event_type, item_id, payload)
  values (left(p_event_id, 200), left(p_event_type, 120), left(p_item_id, 200), p_payload);
  return 'new';
exception when unique_violation then
  return 'duplicate';
end;
$$;

create function public.internal_update_webhook_event(p_event_id text, p_status text, p_error text) returns void
language sql security definer set search_path = '' as $$
  update ops.webhook_events set status = p_status, last_error = left(p_error, 240),
    attempt_count = attempt_count + case when p_status = 'processing' then 1 else 0 end,
    processed_at = case when p_status in ('processed', 'failed', 'ignored') then now() else processed_at end
  where provider_event_id = p_event_id;
$$;

-- Conexão do dono pelo item do Pluggy (aviso traz `itemId`).
create function public.internal_connection_by_item(p_owner uuid, p_item_id text) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from config.connections where owner_id = p_owner and item_id = p_item_id;
$$;

revoke all on table private.webhook_config from public, anon, authenticated;
revoke all on function public.internal_set_webhook(uuid, text, text, text), public.internal_check_webhook_secret(text),
  public.internal_register_webhook_event(text, text, text, jsonb), public.internal_update_webhook_event(text, text, text),
  public.internal_connection_by_item(uuid, text) from public, anon, authenticated;
grant execute on function public.internal_set_webhook(uuid, text, text, text), public.internal_check_webhook_secret(text),
  public.internal_register_webhook_event(text, text, text, jsonb), public.internal_update_webhook_event(text, text, text),
  public.internal_connection_by_item(uuid, text) to service_role;

-- Para a tela de Conexões (só o dono): se está ligado, como, e o último aviso recebido. Nunca o segredo nem o conteúdo.
create function public.webhook_status() returns table (configured boolean, mode text, configured_at timestamptz,
  last_event_at timestamptz, last_event_type text, last_event_status text, events_7d bigint)
language sql stable security definer set search_path = '' as $$
  select w.owner_id is not null, w.mode, w.created_at, e.received_at, e.event_type, e.status,
    (select count(*) from ops.webhook_events x where x.received_at > now() - interval '7 days')
  from (select private.require_owner() as owner) o
  left join private.webhook_config w on w.owner_id = o.owner
  left join lateral (select received_at, event_type, status from ops.webhook_events order by received_at desc limit 1) e on true;
$$;
revoke all on function public.webhook_status() from public, anon;
grant execute on function public.webhook_status() to authenticated;
