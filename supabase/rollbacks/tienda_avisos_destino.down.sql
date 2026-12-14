-- Deshace 20261231190000_tienda_avisos_destino.sql: vuelve a la versión de 20261212100000.
create or replace function public.tienda_mis_avisos(p_limite integer default 50)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'evento',n.evento,'titulo',n.titulo,'cuerpo',n.cuerpo,'fecha',n.created_at,
    'leida',n.leida_at is not null,'prioridad',case when n.financiero then 'alta' else 'normal' end,'categoria','tienda',
    'vendedor_id',n.vendedor_id,'orden_id',n.orden_id,'liquidacion_id',n.liquidacion_id,'datos',coalesce(n.datos,'{}'::jsonb)) order by n.created_at desc),'[]'::jsonb)
  from (select * from public.tienda_notificaciones where tipo='interno' and user_id=auth.uid()
    order by created_at desc limit greatest(1,least(coalesce(p_limite,50),200))) n
$$;
grant execute on function public.tienda_mis_avisos(integer) to authenticated;
drop function if exists public.tienda_aviso_destino(text, text, uuid);
