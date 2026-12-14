-- Avisos de la tienda: cada aviso interno devuelve «destino», el caso exacto que debe abrirse al tocarlo
-- (operación, liquidación, artículo o colaborador). Se deduce de la clave del aviso; no cambia datos.
create or replace function public.tienda_aviso_destino(p_clave text, p_evento text, p_vendedor uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  resto text := regexp_replace(coalesce(p_clave, ''), '^int:[^:]+:[^:]+:', '');
  tipo text := split_part(resto, ':', 1);
  ref text := split_part(resto, ':', 2);
  rid uuid; d jsonb;
begin
  if tipo = 'decl' then ref := split_part(resto, ':', 3); end if;
  if ref !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return case when p_vendedor is not null then jsonb_build_object('tipo', 'vendedor', 'id', p_vendedor) end;
  end if;
  rid := ref::uuid;
  if tipo like 'op-%' or tipo = 'decl' then
    select jsonb_build_object('tipo', 'operacion', 'id', ov.id, 'orden_id', ov.orden_id) into d
      from public.tienda_orden_vendedores ov where ov.id = rid;
  elsif tipo in ('reemb', 'reembolso') then
    select jsonb_build_object('tipo', 'operacion', 'id', r.orden_vendedor_id, 'orden_id', r.orden_id) into d
      from public.tienda_reembolsos r where r.id = rid;
  elsif tipo like 'liq-%' then
    select jsonb_build_object('tipo', 'liquidacion', 'id', l.id) into d from public.tienda_liquidaciones_vendedor l where l.id = rid;
  elsif tipo in ('aporte-decl', 'aporte-decl-r') then
    select jsonb_build_object('tipo', 'liquidacion', 'id', a.liquidacion_id) into d from public.tienda_aportes_declarados a where a.id = rid;
  elsif tipo in ('art-pend', 'art-rev', 'aporte-art') then
    select jsonb_build_object('tipo', 'articulo', 'id', a.id) into d from public.tienda_articulos a where a.id = rid;
  elsif tipo = 'stock' then
    select jsonb_build_object('tipo', 'articulo', 'id', v.articulo_id) into d from public.tienda_variantes v where v.id = rid;
  elsif tipo in ('acuerdo', 'perfil', 'bienvenida') then
    select jsonb_build_object('tipo', 'vendedor', 'id', v.id) into d from public.tienda_vendedores v where v.id = rid;
  end if;
  if d is null and p_vendedor is not null then d := jsonb_build_object('tipo', 'vendedor', 'id', p_vendedor); end if;
  return d;
end $$;
revoke all on function public.tienda_aviso_destino(text, text, uuid) from public, anon, authenticated;

create or replace function public.tienda_mis_avisos(p_limite integer default 50)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'evento',n.evento,'titulo',n.titulo,'cuerpo',n.cuerpo,'fecha',n.created_at,
    'leida',n.leida_at is not null,'prioridad',case when n.financiero then 'alta' else 'normal' end,'categoria','tienda',
    'vendedor_id',n.vendedor_id,'orden_id',n.orden_id,'liquidacion_id',n.liquidacion_id,'datos',coalesce(n.datos,'{}'::jsonb),
    'destino',public.tienda_aviso_destino(n.clave, n.evento, n.vendedor_id)) order by n.created_at desc),'[]'::jsonb)
  from (select * from public.tienda_notificaciones where tipo='interno' and user_id=auth.uid()
    order by created_at desc limit greatest(1,least(coalesce(p_limite,50),200))) n
$$;
grant execute on function public.tienda_mis_avisos(integer) to authenticated;
