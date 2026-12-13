-- ROLLBACK de RC6 → RC5 de la Tienda Solidaria (migraciones 20261205100000, 20261205110000, 20261205120000, 20261205130000).
-- GENERADO por supabase/scripts/generar_rollback_rc6.py: no editar a mano (regenerar y comprobar con --comprobar).
-- Restaura el ESQUEMA de RC5 y CONSERVA los datos de RC5 (órdenes, líneas, liquidaciones y ajustes de RC5).
-- Probado en local (supabase/tests/store/escenario_rc5_rc6.py). NO ejecutado nunca en producción.
--
-- Guarda: aborta si existe cualquier dato que RC5 no sabe representar (operaciones por vendedor nuevas, reembolsos parciales,
-- ajustes, liquidaciones por vendedor, conciliaciones o justificantes). En ese caso la vía es RESTAURAR el respaldo previo a
-- RC6 (TIENDA-PLAN-ROLLBACK.md §RC6), no este script. Si solo hay vendedores dados de alta o artículos asignados (información
-- que se perdería), exige declarar:  set tienda.rollback_rc6_con_vendedores = 'si';
-- No borra archivos de Storage: si el bucket privado tienda-justificantes tiene archivos, se conserva.
begin;

do $$
declare n bigint;
begin
  if to_regclass('public.tienda_orden_vendedores') is null then raise exception 'RC6 no está aplicada en esta base.'; end if;
  select (select count(*) from public.tienda_orden_vendedores where not legado)
       + (select count(*) from public.tienda_reembolsos) + (select count(*) from public.tienda_ajustes_vendedor)
       + (select count(*) from public.tienda_liquidaciones_vendedor) + (select count(*) from public.tienda_conciliaciones)
       + (select count(*) from public.tienda_justificantes)
       + (select count(*) from public.tienda_ordenes where estado_pago in ('parcial', 'reembolsado_parcial')
                                                         or (estado_pago = 'reembolsado' and estado <> 'cancelada'))
    into n;
  if n > 0 then
    raise exception 'Hay % registros propios de RC6 que RC5 no puede representar: restaura el respaldo previo a RC6 en lugar de este script.', n;
  end if;
  if (exists (select 1 from public.tienda_vendedores) or exists (select 1 from public.tienda_orden_vendedores where vendedor_id is not null))
     and coalesce(current_setting('tienda.rollback_rc6_con_vendedores', true), '') <> 'si' then
    raise exception 'Hay vendedores o asignaciones que se perderían. Haz respaldo y declara: set tienda.rollback_rc6_con_vendedores = ''si'';';
  end if;
end $$;

-- Storage: políticas del bucket privado; el bucket solo se elimina si está vacío.
drop policy if exists "store receipts upload" on storage.objects;
drop policy if exists "store receipts read" on storage.objects;
-- Supabase Storage bloquea los DELETE directos (storage.protect_delete) salvo con esta opción; solo para ESTA transacción y solo
-- sobre el bucket vacío (si tiene archivos, se conserva). Hallado al probar el rollback en Supabase Docker real (§35).
set local storage.allow_delete_query = 'true';
delete from storage.buckets b where b.id = 'tienda-justificantes'
  and not exists (select 1 from storage.objects o where o.bucket_id = 'tienda-justificantes');

-- Funciones nuevas de RC6 (con CASCADE caen también sus disparadores).
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_ajuste_saldo' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_articulos_sin_vendedor' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_asignar_vendedor_articulo' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_bloquear_operacion' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_clasificar_operacion' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_conc_inmutable' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_conciliacion_anular' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_conciliacion_registrar' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_derivar_orden' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_estado_aporte' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_exigir_financiero' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_justificante_acceso' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_justificante_registrar' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_lineas_rc6' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_liq_inmutable' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_liquidables' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_liquidacion_confirmar' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_liquidacion_descartar' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_liquidacion_preparar' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_liquidacion_recibido' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_mis_permisos_financieros' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_no_borrar' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_op_cambiar_estado' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_op_cancelar' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_op_confirmar_pago' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_op_entregar' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_op_exigible' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_op_no_liquidable' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_permiso_explicito' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_reembolsar' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_reembolsar_total' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_reembolso_ejecutado' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_validar_aplicacion' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_validar_partida' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_validar_vendedor_articulo' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_vendedor_activar' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_vendedor_guardar' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_vendedores_opciones' loop execute format('drop function %s cascade', r.f); end loop; end $$;

-- Tablas y secuencias nuevas de RC6.
drop table if exists public.tienda_justificantes, public.tienda_conciliaciones, public.tienda_ajuste_aplicaciones,
  public.tienda_liquidacion_items, public.tienda_liquidaciones_vendedor, public.tienda_movimientos_stock, public.tienda_ajustes_vendedor,
  public.tienda_reembolso_lineas, public.tienda_reembolsos cascade;
drop sequence if exists public.tienda_liquidacion_seq;

-- Líneas: columnas de RC6.
alter table public.tienda_orden_lineas drop constraint if exists tienda_linea_reembolso_limites;
alter table public.tienda_orden_lineas
  drop column if exists orden_vendedor_id, drop column if exists vendedor_id, drop column if exists cantidad_reembolsada,
  drop column if exists cantidad_repuesta, drop column if exists reemb_subtotal, drop column if exists reemb_descuento,
  drop column if exists reemb_neta, drop column if exists reemb_itbis, drop column if exists reemb_total, drop column if exists reemb_aporte,
  drop column if exists reemb_aporte_liquidado;
