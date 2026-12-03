-- Balanco v3 - baseline unica (docs/v3/BANCO.md, V3-006).
-- O banco guarda e protege; regras de negocio ficam em packages/domain/src/v3.
-- Somente ASCII (D-069). Segura em banco vazio e em qualquer instancia: nenhum dado pessoal.

-- ---------------------------------------------------------------------------
-- Esquemas e permissoes de base
-- ---------------------------------------------------------------------------
create schema if not exists config;
create schema if not exists raw;
create schema if not exists ledger;
create schema if not exists ops;
create schema if not exists private;

revoke all on schema config, raw, ledger, ops, private from public;
grant usage on schema config, raw, ledger, ops to authenticated, service_role;
grant usage on schema private to service_role;

-- ---------------------------------------------------------------------------
-- config
-- ---------------------------------------------------------------------------
create table config.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  holder_name text check (holder_name is null or char_length(holder_name) between 3 and 120),
  review_start_date date,
  -- um unico proprietario por instancia
  singleton boolean not null default true unique check (singleton),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table config.connections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references config.profiles(id) on delete cascade,
  provider text not null default 'pluggy' check (provider = 'pluggy'),
  item_id text not null check (char_length(item_id) between 1 and 200),
  connector_id integer,
  institution_name text not null default 'Banco conectado' check (char_length(institution_name) between 2 and 100),
  status text not null default 'pending' check (status in ('pending', 'updating', 'ready', 'error', 'login_required')),
  last_source_updated_at timestamptz,
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  last_error text check (last_error is null or char_length(last_error) <= 240),
  full_backfill_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, item_id),
  unique (id, owner_id)
);

create table config.accounts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references config.profiles(id) on delete cascade,
  connection_id uuid,
  name text not null check (char_length(trim(name)) between 2 and 80),
  kind text not null check (kind in ('checking', 'savings', 'investment', 'credit_card')),
  bank_id integer,
  opening_balance_cents bigint not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  foreign key (connection_id, owner_id) references config.connections(id, owner_id) on delete set null (connection_id)
);
create index accounts_owner on config.accounts (owner_id);

create table config.cards (
  account_id uuid primary key,
  owner_id uuid not null references config.profiles(id) on delete cascade,
  closing_day smallint check (closing_day between 1 and 31),
  due_day smallint check (due_day between 1 and 31),
  cycle_source text check (cycle_source in ('provider', 'owner')),
  limit_cents bigint check (limit_cents is null or limit_cents >= 0),
  available_cents bigint,
  limit_updated_at timestamptz,
  updated_at timestamptz not null default now(),
  -- COMP-05: ciclo completo ou nenhum
  constraint cards_cycle_pair check ((closing_day is null) = (due_day is null) and (closing_day is null) = (cycle_source is null)),
  foreign key (account_id, owner_id) references config.accounts(id, owner_id) on delete cascade
);

create table config.categories (
  id text primary key check (id ~ '^[a-z0-9_-]{2,64}$'),
  owner_id uuid references config.profiles(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 60),
  applicability text not null check (applicability in ('income', 'expense', 'neutral')),
  recurring_income boolean not null default false check (not recurring_income or applicability = 'income'),
  icon_key text not null check (icon_key in (
    'home', 'receipt', 'shopping-cart', 'utensils', 'car', 'bus', 'fuel', 'heart-pulse', 'sparkles', 'gamepad', 'repeat',
    'graduation-cap', 'plane', 'landmark', 'gift', 'briefcase', 'wallet', 'arrow-left-right', 'piggy-bank', 'tag',
    'paw-print', 'shirt', 'smartphone', 'wifi', 'zap', 'droplet', 'book-open', 'music', 'dumbbell', 'coffee', 'film',
    'scissors', 'wrench', 'pill', 'shield', 'percent', 'trending-up', 'hand-heart', 'ticket', 'bike')),
  color_key text not null check (color_key ~ '^chart-category-([1-9]|10)$'),
  sort_order integer not null,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index categories_name on config.categories (coalesce(owner_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));

create table config.budgets (
  owner_id uuid not null references config.profiles(id) on delete cascade,
  category_id text not null references config.categories(id) on delete restrict,
  monthly_limit_cents bigint not null check (monthly_limit_cents > 0),
  updated_at timestamptz not null default now(),
  primary key (owner_id, category_id)
);

create table config.fixed_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references config.profiles(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 80),
  nature text not null check (nature in ('income', 'expense')),
  category_id text references config.categories(id) on delete restrict,
  match_key text not null check (char_length(match_key) between 1 and 200),
  expected_cents bigint check (expected_cents is null or expected_cents > 0),
  ended_at date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);

create table config.savings_boxes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references config.profiles(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 80),
  opening_balance_cents bigint not null default 0 check (opening_balance_cents >= 0),
  target_cents bigint check (target_cents is null or target_cents > 0),
  target_date date,
  monthly_contribution_cents bigint check (monthly_contribution_cents is null or monthly_contribution_cents >= 0),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id)
);

