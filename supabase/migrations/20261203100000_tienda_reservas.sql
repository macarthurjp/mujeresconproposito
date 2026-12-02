-- Tienda Solidaria · Vencimiento de reservas de inventario (DR-06)
-- Migración INCREMENTAL: no modifica las migraciones anteriores.
--  * Cada orden nace con una fecha de vencimiento de reserva = ahora + tienda_config.reserva_horas (72 h por defecto).
--  * Cambiar la configuración solo afecta a órdenes NUEVAS; las existentes conservan su fecha.
--  * Un administrador con store_orders.status puede prorrogar (queda registro: quién, cuándo, antes, después, motivo).
--  * tienda_expirar_reservas() expira órdenes sin pago vencidas y libera lo reservado: atómica, idempotente y segura ante concurrencia.
--  * Una orden pagada NUNCA expira; una orden expirada NUNCA puede pagarse (constraint + guardas): el comprador debe generar una orden nueva.
--  * La tarea programada NO se crea aquí: ver supabase/scripts/tienda_programar_expiracion.sql (ejecución manual y deliberada).

-- 1. Configuración y columnas -----------------------------------------------------------------------
alter table public.tienda_config add column if not exists reserva_horas integer not null default 72 check (reserva_horas between 1 and 720);

alter table public.tienda_ordenes
  add column if not exists reserva_vence_at timestamptz,
  add column if not exists expirada_at timestamptz;

alter table public.tienda_ordenes drop constraint if exists tienda_ordenes_estado_check;
alter table public.tienda_ordenes add constraint tienda_ordenes_estado_check
  check (estado in ('recibida', 'en_proceso', 'completada', 'entregada', 'cancelada', 'expirada'));
alter table public.tienda_ordenes drop constraint if exists tienda_orden_expirada_sin_pago;
alter table public.tienda_ordenes add constraint tienda_orden_expirada_sin_pago
  check (estado <> 'expirada' or (estado_pago = 'pendiente' and expirada_at is not null));

-- Órdenes sin pagar que ya existían: plazo de gracia completo desde la migración (no se expiran por sorpresa).
update public.tienda_ordenes o
   set reserva_vence_at = now() + make_interval(hours => (select reserva_horas from public.tienda_config))
 where o.reserva_vence_at is null and o.estado in ('recibida', 'en_proceso') and o.estado_pago = 'pendiente';

create index if not exists tienda_ordenes_vencimiento_idx on public.tienda_ordenes (reserva_vence_at)
  where estado in ('recibida', 'en_proceso') and estado_pago = 'pendiente';

-- 2. El servidor calcula la fecha al crear la orden (UTC internamente: timestamptz) -----------------
create or replace function public.tienda_fijar_vencimiento() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.reserva_vence_at := now() + make_interval(hours => (select reserva_horas from public.tienda_config));
  return new;
end; $$;
revoke all on function public.tienda_fijar_vencimiento() from public, anon, authenticated;
drop trigger if exists tienda_ordenes_vencimiento on public.tienda_ordenes;
create trigger tienda_ordenes_vencimiento before insert on public.tienda_ordenes
  for each row execute function public.tienda_fijar_vencimiento();

-- 3. Historial de prórrogas ---------------------------------------------------------------------------
create table if not exists public.tienda_reserva_prorrogas (
  id uuid primary key default gen_random_uuid(),
  orden_id uuid not null references public.tienda_ordenes(id),
  anterior timestamptz not null,
  nueva timestamptz not null,
  motivo text not null check (char_length(btrim(motivo)) between 3 and 300),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint tienda_prorroga_avanza check (nueva > anterior)
);
create index if not exists tienda_prorrogas_orden_idx on public.tienda_reserva_prorrogas (orden_id, created_at);
alter table public.tienda_reserva_prorrogas enable row level security;
revoke all on public.tienda_reserva_prorrogas from anon, authenticated;
grant select on public.tienda_reserva_prorrogas to authenticated;
drop policy if exists "store prorrogas read" on public.tienda_reserva_prorrogas;
create policy "store prorrogas read" on public.tienda_reserva_prorrogas for select to authenticated
  using (public.has_admin_module_permission('store_orders', 'view'));

-- 4. Prórroga administrativa ---------------------------------------------------------------------------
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

-- 5. Expiración automática -----------------------------------------------------------------------------
-- Solo service_role / propietario (pg_cron). p_ahora permite pruebas con fechas controladas.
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

-- 6. Guardas en confirmar pago y cancelar (una orden expirada ya no se puede pagar ni cancelar) ----------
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

-- 7. Lecturas: comprador (vencimiento), administración (vencimiento y prórrogas), configuración pública ----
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

create or replace function public.tienda_publica_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'activa', c.activa, 'moneda', c.moneda, 'simbolo', c.simbolo,
    'contacto_email', c.contacto_email, 'contacto_telefono', c.contacto_telefono,
    'mensaje_confirmacion', c.mensaje_confirmacion, 'reserva_horas', c.reserva_horas,
    'categorias', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'nombre', k.nombre) order by k.orden, k.nombre)
                            from public.tienda_categorias k where k.activa), '[]'::jsonb))
  from public.tienda_config c;
$$;
revoke all on function public.tienda_publica_config() from public;
grant execute on function public.tienda_publica_config() to anon, authenticated;

-- Indicadores de reservas para administración (activas, próximas a vencer, expiradas).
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

-- 8. Finanzas: las expiradas se tratan como las canceladas (no suman ventas pendientes ni aporte estimado) ----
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
