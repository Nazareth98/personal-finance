-- Balanco v3 - funcoes internas da sincronizacao (fase 3). Somente service_role (Edge Functions).
-- Guardam o bruto (IMP-01), o fato normalizado pelo dominio e as decisoes automaticas; nao decidem negocio.
-- Valores em centavos trafegam como texto no JSON (bigint exato). Somente ASCII (D-069).

-- Chaves do Pluggy (D-064): Client ID em private.pluggy_credentials, Client Secret no Vault.
create function public.internal_get_pluggy_credentials(p_owner uuid) returns table (client_id text, client_secret text)
language sql stable security definer set search_path = '' as $$
  select c.client_id, s.decrypted_secret
  from private.pluggy_credentials c
  join vault.decrypted_secrets s on s.id = c.secret_id
  where c.owner_id = p_owner;
$$;

create function public.internal_set_pluggy_credentials(p_owner uuid, p_client_id text, p_client_secret text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  existing uuid;
  secret uuid;
  tested timestamptz := now();
begin
  select secret_id into existing from private.pluggy_credentials where owner_id = p_owner;
  if existing is null then
    secret := vault.create_secret(p_client_secret, 'pluggy_client_secret_' || p_owner::text, 'Pluggy Client Secret (D-064)');
  else
    perform vault.update_secret(existing, p_client_secret);
    secret := existing;
  end if;
  insert into private.pluggy_credentials (owner_id, client_id, secret_id, tested_at, updated_at)
  values (p_owner, p_client_id, secret, tested, tested)
  on conflict (owner_id) do update set client_id = excluded.client_id, secret_id = excluded.secret_id, tested_at = tested, updated_at = tested;
  return tested;
end;
$$;

-- O unico proprietario da instancia (webhook e tarefas sem usuario logado).
create function public.internal_owner() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from config.profiles limit 1;
$$;

create function public.internal_upsert_connection(p_owner uuid, p_item_id text, p_connector_id integer, p_institution_name text,
  p_source_updated_at timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  saved config.connections%rowtype;
begin
  insert into config.connections (owner_id, item_id, connector_id, institution_name, last_source_updated_at)
  values (p_owner, p_item_id, p_connector_id, left(coalesce(nullif(trim(p_institution_name), ''), 'Banco conectado'), 100), p_source_updated_at)
  on conflict (owner_id, item_id) do update set connector_id = excluded.connector_id, institution_name = excluded.institution_name,
    last_source_updated_at = excluded.last_source_updated_at
  returning * into saved;
  return jsonb_build_object('id', saved.id, 'item_id', saved.item_id, 'last_success_at', saved.last_success_at, 'full_backfill_at', saved.full_backfill_at);
end;
$$;

create function public.internal_get_connection(p_owner uuid, p_connection uuid)
returns table (id uuid, item_id text, last_success_at timestamptz, full_backfill_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id, c.item_id, c.last_success_at, c.full_backfill_at from config.connections c where c.id = p_connection and c.owner_id = p_owner;
$$;

create function public.internal_start_sync(p_owner uuid, p_connection uuid, p_trigger text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  run uuid;
begin
  update config.connections set status = 'updating', last_attempt_at = now(), last_error = null
  where id = p_connection and owner_id = p_owner;
  if not found then raise exception 'connection_not_found' using errcode = '22023'; end if;
  begin
    insert into ops.sync_runs (owner_id, connection_id, trigger, status, started_at)
    values (p_owner, p_connection, p_trigger, 'running', now()) returning id into run;
  exception when unique_violation then
    raise exception 'sync_already_running' using errcode = '55P03';
  end;
  return run;
end;
$$;

-- p_counts: {items_received, facts_created, facts_updated, skipped, full}. p_error vazio = sucesso.
create function public.internal_finish_sync(p_run uuid, p_counts jsonb, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  finished timestamptz := now();
  target ops.sync_runs%rowtype;
begin
  update ops.sync_runs set status = case when p_error is null then 'succeeded' else 'failed' end,
    items_received = coalesce((p_counts->>'items_received')::integer, items_received),
    facts_created = coalesce((p_counts->>'facts_created')::integer, facts_created),
    facts_updated = coalesce((p_counts->>'facts_updated')::integer, facts_updated),
    skipped = coalesce((p_counts->>'skipped')::integer, skipped),
    error_code = case when p_error is null then null else left(split_part(p_error, ':', 1), 80) end,
    error_message = left(p_error, 240), finished_at = finished
  where id = p_run returning * into target;
  if target.id is null then raise exception 'sync_run_not_found' using errcode = '22023'; end if;
  update config.connections set
    status = case when p_error is null then 'ready' when p_error = 'pluggy_login_required' then 'login_required' else 'error' end,
    last_error = left(p_error, 240),
    last_success_at = case when p_error is null then finished else last_success_at end,
    full_backfill_at = case when p_error is null and coalesce((p_counts->>'full')::boolean, false) then finished else full_backfill_at end
  where id = target.connection_id;
end;
$$;

-- Contas do provedor: cria a conta do app na primeira vez; depois so atualiza o bruto, o banco e os limites.
-- O ciclo do provedor so entra onde voce nao definiu o seu (CON-03).
-- p_accounts: [{external_id, name, kind, bank_id, closing_day, due_day, limit_cents, available_cents, payload}]
create function public.internal_sync_accounts(p_owner uuid, p_connection uuid, p_accounts jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  item jsonb;
  provider raw.provider_accounts%rowtype;
  new_account uuid;
  account_kind text;
  result jsonb := '[]'::jsonb;
begin
  for item in select * from jsonb_array_elements(p_accounts) loop
    select * into provider from raw.provider_accounts where owner_id = p_owner and external_id = item->>'external_id';
    if provider.id is null then
      insert into config.accounts (owner_id, connection_id, name, kind, bank_id)
      values (p_owner, p_connection, item->>'name', item->>'kind', (item->>'bank_id')::integer) returning id into new_account;
      insert into raw.provider_accounts (owner_id, connection_id, external_id, account_id, payload)
      values (p_owner, p_connection, item->>'external_id', new_account, item->'payload') returning * into provider;
    else
      update raw.provider_accounts set payload = item->'payload', last_seen_at = now() where id = provider.id;
      update config.accounts set bank_id = coalesce(bank_id, (item->>'bank_id')::integer), connection_id = p_connection
      where id = provider.account_id;
    end if;
    select a.kind into account_kind from config.accounts a where a.id = provider.account_id;
    if account_kind = 'credit_card' then
      insert into config.cards (account_id, owner_id) values (provider.account_id, p_owner) on conflict (account_id) do nothing;
      update config.cards set
        closing_day = case when cycle_source is distinct from 'owner' and item ? 'closing_day' then (item->>'closing_day')::smallint else closing_day end,
        due_day = case when cycle_source is distinct from 'owner' and item ? 'due_day' then (item->>'due_day')::smallint else due_day end,
        cycle_source = case when cycle_source is distinct from 'owner' and item ? 'closing_day' then 'provider' else cycle_source end,
        limit_cents = coalesce((item->>'limit_cents')::bigint, limit_cents),
        available_cents = coalesce((item->>'available_cents')::bigint, available_cents),
        limit_updated_at = case when item ? 'available_cents' then now() else limit_updated_at end
      where account_id = provider.account_id;
    end if;
    result := result || jsonb_build_object('external_id', provider.external_id, 'account_id', provider.account_id,
      'provider_account_id', provider.id, 'kind', account_kind);
  end loop;
  return result;
end;
$$;

-- p_bills: [{external_id, due_date, payload}] de uma conta de cartao do provedor (COMP-03).
create function public.internal_sync_bills(p_owner uuid, p_provider_account uuid, p_bills jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  total integer;
begin
  insert into raw.provider_bills (owner_id, provider_account_id, external_id, due_date, payload)
  select p_owner, p_provider_account, b->>'external_id', (b->>'due_date')::date, b->'payload' from jsonb_array_elements(p_bills) b
  on conflict (owner_id, external_id) do update set due_date = excluded.due_date, payload = excluded.payload, last_seen_at = now();
  get diagnostics total = row_count;
  update ledger.facts f set bill_due_date = b.due_date
  from raw.provider_bills b
  where f.owner_id = p_owner and b.owner_id = p_owner and b.provider_account_id = p_provider_account
    and f.bill_external_id = b.external_id and f.bill_due_date is distinct from b.due_date;
  return total;
end;
$$;

-- Itens do provedor de uma conta: bruto inteiro + fato normalizado pelo dominio (IMP-01). Item que volta deixa de estar apagado.
-- p_items: [{external_id, payload, fact: {description, amount_cents, date, occurred_at, provider_category, operation_type,
--   merchant, bill_external_id, installment_number, installment_total, original_external_id}}]
create function public.internal_sync_items(p_owner uuid, p_provider_account uuid, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  item jsonb;
  fact jsonb;
  raw_id uuid;
  target_account uuid;
  inserted boolean;
  created integer := 0;
  updated integer := 0;
begin
  select account_id into target_account from raw.provider_accounts where id = p_provider_account and owner_id = p_owner;
  if target_account is null then raise exception 'provider_account_not_found' using errcode = '22023'; end if;
  for item in select * from jsonb_array_elements(p_items) loop
    fact := item->'fact';
    insert into raw.provider_items (owner_id, provider_account_id, external_id, payload)
    values (p_owner, p_provider_account, item->>'external_id', item->'payload')
    on conflict (owner_id, external_id) do update set payload = excluded.payload, last_seen_at = now(), deleted_at = null
    returning id into raw_id;
    insert into ledger.facts (owner_id, account_id, source, provider_item_id, description, amount_cents, date, occurred_at,
      provider_category, operation_type, merchant, bill_external_id, bill_due_date, installment_number, installment_total)
    values (p_owner, target_account, 'pluggy', raw_id, fact->>'description', (fact->>'amount_cents')::bigint, (fact->>'date')::date,
      (fact->>'occurred_at')::timestamptz, fact->>'provider_category', fact->>'operation_type', fact->>'merchant',
      fact->>'bill_external_id',
      (select b.due_date from raw.provider_bills b where b.owner_id = p_owner and b.external_id = fact->>'bill_external_id'),
      (fact->>'installment_number')::smallint, (fact->>'installment_total')::smallint)
    on conflict (provider_item_id) do update set description = excluded.description, amount_cents = excluded.amount_cents,
      date = excluded.date, occurred_at = coalesce(excluded.occurred_at, ledger.facts.occurred_at),
      provider_category = excluded.provider_category, operation_type = excluded.operation_type, merchant = excluded.merchant,
      bill_external_id = excluded.bill_external_id, bill_due_date = excluded.bill_due_date,
      installment_number = excluded.installment_number, installment_total = excluded.installment_total
    returning (xmax = 0) into inserted;
    if inserted then created := created + 1; else updated := updated + 1; end if;
  end loop;
  -- Estorno ligado a compra original (LIV-06), inclusive quando a original chega depois.
  update ledger.facts f set original_fact_id = o.id
  from raw.provider_items i
  join raw.provider_items oi on oi.owner_id = i.owner_id and oi.external_id = i.payload->'creditCardMetadata'->>'originalTransactionId'
  join ledger.facts o on o.provider_item_id = oi.id
  where f.owner_id = p_owner and f.provider_item_id = i.id and f.original_fact_id is null and i.owner_id = p_owner;
  return jsonb_build_object('created', created, 'updated', updated);
end;
$$;

-- Item apagado ou trocado pelo provedor: some das telas, as decisoes ficam (BANCO.md).
create function public.internal_mark_items_deleted(p_owner uuid, p_external_ids text[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  total integer;
begin
  update raw.provider_items set deleted_at = now()
  where owner_id = p_owner and external_id = any(p_external_ids) and deleted_at is null;
  get diagnostics total = row_count;
  return total;
end;
$$;

-- Tudo o que o dominio precisa para calcular decisoes automaticas, num JSON so (uma instancia, um dono).
create function public.internal_ledger_snapshot(p_owner uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'profile', (select jsonb_build_object('holder_name', holder_name) from config.profiles where id = p_owner),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'bank_id', a.bank_id, 'connection_id', a.connection_id,
      'closing_day', c.closing_day, 'due_day', c.due_day, 'limit_cents', c.limit_cents::text, 'available_cents', c.available_cents::text))
      from config.accounts a left join config.cards c on c.account_id = a.id where a.owner_id = p_owner), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'applicability', applicability))
      from config.categories where (owner_id is null or owner_id = p_owner) and archived_at is null), '[]'::jsonb),
    'rules', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'category_id', category_id, 'kind', kind, 'value', value, 'weight_bp', weight_bp))
      from config.classification_rules where owner_id = p_owner and enabled), '[]'::jsonb),
    'fixed_items', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'nature', nature, 'category_id', category_id,
      'match_key', match_key, 'expected_cents', expected_cents::text, 'ended_at', ended_at))
      from config.fixed_items where owner_id = p_owner), '[]'::jsonb),
    'facts', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'account_id', f.account_id, 'source', f.source,
      'description', f.description, 'amount_cents', f.amount_cents::text, 'date', f.date, 'provider_category', f.provider_category,
      'operation_type', f.operation_type, 'merchant', f.merchant, 'bill_external_id', f.bill_external_id, 'bill_due_date', f.bill_due_date,
      'installment_number', f.installment_number, 'installment_total', f.installment_total, 'original_fact_id', f.original_fact_id))
      from ledger.facts f left join raw.provider_items i on i.id = f.provider_item_id
      where f.owner_id = p_owner and i.deleted_at is null), '[]'::jsonb),
    'decisions', coalesce((select jsonb_agg(jsonb_build_object('fact_id', fact_id, 'kind', kind, 'author', author, 'created_at', created_at,
      'reason', reason, 'nature', nature, 'counterpart_fact_id', counterpart_fact_id, 'outside_app', outside_app,
      'awaiting_counterpart', awaiting_counterpart, 'statement_card_account_id', statement_card_account_id,
      'statement_competence', statement_competence, 'savings_box_id', savings_box_id, 'linked_to_fact_id', linked_to_fact_id,
      'split_transfer_cents', split_transfer_cents::text, 'split_category_id', split_category_id, 'category_id', category_id,
      'confidence_bp', confidence_bp, 'fixed_item_id', fixed_item_id, 'receivable_cents', receivable_cents::text,
      'receivable_bp', receivable_bp, 'same_as_fact_id', same_as_fact_id) order by created_at)
      from ledger.decisions where owner_id = p_owner), '[]'::jsonb),
    'statement_marks', coalesce((select jsonb_agg(jsonb_build_object('card_account_id', card_account_id, 'competence', competence))
      from ledger.statement_marks where owner_id = p_owner), '[]'::jsonb)
  );
