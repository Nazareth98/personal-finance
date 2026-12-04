-- Testes da nova movimentacao (20270105000000_v3_manual_entries.sql), com dados sinteticos.
\set ON_ERROR_STOP on
\set QUIET on
\ir helpers.psql

insert into auth.users values ('00000000-0000-0000-0000-00000000000a', 'dono@example.com');
insert into auth.users values ('00000000-0000-0000-0000-00000000000b', 'outro@example.com');
select pg_temp.as_user(null, 'service_role');
insert into config.accounts (id, owner_id, name, kind) values
  ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'Conta', 'checking'),
  ('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'Carteira', 'checking');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b', 'authenticated');
select pg_temp.expect_error($$select public.create_manual_entries('[{"id": "60000000-0000-0000-0000-000000000009", "account_id": "20000000-0000-0000-0000-000000000001", "date": "2026-11-10", "amount_cents": -100, "description": "x"}]', '[]')$$, 'owner');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'authenticated');
-- transferencia: dois lados ligados numa chamada
select public.create_manual_entries(
  '[{"id": "60000000-0000-0000-0000-000000000001", "account_id": "20000000-0000-0000-0000-000000000001", "date": "2026-11-18", "amount_cents": -30000, "description": "Saque"},
    {"id": "60000000-0000-0000-0000-000000000002", "account_id": "20000000-0000-0000-0000-000000000002", "date": "2026-11-18", "amount_cents": 30000, "description": "Saque"}]',
  '[{"fact_id": "60000000-0000-0000-0000-000000000001", "kind": "nature", "nature": "own_transfer", "counterpart_fact_id": "60000000-0000-0000-0000-000000000002"},
    {"fact_id": "60000000-0000-0000-0000-000000000002", "kind": "nature", "nature": "own_transfer", "counterpart_fact_id": "60000000-0000-0000-0000-000000000001"}]');
select pg_temp.check((select count(*) = 2 from public.facts where source = 'manual'), 'dois lados criados');
select pg_temp.check((select count(*) = 2 from public.decisions where nature = 'own_transfer' and author = 'owner'), 'dois lados ligados');
-- parcelada com rateio: so a 1a parcela, com categoria e valor a receber
select public.create_manual_entries(
  '[{"id": "60000000-0000-0000-0000-000000000003", "account_id": "20000000-0000-0000-0000-000000000001", "date": "2026-11-10", "amount_cents": -20000, "description": "Jantar", "installment_number": 1, "installment_total": 3}]',
  '[{"fact_id": "60000000-0000-0000-0000-000000000003", "kind": "category", "category_id": "restaurants"},
    {"fact_id": "60000000-0000-0000-0000-000000000003", "kind": "receivable", "receivable_cents": 40000}]');
select pg_temp.check((select installment_total = 3 from public.facts where id = '60000000-0000-0000-0000-000000000003'), 'parcela 1 de 3');
-- tudo ou nada: decisao invalida desfaz o fato
select pg_temp.expect_error($$select public.create_manual_entries(
  '[{"id": "60000000-0000-0000-0000-000000000004", "account_id": "20000000-0000-0000-0000-000000000001", "date": "2026-11-10", "amount_cents": -100, "description": "Errado"}]',
  '[{"fact_id": "60000000-0000-0000-0000-000000000004", "kind": "category", "category_id": "nao-existe"}]')$$, 'category_not_found');
select pg_temp.check((select count(*) = 0 from public.facts where id = '60000000-0000-0000-0000-000000000004'), 'nada gravado quando falha');
select pg_temp.expect_error($$select public.create_manual_entries('[{"id": "60000000-0000-0000-0000-000000000005", "account_id": "20000000-0000-0000-0000-000000000001", "date": "2026-11-10", "amount_cents": 0, "description": "Zero"}]', '[]')$$, 'invalid_manual_fact');
select pg_temp.expect_error($$select public.create_manual_entries('[{"id": "60000000-0000-0000-0000-000000000006", "account_id": "99999999-0000-0000-0000-000000000001", "date": "2026-11-10", "amount_cents": -1, "description": "x"}]', '[]')$$, 'account_not_found');
reset role;
\echo 'v3 manual: todos os testes passaram'
