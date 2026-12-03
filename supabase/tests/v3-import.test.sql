-- Testes da importacao v2 -> v3 (20270103000000_v3_import.sql), com dados sinteticos.
\set ON_ERROR_STOP on
\set QUIET on
\ir helpers.psql

insert into auth.users values ('00000000-0000-0000-0000-00000000000a', 'dono@example.com');
\set owner '''00000000-0000-0000-0000-00000000000a'''

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'authenticated');
select pg_temp.expect_error('select public.internal_stage_v2_import(''{"version": 1}'')', 'permission denied');
reset role;

-- v3 ja sincronizada: uma conta corrente, um cartao e tres lancamentos do Pluggy
select pg_temp.as_user(null, 'service_role');
create temp table ctx as select (public.internal_upsert_connection(:owner, 'item-1', 200, 'MeuPluggy', null)->>'id')::uuid as connection;
grant select on ctx to public;
create temp table acc as select jsonb_array_elements(public.internal_sync_accounts(:owner, (select connection from ctx), jsonb_build_array(
  jsonb_build_object('external_id', 'ext-conta', 'name', 'Conta', 'kind', 'checking', 'payload', '{}'::jsonb),
  jsonb_build_object('external_id', 'ext-cartao', 'name', 'Cartao', 'kind', 'credit_card', 'closing_day', 7, 'due_day', 14, 'payload', '{}'::jsonb)))) as row;
grant select on acc to public;
select public.internal_sync_items(:owner, (select (row->>'provider_account_id')::uuid from acc where row->>'external_id' = 'ext-conta'), jsonb_build_array(
  jsonb_build_object('external_id', 'tx-mercado', 'payload', '{}'::jsonb, 'fact', jsonb_build_object('description', 'MERCADO', 'amount_cents', '-1000', 'date', '2026-11-01')),
  jsonb_build_object('external_id', 'tx-boleto', 'payload', '{}'::jsonb, 'fact', jsonb_build_object('description', 'BOLETO', 'amount_cents', '-5000', 'date', '2026-11-14')),
  jsonb_build_object('external_id', 'tx-aluguel', 'payload', '{}'::jsonb, 'fact', jsonb_build_object('description', 'ALUGUEL', 'amount_cents', '-150000', 'date', '2026-11-05')),
  jsonb_build_object('external_id', 'tx-cdb', 'payload', '{}'::jsonb, 'fact', jsonb_build_object('description', 'APLICACAO CDB', 'amount_cents', '-20000', 'date', '2026-11-06'))));

-- exportacao sintetica no formato de scripts/migrate-v2-to-v3/export-v2.sql
create temp table imp as select public.internal_stage_v2_import($json${
  "version": 1,
  "profile": {"holder_name": "Fulano Exemplo", "review_start_date": "2026-10-01"},
  "accounts": [{"ref": "ext-conta", "manual": false, "name": "Minha conta", "kind": "checking", "opening": "12345", "archived": false},
               {"ref": "m:carteira", "manual": true, "name": "Carteira", "kind": "checking", "opening": "5000", "archived": false},
               {"ref": "ext-sumiu", "manual": false, "name": "Sumiu", "kind": "checking", "opening": "0", "archived": false}],
  "cards": [{"ref": "ext-cartao", "closing": 8, "due": 15, "limit": "500000"}],
  "categories": [{"id": "custom-pets", "name": "Pets", "applicability": "expense", "icon": "paw-print", "color": "chart-category-6", "sort": 30, "archived": false}],
  "budgets": [{"category": "groceries", "cents": "80000"}, {"category": "salary", "cents": "1"}],
  "fixed_items": [{"ref": "fx-old", "name": "Aluguel", "nature": "expense", "category": "housing", "key": "aluguel", "expected": null, "ended": null}],
  "savings_boxes": [{"ref": "box-old", "name": "Reserva", "opening": "100", "target": "100000", "date": "2027-06-30", "archived": false}],
  "rules": [["groceries", "alias", "mercado", 9000], ["nao-existe", "alias", "x", 9000]],
  "manual_facts": [{"ref": "m:padaria", "account": "m:carteira", "date": "2026-11-02", "cents": "-800", "description": "Padaria"}],
  "category": [["tx-mercado", "groceries"], ["m:padaria", "groceries"], ["tx-nao-veio", "leisure"]],
  "nature": [{"t": "tx-boleto", "n": "card_payment", "card": "ext-cartao", "comp": "2026-11"},
             {"t": "tx-cdb", "n": "savings_contribution", "box": "box-old"},
             {"t": "tx-mercado", "n": "own_transfer", "cp": "tx-nao-veio"}],
  "fixed": [["tx-aluguel", "fx-old", "owner"], ["tx-mercado", "fx-old", "auto_similar"]],
  "settled": [["ext-cartao", "2026-09"]],
  "totals": [["2026-11", "expense", "groceries", "-1000"]]
}$json$::jsonb) as id;
grant select on imp to public;
create temp table rep as select public.internal_apply_v2_import(:owner, (select id from imp)) as r;
grant select on rep to public;

