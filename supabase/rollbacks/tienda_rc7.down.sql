-- ROLLBACK de RC7 → RC6 de la Tienda Solidaria (migraciones 20261206100000, 20261206110000, 20261206120000).
-- GENERADO por supabase/scripts/generar_rollback_rc7.py: no editar a mano (regenerar y comprobar con --comprobar).
-- Restaura el ESQUEMA de RC6. Probado en local (supabase/scripts/recuperacion_rc7_docker.sh). NO ejecutado nunca en producción.
--
-- Guarda: aborta si existe cualquier dato propio de RC7 (solicitudes o autorizaciones financieras, regularizaciones, liquidaciones
-- validadas/devueltas/parcialmente conciliadas, cobros validados o rechazados, avisos a vendedores, roles creados desde plantillas
-- o plantillas asignadas). En ese caso NO hay rollback destructivo: se corrige hacia delante o se restaura el respaldo previo a RC7.
-- El historial de permisos (admin_permisos_historial) SE CONSERVA con su protección (es auditoría).
-- Límite documentado: las claves financieras que RC7 retiró de los roles (DEC-1) NO se reponen solas (constan en el historial).
begin;

do $$
declare n bigint;
begin
  if to_regclass('public.admin_permisos_financieros') is null then raise exception 'RC7 no está aplicada en esta base.'; end if;
  select (select count(*) from public.admin_permiso_solicitudes) + (select count(*) from public.admin_permisos_financieros)
       + (select count(*) from public.tienda_regularizaciones)
       + (select count(*) from public.tienda_liquidaciones_vendedor where estado not in ('preparada', 'confirmada', 'descartada')
                                                                   or validada_por is not null or devuelta_por is not null)
       + (select count(*) from public.tienda_conciliaciones where estado in ('validada', 'rechazada'))
       + (select count(*) from public.tienda_notificaciones where tipo = 'vendedor' or clave is not null or reenvio_de is not null)
       + (select count(*) from public.admin_roles where plantilla_origen is not null)
       + (select count(*) from public.admin_role_assignments a join public.admin_roles r on r.id = a.role_id where r.es_plantilla)
    into n;
  if n > 0 then
    raise exception 'Hay % registros propios de RC7 que RC6 no puede representar: no hay rollback destructivo; corrige hacia delante o restaura el respaldo previo a RC7.', n;
  end if;
end $$;

-- Disparadores de RC7 sobre tablas existentes.
drop trigger if exists admin_hist_asignacion on public.admin_role_assignments;
drop trigger if exists admin_hist_rol_permiso on public.admin_role_permissions;
drop trigger if exists admin_guardia_rol_permiso on public.admin_role_permissions;
drop trigger if exists admin_hist_excepcion on public.admin_user_permission_overrides;
drop trigger if exists admin_guardia_excepcion on public.admin_user_permission_overrides;
drop trigger if exists admin_hist_rol on public.admin_roles;
drop trigger if exists admin_guardia_plantilla on public.admin_roles;
drop trigger if exists admin_guardia_plantilla_alta on public.admin_roles;
drop trigger if exists admin_hist_usuario on public.user_roles;
drop trigger if exists tienda_notif_operacion on public.tienda_orden_vendedores;
drop trigger if exists tienda_notif_prorroga on public.tienda_reserva_prorrogas;
drop trigger if exists tienda_notif_reembolso on public.tienda_reembolsos;
drop trigger if exists tienda_notif_liquidacion on public.tienda_liquidaciones_vendedor;
drop trigger if exists tienda_notif_cobro on public.tienda_conciliaciones;

-- Plantillas (sin asignar: comprobado arriba) y sus permisos; clave de catálogo nueva.
delete from public.admin_role_permissions where role_id in (select id from public.admin_roles where es_plantilla);
delete from public.admin_roles where es_plantilla;
alter table public.admin_roles drop constraint if exists admin_roles_sugeridos_financieros;
alter table public.admin_roles drop column if exists permisos_financieros_sugeridos, drop column if exists plantilla_origen,
  drop column if exists plantilla_clave, drop column if exists es_plantilla;
delete from public.admin_permission_catalog where permission_key = 'roles_audit.view';

-- Tablas nuevas (vacías: comprobado arriba). El historial de permisos se conserva.
alter table public.tienda_justificantes drop constraint if exists tienda_just_un_padre;
alter table public.tienda_justificantes drop column if exists regularizacion_id;
alter table public.tienda_justificantes add constraint tienda_just_un_padre check ((conciliacion_id is null) <> (reembolso_id is null));
alter table public.tienda_ajustes_vendedor drop constraint if exists tienda_ajuste_origen;
alter table public.tienda_ajustes_vendedor drop column if exists regularizacion_id;
alter table public.tienda_ajustes_vendedor alter column orden_vendedor_id set not null;
drop table if exists public.tienda_regularizaciones, public.admin_permisos_financieros, public.admin_permiso_solicitudes cascade;

-- Liquidaciones y cobros: estados y columnas de RC6 (definiciones literales de 20261205120000_tienda_rc6_finanzas.sql).
alter table public.tienda_liquidaciones_vendedor drop constraint if exists tienda_liq_dos_personas;
alter table public.tienda_liquidaciones_vendedor drop constraint if exists tienda_liq_estado_rc7;
alter table public.tienda_liquidaciones_vendedor drop column if exists doble_validacion, drop column if exists validada_por,
  drop column if exists validada_at, drop column if exists devuelta_por, drop column if exists devuelta_at, drop column if exists devolucion_motivo,
  drop column if exists reenviada_por, drop column if exists reenviada_at, drop column if exists revisiones;
alter table public.tienda_liquidaciones_vendedor add constraint tienda_liquidaciones_vendedor_estado_check check (estado in ('preparada', 'confirmada', 'descartada'));
alter table public.tienda_conciliaciones drop constraint if exists tienda_conc_dos_personas;
alter table public.tienda_conciliaciones drop constraint if exists tienda_conc_estado_rc7;
drop index if exists public.tienda_conc_ref_idx;
alter table public.tienda_conciliaciones drop column if exists validada_por, drop column if exists validada_at, drop column if exists rechazada_por,
  drop column if exists rechazada_at, drop column if exists rechazo_motivo;
alter table public.tienda_conciliaciones add constraint tienda_conciliaciones_estado_check check (estado in ('registrada', 'anulada'));

-- Notificaciones: forma de RC5/RC6 (sin avisos a vendedores: comprobado arriba). La política RLS de RC7 usa la columna
-- «financiero»: se retira antes de las columnas y se recrea abajo con su texto de RC6.
drop policy if exists "store notifications read" on public.tienda_notificaciones;
drop index if exists public.tienda_notificaciones_clave_idx;
drop index if exists public.tienda_notificaciones_pendientes_idx;
drop index if exists public.tienda_notificaciones_unica_idx;
alter table public.tienda_notificaciones drop constraint if exists tienda_notificaciones_vendedor_datos;
alter table public.tienda_notificaciones drop column if exists evento, drop column if exists clave, drop column if exists orden_vendedor_id,
  drop column if exists vendedor_id, drop column if exists liquidacion_id, drop column if exists financiero, drop column if exists datos,
  drop column if exists reenvio_de, drop column if exists solicitado_por, drop column if exists proveedor_id;
alter table public.tienda_notificaciones drop constraint if exists tienda_notificaciones_tipo_check;
alter table public.tienda_notificaciones add constraint tienda_notificaciones_tipo_check check (tipo in ('administracion', 'comprador'));
alter table public.tienda_notificaciones drop constraint if exists tienda_notificaciones_estado_check;
alter table public.tienda_notificaciones add constraint tienda_notificaciones_estado_check check (estado in ('pendiente', 'enviando', 'enviada', 'fallida'));
alter table public.tienda_notificaciones alter column orden_id set not null;
create unique index if not exists tienda_notificaciones_unica_idx on public.tienda_notificaciones (orden_id, tipo, lower(destinatario));

-- Políticas de RC6 (texto literal de sus migraciones).
create policy "store notifications read" on public.tienda_notificaciones for select to authenticated
  using (public.has_admin_module_permission('store_orders', 'view'));
drop policy if exists "store receipts upload" on storage.objects;
create policy "store receipts upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'tienda-justificantes' and (storage.foldername(name))[1] in ('conciliaciones', 'reembolsos')
              and (public.has_admin_module_permission('store_finance', 'settle') or public.has_admin_module_permission('store_finance', 'refund')));
drop policy if exists "store receipts read" on storage.objects;
create policy "store receipts read" on storage.objects for select to authenticated
  using (bucket_id = 'tienda-justificantes'
         and (public.has_admin_module_permission('store_finance', 'receipts') or public.has_admin_module_permission('store_finance', 'settle')));
drop policy if exists "store receipts metadata read" on public.tienda_justificantes;
create policy "store receipts metadata read" on public.tienda_justificantes for select to authenticated
  using (public.has_admin_module_permission('store_finance', 'receipts') or public.has_admin_module_permission('store_finance', 'settle')
         or public.has_admin_module_permission('store_finance', 'refund'));

