-- Balanco v3 - nova movimentacao (V3-014). Somente ASCII (D-069).
-- Grava lancamentos manuais e as decisoes do dono sobre eles numa so transacao: transferencia com os dois lados
-- ligados, compra parcelada (1a parcela), rateio e ajuste. Os ids vem do app para as decisoes poderem se referir a
-- lancamentos criados na mesma chamada. Cada fato: {id, account_id, date, amount_cents, description,
-- installment_number?, installment_total?}. Decisoes: o mesmo formato de record_decisions.
create function public.create_manual_entries(p_facts jsonb, p_decisions jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
  item jsonb;
  total integer := 0;
begin
  if jsonb_typeof(p_facts) is distinct from 'array' or not (jsonb_array_length(p_facts) between 1 and 10) then
    raise exception 'invalid_batch' using errcode = '22023';
  end if;
  for item in select * from jsonb_array_elements(p_facts) loop
    if not exists (select 1 from config.accounts a where a.id = (item->>'account_id')::uuid and a.owner_id = current_owner and a.archived_at is null) then
      raise exception 'account_not_found' using errcode = '22023';
    end if;
    if coalesce((item->>'amount_cents')::bigint, 0) = 0 or char_length(trim(coalesce(item->>'description', ''))) not between 1 and 120 then
      raise exception 'invalid_manual_fact' using errcode = '22023';
    end if;
    insert into ledger.facts (id, owner_id, account_id, source, description, amount_cents, date, installment_number, installment_total)
    values ((item->>'id')::uuid, current_owner, (item->>'account_id')::uuid, 'manual', trim(item->>'description'),
      (item->>'amount_cents')::bigint, (item->>'date')::date, (item->>'installment_number')::smallint, (item->>'installment_total')::smallint);
    total := total + 1;
  end loop;
  if jsonb_typeof(p_decisions) = 'array' and jsonb_array_length(p_decisions) > 0 then
    perform public.record_decisions(p_decisions);
  end if;
  return total;
end;
$$;

revoke all on function public.create_manual_entries(jsonb, jsonb) from public, anon;
grant execute on function public.create_manual_entries(jsonb, jsonb) to authenticated, service_role;
