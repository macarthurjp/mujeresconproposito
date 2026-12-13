-- Reversión de 20261225100000_tienda_descuento_categoria.sql: vuelve al descuento solo por artículo (20261224100000).
begin;
drop trigger if exists tienda_categorias_descuento_cambio on public.tienda_categorias;
drop function if exists public.tienda_categoria_descuento_cambio();
-- tienda_descuento_vigente
CREATE OR REPLACE FUNCTION public.tienda_descuento_vigente(a tienda_articulos)
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case
    when coalesce(a.descuento_pct, 0) <= 0 then 0
    when a.descuento_desde is not null and a.descuento_desde > public.tienda_hoy() then 0
    when a.descuento_hasta is not null and a.descuento_hasta < public.tienda_hoy() then 0
    else a.descuento_pct end
$function$
;

-- tienda_catalogo
CREATE OR REPLACE FUNCTION public.tienda_catalogo(p_busqueda text DEFAULT NULL::text, p_categoria uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(item order by nombre), '[]'::jsonb) from (
    select a.nombre,
      jsonb_build_object(
        'id', a.id, 'nombre', a.nombre, 'descripcion', a.descripcion, 'categoria_id', a.categoria_id,
        'precio', a.precio, 'descuento_pct', public.tienda_descuento_vigente(a), 'descuento_hasta', case when public.tienda_descuento_vigente(a) > 0 then a.descuento_hasta end, 'itbis_pct', a.itbis_pct,
        'agotado', a.estado = 'agotado', 'usa_variantes', a.usa_variantes,
        'vendedor', jsonb_build_object('id', vd.id, 'codigo', vd.codigo, 'nombre', vd.nombre_comercial),
        'imagenes', coalesce((select jsonb_agg(jsonb_build_object('url', i.url, 'principal', i.principal) order by i.principal desc, i.orden)
                              from public.tienda_imagenes i where i.articulo_id = a.id), '[]'::jsonb),
        'variantes', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'talla', v.talla, 'color', v.color,
                                 'disponible', least(greatest(v.cantidad - v.reservada, 0), 99)) order by v.talla, v.color)
                               from public.tienda_variantes v where v.articulo_id = a.id), '[]'::jsonb)
      ) as item
    from public.tienda_articulos a
    join public.tienda_vendedores vd on vd.id = a.vendedor_id and vd.activo
    where a.estado in ('publicado', 'agotado')
      and (select activa from public.tienda_config)
      and (p_categoria is null or a.categoria_id = p_categoria)
      and (p_busqueda is null or btrim(p_busqueda) = '' or a.nombre ilike '%' || replace(replace(replace(btrim(p_busqueda), '\', '\\'), '%', '\%'), '_', '\_') || '%')
  ) q;
$function$
;

-- tienda_portal_articulos
CREATE OR REPLACE FUNCTION public.tienda_portal_articulos()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v uuid := public.tienda_portal_exigir();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'sku', a.sku, 'nombre', a.nombre, 'descripcion', a.descripcion, 'categoria_id', a.categoria_id,
      'precio', a.precio, 'descuento_pct', a.descuento_pct, 'descuento_desde', a.descuento_desde, 'descuento_hasta', a.descuento_hasta, 'descuento_vigente', public.tienda_descuento_vigente(a), 'itbis_pct', a.itbis_pct, 'aporte_pct', a.aporte_pct, 'usa_variantes', a.usa_variantes,
      'estado', a.estado, 'estado_visible', public.tienda_articulo_estado_visible(a), 'revision_estado', a.revision_estado, 'revision_motivo', a.revision_motivo,
      'contenido_pendiente', a.contenido_pendiente, 'aprobado_at', a.aprobado_at, 'updated_at', a.updated_at,
      'variantes', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'talla', x.talla, 'color', x.color, 'cantidad', x.cantidad, 'reservada', x.reservada) order by x.talla, x.color)
                             from public.tienda_variantes x where x.articulo_id = a.id), '[]'::jsonb),
      'imagenes', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'url', i.url, 'orden', i.orden, 'principal', i.principal) order by i.orden)
                            from public.tienda_imagenes i where i.articulo_id = a.id), '[]'::jsonb)) order by a.updated_at desc)
    from public.tienda_articulos a where a.vendedor_id = v), '[]'::jsonb);
end; $function$
;

drop function if exists public.tienda_descuento_info(public.tienda_articulos);
drop function if exists public.tienda_categoria_descuento_vigente(public.tienda_categorias);
drop function if exists public.tienda_fecha_corta(date);
alter table public.tienda_categorias drop constraint if exists tienda_categorias_descuento_fechas, drop constraint if exists tienda_categorias_descuento_pct;
alter table public.tienda_categorias drop column if exists descuento_hasta, drop column if exists descuento_desde, drop column if exists descuento_pct;
delete from supabase_migrations.schema_migrations where version = '20261225100000';
commit;
