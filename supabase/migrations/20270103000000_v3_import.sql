-- Balanco v3 - importacao da v2 (fase 4, docs/v3/MIGRACAO.md). Somente service_role.
-- 1) internal_stage_v2_import guarda o JSON exportado da v2 (scripts/migrate-v2-to-v3/export-v2.sql).
-- 2) internal_apply_v2_import reaplica no dono da v3: configuracao, lancamentos manuais e decisoes do dono casadas pelo
--    id externo do Pluggy (MIG-01); vinculo automatico de fixo vira provavel fixo (MIG-02). Pode rodar de novo: so
--    acrescenta o que ainda falta e nunca passa por cima de decisao do dono. Somente ASCII (D-069).

create table ops.v2_imports (
  id uuid primary key default gen_random_uuid(),
  payload jsonb not null check (payload->>'version' = '1'),
  staged_at timestamptz not null default now(),
  applied_at timestamptz,
  report jsonb
);

-- De-para estavel entre ids da v2 e da v3 (fixos, caixinhas, contas e lancamentos manuais).
create table ops.v2_import_map (
  owner_id uuid not null references config.profiles(id) on delete cascade,
  kind text not null check (kind in ('fixed_item', 'savings_box', 'account', 'manual_fact')),
  old_ref text not null,
  new_id uuid not null,
  primary key (owner_id, kind, old_ref)
);

alter table ops.v2_imports enable row level security;
alter table ops.v2_import_map enable row level security;
revoke all on ops.v2_imports, ops.v2_import_map from public, anon, authenticated;
grant all on ops.v2_imports, ops.v2_import_map to service_role;

create function public.internal_stage_v2_import(p_payload jsonb) returns uuid
language sql security definer set search_path = '' as $$
  insert into ops.v2_imports (payload) values (p_payload) returning id;
$$;

-- Lancamento da v3 a partir da referencia da v2: id externo do Pluggy ou "m:<id>" do manual.
create function private.v2_fact(p_owner uuid, p_ref text) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select f.id from raw.provider_items i join ledger.facts f on f.provider_item_id = i.id
      where i.owner_id = p_owner and i.external_id = p_ref and i.deleted_at is null),
    (select m.new_id from ops.v2_import_map m where m.owner_id = p_owner and m.kind = 'manual_fact' and m.old_ref = p_ref));
$$;

create function private.v2_account(p_owner uuid, p_ref text) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select pa.account_id from raw.provider_accounts pa where pa.owner_id = p_owner and pa.external_id = p_ref),
    (select m.new_id from ops.v2_import_map m where m.owner_id = p_owner and m.kind = 'account' and m.old_ref = p_ref));
$$;

create function private.v2_mapped(p_owner uuid, p_kind text, p_ref text) returns uuid
language sql stable security definer set search_path = '' as $$
  select new_id from ops.v2_import_map where owner_id = p_owner and kind = p_kind and old_ref = p_ref;
$$;

