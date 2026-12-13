-- Reversión de 20261226100000_tienda_promocion_colaborador.sql: vuelve a artículo + categoría (20261225100000).
begin;
CREATE OR REPLACE FUNCTION public.tienda_descuento_info(a tienda_articulos)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with x as (
    select case
             when coalesce(a.descuento_pct, 0) <= 0 then 0
             when a.descuento_desde is not null and a.descuento_desde > public.tienda_hoy() then 0
             when a.descuento_hasta is not null and a.descuento_hasta < public.tienda_hoy() then 0
             else a.descuento_pct end as art,
           coalesce((select public.tienda_categoria_descuento_vigente(c) from public.tienda_categorias c where c.id = a.categoria_id), 0) as cat,
           (select c.descuento_hasta from public.tienda_categorias c where c.id = a.categoria_id) as cat_hasta
  )
  select case
    when cat > art then jsonb_build_object('pct', cat, 'hasta', cat_hasta, 'origen', 'categoria')
    when art > 0 then jsonb_build_object('pct', art, 'hasta', a.descuento_hasta, 'origen', 'articulo')
    else jsonb_build_object('pct', 0, 'hasta', null, 'origen', null) end
  from x
$function$

;
drop function if exists public.tienda_portal_promocion_quitar(uuid);
drop function if exists public.tienda_portal_promocion_guardar(uuid, uuid, numeric, date, date);
drop function if exists public.tienda_portal_promociones();
drop function if exists public.tienda_promocion_vigente(public.tienda_promociones_colaborador);
drop table if exists public.tienda_promociones_colaborador;
delete from supabase_migrations.schema_migrations where version = '20261226100000';
commit;
