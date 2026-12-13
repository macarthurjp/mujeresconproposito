-- Tienda Solidaria (3/3): liquidación de aportes, dashboard y reportes.
--
-- Definiciones (todas calculadas en la base de datos, nunca en el cliente):
--   Aporte estimado       = aporte de órdenes con pago pendiente (no canceladas): importe proyectado.
--   Aporte confirmado     = aporte de órdenes pagadas y no reembolsadas.
--   Pendiente de entregar = confirmado que todavía no está en ninguna liquidación.
--   Entregado             = aporte incluido en liquidaciones; los reembolsos posteriores se ven como ajustes.
--   Las órdenes canceladas o reembolsadas no generan aporte exigible.

create or replace function public.tienda_exigir_finanzas(p_accion text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_admin_module_permission('store_finance', p_accion) then
    raise exception 'No tienes permiso para esta acción.' using errcode = '42501';
  end if;
end; $$;
revoke all on function public.tienda_exigir_finanzas(text) from public, anon;
grant execute on function public.tienda_exigir_finanzas(text) to authenticated;

-- Órdenes pagadas cuyo aporte aún no se ha entregado (lista para liquidar).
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

-- Registrar la entrega de aportes de un conjunto de ventas. Una venta nunca entra dos veces.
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

-- Líneas filtradas: base común del dashboard y de los reportes.
create or replace function public.tienda_lineas_filtradas(p_desde date, p_hasta date, p_estado text, p_pago text, p_articulo uuid, p_categoria uuid)
returns table (orden_id uuid, estado text, estado_pago text, liquidada boolean, subtotal numeric, descuento numeric, venta_neta numeric,
               itbis numeric, total numeric, aporte numeric)
language sql stable security definer set search_path = '' as $$
  select o.id, o.estado, o.estado_pago, lo.orden_id is not null, l.subtotal, l.descuento, l.venta_neta, l.itbis, l.total, l.aporte
    from public.tienda_ordenes o
    join public.tienda_orden_lineas l on l.orden_id = o.id
    join public.tienda_articulos a on a.id = l.articulo_id
    left join public.tienda_liquidacion_ordenes lo on lo.orden_id = o.id
   where (p_desde is null or o.created_at >= p_desde::timestamptz)
     and (p_hasta is null or o.created_at < (p_hasta + 1)::timestamptz)
     and (p_estado is null or o.estado = p_estado)
     and (p_pago is null or o.estado_pago = p_pago)
     and (p_articulo is null or l.articulo_id = p_articulo)
     and (p_categoria is null or a.categoria_id = p_categoria);
$$;
revoke all on function public.tienda_lineas_filtradas(date, date, text, text, uuid, uuid) from public, anon, authenticated;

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
      'canceladas', count(distinct f.orden_id) filter (where f.estado = 'cancelada')),
    -- Ventas: proyectado (pago pendiente) frente a efectivamente pagado; canceladas/reembolsadas no cuentan.
    'ventas_pendientes_pago', coalesce(sum(f.total) filter (where f.estado_pago = 'pendiente' and f.estado <> 'cancelada'), 0),
    'ventas_pagadas', coalesce(sum(f.total) filter (where f.estado_pago = 'pagado'), 0),
    'total_descuentos', coalesce(sum(f.descuento) filter (where f.estado <> 'cancelada'), 0),
    'total_itbis', coalesce(sum(f.itbis) filter (where f.estado <> 'cancelada'), 0),
    'aportes', jsonb_build_object(
      'estimado', coalesce(sum(f.aporte) filter (where f.estado_pago = 'pendiente' and f.estado <> 'cancelada'), 0),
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

-- Detalle de órdenes para el reporte. Exportar (PDF/Excel) exige además el permiso «export».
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
        'aporte', case when o.estado = 'cancelada' or o.estado_pago = 'reembolsado' then 0 else sum(f.aporte) end,
        'aporte_tipo', case when o.estado = 'cancelada' then 'sin aporte'
                            when o.estado_pago = 'pendiente' then 'estimado'
                            when bool_or(f.liquidada) then 'entregado' else 'confirmado' end) as row
        from public.tienda_lineas_filtradas(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria) f
        join public.tienda_ordenes o on o.id = f.orden_id
       group by o.id
    ) q), '[]'::jsonb);
end; $$;
revoke all on function public.tienda_reporte(date, date, text, text, uuid, uuid, boolean) from public, anon;
grant execute on function public.tienda_reporte(date, date, text, text, uuid, uuid, boolean) to authenticated;