drop table if exists public.tienda_orden_vendedores cascade;

-- Pedido: restricciones de RC5 (definiciones literales de 20261202110000_tienda_solidaria_orders.sql).
alter table public.tienda_ordenes drop constraint if exists tienda_orden_reembolso_estado;
alter table public.tienda_ordenes drop constraint if exists tienda_ordenes_estado_pago_check;
alter table public.tienda_ordenes add constraint tienda_ordenes_estado_pago_check check (estado_pago in ('pendiente', 'pagado', 'reembolsado'));
alter table public.tienda_ordenes drop constraint if exists tienda_orden_pago_requerido;
alter table public.tienda_ordenes add constraint tienda_orden_pago_requerido check (estado not in ('completada', 'entregada') or estado_pago = 'pagado');
alter table public.tienda_ordenes add constraint tienda_orden_reembolso_cancelada check (estado_pago <> 'reembolsado' or estado = 'cancelada');

-- Artículos y vendedores.
alter table public.tienda_articulos drop column if exists vendedor_id;
drop table if exists public.tienda_vendedores cascade;
drop sequence if exists public.tienda_vendedor_seq;

-- Catálogo de permisos (las asignaciones a roles de los permisos nuevos se borran en cascada).
delete from public.admin_permission_catalog where permission_key in
  ('store_vendors.view', 'store_vendors.manage', 'store_finance.refund', 'store_finance.prepare', 'store_finance.adjust', 'store_finance.receipts');
update public.admin_permission_catalog set label = 'Registrar aportes entregados' where permission_key = 'store_finance.settle';

-- Funciones de RC5 sustituidas por RC6: definición literal de RC5.
drop function if exists public.tienda_dashboard(date, date, text, text, uuid, uuid, uuid);
drop function if exists public.tienda_reporte(date, date, text, text, uuid, uuid, boolean, uuid, text);

-- public.tienda_aportes_pendientes (de 20261202120000_tienda_solidaria_finance.sql)
create or replace function public.tienda_aportes_pendientes()
returns table (orden_id uuid, numero text, fecha timestamptz, comprador text, total numeric, aporte numeric, pago_confirmado_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.has_admin_module_permission('store_finance', 'contributions') or public.has_admin_module_permission('store_finance', 'view')) then
    raise exception 'No tienes permiso para consultar aportes.' using errcode = '42501';
  end if;
  return query
    select o.id, o.numero, o.created_at, o.nombre || ' ' || o.apellido, o.total, o.aporte_total, o.pago_confirmado_at
      from public.tienda_ordenes o
     where o.estado_pago = 'pagado' and o.estado <> 'cancelada'
       and not exists (select 1 from public.tienda_liquidacion_ordenes lo where lo.orden_id = o.id)
     order by o.pago_confirmado_at;
end; $$;
revoke all on function public.tienda_aportes_pendientes() from public, anon;
grant execute on function public.tienda_aportes_pendientes() to authenticated;

-- public.tienda_cambiar_estado (de 20261202110000_tienda_solidaria_orders.sql)
create or replace function public.tienda_cambiar_estado(p_orden uuid, p_estado text)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.tienda_ordenes%rowtype;
begin
  perform public.tienda_exigir('status');
  select * into o from public.tienda_ordenes where id = p_orden for update;
  if not found then raise exception 'La orden no existe.'; end if;
  if p_estado = 'en_proceso' then
    if o.estado <> 'recibida' then raise exception 'Solo una orden recibida puede pasar a en proceso.'; end if;
  elsif p_estado = 'completada' then
    if o.estado not in ('recibida', 'en_proceso') then raise exception 'La orden no puede completarse desde su estado actual.'; end if;
    if o.estado_pago <> 'pagado' then raise exception 'No se puede completar una orden sin el pago confirmado.'; end if;
  else
    raise exception 'Estado no permitido en esta acción.';
  end if;
  update public.tienda_ordenes set estado = p_estado, updated_at = now() where id = p_orden;
  perform public.tienda_auditar('orden.estado', 'tienda_ordenes', p_orden::text, jsonb_build_object('de', o.estado, 'a', p_estado));
end; $$;
revoke all on function public.tienda_cambiar_estado(uuid, text) from public, anon;
grant execute on function public.tienda_cambiar_estado(uuid, text) to authenticated;

