-- Projetos Supabase criados a partir de 30/05/2026 nao concedem mais acesso automatico
-- as tabelas do schema public para anon/authenticated/service_role (changelog 45329).
-- As Edge Functions usam service_role (ignora RLS, mas nao ignora GRANT), entao em
-- instancias novas falhavam com "permission denied for table pluggy_connections".
-- Concede explicitamente ao service_role; anon e authenticated continuam com os grants
-- explicitos de cada migration. Idempotente: em projetos antigos nao muda nada.

grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Tabelas futuras criadas pelas migrations (role postgres) ja nascem acessiveis ao service_role.
alter default privileges for role postgres in schema public
  grant select, insert, update, delete on tables to service_role;
alter default privileges for role postgres in schema public
  grant usage, select on sequences to service_role;
