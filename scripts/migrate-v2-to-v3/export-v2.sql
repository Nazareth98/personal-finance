-- Migracao v2 -> v3, passo 1 de 2: exporta da v2 (SOMENTE LEITURA) tudo o que o dono decidiu e configurou.
-- Saida: um unico JSON (coluna "payload") para public.internal_stage_v2_import() na v3. Ver docs/v3/MIGRACAO.md.
-- Lancamentos sao identificados pelo id externo do Pluggy (MIG-01); lancamento manual por "m:<id>".
-- Decisoes automaticas da v2 nao saem (MIG-02), exceto vinculo de fixo auto_similar, que vira provavel fixo.
-- Nada aqui e dado de uma pessoa: o SQL serve a qualquer instancia v2.
with
tx as (
  select t.id, t.account_id, t.source, t.competence, t.event_date, t.amount_cents, t.description,
    case when t.source = 'pluggy' then substring(t.external_key from 8) else 'm:' || t.id::text end as ref
  from public.transactions t where t.source_deleted_at is null
),
acct as (
  select a.id, coalesce(pa.external_account_id, 'm:' || a.id::text) as ref, pa.external_account_id is null as manual
  from public.financial_accounts a left join private.pluggy_accounts pa on pa.account_id = a.id
),
auto_override as (
  select transaction_id from public.transaction_semantic_overrides where reason like 'auto\_%'
),
owner_override as (
  select o.* from public.transaction_semantic_overrides o where o.reason is null or o.reason not like 'auto\_%'
),
link_partner as (
  select source_transaction_id as id, target_transaction_id as partner from public.transaction_links where link_type = 'own_transfer'
  union all
  select target_transaction_id, source_transaction_id from public.transaction_links where link_type = 'own_transfer'
),
statement_ref as (
  select s.id, ca.ref as card, s.competence from public.card_statements s
  join public.credit_cards c on c.id = s.card_id join acct ca on ca.id = c.account_id
)
select jsonb_build_object(
  'version', 1,
  'exported_at', now(),
  'profile', (select jsonb_build_object('holder_name', holder_name, 'review_start_date', review_start_date) from public.profiles where is_owner limit 1),
  'accounts', (select coalesce(jsonb_agg(jsonb_build_object('ref', ac.ref, 'manual', ac.manual, 'name', a.name, 'kind', a.account_type,
      'opening', a.opening_balance_cents::text, 'archived', a.archived_at is not null)), '[]')
    from public.financial_accounts a join acct ac on ac.id = a.id),
  'cards', (select coalesce(jsonb_agg(jsonb_build_object('ref', ac.ref, 'closing', c.closing_day, 'due', c.due_day,
      'limit', c.credit_limit_cents::text)), '[]')
    from public.credit_cards c join acct ac on ac.id = c.account_id where c.closing_day is not null and c.due_day is not null),
  'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'applicability', applicability, 'icon', icon_key,
      'color', color_key, 'sort', sort_order, 'archived', archived_at is not null)), '[]')
    from public.categories where category_type = 'custom'),
  'budgets', (select coalesce(jsonb_agg(jsonb_build_object('category', category_id, 'cents', monthly_limit_cents::text)), '[]') from public.category_budgets),
  'fixed_items', (select coalesce(jsonb_agg(jsonb_build_object('ref', id, 'name', name, 'nature', nature, 'category', category_id,
      'key', match_key, 'expected', expected_cents::text, 'ended', ended_at::date)), '[]') from public.fixed_items),
  'savings_boxes', (select coalesce(jsonb_agg(jsonb_build_object('ref', id, 'name', name, 'opening', opening_balance_cents::text,
      'target', target_cents::text, 'date', target_date, 'archived', archived_at is not null)), '[]') from public.savings_boxes),
  'rules', (select coalesce(jsonb_agg(jsonb_build_array(category_id, evidence_type, pattern, weight_basis_points) order by pattern, category_id), '[]')
    from public.classification_rules where enabled),
  'manual_facts', (select coalesce(jsonb_agg(jsonb_build_object('ref', tx.ref, 'account', ac.ref, 'date', tx.event_date,
      'cents', tx.amount_cents::text, 'description', tx.description)), '[]')
    from tx join acct ac on ac.id = tx.account_id where tx.source = 'manual'
      -- Pares de juros do Pix no credito que a v2 criava sozinha (D-073): na v3 a regra LIV-05 calcula (MIG-02).
      and tx.description not in (U&'Juros do Pix no cr\00e9dito', U&'Ajuste: juros j\00e1 inclu\00eddos na cobran\00e7a do Pix')),
  -- categoria confirmada pelo dono: [lancamento, categoria]
  'category', (select coalesce(jsonb_agg(jsonb_build_array(tx.ref, c.category_id) order by tx.ref), '[]')
    from public.transaction_classifications c join tx on tx.id = c.transaction_id where c.status = 'confirmed'),
  -- natureza e vinculo decididos pelo dono (correcoes, pares de transferencia, fatura paga, caixinha)
  'nature', (select coalesce(jsonb_agg(row order by row->>'t'), '[]') from (
      select jsonb_strip_nulls(jsonb_build_object('t', tx.ref, 'n', o.effective_nature,
        'cp', cp.ref,
        'out', case when o.effective_nature = 'own_transfer' and cp.ref is null then true end,
        'card', st.card, 'comp', st.competence,
        'box', coalesce(o.savings_box_id, sm.savings_box_id))) as row
      from owner_override o
      join tx on tx.id = o.transaction_id
      left join link_partner lp on lp.id = o.transaction_id
      left join tx cp on cp.id = coalesce(o.counterpart_transaction_id, lp.partner)
      left join statement_ref st on st.id = coalesce(o.statement_id,
        (select e.statement_id from public.card_statement_entries e where e.transaction_id = o.transaction_id and e.entry_type = 'payment' limit 1))
      left join public.savings_movements sm on sm.transaction_id = o.transaction_id
      union all
      -- pagamento de fatura ligado pelo dono sem correcao propria
      select jsonb_build_object('t', tx.ref, 'n', 'card_payment', 'card', st.card, 'comp', st.competence)
      from public.card_statement_entries e join tx on tx.id = e.transaction_id join statement_ref st on st.id = e.statement_id
      where e.entry_type = 'payment' and tx.source in ('pluggy', 'manual')
        and not exists (select 1 from public.transaction_semantic_overrides o where o.transaction_id = e.transaction_id)
        and exists (select 1 from public.financial_accounts a where a.id = tx.account_id and a.account_type <> 'credit_card')
      union all
      -- caixinha associada pelo dono sem correcao propria
      select jsonb_build_object('t', tx.ref, 'n', case when sm.movement_type = 'contribution' then 'savings_contribution' else 'savings_withdrawal' end,
        'box', sm.savings_box_id)
      from public.savings_movements sm join tx on tx.id = sm.transaction_id
      where not exists (select 1 from public.transaction_semantic_overrides o where o.transaction_id = sm.transaction_id)
    ) n),
  -- fixo: [lancamento, fixo, quem]
  'fixed', (select coalesce(jsonb_agg(jsonb_build_array(tx.ref, l.fixed_item_id, l.linked_by) order by tx.ref), '[]')
    from public.fixed_item_links l join tx on tx.id = l.transaction_id),
  'settled', (select coalesce(jsonb_agg(jsonb_build_array(st.card, st.competence) order by st.card, st.competence), '[]')
    from public.card_statements s join statement_ref st on st.id = s.id where s.settled_at is not null),
  -- MIG-03: totais da v2 por competencia, efeito e categoria (como a v2 mostrava)
  'totals', (select coalesce(jsonb_agg(jsonb_build_array(competence, effect, category, cents::text) order by competence, effect, category), '[]') from (
      select t.competence, coalesce(o.effective_reporting, t.reporting) as effect,
        coalesce(c.category_id, t.category_id, 'uncategorized') as category, sum(t.amount_cents) as cents
      from public.transactions t
      left join public.transaction_semantic_overrides o on o.transaction_id = t.id
      left join public.transaction_classifications c on c.transaction_id = t.id and c.status in ('confirmed', 'automatic')
      where t.source_deleted_at is null and coalesce(o.effective_reporting, t.reporting) in ('income', 'expense')
      group by 1, 2, 3) totals)
) as payload;