-- Funciones nuevas de RC7 (y la sobrecarga nueva de tienda_notificacion_resultado).
drop function if exists public.tienda_notificacion_resultado(uuid, boolean, text, text);
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_es_permiso_financiero' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_fin_cancelar' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_fin_estado' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_fin_resolver' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_fin_revocar' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_fin_solicitar' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_guardar_excepciones' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_guardar_permisos_rol' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_guardia_excepcion' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_guardia_plantilla' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_guardia_plantilla_alta' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_guardia_rol_permiso' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_hist_asignacion' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_hist_excepcion' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_hist_financiero' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_hist_rol' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_hist_rol_permiso' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_hist_solicitud' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_hist_usuario' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_historial' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_nombre' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_origen' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_permiso_financiero_vigente' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_permisos_de_rol' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_rol_desde_plantilla' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_rol_diferencias' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_cobro_validar' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_liq_exigir_otra_persona' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_liquidacion_actualizar_estado' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_liquidacion_devolver' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_liquidacion_reenviar' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_liquidacion_saldo' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_liquidacion_validar' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_liquidaciones_admin' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_notif_encolar' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_notif_liquidacion' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_notif_operacion' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_notif_trg_cobro' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_notif_trg_liquidacion' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_notif_trg_operacion' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_notif_trg_prorroga' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_notif_trg_reembolso' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_notif_trg_regularizacion' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_notificacion_exigir' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_notificacion_reenviar' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_notificacion_reintentar' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_notificaciones_vendedor_por_enviar' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_puede_procesar_notificaciones' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_reembolso_estado' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_reg_inmutable' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_regularizacion_proponer' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_regularizacion_resolver' loop execute format('drop function %s cascade', r.f); end loop; end $$;

-- Funciones sustituidas por RC7: última definición literal anterior a RC7.

