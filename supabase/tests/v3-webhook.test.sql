-- Testes do webhook (20270106000000_v3_webhook.sql), com dados sinteticos.
\set ON_ERROR_STOP on
\set QUIET on
\ir helpers.psql

insert into auth.users values ('00000000-0000-0000-0000-00000000000a', 'dono@example.com');
insert into auth.users values ('00000000-0000-0000-0000-00000000000b', 'outro@example.com');

-- sem configuracao: nenhum segredo vale, status mostra desligado
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'authenticated');
select pg_temp.check((select configured = false and events_7d = 0 from public.webhook_status()), 'desligado numa instancia nova');
select pg_temp.expect_error($$select public.internal_check_webhook_secret('x')$$, 'permission denied');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b', 'authenticated');
select pg_temp.expect_error($$select * from public.webhook_status()$$, 'owner');
reset role;

select pg_temp.as_user(null, 'service_role');
select pg_temp.check((select count(*) = 0 from public.internal_check_webhook_secret(repeat('a', 64))), 'sem configuracao, nada confere');
select public.internal_set_webhook('00000000-0000-0000-0000-00000000000a',
  encode(sha256(convert_to(repeat('s', 64), 'UTF8')), 'hex'), 'manual', null);
select pg_temp.check((select owner_id = '00000000-0000-0000-0000-00000000000a' from public.internal_check_webhook_secret(repeat('s', 64))), 'segredo certo confere');
select pg_temp.check((select count(*) = 0 from public.internal_check_webhook_secret(repeat('t', 64))), 'segredo errado nao confere');
select pg_temp.check((select count(*) = 0 from public.internal_check_webhook_secret(null)), 'sem cabecalho nao confere');
-- segredo novo invalida o anterior
select public.internal_set_webhook('00000000-0000-0000-0000-00000000000a',
  encode(sha256(convert_to(repeat('n', 64), 'UTF8')), 'hex'), 'api', 'wh-1');
select pg_temp.check((select count(*) = 0 from public.internal_check_webhook_secret(repeat('s', 64))), 'segredo antigo deixa de valer');
reset role;
select pg_temp.check((select count(*) = 1 from private.webhook_config), 'uma configuracao por dono');
select pg_temp.as_user(null, 'service_role');
select pg_temp.expect_error($$select * from private.webhook_config$$, 'permission denied');

-- aviso registrado uma vez
select pg_temp.check((select public.internal_register_webhook_event('ev-1', 'item/updated', 'item-1', '{"event": "item/updated"}') = 'new'), 'primeiro aviso');
select pg_temp.check((select public.internal_register_webhook_event('ev-1', 'item/updated', 'item-1', '{"event": "item/updated"}') = 'duplicate'), 'mesmo eventId nao repete');
select public.internal_update_webhook_event('ev-1', 'processing', null);
select public.internal_update_webhook_event('ev-1', 'processed', null);
reset role;
select pg_temp.check((select status = 'processed' and attempt_count = 1 and processed_at is not null from ops.webhook_events where provider_event_id = 'ev-1'), 'aviso processado');
select pg_temp.as_user(null, 'service_role');

-- conexao pelo item
reset role;
insert into config.connections (id, owner_id, item_id) values ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'item-1');
select pg_temp.as_user(null, 'service_role');
select pg_temp.check((select public.internal_connection_by_item('00000000-0000-0000-0000-00000000000a', 'item-1') = '30000000-0000-0000-0000-000000000001'), 'conexao do item');
select pg_temp.check((select public.internal_connection_by_item('00000000-0000-0000-0000-00000000000a', 'item-x') is null), 'item desconhecido');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'authenticated');
select pg_temp.check((select configured and mode = 'api' and last_event_type = 'item/updated' and last_event_status = 'processed' and events_7d = 1
  from public.webhook_status()), 'status do dono');
select pg_temp.expect_error($$select * from private.webhook_config$$, 'permission denied');
reset role;
\echo 'v3 webhook: todos os testes passaram'
