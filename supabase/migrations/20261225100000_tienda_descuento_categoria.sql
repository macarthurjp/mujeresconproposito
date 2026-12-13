-- Descuento por categoría (petición de la propietaria, 2026-12-13).
-- Decisiones de la propietaria:
--   · Si el artículo tiene su propio descuento, se aplica EL MAYOR de los dos (nunca se suman).
--   · Se aplica a TODOS los artículos de la categoría, también a los de colaboradores, CON AVISO: cada colaborador con
--     artículos en la categoría recibe un aviso en «Mis avisos» y por correo cuando la promoción se crea, cambia o se retira.
-- Cambios:
--   · tienda_categorias.descuento_pct / descuento_desde / descuento_hasta (mismas reglas que en el artículo).
--   · tienda_categoria_descuento_vigente(c) y tienda_descuento_info(a) → {pct, hasta, origen: articulo|categoria}.
--   · tienda_descuento_vigente(a) pasa a ser el mayor de ambos: tienda_catalogo y tienda_crear_orden (que ya lo usan) aplican
--     la promoción sin más cambios; la web (congelada) también.
--   · tienda_catalogo expone descuento_hasta/descuento_origen del descuento ganador; tienda_portal_articulos, la promoción
--     de la categoría.
--   · Disparador de auditoría y avisos al cambiar el descuento de una categoría. Escribe quien ya puede editar categorías
--     (store_settings.params, política existente).
-- Reversión: supabase/rollbacks/tienda_descuento_categoria.down.sql

alter table public.tienda_categorias
  add column if not exists descuento_pct numeric(5,2) not null default 0,
  add column if not exists descuento_desde date,
  add column if not exists descuento_hasta date;
alter table public.tienda_categorias drop constraint if exists tienda_categorias_descuento_pct;
alter table public.tienda_categorias add constraint tienda_categorias_descuento_pct check (descuento_pct >= 0 and descuento_pct <= 100);
alter table public.tienda_categorias drop constraint if exists tienda_categorias_descuento_fechas;
alter table public.tienda_categorias add constraint tienda_categorias_descuento_fechas
  check (descuento_desde is null or descuento_hasta is null or descuento_hasta >= descuento_desde);

create or replace function public.tienda_categoria_descuento_vigente(c public.tienda_categorias)
returns numeric language sql stable set search_path = '' as $$
  select case
    when coalesce(c.descuento_pct, 0) <= 0 then 0
    when c.descuento_desde is not null and c.descuento_desde > public.tienda_hoy() then 0
    when c.descuento_hasta is not null and c.descuento_hasta < public.tienda_hoy() then 0
    else c.descuento_pct end
$$;

-- Descuento que se aplica hoy a un artículo: el mayor entre el suyo y el de su categoría (a igualdad, el del artículo).
create or replace function public.tienda_descuento_info(a public.tienda_articulos)
returns jsonb language sql stable set search_path = '' as $$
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
$$;

create or replace function public.tienda_descuento_vigente(a public.tienda_articulos)
returns numeric language sql stable set search_path = '' as $$
  select (public.tienda_descuento_info(a) ->> 'pct')::numeric
$$;
grant execute on function public.tienda_categoria_descuento_vigente(public.tienda_categorias) to anon, authenticated;
grant execute on function public.tienda_descuento_info(public.tienda_articulos) to anon, authenticated;

-- "2026-12-20" → "20 dic" (con año si no es el actual de la tienda).
create or replace function public.tienda_fecha_corta(d date)
returns text language sql stable set search_path = '' as $$
  select extract(day from d)::int || ' ' || (array['ene','feb','mar','abr','may','jun','jul','ago','sept','oct','nov','dic'])[extract(month from d)::int]
         || case when extract(year from d) <> extract(year from public.tienda_hoy()) then ' ' || extract(year from d)::int else '' end
$$;

