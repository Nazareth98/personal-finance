-- IMP-09: pendentes guardados de uma conta (débito agendado, compra em aberto), para a sincronização conferir no
-- provedor os que a busca incremental não trouxe. Só leitura; não muda dados.
create function public.internal_open_pending_items(p_owner uuid, p_provider_account uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(i.external_id order by i.external_id), '{}')
  from raw.provider_items i
  where i.owner_id = p_owner and i.provider_account_id = p_provider_account and i.deleted_at is null
    and i.payload->>'status' = 'PENDING';
$$;

revoke all on function public.internal_open_pending_items(uuid, uuid) from public, anon, authenticated;
grant execute on function public.internal_open_pending_items(uuid, uuid) to service_role;
