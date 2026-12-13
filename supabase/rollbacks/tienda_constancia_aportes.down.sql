-- Rollback de 20261231100000_tienda_constancia_aportes: restaura las funciones originales y quita las nuevas.
CREATE OR REPLACE FUNCTION public.tienda_notif_liquidacion(p_liq uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('liquidacion', lv.numero, 'moneda', lv.moneda, 'vendedor', v.nombre_comercial, 'vendedor_codigo', v.codigo, 'estado', lv.estado,
    'aporte_bruto', lv.aporte_bruto, 'ajustes_aplicados', lv.ajustes_aplicados, 'aporte_neto', lv.aporte_neto,
    'operaciones', (select coalesce(jsonb_agg(jsonb_build_object('referencia', s.referencia, 'aporte', i.aporte_exigible) order by s.referencia), '[]'::jsonb)
                      from public.tienda_liquidacion_items i join public.tienda_orden_vendedores s on s.id = i.orden_vendedor_id where i.liquidacion_id = lv.id and i.activo),
    'saldo', public.tienda_liquidacion_saldo(lv.id), 'instrucciones', 'Entrega el aporte solidario según lo acordado con Mujeres con Propósito.', 'credito_disponible', (public.tienda_liquidacion_saldo(lv.id) ->> 'credito_disponible'))
  from public.tienda_liquidaciones_vendedor lv join public.tienda_vendedores v on v.id = lv.vendedor_id where lv.id = p_liq;
$function$

;
CREATE OR REPLACE FUNCTION public.tienda_portal_liquidaciones()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v uuid := public.tienda_portal_exigir();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', lv.id, 'numero', lv.numero, 'estado', lv.estado, 'aporte_bruto', lv.aporte_bruto, 'ajustes_aplicados', lv.ajustes_aplicados,
      'aporte_neto', lv.aporte_neto, 'preparada_at', lv.preparada_at, 'fecha_confirmacion', lv.fecha_confirmacion,
      'saldo', case when lv.estado in ('validada', 'conciliada_parcial', 'confirmada') then public.tienda_liquidacion_saldo(lv.id) end,
      'operaciones', (select jsonb_agg(s.referencia) from public.tienda_liquidacion_items li join public.tienda_orden_vendedores s on s.id = li.orden_vendedor_id where li.liquidacion_id = lv.id and li.activo),
      'cobros', (select jsonb_agg(jsonb_build_object('fecha', c.fecha, 'importe', c.importe_bruto, 'estado', c.estado) order by c.fecha) from public.tienda_conciliaciones c where c.liquidacion_id = lv.id and c.estado in ('registrada', 'validada')),
      'declarados', (select jsonb_agg(jsonb_build_object('id', d.id, 'fecha', d.fecha, 'importe', d.importe, 'referencia', d.referencia, 'estado', d.estado, 'motivo', d.motivo, 'archivo', d.nombre_archivo) order by d.created_at desc)
                     from public.tienda_aportes_declarados d where d.liquidacion_id = lv.id)) order by lv.preparada_at desc)
    from public.tienda_liquidaciones_vendedor lv where lv.vendedor_id = v and lv.estado <> 'descartada'), '[]'::jsonb);
end; $function$

;
drop function if exists public.tienda_portal_constancia(uuid);
drop function if exists public.tienda_constancia_datos(uuid);
