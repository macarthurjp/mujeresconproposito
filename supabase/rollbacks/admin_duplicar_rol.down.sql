-- Reversión de 20261228100000_admin_duplicar_rol.sql (los roles ya duplicados se conservan como roles normales).
begin;
drop function if exists public.admin_duplicar_rol(uuid, text);
delete from supabase_migrations.schema_migrations where version = '20261228100000';
commit;
