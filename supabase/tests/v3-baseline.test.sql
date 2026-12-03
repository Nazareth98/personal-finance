-- Testes da baseline v3 (RLS, permissoes, imutabilidade, forma das decisoes, RPC). Rodados por scripts/db-test.mjs
-- num banco descartavel: supabase-stub.sql -> baseline -> este arquivo. Qualquer falha interrompe (ON_ERROR_STOP).
\set ON_ERROR_STOP on
\set QUIET on

create function pg_temp.as_user(p_id uuid, p_role text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_id::text, ''), false);
  perform set_config('request.jwt.claim.role', p_role, false);
  execute format('set role %I', p_role);
end $$;
create function pg_temp.expect_error(p_sql text, p_fragment text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if position(p_fragment in sqlerrm) = 0 and sqlstate <> p_fragment then
      raise exception 'esperava erro "%", veio "%" (%): %', p_fragment, sqlerrm, sqlstate, p_sql;
    end if;
    return;
  end;
  raise exception 'esperava erro "%", mas passou: %', p_fragment, p_sql;
end $$;
create function pg_temp.check(p_ok boolean, p_message text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'falhou: %', p_message; end if;
end $$;
grant execute on all functions in schema pg_temp to public;

-- 1. Proprietario: o primeiro usuario criado vira dono; o segundo nao.
insert into auth.users values ('00000000-0000-0000-0000-00000000000a', 'dono@example.com');
insert into auth.users values ('00000000-0000-0000-0000-00000000000b', 'outro@example.com');
select pg_temp.check((select count(*) = 1 from config.profiles where id = '00000000-0000-0000-0000-00000000000a'), 'primeiro usuario vira dono');
select pg_temp.check((select count(*) = 1 from config.profiles), 'um unico proprietario');

-- 2. Categorias do sistema
select pg_temp.check((select count(*) = 23 from config.categories where owner_id is null), '23 categorias do sistema');
select pg_temp.check((select name = U&'Sal\00e1rio' and recurring_income from config.categories where id = 'salary'), 'acentos e receita recorrente');

-- 3. Tudo tem RLS; funcoes definer tem search_path
select pg_temp.check(not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('config', 'raw', 'ledger', 'ops', 'private') and c.relkind = 'r' and not c.relrowsecurity), 'RLS em todas as tabelas');
select pg_temp.check(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and p.prosecdef and not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')), 'search_path fixo');
select pg_temp.check(not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'v' and not coalesce('security_invoker=true' = any(c.reloptions), false)), 'views com security_invoker');

-- 4. Dados do backend (service_role): conexao, conta, cartao, item bruto e fato importado
select pg_temp.as_user(null, 'service_role');
insert into config.connections (id, owner_id, item_id) values ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'item-1');
insert into config.accounts (id, owner_id, connection_id, name, kind) values
  ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001', 'Conta', 'checking'),
  ('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001', 'Cartao', 'credit_card');
insert into raw.provider_accounts (id, owner_id, connection_id, external_id, account_id, payload) values
  ('30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-000000000001', 'acc-1', '20000000-0000-0000-0000-000000000001', '{}');
insert into raw.provider_items (id, owner_id, provider_account_id, external_id, payload) values
  ('40000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-000000000001', 'tx-1', '{"amount": -12.5}'),
  ('40000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-000000000001', 'tx-2', '{"amount": 30}');
insert into ledger.facts (id, owner_id, account_id, source, provider_item_id, description, amount_cents, date) values
  ('50000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-000000000001', 'pluggy', '40000000-0000-0000-0000-000000000001', 'MERCADO', -1250, '2026-11-10'),
  ('50000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-000000000001', 'pluggy', '40000000-0000-0000-0000-000000000002', 'PIX RECEBIDO', 3000, '2026-11-11');
-- GER-04: o mesmo item do provedor nao entra duas vezes
select pg_temp.expect_error($$insert into raw.provider_items (owner_id, provider_account_id, external_id, payload)
  values ('00000000-0000-0000-0000-00000000000a', '30000000-0000-0000-0000-000000000001', 'tx-1', '{}')$$, '23505');
