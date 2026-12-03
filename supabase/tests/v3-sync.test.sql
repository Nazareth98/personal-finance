-- Testes das funcoes internas da sincronizacao (20270102000000_v3_sync.sql).
\set ON_ERROR_STOP on
\set QUIET on
\ir helpers.psql

insert into auth.users values ('00000000-0000-0000-0000-00000000000a', 'dono@example.com');
\set owner '''00000000-0000-0000-0000-00000000000a'''

-- 1. So o service_role chama as funcoes internas
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'authenticated');
select pg_temp.expect_error('select public.internal_owner()', 'permission denied');
select pg_temp.expect_error('select public.internal_ledger_snapshot(''00000000-0000-0000-0000-00000000000a'')', 'permission denied');
reset role;
select pg_temp.as_user(null, 'anon');
select pg_temp.expect_error('select public.internal_owner()', 'permission denied');
reset role;

select pg_temp.as_user(null, 'service_role');
select pg_temp.check(public.internal_owner() = :owner, 'dono da instancia');

-- 2. Chaves do Pluggy: segredo no Vault, nunca na tabela
select public.internal_set_pluggy_credentials(:owner, 'client-id-12345', 'segredo-1') is not null;
select public.internal_set_pluggy_credentials(:owner, 'client-id-67890', 'segredo-2') is not null;
select pg_temp.check((select client_id = 'client-id-67890' and client_secret = 'segredo-2' from public.internal_get_pluggy_credentials(:owner)), 'chaves atualizadas');
reset role;
select pg_temp.check((select count(*) = 1 from vault.secrets), 'um segredo so, atualizado no lugar');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'authenticated');
select pg_temp.check((select configured and client_id_suffix = '7890' from public.pluggy_credentials_status()), 'status sem o segredo');
reset role;

-- 3. Conexao, execucao e contas
select pg_temp.as_user(null, 'service_role');
create temp table ctx as select (public.internal_upsert_connection(:owner, 'item-1', 200, 'MeuPluggy', null)->>'id')::uuid as connection;
grant select on ctx to public;
select pg_temp.check((select (public.internal_upsert_connection(:owner, 'item-1', 200, 'MeuPluggy', now())->>'id')::uuid = connection from ctx), 'conexao idempotente');
select pg_temp.check((select item_id = 'item-1' from public.internal_get_connection(:owner, (select connection from ctx))), 'conexao por id');
create temp table run as select public.internal_start_sync(:owner, (select connection from ctx), 'initial') as id;
grant select on run to public;
select pg_temp.expect_error(format('select public.internal_start_sync(%L, %L, %L)', :owner, (select connection from ctx), 'manual'), 'sync_already_running');
create temp table accounts as select jsonb_array_elements(public.internal_sync_accounts(:owner, (select connection from ctx), jsonb_build_array(
  jsonb_build_object('external_id', 'acc-1', 'name', 'Conta Itau', 'kind', 'checking', 'bank_id', 201, 'payload', '{"id": "acc-1"}'::jsonb),
  jsonb_build_object('external_id', 'card-1', 'name', 'Cartao', 'kind', 'credit_card', 'closing_day', 8, 'due_day', 15,
    'limit_cents', '500000', 'available_cents', '320000', 'payload', '{"id": "card-1"}'::jsonb)))) as row;
grant select on accounts to public;
select pg_temp.check((select count(*) = 2 from config.accounts), 'contas criadas');
select pg_temp.check((select closing_day = 8 and cycle_source = 'provider' and available_cents = 320000 from config.cards), 'ciclo e limite do provedor');
reset role;

-- CON-03: ciclo do dono nao e sobrescrito pela sincronizacao
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'authenticated');
select public.update_account((select (row->>'account_id')::uuid from accounts where row->>'external_id' = 'acc-1'), 'Minha conta', 1000);
select public.set_card_cycle((select (row->>'account_id')::uuid from accounts where row->>'external_id' = 'card-1'), 10::smallint, 20::smallint);
reset role;
select pg_temp.as_user(null, 'service_role');
select public.internal_sync_accounts(:owner, (select connection from ctx), jsonb_build_array(
  jsonb_build_object('external_id', 'acc-1', 'name', 'Conta Itau', 'kind', 'checking', 'payload', '{"id": "acc-1", "v": 2}'::jsonb),
  jsonb_build_object('external_id', 'card-1', 'name', 'Cartao', 'kind', 'credit_card', 'closing_day', 8, 'due_day', 15,
    'available_cents', '100000', 'payload', '{"id": "card-1"}'::jsonb)));
select pg_temp.check((select closing_day = 10 and due_day = 20 and cycle_source = 'owner' and available_cents = 100000 from config.cards), 'ciclo do dono mantido, limite atualizado');
select pg_temp.check((select name = 'Minha conta' from config.accounts where kind = 'checking'), 'nome dado pelo dono mantido');
select pg_temp.check((select count(*) = 2 from raw.provider_accounts), 'sem conta duplicada');

-- 4. Itens: bruto inteiro + fato; de novo atualiza sem duplicar (GER-04); estorno liga na original que chega depois
select pg_temp.check((select public.internal_sync_items(:owner, (select (row->>'provider_account_id')::uuid from accounts where row->>'external_id' = 'card-1'),
  jsonb_build_array(jsonb_build_object('external_id', 'estorno-1', 'payload', '{"id": "estorno-1", "creditCardMetadata": {"originalTransactionId": "compra-1"}}'::jsonb,
    'fact', jsonb_build_object('description', 'ESTORNO LOJA', 'amount_cents', '5000', 'date', '2026-11-20'))))->>'created') = '1', 'estorno criado');