$$;

-- Decisoes automaticas calculadas pelo dominio. Nunca onde o dono ja decidiu aquele tipo (GER-03).
-- p_items: [{fact_id, kind, reason, ...colunas do tipo, confidence_bp, explanation}]
create function public.internal_record_auto_decisions(p_owner uuid, p_items jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  item jsonb;
  total integer := 0;
begin
  for item in select * from jsonb_array_elements(p_items) loop
    continue when exists (select 1 from ledger.decisions d where d.fact_id = (item->>'fact_id')::uuid and d.kind = item->>'kind' and d.author = 'owner');
    insert into ledger.decisions (owner_id, fact_id, kind, author, reason, nature, counterpart_fact_id, outside_app,
      awaiting_counterpart, statement_card_account_id, statement_competence, savings_box_id, linked_to_fact_id,
      split_transfer_cents, split_category_id, category_id, confidence_bp, explanation, fixed_item_id)
    values (p_owner, (item->>'fact_id')::uuid, item->>'kind', 'auto', left(item->>'reason', 120), item->>'nature',
      (item->>'counterpart_fact_id')::uuid, (item->>'outside_app')::boolean, (item->>'awaiting_counterpart')::boolean,
      (item->>'statement_card_account_id')::uuid, item->>'statement_competence', (item->>'savings_box_id')::uuid,
      (item->>'linked_to_fact_id')::uuid, (item->>'split_transfer_cents')::bigint, item->>'split_category_id',
      item->>'category_id', (item->>'confidence_bp')::integer, item->'explanation', (item->>'fixed_item_id')::uuid);
    total := total + 1;
  end loop;
  return total;
end;
$$;

revoke all on function public.internal_get_pluggy_credentials(uuid), public.internal_set_pluggy_credentials(uuid, text, text),
  public.internal_owner(), public.internal_upsert_connection(uuid, text, integer, text, timestamptz), public.internal_get_connection(uuid, uuid),
  public.internal_start_sync(uuid, uuid, text), public.internal_finish_sync(uuid, jsonb, text),
  public.internal_sync_accounts(uuid, uuid, jsonb), public.internal_sync_bills(uuid, uuid, jsonb),
  public.internal_sync_items(uuid, uuid, jsonb), public.internal_mark_items_deleted(uuid, text[]),
  public.internal_ledger_snapshot(uuid), public.internal_record_auto_decisions(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.internal_get_pluggy_credentials(uuid), public.internal_set_pluggy_credentials(uuid, text, text),
  public.internal_owner(), public.internal_upsert_connection(uuid, text, integer, text, timestamptz), public.internal_get_connection(uuid, uuid),
  public.internal_start_sync(uuid, uuid, text), public.internal_finish_sync(uuid, jsonb, text),
  public.internal_sync_accounts(uuid, uuid, jsonb), public.internal_sync_bills(uuid, uuid, jsonb),
  public.internal_sync_items(uuid, uuid, jsonb), public.internal_mark_items_deleted(uuid, text[]),
  public.internal_ledger_snapshot(uuid), public.internal_record_auto_decisions(uuid, jsonb)
  to service_role;