-- COMP-05: ciclo completo ou nenhum
select pg_temp.expect_error($$insert into config.cards (account_id, owner_id, closing_day) values ('20000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 8)$$, 'cards_cycle_pair');
-- service_role renormaliza fato importado
update ledger.facts set description = 'MERCADO X' where id = '50000000-0000-0000-0000-000000000001';
-- decisao automatica
insert into ledger.decisions (owner_id, fact_id, kind, author, reason, category_id, confidence_bp)
  values ('00000000-0000-0000-0000-00000000000a', '50000000-0000-0000-0000-000000000001', 'category', 'auto', 'CLA-02', 'groceries', 9500);
-- decisao nunca e editada, nem pelo backend
select pg_temp.expect_error($$update ledger.decisions set reason = 'x'$$, 'decisions_are_append_only');
-- forma das decisoes
select pg_temp.expect_error($$insert into ledger.decisions (owner_id, fact_id, kind, author, nature, category_id)
  values ('00000000-0000-0000-0000-00000000000a', '50000000-0000-0000-0000-000000000001', 'nature', 'auto', 'expense', 'groceries')$$, 'decisions_');
select pg_temp.expect_error($$insert into ledger.decisions (owner_id, fact_id, kind, author)
  values ('00000000-0000-0000-0000-00000000000a', '50000000-0000-0000-0000-000000000001', 'category', 'auto')$$, 'decisions_category_shape');
-- dono nao pode apontar para fato de outro dono (chave composta)
select pg_temp.expect_error($$insert into ledger.decisions (owner_id, fact_id, kind, author, nature, counterpart_fact_id)
  values ('00000000-0000-0000-0000-00000000000a', '50000000-0000-0000-0000-000000000001', 'nature', 'auto', 'own_transfer', '99999999-0000-0000-0000-000000000000')$$, '23503');
reset role;

-- 5. anon nao ve nada
select pg_temp.as_user(null, 'anon');
select pg_temp.expect_error('select * from public.facts', 'permission denied');
select pg_temp.expect_error('select public.set_holder_name(''x y'')', 'permission denied');
reset role;

-- 6. Outro usuario autenticado (nao dono) nao ve nada e nao escreve
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b', 'authenticated');
select pg_temp.check((select count(*) = 0 from public.facts), 'outro usuario nao ve fatos');
select pg_temp.check((select count(*) = 23 from public.categories), 've so as categorias do sistema');
select pg_temp.expect_error('select public.set_holder_name(''Fulano Tal'')', 'owner_required');
reset role;

-- 7. Dono: le pelas views, nao escreve direto, escreve pelas RPC
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'authenticated');
select pg_temp.check((select count(*) = 2 from public.facts), 'dono ve os fatos');
select pg_temp.check((select count(*) = 1 from public.decisions), 'dono ve as decisoes');
select pg_temp.expect_error('select * from private.pluggy_credentials', 'permission denied');
select pg_temp.expect_error('select * from raw.provider_accounts', 'permission denied');
select pg_temp.expect_error($$insert into ledger.facts (owner_id, account_id, source, description, amount_cents, date)
  values ('00000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-000000000001', 'manual', 'x', 1, '2026-11-01')$$, 'permission denied');
select pg_temp.expect_error($$update ledger.facts set description = 'x'$$, 'permission denied');
-- GER-02: nem pela RPC de manual o importado muda
select pg_temp.expect_error($$select public.update_manual_fact('50000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', '2026-11-10', -1, 'x')$$, 'manual_fact_not_found');
select pg_temp.expect_error($$select public.delete_manual_fact('50000000-0000-0000-0000-000000000001')$$, 'manual_fact_not_found');

-- perfil
select public.set_holder_name('Maria Silva');
select pg_temp.check((select holder_name = 'Maria Silva' from public.profile), 'nome do titular');
select pg_temp.expect_error($$select public.set_review_start('2999-01-01')$$, 'review_start_in_future');
select public.set_review_start('2026-11-01');

-- lancamento manual
select public.create_manual_fact('20000000-0000-0000-0000-000000000001', '2026-11-12', -500, 'Padaria') is not null;
select pg_temp.check((select count(*) = 3 from public.facts), 'manual criado');
select public.update_manual_fact((select id from public.facts where source = 'manual'), '20000000-0000-0000-0000-000000000001', '2026-11-12', -600, 'Padaria do bairro');
select pg_temp.check((select amount_cents = -600 from public.facts where source = 'manual'), 'manual editado');

-- decisoes do dono, em lote
select public.record_decisions(jsonb_build_array(
  jsonb_build_object('fact_id', '50000000-0000-0000-0000-000000000001', 'kind', 'category', 'category_id', 'leisure'),
  jsonb_build_object('fact_id', '50000000-0000-0000-0000-000000000002', 'kind', 'nature', 'nature', 'reimbursement',
    'linked_to_fact_id', '50000000-0000-0000-0000-000000000001')));
select pg_temp.check((select count(*) = 3 from public.decisions), 'lote gravado');
select pg_temp.check((select author = 'owner' from public.decisions where kind = 'nature'), 'decisao do dono');
select pg_temp.expect_error($$select public.record_decisions('[{"fact_id": "50000000-0000-0000-0000-000000000001", "kind": "category", "category_id": "nao-existe"}]')$$, 'category_not_found');
select pg_temp.expect_error($$select public.record_decisions('[]')$$, 'invalid_batch');
select pg_temp.expect_error($$select public.record_decisions('[{"fact_id": "99999999-0000-0000-0000-000000000000", "kind": "category", "category_id": "leisure"}]')$$, '23503');
-- desfazer: so a ultima do dono, e a anterior volta a valer
select public.record_decisions('[{"fact_id": "50000000-0000-0000-0000-000000000001", "kind": "category", "category_id": "groceries"}]');
select pg_temp.expect_error(format('select public.undo_decision(%L)', (select id from public.decisions where kind = 'category' and author = 'owner' and category_id = 'leisure')), 'only_latest_decision_can_be_undone');
select public.undo_decision((select id from public.decisions where kind = 'category' and author = 'owner' and category_id = 'groceries'));
select pg_temp.check((select count(*) = 1 from public.decisions where kind = 'category' and author = 'owner'), 'desfeita');

-- caixinha: apagar o que a decisao aponta remove a decisao (o lancamento volta para a Revisao)
select public.save_savings_box(null, 'Reserva', 0, 100000, '2027-06-30', 10000) is not null;
select public.record_decisions(jsonb_build_array(jsonb_build_object('fact_id', '50000000-0000-0000-0000-000000000001', 'kind', 'nature',
  'nature', 'savings_contribution', 'savings_box_id', (select id from public.savings_boxes))));
select public.set_savings_box_archived((select id from public.savings_boxes), true);
select pg_temp.check((select archived_at is not null from public.savings_boxes), 'caixinha arquivada');
reset role;
delete from config.savings_boxes;
select pg_temp.check((select count(*) = 0 from ledger.decisions where kind = 'nature' and savings_box_id is not null), 'cascata das decisoes');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'authenticated');