select public.internal_sync_bills(:owner, (select (row->>'provider_account_id')::uuid from accounts where row->>'external_id' = 'card-1'),
  '[{"external_id": "bill-1", "due_date": "2026-12-16", "payload": {"id": "bill-1"}}]'::jsonb);
select pg_temp.check((select public.internal_sync_items(:owner, (select (row->>'provider_account_id')::uuid from accounts where row->>'external_id' = 'card-1'),
  jsonb_build_array(jsonb_build_object('external_id', 'compra-1', 'payload', '{"id": "compra-1", "qualquer": [1, 2]}'::jsonb,
    'fact', jsonb_build_object('description', 'LOJA 01/03', 'amount_cents', '-15000', 'date', '2026-11-01', 'bill_external_id', 'bill-1',
      'installment_number', 1, 'installment_total', 3, 'occurred_at', '2026-11-01T13:00:00Z'))))->>'created') = '1', 'compra criada');
select pg_temp.check((select payload->'qualquer' = '[1, 2]'::jsonb from raw.provider_items where external_id = 'compra-1'), 'IMP-01: bruto inteiro');
select pg_temp.check((select f.original_fact_id = o.id from ledger.facts f, ledger.facts o where f.description = 'ESTORNO LOJA' and o.description = 'LOJA 01/03'), 'LIV-06: estorno ligado');
select pg_temp.check((select bill_due_date = '2026-12-16' from ledger.facts where description = 'LOJA 01/03'), 'COMP-03: vencimento da fatura do banco');
select pg_temp.check((select public.internal_sync_items(:owner, (select (row->>'provider_account_id')::uuid from accounts where row->>'external_id' = 'card-1'),
  jsonb_build_array(jsonb_build_object('external_id', 'compra-1', 'payload', '{"id": "compra-1"}'::jsonb,
    'fact', jsonb_build_object('description', 'LOJA 01/03', 'amount_cents', '-15001', 'date', '2026-11-01', 'bill_external_id', 'bill-1'))))->>'updated') = '1', 'atualizado');
select pg_temp.check((select count(*) = 2 from ledger.facts), 'GER-04: sem duplicar');
select pg_temp.check((select amount_cents = -15001 and occurred_at is not null from ledger.facts where description = 'LOJA 01/03'), 'renormalizado, hora mantida');

-- 5. Decisoes automaticas: nunca sobre a do dono (GER-03)
select pg_temp.check(public.internal_record_auto_decisions(:owner, jsonb_build_array(
  jsonb_build_object('fact_id', (select id from ledger.facts where description = 'LOJA 01/03'), 'kind', 'category', 'reason', 'CLA-02',
    'category_id', 'leisure', 'confidence_bp', 9500, 'explanation', '{"version": "rules-v3"}'::jsonb))) = 1, 'automatica gravada');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'authenticated');
select public.record_decisions(jsonb_build_array(jsonb_build_object('fact_id', (select id from public.facts where description = 'LOJA 01/03'),
  'kind', 'category', 'category_id', 'groceries')));
reset role;
select pg_temp.as_user(null, 'service_role');
select pg_temp.check(public.internal_record_auto_decisions(:owner, jsonb_build_array(
  jsonb_build_object('fact_id', (select id from ledger.facts where description = 'LOJA 01/03'), 'kind', 'category', 'reason', 'CLA-02',
    'category_id', 'travel', 'confidence_bp', 9500))) = 0, 'GER-03: recusada onde o dono decidiu');

-- 6. Snapshot e item apagado
select pg_temp.check((select jsonb_array_length(s->'facts') = 2 and jsonb_array_length(s->'decisions') = 2 and jsonb_array_length(s->'accounts') = 2
  and (s->'facts'->0->>'amount_cents') ~ '^-?[0-9]+$' from (select public.internal_ledger_snapshot(:owner) as s) x), 'snapshot completo, centavos como texto');
select pg_temp.check(public.internal_mark_items_deleted(:owner, array['estorno-1']) = 1, 'item apagado');
select pg_temp.check((select jsonb_array_length(public.internal_ledger_snapshot(:owner)->'facts') = 1), 'apagado fora do snapshot');

-- 7. Fim da execucao: conexao pronta e com a sincronizacao completa registrada
select public.internal_finish_sync((select id from run), '{"items_received": 3, "facts_created": 2, "facts_updated": 1, "skipped": 0, "full": true}', null);
select pg_temp.check((select status = 'ready' and last_success_at is not null and full_backfill_at is not null from config.connections), 'conexao pronta');
select pg_temp.check((select status = 'succeeded' and facts_created = 2 from ops.sync_runs), 'execucao registrada');
create temp table run2 as select public.internal_start_sync(:owner, (select connection from ctx), 'manual') as id;
select public.internal_finish_sync((select id from run2), '{}', 'pluggy_login_required');
select pg_temp.check((select status = 'login_required' from config.connections), 'login pendente');
reset role;
\echo 'v3 sync: todos os testes passaram'
