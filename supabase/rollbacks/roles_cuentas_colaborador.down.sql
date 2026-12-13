-- Reversión de 20261227100000_roles_cuentas_colaborador.sql.
begin;
drop trigger if exists admin_guardia_excepciones_colaborador on public.admin_user_permission_overrides;
drop function if exists public.admin_guardia_excepciones_colaborador();
drop trigger if exists admin_guardia_rol_colaborador on public.admin_role_assignments;
drop function if exists public.admin_guardia_rol_colaborador();
delete from supabase_migrations.schema_migrations where version = '20261227100000';
commit;