create function public.internal_apply_v2_import(p_owner uuid, p_import uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  data jsonb;
  item jsonb;
  v_new uuid;
  target uuid;
  other uuid;
  account uuid;
  counts jsonb := '{}'::jsonb;
  unmatched jsonb := '[]'::jsonb;
  v_report jsonb;
begin
  select payload into data from ops.v2_imports where id = p_import;
  if data is null then raise exception 'import_not_found' using errcode = '22023'; end if;
  if not exists (select 1 from config.profiles where id = p_owner) then raise exception 'owner_required' using errcode = '22023'; end if;

  -- Perfil: so preenche o que ainda esta vazio na v3.
  update config.profiles set holder_name = coalesce(holder_name, data->'profile'->>'holder_name'),
    review_start_date = coalesce(review_start_date, (data->'profile'->>'review_start_date')::date)
  where id = p_owner;

  -- Categorias personalizadas (mesmos ids da v2).
  insert into config.categories (id, owner_id, name, applicability, icon_key, color_key, sort_order, archived_at)
  select c->>'id', p_owner, c->>'name', c->>'applicability', c->>'icon', c->>'color', 1000 + (c->>'sort')::integer,
    case when (c->>'archived')::boolean then now() end
  from jsonb_array_elements(data->'categories') c
  on conflict (id) do nothing;

  insert into config.budgets (owner_id, category_id, monthly_limit_cents)
  select p_owner, b->>'category', (b->>'cents')::bigint from jsonb_array_elements(data->'budgets') b
  where exists (select 1 from config.categories c where c.id = b->>'category' and c.applicability = 'expense')
  on conflict (owner_id, category_id) do nothing;

  -- Fixos e caixinhas: criados uma vez, lembrados no de-para.
  for item in select * from jsonb_array_elements(data->'fixed_items') loop
    continue when private.v2_mapped(p_owner, 'fixed_item', item->>'ref') is not null;
    insert into config.fixed_items (owner_id, name, nature, category_id, match_key, expected_cents, ended_at)
    values (p_owner, item->>'name', item->>'nature',
      (select c.id from config.categories c where c.id = item->>'category'), item->>'key', (item->>'expected')::bigint, (item->>'ended')::date)
    returning id into v_new;
    insert into ops.v2_import_map values (p_owner, 'fixed_item', item->>'ref', v_new);
  end loop;
  for item in select * from jsonb_array_elements(data->'savings_boxes') loop
    continue when private.v2_mapped(p_owner, 'savings_box', item->>'ref') is not null;
    insert into config.savings_boxes (owner_id, name, opening_balance_cents, target_cents, target_date, archived_at)
    values (p_owner, item->>'name', (item->>'opening')::bigint, (item->>'target')::bigint, (item->>'date')::date,
      case when (item->>'archived')::boolean then now() end)
    returning id into v_new;
    insert into ops.v2_import_map values (p_owner, 'savings_box', item->>'ref', v_new);
  end loop;

  -- Aprendizado da classificacao (CLA-03): regras habilitadas.
  insert into config.classification_rules (owner_id, category_id, kind, value, weight_bp, origin)
  select p_owner, r->>0, r->>1, r->>2, (r->>3)::integer, 'feedback' from jsonb_array_elements(data->'rules') r
  where exists (select 1 from config.categories c where c.id = r->>0)
    and not exists (select 1 from config.classification_rules x where x.owner_id = p_owner and x.kind = r->>1 and x.value = r->>2)
  on conflict do nothing;

  -- Contas: nome e saldo inicial dados pelo dono; contas manuais criadas.
  for item in select * from jsonb_array_elements(data->'accounts') loop
    account := private.v2_account(p_owner, item->>'ref');
    if account is null and (item->>'manual')::boolean then
      insert into config.accounts (owner_id, name, kind, opening_balance_cents)
      values (p_owner, item->>'name', item->>'kind', (item->>'opening')::bigint) returning id into account;
      insert into ops.v2_import_map values (p_owner, 'account', item->>'ref', account);
    elsif account is not null then
      update config.accounts set name = item->>'name', opening_balance_cents = (item->>'opening')::bigint,
        archived_at = case when (item->>'archived')::boolean then coalesce(archived_at, now()) end
      where id = account;
    else
      unmatched := unmatched || jsonb_build_object('account', item->>'ref');
    end if;
  end loop;

  -- Ciclo do cartao definido na v2 vale como do dono (CON-03).
  for item in select * from jsonb_array_elements(data->'cards') loop
    account := private.v2_account(p_owner, item->>'ref');
    continue when account is null or not exists (select 1 from config.accounts a where a.id = account and a.kind = 'credit_card');
    insert into config.cards (account_id, owner_id, closing_day, due_day, cycle_source, limit_cents)
    values (account, p_owner, (item->>'closing')::smallint, (item->>'due')::smallint, 'owner', (item->>'limit')::bigint)
    on conflict (account_id) do update set closing_day = excluded.closing_day, due_day = excluded.due_day, cycle_source = 'owner',
      limit_cents = coalesce(config.cards.limit_cents, excluded.limit_cents);
  end loop;

  -- Lancamentos manuais (LIV-08): fatos manuais na conta correspondente.
  for item in select * from jsonb_array_elements(data->'manual_facts') loop
    continue when private.v2_mapped(p_owner, 'manual_fact', item->>'ref') is not null;
    account := private.v2_account(p_owner, item->>'account');
    if account is null then unmatched := unmatched || jsonb_build_object('manual_fact', item->>'ref'); continue; end if;
    insert into ledger.facts (owner_id, account_id, source, description, amount_cents, date)
    values (p_owner, account, 'manual', left(item->>'description', 120), (item->>'cents')::bigint, (item->>'date')::date)
    returning id into v_new;
    insert into ops.v2_import_map values (p_owner, 'manual_fact', item->>'ref', v_new);
  end loop;

  -- MIG-01: categoria confirmada.
  counts := counts || jsonb_build_object('category', 0, 'category_unmatched', 0);
  for item in select * from jsonb_array_elements(data->'category') loop
    target := private.v2_fact(p_owner, item->>0);
    if target is null or not exists (select 1 from config.categories c where c.id = item->>1) then
      counts := jsonb_set(counts, '{category_unmatched}', to_jsonb((counts->>'category_unmatched')::integer + 1));
      if jsonb_array_length(unmatched) < 200 then unmatched := unmatched || jsonb_build_object('category', item->>0); end if;
      continue;
    end if;
    continue when exists (select 1 from ledger.decisions d where d.fact_id = target and d.kind = 'category' and d.author = 'owner');
    insert into ledger.decisions (owner_id, fact_id, kind, author, reason, category_id)
    values (p_owner, target, 'category', 'owner', 'MIG-01', item->>1);
    counts := jsonb_set(counts, '{category}', to_jsonb((counts->>'category')::integer + 1));
  end loop;

  -- MIG-01: natureza e vinculos do dono.
  counts := counts || jsonb_build_object('nature', 0, 'nature_unmatched', 0);
  for item in select * from jsonb_array_elements(data->'nature') loop
    target := private.v2_fact(p_owner, item->>'t');
    other := case when item ? 'cp' then private.v2_fact(p_owner, item->>'cp') end;
    account := case when item ? 'card' then private.v2_account(p_owner, item->>'card') end;
    if target is null or (item ? 'cp' and other is null) or (item ? 'card' and account is null)
       or (item ? 'box' and private.v2_mapped(p_owner, 'savings_box', item->>'box') is null) then
      counts := jsonb_set(counts, '{nature_unmatched}', to_jsonb((counts->>'nature_unmatched')::integer + 1));
      if jsonb_array_length(unmatched) < 200 then unmatched := unmatched || jsonb_build_object('nature', item->>'t'); end if;
      continue;
    end if;
    continue when exists (select 1 from ledger.decisions d where d.fact_id = target and d.kind = 'nature' and d.author = 'owner');
    insert into ledger.decisions (owner_id, fact_id, kind, author, reason, nature, counterpart_fact_id, outside_app,
      statement_card_account_id, statement_competence, savings_box_id)
    values (p_owner, target, 'nature', 'owner', 'MIG-01', item->>'n', other, case when (item->>'out')::boolean then true end,
      account, case when account is not null then item->>'comp' end, private.v2_mapped(p_owner, 'savings_box', item->>'box'));
    counts := jsonb_set(counts, '{nature}', to_jsonb((counts->>'nature')::integer + 1));
  end loop;

  -- Fixos: do dono continua do dono (MIG-01); automatico vira provavel fixo para confirmar (MIG-02).
  counts := counts || jsonb_build_object('fixed', 0, 'fixed_unmatched', 0);
  for item in select * from jsonb_array_elements(data->'fixed') loop
    target := private.v2_fact(p_owner, item->>0);
    v_new := private.v2_mapped(p_owner, 'fixed_item', item->>1);
    if target is null or v_new is null then
      counts := jsonb_set(counts, '{fixed_unmatched}', to_jsonb((counts->>'fixed_unmatched')::integer + 1));
      continue;
    end if;
    continue when exists (select 1 from ledger.decisions d where d.fact_id = target and d.kind = 'fixed'
      and (d.author = 'owner' or item->>2 <> 'owner'));
    insert into ledger.decisions (owner_id, fact_id, kind, author, reason, fixed_item_id)
    values (p_owner, target, 'fixed', case when item->>2 = 'owner' then 'owner' else 'auto' end,
      case when item->>2 = 'owner' then 'MIG-01' else 'MIG-02' end, v_new);
    counts := jsonb_set(counts, '{fixed}', to_jsonb((counts->>'fixed')::integer + 1));
  end loop;

  -- Faturas marcadas como pagas (FAT-07).
  insert into ledger.statement_marks (owner_id, card_account_id, competence)
  select p_owner, private.v2_account(p_owner, s->>0), s->>1 from jsonb_array_elements(data->'settled') s
  where private.v2_account(p_owner, s->>0) is not null
  on conflict do nothing;

  v_report := counts || jsonb_build_object('unmatched_sample', unmatched, 'applied_at', now());
  update ops.v2_imports set applied_at = now(), report = v_report where id = p_import;
  return v_report;
end;
$$;

-- Totais da v2 guardados na exportacao, para a conferencia (MIG-03).
create function public.internal_v2_import_totals(p_import uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select payload->'totals' from ops.v2_imports where id = p_import;
$$;

revoke all on function public.internal_stage_v2_import(jsonb), public.internal_apply_v2_import(uuid, uuid), public.internal_v2_import_totals(uuid),
  private.v2_fact(uuid, text), private.v2_account(uuid, text), private.v2_mapped(uuid, text, text) from public, anon, authenticated;
grant execute on function public.internal_stage_v2_import(jsonb), public.internal_apply_v2_import(uuid, uuid), public.internal_v2_import_totals(uuid),
  private.v2_fact(uuid, text), private.v2_account(uuid, text), private.v2_mapped(uuid, text, text) to service_role;