-- public.tienda_cancelar_orden (de 20261203100000_tienda_reservas.sql)
create or replace function public.tienda_cancelar_orden(p_orden uuid, p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.tienda_ordenes%rowtype; l record;
begin
  perform public.tienda_exigir('cancel');
  select * into o from public.tienda_ordenes where id = p_orden for update;
  if not found then raise exception 'La orden no existe.'; end if;
  if o.estado = 'expirada' then raise exception 'La reserva de esta orden ya expiró y el inventario fue liberado.'; end if;
  if o.estado = 'cancelada' then raise exception 'La orden ya está cancelada.'; end if;
  if o.estado_pago = 'pagado' then
    raise exception 'La orden está pagada: gestiona primero el reembolso antes de cancelarla.';
  end if;
  for l in select variante_id, cantidad from public.tienda_orden_lineas where orden_id = p_orden order by variante_id loop
    update public.tienda_variantes set reservada = reservada - l.cantidad where id = l.variante_id;
  end loop;
  update public.tienda_ordenes
     set estado = 'cancelada', cancelada_at = now(), cancelada_por = auth.uid(),
         cancelacion_motivo = nullif(left(btrim(coalesce(p_motivo, '')), 500), ''), updated_at = now()
   where id = p_orden;
  perform public.tienda_auditar('orden.cancelada', 'tienda_ordenes', p_orden::text, jsonb_build_object('numero', o.numero, 'motivo', p_motivo));
end; $$;
revoke all on function public.tienda_cancelar_orden(uuid, text) from public, anon;
grant execute on function public.tienda_cancelar_orden(uuid, text) to authenticated;
revoke all on function public.tienda_cancelar_orden(uuid, text) from public, anon;
grant execute on function public.tienda_cancelar_orden(uuid, text) to authenticated;

-- public.tienda_catalogo (de 20261202100000_tienda_solidaria_core.sql)
create or replace function public.tienda_catalogo(p_busqueda text default null, p_categoria uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(item order by nombre), '[]'::jsonb) from (
    select a.nombre,
      jsonb_build_object(
        'id', a.id, 'nombre', a.nombre, 'descripcion', a.descripcion, 'categoria_id', a.categoria_id,
        'precio', a.precio, 'descuento_pct', a.descuento_pct, 'itbis_pct', a.itbis_pct,
        'agotado', a.estado = 'agotado', 'usa_variantes', a.usa_variantes,
        'imagenes', coalesce((select jsonb_agg(jsonb_build_object('url', i.url, 'principal', i.principal) order by i.principal desc, i.orden)
                              from public.tienda_imagenes i where i.articulo_id = a.id), '[]'::jsonb),
        'variantes', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'talla', v.talla, 'color', v.color,
                                 'disponible', least(greatest(v.cantidad - v.reservada, 0), 99)) order by v.talla, v.color)
                               from public.tienda_variantes v where v.articulo_id = a.id), '[]'::jsonb)
      ) as item
    from public.tienda_articulos a
    where a.estado in ('publicado', 'agotado')
      and (select activa from public.tienda_config)
      and (p_categoria is null or a.categoria_id = p_categoria)
      and (p_busqueda is null or btrim(p_busqueda) = '' or a.nombre ilike '%' || replace(replace(replace(btrim(p_busqueda), '\', '\\'), '%', '\%'), '_', '\_') || '%')
  ) q;
$$;
revoke all on function public.tienda_catalogo(text, uuid) from public;
grant execute on function public.tienda_catalogo(text, uuid) to anon, authenticated;

-- public.tienda_confirmar_pago (de 20261203100000_tienda_reservas.sql)
create or replace function public.tienda_confirmar_pago(p_orden uuid, p_referencia text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.tienda_ordenes%rowtype; l record;
begin
  perform public.tienda_exigir('confirm_payment');
  select * into o from public.tienda_ordenes where id = p_orden for update;
  if not found then raise exception 'La orden no existe.'; end if;
  if o.estado = 'expirada' then raise exception 'La reserva de esta orden expiró y el inventario fue liberado: el comprador debe generar una orden nueva.'; end if;
  if o.estado = 'cancelada' then raise exception 'La orden está cancelada.'; end if;
  if o.estado_pago <> 'pendiente' then raise exception 'El pago de esta orden ya fue gestionado.'; end if;
  for l in select variante_id, cantidad from public.tienda_orden_lineas where orden_id = p_orden order by variante_id loop
    update public.tienda_variantes set cantidad = cantidad - l.cantidad, reservada = reservada - l.cantidad where id = l.variante_id;
  end loop;
  update public.tienda_ordenes
     set estado_pago = 'pagado', pago_confirmado_at = now(), pago_confirmado_por = auth.uid(),
         pago_referencia = nullif(left(btrim(coalesce(p_referencia, '')), 300), ''), updated_at = now()
   where id = p_orden;
  perform public.tienda_auditar('orden.pago_confirmado', 'tienda_ordenes', p_orden::text, jsonb_build_object('numero', o.numero, 'total', o.total, 'referencia', p_referencia));
end; $$;
revoke all on function public.tienda_confirmar_pago(uuid, text) from public, anon;
grant execute on function public.tienda_confirmar_pago(uuid, text) to authenticated;
revoke all on function public.tienda_confirmar_pago(uuid, text) from public, anon;
grant execute on function public.tienda_confirmar_pago(uuid, text) to authenticated;

-- public.tienda_crear_orden (de 20261202110000_tienda_solidaria_orders.sql)
create or replace function public.tienda_crear_orden(p_idempotency_key text, p_comprador jsonb, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  cfg public.tienda_config%rowtype;
  existing public.tienda_ordenes%rowtype;
  v_nombre text := btrim(coalesce(p_comprador ->> 'nombre', ''));
  v_apellido text := btrim(coalesce(p_comprador ->> 'apellido', ''));
  v_email text := nullif(lower(btrim(coalesce(p_comprador ->> 'email', ''))), '');
  v_tel text := btrim(coalesce(p_comprador ->> 'telefono', ''));
  v_obs text := nullif(btrim(coalesce(p_comprador ->> 'observaciones', '')), '');
  v_wa boolean := coalesce((p_comprador ->> 'whatsapp')::boolean, false);
  v_priv boolean := coalesce((p_comprador ->> 'privacidad')::boolean, false);
  rec record;
  new_id uuid := gen_random_uuid();
  numero text;
  token text;
  sub numeric(12,2) := 0; des numeric(12,2) := 0; net numeric(12,2) := 0; itb numeric(12,2) := 0; tot numeric(12,2) := 0; apo numeric(12,2) := 0;
  l_sub numeric(12,2); l_des numeric(12,2); l_net numeric(12,2); l_itb numeric(12,2); l_apo numeric(12,2);
  n_items integer;
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 100 then
    raise exception 'Solicitud inválida.' using errcode = '22023';
  end if;
  -- Serializa reintentos simultáneos con la misma clave.
  perform pg_advisory_xact_lock(hashtextextended('tienda_orden:' || p_idempotency_key, 0));
  select * into existing from public.tienda_ordenes where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('id', existing.id, 'numero', existing.numero, 'token', existing.token_publico,
                              'total', existing.total, 'moneda', existing.moneda, 'duplicada', true);
  end if;

  select * into cfg from public.tienda_config;
  if not cfg.activa then raise exception 'La tienda no está disponible en este momento.' using errcode = 'P0001'; end if;

  if v_nombre = '' or char_length(v_nombre) > 80 or v_apellido = '' or char_length(v_apellido) > 80 then
    raise exception 'Escribe tu nombre y apellido.' using errcode = '22023';
  end if;
  if v_tel !~ '^\+?[0-9 ()\-.]{7,24}$' or char_length(regexp_replace(v_tel, '[^0-9]', '', 'g')) not between 7 and 15 then
    raise exception 'Escribe un teléfono válido, con código de país si es internacional.' using errcode = '22023';
  end if;
  if v_email is not null and v_email !~* '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'El correo electrónico no es válido.' using errcode = '22023';
  end if;
  if v_obs is not null and char_length(v_obs) > 1000 then raise exception 'Las observaciones son demasiado largas.' using errcode = '22023'; end if;
  if not v_priv then raise exception 'Debes aceptar la política de privacidad.' using errcode = '22023'; end if;

  -- Freno básico a órdenes abusivas desde un mismo teléfono.
  -- Se compara por dígitos: «+1 809 555 0100», «+18095550100» y «1-809-555-0100» son el mismo número.
  if (select count(*) from public.tienda_ordenes
       where regexp_replace(telefono, '[^0-9]', '', 'g') = regexp_replace(v_tel, '[^0-9]', '', 'g')
         and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Has realizado demasiadas órdenes seguidas. Inténtalo más tarde.' using errcode = 'P0001';
  end if;

  if jsonb_typeof(p_items) <> 'array' then raise exception 'El carrito no es válido.' using errcode = '22023'; end if;
  select count(*) into n_items from jsonb_array_elements(p_items);
  if n_items < 1 or n_items > 30 then raise exception 'El carrito debe tener entre 1 y 30 artículos.' using errcode = '22023'; end if;

  numero := 'MCP-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.tienda_orden_seq')::text, 6, '0');
  token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

  insert into public.tienda_ordenes (id, numero, token_publico, idempotency_key, nombre, apellido, email, telefono, whatsapp,
      observaciones, privacidad_aceptada_at, moneda, subtotal, descuento_total, venta_neta, itbis_total, total, aporte_total)
    values (new_id, numero, token, p_idempotency_key, v_nombre, v_apellido, v_email, v_tel, v_wa, v_obs, now(), cfg.moneda, 0, 0, 0, 0, 0, 0);

  -- Una línea por variante (se suman duplicados) y bloqueo en orden estable para evitar interbloqueos.
  for rec in
    select v.id as variante_id, v.talla, v.color, v.cantidad as existencias, v.reservada,
           a.id as articulo_id, a.sku, a.nombre, a.estado, a.precio, a.descuento_pct, a.itbis_pct, a.aporte_pct,
           k.nombre as categoria, q.qty
      from (select (i ->> 'variante_id')::uuid as variante_id, sum((i ->> 'cantidad')::integer) as qty
              from jsonb_array_elements(p_items) i group by 1) q
      join public.tienda_variantes v on v.id = q.variante_id
      join public.tienda_articulos a on a.id = v.articulo_id
      left join public.tienda_categorias k on k.id = a.categoria_id
     order by v.id
       for update of v
  loop
    if rec.qty < 1 or rec.qty > 50 then raise exception 'Cantidad no válida para %.', rec.nombre using errcode = '22023'; end if;
    if rec.estado <> 'publicado' then raise exception '«%» no está disponible.', rec.nombre using errcode = 'P0001'; end if;
    if rec.existencias - rec.reservada < rec.qty then
      raise exception 'No hay existencias suficientes de «%».', rec.nombre using errcode = 'P0001';
    end if;

    l_sub := round(rec.precio * rec.qty, 2);
    l_des := round(l_sub * rec.descuento_pct / 100, 2);
    l_net := l_sub - l_des;
    l_itb := round(l_net * rec.itbis_pct / 100, 2);
    l_apo := round(l_net * rec.aporte_pct / 100, 2);

    insert into public.tienda_orden_lineas (orden_id, articulo_id, variante_id, sku, nombre, talla, color, categoria, cantidad,
        precio_unitario, descuento_pct, itbis_pct, aporte_pct, subtotal, descuento, venta_neta, itbis, total, aporte)
      values (new_id, rec.articulo_id, rec.variante_id, rec.sku, rec.nombre, rec.talla, rec.color, rec.categoria, rec.qty,
        rec.precio, rec.descuento_pct, rec.itbis_pct, rec.aporte_pct, l_sub, l_des, l_net, l_itb, l_net + l_itb, l_apo);

    update public.tienda_variantes set reservada = reservada + rec.qty where id = rec.variante_id;
    sub := sub + l_sub; des := des + l_des; net := net + l_net; itb := itb + l_itb; apo := apo + l_apo;
  end loop;

  if not exists (select 1 from public.tienda_orden_lineas where orden_id = new_id) or
     (select count(*) from public.tienda_orden_lineas where orden_id = new_id) <> (select count(distinct (i ->> 'variante_id')) from jsonb_array_elements(p_items) i) then
    raise exception 'Alguno de los artículos del carrito ya no existe.' using errcode = 'P0001';
  end if;

  tot := net + itb;
  update public.tienda_ordenes set subtotal = sub, descuento_total = des, venta_neta = net, itbis_total = itb, total = tot, aporte_total = apo
   where id = new_id;

  -- Notificaciones pendientes (la Edge Function las envía y registra el resultado).
  insert into public.tienda_notificaciones (orden_id, tipo, destinatario)
    select new_id, 'administracion', lower(r.email) from public.notification_recipients r where r.form = 'store' and r.active
    on conflict do nothing;
  if v_email is not null then
    insert into public.tienda_notificaciones (orden_id, tipo, destinatario) values (new_id, 'comprador', v_email) on conflict do nothing;
  end if;

  perform public.tienda_auditar('orden.creada', 'tienda_ordenes', new_id::text, jsonb_build_object('numero', numero, 'total', tot));
  return jsonb_build_object('id', new_id, 'numero', numero, 'token', token, 'total', tot, 'moneda', cfg.moneda, 'duplicada', false);
end; $$;
revoke all on function public.tienda_crear_orden(text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.tienda_crear_orden(text, jsonb, jsonb) to service_role;

-- public.tienda_dashboard (de 20261203100000_tienda_reservas.sql)
create or replace function public.tienda_dashboard(p_desde date default null, p_hasta date default null, p_estado text default null,
                                                   p_pago text default null, p_articulo uuid default null, p_categoria uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb; ajustes numeric(12,2);
begin
  perform public.tienda_exigir_finanzas('view');
  select coalesce(sum(importe), 0) into ajustes from public.tienda_ajustes;
  select jsonb_build_object(
    'ordenes', jsonb_build_object(
      'total', count(distinct f.orden_id),
      'recibidas', count(distinct f.orden_id) filter (where f.estado = 'recibida'),
      'en_proceso', count(distinct f.orden_id) filter (where f.estado = 'en_proceso'),
      'completadas', count(distinct f.orden_id) filter (where f.estado = 'completada'),
      'entregadas', count(distinct f.orden_id) filter (where f.estado = 'entregada'),
      'canceladas', count(distinct f.orden_id) filter (where f.estado = 'cancelada'),
      'expiradas', count(distinct f.orden_id) filter (where f.estado = 'expirada')),
    'ventas_pendientes_pago', coalesce(sum(f.total) filter (where f.estado_pago = 'pendiente' and f.estado not in ('cancelada', 'expirada')), 0),
    'ventas_pagadas', coalesce(sum(f.total) filter (where f.estado_pago = 'pagado'), 0),
    'total_descuentos', coalesce(sum(f.descuento) filter (where f.estado not in ('cancelada', 'expirada')), 0),
    'total_itbis', coalesce(sum(f.itbis) filter (where f.estado not in ('cancelada', 'expirada')), 0),
    'aportes', jsonb_build_object(
      'estimado', coalesce(sum(f.aporte) filter (where f.estado_pago = 'pendiente' and f.estado not in ('cancelada', 'expirada')), 0),
      'confirmado', coalesce(sum(f.aporte) filter (where f.estado_pago = 'pagado'), 0),
      'pendiente_entrega', coalesce(sum(f.aporte) filter (where f.estado_pago = 'pagado' and not f.liquidada), 0),
      'entregado', coalesce(sum(f.aporte) filter (where f.liquidada), 0),
      'ajustes_por_reembolso', ajustes))
    into result
    from public.tienda_lineas_filtradas(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria) f;
  return result;
end; $$;
revoke all on function public.tienda_dashboard(date, date, text, text, uuid, uuid) from public, anon;
grant execute on function public.tienda_dashboard(date, date, text, text, uuid, uuid) to authenticated;
revoke all on function public.tienda_dashboard(date, date, text, text, uuid, uuid) from public, anon;
grant execute on function public.tienda_dashboard(date, date, text, text, uuid, uuid) to authenticated;

-- public.tienda_entregar_orden (de 20261202110000_tienda_solidaria_orders.sql)
create or replace function public.tienda_entregar_orden(p_orden uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.tienda_ordenes%rowtype;
begin
  perform public.tienda_exigir('deliver');
  select * into o from public.tienda_ordenes where id = p_orden for update;
  if not found then raise exception 'La orden no existe.'; end if;
  if o.estado_pago <> 'pagado' then raise exception 'No se puede entregar una orden sin el pago confirmado.'; end if;
  if o.estado not in ('en_proceso', 'completada', 'recibida') then raise exception 'La orden no puede entregarse desde su estado actual.'; end if;
  update public.tienda_ordenes set estado = 'entregada', entregada_at = now(), entregada_por = auth.uid(), updated_at = now() where id = p_orden;
  perform public.tienda_auditar('orden.entregada', 'tienda_ordenes', p_orden::text, jsonb_build_object('numero', o.numero));
end; $$;
revoke all on function public.tienda_entregar_orden(uuid) from public, anon;
grant execute on function public.tienda_entregar_orden(uuid) to authenticated;

-- public.tienda_expirar_reservas (de 20261203100000_tienda_reservas.sql)
create or replace function public.tienda_expirar_reservas(p_ahora timestamptz default now())
returns integer language plpgsql security definer set search_path = '' as $$
declare c record; o public.tienda_ordenes%rowtype; l record; n integer := 0;
begin
  for c in select id from public.tienda_ordenes
            where estado in ('recibida', 'en_proceso') and estado_pago = 'pendiente' and reserva_vence_at <= p_ahora
            order by reserva_vence_at, id loop
    -- Se vuelve a comprobar con la fila bloqueada. Si otra transacción (pago, cancelación, prórroga) la tiene, se omite.
    select * into o from public.tienda_ordenes
     where id = c.id and estado in ('recibida', 'en_proceso') and estado_pago = 'pendiente' and reserva_vence_at <= p_ahora
       for update skip locked;
    if not found then continue; end if;
    for l in select variante_id, cantidad from public.tienda_orden_lineas where orden_id = o.id order by variante_id loop
      update public.tienda_variantes set reservada = reservada - l.cantidad where id = l.variante_id;
    end loop;
    update public.tienda_ordenes
       set estado = 'expirada', expirada_at = now(), cancelacion_motivo = 'Reserva vencida', updated_at = now()
     where id = o.id;
    perform public.tienda_auditar('orden.reserva_expirada', 'tienda_ordenes', o.id::text,
      jsonb_build_object('numero', o.numero, 'vencia', o.reserva_vence_at, 'ejecutado_con', p_ahora));
    n := n + 1;
  end loop;
  return n;
end; $$;
revoke all on function public.tienda_expirar_reservas(timestamptz) from public, anon, authenticated;
grant execute on function public.tienda_expirar_reservas(timestamptz) to service_role;

-- public.tienda_liquidar (de 20261202120000_tienda_solidaria_finance.sql)
create or replace function public.tienda_liquidar(p_ordenes uuid[], p_fecha date, p_referencia text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  liq_id uuid := gen_random_uuid();
  ids uuid[];
  n_pedidas integer;
  n_validas integer;
  total numeric(12,2);
begin
  perform public.tienda_exigir_finanzas('settle');
  select array_agg(distinct x) into ids from unnest(coalesce(p_ordenes, '{}')) x;
  n_pedidas := coalesce(array_length(ids, 1), 0);
  if n_pedidas < 1 or n_pedidas > 500 then raise exception 'Selecciona entre 1 y 500 ventas.'; end if;
  if p_fecha is null or p_fecha > current_date then raise exception 'La fecha de entrega no es válida.'; end if;

  -- Bloquea las órdenes en orden estable; así dos liquidaciones simultáneas no se pisan.
  perform 1 from public.tienda_ordenes where id = any(ids) order by id for update;

  select count(*), coalesce(sum(o.aporte_total), 0) into n_validas, total
    from public.tienda_ordenes o
   where o.id = any(ids) and o.estado_pago = 'pagado' and o.estado <> 'cancelada'
     and not exists (select 1 from public.tienda_liquidacion_ordenes lo where lo.orden_id = o.id);
  if n_validas <> n_pedidas then
    raise exception 'Alguna venta no es liquidable: debe estar pagada, no reembolsada y no incluida en otra liquidación.';
  end if;
  if total <= 0 then raise exception 'El importe a entregar debe ser mayor que cero.'; end if;

  insert into public.tienda_liquidaciones (id, fecha_entrega, importe_total, referencia, created_by)
    values (liq_id, p_fecha, total, nullif(left(btrim(coalesce(p_referencia, '')), 300), ''), auth.uid());
  insert into public.tienda_liquidacion_ordenes (liquidacion_id, orden_id, importe_aporte)
    select liq_id, o.id, o.aporte_total from public.tienda_ordenes o where o.id = any(ids);
  perform public.tienda_auditar('aportes.liquidados', 'tienda_liquidaciones', liq_id::text,
    jsonb_build_object('importe', total, 'ordenes', n_validas, 'fecha', p_fecha, 'referencia', p_referencia));
  return liq_id;
end; $$;
revoke all on function public.tienda_liquidar(uuid[], date, text) from public, anon;
grant execute on function public.tienda_liquidar(uuid[], date, text) to authenticated;

-- public.tienda_orden_admin (de 20261203100000_tienda_reservas.sql)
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
    'lineas', coalesce((select jsonb_agg(to_jsonb(l) - 'orden_id' order by l.nombre, l.talla, l.color) from public.tienda_orden_lineas l where l.orden_id = o.id), '[]'::jsonb))
    into result from public.tienda_ordenes o where o.id = p_orden;
  return result;
end; $$;
revoke all on function public.tienda_orden_admin(uuid) from public, anon;
grant execute on function public.tienda_orden_admin(uuid) to authenticated;
revoke all on function public.tienda_orden_admin(uuid) from public, anon;
grant execute on function public.tienda_orden_admin(uuid) to authenticated;

-- public.tienda_orden_publica (de 20261203100000_tienda_reservas.sql)
create or replace function public.tienda_orden_publica(p_numero text, p_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'numero', o.numero, 'fecha', o.created_at, 'estado', o.estado, 'estado_pago', o.estado_pago, 'moneda', o.moneda,
    'reserva_vence_at', case when o.estado_pago = 'pendiente' and o.estado in ('recibida', 'en_proceso') then o.reserva_vence_at end,
    'comprador', jsonb_build_object('nombre', o.nombre, 'apellido', o.apellido, 'email', o.email, 'telefono', o.telefono, 'whatsapp', o.whatsapp),
    'observaciones', o.observaciones,
    'subtotal', o.subtotal, 'descuento_total', o.descuento_total, 'itbis_total', o.itbis_total, 'total', o.total,
    'lineas', coalesce((select jsonb_agg(jsonb_build_object('nombre', l.nombre, 'sku', l.sku, 'talla', l.talla, 'color', l.color, 'cantidad', l.cantidad,
        'precio_unitario', l.precio_unitario, 'descuento_pct', l.descuento_pct, 'descuento', l.descuento, 'itbis_pct', l.itbis_pct, 'itbis', l.itbis,
        'total', l.total) order by l.nombre, l.talla, l.color) from public.tienda_orden_lineas l where l.orden_id = o.id), '[]'::jsonb))
  from public.tienda_ordenes o
  where o.numero = p_numero and p_token is not null and char_length(p_token) = 64 and o.token_publico = p_token;
$$;
revoke all on function public.tienda_orden_publica(text, text) from public;
grant execute on function public.tienda_orden_publica(text, text) to anon, authenticated;
revoke all on function public.tienda_orden_publica(text, text) from public;
grant execute on function public.tienda_orden_publica(text, text) to anon, authenticated;

-- public.tienda_prorrogar_reserva (de 20261203100000_tienda_reservas.sql)
create or replace function public.tienda_prorrogar_reserva(p_orden uuid, p_horas integer, p_motivo text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.tienda_ordenes%rowtype; v_nueva timestamptz;
begin
  perform public.tienda_exigir('status');
  if p_horas is null or p_horas < 1 or p_horas > 720 then raise exception 'La prórroga debe ser de 1 a 720 horas.'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 3 then raise exception 'Indica el motivo de la prórroga.'; end if;
  select * into o from public.tienda_ordenes where id = p_orden for update;
  if not found then raise exception 'La orden no existe.'; end if;
  if o.estado = 'expirada' then raise exception 'La reserva ya expiró: el comprador debe generar una orden nueva.'; end if;
  if o.estado_pago <> 'pendiente' or o.estado not in ('recibida', 'en_proceso') then
    raise exception 'Solo se prorrogan reservas de órdenes sin pagar y activas.';
  end if;
  if o.reserva_vence_at <= now() then
    raise exception 'La reserva ya venció y será liberada en la próxima ejecución: el comprador debe generar una orden nueva.';
  end if;
  v_nueva := o.reserva_vence_at + make_interval(hours => p_horas);
  if v_nueva > now() + interval '720 hours' then raise exception 'El vencimiento no puede superar 720 horas desde hoy.'; end if;
  insert into public.tienda_reserva_prorrogas (orden_id, anterior, nueva, motivo) values (p_orden, o.reserva_vence_at, v_nueva, left(btrim(p_motivo), 300));
  update public.tienda_ordenes set reserva_vence_at = v_nueva, updated_at = now() where id = p_orden;
  perform public.tienda_auditar('orden.reserva_prorrogada', 'tienda_ordenes', p_orden::text,
    jsonb_build_object('numero', o.numero, 'anterior', o.reserva_vence_at, 'nueva', v_nueva, 'motivo', left(btrim(p_motivo), 300)));
  return jsonb_build_object('anterior', o.reserva_vence_at, 'nueva', v_nueva);
end; $$;
revoke all on function public.tienda_prorrogar_reserva(uuid, integer, text) from public, anon;
grant execute on function public.tienda_prorrogar_reserva(uuid, integer, text) to authenticated;

-- public.tienda_reembolsar_orden (de 20261202110000_tienda_solidaria_orders.sql)
create or replace function public.tienda_reembolsar_orden(p_orden uuid, p_nota text, p_reponer_inventario boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.tienda_ordenes%rowtype; l record; liq public.tienda_liquidacion_ordenes%rowtype;
begin
  perform public.tienda_exigir('cancel');
  perform public.tienda_exigir('confirm_payment');
  select * into o from public.tienda_ordenes where id = p_orden for update;
  if not found then raise exception 'La orden no existe.'; end if;
  if o.estado_pago <> 'pagado' then raise exception 'Solo se reembolsan órdenes pagadas.'; end if;
  if coalesce(btrim(p_nota), '') = '' then raise exception 'Indica la referencia u observación del reembolso.'; end if;
  if p_reponer_inventario then
    for l in select variante_id, cantidad from public.tienda_orden_lineas where orden_id = p_orden order by variante_id loop
      update public.tienda_variantes set cantidad = cantidad + l.cantidad where id = l.variante_id;
    end loop;
  end if;
  update public.tienda_ordenes
     set estado_pago = 'reembolsado', estado = 'cancelada', reembolsado_at = now(), reembolsado_por = auth.uid(),
         reembolso_nota = left(btrim(p_nota), 500), cancelada_at = now(), cancelada_por = auth.uid(),
         cancelacion_motivo = 'Reembolso', updated_at = now()
   where id = p_orden;
  select * into liq from public.tienda_liquidacion_ordenes where orden_id = p_orden;
  if found then
    insert into public.tienda_ajustes (orden_id, liquidacion_id, importe, motivo, created_by)
      values (p_orden, liq.liquidacion_id, -liq.importe_aporte, 'Reembolso de una orden con aporte ya entregado: ' || left(btrim(p_nota), 200), auth.uid());
  end if;
  perform public.tienda_auditar('orden.reembolsada', 'tienda_ordenes', p_orden::text,
    jsonb_build_object('numero', o.numero, 'total', o.total, 'reponer_inventario', p_reponer_inventario, 'aporte_ya_entregado', liq.orden_id is not null));
end; $$;
revoke all on function public.tienda_reembolsar_orden(uuid, text, boolean) from public, anon;
grant execute on function public.tienda_reembolsar_orden(uuid, text, boolean) to authenticated;

-- public.tienda_reporte (de 20261203100000_tienda_reservas.sql)
create or replace function public.tienda_reporte(p_desde date default null, p_hasta date default null, p_estado text default null,
                                                 p_pago text default null, p_articulo uuid default null, p_categoria uuid default null,
                                                 p_para_exportar boolean default false)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.tienda_exigir_finanzas(case when p_para_exportar then 'export' else 'view' end);
  return coalesce((
    select jsonb_agg(row order by (row ->> 'fecha') desc) from (
      select jsonb_build_object(
        'numero', o.numero, 'fecha', o.created_at, 'comprador', o.nombre || ' ' || o.apellido, 'telefono', o.telefono,
        'estado', o.estado, 'estado_pago', o.estado_pago,
        'subtotal', sum(f.subtotal), 'descuento', sum(f.descuento), 'itbis', sum(f.itbis), 'total', sum(f.total),
        'aporte', case when o.estado in ('cancelada', 'expirada') or o.estado_pago = 'reembolsado' then 0 else sum(f.aporte) end,
        'aporte_tipo', case when o.estado in ('cancelada', 'expirada') then 'sin aporte'
                            when o.estado_pago = 'pendiente' then 'estimado'
                            when bool_or(f.liquidada) then 'entregado' else 'confirmado' end) as row
        from public.tienda_lineas_filtradas(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria) f
        join public.tienda_ordenes o on o.id = f.orden_id
       group by o.id
    ) q), '[]'::jsonb);
end; $$;
revoke all on function public.tienda_reporte(date, date, text, text, uuid, uuid, boolean) from public, anon;
grant execute on function public.tienda_reporte(date, date, text, text, uuid, uuid, boolean) to authenticated;
revoke all on function public.tienda_reporte(date, date, text, text, uuid, uuid, boolean) from public, anon;
grant execute on function public.tienda_reporte(date, date, text, text, uuid, uuid, boolean) to authenticated;

-- public.tienda_reservas_resumen (de 20261203100000_tienda_reservas.sql)
create or replace function public.tienda_reservas_resumen(p_alerta_horas integer default 24)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.tienda_exigir('view');
  return (select jsonb_build_object(
    'reserva_horas', (select reserva_horas from public.tienda_config),
    'activas', count(*) filter (where estado in ('recibida', 'en_proceso') and estado_pago = 'pendiente' and reserva_vence_at > now()),
    'proximas', count(*) filter (where estado in ('recibida', 'en_proceso') and estado_pago = 'pendiente'
                                   and reserva_vence_at > now() and reserva_vence_at <= now() + make_interval(hours => greatest(coalesce(p_alerta_horas, 24), 1))),
    'vencidas_sin_liberar', count(*) filter (where estado in ('recibida', 'en_proceso') and estado_pago = 'pendiente' and reserva_vence_at <= now()),
    'expiradas', count(*) filter (where estado = 'expirada'))
    from public.tienda_ordenes);
end; $$;
revoke all on function public.tienda_reservas_resumen(integer) from public, anon;
grant execute on function public.tienda_reservas_resumen(integer) to authenticated;

commit;
