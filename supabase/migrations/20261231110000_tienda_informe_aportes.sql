-- Informe de aportes por tienda colaboradora en un periodo (decisión de la propietaria, 2026-12-13).
-- Periodo = fecha de ENTREGA de cada venta (el aporte se debe al entregar; igual que las liquidaciones).
-- Cada venta se clasifica por el estado de su liquidación:
--   pagado          → liquidación cerrada (o liquidada con el sistema anterior)
--   por_cobrar      → liquidación validada o con cobros parciales (el colaborador debe entregarlo)
--   en_preparacion  → liquidación preparada o devuelta (Tesorería la está revisando)
--   sin_liquidar    → todavía no está en ninguna liquidación
-- Los reembolsos ya están descontados del aporte (y se muestran aparte). Requiere «store_finance.view».
-- Rollback: supabase/rollbacks/tienda_informe_aportes.down.sql

create or replace function public.tienda_informe_aportes(p_desde date, p_hasta date, p_vendedor uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare res jsonb;
begin
  if not public.has_admin_module_permission('store_finance', 'view') then
    raise exception 'No tienes permiso para consultar los aportes.' using errcode = '42501';
  end if;
  if p_desde is null or p_hasta is null or p_desde > p_hasta then
    raise exception 'Indica un periodo válido.' using errcode = '22023';
  end if;
  if p_hasta - p_desde > 3660 then raise exception 'El periodo no puede superar 10 años.' using errcode = '22023'; end if;

  with ops as (
    select s.id, s.vendedor_id, s.referencia,
           coalesce((select sum(l.total) from public.tienda_orden_lineas l where l.orden_vendedor_id = s.id), 0) as total,
           coalesce((select sum(l.reemb_total) from public.tienda_orden_lineas l where l.orden_vendedor_id = s.id), 0) as reembolsado,
           coalesce((select sum(l.reemb_aporte) from public.tienda_orden_lineas l where l.orden_vendedor_id = s.id), 0) as aporte_reembolsado,
           public.tienda_op_exigible(s.id) as exigible,
           (select lv.estado from public.tienda_liquidacion_items i join public.tienda_liquidaciones_vendedor lv on lv.id = i.liquidacion_id
             where i.orden_vendedor_id = s.id and i.activo order by lv.preparada_at desc limit 1) as liq_estado,
           (select i.aporte_exigible from public.tienda_liquidacion_items i where i.orden_vendedor_id = s.id and i.activo limit 1) as liq_importe,
           exists (select 1 from public.tienda_liquidacion_ordenes lo where lo.orden_id = s.orden_id) as legado
      from public.tienda_orden_vendedores s
     where s.entregada_at >= (p_desde::timestamp at time zone 'America/Santo_Domingo')
       and s.entregada_at <  ((p_hasta + 1)::timestamp at time zone 'America/Santo_Domingo')
       and (p_vendedor is null or s.vendedor_id = p_vendedor)
  ), clas as (
    select o.*,
           case when o.liq_estado = 'confirmada' or (o.liq_estado is null and o.legado) then 'pagado'
                when o.liq_estado in ('validada', 'conciliada_parcial') then 'por_cobrar'
                when o.liq_estado in ('preparada', 'devuelta') then 'en_preparacion'
                else 'sin_liquidar' end as situacion,
           coalesce(o.liq_importe, o.exigible) as aporte
      from ops o
  ), por_tienda as (
    select v.id, v.codigo, v.nombre_comercial, v.activo,
           count(c.id) as ventas_n,
           coalesce(sum(c.total - c.reembolsado), 0) as ventas,
           coalesce(sum(c.reembolsado), 0) as reembolsado,
           coalesce(sum(c.aporte_reembolsado), 0) as aporte_reembolsado,
           coalesce(sum(c.aporte), 0) as aporte,
           coalesce(sum(c.aporte) filter (where c.situacion = 'pagado'), 0) as pagado,
           coalesce(sum(c.aporte) filter (where c.situacion = 'por_cobrar'), 0) as por_cobrar,
           coalesce(sum(c.aporte) filter (where c.situacion = 'en_preparacion'), 0) as en_preparacion,
           coalesce(sum(c.aporte) filter (where c.situacion = 'sin_liquidar'), 0) as sin_liquidar,
           coalesce((select sum(public.tienda_ajuste_saldo(a.id)) from public.tienda_ajustes_vendedor a
                      where a.vendedor_id = v.id and a.tipo = 'credito_vendedor'), 0) as credito_hoy
      from public.tienda_vendedores v left join clas c on c.vendedor_id = v.id
     where (p_vendedor is null or v.id = p_vendedor)
     group by v.id
  )
  select jsonb_build_object(
    'desde', p_desde, 'hasta', p_hasta, 'moneda', (select moneda from public.tienda_config limit 1),
    'tiendas', coalesce(jsonb_agg(jsonb_build_object(
        'id', id, 'codigo', codigo, 'tienda', nombre_comercial, 'activo', activo, 'ventas_n', ventas_n,
        'ventas', ventas, 'reembolsado', reembolsado, 'aporte_reembolsado', aporte_reembolsado, 'aporte', aporte,
        'pagado', pagado, 'pendiente', por_cobrar + en_preparacion + sin_liquidar,
        'por_cobrar', por_cobrar, 'en_preparacion', en_preparacion, 'sin_liquidar', sin_liquidar, 'credito_hoy', credito_hoy)
      order by nombre_comercial) filter (where ventas_n > 0 or credito_hoy > 0 or p_vendedor is not null), '[]'::jsonb))
  into res from por_tienda;
  return res;
end;
$$;
revoke all on function public.tienda_informe_aportes(date, date, uuid) from public, anon;
grant execute on function public.tienda_informe_aportes(date, date, uuid) to authenticated;