-- cartao, fatura marcada como paga
select public.set_card_cycle('20000000-0000-0000-0000-000000000002', 8::smallint, 15::smallint, 500000);
select pg_temp.check((select closing_day = 8 and cycle_source = 'owner' from public.cards), 'ciclo do dono');
select pg_temp.expect_error($$select public.set_card_cycle('20000000-0000-0000-0000-000000000001', 8::smallint, 15::smallint)$$, 'card_not_found');
select public.set_statement_settled('20000000-0000-0000-0000-000000000002', '2026-10', true);
select pg_temp.check((select count(*) = 1 from public.statement_marks), 'fatura marcada');
select public.set_statement_settled('20000000-0000-0000-0000-000000000002', '2026-10', false);
select pg_temp.check((select count(*) = 0 from public.statement_marks), 'marca desfeita');

-- categorias personalizadas: em uso nao se exclui
select public.create_category('Pets', 'expense', 'paw-print', 'chart-category-6') is not null;
select pg_temp.check((select count(*) = 24 from public.categories), 'categoria criada');
select public.record_decisions(jsonb_build_array(jsonb_build_object('fact_id', '50000000-0000-0000-0000-000000000001', 'kind', 'category',
  'category_id', (select id from public.categories where name = 'Pets'))));
select pg_temp.expect_error(format('select public.delete_category(%L)', (select id from public.categories where name = 'Pets')), 'category_in_use');
select pg_temp.expect_error($$select public.update_category('salary', 'X', 'tag', 'chart-category-1')$$, 'custom_category_not_found');

-- metas, fixos, regras
select public.set_budget('groceries', 80000);
select pg_temp.check((select monthly_limit_cents = 80000 from public.budgets), 'meta');
select pg_temp.expect_error($$select public.set_budget('salary', 100)$$, 'expense_category_not_found');
select public.set_budget('groceries', null);
select pg_temp.check((select count(*) = 0 from public.budgets), 'meta removida');
select public.save_fixed_item(null, 'Aluguel', 'expense', 'housing', 'aluguel', null, null) is not null;
select public.save_classification_rule('groceries', 'alias', 'mercado x', 9000, 'feedback') is not null;
select public.save_classification_rule('leisure', 'alias', 'mercado x', 9000, 'feedback') is not null;
select pg_temp.check((select count(*) = 1 and min(category_id) = 'leisure' from public.classification_rules), 'alias unico, o mais novo vale');
select pg_temp.check((select (public.export_classification_rules()->'rules'->0->>'categoryId') = 'leisure'), 'exportacao');
select pg_temp.check((select not configured from public.pluggy_credentials_status()), 'sem chaves do Pluggy');
reset role;

-- 8. Item apagado pelo provedor some das telas, as decisoes ficam
update raw.provider_items set deleted_at = now() where id = '40000000-0000-0000-0000-000000000001';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'authenticated');
select pg_temp.check((select count(*) = 2 from public.facts), 'fato do item apagado escondido');
select pg_temp.check((select count(*) >= 1 from public.decisions where fact_id = '50000000-0000-0000-0000-000000000001'), 'decisoes mantidas');
reset role;

\echo 'v3 baseline: todos os testes passaram'