-- public.admin_save_role (de 20261116120000_central_admin_roles.sql)
create or replace function public.admin_save_role(p_name text, p_description text default '', p_role_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare result_id uuid;
begin
  if not public.is_super_admin() then raise exception 'Solo Super Admin puede administrar roles.' using errcode='42501'; end if;
  if nullif(btrim(p_name),'') is null or length(btrim(p_name)) > 80 then raise exception 'El nombre del rol es obligatorio (máximo 80 caracteres).'; end if;
  if p_role_id is null then
    insert into public.admin_roles(name,description,created_by) values (btrim(p_name),left(coalesce(p_description,''),300),auth.uid()) returning id into result_id;
  else
    update public.admin_roles set name=btrim(p_name),description=left(coalesce(p_description,''),300),updated_at=now() where id=p_role_id returning id into result_id;
    if result_id is null then raise exception 'No se encontró el rol.'; end if;
  end if;
  return result_id;
end;
$$;

-- public.admin_save_role_permissions (de 20261116130000_view_only_roles.sql)
create or replace function public.admin_save_role_permissions(p_role_id uuid, p_permissions text[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_super_admin() then raise exception 'Solo Super Admin puede administrar roles.' using errcode='42501'; end if;
  if not exists(select 1 from public.admin_roles where id=p_role_id) then raise exception 'No se encontró el rol.'; end if;
  if exists(select 1 from unnest(coalesce(p_permissions,'{}')) x where not exists(select 1 from public.admin_permission_catalog c where c.permission_key=x)) then raise exception 'La lista contiene permisos desconocidos.'; end if;
  if exists(select 1 from public.admin_roles where id=p_role_id and view_only)
     and exists(select 1 from unnest(coalesce(p_permissions,'{}')) x join public.admin_permission_catalog c on c.permission_key=x where c.action_key<>'view') then
    raise exception 'Este rol es de solo lectura: solo admite permisos de visualizar.' using errcode='42501';
  end if;
  delete from public.admin_role_permissions where role_id=p_role_id;
  insert into public.admin_role_permissions(role_id,permission_key) select p_role_id, distinct_key from (select distinct unnest(coalesce(p_permissions,'{}')) distinct_key) x;
  update public.admin_roles set updated_at=now() where id=p_role_id;
end;
$$;

-- public.admin_save_user_overrides (de 20261116130000_view_only_roles.sql)
create or replace function public.admin_save_user_overrides(p_user_id uuid, p_overrides jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare item record;
begin
  if not public.is_super_admin() then raise exception 'Solo Super Admin puede cambiar excepciones.' using errcode='42501'; end if;
  if p_user_id=auth.uid() then raise exception 'No puedes cambiar tus propios permisos.' using errcode='42501'; end if;
  if exists(select 1 from public.user_roles where user_id=p_user_id and is_super_admin and not is_revoked) then raise exception 'Las cuentas Super Admin conservan sus permisos protegidos.' using errcode='42501'; end if;
  if not exists(select 1 from public.admin_role_assignments where user_id=p_user_id) then raise exception 'Asigna un rol antes de configurar excepciones.'; end if;
  if jsonb_typeof(coalesce(p_overrides,'{}'::jsonb)) <> 'object' then raise exception 'Formato de excepciones inválido.'; end if;
  delete from public.admin_user_permission_overrides where user_id=p_user_id;
  for item in select key,value from jsonb_each(coalesce(p_overrides,'{}'::jsonb)) loop
    if not exists(select 1 from public.admin_permission_catalog where permission_key=item.key) or jsonb_typeof(item.value)<>'boolean' then raise exception 'Excepción de permiso inválida.'; end if;
    if (item.value)::text::boolean and public.admin_user_is_view_only(p_user_id)
       and exists(select 1 from public.admin_permission_catalog where permission_key=item.key and action_key<>'view') then
      raise exception 'Esta persona tiene un rol de solo lectura: no se le pueden permitir acciones de modificar.' using errcode='42501';
    end if;
    insert into public.admin_user_permission_overrides(user_id,permission_key,allowed,updated_by)
      values(p_user_id,item.key,(item.value)::text::boolean,auth.uid());
  end loop;
end;
$$;

-- public.admin_user_has_permission (de 20261116150000_unify_permissions.sql)
create or replace function public.admin_user_has_permission(p_user_id uuid, p_module text, p_action text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare allowed_value boolean; assigned_role uuid;
begin
  if auth.role() <> 'service_role' then raise exception 'Forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.admin_permission_catalog where permission_key = p_module || '.' || p_action) then return false; end if;
  if not exists (select 1 from public.user_roles where user_id = p_user_id and not is_revoked) then return false; end if;
  if exists (select 1 from public.user_roles where user_id = p_user_id and is_super_admin and not is_revoked) then return true; end if;
  if p_action <> 'view' and public.admin_user_is_view_only(p_user_id) then return false; end if;
  select allowed into allowed_value from public.admin_user_permission_overrides where user_id = p_user_id and permission_key = p_module || '.' || p_action;
  if found then return allowed_value; end if;
  select role_id into assigned_role from public.admin_role_assignments where user_id = p_user_id;
  if not found then return false; end if;
  return exists (select 1 from public.admin_role_permissions where role_id = assigned_role and permission_key = p_module || '.' || p_action);
end;
$$;
revoke all on function public.admin_user_has_permission(uuid,text,text) from public, anon, authenticated;
grant execute on function public.admin_user_has_permission(uuid,text,text) to service_role;

-- public.has_admin_module_permission (de 20261116150000_unify_permissions.sql)
create or replace function public.has_admin_module_permission(p_module text, p_action text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  permission_name text := p_module || '.' || p_action;
  assigned_role uuid;
  overridden boolean;
begin
  if uid is null or not exists (select 1 from public.admin_permission_catalog where permission_key = permission_name) then return false; end if;
  if public.is_super_admin() then return true; end if;
  if not exists (select 1 from public.user_roles where user_id = uid and not is_revoked) then return false; end if;
  if p_action <> 'view' and public.admin_user_is_view_only(uid) then return false; end if;
  select allowed into overridden from public.admin_user_permission_overrides where user_id = uid and permission_key = permission_name;
  if found then return overridden; end if;
  select role_id into assigned_role from public.admin_role_assignments where user_id = uid;
  if not found then return false; end if;
  return exists (select 1 from public.admin_role_permissions where role_id = assigned_role and permission_key = permission_name);
end;
$$;
revoke all on function public.has_admin_module_permission(text,text) from public, anon;
grant execute on function public.has_admin_module_permission(text,text) to authenticated;

-- public.tienda_conc_inmutable (de 20261205120000_tienda_rc6_finanzas.sql)
create or replace function public.tienda_conc_inmutable() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.estado <> 'registrada' or new.estado <> 'anulada'
     or (to_jsonb(new) - array['estado', 'anulada_por', 'anulada_at', 'anulacion_motivo']) <> (to_jsonb(old) - array['estado', 'anulada_por', 'anulada_at', 'anulacion_motivo']) then
    raise exception 'Una conciliación no se modifica: se anula (antes de confirmar) y se registra otra.' using errcode = '42501';
  end if;
  return new;
end; $$;
revoke all on function public.tienda_conc_inmutable() from public, anon, authenticated;

-- public.tienda_conciliacion_anular (de 20261205120000_tienda_rc6_finanzas.sql)
create or replace function public.tienda_conciliacion_anular(p_conciliacion uuid, p_motivo text, p_excepcion text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare exc boolean; c public.tienda_conciliaciones%rowtype; est text;
begin
  exc := public.tienda_exigir_financiero('settle', p_excepcion);
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indica el motivo de la anulación.' using errcode = '22023'; end if;
  select * into c from public.tienda_conciliaciones where id = p_conciliacion for update;
  if not found then raise exception 'La conciliación no existe.'; end if;
  if c.estado <> 'registrada' then raise exception 'La conciliación ya está anulada.'; end if;
  select estado into est from public.tienda_liquidaciones_vendedor where id = c.liquidacion_id for update;
  if est <> 'preparada' then raise exception 'La liquidación ya está confirmada: las diferencias se documentan con una nueva conciliación, no anulando la anterior.'; end if;
  update public.tienda_conciliaciones set estado = 'anulada', anulada_por = auth.uid(), anulada_at = now(), anulacion_motivo = left(btrim(p_motivo), 500) where id = p_conciliacion;
  perform public.tienda_auditar('conciliacion.anulada', 'tienda_conciliaciones', p_conciliacion::text, jsonb_build_object('motivo', left(btrim(p_motivo), 300), 'excepcional', exc));
end; $$;
revoke all on function public.tienda_conciliacion_anular(uuid, text, text) from public, anon;
grant execute on function public.tienda_conciliacion_anular(uuid, text, text) to authenticated;

-- public.tienda_conciliacion_registrar (de 20261205120000_tienda_rc6_finanzas.sql)
create or replace function public.tienda_conciliacion_registrar(p_liquidacion uuid, p_datos jsonb, p_excepcion text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  exc boolean; lv public.tienda_liquidaciones_vendedor%rowtype; cid uuid; k text;
  v_moneda text; v_cmon text; v_bruto numeric(14,2); v_com numeric(14,2); v_neto numeric(14,2); v_tc numeric(18,6); v_ref numeric(18,6); v_fecha date;
  campos text[] := array['fecha', 'metodo', 'referencia_bancaria', 'moneda', 'importe_bruto', 'comision', 'comision_moneda', 'importe_neto',
                         'tipo_cambio', 'tipo_cambio_referencia', 'observaciones'];
begin
  exc := public.tienda_exigir_financiero('settle', p_excepcion);
  if jsonb_typeof(p_datos) <> 'object' then raise exception 'Datos de conciliación no válidos.' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_datos) loop
    if not (k = any(campos)) then raise exception 'Campo no admitido: %.', k using errcode = '22023'; end if;
  end loop;
  select * into lv from public.tienda_liquidaciones_vendedor where id = p_liquidacion for update;
  if not found then raise exception 'La liquidación no existe.'; end if;
  if lv.estado = 'descartada' then raise exception 'La liquidación está descartada.'; end if;
  v_fecha := (p_datos ->> 'fecha')::date;
  if v_fecha is null or v_fecha > current_date then raise exception 'Indica la fecha de recepción (no futura).' using errcode = '22023'; end if;
  v_moneda := upper(btrim(coalesce(p_datos ->> 'moneda', 'DOP')));
  v_cmon := upper(btrim(coalesce(nullif(p_datos ->> 'comision_moneda', ''), v_moneda)));
  v_bruto := (p_datos ->> 'importe_bruto')::numeric;
  v_com := coalesce(nullif(p_datos ->> 'comision', '')::numeric, 0);
  v_tc := case when v_moneda = 'DOP' then 1 else (p_datos ->> 'tipo_cambio')::numeric end;
  v_ref := nullif(p_datos ->> 'tipo_cambio_referencia', '')::numeric;
  if v_bruto is null or v_bruto <= 0 or v_bruto <> round(v_bruto, 2) then raise exception 'Importe bruto no válido.' using errcode = '22023'; end if;
  if v_com < 0 or v_com <> round(v_com, 2) then raise exception 'Comisión no válida.' using errcode = '22023'; end if;
  if v_tc is null or v_tc <= 0 then raise exception 'Indica el tipo de cambio efectivo (DOP por 1 %).', v_moneda using errcode = '22023'; end if;
  if v_moneda = 'DOP' and nullif(p_datos ->> 'tipo_cambio', '') is not null and (p_datos ->> 'tipo_cambio')::numeric <> 1 then
    raise exception 'En DOP el tipo de cambio es 1.' using errcode = '22023';
  end if;
  v_neto := coalesce(nullif(p_datos ->> 'importe_neto', '')::numeric, case when v_cmon = v_moneda then v_bruto - v_com end);
  if v_neto is null or v_neto <= 0 then raise exception 'Indica el importe neto recibido.' using errcode = '22023'; end if;
  insert into public.tienda_conciliaciones (liquidacion_id, fecha, metodo, referencia_bancaria, moneda, importe_bruto, comision, comision_moneda, importe_neto,
      tipo_cambio, tipo_cambio_referencia, equivalente_dop, equivalente_neto_dop, comision_dop, diferencia_cambio_dop, observaciones, excepcional)
    values (p_liquidacion, v_fecha, coalesce(nullif(p_datos ->> 'metodo', ''), 'transferencia'), nullif(left(btrim(coalesce(p_datos ->> 'referencia_bancaria', '')), 200), ''),
      v_moneda, v_bruto, v_com, v_cmon, v_neto, v_tc, v_ref, round(v_bruto * v_tc, 2), round(v_neto * v_tc, 2),
      case when v_cmon = v_moneda then round(v_com * v_tc, 2) when v_cmon = 'DOP' then v_com end,
      case when v_ref is not null then round(v_bruto * (v_tc - v_ref), 2) end,
      nullif(left(btrim(coalesce(p_datos ->> 'observaciones', '')), 1000), ''), exc)
    returning id into cid;
  perform public.tienda_auditar('conciliacion.registrada', 'tienda_conciliaciones', cid::text, jsonb_build_object(
    'liquidacion', lv.numero, 'moneda', v_moneda, 'bruto', v_bruto, 'comision', v_com, 'comision_moneda', v_cmon, 'neto', v_neto,
    'tipo_cambio', v_tc, 'equivalente_dop', round(v_bruto * v_tc, 2), 'excepcional', exc));
  return cid;
end; $$;
revoke all on function public.tienda_conciliacion_registrar(uuid, jsonb, text) from public, anon;
grant execute on function public.tienda_conciliacion_registrar(uuid, jsonb, text) to authenticated;

-- public.tienda_dashboard (de 20261205120000_tienda_rc6_finanzas.sql)
create or replace function public.tienda_dashboard(p_desde date default null, p_hasta date default null, p_estado text default null,
                                                   p_pago text default null, p_articulo uuid default null, p_categoria uuid default null,
                                                   p_vendedor uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb; a jsonb; liqs jsonb; aj jsonb; legado jsonb;
begin
  perform public.tienda_exigir_finanzas('view');
  with f as (select *, (op_estado = 'expirada' or (op_estado = 'cancelada' and op_pago = 'pendiente')) as excl,
                    (aporte - reemb_aporte + reemb_aporte_liquidado) as vivo
               from public.tienda_lineas_rc6(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria, p_vendedor))
  select jsonb_build_object(
      'ordenes', jsonb_build_object(
        'total', (select count(distinct o.id) from public.tienda_ordenes o where o.id in (select orden_id from f)),
        'recibidas', (select count(*) from public.tienda_ordenes o where o.id in (select orden_id from f) and o.estado = 'recibida'),
        'en_proceso', (select count(*) from public.tienda_ordenes o where o.id in (select orden_id from f) and o.estado = 'en_proceso'),
        'completadas', (select count(*) from public.tienda_ordenes o where o.id in (select orden_id from f) and o.estado = 'completada'),
        'entregadas', (select count(*) from public.tienda_ordenes o where o.id in (select orden_id from f) and o.estado = 'entregada'),
        'canceladas', (select count(*) from public.tienda_ordenes o where o.id in (select orden_id from f) and o.estado = 'cancelada'),
        'expiradas', (select count(*) from public.tienda_ordenes o where o.id in (select orden_id from f) and o.estado = 'expirada')),
      'operaciones', jsonb_build_object('total', count(distinct operacion_id),
        'pendientes_pago', count(distinct operacion_id) filter (where op_pago = 'pendiente' and not excl),
        'pagadas_sin_entregar', count(distinct operacion_id) filter (where op_pago in ('pagado', 'reembolsado_parcial') and op_estado <> 'entregada'),
        'entregadas', count(distinct operacion_id) filter (where op_estado = 'entregada'),
        'canceladas', count(distinct operacion_id) filter (where op_estado = 'cancelada'),
        'expiradas', count(distinct operacion_id) filter (where op_estado = 'expirada')),
      'ventas_registradas', coalesce(sum(total) filter (where not excl), 0),
      'ventas_pendientes_pago', coalesce(sum(total) filter (where op_pago = 'pendiente' and not excl), 0),
      'ventas_pagadas', coalesce(sum(total - reemb_total) filter (where op_pago <> 'pendiente'), 0),
      'ventas_entregadas', coalesce(sum(total - reemb_total) filter (where op_estado = 'entregada'), 0),
      'ventas_canceladas', coalesce(sum(total) filter (where excl), 0),
      'reembolsos', coalesce(sum(reemb_total), 0),
      'total_descuentos', coalesce(sum(descuento - reemb_descuento) filter (where not excl), 0),
      'total_itbis', coalesce(sum(itbis - reemb_itbis) filter (where not excl), 0),
      'aportes_base', jsonb_build_object(
        -- Aporte vigente de lo pagado, neto de reembolsos (lo liquidado y reembolsado después se ve como crédito del vendedor).
        'neto_vigente', coalesce(sum(aporte - reemb_aporte) filter (where op_pago <> 'pendiente' and not excl), 0),
        'estimado', coalesce(sum(aporte) filter (where op_pago = 'pendiente' and not excl), 0),
        'devengado', coalesce(sum(vivo) filter (where op_pago in ('pagado', 'reembolsado_parcial') and op_estado <> 'entregada' and not liquidada_rc5), 0),
        'exigible', coalesce(sum(vivo) filter (where op_pago <> 'pendiente' and op_estado = 'entregada' and not liquidada_rc5), 0),
        'pendiente_liquidacion', coalesce(sum(vivo) filter (where op_pago <> 'pendiente' and op_estado = 'entregada' and liq_estado is null and not liquidada_rc5 and vendedor_id is not null), 0),
        'sin_vendedor', coalesce(sum(vivo) filter (where op_pago <> 'pendiente' and op_estado = 'entregada' and vendedor_id is null and not liquidada_rc5), 0),
        'en_liquidacion', coalesce(sum(vivo) filter (where liq_estado = 'preparada'), 0),
        'liquidado', coalesce(sum(vivo) filter (where liq_estado = 'confirmada'), 0),
        'liquidado_rc5', coalesce(sum(aporte) filter (where liquidada_rc5 and op_pago <> 'pendiente'), 0)))
    into r from f;
  a := r -> 'aportes_base';
  -- Ajustes, liquidaciones y conciliaciones: por vendedor y por fecha del propio registro.
  select jsonb_build_object(
      'creditos', coalesce(sum(importe) filter (where tipo = 'credito_vendedor'), 0),
      'reducciones', coalesce(sum(importe) filter (where tipo = 'reduccion_exigible'), 0),
      'saldo_favor_vendedores', coalesce(sum(public.tienda_ajuste_saldo(id)) filter (where tipo = 'credito_vendedor'), 0))
    into aj from public.tienda_ajustes_vendedor
   where (p_vendedor is null or vendedor_id = p_vendedor)
     and (p_desde is null or created_at >= p_desde::timestamptz) and (p_hasta is null or created_at < (p_hasta + 1)::timestamptz);
  select jsonb_build_object(
      'preparadas', count(*) filter (where estado = 'preparada'), 'confirmadas', count(*) filter (where estado = 'confirmada'),
      'neto_confirmado', coalesce(sum(aporte_neto) filter (where estado = 'confirmada'), 0),
      'ajustes_compensados', coalesce(sum(ajustes_aplicados) filter (where estado = 'confirmada'), 0),
      'recibido', coalesce(sum(public.tienda_liquidacion_recibido(id)) filter (where estado in ('preparada', 'confirmada')), 0),
      'saldo_pendiente', coalesce(sum(greatest(aporte_neto - public.tienda_liquidacion_recibido(id), 0)) filter (where estado = 'confirmada'), 0)::numeric(12,2),
      'diferencias', coalesce(sum(public.tienda_liquidacion_recibido(id) - aporte_neto) filter (where estado = 'confirmada'), 0))
    into liqs from public.tienda_liquidaciones_vendedor
   where (p_vendedor is null or vendedor_id = p_vendedor)
     and (p_desde is null or preparada_at >= p_desde::timestamptz) and (p_hasta is null or preparada_at < (p_hasta + 1)::timestamptz);
  select jsonb_build_object('liquidado_rc5', coalesce((select sum(importe_total) from public.tienda_liquidaciones), 0),
                            'ajustes_rc5', coalesce((select sum(importe) from public.tienda_ajustes), 0)) into legado;
  return (r - 'aportes_base') || jsonb_build_object(
    'aportes', a || jsonb_build_object(
        'ajustes_credito', aj -> 'creditos', 'reducciones_por_reembolso', aj -> 'reducciones', 'saldo_favor_vendedores', aj -> 'saldo_favor_vendedores',
        'recibido', liqs -> 'recibido', 'saldo_pendiente', liqs -> 'saldo_pendiente', 'diferencias_conciliacion', liqs -> 'diferencias',
        -- Claves de RC5 (compatibilidad): confirmado = pagado vivo; pendiente_entrega = pagado sin liquidar; entregado = liquidado.
        'confirmado', (a ->> 'neto_vigente')::numeric,
        'pendiente_entrega', (a ->> 'devengado')::numeric + (a ->> 'pendiente_liquidacion')::numeric + (a ->> 'en_liquidacion')::numeric + (a ->> 'sin_vendedor')::numeric,
        'entregado', (a ->> 'liquidado')::numeric + (a ->> 'liquidado_rc5')::numeric,
        'ajustes_por_reembolso', ((legado ->> 'ajustes_rc5')::numeric - (aj ->> 'creditos')::numeric)::numeric(12,2)),
    'liquidaciones', liqs, 'legado_rc5', legado);
end; $$;
revoke all on function public.tienda_dashboard(date, date, text, text, uuid, uuid, uuid) from public, anon;
grant execute on function public.tienda_dashboard(date, date, text, text, uuid, uuid, uuid) to authenticated;

-- public.tienda_estado_aporte (de 20261205120000_tienda_rc6_finanzas.sql)
create or replace function public.tienda_estado_aporte(p_estado text, p_pago text, p_liq text, p_rc5 boolean) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_estado = 'expirada' or (p_estado = 'cancelada' and p_pago = 'pendiente') then 'sin aporte'
    when p_pago = 'pendiente' then 'estimado'
    when p_rc5 then 'liquidado (RC5)'
    when p_liq = 'confirmada' then 'liquidado'
    when p_liq = 'preparada' then 'en liquidación'
    when p_pago = 'reembolsado' and p_estado <> 'entregada' then 'sin aporte'
    when p_estado = 'entregada' then 'exigible'
    else 'devengado' end;
$$;
revoke all on function public.tienda_estado_aporte(text, text, text, boolean) from public, anon;

-- public.tienda_exigir_financiero (de 20261205100000_tienda_rc6_vendedores.sql)
create or replace function public.tienda_exigir_financiero(p_accion text, p_excepcion text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if public.tienda_permiso_explicito('store_finance', p_accion) then return false; end if;
  if public.is_super_admin() then
    if char_length(btrim(coalesce(p_excepcion, ''))) >= 15 then
      insert into public.tienda_auditoria (user_id, accion, entidad, entidad_id, detalle)
        values (auth.uid(), 'acceso_excepcional', 'store_finance', p_accion,
                jsonb_build_object('permiso', 'store_finance.' || p_accion, 'motivo', left(btrim(p_excepcion), 500), 'superadministrador', true));
      return true;
    end if;
    raise exception 'Se requiere el permiso explícito «store_finance.%». Un superadministrador solo puede intervenir de forma excepcional indicando el motivo (mínimo 15 caracteres), que queda auditado.', p_accion
      using errcode = '42501';
  end if;
  raise exception 'No tienes permiso para esta acción.' using errcode = '42501';
end; $$;
revoke all on function public.tienda_exigir_financiero(text, text) from public, anon, authenticated;

-- public.tienda_justificante_acceso (de 20261205120000_tienda_rc6_finanzas.sql)
create or replace function public.tienda_justificante_acceso(p_justificante uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare j public.tienda_justificantes%rowtype;
begin
  if not (public.has_admin_module_permission('store_finance', 'receipts') or public.has_admin_module_permission('store_finance', 'settle')) then
    raise exception 'No tienes permiso para consultar justificantes.' using errcode = '42501';
  end if;
  select * into j from public.tienda_justificantes where id = p_justificante;
  if not found then raise exception 'El justificante no existe.'; end if;
  perform public.tienda_auditar('justificante.consultado', 'tienda_justificantes', j.id::text, jsonb_build_object('ruta', j.storage_path));
  return j.storage_path;
end; $$;
revoke all on function public.tienda_justificante_acceso(uuid) from public, anon;
grant execute on function public.tienda_justificante_acceso(uuid) to authenticated;

-- public.tienda_justificante_registrar (de 20261205120000_tienda_rc6_finanzas.sql)
create or replace function public.tienda_justificante_registrar(p_tipo text, p_padre uuid, p_ruta text, p_nombre text, p_excepcion text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare exc boolean; obj record; jid uuid; v_mime text; v_tam bigint; nom text;
begin
  if p_tipo = 'conciliacion' then
    exc := public.tienda_exigir_financiero('settle', p_excepcion);
    if not exists (select 1 from public.tienda_conciliaciones where id = p_padre and estado = 'registrada') then raise exception 'La conciliación no existe o está anulada.'; end if;
  elsif p_tipo = 'reembolso' then
    exc := public.tienda_exigir_financiero('refund', p_excepcion);
    if not exists (select 1 from public.tienda_reembolsos where id = p_padre) then raise exception 'El reembolso no existe.'; end if;
  else
    raise exception 'Tipo de justificante no válido.' using errcode = '22023';
  end if;
  if p_ruta !~ ('^' || case when p_tipo = 'conciliacion' then 'conciliaciones' else 'reembolsos' end || '/' || p_padre::text
                || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|jpeg|png|webp)$') then
    raise exception 'Ruta del justificante no válida.' using errcode = '22023';
  end if;
  select o.* into obj from storage.objects o where o.bucket_id = 'tienda-justificantes' and o.name = p_ruta;
  if not found then raise exception 'El archivo no se encontró en el almacenamiento privado.' using errcode = 'P0002'; end if;
  -- Lógica de tres valores: sin owner_id (o con owner nulo) la comparación da NULL; se trata como «no es el propietario».
  if auth.uid() is null or not (coalesce(obj.owner = auth.uid(), false) or coalesce((to_jsonb(obj) ->> 'owner_id') = auth.uid()::text, false)) then
    raise exception 'Solo quien subió el archivo puede registrarlo.' using errcode = '42501';
  end if;
  v_mime := obj.metadata ->> 'mimetype'; v_tam := (obj.metadata ->> 'size')::bigint;
  if v_mime is null or v_mime not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp') then raise exception 'Tipo de archivo no admitido (PDF, JPG, PNG o WebP).' using errcode = '22023'; end if;
  if v_tam is null or v_tam <= 0 or v_tam > 10485760 then raise exception 'El archivo supera 10 MB o está vacío.' using errcode = '22023'; end if;
  nom := left(regexp_replace(btrim(coalesce(p_nombre, '')), '[[:cntrl:]/\\<>]', '', 'g'), 150);
  if nom = '' then nom := 'justificante'; end if;
  insert into public.tienda_justificantes (conciliacion_id, reembolso_id, storage_path, nombre_archivo, mime, tamano)
    values (case when p_tipo = 'conciliacion' then p_padre end, case when p_tipo = 'reembolso' then p_padre end, p_ruta, nom, v_mime, v_tam)
    returning id into jid;
  perform public.tienda_auditar('justificante.registrado', 'tienda_justificantes', jid::text,
    jsonb_build_object('tipo', p_tipo, 'padre', p_padre, 'mime', v_mime, 'tamano', v_tam, 'excepcional', exc));
  return jid;
end; $$;
revoke all on function public.tienda_justificante_registrar(text, uuid, text, text, text) from public, anon;
grant execute on function public.tienda_justificante_registrar(text, uuid, text, text, text) to authenticated;

-- public.tienda_liq_inmutable (de 20261205120000_tienda_rc6_finanzas.sql)
create or replace function public.tienda_liq_inmutable() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.estado <> 'preparada' then
    raise exception 'La liquidación % está %: no se modifica (corrige con un ajuste).', old.numero, old.estado using errcode = '42501';
  end if;
  if new.numero <> old.numero or new.vendedor_id <> old.vendedor_id or new.aporte_bruto <> old.aporte_bruto
     or new.periodo_desde is distinct from old.periodo_desde or new.periodo_hasta is distinct from old.periodo_hasta
     or new.preparada_at <> old.preparada_at or new.preparada_por is distinct from old.preparada_por then
    raise exception 'Los datos de una liquidación no se modifican.' using errcode = '42501';
  end if;
  return new;
end; $$;
revoke all on function public.tienda_liq_inmutable() from public, anon, authenticated;

-- public.tienda_liquidacion_confirmar (de 20261205120000_tienda_rc6_finanzas.sql)
create or replace function public.tienda_liquidacion_confirmar(p_liquidacion uuid, p_fecha date default null, p_excepcion text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare exc boolean; lv public.tienda_liquidaciones_vendedor%rowtype; rec numeric(12,2);
begin
  exc := public.tienda_exigir_financiero('settle', p_excepcion);
  select * into lv from public.tienda_liquidaciones_vendedor where id = p_liquidacion for update;
  if not found then raise exception 'La liquidación no existe.'; end if;
  if lv.estado <> 'preparada' then raise exception 'Solo se confirman liquidaciones preparadas.'; end if;
  if coalesce(p_fecha, current_date) > current_date then raise exception 'La fecha de confirmación no puede ser futura.' using errcode = '22023'; end if;
  -- P17: con importe a recibir, debe constar al menos una conciliación con justificante.
  if lv.aporte_neto > 0 and not exists (select 1 from public.tienda_conciliaciones c join public.tienda_justificantes j on j.conciliacion_id = c.id
                                         where c.liquidacion_id = p_liquidacion and c.estado = 'registrada') then
    raise exception 'Para confirmar, registra la conciliación del importe recibido y adjunta su justificante.' using errcode = '23514';
  end if;
  rec := public.tienda_liquidacion_recibido(p_liquidacion);
  update public.tienda_liquidaciones_vendedor set estado = 'confirmada', confirmada_por = auth.uid(), confirmada_at = now(),
         fecha_confirmacion = coalesce(p_fecha, current_date), excepcional_confirmacion = exc where id = p_liquidacion;
  perform public.tienda_auditar('liquidacion.confirmada', 'tienda_liquidaciones_vendedor', p_liquidacion::text, jsonb_build_object(
    'numero', lv.numero, 'neto', lv.aporte_neto, 'recibido_dop', rec, 'diferencia', rec - lv.aporte_neto,
    'misma_persona_que_preparo', lv.preparada_por = auth.uid(), 'excepcional', exc));
end; $$;
revoke all on function public.tienda_liquidacion_confirmar(uuid, date, text) from public, anon;
grant execute on function public.tienda_liquidacion_confirmar(uuid, date, text) to authenticated;

-- public.tienda_liquidacion_descartar (de 20261205120000_tienda_rc6_finanzas.sql)
create or replace function public.tienda_liquidacion_descartar(p_liquidacion uuid, p_motivo text, p_excepcion text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare exc boolean; lv public.tienda_liquidaciones_vendedor%rowtype;
begin
  exc := public.tienda_exigir_financiero('prepare', p_excepcion);
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indica el motivo del descarte.' using errcode = '22023'; end if;
  select * into lv from public.tienda_liquidaciones_vendedor where id = p_liquidacion for update;
  if not found then raise exception 'La liquidación no existe.'; end if;
  if lv.estado <> 'preparada' then raise exception 'Solo se descartan liquidaciones preparadas (no confirmadas).'; end if;
  if exists (select 1 from public.tienda_conciliaciones where liquidacion_id = p_liquidacion and estado = 'registrada') then
    raise exception 'Anula primero las conciliaciones registradas de esta liquidación.';
  end if;
  update public.tienda_liquidaciones_vendedor set estado = 'descartada', descartada_por = auth.uid(), descartada_at = now(), descarte_motivo = left(btrim(p_motivo), 500)
   where id = p_liquidacion;
  update public.tienda_liquidacion_items set activo = false where liquidacion_id = p_liquidacion and activo;
  update public.tienda_ajuste_aplicaciones set activo = false where liquidacion_id = p_liquidacion and activo;
  perform public.tienda_auditar('liquidacion.descartada', 'tienda_liquidaciones_vendedor', p_liquidacion::text,
    jsonb_build_object('numero', lv.numero, 'motivo', left(btrim(p_motivo), 300), 'excepcional', exc));
end; $$;
revoke all on function public.tienda_liquidacion_descartar(uuid, text, text) from public, anon;
grant execute on function public.tienda_liquidacion_descartar(uuid, text, text) to authenticated;

-- public.tienda_liquidacion_recibido (de 20261205120000_tienda_rc6_finanzas.sql)
create or replace function public.tienda_liquidacion_recibido(p_liquidacion uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(equivalente_dop), 0)::numeric(12,2) from public.tienda_conciliaciones where liquidacion_id = p_liquidacion and estado = 'registrada';
$$;
revoke all on function public.tienda_liquidacion_recibido(uuid) from public, anon, authenticated;

-- public.tienda_mis_permisos_financieros (de 20261205100000_tienda_rc6_vendedores.sql)
create or replace function public.tienda_mis_permisos_financieros() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'superadministrador', public.is_super_admin(),
    'explicitos', coalesce((select jsonb_agg(c.action_key order by c.action_key) from public.admin_permission_catalog c
                             where c.module_key = 'store_finance' and public.tienda_permiso_explicito('store_finance', c.action_key)), '[]'::jsonb));
$$;
revoke all on function public.tienda_mis_permisos_financieros() from public, anon;
grant execute on function public.tienda_mis_permisos_financieros() to authenticated;

-- public.tienda_notificaciones_por_enviar (de 20261202110000_tienda_solidaria_orders.sql)
create or replace function public.tienda_notificaciones_por_enviar(p_orden uuid)
returns table (id uuid, tipo text, destinatario text) language sql volatile security definer set search_path = '' as $$
  -- Reclama las notificaciones de forma atómica: dos invocaciones simultáneas (envío inicial y reintento manual)
  -- nunca reciben la misma fila, así no se duplican los correos. Un reclamo abandonado (función caída) se recupera a los 10 min.
  update public.tienda_notificaciones n
     set estado = 'enviando', updated_at = now()
   where n.id in (select c.id from public.tienda_notificaciones c
                   where c.orden_id = p_orden and c.intentos < 5
                     and (c.estado = 'pendiente' or (c.estado = 'enviando' and c.updated_at < now() - interval '10 minutes'))
                   order by c.created_at for update skip locked)
  returning n.id, n.tipo, n.destinatario;
$$;
revoke all on function public.tienda_notificaciones_por_enviar(uuid) from public, anon, authenticated;
grant execute on function public.tienda_notificaciones_por_enviar(uuid) to service_role;

-- public.tienda_orden_admin (de 20261205120000_tienda_rc6_finanzas.sql)
create or replace function public.tienda_orden_admin(p_orden uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if not public.has_admin_module_permission('store_orders', 'view') then
    raise exception 'No tienes permiso para consultar órdenes.' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'id', o.id, 'numero', o.numero, 'fecha', o.created_at, 'estado', o.estado, 'estado_pago', o.estado_pago, 'moneda', o.moneda,
    'reserva_vence_at', o.reserva_vence_at, 'expirada_at', o.expirada_at, 'cancelacion_motivo', o.cancelacion_motivo,
    'comprador', jsonb_build_object('nombre', o.nombre, 'apellido', o.apellido, 'email', o.email, 'telefono', o.telefono, 'whatsapp', o.whatsapp),
    'observaciones', o.observaciones, 'subtotal', o.subtotal, 'descuento_total', o.descuento_total, 'itbis_total', o.itbis_total,
    'total', o.total, 'aporte_total', o.aporte_total,
    'prorrogas', coalesce((select jsonb_agg(jsonb_build_object('anterior', p.anterior, 'nueva', p.nueva, 'motivo', p.motivo, 'por', p.created_by, 'fecha', p.created_at) order by p.created_at)
                             from public.tienda_reserva_prorrogas p where p.orden_id = o.id), '[]'::jsonb),
    'lineas', coalesce((select jsonb_agg(to_jsonb(l) - 'orden_id' order by l.nombre, l.talla, l.color) from public.tienda_orden_lineas l where l.orden_id = o.id), '[]'::jsonb),
    'operaciones', coalesce((select jsonb_agg(to_jsonb(s) || jsonb_build_object(
        'exigible', public.tienda_op_exigible(s.id),
        'liquidacion', (select jsonb_build_object('id', lv.id, 'numero', lv.numero, 'estado', lv.estado) from public.tienda_liquidacion_items i
                          join public.tienda_liquidaciones_vendedor lv on lv.id = i.liquidacion_id where i.orden_vendedor_id = s.id and i.activo),
        'liquidada_rc5', exists (select 1 from public.tienda_liquidacion_ordenes lo where lo.orden_id = s.orden_id),
        'reembolsos', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at) from public.tienda_reembolsos r where r.orden_vendedor_id = s.id), '[]'::jsonb))
      order by s.referencia) from public.tienda_orden_vendedores s where s.orden_id = o.id), '[]'::jsonb))
    into result from public.tienda_ordenes o where o.id = p_orden;
  return result;
end; $$;
revoke all on function public.tienda_orden_admin(uuid) from public, anon;
grant execute on function public.tienda_orden_admin(uuid) to authenticated;

-- public.tienda_permiso_explicito (de 20261205100000_tienda_rc6_vendedores.sql)
create or replace function public.tienda_permiso_explicito(p_module text, p_action text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  k text := p_module || '.' || p_action;
  r uuid; o boolean;
begin
  if uid is null or not exists (select 1 from public.admin_permission_catalog where permission_key = k) then return false; end if;
  if not exists (select 1 from public.user_roles where user_id = uid and not is_revoked) then return false; end if;
  if p_action <> 'view' and public.admin_user_is_view_only(uid) then return false; end if;
  select allowed into o from public.admin_user_permission_overrides where user_id = uid and permission_key = k;
  if found then return o; end if;
  select role_id into r from public.admin_role_assignments where user_id = uid;
  if found then return exists (select 1 from public.admin_role_permissions where role_id = r and permission_key = k); end if;
  return false;
end; $$;
revoke all on function public.tienda_permiso_explicito(text, text) from public, anon;
grant execute on function public.tienda_permiso_explicito(text, text) to authenticated;

-- public.tienda_reembolsar (de 20261205120000_tienda_rc6_finanzas.sql)
create or replace function public.tienda_reembolsar(p_operacion uuid, p_lineas jsonb, p_motivo text, p_referencia text default null,
                                                    p_fecha date default null, p_excepcion text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  exc boolean; s public.tienda_orden_vendedores%rowtype; l public.tienda_orden_lineas%rowtype; e record;
  rid uuid := gen_random_uuid(); liq_conf uuid; liq_prep text; trat text; restante numeric(12,2); m numeric(12,2); cum numeric(12,2);
  n_cum numeric(12,2); d_cum numeric(12,2); i_cum numeric(12,2); a_cum numeric(12,2); rl uuid; repo integer;
  t_sub numeric(12,2) := 0; t_des numeric(12,2) := 0; t_net numeric(12,2) := 0; t_itb numeric(12,2) := 0; t_tot numeric(12,2) := 0; t_apo numeric(12,2) := 0;
  unidades integer := 0; completo boolean; v_tipo text;
begin
  exc := public.tienda_exigir_financiero('refund', p_excepcion);
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indica el motivo del reembolso (mínimo 5 caracteres).' using errcode = '22023'; end if;
  if p_fecha is not null and p_fecha > current_date then raise exception 'La fecha del reembolso no puede ser futura.' using errcode = '22023'; end if;
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) < 1 then raise exception 'Indica al menos una línea a reembolsar.' using errcode = '22023'; end if;
  s := public.tienda_bloquear_operacion(p_operacion);
  if s.estado_pago not in ('pagado', 'reembolsado_parcial') then raise exception 'Solo se reembolsan operaciones pagadas con importe pendiente de reembolsar.'; end if;
  select lv.numero into liq_prep from public.tienda_liquidacion_items i join public.tienda_liquidaciones_vendedor lv on lv.id = i.liquidacion_id
   where i.orden_vendedor_id = s.id and i.activo and lv.estado = 'preparada';
  if found then raise exception 'La operación está en la liquidación preparada %: descártala o confírmala antes de registrar el reembolso.', liq_prep; end if;
  select i.liquidacion_id into liq_conf from public.tienda_liquidacion_items i join public.tienda_liquidaciones_vendedor lv on lv.id = i.liquidacion_id
   where i.orden_vendedor_id = s.id and i.activo and lv.estado = 'confirmada';
  -- RC5: operación legado liquidada con el sistema anterior → también cuenta como ya liquidada.
  if liq_conf is null and exists (select 1 from public.tienda_liquidacion_ordenes lo where lo.orden_id = s.orden_id) then
    select liquidacion_id into liq_conf from public.tienda_liquidacion_ordenes where orden_id = s.orden_id;
  end if;

  insert into public.tienda_reembolsos (id, orden_vendedor_id, orden_id, vendedor_id, tipo, motivo, referencia, fecha, aporte_ya_liquidado, excepcional)
    values (rid, s.id, s.orden_id, s.vendedor_id, 'parcial', left(btrim(p_motivo), 500), nullif(left(btrim(coalesce(p_referencia, '')), 300), ''),
            coalesce(p_fecha, current_date), liq_conf is not null, exc);

  for e in select * from jsonb_to_recordset(p_lineas) as x(linea_id uuid, cantidad integer, importe numeric, tratamiento text) loop
    select * into l from public.tienda_orden_lineas where id = e.linea_id and orden_vendedor_id = s.id for update;
    if not found then raise exception 'La línea indicada no pertenece a esta operación.' using errcode = '22023'; end if;
    if (e.cantidad is null) = (e.importe is null) then raise exception 'Indica unidades O importe (uno de los dos) para «%».', l.nombre using errcode = '22023'; end if;
    trat := coalesce(e.tratamiento, 'sin_devolucion');
    if trat not in ('sin_devolucion', 'devolucion_reponer', 'defectuoso', 'cancelacion_previa') then raise exception 'Tratamiento de inventario no válido.' using errcode = '22023'; end if;
    if trat = 'cancelacion_previa' and s.estado = 'entregada' then raise exception 'Una operación entregada no admite «cancelación antes de la entrega».' using errcode = '22023'; end if;
    restante := l.total - l.reemb_total;
    if e.cantidad is not null then
      if e.cantidad < 1 or e.cantidad > l.cantidad - l.cantidad_reembolsada then
        raise exception 'Unidades a reembolsar no válidas para «%» (disponibles: %).', l.nombre, l.cantidad - l.cantidad_reembolsada using errcode = '22023';
      end if;
      m := case when l.cantidad_reembolsada + e.cantidad = l.cantidad then restante else round(l.total * e.cantidad / l.cantidad, 2) end;
      if m > restante then raise exception 'El reembolso de «%» supera el importe pendiente de reembolsar (%).', l.nombre, restante using errcode = '22023'; end if;
    else
      if trat in ('devolucion_reponer', 'cancelacion_previa') then raise exception 'Reponer inventario exige indicar unidades.' using errcode = '22023'; end if;
      if e.importe <= 0 or e.importe <> round(e.importe, 2) then raise exception 'Importe de reembolso no válido.' using errcode = '22023'; end if;
      if e.importe > restante then raise exception 'El reembolso de «%» supera el importe pendiente de reembolsar (%).', l.nombre, restante using errcode = '22023'; end if;
      m := e.importe;
    end if;
    cum := l.reemb_total + m;
    if cum = l.total then
      n_cum := l.venta_neta; d_cum := l.descuento; i_cum := l.itbis; a_cum := l.aporte;
    else
      -- Fracción acumulada cum/total aplicada a cada concepto (multiplicar antes de dividir: sin truncar la fracción).
      n_cum := round(l.venta_neta * cum / l.total, 2); d_cum := round(l.descuento * cum / l.total, 2); i_cum := cum - n_cum;
      -- Monotonía (cada reembolso suma, nunca resta, en cada concepto).
      if i_cum < l.reemb_itbis then i_cum := l.reemb_itbis; n_cum := cum - i_cum; end if;
      if n_cum < l.reemb_neta then n_cum := l.reemb_neta; i_cum := cum - n_cum; end if;
      if d_cum < l.reemb_descuento then d_cum := l.reemb_descuento; end if;
      a_cum := case when l.venta_neta = 0 then 0 else round(l.aporte * n_cum / l.venta_neta, 2) end;
      if a_cum < l.reemb_aporte then a_cum := l.reemb_aporte; end if;
    end if;
    repo := case when trat in ('devolucion_reponer', 'cancelacion_previa') then e.cantidad else 0 end;
    insert into public.tienda_reembolso_lineas (reembolso_id, linea_id, cantidad, tratamiento, cantidad_repuesta, subtotal, descuento, venta_neta, itbis, total, aporte)
      values (rid, l.id, coalesce(e.cantidad, 0), trat, repo, (n_cum + d_cum) - l.reemb_subtotal, d_cum - l.reemb_descuento, n_cum - l.reemb_neta,
              i_cum - l.reemb_itbis, m, a_cum - l.reemb_aporte)
      returning id into rl;
    update public.tienda_orden_lineas set
      cantidad_reembolsada = cantidad_reembolsada + coalesce(e.cantidad, 0), cantidad_repuesta = cantidad_repuesta + repo,
      reemb_subtotal = n_cum + d_cum, reemb_descuento = d_cum, reemb_neta = n_cum, reemb_itbis = i_cum, reemb_total = cum, reemb_aporte = a_cum,
      reemb_aporte_liquidado = reemb_aporte_liquidado + case when liq_conf is not null then a_cum - l.reemb_aporte else 0 end
    where id = l.id;
    if repo > 0 then
      update public.tienda_variantes set cantidad = cantidad + repo where id = l.variante_id;
      insert into public.tienda_movimientos_stock (variante_id, cantidad, tipo, reembolso_linea_id) values (l.variante_id, repo, 'reposicion_reembolso', rl);
    end if;
    t_sub := t_sub + (n_cum + d_cum) - l.reemb_subtotal; t_des := t_des + d_cum - l.reemb_descuento; t_net := t_net + n_cum - l.reemb_neta;
    t_itb := t_itb + i_cum - l.reemb_itbis; t_tot := t_tot + m; t_apo := t_apo + a_cum - l.reemb_aporte; unidades := unidades + coalesce(e.cantidad, 0);
  end loop;
  if t_tot = 0 and unidades = 0 then raise exception 'No hay nada que reembolsar.' using errcode = '22023'; end if;

  completo := not exists (select 1 from public.tienda_orden_lineas where orden_vendedor_id = s.id and (reemb_total < total or (total = 0 and cantidad_reembolsada < cantidad)));
  v_tipo := case when completo then 'total' else 'parcial' end;
  update public.tienda_reembolsos set tipo = v_tipo, subtotal = t_sub, descuento = t_des, venta_neta = t_net, itbis = t_itb, total = t_tot, aporte = t_apo where id = rid;
  if t_apo > 0 then
    insert into public.tienda_ajustes_vendedor (vendedor_id, orden_vendedor_id, reembolso_id, liquidacion_origen_id, tipo, importe, motivo)
      values (s.vendedor_id, s.id, rid, liq_conf, case when liq_conf is not null then 'credito_vendedor' else 'reduccion_exigible' end, t_apo,
              'Reembolso ' || v_tipo || ' de ' || s.referencia || ': ' || left(btrim(p_motivo), 200));
  end if;
  if completo then
    update public.tienda_orden_vendedores set estado_pago = 'reembolsado',
      estado = case when estado in ('recibida', 'en_proceso', 'completada') then 'cancelada' else estado end,
      cancelada_at = case when estado in ('recibida', 'en_proceso', 'completada') then now() else cancelada_at end,
      cancelada_por = case when estado in ('recibida', 'en_proceso', 'completada') then auth.uid() else cancelada_por end,
      cancelacion_motivo = case when estado in ('recibida', 'en_proceso', 'completada') then 'Reembolso total' else cancelacion_motivo end,
      updated_at = now()
    where id = s.id;
  else
    update public.tienda_orden_vendedores set estado_pago = 'reembolsado_parcial', updated_at = now() where id = s.id;
  end if;
  perform public.tienda_derivar_orden(s.orden_id);
  perform public.tienda_auditar('reembolso.registrado', 'tienda_reembolsos', rid::text, jsonb_build_object(
    'operacion', s.referencia, 'vendedor', s.vendedor_codigo, 'tipo', v_tipo, 'total', t_tot, 'venta_neta', t_net, 'itbis', t_itb,
    'aporte_ajustado', t_apo, 'aporte_ya_liquidado', liq_conf is not null, 'unidades', unidades, 'excepcional', exc));
  return rid;
end; $$;
revoke all on function public.tienda_reembolsar(uuid, jsonb, text, text, date, text) from public, anon;
grant execute on function public.tienda_reembolsar(uuid, jsonb, text, text, date, text) to authenticated;

-- public.tienda_reporte (de 20261205120000_tienda_rc6_finanzas.sql)
create or replace function public.tienda_reporte(p_desde date default null, p_hasta date default null, p_estado text default null,
                                                 p_pago text default null, p_articulo uuid default null, p_categoria uuid default null,
                                                 p_para_exportar boolean default false, p_vendedor uuid default null, p_tipo text default 'pedidos')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  perform public.tienda_exigir_finanzas(case when p_para_exportar then 'export' else 'view' end);
  if p_tipo = 'pedidos' then
    select jsonb_agg(row order by (row ->> 'fecha') desc) into res from (
      select jsonb_build_object('numero', f.pedido, 'fecha', f.fecha, 'comprador', f.comprador, 'telefono', f.telefono,
        'estado', o.estado, 'estado_pago', o.estado_pago, 'operaciones', count(distinct f.operacion_id),
        'subtotal', sum(f.subtotal), 'descuento', sum(f.descuento), 'itbis', sum(f.itbis), 'total', sum(f.total), 'reembolsado', sum(f.reemb_total),
        -- Aporte vigente (neto de reembolsos); lo ya liquidado y después reembolsado figura en el informe de ajustes (crédito).
        'aporte', sum(case when f.op_estado = 'expirada' or (f.op_estado = 'cancelada' and f.op_pago = 'pendiente') then 0 else f.aporte - f.reemb_aporte end),
        -- Vocabulario de RC5 (compatibilidad de la web/app y de las exportaciones existentes).
        'aporte_tipo', case when o.estado in ('cancelada', 'expirada') or o.estado_pago = 'reembolsado' then 'sin aporte' when o.estado_pago = 'pendiente' then 'estimado'
                            when bool_or(f.liq_estado = 'confirmada' or f.liquidada_rc5) then 'entregado' else 'confirmado' end,
        -- Vocabulario de RC6 (DR-45): estimado, devengado, exigible, en liquidación, liquidado, sin aporte; «mixto» si sus operaciones difieren.
        'estado_aporte', case when count(distinct public.tienda_estado_aporte(f.op_estado, f.op_pago, f.liq_estado, f.liquidada_rc5)) = 1
                            then min(public.tienda_estado_aporte(f.op_estado, f.op_pago, f.liq_estado, f.liquidada_rc5)) else 'mixto' end) as row
        from public.tienda_lineas_rc6(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria, p_vendedor) f
        join public.tienda_ordenes o on o.id = f.orden_id
       group by f.orden_id, f.pedido, f.fecha, f.comprador, f.telefono, o.estado, o.estado_pago) q;
  elsif p_tipo = 'operaciones' then
    select jsonb_agg(row order by (row ->> 'fecha') desc, row ->> 'referencia') into res from (
      select jsonb_build_object('referencia', f.operacion, 'pedido', f.pedido, 'fecha', f.fecha, 'comprador', f.comprador, 'vendedor', f.vendedor,
        'estado', f.op_estado, 'estado_pago', f.op_pago, 'entregada_at', f.entregada_at,
        'subtotal', sum(f.subtotal), 'descuento', sum(f.descuento), 'venta_neta', sum(f.venta_neta), 'itbis', sum(f.itbis), 'total', sum(f.total),
        'reembolsado', sum(f.reemb_total), 'aporte', sum(f.aporte), 'aporte_vivo', sum(f.aporte - f.reemb_aporte + f.reemb_aporte_liquidado),
        'estado_aporte', public.tienda_estado_aporte(f.op_estado, f.op_pago, f.liq_estado, f.liquidada_rc5), 'liquidacion', f.liq_numero) as row
        from public.tienda_lineas_rc6(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria, p_vendedor) f
       group by f.operacion_id, f.operacion, f.pedido, f.fecha, f.comprador, f.vendedor, f.op_estado, f.op_pago, f.entregada_at, f.liq_estado, f.liq_numero, f.liquidada_rc5) q;
  elsif p_tipo = 'lineas' then
    select jsonb_agg(jsonb_build_object('pedido', f.pedido, 'fecha', f.fecha, 'operacion', f.operacion, 'vendedor', f.vendedor, 'sku', f.sku, 'articulo', f.articulo,
        'categoria', f.categoria, 'cantidad', f.cantidad, 'precio_unitario', f.precio_unitario, 'descuento_pct', f.descuento_pct, 'itbis_pct', f.itbis_pct,
        'aporte_pct', f.aporte_pct, 'subtotal', f.subtotal, 'descuento', f.descuento, 'venta_neta', f.venta_neta, 'itbis', f.itbis, 'total', f.total,
        'aporte', f.aporte, 'cantidad_reembolsada', f.cantidad_reembolsada, 'reembolsado', f.reemb_total, 'aporte_reembolsado', f.reemb_aporte,
        'estado_aporte', public.tienda_estado_aporte(f.op_estado, f.op_pago, f.liq_estado, f.liquidada_rc5)) order by f.fecha desc, f.operacion, f.sku) into res
      from public.tienda_lineas_rc6(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria, p_vendedor) f;
  elsif p_tipo = 'articulos' then
    select jsonb_agg(row order by row ->> 'articulo') into res from (
      select jsonb_build_object('sku', f.sku, 'articulo', f.articulo, 'vendedor', f.vendedor,
        'unidades', sum(f.cantidad) filter (where not (f.op_estado = 'expirada' or (f.op_estado = 'cancelada' and f.op_pago = 'pendiente'))),
        'unidades_reembolsadas', sum(f.cantidad_reembolsada), 'venta_neta', sum(f.venta_neta - f.reemb_neta) filter (where f.op_pago <> 'pendiente'),
        'itbis', sum(f.itbis - f.reemb_itbis) filter (where f.op_pago <> 'pendiente'), 'total_pagado', sum(f.total - f.reemb_total) filter (where f.op_pago <> 'pendiente'),
        'reembolsado', sum(f.reemb_total), 'aporte', sum(f.aporte - f.reemb_aporte + f.reemb_aporte_liquidado) filter (where f.op_pago <> 'pendiente')) as row
        from public.tienda_lineas_rc6(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria, p_vendedor) f
       group by f.articulo_id, f.sku, f.articulo, f.vendedor) q;
  elsif p_tipo = 'vendedores' or p_tipo = 'saldos' then
    select jsonb_agg(row order by row ->> 'codigo') into res from (
      select jsonb_build_object('codigo', v.codigo, 'vendedor', v.nombre_comercial, 'activo', v.activo,
        'operaciones', (select count(distinct f.operacion_id) from public.tienda_lineas_rc6(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria, v.id) f),
        'ventas_pagadas', coalesce((select sum(f.total - f.reemb_total) from public.tienda_lineas_rc6(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria, v.id) f where f.op_pago <> 'pendiente'), 0),
        'reembolsos', coalesce((select sum(f.reemb_total) from public.tienda_lineas_rc6(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria, v.id) f), 0),
        'aporte_exigible', coalesce((select sum(f.aporte - f.reemb_aporte + f.reemb_aporte_liquidado) from public.tienda_lineas_rc6(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria, v.id) f
                                      where f.op_pago <> 'pendiente' and f.op_estado = 'entregada'), 0),
        'pendiente_liquidacion', coalesce((select sum(f.aporte - f.reemb_aporte + f.reemb_aporte_liquidado) from public.tienda_lineas_rc6(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria, v.id) f
                                      where f.op_pago <> 'pendiente' and f.op_estado = 'entregada' and f.liq_estado is null), 0),
        'liquidado_neto', coalesce((select sum(aporte_neto) from public.tienda_liquidaciones_vendedor where vendedor_id = v.id and estado = 'confirmada'), 0),
        'recibido', coalesce((select sum(public.tienda_liquidacion_recibido(id)) from public.tienda_liquidaciones_vendedor where vendedor_id = v.id and estado in ('preparada', 'confirmada')), 0),
        'saldo_pendiente', coalesce((select sum(greatest(aporte_neto - public.tienda_liquidacion_recibido(id), 0))::numeric(12,2) from public.tienda_liquidaciones_vendedor where vendedor_id = v.id and estado = 'confirmada'), 0),
        'saldo_favor_vendedor', coalesce((select sum(public.tienda_ajuste_saldo(id)) from public.tienda_ajustes_vendedor where vendedor_id = v.id and tipo = 'credito_vendedor'), 0)) as row
        from public.tienda_vendedores v where p_vendedor is null or v.id = p_vendedor) q;
  elsif p_tipo = 'reembolsos' then
    select jsonb_agg(jsonb_build_object('fecha', r.fecha, 'registrado', r.created_at, 'operacion', s.referencia, 'vendedor', coalesce(s.vendedor_nombre, 'Sin vendedor'),
        'tipo', r.tipo, 'motivo', r.motivo, 'referencia', r.referencia, 'subtotal', r.subtotal, 'descuento', r.descuento, 'venta_neta', r.venta_neta,
        'itbis', r.itbis, 'total', r.total, 'aporte', r.aporte, 'aporte_ya_liquidado', r.aporte_ya_liquidado, 'ejecutado', r.ejecutado_at is not null,
        'excepcional', r.excepcional) order by r.created_at desc) into res
      from public.tienda_reembolsos r join public.tienda_orden_vendedores s on s.id = r.orden_vendedor_id
     where (p_vendedor is null or r.vendedor_id = p_vendedor) and (p_desde is null or r.fecha >= p_desde) and (p_hasta is null or r.fecha <= p_hasta);
  elsif p_tipo = 'ajustes' then
    select jsonb_agg(jsonb_build_object('fecha', a.created_at, 'vendedor', coalesce(v.nombre_comercial, 'Sin vendedor'), 'operacion', s.referencia, 'tipo', a.tipo,
        'importe', a.importe, 'aplicado', case when a.tipo = 'credito_vendedor' then a.importe - public.tienda_ajuste_saldo(a.id) else a.importe end,
        'saldo', case when a.tipo = 'credito_vendedor' then public.tienda_ajuste_saldo(a.id) else 0 end, 'motivo', a.motivo) order by a.created_at desc) into res
      from public.tienda_ajustes_vendedor a join public.tienda_orden_vendedores s on s.id = a.orden_vendedor_id left join public.tienda_vendedores v on v.id = a.vendedor_id
     where (p_vendedor is null or a.vendedor_id = p_vendedor) and (p_desde is null or a.created_at >= p_desde::timestamptz) and (p_hasta is null or a.created_at < (p_hasta + 1)::timestamptz);
  elsif p_tipo = 'liquidaciones' then
    select jsonb_agg(jsonb_build_object('numero', lv.numero, 'vendedor', v.nombre_comercial, 'estado', lv.estado, 'periodo_desde', lv.periodo_desde, 'periodo_hasta', lv.periodo_hasta,
        'preparada_at', lv.preparada_at, 'confirmada_at', lv.confirmada_at, 'fecha_confirmacion', lv.fecha_confirmacion,
        'operaciones', (select count(*) from public.tienda_liquidacion_items i where i.liquidacion_id = lv.id and (i.activo or lv.estado = 'descartada')),
        'aporte_bruto', lv.aporte_bruto, 'ajustes_aplicados', lv.ajustes_aplicados, 'aporte_neto', lv.aporte_neto,
        'recibido_dop', public.tienda_liquidacion_recibido(lv.id), 'diferencia', public.tienda_liquidacion_recibido(lv.id) - lv.aporte_neto,
        'saldo_pendiente', greatest(lv.aporte_neto - public.tienda_liquidacion_recibido(lv.id), 0)::numeric(12,2),
        'excepcional', lv.excepcional_preparacion or lv.excepcional_confirmacion) order by lv.preparada_at desc) into res
      from public.tienda_liquidaciones_vendedor lv join public.tienda_vendedores v on v.id = lv.vendedor_id
     where (p_vendedor is null or lv.vendedor_id = p_vendedor) and (p_desde is null or lv.preparada_at >= p_desde::timestamptz) and (p_hasta is null or lv.preparada_at < (p_hasta + 1)::timestamptz);
  elsif p_tipo = 'conciliaciones' then
    select jsonb_agg(jsonb_build_object('fecha', c.fecha, 'liquidacion', lv.numero, 'vendedor', v.nombre_comercial, 'metodo', c.metodo, 'referencia_bancaria', c.referencia_bancaria,
        'moneda', c.moneda, 'importe_bruto', c.importe_bruto, 'comision', c.comision, 'comision_moneda', c.comision_moneda, 'importe_neto', c.importe_neto,
        'tipo_cambio', c.tipo_cambio, 'equivalente_dop', c.equivalente_dop, 'equivalente_neto_dop', c.equivalente_neto_dop, 'comision_dop', c.comision_dop,
        'tipo_cambio_referencia', c.tipo_cambio_referencia, 'diferencia_cambio_dop', c.diferencia_cambio_dop, 'estado', c.estado,
        'justificantes', (select count(*) from public.tienda_justificantes j where j.conciliacion_id = c.id)) order by c.fecha desc) into res
      from public.tienda_conciliaciones c join public.tienda_liquidaciones_vendedor lv on lv.id = c.liquidacion_id join public.tienda_vendedores v on v.id = lv.vendedor_id
     where (p_vendedor is null or lv.vendedor_id = p_vendedor) and (p_desde is null or c.fecha >= p_desde) and (p_hasta is null or c.fecha <= p_hasta);
  else
    raise exception 'Tipo de informe no válido.' using errcode = '22023';
  end if;
  if p_para_exportar then
    perform public.tienda_auditar('informe.exportado', 'tienda_reporte', p_tipo, jsonb_build_object('desde', p_desde, 'hasta', p_hasta, 'vendedor', p_vendedor, 'filas', jsonb_array_length(coalesce(res, '[]'::jsonb))));
  end if;
  return coalesce(res, '[]'::jsonb);
end; $$;
revoke all on function public.tienda_reporte(date, date, text, text, uuid, uuid, boolean, uuid, text) from public, anon;
grant execute on function public.tienda_reporte(date, date, text, text, uuid, uuid, boolean, uuid, text) to authenticated;

alter function public.tienda_reporte(date, date, text, text, uuid, uuid, boolean, uuid, text) volatile;

commit;
