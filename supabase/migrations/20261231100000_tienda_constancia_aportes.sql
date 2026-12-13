-- Constancia de aportes entregados (decisión de la propietaria, 2026-12-13).
-- Al CERRAR una liquidación, el colaborador recibe por correo un PDF que hace constar el periodo y el importe entregado.
-- También puede descargarlo desde su portal. Una sola fuente de datos para ambos: tienda_constancia_datos.
-- Rollback: supabase/rollbacks/tienda_constancia_aportes.down.sql

-- Datos de la constancia de UNA liquidación cerrada (null si no está cerrada). Uso interno: no se expone directamente.
create or replace function public.tienda_constancia_datos(p_liq uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with lv as (
    select l.*, v.nombre_comercial, v.codigo
      from public.tienda_liquidaciones_vendedor l join public.tienda_vendedores v on v.id = l.vendedor_id
     where l.id = p_liq and l.estado = 'confirmada'
  ), ventas as (
    select s.referencia, s.entregada_at, i.aporte_exigible
      from public.tienda_liquidacion_items i join public.tienda_orden_vendedores s on s.id = i.orden_vendedor_id
     where i.liquidacion_id = p_liq and i.activo
  )
  select jsonb_build_object(
    'numero', lv.numero, 'moneda', lv.moneda, 'colaborador', lv.nombre_comercial, 'codigo', lv.codigo,
    -- Sin periodo guardado (liquidaciones antiguas): fechas de la primera y la última venta incluida.
    'periodo_desde', coalesce(lv.periodo_desde, (select min(entregada_at)::date from ventas)),
    'periodo_hasta', coalesce(lv.periodo_hasta, (select max(entregada_at)::date from ventas)),
    'fecha_cierre', coalesce(lv.fecha_confirmacion, lv.confirmada_at::date),
    'aporte_bruto', lv.aporte_bruto, 'creditos', lv.ajustes_aplicados, 'aporte_neto', lv.aporte_neto,
    'recibido', public.tienda_liquidacion_recibido(lv.id),
    'ventas', (select coalesce(jsonb_agg(jsonb_build_object('referencia', referencia, 'fecha', entregada_at::date, 'aporte', aporte_exigible)
                                          order by entregada_at, referencia), '[]'::jsonb) from ventas),
    'pagos', (select coalesce(jsonb_agg(jsonb_build_object('fecha', c.fecha, 'importe', c.importe_bruto, 'moneda', c.moneda, 'metodo', c.metodo)
                                         order by c.fecha, c.created_at), '[]'::jsonb)
                from public.tienda_conciliaciones c where c.liquidacion_id = lv.id and c.estado = 'validada'))
  from lv;
$$;
revoke all on function public.tienda_constancia_datos(uuid) from public, anon, authenticated;

-- Aviso de liquidación: al cerrarse incluye la constancia (el correo la adjunta en PDF).
create or replace function public.tienda_notif_liquidacion(p_liq uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('liquidacion', lv.numero, 'moneda', lv.moneda, 'vendedor', v.nombre_comercial, 'vendedor_codigo', v.codigo, 'estado', lv.estado,
    'aporte_bruto', lv.aporte_bruto, 'ajustes_aplicados', lv.ajustes_aplicados, 'aporte_neto', lv.aporte_neto,
    'operaciones', (select coalesce(jsonb_agg(jsonb_build_object('referencia', s.referencia, 'aporte', i.aporte_exigible) order by s.referencia), '[]'::jsonb)
                      from public.tienda_liquidacion_items i join public.tienda_orden_vendedores s on s.id = i.orden_vendedor_id where i.liquidacion_id = lv.id and i.activo),
    'saldo', public.tienda_liquidacion_saldo(lv.id), 'instrucciones', 'Entrega el aporte solidario según lo acordado con Mujeres con Propósito.', 'credito_disponible', (public.tienda_liquidacion_saldo(lv.id) ->> 'credito_disponible'),
    'constancia', case when lv.estado = 'confirmada' then public.tienda_constancia_datos(lv.id) end)
  from public.tienda_liquidaciones_vendedor lv join public.tienda_vendedores v on v.id = lv.vendedor_id where lv.id = p_liq;
$$;

-- Portal: el colaborador descarga la constancia de SUS liquidaciones cerradas.
create or replace function public.tienda_portal_constancia(p_liquidacion uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v uuid := public.tienda_portal_exigir(); d jsonb;
begin
  if not exists (select 1 from public.tienda_liquidaciones_vendedor where id = p_liquidacion and vendedor_id = v) then
    raise exception 'La liquidación no existe o no es tuya.' using errcode = '42501';
  end if;
  d := public.tienda_constancia_datos(p_liquidacion);
  if d is null then raise exception 'La constancia está disponible cuando la liquidación se cierra.' using errcode = '22023'; end if;
  return d;
end;
$$;
revoke all on function public.tienda_portal_constancia(uuid) from public, anon;
grant execute on function public.tienda_portal_constancia(uuid) to authenticated;

-- Portal: cada liquidación indica su periodo (para la lista y la constancia).
create or replace function public.tienda_portal_liquidaciones()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v uuid := public.tienda_portal_exigir();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', lv.id, 'numero', lv.numero, 'estado', lv.estado, 'aporte_bruto', lv.aporte_bruto, 'ajustes_aplicados', lv.ajustes_aplicados,
      'aporte_neto', lv.aporte_neto, 'preparada_at', lv.preparada_at, 'fecha_confirmacion', lv.fecha_confirmacion,
      'periodo_desde', lv.periodo_desde, 'periodo_hasta', lv.periodo_hasta,
      'saldo', case when lv.estado in ('validada', 'conciliada_parcial', 'confirmada') then public.tienda_liquidacion_saldo(lv.id) end,
      'operaciones', (select jsonb_agg(s.referencia) from public.tienda_liquidacion_items li join public.tienda_orden_vendedores s on s.id = li.orden_vendedor_id where li.liquidacion_id = lv.id and li.activo),
      'cobros', (select jsonb_agg(jsonb_build_object('fecha', c.fecha, 'importe', c.importe_bruto, 'estado', c.estado) order by c.fecha) from public.tienda_conciliaciones c where c.liquidacion_id = lv.id and c.estado in ('registrada', 'validada')),
      'declarados', (select jsonb_agg(jsonb_build_object('id', d.id, 'fecha', d.fecha, 'importe', d.importe, 'referencia', d.referencia, 'estado', d.estado, 'motivo', d.motivo, 'archivo', d.nombre_archivo) order by d.created_at desc)
                     from public.tienda_aportes_declarados d where d.liquidacion_id = lv.id)) order by lv.preparada_at desc)
    from public.tienda_liquidaciones_vendedor lv where lv.vendedor_id = v and lv.estado <> 'descartada'), '[]'::jsonb);
end;
$$;
