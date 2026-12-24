-- IMP-10: conexões do dono, para o aviso do Pluggy que traz o item de um banco dentro do MeuPluggy (e não o item
-- “MeuPluggy” guardado na conexão) sincronizar todas. Só leitura; não muda dados.
create function public.internal_owner_connections(p_owner uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(id order by created_at), '{}') from config.connections where owner_id = p_owner;
$$;

revoke all on function public.internal_owner_connections(uuid) from public, anon, authenticated;
grant execute on function public.internal_owner_connections(uuid) to service_role;