-- Auditoría + avisos a los colaboradores con artículos en la categoría (en la app y por correo).
create or replace function public.tienda_categoria_descuento_cambio()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r record; titulo text; cuerpo text; vigencia text; clave text := 'promo-cat:' || new.id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS');
begin
  if old.descuento_pct is not distinct from new.descuento_pct and old.descuento_desde is not distinct from new.descuento_desde
     and old.descuento_hasta is not distinct from new.descuento_hasta then return new; end if;
  perform public.tienda_auditar('categoria.descuento', 'tienda_categorias', new.id::text, jsonb_build_object(
    'categoria', new.nombre, 'antes', jsonb_build_object('pct', old.descuento_pct, 'desde', old.descuento_desde, 'hasta', old.descuento_hasta),
    'despues', jsonb_build_object('pct', new.descuento_pct, 'desde', new.descuento_desde, 'hasta', new.descuento_hasta)));
  if new.descuento_pct > 0 then
    vigencia := case
      when new.descuento_desde is not null and new.descuento_hasta is not null then 'del ' || public.tienda_fecha_corta(new.descuento_desde) || ' al ' || public.tienda_fecha_corta(new.descuento_hasta)
      when new.descuento_desde is not null then 'desde el ' || public.tienda_fecha_corta(new.descuento_desde) || ', sin fecha de fin'
      when new.descuento_hasta is not null then 'hasta el ' || public.tienda_fecha_corta(new.descuento_hasta)
      else 'sin fecha de fin' end;
    titulo := 'Promoción en «' || new.nombre || '»: −' || public.tienda_pct_texto(new.descuento_pct) || ' %';
  elsif coalesce(old.descuento_pct, 0) > 0 then
    titulo := 'Promoción retirada en «' || new.nombre || '»';
  else
    return new;   -- solo fechas cambiadas sin descuento: nada que avisar
  end if;
  for r in
    select a.vendedor_id, count(*) as n from public.tienda_articulos a
      join public.tienda_vendedores v on v.id = a.vendedor_id and v.activo
     where a.categoria_id = new.id and a.estado <> 'desactivado'
     group by a.vendedor_id
  loop
    cuerpo := case when new.descuento_pct > 0 then
        'MCP930 aplica un ' || public.tienda_pct_texto(new.descuento_pct) || ' % de descuento a todos los artículos de la categoría «' || new.nombre || '», ' || vigencia
        || '. Afecta a ' || r.n || case when r.n = 1 then ' artículo tuyo' else ' artículos tuyos' end
        || '. Si un artículo ya tiene un descuento propio mayor, se mantiene el mayor; nunca se suman. El aporte solidario se calcula sobre el precio con descuento.'
      else
        'La promoción de la categoría «' || new.nombre || '» se ha retirado. Tus ' || r.n || case when r.n = 1 then ' artículo vuelve' else ' artículos vuelven' end
        || ' a su precio, con su propio descuento si lo tienen.' end;
    perform public.tienda_aviso_colaborador(r.vendedor_id, 'promocion_categoria', titulo, cuerpo, clave);
    perform public.tienda_aviso_correo_colaborador(r.vendedor_id, 'promocion_categoria', titulo, cuerpo, clave);
  end loop;
  return new;
end; $$;
revoke all on function public.tienda_categoria_descuento_cambio() from public, anon, authenticated;
drop trigger if exists tienda_categorias_descuento_cambio on public.tienda_categorias;
create trigger tienda_categorias_descuento_cambio after update of descuento_pct, descuento_desde, descuento_hasta on public.tienda_categorias
  for each row execute function public.tienda_categoria_descuento_cambio();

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
        'precio', a.precio, 'descuento_pct', public.tienda_descuento_vigente(a), 'descuento_hasta', public.tienda_descuento_info(a) ->> 'hasta', 'descuento_origen', public.tienda_descuento_info(a) ->> 'origen', 'itbis_pct', a.itbis_pct,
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
      'precio', a.precio, 'descuento_pct', a.descuento_pct, 'descuento_desde', a.descuento_desde, 'descuento_hasta', a.descuento_hasta, 'descuento_vigente', public.tienda_descuento_vigente(a), 'descuento_origen', public.tienda_descuento_info(a) ->> 'origen',
      'categoria_descuento', (select jsonb_build_object('nombre', c.nombre, 'pct', c.descuento_pct, 'desde', c.descuento_desde, 'hasta', c.descuento_hasta, 'vigente', public.tienda_categoria_descuento_vigente(c))
                              from public.tienda_categorias c where c.id = a.categoria_id and c.descuento_pct > 0), 'itbis_pct', a.itbis_pct, 'aporte_pct', a.aporte_pct, 'usa_variantes', a.usa_variantes,
      'estado', a.estado, 'estado_visible', public.tienda_articulo_estado_visible(a), 'revision_estado', a.revision_estado, 'revision_motivo', a.revision_motivo,
      'contenido_pendiente', a.contenido_pendiente, 'aprobado_at', a.aprobado_at, 'updated_at', a.updated_at,
      'variantes', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'talla', x.talla, 'color', x.color, 'cantidad', x.cantidad, 'reservada', x.reservada) order by x.talla, x.color)
                             from public.tienda_variantes x where x.articulo_id = a.id), '[]'::jsonb),
      'imagenes', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'url', i.url, 'orden', i.orden, 'principal', i.principal) order by i.orden)
                            from public.tienda_imagenes i where i.articulo_id = a.id), '[]'::jsonb)) order by a.updated_at desc)
    from public.tienda_articulos a where a.vendedor_id = v), '[]'::jsonb);
end; $function$
;

