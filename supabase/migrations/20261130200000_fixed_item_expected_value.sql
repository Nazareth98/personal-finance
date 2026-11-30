-- D-084: valor previsto manual de um fixo. Vazio, a previsao usa o ultimo mes completo; preenchido (ex.: terapia
-- com 4 sessoes em media), a previsao usa este valor. Os vinculos e o historico nao mudam. Arquivo so em ASCII.

alter table public.fixed_items add column if not exists expected_cents bigint
  check (expected_cents is null or expected_cents > 0);

create or replace function public.set_fixed_item_expected(p_fixed_item_id uuid, p_expected_cents bigint) returns void
language plpgsql security definer set search_path = public, private, pg_temp as $$
declare current_owner uuid := private.require_owner();
begin
  if p_expected_cents is not null and p_expected_cents <= 0 then raise exception 'Invalid expected value'; end if;
  update public.fixed_items set expected_cents = p_expected_cents, updated_at = now()
  where id = p_fixed_item_id and owner_id = current_owner;
  if not found then raise exception 'Fixed item not available'; end if;
end;
$$;
revoke all on function public.set_fixed_item_expected(uuid, bigint) from public, anon;
grant execute on function public.set_fixed_item_expected(uuid, bigint) to authenticated;