-- MIG-01: configuracao e decisoes do dono
select pg_temp.check((select holder_name = 'Fulano Exemplo' and review_start_date = '2026-10-01' from config.profiles), 'perfil');
select pg_temp.check((select name = 'Minha conta' and opening_balance_cents = 12345 from config.accounts where kind = 'checking' and connection_id is not null), 'conta renomeada');
select pg_temp.check((select count(*) = 1 from config.accounts where name = 'Carteira' and connection_id is null), 'conta manual criada');
select pg_temp.check((select closing_day = 8 and cycle_source = 'owner' from config.cards), 'ciclo do dono');
select pg_temp.check((select count(*) = 1 from config.categories where id = 'custom-pets' and owner_id is not null), 'categoria personalizada');
select pg_temp.check((select count(*) = 1 from config.budgets), 'meta (so de despesa)');
select pg_temp.check((select count(*) = 1 from config.classification_rules), 'regra valida');
select pg_temp.check((select count(*) = 1 from ledger.facts where source = 'manual' and description = 'Padaria'), 'manual criado');
select pg_temp.check((select count(*) = 2 from ledger.decisions where kind = 'category' and author = 'owner' and reason = 'MIG-01'), 'MIG-01: categorias');
select pg_temp.check((select statement_competence = '2026-11' and statement_card_account_id is not null from ledger.decisions where nature = 'card_payment'), 'MIG-01: fatura');
select pg_temp.check((select savings_box_id is not null from ledger.decisions where nature = 'savings_contribution'), 'MIG-01: caixinha');
select pg_temp.check((select count(*) = 0 from ledger.decisions where nature = 'own_transfer'), 'par que nao chegou fica de fora');
select pg_temp.check((select count(*) = 1 from ledger.statement_marks where competence = '2026-09'), 'fatura paga');
-- MIG-02: fixo automatico chega como provavel fixo
select pg_temp.check((select author = 'auto' and reason = 'MIG-02' from ledger.decisions d join ledger.facts f on f.id = d.fact_id
  where d.kind = 'fixed' and f.description = 'MERCADO'), 'MIG-02: provavel fixo');
select pg_temp.check((select author = 'owner' from ledger.decisions d join ledger.facts f on f.id = d.fact_id
  where d.kind = 'fixed' and f.description = 'ALUGUEL'), 'fixo do dono');
-- relatorio de pendencias
select pg_temp.check((select (r->>'category_unmatched')::integer = 1 and (r->>'nature_unmatched')::integer = 1 from rep), 'pendencias contadas');
select pg_temp.check((select r->'unmatched_sample' @> '[{"account": "ext-sumiu"}]' from rep), 'conta sem par no relatorio');
select pg_temp.check((select public.internal_v2_import_totals(id) = '[["2026-11", "expense", "groceries", "-1000"]]'::jsonb from imp), 'MIG-03: totais guardados');

-- Relatorio para o dono (V3-011)
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'authenticated');
select pg_temp.check((select (r->'report'->>'category_unmatched')::integer = 1 and r->'totals' = '[["2026-11", "expense", "groceries", "-1000"]]'::jsonb
  from (select public.v2_import_report() as r) x), 'relatorio do dono');
reset role;
select pg_temp.as_user(null, 'service_role');

-- Rodar de novo nao duplica nada
select public.internal_apply_v2_import(:owner, (select id from imp));
select pg_temp.check((select count(*) = 1 from config.fixed_items) and (select count(*) = 1 from config.savings_boxes)
  and (select count(*) = 1 from ledger.facts where source = 'manual') and (select count(*) = 2 from ledger.decisions where kind = 'category')
  and (select count(*) = 2 from ledger.decisions where kind = 'fixed') and (select count(*) = 1 from config.accounts where connection_id is null), 'idempotente');
reset role;
\echo 'v3 import: todos os testes passaram'