create table config.classification_rules (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references config.profiles(id) on delete cascade,
  category_id text not null references config.categories(id) on delete cascade,
  kind text not null check (kind in ('merchant', 'alias', 'token', 'account', 'nature')),
  value text not null check (char_length(value) between 1 and 200),
  weight_bp integer not null check (weight_bp between 1 and 10000),
  origin text not null default 'manual' check (origin in ('feedback', 'manual')),
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index classification_rules_alias on config.classification_rules (owner_id, value) where kind = 'alias';

-- ---------------------------------------------------------------------------
-- raw: o que o provedor mandou (IMP-01). Somente service_role escreve.
-- ---------------------------------------------------------------------------
create table raw.provider_accounts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references config.profiles(id) on delete cascade,
  connection_id uuid not null,
  external_id text not null,
  account_id uuid not null unique,
  payload jsonb not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (owner_id, external_id),
  unique (id, owner_id),
  foreign key (connection_id, owner_id) references config.connections(id, owner_id) on delete cascade,
  foreign key (account_id, owner_id) references config.accounts(id, owner_id) on delete cascade
);

create table raw.provider_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references config.profiles(id) on delete cascade,
  provider_account_id uuid not null,
  external_id text not null,
  payload jsonb not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  -- o provedor apagou ou trocou o item: o fato some das telas, as decisoes ficam
  deleted_at timestamptz,
  unique (owner_id, external_id),
  unique (id, owner_id),
  foreign key (provider_account_id, owner_id) references raw.provider_accounts(id, owner_id) on delete cascade
);

