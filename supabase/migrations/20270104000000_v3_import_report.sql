-- Balanco v3 - relatorio da migracao v2 -> v3 para o dono (fase 5, V3-011). Somente ASCII (D-069).
-- Entrega a ultima importacao aplicada: pendencias (MIG-01) e os totais que a v2 mostrava (MIG-03). A conferencia
-- roda no app com o dominio v3; o banco so guarda. Instancia sem importacao recebe null.
create function public.v2_import_report() returns jsonb
language sql stable security definer set search_path = '' as $$
  select (select jsonb_build_object('applied_at', i.applied_at, 'report', i.report, 'totals', i.payload->'totals')
    from ops.v2_imports i where i.applied_at is not null order by i.applied_at desc limit 1)
  from (select private.require_owner()) o;
$$;

revoke all on function public.v2_import_report() from public, anon;
grant execute on function public.v2_import_report() to authenticated, service_role;
