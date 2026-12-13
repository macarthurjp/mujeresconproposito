-- Informe «Ajustes por colaborador» completo (pasada de acciones financieras menores, Demo 2026-12-06).
-- Defecto: el informe unía los ajustes con su pedido con un JOIN obligatorio, así que un crédito a favor del colaborador
-- nacido de un exceso cobrado (regularización «exceso_credito», sin pedido) no salía en el informe ni en la pantalla
-- «Créditos y ajustes», cuyo total se quedaba corto, aunque sí contaba en el saldo y en la compensación automática (REE-3).
-- Cambio: LEFT JOIN al pedido y, si no hay pedido, se muestra la liquidación de la que nace el crédito. «Sin vendedor» → «Sin colaborador».
-- Solo cambia la rama p_tipo = 'ajustes'; el resto de la función es idéntico a la versión vigente (20261206110000). Permisos intactos.

CREATE OR REPLACE FUNCTION public.tienda_reporte(p_desde date DEFAULT NULL::date, p_hasta date DEFAULT NULL::date, p_estado text DEFAULT NULL::text, p_pago text DEFAULT NULL::text, p_articulo uuid DEFAULT NULL::uuid, p_categoria uuid DEFAULT NULL::uuid, p_para_exportar boolean DEFAULT false, p_vendedor uuid DEFAULT NULL::uuid, p_tipo text DEFAULT 'pedidos'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
        'recibido', coalesce((select sum(public.tienda_liquidacion_recibido(id)) from public.tienda_liquidaciones_vendedor where vendedor_id = v.id and estado in ('validada', 'conciliada_parcial', 'confirmada')), 0),
        'en_validacion', coalesce((select sum((public.tienda_liquidacion_saldo(id) ->> 'en_validacion')::numeric) from public.tienda_liquidaciones_vendedor where vendedor_id = v.id and estado in ('validada', 'conciliada_parcial')), 0),
        'exceso_pendiente', coalesce((select sum((public.tienda_liquidacion_saldo(id) ->> 'exceso_pendiente')::numeric) from public.tienda_liquidaciones_vendedor where vendedor_id = v.id and estado in ('validada', 'conciliada_parcial')), 0),
        'liquidaciones_abiertas', (select count(*) from public.tienda_liquidaciones_vendedor where vendedor_id = v.id and estado in ('preparada', 'devuelta', 'validada', 'conciliada_parcial')),
        'saldo_pendiente', coalesce((select sum((public.tienda_liquidacion_saldo(id) ->> 'pendiente')::numeric)::numeric(12,2) from public.tienda_liquidaciones_vendedor where vendedor_id = v.id and estado in ('validada', 'conciliada_parcial', 'confirmada')), 0),
        'saldo_favor_vendedor', coalesce((select sum(public.tienda_ajuste_saldo(id)) from public.tienda_ajustes_vendedor where vendedor_id = v.id and tipo = 'credito_vendedor'), 0)) as row
        from public.tienda_vendedores v where p_vendedor is null or v.id = p_vendedor) q;
  elsif p_tipo = 'reembolsos' then
    select jsonb_agg(jsonb_build_object('fecha', r.fecha, 'registrado', r.created_at, 'operacion', s.referencia, 'vendedor', coalesce(s.vendedor_nombre, 'Sin vendedor'),
        'tipo', r.tipo, 'motivo', r.motivo, 'referencia', r.referencia, 'subtotal', r.subtotal, 'descuento', r.descuento, 'venta_neta', r.venta_neta,
        'itbis', r.itbis, 'total', r.total, 'aporte', r.aporte, 'aporte_ya_liquidado', r.aporte_ya_liquidado, 'ejecutado', r.ejecutado_at is not null, 'estado_ejecucion', public.tienda_reembolso_estado(r.id),
        'excepcional', r.excepcional) order by r.created_at desc) into res
      from public.tienda_reembolsos r join public.tienda_orden_vendedores s on s.id = r.orden_vendedor_id
     where (p_vendedor is null or r.vendedor_id = p_vendedor) and (p_desde is null or r.fecha >= p_desde) and (p_hasta is null or r.fecha <= p_hasta);
  elsif p_tipo = 'ajustes' then
    select jsonb_agg(jsonb_build_object('fecha', a.created_at, 'vendedor', coalesce(v.nombre_comercial, 'Sin colaborador'), 'operacion', coalesce(s.referencia, lr.numero), 'tipo', a.tipo,
        'importe', a.importe, 'aplicado', case when a.tipo = 'credito_vendedor' then a.importe - public.tienda_ajuste_saldo(a.id) else a.importe end,
        'saldo', case when a.tipo = 'credito_vendedor' then public.tienda_ajuste_saldo(a.id) else 0 end, 'motivo', a.motivo) order by a.created_at desc) into res
      from public.tienda_ajustes_vendedor a left join public.tienda_orden_vendedores s on s.id = a.orden_vendedor_id left join public.tienda_vendedores v on v.id = a.vendedor_id
      left join public.tienda_regularizaciones rg on rg.id = a.regularizacion_id left join public.tienda_liquidaciones_vendedor lr on lr.id = rg.liquidacion_id
     where (p_vendedor is null or a.vendedor_id = p_vendedor) and (p_desde is null or a.created_at >= p_desde::timestamptz) and (p_hasta is null or a.created_at < (p_hasta + 1)::timestamptz);
  elsif p_tipo = 'liquidaciones' then
    select jsonb_agg(jsonb_build_object('numero', lv.numero, 'vendedor', v.nombre_comercial, 'estado', lv.estado, 'periodo_desde', lv.periodo_desde, 'periodo_hasta', lv.periodo_hasta,
        'preparada_at', lv.preparada_at, 'confirmada_at', lv.confirmada_at, 'fecha_confirmacion', lv.fecha_confirmacion,
        'operaciones', (select count(*) from public.tienda_liquidacion_items i where i.liquidacion_id = lv.id and (i.activo or lv.estado = 'descartada')),
        'aporte_bruto', lv.aporte_bruto, 'ajustes_aplicados', lv.ajustes_aplicados, 'aporte_neto', lv.aporte_neto,
        'recibido_dop', public.tienda_liquidacion_recibido(lv.id), 'diferencia', public.tienda_liquidacion_recibido(lv.id) - lv.aporte_neto,
        'saldo_pendiente', (public.tienda_liquidacion_saldo(lv.id) ->> 'pendiente')::numeric(12,2),
        'regularizado', (public.tienda_liquidacion_saldo(lv.id) ->> 'regularizado')::numeric(12,2),
        'exceso', (public.tienda_liquidacion_saldo(lv.id) ->> 'exceso')::numeric(12,2),
        'exceso_pendiente', (public.tienda_liquidacion_saldo(lv.id) ->> 'exceso_pendiente')::numeric(12,2),
        'cobros_validados', (select count(*) from public.tienda_conciliaciones c where c.liquidacion_id = lv.id and c.estado = 'validada'),
        'preparada_por', public.admin_nombre(lv.preparada_por), 'validada_por', public.admin_nombre(lv.validada_por), 'validada_at', lv.validada_at,
        'confirmada_por', public.admin_nombre(lv.confirmada_por), 'doble_validacion', lv.doble_validacion,
        'excepcional', lv.excepcional_preparacion or lv.excepcional_confirmacion) order by lv.preparada_at desc) into res
      from public.tienda_liquidaciones_vendedor lv join public.tienda_vendedores v on v.id = lv.vendedor_id
     where (p_vendedor is null or lv.vendedor_id = p_vendedor) and (p_desde is null or lv.preparada_at >= p_desde::timestamptz) and (p_hasta is null or lv.preparada_at < (p_hasta + 1)::timestamptz);
  elsif p_tipo = 'conciliaciones' then
    select jsonb_agg(jsonb_build_object('fecha', c.fecha, 'liquidacion', lv.numero, 'vendedor', v.nombre_comercial, 'metodo', c.metodo, 'referencia_bancaria', c.referencia_bancaria,
        'moneda', c.moneda, 'importe_bruto', c.importe_bruto, 'comision', c.comision, 'comision_moneda', c.comision_moneda, 'importe_neto', c.importe_neto,
        'tipo_cambio', c.tipo_cambio, 'equivalente_dop', c.equivalente_dop, 'equivalente_neto_dop', c.equivalente_neto_dop, 'comision_dop', c.comision_dop,
        'tipo_cambio_referencia', c.tipo_cambio_referencia, 'diferencia_cambio_dop', c.diferencia_cambio_dop, 'estado', c.estado,
        'registrado_por', public.admin_nombre(c.created_by), 'validado_por', public.admin_nombre(c.validada_por), 'validado_at', c.validada_at,
        'justificantes', (select count(*) from public.tienda_justificantes j where j.conciliacion_id = c.id)) order by c.fecha desc) into res
      from public.tienda_conciliaciones c join public.tienda_liquidaciones_vendedor lv on lv.id = c.liquidacion_id join public.tienda_vendedores v on v.id = lv.vendedor_id
     where (p_vendedor is null or lv.vendedor_id = p_vendedor) and (p_desde is null or c.fecha >= p_desde) and (p_hasta is null or c.fecha <= p_hasta);
  elsif p_tipo = 'regularizaciones' then
    select jsonb_agg(jsonb_build_object('fecha', r.propuesta_at, 'liquidacion', lv.numero, 'vendedor', v.nombre_comercial, 'tipo', r.tipo, 'importe', r.importe,
        'motivo', r.motivo, 'estado', r.estado, 'propuesta_por', public.admin_nombre(r.propuesta_por), 'resuelta_por', public.admin_nombre(r.resuelta_por),
        'resuelta_at', r.resuelta_at, 'justificantes', (select count(*) from public.tienda_justificantes j where j.regularizacion_id = r.id)) order by r.propuesta_at desc) into res
      from public.tienda_regularizaciones r join public.tienda_liquidaciones_vendedor lv on lv.id = r.liquidacion_id join public.tienda_vendedores v on v.id = r.vendedor_id
     where (p_vendedor is null or r.vendedor_id = p_vendedor) and (p_desde is null or r.propuesta_at >= p_desde::timestamptz) and (p_hasta is null or r.propuesta_at < (p_hasta + 1)::timestamptz);
  else
    raise exception 'Tipo de informe no válido.' using errcode = '22023';
  end if;
  if p_para_exportar then
    -- Minimización (RC7): las exportaciones financieras no incluyen el teléfono del comprador (la pantalla de órdenes sí lo muestra).
    res := (select jsonb_agg(e - 'telefono') from jsonb_array_elements(coalesce(res, '[]'::jsonb)) e);
    perform public.tienda_auditar('informe.exportado', 'tienda_reporte', p_tipo, jsonb_build_object('desde', p_desde, 'hasta', p_hasta, 'vendedor', p_vendedor, 'filas', jsonb_array_length(coalesce(res, '[]'::jsonb))));
  end if;
  return coalesce(res, '[]'::jsonb);
end; $function$;
