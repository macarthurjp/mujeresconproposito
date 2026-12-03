-- ROLLBACK COMPLETO de la Tienda Solidaria (las 10 migraciones 20261202100000 … 20261205120000, RC5 + RC6).
-- Para volver solo de RC6 a RC5 conservando los datos de RC5: tienda_rc6.down.sql.
-- Deja la base como estaba en el corte 20261130100000. Probado sobre datos sintéticos (ver docs/TIENDA-PLAN-ROLLBACK.md).
--
-- ⚠ DESTRUYE los datos de la tienda (artículos, órdenes, liquidaciones, auditoría). Antes: respaldo (TIENDA-PLAN-RESPALDO-PRODUCCION.md).
-- Guarda: si hay órdenes, aborta salvo que la sesión declare explícitamente:  set tienda.rollback_con_datos = 'si';
-- No toca: el bucket ni los archivos de Storage (las imágenes en la carpeta tienda/ se conservan), el historial de migraciones
-- (supabase_migrations.schema_migrations: ver el plan), ni ninguna otra tabla de la app salvo las filas de la tienda.
begin;

do $$
begin
  if to_regclass('public.tienda_ordenes') is not null
     and exists (select 1 from public.tienda_ordenes)
     and coalesce(current_setting('tienda.rollback_con_datos', true), '') <> 'si' then
    raise exception 'Hay órdenes de la tienda. Haz respaldo y ejecuta antes: set tienda.rollback_con_datos = ''si'';';
  end if;
end $$;

-- Tarea programada de expiración (scripts/tienda_programar_expiracion.sql), si existe. Solo esa tarea; el resto de cron no se toca.
do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.unschedule(jobid) from cron.job where jobname = 'tienda-expirar-reservas';
  end if;
end $$;

-- Objetos fuera del espacio tienda_* que añadieron las migraciones.
drop policy if exists "store articles upload images" on storage.objects;
drop policy if exists "store articles delete images" on storage.objects;
-- RC6: justificantes privados. El bucket solo se elimina si está vacío (los archivos nunca se borran desde aquí).
drop policy if exists "store receipts upload" on storage.objects;
drop policy if exists "store receipts read" on storage.objects;
do $$
begin
  if to_regclass('storage.buckets') is not null then
    delete from storage.buckets b where b.id = 'tienda-justificantes'
      and not exists (select 1 from storage.objects o where o.bucket_id = 'tienda-justificantes');
  end if;
end $$;
drop policy if exists "Store settings manage store recipients" on public.notification_recipients;

delete from public.notification_recipients where form = 'store';
alter table public.notification_recipients drop constraint if exists notification_recipients_form_check;
alter table public.notification_recipients
  add constraint notification_recipients_form_check check (form = any (array['contact'::text, 'join'::text]));

delete from public.form_verification_fallbacks where action = 'store-order';
alter table public.form_verification_fallbacks drop constraint if exists form_verification_fallbacks_action_check;
alter table public.form_verification_fallbacks
  add constraint form_verification_fallbacks_action_check check (action = any (array['join'::text, 'contact'::text]));

-- Permisos de la tienda (las asignaciones a roles y excepciones por usuario se borran en cascada).
delete from public.admin_permission_catalog where module_key like 'store\_%';

-- Tablas, secuencia y funciones tienda_*.
do $$
declare r record;
begin
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relname like 'tienda\_%' loop
    execute format('drop table if exists public.%I cascade', r.relname);
  end loop;
  for r in select p.oid::regprocedure as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'tienda\_%' loop
    execute format('drop function if exists %s cascade', r.f);
  end loop;
end $$;
drop sequence if exists public.tienda_orden_seq;
drop sequence if exists public.tienda_vendedor_seq;
drop sequence if exists public.tienda_liquidacion_seq;

commit;