create table raw.provider_bills (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references config.profiles(id) on delete cascade,
  provider_account_id uuid not null,
  external_id text not null,
  due_date date,
  payload jsonb not null,
  last_seen_at timestamptz not null default now(),
  unique (owner_id, external_id),
  foreign key (provider_account_id, owner_id) references raw.provider_accounts(id, owner_id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- ledger: fatos e decisoes
-- ---------------------------------------------------------------------------
create table ledger.facts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references config.profiles(id) on delete cascade,
  account_id uuid not null,
  source text not null check (source in ('pluggy', 'manual')),
  provider_item_id uuid unique,
  description text not null check (char_length(description) between 1 and 120),
  amount_cents bigint not null check (amount_cents <> 0),
  date date not null,
  occurred_at timestamptz,
  provider_category text check (provider_category is null or char_length(provider_category) <= 120),
  operation_type text check (operation_type is null or char_length(operation_type) <= 80),
  merchant text check (merchant is null or char_length(merchant) <= 120),
  bill_external_id text,
  bill_due_date date,
  installment_number smallint check (installment_number is null or installment_number between 1 and 240),
  installment_total smallint check (installment_total is null or installment_total between 1 and 240),
  original_fact_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  constraint facts_source_item check ((source = 'pluggy') = (provider_item_id is not null)),
  constraint facts_installment_pair check ((installment_number is null) = (installment_total is null) and coalesce(installment_number <= installment_total, true)),
  foreign key (account_id, owner_id) references config.accounts(id, owner_id) on delete cascade,
  foreign key (provider_item_id, owner_id) references raw.provider_items(id, owner_id) on delete cascade,
  foreign key (original_fact_id, owner_id) references ledger.facts(id, owner_id) on delete set null (original_fact_id)
);
create index facts_owner_date on ledger.facts (owner_id, date);
create index facts_account_date on ledger.facts (account_id, date);

create table ledger.decisions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references config.profiles(id) on delete cascade,
  fact_id uuid not null,
  kind text not null check (kind in ('nature', 'category', 'fixed', 'receivable', 'same_as')),
  author text not null check (author in ('owner', 'auto')),
  reason text check (reason is null or char_length(reason) <= 120),
  created_at timestamptz not null default now(),
  -- nature
  nature text check (nature in ('income', 'expense', 'refund', 'reimbursement', 'own_transfer', 'card_payment',
    'savings_contribution', 'savings_withdrawal', 'adjustment')),
  counterpart_fact_id uuid,
  outside_app boolean,
  awaiting_counterpart boolean,
  statement_card_account_id uuid,
  statement_competence text check (statement_competence is null or statement_competence ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  savings_box_id uuid,
  linked_to_fact_id uuid,
  split_transfer_cents bigint check (split_transfer_cents is null or split_transfer_cents > 0),
  split_category_id text references config.categories(id) on delete restrict,
  -- category
  category_id text references config.categories(id) on delete restrict,
  confidence_bp integer check (confidence_bp is null or confidence_bp between 0 and 10000),
  explanation jsonb,
  -- fixed
  fixed_item_id uuid,
  -- receivable
  receivable_cents bigint check (receivable_cents is null or receivable_cents > 0),
  receivable_bp integer check (receivable_bp is null or receivable_bp between 1 and 10000),
  -- same_as
  same_as_fact_id uuid,
  constraint decisions_nature_shape check ((kind = 'nature') = (nature is not null)
    and (kind = 'nature' or (counterpart_fact_id is null and outside_app is null and awaiting_counterpart is null
      and statement_card_account_id is null and statement_competence is null and savings_box_id is null
      and linked_to_fact_id is null and split_transfer_cents is null and split_category_id is null))),
  constraint decisions_statement_pair check ((statement_card_account_id is null) = (statement_competence is null)),
  constraint decisions_split_pair check ((split_transfer_cents is null) = (split_category_id is null)),
  constraint decisions_category_shape check ((kind = 'category') = (category_id is not null)
    and (kind = 'category' or (confidence_bp is null and explanation is null))),
  constraint decisions_fixed_shape check (kind = 'fixed' or fixed_item_id is null),
  constraint decisions_receivable_shape check ((kind = 'receivable' or (receivable_cents is null and receivable_bp is null))
    and not (receivable_cents is not null and receivable_bp is not null)),
  constraint decisions_same_as_shape check (kind = 'same_as' or same_as_fact_id is null),
  foreign key (fact_id, owner_id) references ledger.facts(id, owner_id) on delete cascade,
  foreign key (counterpart_fact_id, owner_id) references ledger.facts(id, owner_id) on delete cascade,
  foreign key (linked_to_fact_id, owner_id) references ledger.facts(id, owner_id) on delete cascade,
  foreign key (same_as_fact_id, owner_id) references ledger.facts(id, owner_id) on delete cascade,
  foreign key (statement_card_account_id, owner_id) references config.accounts(id, owner_id) on delete cascade,
  foreign key (savings_box_id, owner_id) references config.savings_boxes(id, owner_id) on delete cascade,
  foreign key (fixed_item_id, owner_id) references config.fixed_items(id, owner_id) on delete cascade
);
create index decisions_fact on ledger.decisions (fact_id, kind, created_at desc);
create index decisions_owner_created on ledger.decisions (owner_id, created_at);

create table ledger.statement_marks (
  owner_id uuid not null references config.profiles(id) on delete cascade,
  card_account_id uuid not null,
  competence text not null check (competence ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  settled_at timestamptz not null default now(),
  primary key (owner_id, card_account_id, competence),
  foreign key (card_account_id, owner_id) references config.accounts(id, owner_id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- ops
-- ---------------------------------------------------------------------------
create table ops.sync_runs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references config.profiles(id) on delete cascade,
  connection_id uuid not null,
  trigger text not null check (trigger in ('initial', 'manual', 'webhook', 'resume', 'open')),
  status text not null default 'pending' check (status in ('pending', 'running', 'succeeded', 'failed')),
  checkpoint jsonb not null default '{}'::jsonb,
  items_received integer not null default 0 check (items_received >= 0),
  facts_created integer not null default 0 check (facts_created >= 0),
  facts_updated integer not null default 0 check (facts_updated >= 0),
  skipped integer not null default 0 check (skipped >= 0),
  error_code text check (error_code is null or char_length(error_code) <= 80),
  error_message text check (error_message is null or char_length(error_message) <= 240),
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (connection_id, owner_id) references config.connections(id, owner_id) on delete cascade
);
create unique index sync_runs_one_running on ops.sync_runs (connection_id) where status = 'running';

create table ops.webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider_event_id text not null unique,
  event_type text not null,
  item_id text,
  payload jsonb not null,
  status text not null default 'received' check (status in ('received', 'processing', 'processed', 'failed', 'ignored')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  last_error text check (last_error is null or char_length(last_error) <= 240),
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

-- ---------------------------------------------------------------------------
-- private: segredos (D-064)
-- ---------------------------------------------------------------------------
create table private.pluggy_credentials (
  owner_id uuid primary key references config.profiles(id) on delete cascade,
  client_id text not null check (char_length(client_id) between 8 and 200 and client_id !~ '\s'),
  secret_id uuid not null,
  tested_at timestamptz not null,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Funcoes auxiliares
-- ---------------------------------------------------------------------------
create function private.require_owner() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  current_owner uuid := auth.uid();
begin
  if current_owner is null or not exists (select 1 from config.profiles p where p.id = current_owner) then
    raise exception 'owner_required' using errcode = '42501';
  end if;
  return current_owner;
end;
$$;

create function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- GER-02: o app nunca altera nem apaga fato importado; so o backend (service_role) renormaliza.
create function private.protect_imported_facts() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- Vale tambem dentro das RPC (security definer): o papel do JWT continua authenticated. Cascatas (profundidade > 1) passam.
  if old.source = 'pluggy' and coalesce(auth.role(), '') = 'authenticated' and pg_trigger_depth() = 1 then
    raise exception 'imported_fact_is_immutable' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.source <> old.source or new.owner_id <> old.owner_id then
    raise exception 'fact_identity_is_immutable' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- GER-02: decisao nunca e editada; corrigir e gravar outra (desfazer apaga so a sua ultima).
create function private.decisions_append_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'decisions_are_append_only' using errcode = '42501';
end;
$$;

-- Primeiro usuario criado vira o proprietario (cadastro publico desligado no Auth).
create function private.provision_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from config.profiles) then
    insert into config.profiles (id, email) values (new.id, coalesce(new.email, ''));
  end if;
  return new;
end;
$$;

create trigger profiles_touch before update on config.profiles for each row execute function private.touch_updated_at();
create trigger connections_touch before update on config.connections for each row execute function private.touch_updated_at();
create trigger accounts_touch before update on config.accounts for each row execute function private.touch_updated_at();
create trigger cards_touch before update on config.cards for each row execute function private.touch_updated_at();
create trigger categories_touch before update on config.categories for each row execute function private.touch_updated_at();
create trigger budgets_touch before update on config.budgets for each row execute function private.touch_updated_at();
create trigger fixed_items_touch before update on config.fixed_items for each row execute function private.touch_updated_at();
create trigger savings_boxes_touch before update on config.savings_boxes for each row execute function private.touch_updated_at();
create trigger facts_protect before update or delete on ledger.facts for each row execute function private.protect_imported_facts();
create trigger decisions_append_only before update on ledger.decisions for each row execute function private.decisions_append_only();
create trigger auth_users_provision_owner after insert on auth.users for each row execute function private.provision_owner();

-- Instancia que ja tem exatamente um usuario: ele e o proprietario.
insert into config.profiles (id, email)
select u.id, coalesce(u.email, '') from auth.users u
where (select count(*) from auth.users) = 1
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Categorias do sistema (as mesmas em toda instancia)
-- ---------------------------------------------------------------------------
insert into config.categories (id, owner_id, name, applicability, recurring_income, icon_key, color_key, sort_order) values
  ('housing', null, 'Moradia', 'expense', false, 'home', 'chart-category-1', 1),
  ('home_bills', null, U&'Contas dom\00e9sticas', 'expense', false, 'receipt', 'chart-category-5', 2),
  ('groceries', null, 'Supermercado', 'expense', false, 'shopping-cart', 'chart-category-2', 3),
  ('delivery', null, 'Delivery/iFood', 'expense', false, 'utensils', 'chart-category-4', 4),
  ('restaurants', null, 'Restaurantes', 'expense', false, 'utensils', 'chart-category-3', 5),
  ('ride_hailing', null, 'Transporte por aplicativo', 'expense', false, 'car', 'chart-category-1', 6),
  ('public_transport', null, U&'Transporte p\00fablico', 'expense', false, 'bus', 'chart-category-2', 7),
  ('fuel', null, U&'Combust\00edvel', 'expense', false, 'fuel', 'chart-category-4', 8),
  ('health', null, U&'Sa\00fade', 'expense', false, 'heart-pulse', 'chart-category-2', 9),
  ('personal_care', null, 'Cuidados pessoais', 'expense', false, 'sparkles', 'chart-category-3', 10),
  ('leisure', null, 'Lazer', 'expense', false, 'gamepad', 'chart-category-3', 11),
  ('subscriptions', null, 'Assinaturas', 'expense', false, 'repeat', 'chart-category-1', 12),
  ('education', null, U&'Educa\00e7\00e3o', 'expense', false, 'graduation-cap', 'chart-category-2', 13),
  ('travel', null, 'Viagens', 'expense', false, 'plane', 'chart-category-1', 14),
  ('taxes', null, 'Tributos', 'expense', false, 'landmark', 'chart-category-4', 15),
  ('fees_interest', null, 'Tarifas e juros', 'expense', false, 'receipt', 'chart-category-4', 16),
  ('gifts', null, 'Presentes', 'expense', false, 'gift', 'chart-category-3', 17),
  ('salary', null, U&'Sal\00e1rio', 'income', true, 'briefcase', 'chart-category-2', 18),
  ('other_recurring_income', null, 'Outras receitas recorrentes', 'income', true, 'wallet', 'chart-category-1', 19),
  ('extraordinary_income', null, U&'Receitas extraordin\00e1rias', 'income', false, 'sparkles', 'chart-category-4', 20),
  ('transfers', null, U&'Transfer\00eancias', 'neutral', false, 'arrow-left-right', 'chart-category-1', 21),
  ('savings', null, 'Aportes/resgates', 'neutral', false, 'piggy-bank', 'chart-category-2', 22),
  ('other_expenses', null, 'Outros gastos', 'expense', false, 'tag', 'chart-category-5', 23);

-- ---------------------------------------------------------------------------
-- RLS: cada um le so o que e seu
-- ---------------------------------------------------------------------------
alter table config.profiles enable row level security;
alter table config.connections enable row level security;
alter table config.accounts enable row level security;
alter table config.cards enable row level security;
alter table config.categories enable row level security;
alter table config.budgets enable row level security;
alter table config.fixed_items enable row level security;
alter table config.savings_boxes enable row level security;
alter table config.classification_rules enable row level security;
alter table raw.provider_accounts enable row level security;
alter table raw.provider_items enable row level security;
alter table raw.provider_bills enable row level security;
alter table ledger.facts enable row level security;
alter table ledger.decisions enable row level security;
alter table ledger.statement_marks enable row level security;
alter table ops.sync_runs enable row level security;
alter table ops.webhook_events enable row level security;
alter table private.pluggy_credentials enable row level security;

create policy owner_reads on config.profiles for select to authenticated using (id = (select auth.uid()));
create policy owner_reads on config.connections for select to authenticated using (owner_id = (select auth.uid()));
create policy owner_reads on config.accounts for select to authenticated using (owner_id = (select auth.uid()));
create policy owner_reads on config.cards for select to authenticated using (owner_id = (select auth.uid()));
create policy owner_reads on config.categories for select to authenticated using (owner_id is null or owner_id = (select auth.uid()));
create policy owner_reads on config.budgets for select to authenticated using (owner_id = (select auth.uid()));
create policy owner_reads on config.fixed_items for select to authenticated using (owner_id = (select auth.uid()));
create policy owner_reads on config.savings_boxes for select to authenticated using (owner_id = (select auth.uid()));
create policy owner_reads on config.classification_rules for select to authenticated using (owner_id = (select auth.uid()));
create policy owner_reads on raw.provider_items for select to authenticated using (owner_id = (select auth.uid()));
create policy owner_reads on ledger.facts for select to authenticated using (owner_id = (select auth.uid()));
create policy owner_reads on ledger.decisions for select to authenticated using (owner_id = (select auth.uid()));
create policy owner_reads on ledger.statement_marks for select to authenticated using (owner_id = (select auth.uid()));
create policy owner_reads on ops.sync_runs for select to authenticated using (owner_id = (select auth.uid()));
-- raw.provider_accounts, raw.provider_bills, ops.webhook_events, private.*: sem politica para authenticated (so service_role).

-- ---------------------------------------------------------------------------
-- Grants: authenticated so le (pelas views); service_role faz tudo
-- ---------------------------------------------------------------------------
revoke all on all tables in schema config, raw, ledger, ops, private from public, anon, authenticated;
grant select on config.profiles, config.connections, config.accounts, config.cards, config.categories, config.budgets,
  config.fixed_items, config.savings_boxes, config.classification_rules, raw.provider_items, ledger.facts,
  ledger.decisions, ledger.statement_marks, ops.sync_runs to authenticated;
grant all on all tables in schema config, raw, ledger, ops, private to service_role;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on all functions in schema private to service_role;

-- ---------------------------------------------------------------------------
-- public: o que o app enxerga (views com security_invoker: a RLS das tabelas vale)
-- ---------------------------------------------------------------------------
create view public.profile with (security_invoker = true) as
  select id, email, holder_name, review_start_date from config.profiles;
create view public.connections with (security_invoker = true) as
  select id, provider, connector_id, institution_name, status, last_source_updated_at, last_attempt_at, last_success_at,
    last_error, full_backfill_at, created_at from config.connections;
create view public.accounts with (security_invoker = true) as
  select id, connection_id, name, kind, bank_id, opening_balance_cents, archived_at, created_at from config.accounts;
create view public.cards with (security_invoker = true) as
  select account_id, closing_day, due_day, cycle_source, limit_cents, available_cents, limit_updated_at from config.cards;
create view public.categories with (security_invoker = true) as
  select id, owner_id is null as system, name, applicability, recurring_income, icon_key, color_key, sort_order, archived_at
  from config.categories;
create view public.budgets with (security_invoker = true) as
  select category_id, monthly_limit_cents from config.budgets;
create view public.fixed_items with (security_invoker = true) as
  select id, name, nature, category_id, match_key, expected_cents, ended_at, created_at from config.fixed_items;
create view public.savings_boxes with (security_invoker = true) as
  select id, name, opening_balance_cents, target_cents, target_date, monthly_contribution_cents, archived_at from config.savings_boxes;
create view public.classification_rules with (security_invoker = true) as
  select id, category_id, kind, value, weight_bp, origin, enabled from config.classification_rules;
-- Fatos cujo item o provedor apagou ficam fora (as decisoes continuam guardadas).
create view public.facts with (security_invoker = true) as
  select f.id, f.account_id, f.source, f.description, f.amount_cents, f.date, f.occurred_at, f.provider_category,
    f.operation_type, f.merchant, f.bill_external_id, f.bill_due_date, f.installment_number, f.installment_total,
    f.original_fact_id, f.created_at
  from ledger.facts f
  left join raw.provider_items i on i.id = f.provider_item_id
  where i.deleted_at is null;
create view public.decisions with (security_invoker = true) as
  select id, fact_id, kind, author, reason, created_at, nature, counterpart_fact_id, outside_app, awaiting_counterpart,
    statement_card_account_id, statement_competence, savings_box_id, linked_to_fact_id, split_transfer_cents,
    split_category_id, category_id, confidence_bp, explanation, fixed_item_id, receivable_cents, receivable_bp, same_as_fact_id
  from ledger.decisions;
create view public.statement_marks with (security_invoker = true) as
  select card_account_id, competence, settled_at from ledger.statement_marks;
create view public.sync_runs with (security_invoker = true) as
  select id, connection_id, trigger, status, items_received, facts_created, facts_updated, skipped, error_code,
    started_at, finished_at, created_at from ops.sync_runs;

revoke all on public.profile, public.connections, public.accounts, public.cards, public.categories, public.budgets,
  public.fixed_items, public.savings_boxes, public.classification_rules, public.facts, public.decisions,
  public.statement_marks, public.sync_runs from public, anon, authenticated;
grant select on public.profile, public.connections, public.accounts, public.cards, public.categories, public.budgets,
  public.fixed_items, public.savings_boxes, public.classification_rules, public.facts, public.decisions,
  public.statement_marks, public.sync_runs to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- RPC de escrita (so o dono). Validam posse e forma; regra de negocio fica no dominio.
-- ---------------------------------------------------------------------------

-- Decisoes em lote (ex.: "este e os iguais"). Cada item: {fact_id, kind, ...colunas do tipo}.
create function public.record_decisions(p_items jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
  item jsonb;
  total integer := 0;
begin
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'invalid_batch' using errcode = '22023'; end if;
  if not (jsonb_array_length(p_items) between 1 and 500) then raise exception 'invalid_batch' using errcode = '22023'; end if;
  for item in select * from jsonb_array_elements(p_items) loop
    if exists (select 1 from unnest(array[item->>'category_id', item->>'split_category_id']) as ref(id)
        where ref.id is not null and not exists (select 1 from config.categories c where c.id = ref.id
          and (c.owner_id is null or c.owner_id = current_owner) and c.archived_at is null)) then
      raise exception 'category_not_found' using errcode = '22023';
    end if;
    insert into ledger.decisions (owner_id, fact_id, kind, author, reason, nature, counterpart_fact_id, outside_app,
      awaiting_counterpart, statement_card_account_id, statement_competence, savings_box_id, linked_to_fact_id,
      split_transfer_cents, split_category_id, category_id, fixed_item_id, receivable_cents, receivable_bp, same_as_fact_id)
    values (current_owner, (item->>'fact_id')::uuid, item->>'kind', 'owner', left(item->>'reason', 120), item->>'nature',
      (item->>'counterpart_fact_id')::uuid, (item->>'outside_app')::boolean, null,
      (item->>'statement_card_account_id')::uuid, item->>'statement_competence', (item->>'savings_box_id')::uuid,
      (item->>'linked_to_fact_id')::uuid, (item->>'split_transfer_cents')::bigint, item->>'split_category_id',
      item->>'category_id', (item->>'fixed_item_id')::uuid, (item->>'receivable_cents')::bigint,
      (item->>'receivable_bp')::integer, (item->>'same_as_fact_id')::uuid);
    total := total + 1;
  end loop;
  return total;
end;
$$;

-- Desfazer: apaga a sua ultima decisao daquele tipo no lancamento; a anterior (sua ou do app) volta a valer.
create function public.undo_decision(p_decision_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
  target ledger.decisions%rowtype;
begin
  select * into target from ledger.decisions where id = p_decision_id and owner_id = current_owner and author = 'owner';
  if target.id is null then raise exception 'decision_not_found' using errcode = '22023'; end if;
  if exists (select 1 from ledger.decisions d where d.fact_id = target.fact_id and d.kind = target.kind and d.author = 'owner'
      and d.created_at > target.created_at) then
    raise exception 'only_latest_decision_can_be_undone' using errcode = '22023';
  end if;
  delete from ledger.decisions where id = target.id;
end;
$$;

-- Lancamento manual (LIV-08).
create function public.create_manual_fact(p_account_id uuid, p_date date, p_amount_cents bigint, p_description text,
  p_installment_number smallint default null, p_installment_total smallint default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
  created uuid;
begin
  insert into ledger.facts (owner_id, account_id, source, description, amount_cents, date, installment_number, installment_total)
  values (current_owner, p_account_id, 'manual', trim(p_description), p_amount_cents, p_date, p_installment_number, p_installment_total)
  returning id into created;
  return created;
end;
$$;

create function public.update_manual_fact(p_fact_id uuid, p_account_id uuid, p_date date, p_amount_cents bigint, p_description text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
begin
  update ledger.facts set account_id = p_account_id, date = p_date, amount_cents = p_amount_cents, description = trim(p_description)
  where id = p_fact_id and owner_id = current_owner and source = 'manual';
  if not found then raise exception 'manual_fact_not_found' using errcode = '22023'; end if;
end;
$$;

create function public.delete_manual_fact(p_fact_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
begin
  delete from ledger.facts where id = p_fact_id and owner_id = current_owner and source = 'manual';
  if not found then raise exception 'manual_fact_not_found' using errcode = '22023'; end if;
end;
$$;

-- Perfil
create function public.set_holder_name(p_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
begin
  update config.profiles set holder_name = nullif(trim(p_name), '') where id = current_owner;
end;
$$;

create function public.set_review_start(p_date date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
begin
  if p_date is not null and p_date > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'review_start_in_future' using errcode = '22023';
  end if;
  update config.profiles set review_start_date = p_date where id = current_owner;
end;
$$;

-- Contas
create function public.create_manual_account(p_name text, p_kind text, p_opening_balance_cents bigint) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
  created uuid;
begin
  insert into config.accounts (owner_id, name, kind, opening_balance_cents)
  values (current_owner, trim(p_name), p_kind, coalesce(p_opening_balance_cents, 0)) returning id into created;
  return created;
end;
$$;

create function public.update_account(p_account_id uuid, p_name text, p_opening_balance_cents bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
begin
  update config.accounts set name = trim(p_name), opening_balance_cents = coalesce(p_opening_balance_cents, 0)
  where id = p_account_id and owner_id = current_owner;
  if not found then raise exception 'account_not_found' using errcode = '22023'; end if;
end;
$$;

create function public.set_account_archived(p_account_id uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
begin
  update config.accounts set archived_at = case when p_archived then coalesce(archived_at, now()) end
  where id = p_account_id and owner_id = current_owner;
  if not found then raise exception 'account_not_found' using errcode = '22023'; end if;
end;
$$;

-- CON-03: o ciclo que voce define vence o do provedor.
create function public.set_card_cycle(p_account_id uuid, p_closing_day smallint, p_due_day smallint, p_limit_cents bigint default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
begin
  if not exists (select 1 from config.accounts a where a.id = p_account_id and a.owner_id = current_owner and a.kind = 'credit_card') then
    raise exception 'card_not_found' using errcode = '22023';
  end if;
  insert into config.cards (account_id, owner_id, closing_day, due_day, cycle_source, limit_cents)
  values (p_account_id, current_owner, p_closing_day, p_due_day, 'owner', p_limit_cents)
  on conflict (account_id) do update set closing_day = excluded.closing_day, due_day = excluded.due_day, cycle_source = 'owner',
    limit_cents = coalesce(excluded.limit_cents, config.cards.limit_cents);
end;
$$;

-- FAT-07
create function public.set_statement_settled(p_card_account_id uuid, p_competence text, p_settled boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
begin
  if p_settled then
    insert into ledger.statement_marks (owner_id, card_account_id, competence) values (current_owner, p_card_account_id, p_competence)
    on conflict do nothing;
  else
    delete from ledger.statement_marks where owner_id = current_owner and card_account_id = p_card_account_id and competence = p_competence;
  end if;
end;
$$;

-- Categorias personalizadas
create function public.create_category(p_name text, p_applicability text, p_icon_key text, p_color_key text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
  created text := 'custom-' || replace(gen_random_uuid()::text, '-', '');
begin
  insert into config.categories (id, owner_id, name, applicability, icon_key, color_key, sort_order)
  values (created, current_owner, trim(p_name), p_applicability, p_icon_key, p_color_key,
    coalesce((select max(sort_order) from config.categories c where c.owner_id is null or c.owner_id = current_owner), 0) + 1);
  return created;
end;
$$;

create function public.update_category(p_category_id text, p_name text, p_icon_key text, p_color_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
begin
  update config.categories set name = trim(p_name), icon_key = p_icon_key, color_key = p_color_key
  where id = p_category_id and owner_id = current_owner;
  if not found then raise exception 'custom_category_not_found' using errcode = '22023'; end if;
end;
$$;

create function public.set_category_archived(p_category_id text, p_archived boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
begin
  update config.categories set archived_at = case when p_archived then coalesce(archived_at, now()) end
  where id = p_category_id and owner_id = current_owner;
  if not found then raise exception 'custom_category_not_found' using errcode = '22023'; end if;
end;
$$;

-- Excluir so sem dependencias (decisoes, metas, fixos, regras); com historico, arquive.
create function public.delete_category(p_category_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
begin
  delete from config.categories where id = p_category_id and owner_id = current_owner;
  if not found then raise exception 'custom_category_not_found' using errcode = '22023'; end if;
exception when foreign_key_violation then
  raise exception 'category_in_use' using errcode = '23503';
end;
$$;

create function public.set_category_order(p_category_ids text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
begin
  update config.categories c set sort_order = 1000 + o.position
  from unnest(p_category_ids) with ordinality as o(id, position)
  where c.id = o.id and c.owner_id = current_owner;
end;
$$;

-- Metas
create function public.set_budget(p_category_id text, p_monthly_limit_cents bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
begin
  if p_monthly_limit_cents is null then
    delete from config.budgets where owner_id = current_owner and category_id = p_category_id;
    return;
  end if;
  if not exists (select 1 from config.categories c where c.id = p_category_id and (c.owner_id is null or c.owner_id = current_owner)
      and c.applicability = 'expense') then
    raise exception 'expense_category_not_found' using errcode = '22023';
  end if;
  insert into config.budgets (owner_id, category_id, monthly_limit_cents) values (current_owner, p_category_id, p_monthly_limit_cents)
  on conflict (owner_id, category_id) do update set monthly_limit_cents = excluded.monthly_limit_cents;
end;
$$;

-- Fixos
create function public.save_fixed_item(p_id uuid, p_name text, p_nature text, p_category_id text, p_match_key text,
  p_expected_cents bigint, p_ended_at date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
  saved uuid;
begin
  if p_id is null then
    insert into config.fixed_items (owner_id, name, nature, category_id, match_key, expected_cents, ended_at)
    values (current_owner, trim(p_name), p_nature, p_category_id, p_match_key, p_expected_cents, p_ended_at) returning id into saved;
  else
    update config.fixed_items set name = trim(p_name), category_id = p_category_id, expected_cents = p_expected_cents, ended_at = p_ended_at
    where id = p_id and owner_id = current_owner returning id into saved;
    if saved is null then raise exception 'fixed_item_not_found' using errcode = '22023'; end if;
  end if;
  return saved;
end;
$$;

-- Caixinhas
create function public.save_savings_box(p_id uuid, p_name text, p_opening_balance_cents bigint, p_target_cents bigint,
  p_target_date date, p_monthly_contribution_cents bigint) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
  saved uuid;
begin
  if p_id is null then
    insert into config.savings_boxes (owner_id, name, opening_balance_cents, target_cents, target_date, monthly_contribution_cents)
    values (current_owner, trim(p_name), coalesce(p_opening_balance_cents, 0), p_target_cents, p_target_date, p_monthly_contribution_cents)
    returning id into saved;
  else
    update config.savings_boxes set name = trim(p_name), opening_balance_cents = coalesce(p_opening_balance_cents, 0),
      target_cents = p_target_cents, target_date = p_target_date, monthly_contribution_cents = p_monthly_contribution_cents
    where id = p_id and owner_id = current_owner returning id into saved;
    if saved is null then raise exception 'savings_box_not_found' using errcode = '22023'; end if;
  end if;
  return saved;
end;
$$;

create function public.set_savings_box_archived(p_id uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
begin
  update config.savings_boxes set archived_at = case when p_archived then coalesce(archived_at, now()) end
  where id = p_id and owner_id = current_owner;
  if not found then raise exception 'savings_box_not_found' using errcode = '22023'; end if;
end;
$$;

-- Regras de classificacao (CLA-03: confirmar grava o alias pelo app; aqui so persiste)
create function public.save_classification_rule(p_category_id text, p_kind text, p_value text, p_weight_bp integer, p_origin text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
  saved uuid;
begin
  if p_kind = 'alias' then
    delete from config.classification_rules where owner_id = current_owner and kind = 'alias' and value = p_value;
  end if;
  insert into config.classification_rules (owner_id, category_id, kind, value, weight_bp, origin)
  values (current_owner, p_category_id, p_kind, p_value, p_weight_bp, coalesce(p_origin, 'manual')) returning id into saved;
  return saved;
end;
$$;

create function public.delete_classification_rule(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  current_owner uuid := private.require_owner();
begin
  delete from config.classification_rules where id = p_id and owner_id = current_owner;
end;
$$;

-- CLA-06: regras exportaveis, sem ids internos.
create function public.export_classification_rules() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('version', 'rules-v3', 'rules', coalesce(jsonb_agg(jsonb_build_object(
    'categoryId', category_id, 'kind', kind, 'value', value, 'weightBasisPoints', weight_bp, 'origin', origin)
    order by category_id, kind, value), '[]'::jsonb))
  from config.classification_rules where owner_id = private.require_owner();
$$;

-- Chaves do Pluggy: o app so ve se estao configuradas (D-064).
create function public.pluggy_credentials_status() returns table (configured boolean, client_id_suffix text, tested_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.owner_id is not null, right(c.client_id, 4), c.tested_at
  from (select private.require_owner() as owner) o
  left join private.pluggy_credentials c on c.owner_id = o.owner;
$$;

revoke all on all functions in schema public from public, anon;
grant execute on function public.record_decisions(jsonb), public.undo_decision(uuid),
  public.create_manual_fact(uuid, date, bigint, text, smallint, smallint), public.update_manual_fact(uuid, uuid, date, bigint, text),
  public.delete_manual_fact(uuid), public.set_holder_name(text), public.set_review_start(date),
  public.create_manual_account(text, text, bigint), public.update_account(uuid, text, bigint), public.set_account_archived(uuid, boolean),
  public.set_card_cycle(uuid, smallint, smallint, bigint), public.set_statement_settled(uuid, text, boolean),
  public.create_category(text, text, text, text), public.update_category(text, text, text, text),
  public.set_category_archived(text, boolean), public.delete_category(text), public.set_category_order(text[]),
  public.set_budget(text, bigint), public.save_fixed_item(uuid, text, text, text, text, bigint, date),
  public.save_savings_box(uuid, text, bigint, bigint, date, bigint), public.set_savings_box_archived(uuid, boolean),
  public.save_classification_rule(text, text, text, integer, text), public.delete_classification_rule(uuid),
  public.export_classification_rules(), public.pluggy_credentials_status()
  to authenticated, service_role;
