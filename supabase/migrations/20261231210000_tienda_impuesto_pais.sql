-- 2026-12-18 · Impuesto por país (Tienda Solidaria).
-- Hasta ahora todo se llamaba «ITBIS» (impuesto dominicano) con un único porcentaje por defecto, aunque el colaborador
-- estuviera en Alemania, Luxemburgo o Estados Unidos. Desde esta migración:
--   · tienda_impuestos_pais: un impuesto (nombre + porcentaje) por país. RD queda con «ITBIS» y el porcentaje actual.
--   · Los artículos nuevos de un colaborador toman el porcentaje de su país; MCP930 lo puede seguir cambiando por artículo.
--   · Cada línea y cada operación guardan el NOMBRE del impuesto aplicado (como ya guardaban el porcentaje): los pedidos
--     anteriores conservan «ITBIS».
--   · Catálogo, pedidos, correos, Mi Tienda, avisos e informes devuelven «impuesto_nombre» para mostrar el nombre correcto.
--   · País sin configurar: «Impuesto» con el porcentaje por defecto de la tienda. Colaborador sin país: República Dominicana.
-- No cambia ningún cálculo: el impuesto se sigue aplicando después del descuento y el aporte sigue sobre la venta neta.
-- Las columnas internas (itbis_pct, itbis, itbis_total…) conservan su nombre para no romper la app publicada.
-- Reversión: supabase/rollbacks/tienda_impuesto_pais.down.sql

create table if not exists public.tienda_impuestos_pais (
  pais text primary key check (pais ~ '^[A-Z]{2}$'),
  nombre text not null check (char_length(btrim(nombre)) between 1 and 24),
  pct numeric(5,2) not null check (pct >= 0 and pct <= 100),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
alter table public.tienda_impuestos_pais enable row level security;
-- El nombre y el porcentaje del impuesto se muestran al público en la tienda: lectura abierta. Escritura solo por RPC.
drop policy if exists "impuestos pais lectura" on public.tienda_impuestos_pais;
create policy "impuestos pais lectura" on public.tienda_impuestos_pais for select to anon, authenticated using (true);
grant select on public.tienda_impuestos_pais to anon, authenticated;

insert into public.tienda_impuestos_pais (pais, nombre, pct, updated_by)
select 'DO', 'ITBIS', coalesce((select itbis_pct_default from public.tienda_config limit 1), 18), null
on conflict (pais) do nothing;

-- Impuesto que corresponde a un colaborador (o a MCP930 si no hay colaborador): {pais, nombre, pct, configurado}.
create or replace function public.tienda_impuesto_de(p_vendedor uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with p as (
    select coalesce(nullif(upper(btrim((select v.pais from public.tienda_vendedores v where v.id = p_vendedor))), ''), 'DO') as pais
  )
  select coalesce(
    (select jsonb_build_object('pais', i.pais, 'nombre', i.nombre, 'pct', i.pct, 'configurado', true)
       from public.tienda_impuestos_pais i join p on p.pais = i.pais),
    (select jsonb_build_object('pais', p.pais, 'nombre', 'Impuesto', 'pct', coalesce((select c.itbis_pct_default from public.tienda_config c limit 1), 18), 'configurado', false)
       from p));
$$;
create or replace function public.tienda_impuesto_nombre(p_vendedor uuid)
returns text language sql stable security definer set search_path = '' as $$
  select public.tienda_impuesto_de(p_vendedor) ->> 'nombre';
$$;
grant execute on function public.tienda_impuesto_de(uuid) to anon, authenticated;
grant execute on function public.tienda_impuesto_nombre(uuid) to anon, authenticated;

-- Nombre del impuesto guardado en cada línea y operación (los pedidos anteriores quedan con «ITBIS»).
alter table public.tienda_orden_lineas add column if not exists impuesto_nombre text not null default 'ITBIS';
alter table public.tienda_orden_vendedores add column if not exists impuesto_nombre text not null default 'ITBIS';

create or replace function public.tienda_impuesto_nombre_fijar()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.impuesto_nombre := coalesce(public.tienda_impuesto_nombre(new.vendedor_id), 'ITBIS');
  return new;
end; $$;
drop trigger if exists tienda_lineas_impuesto_nombre on public.tienda_orden_lineas;
create trigger tienda_lineas_impuesto_nombre before insert on public.tienda_orden_lineas
  for each row execute function public.tienda_impuesto_nombre_fijar();
drop trigger if exists tienda_operaciones_impuesto_nombre on public.tienda_orden_vendedores;
create trigger tienda_operaciones_impuesto_nombre before insert on public.tienda_orden_vendedores
  for each row execute function public.tienda_impuesto_nombre_fijar();

-- Guardar / quitar el impuesto de un país (Configuración). p_aplicar = true pone el porcentaje en todos los artículos
-- (no desactivados) de los colaboradores de ese país; los pedidos ya hechos no cambian.
create or replace function public.tienda_impuesto_pais_guardar(p_pais text, p_nombre text, p_pct numeric, p_aplicar boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare pa text := upper(btrim(coalesce(p_pais, ''))); nom text := btrim(coalesce(p_nombre, '')); antes jsonb; n int := 0;
begin
  if not public.has_admin_module_permission('store_settings', 'params') then
    raise exception 'No tienes permiso para cambiar los impuestos.' using errcode = '42501';
  end if;
  if pa !~ '^[A-Z]{2}$' then raise exception 'Elige un país.' using errcode = '22023'; end if;
  if char_length(nom) < 1 or char_length(nom) > 24 then raise exception 'El nombre del impuesto debe tener entre 1 y 24 caracteres.' using errcode = '22023'; end if;
  if p_pct is null or p_pct < 0 or p_pct > 100 then raise exception 'El porcentaje debe estar entre 0 %% y 100 %%.' using errcode = '22023'; end if;
  select to_jsonb(i) into antes from public.tienda_impuestos_pais i where i.pais = pa;
  insert into public.tienda_impuestos_pais (pais, nombre, pct, updated_at, updated_by) values (pa, nom, round(p_pct, 2), now(), auth.uid())
  on conflict (pais) do update set nombre = excluded.nombre, pct = excluded.pct, updated_at = now(), updated_by = auth.uid();
  if coalesce(p_aplicar, false) then
    update public.tienda_articulos a set itbis_pct = round(p_pct, 2), updated_at = now()
     where a.estado <> 'desactivado' and a.itbis_pct is distinct from round(p_pct, 2)
       and coalesce(nullif(upper(btrim((select v.pais from public.tienda_vendedores v where v.id = a.vendedor_id))), ''), 'DO') = pa;
    get diagnostics n = row_count;
  end if;
  perform public.tienda_auditar('impuesto.guardado', 'tienda_impuestos_pais', pa,
    jsonb_build_object('antes', antes, 'nombre', nom, 'pct', round(p_pct, 2), 'articulos_actualizados', n));
  return jsonb_build_object('pais', pa, 'nombre', nom, 'pct', round(p_pct, 2), 'articulos', n);
end; $$;

create or replace function public.tienda_impuesto_pais_quitar(p_pais text)
returns void language plpgsql security definer set search_path = '' as $$
declare pa text := upper(btrim(coalesce(p_pais, ''))); antes jsonb;
begin
  if not public.has_admin_module_permission('store_settings', 'params') then
    raise exception 'No tienes permiso para cambiar los impuestos.' using errcode = '42501';
  end if;
  if pa = 'DO' then raise exception 'República Dominicana es el país base de la tienda: cambia su impuesto, pero no lo quites.' using errcode = '22023'; end if;
  delete from public.tienda_impuestos_pais where pais = pa returning to_jsonb(tienda_impuestos_pais.*) into antes;
  if antes is not null then perform public.tienda_auditar('impuesto.quitado', 'tienda_impuestos_pais', pa, jsonb_build_object('antes', antes)); end if;
end; $$;
revoke all on function public.tienda_impuesto_pais_guardar(text, text, numeric, boolean) from public, anon;
revoke all on function public.tienda_impuesto_pais_quitar(text) from public, anon;
grant execute on function public.tienda_impuesto_pais_guardar(text, text, numeric, boolean) to authenticated;
grant execute on function public.tienda_impuesto_pais_quitar(text) to authenticated;

-- Resumen por país para Configuración: impuesto configurado y colaboradores / artículos de cada país.
create or replace function public.tienda_impuestos_resumen()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.has_admin_module_permission('store_settings', 'params') or public.has_admin_module_permission('store_articles', 'view')) then
    raise exception 'No tienes permiso para consultar los impuestos.' using errcode = '42501';
  end if;
  return coalesce((
    with paises as (
      select pais from public.tienda_impuestos_pais
      union select coalesce(nullif(upper(btrim(v.pais)), ''), 'DO') from public.tienda_vendedores v
    )
    select jsonb_agg(jsonb_build_object(
      'pais', p.pais, 'nombre', i.nombre, 'pct', i.pct, 'configurado', i.pais is not null, 'actualizado', i.updated_at,
      'colaboradores', (select count(*) from public.tienda_vendedores v where coalesce(nullif(upper(btrim(v.pais)), ''), 'DO') = p.pais),
      'articulos', (select count(*) from public.tienda_articulos a where a.estado <> 'desactivado'
                      and coalesce(nullif(upper(btrim((select v.pais from public.tienda_vendedores v where v.id = a.vendedor_id))), ''), 'DO') = p.pais),
      'distintos', (select count(*) from public.tienda_articulos a where a.estado <> 'desactivado' and i.pais is not null and a.itbis_pct <> i.pct
                      and coalesce(nullif(upper(btrim((select v.pais from public.tienda_vendedores v where v.id = a.vendedor_id))), ''), 'DO') = p.pais))
      order by (p.pais <> 'DO'), p.pais)
    from paises p left join public.tienda_impuestos_pais i on i.pais = p.pais), '[]'::jsonb);
end; $$;
revoke all on function public.tienda_impuestos_resumen() from public, anon;
grant execute on function public.tienda_impuestos_resumen() to authenticated;

-- Nombre del impuesto de un pedido completo: el de sus líneas o «Impuestos» si mezcla países; y el desglose por nombre.
create or replace function public.tienda_orden_impuesto_nombre(p_orden uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case when count(distinct l.impuesto_nombre) = 1 then min(l.impuesto_nombre) when count(*) = 0 then 'ITBIS' else 'Impuestos' end
    from public.tienda_orden_lineas l where l.orden_id = p_orden;
$$;
create or replace function public.tienda_orden_impuestos(p_orden uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('nombre', g.nombre, 'importe', g.importe) order by g.nombre), '[]'::jsonb)
    from (select l.impuesto_nombre as nombre, sum(l.itbis) as importe from public.tienda_orden_lineas l where l.orden_id = p_orden group by 1) g;
$$;
revoke all on function public.tienda_orden_impuesto_nombre(uuid) from public, anon, authenticated;
revoke all on function public.tienda_orden_impuestos(uuid) from public, anon, authenticated;

-- Funciones que devuelven datos a la web, la app y los correos: ahora incluyen «impuesto_nombre».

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
        'precio', a.precio, 'descuento_pct', public.tienda_descuento_vigente(a), 'descuento_hasta', public.tienda_descuento_info(a) ->> 'hasta', 'descuento_origen', public.tienda_descuento_info(a) ->> 'origen', 'itbis_pct', a.itbis_pct, 'impuesto_nombre', public.tienda_impuesto_nombre(a.vendedor_id),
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
$function$;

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
                              from public.tienda_categorias c where c.id = a.categoria_id and c.descuento_pct > 0), 'itbis_pct', a.itbis_pct, 'impuesto_nombre', public.tienda_impuesto_nombre(a.vendedor_id), 'aporte_pct', a.aporte_pct, 'usa_variantes', a.usa_variantes,
      'estado', a.estado, 'estado_visible', public.tienda_articulo_estado_visible(a), 'revision_estado', a.revision_estado, 'revision_motivo', a.revision_motivo,
      'contenido_pendiente', a.contenido_pendiente, 'aprobado_at', a.aprobado_at, 'updated_at', a.updated_at,
      'variantes', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'talla', x.talla, 'color', x.color, 'cantidad', x.cantidad, 'reservada', x.reservada) order by x.talla, x.color)
                             from public.tienda_variantes x where x.articulo_id = a.id), '[]'::jsonb),
      'imagenes', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'url', i.url, 'orden', i.orden, 'principal', i.principal) order by i.orden)
                            from public.tienda_imagenes i where i.articulo_id = a.id), '[]'::jsonb)) order by a.updated_at desc)
    from public.tienda_articulos a where a.vendedor_id = v), '[]'::jsonb);
end; $function$;

CREATE OR REPLACE FUNCTION public.tienda_portal_config()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v uuid := public.tienda_portal_exigir();
begin
  return (select jsonb_build_object('moneda', c.moneda, 'simbolo', c.simbolo, 'itbis_pct_default', c.itbis_pct_default, 'impuesto', public.tienda_impuesto_de(v), 'contacto_email', c.contacto_email, 'contacto_telefono', c.contacto_telefono)
            from public.tienda_config c limit 1);
end; $function$;

CREATE OR REPLACE FUNCTION public.tienda_orden_publica(p_numero text, p_token text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'numero', o.numero, 'fecha', o.created_at, 'estado', o.estado, 'estado_pago', o.estado_pago, 'moneda', o.moneda,
    'reserva_vence_at', case when exists (select 1 from public.tienda_orden_vendedores s where s.orden_id = o.id and s.estado in ('recibida', 'en_proceso')
                                           and s.estado_pago = 'pendiente') then o.reserva_vence_at end,
    'comprador', jsonb_build_object('nombre', o.nombre, 'apellido', o.apellido, 'email', o.email, 'telefono', o.telefono, 'whatsapp', o.whatsapp),
    'observaciones', o.observaciones,
    'subtotal', o.subtotal, 'descuento_total', o.descuento_total, 'itbis_total', o.itbis_total, 'impuesto_nombre', public.tienda_orden_impuesto_nombre(o.id), 'impuestos', public.tienda_orden_impuestos(o.id), 'total', o.total,
    'lineas', coalesce((select jsonb_agg(jsonb_build_object('nombre', l.nombre, 'sku', l.sku, 'talla', l.talla, 'color', l.color, 'cantidad', l.cantidad,
        'precio_unitario', l.precio_unitario, 'descuento_pct', l.descuento_pct, 'descuento', l.descuento, 'itbis_pct', l.itbis_pct, 'itbis', l.itbis, 'impuesto_nombre', l.impuesto_nombre,
        'total', l.total, 'operacion', s.referencia, 'vendedor', s.vendedor_nombre) order by s.referencia, l.nombre, l.talla, l.color)
        from public.tienda_orden_lineas l join public.tienda_orden_vendedores s on s.id = l.orden_vendedor_id where l.orden_id = o.id), '[]'::jsonb),
    'operaciones', coalesce((select jsonb_agg(jsonb_build_object('referencia', s.referencia, 'vendedor', s.vendedor_nombre,
        'telefono', s.vendedor_telefono, 'instrucciones_pago', s.vendedor_instrucciones, 'estado', s.estado, 'estado_pago', s.estado_pago,
        'subtotal', s.subtotal, 'descuento', s.descuento, 'itbis', s.itbis, 'impuesto_nombre', s.impuesto_nombre, 'total', s.total) order by s.referencia)
        from public.tienda_orden_vendedores s where s.orden_id = o.id), '[]'::jsonb))
  from public.tienda_ordenes o
  where o.numero = p_numero and p_token is not null and char_length(p_token) = 64 and o.token_publico = p_token;
$function$;

CREATE OR REPLACE FUNCTION public.tienda_orden_admin(p_orden uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb;
begin
  if not public.has_admin_module_permission('store_orders', 'view') then
    raise exception 'No tienes permiso para consultar órdenes.' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'id', o.id, 'numero', o.numero, 'fecha', o.created_at, 'estado', o.estado, 'estado_pago', o.estado_pago, 'moneda', o.moneda,
    'reserva_vence_at', o.reserva_vence_at, 'expirada_at', o.expirada_at, 'cancelacion_motivo', o.cancelacion_motivo,
    'comprador', jsonb_build_object('nombre', o.nombre, 'apellido', o.apellido, 'email', o.email, 'telefono', o.telefono, 'whatsapp', o.whatsapp),
    'observaciones', o.observaciones, 'subtotal', o.subtotal, 'descuento_total', o.descuento_total, 'itbis_total', o.itbis_total, 'impuesto_nombre', public.tienda_orden_impuesto_nombre(o.id), 'impuestos', public.tienda_orden_impuestos(o.id),
    'total', o.total, 'aporte_total', o.aporte_total,
    'prorrogas', coalesce((select jsonb_agg(jsonb_build_object('anterior', p.anterior, 'nueva', p.nueva, 'motivo', p.motivo, 'por', p.created_by, 'fecha', p.created_at) order by p.created_at)
                             from public.tienda_reserva_prorrogas p where p.orden_id = o.id), '[]'::jsonb),
    'lineas', coalesce((select jsonb_agg(to_jsonb(l) - 'orden_id' order by l.nombre, l.talla, l.color) from public.tienda_orden_lineas l where l.orden_id = o.id), '[]'::jsonb),
    'operaciones', coalesce((select jsonb_agg(to_jsonb(s) || jsonb_build_object(
        'exigible', public.tienda_op_exigible(s.id),
        'vendedor_contacto', (select jsonb_build_object('telefono', v.contacto_telefono, 'tiene_email', v.contacto_email is not null)
                                from public.tienda_vendedores v where v.id = s.vendedor_id),
        'liquidacion', (select jsonb_build_object('id', lv.id, 'numero', lv.numero, 'estado', lv.estado) from public.tienda_liquidacion_items i
                          join public.tienda_liquidaciones_vendedor lv on lv.id = i.liquidacion_id where i.orden_vendedor_id = s.id and i.activo),
        'liquidada_rc5', exists (select 1 from public.tienda_liquidacion_ordenes lo where lo.orden_id = s.orden_id),
        'reembolsos', coalesce((select jsonb_agg(to_jsonb(r) || jsonb_build_object('estado_ejecucion', public.tienda_reembolso_estado(r.id),
                                  'justificantes', (select count(*) from public.tienda_justificantes j where j.reembolso_id = r.id)) order by r.created_at)
                                  from public.tienda_reembolsos r where r.orden_vendedor_id = s.id), '[]'::jsonb))
      order by s.referencia) from public.tienda_orden_vendedores s where s.orden_id = o.id), '[]'::jsonb))
    into result from public.tienda_ordenes o where o.id = p_orden;
  return result;
end; $function$;

CREATE OR REPLACE FUNCTION public.tienda_notif_operacion(p_op uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'pedido', o.numero, 'operacion', s.referencia, 'vendedor', s.vendedor_nombre, 'vendedor_codigo', s.vendedor_codigo,
    'estado', s.estado, 'estado_pago', s.estado_pago, 'reserva_vence_at', o.reserva_vence_at, 'fecha', o.created_at, 'moneda', o.moneda,
    -- Mínimo necesario para gestionar el cobro y la entrega (sin correo ni observaciones del comprador).
    'comprador', jsonb_build_object('nombre', btrim(o.nombre || ' ' || coalesce(o.apellido, '')), 'telefono', o.telefono),
    'lineas', coalesce((select jsonb_agg(jsonb_build_object('articulo', l.nombre, 'sku', l.sku, 'talla', l.talla, 'color', l.color, 'cantidad', l.cantidad,
                         'precio_unitario', l.precio_unitario, 'subtotal', l.subtotal, 'descuento', l.descuento, 'itbis', l.itbis, 'impuesto_nombre', l.impuesto_nombre, 'total', l.total,
                         'aporte', l.aporte, 'cantidad_reembolsada', l.cantidad_reembolsada, 'reembolsado', l.reemb_total) order by l.nombre, l.talla, l.color)
                         from public.tienda_orden_lineas l where l.orden_vendedor_id = s.id), '[]'::jsonb),
    'subtotal', s.subtotal, 'descuento', s.descuento, 'itbis', s.itbis, 'impuesto_nombre', s.impuesto_nombre, 'total', s.total, 'aporte', s.aporte,
    'aporte_exigible', public.tienda_op_exigible(s.id),
    'aporte_tipo', case when s.estado_pago in ('pagado', 'reembolsado_parcial') and s.estado = 'entregada' then 'exigible' else 'estimado' end)
  from public.tienda_orden_vendedores s join public.tienda_ordenes o on o.id = s.orden_id where s.id = p_op;
$function$;

CREATE OR REPLACE FUNCTION public.tienda_notif_pago_comprador(p_op uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'para', 'comprador', 'evento', 'pago_registrado',
    'pedido', o.numero, 'operacion', s.referencia, 'nombre', btrim(o.nombre), 'moneda', o.moneda,
    'colaborador', s.vendedor_nombre, 'telefono', s.vendedor_telefono,
    'fecha_pago', coalesce(s.pago_confirmado_at, now()),
    'lineas', coalesce((select jsonb_agg(jsonb_build_object('articulo', l.nombre, 'talla', l.talla, 'color', l.color, 'cantidad', l.cantidad, 'total', l.total)
                                 order by l.nombre, l.talla, l.color)
                          from public.tienda_orden_lineas l where l.orden_vendedor_id = s.id), '[]'::jsonb),
    'subtotal', s.subtotal, 'descuento', s.descuento, 'itbis', s.itbis, 'impuesto_nombre', s.impuesto_nombre, 'total', s.total,
    'pendientes', (select count(*) from public.tienda_orden_vendedores x
                    where x.orden_id = s.orden_id and x.id <> s.id and x.estado_pago = 'pendiente' and x.estado not in ('cancelada', 'expirada')))
  from public.tienda_orden_vendedores s join public.tienda_ordenes o on o.id = s.orden_id where s.id = p_op;
$function$;

CREATE OR REPLACE FUNCTION public.tienda_portal_pedidos(p_desde date DEFAULT NULL::date, p_hasta date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v uuid := public.tienda_portal_exigir();
begin
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', s.id, 'referencia', s.referencia, 'pedido', o.numero, 'fecha', o.created_at, 'estado', s.estado, 'estado_pago', s.estado_pago,
      'subtotal', s.subtotal, 'descuento', s.descuento, 'venta_neta', s.venta_neta, 'itbis', s.itbis, 'impuesto_nombre', s.impuesto_nombre, 'total', s.total, 'aporte', s.aporte,
      'pago_confirmado_at', s.pago_confirmado_at, 'entregada_at', s.entregada_at, 'cancelada_at', s.cancelada_at,
      'colab_pago_declarado_at', s.colab_pago_declarado_at, 'colab_pago_referencia', s.colab_pago_referencia, 'colab_entrega_declarada_at', s.colab_entrega_declarada_at,
      'colab_cancelacion_solicitada_at', s.colab_cancelacion_solicitada_at, 'colab_reembolso_solicitado_at', s.colab_reembolso_solicitado_at, 'colab_nota', s.colab_nota,
      -- Datos mínimos del comprador para coordinar pago y entrega (sin observaciones de otros colaboradores ni importes ajenos).
      'comprador', jsonb_build_object('nombre', o.nombre, 'apellido', o.apellido, 'telefono', o.telefono, 'whatsapp', o.whatsapp, 'email', o.email),
      'liquidacion', (select jsonb_build_object('numero', lv.numero, 'estado', lv.estado) from public.tienda_liquidacion_items li join public.tienda_liquidaciones_vendedor lv on lv.id = li.liquidacion_id
                       where li.orden_vendedor_id = s.id and li.activo and lv.estado <> 'descartada' order by lv.preparada_at desc limit 1),
      'reembolsado', (select coalesce(sum(r.total), 0) from public.tienda_reembolsos r where r.orden_vendedor_id = s.id),
      'reembolsos', (select jsonb_agg(jsonb_build_object('fecha', r.fecha, 'total', r.total, 'aporte', r.aporte, 'aporte_ya_liquidado', r.aporte_ya_liquidado,
                       'motivo', r.motivo, 'referencia', coalesce(r.ejecutado_referencia, r.referencia), 'por_colaborador', r.created_by = auth.uid() or r.ejecutado_por = auth.uid())
                       order by r.created_at) from public.tienda_reembolsos r where r.orden_vendedor_id = s.id),
      'lineas', (select jsonb_agg(jsonb_build_object('id', l.id, 'cantidad_reembolsada', l.cantidad_reembolsada, 'reemb_total', l.reemb_total, 'nombre', l.nombre, 'sku', l.sku, 'talla', l.talla, 'color', l.color, 'cantidad', l.cantidad, 'precio_unitario', l.precio_unitario,
                   'descuento', l.descuento, 'itbis', l.itbis, 'impuesto_nombre', l.impuesto_nombre, 'total', l.total, 'aporte_pct', l.aporte_pct, 'aporte', l.aporte)) from public.tienda_orden_lineas l where l.orden_vendedor_id = s.id)
    ) order by o.created_at desc)
    from public.tienda_orden_vendedores s join public.tienda_ordenes o on o.id = s.orden_id
   where s.vendedor_id = v and (p_desde is null or o.created_at::date >= p_desde) and (p_hasta is null or o.created_at::date <= p_hasta)), '[]'::jsonb);
end; $function$;

CREATE OR REPLACE FUNCTION public.tienda_aviso_detalle(p_clave text, p_evento text, p_vendedor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  dst jsonb := public.tienda_aviso_destino(p_clave, p_evento, p_vendedor);
  t text := dst ->> 'tipo';
  resto text := regexp_replace(coalesce(p_clave, ''), '^int:[^:]+:[^:]+:', '');
  prefijo text := split_part(resto, ':', 1);
  ref text := split_part(resto, ':', 2);
  vid uuid := p_vendedor; mon text; out jsonb := '{}'::jsonb; x jsonb;
begin
  if t = 'articulo' then
    select jsonb_build_object('nombre', a.nombre, 'sku', a.sku, 'categoria', c.nombre, 'descripcion', left(a.descripcion, 300),
             'precio', a.precio, 'descuento_pct', a.descuento_pct, 'descuento_desde', a.descuento_desde, 'descuento_hasta', a.descuento_hasta,
             'itbis_pct', a.itbis_pct, 'impuesto_nombre', public.tienda_impuesto_nombre(a.vendedor_id), 'aporte_pct', a.aporte_pct, 'estado', a.estado, 'revision', a.revision_estado,
             'pendiente', case when a.contenido_pendiente is null then null else a.contenido_pendiente - 'imagenes' end,
             'imagen', (select i.url from public.tienda_imagenes i where i.articulo_id = a.id order by i.principal desc, i.orden limit 1),
             'disponibles', (select coalesce(sum(greatest(v.cantidad - v.reservada, 0)), 0) from public.tienda_variantes v where v.articulo_id = a.id),
             'variantes', (select jsonb_agg(jsonb_build_object('talla', v.talla, 'color', v.color, 'disponibles', greatest(v.cantidad - v.reservada, 0)) order by v.talla, v.color)
                             from public.tienda_variantes v where v.articulo_id = a.id and (v.talla <> '' or v.color <> ''))),
           a.vendedor_id
      into x, vid
      from public.tienda_articulos a left join public.tienda_categorias c on c.id = a.categoria_id
     where a.id = (dst ->> 'id')::uuid;
    out := jsonb_build_object('articulo', x);
  elsif t = 'operacion' then
    select jsonb_build_object('pedido', o.numero, 'referencia', ov.referencia, 'fecha', o.created_at, 'comprador', btrim(o.nombre || ' ' || o.apellido),
             'telefono', o.telefono, 'email', o.email, 'estado', ov.estado, 'estado_pago', ov.estado_pago,
             'subtotal', ov.subtotal, 'descuento', ov.descuento, 'itbis', ov.itbis, 'impuesto_nombre', ov.impuesto_nombre, 'total', ov.total, 'aporte', ov.aporte,
             'reserva_vence_at', o.reserva_vence_at,
             'lineas', (select jsonb_agg(jsonb_build_object('articulo', l.nombre, 'talla', l.talla, 'color', l.color, 'cantidad', l.cantidad,
                                                            'precio', l.precio_unitario, 'itbis_pct', l.itbis_pct, 'impuesto_nombre', l.impuesto_nombre, 'total', l.total) order by l.nombre)
                          from public.tienda_orden_lineas l where l.orden_vendedor_id = ov.id)),
           o.moneda, coalesce(ov.vendedor_id, vid)
      into x, mon, vid
      from public.tienda_orden_vendedores ov join public.tienda_ordenes o on o.id = ov.orden_id
     where ov.id = (dst ->> 'id')::uuid;
    out := jsonb_build_object('operacion', x);
  elsif t = 'liquidacion' then
    select jsonb_build_object('numero', l.numero, 'periodo_desde', l.periodo_desde, 'periodo_hasta', l.periodo_hasta, 'estado', l.estado,
             'aporte_bruto', l.aporte_bruto, 'ajustes', l.ajustes_aplicados, 'aporte_neto', l.aporte_neto,
             'operaciones', (select count(*) from public.tienda_liquidacion_items i where i.liquidacion_id = l.id)),
           l.moneda, l.vendedor_id
      into x, mon, vid
      from public.tienda_liquidaciones_vendedor l where l.id = (dst ->> 'id')::uuid;
    out := jsonb_build_object('liquidacion', x);
    if prefijo in ('aporte-decl', 'aporte-decl-r') and ref ~* '^[0-9a-f-]{36}$' then
      select jsonb_build_object('tipo', 'informado', 'importe', a.importe, 'fecha', a.fecha, 'referencia', a.referencia, 'archivo', a.nombre_archivo)
        into x from public.tienda_aportes_declarados a where a.id = ref::uuid;
      out := out || jsonb_build_object('pago', x);
    elsif prefijo = 'cobro' and ref ~* '^[0-9a-f-]{36}$' then
      select jsonb_build_object('tipo', 'validado', 'importe', c.importe_bruto, 'moneda', c.moneda, 'fecha', c.fecha, 'metodo', c.metodo,
               'referencia', c.referencia_bancaria, 'equivalente_dop', c.equivalente_dop)
        into x from public.tienda_conciliaciones c where c.id = ref::uuid;
      out := out || jsonb_build_object('pago', x);
    end if;
  end if;
  if vid is not null then
    select jsonb_build_object('nombre', v.nombre_comercial, 'codigo', v.codigo, 'contacto', v.contacto_nombre, 'email', v.contacto_email,
             'telefono', v.contacto_telefono, 'pais', v.pais, 'acceso', v.acceso_estado,
             'aporte', case when v.aporte_modo = 'general' then v.aporte_pct end),
           coalesce(mon, v.moneda)
      into x, mon from public.tienda_vendedores v where v.id = vid;
    out := out || jsonb_build_object('tienda', x);
  end if;
  return out || jsonb_build_object('moneda', coalesce(mon, (select c.moneda from public.tienda_config c limit 1), 'DOP'), 'destino', dst);
exception when others then
  -- El detalle nunca puede impedir la acción: si algo falla, el aviso sale con su texto.
  return jsonb_build_object('destino', dst);
end $function$;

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
        'subtotal', sum(f.subtotal), 'descuento', sum(f.descuento), 'itbis', sum(f.itbis), 'impuesto_nombre', public.tienda_orden_impuesto_nombre(f.orden_id), 'total', sum(f.total), 'reembolsado', sum(f.reemb_total),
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
        'subtotal', sum(f.subtotal), 'descuento', sum(f.descuento), 'venta_neta', sum(f.venta_neta), 'itbis', sum(f.itbis), 'impuesto_nombre', (select x.impuesto_nombre from public.tienda_orden_vendedores x where x.id = f.operacion_id), 'total', sum(f.total),
        'reembolsado', sum(f.reemb_total), 'aporte', sum(f.aporte), 'aporte_vivo', sum(f.aporte - f.reemb_aporte + f.reemb_aporte_liquidado),
        'estado_aporte', public.tienda_estado_aporte(f.op_estado, f.op_pago, f.liq_estado, f.liquidada_rc5), 'liquidacion', f.liq_numero) as row
        from public.tienda_lineas_rc6(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria, p_vendedor) f
       group by f.operacion_id, f.operacion, f.pedido, f.fecha, f.comprador, f.vendedor, f.op_estado, f.op_pago, f.entregada_at, f.liq_estado, f.liq_numero, f.liquidada_rc5) q;
  elsif p_tipo = 'lineas' then
    select jsonb_agg(jsonb_build_object('pedido', f.pedido, 'fecha', f.fecha, 'operacion', f.operacion, 'vendedor', f.vendedor, 'sku', f.sku, 'articulo', f.articulo,
        'categoria', f.categoria, 'cantidad', f.cantidad, 'precio_unitario', f.precio_unitario, 'descuento_pct', f.descuento_pct, 'itbis_pct', f.itbis_pct, 'impuesto_nombre', (select x.impuesto_nombre from public.tienda_orden_lineas x where x.id = f.linea_id),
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

CREATE OR REPLACE FUNCTION public.tienda_portal_articulo_guardar(p_id uuid, p_datos jsonb, p_variantes jsonb, p_imagenes jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v uuid := public.tienda_portal_exigir(); a public.tienda_articulos; k text; nuevo boolean := p_id is null; vend record;
  contenido jsonb := '{}'::jsonb; cambia boolean := false; x jsonb; ids uuid[] := '{}'; n int := 0; cfg record; sku text; vid uuid;
  antes public.tienda_articulos; var_antes jsonb; var_despues jsonb; cambios text[] := '{}'; mon text;
begin
  for k in select jsonb_object_keys(coalesce(p_datos, '{}'::jsonb)) loop
    if k in ('itbis_pct', 'aporte_pct') then raise exception 'El impuesto y el aporte solidario los fija MCP930.' using errcode = '42501'; end if;
    if k not in ('nombre', 'descripcion', 'categoria_id', 'precio', 'descuento_pct', 'descuento_desde', 'descuento_hasta') then raise exception 'Campo no admitido: %.', k using errcode = '22023'; end if;
  end loop;
  if p_datos ? 'categoria_id' and not exists (select 1 from public.tienda_categorias where id = (p_datos ->> 'categoria_id')::uuid and activa) then
    raise exception 'Elige una categoría activa.' using errcode = '22023';
  end if;
  if p_imagenes is not null and jsonb_array_length(p_imagenes) > 10 then raise exception 'Máximo 10 imágenes por artículo.' using errcode = '22023'; end if;
  select * into vend from public.tienda_vendedores where id = v;
  mon := coalesce(vend.moneda, (select c.moneda from public.tienda_config c limit 1), 'DOP');
  if nuevo then
    select * into cfg from public.tienda_config limit 1;
    sku := 'C' || substr(vend.codigo, 2) || '-' || to_char(now(), 'YYMMDDHH24MISS') || lpad((floor(random() * 100))::text, 2, '0');
    insert into public.tienda_articulos (sku, nombre, descripcion, categoria_id, precio, descuento_pct, descuento_desde, descuento_hasta, itbis_pct, aporte_pct, usa_variantes, estado, vendedor_id, created_by, creado_por_colaborador)
    values (sku, btrim(p_datos ->> 'nombre'), btrim(p_datos ->> 'descripcion'), (p_datos ->> 'categoria_id')::uuid, (p_datos ->> 'precio')::numeric,
            coalesce((p_datos ->> 'descuento_pct')::numeric, 0), nullif(p_datos ->> 'descuento_desde', '')::date, nullif(p_datos ->> 'descuento_hasta', '')::date, coalesce((public.tienda_impuesto_de(v) ->> 'pct')::numeric, cfg.itbis_pct_default, 18), case when vend.aporte_modo = 'general' then vend.aporte_pct end,
            coalesce(jsonb_array_length(p_variantes), 0) > 1 or exists (select 1 from jsonb_array_elements(coalesce(p_variantes, '[]')) e where coalesce(e ->> 'talla', '') <> '' or coalesce(e ->> 'color', '') <> ''),
            'borrador', v, auth.uid(), true)
    returning * into a;
  else
    select * into a from public.tienda_articulos where id = p_id and vendedor_id = v for update;
    if not found then raise exception 'El artículo no existe o no es tuyo.' using errcode = '42501'; end if;
    if a.estado = 'desactivado' then raise exception 'MCP930 desactivó este artículo: contacta con el equipo.' using errcode = '42501'; end if;
    antes := a;
    select coalesce(jsonb_agg(jsonb_build_object('t', talla, 'c', color, 'n', cantidad) order by talla, color), '[]'::jsonb) into var_antes from public.tienda_variantes where articulo_id = a.id;
    -- Precio y descuento: directos.
    update public.tienda_articulos set precio = coalesce((p_datos ->> 'precio')::numeric, precio), descuento_pct = coalesce((p_datos ->> 'descuento_pct')::numeric, descuento_pct),
           descuento_desde = case when p_datos ? 'descuento_desde' then nullif(p_datos ->> 'descuento_desde', '')::date else descuento_desde end,
           descuento_hasta = case when p_datos ? 'descuento_hasta' then nullif(p_datos ->> 'descuento_hasta', '')::date else descuento_hasta end,
           usa_variantes = case when p_variantes is null then usa_variantes else coalesce(jsonb_array_length(p_variantes), 0) > 1 or exists (select 1 from jsonb_array_elements(p_variantes) e where coalesce(e ->> 'talla', '') <> '' or coalesce(e ->> 'color', '') <> '') end
     where id = a.id returning * into a;
    -- Contenido: directo si nunca se aprobó; en revisión si ya está aprobado (sin tocar la versión publicada).
    foreach k in array array['nombre', 'descripcion', 'categoria_id'] loop
      if p_datos ? k and (p_datos ->> k) is distinct from (to_jsonb(a) ->> k) then contenido := contenido || jsonb_build_object(k, btrim(p_datos ->> k)); cambia := true; end if;
    end loop;
    if p_imagenes is not null and p_imagenes is distinct from coalesce((select jsonb_agg(jsonb_build_object('url', i.url, 'orden', i.orden, 'principal', i.principal) order by i.orden) from public.tienda_imagenes i where i.articulo_id = a.id), '[]'::jsonb) then
      contenido := contenido || jsonb_build_object('imagenes', p_imagenes); cambia := true;
    end if;
    if cambia and a.aprobado_at is null then
      update public.tienda_articulos set nombre = coalesce(contenido ->> 'nombre', nombre), descripcion = coalesce(contenido ->> 'descripcion', descripcion),
             categoria_id = coalesce((contenido ->> 'categoria_id')::uuid, categoria_id), revision_estado = case when revision_estado = 'rechazada' then 'ninguna' else revision_estado end
       where id = a.id returning * into a;
    elsif cambia then
      update public.tienda_articulos set contenido_pendiente = coalesce(contenido_pendiente, '{}'::jsonb) || contenido, revision_estado = 'pendiente', enviado_revision_at = now(), revision_motivo = null
       where id = a.id returning * into a;
      perform public.tienda_aviso_emitir('articulo_pendiente', 'Cambios para revisar · ' || a.nombre, vend.nombre_comercial || ' modificó el contenido de un artículo publicado. La versión aprobada sigue publicada.',
        'art-pend:' || a.id || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint, v, false);
    end if;
  end if;
  -- Imágenes (alta o artículo nunca aprobado): se aplican directamente.
  if p_imagenes is not null and (nuevo or a.aprobado_at is null) then
    for x in select * from jsonb_array_elements(p_imagenes) loop
      if not public.tienda_portal_imagen_valida(v, a.id, x ->> 'url') then raise exception 'Imagen no válida: súbela desde Mi Tienda Solidaria.' using errcode = '42501'; end if;
    end loop;
    delete from public.tienda_imagenes where articulo_id = a.id and url not in (select e ->> 'url' from jsonb_array_elements(p_imagenes) e);
    for x in select * from jsonb_array_elements(p_imagenes) loop
      update public.tienda_imagenes set orden = (x ->> 'orden')::int, principal = coalesce((x ->> 'principal')::boolean, false) where articulo_id = a.id and url = x ->> 'url';
      if not found then insert into public.tienda_imagenes (articulo_id, url, orden, principal) values (a.id, x ->> 'url', (x ->> 'orden')::int, coalesce((x ->> 'principal')::boolean, false)); end if;
    end loop;
  elsif p_imagenes is not null then
    for x in select * from jsonb_array_elements(p_imagenes) loop
      if not public.tienda_portal_imagen_valida(v, a.id, x ->> 'url') then raise exception 'Imagen no válida: súbela desde Mi Tienda Solidaria.' using errcode = '42501'; end if;
    end loop;
  end if;
  -- Variantes (tallas, colores, existencias): directas. Nunca por debajo de lo reservado; las que tienen reservas no se quitan.
  if p_variantes is not null then
    for x in select * from jsonb_array_elements(p_variantes) loop
      if coalesce((x ->> 'cantidad')::int, -1) < 0 then raise exception 'Las existencias deben ser números enteros de 0 o más.' using errcode = '22023'; end if;
      if x ? 'id' and (x ->> 'id') is not null then
        update public.tienda_variantes set talla = coalesce(x ->> 'talla', ''), color = coalesce(x ->> 'color', ''), cantidad = (x ->> 'cantidad')::int
         where id = (x ->> 'id')::uuid and articulo_id = a.id;
        if not found then raise exception 'Variante no válida.' using errcode = '22023'; end if;
        ids := ids || (x ->> 'id')::uuid;
      else
        insert into public.tienda_variantes (articulo_id, talla, color, cantidad) values (a.id, coalesce(x ->> 'talla', ''), coalesce(x ->> 'color', ''), (x ->> 'cantidad')::int)
        returning id into vid;
        ids := ids || vid;
      end if;
      n := n + 1;
    end loop;
    if exists (select 1 from public.tienda_variantes where articulo_id = a.id and not (id = any(ids)) and reservada > 0) then
      raise exception 'Una talla o color con unidades reservadas no se puede quitar.' using errcode = '22023';
    end if;
    delete from public.tienda_variantes where articulo_id = a.id and not (id = any(ids));
  end if;
  perform public.tienda_auditar(case when nuevo then 'portal.articulo_creado' else 'portal.articulo_modificado' end, 'tienda_articulos', a.id::text,
    jsonb_build_object('datos', p_datos, 'en_revision', cambia and a.aprobado_at is not null));
  -- 2026-12-17: aviso a MCP930 de toda alta y de todo cambio directo.
  if nuevo then
    perform public.tienda_aviso_emitir('articulo_modificado', 'Artículo nuevo · ' || a.nombre,
      vend.nombre_comercial || ' creó un artículo a ' || public.tienda_fmt_dinero(a.precio, mon) || ' (sin ' || public.tienda_impuesto_nombre(v) || '). Queda en borrador hasta que lo envíe a publicación.',
      'art-mod:' || a.id || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint, v, false);
  else
    if a.precio is distinct from antes.precio then
      cambios := cambios || ('precio ' || public.tienda_fmt_dinero(antes.precio, mon) || ' → ' || public.tienda_fmt_dinero(a.precio, mon));
    end if;
    if a.descuento_pct is distinct from antes.descuento_pct then
      cambios := cambios || ('descuento ' || public.tienda_pct_texto(antes.descuento_pct) || ' % → ' || public.tienda_pct_texto(a.descuento_pct) || ' %');
    end if;
    if a.descuento_desde is distinct from antes.descuento_desde or a.descuento_hasta is distinct from antes.descuento_hasta then
      cambios := cambios || 'fechas del descuento'::text;
    end if;
    if p_variantes is not null then
      select coalesce(jsonb_agg(jsonb_build_object('t', talla, 'c', color, 'n', cantidad) order by talla, color), '[]'::jsonb) into var_despues from public.tienda_variantes where articulo_id = a.id;
      if var_despues is distinct from var_antes then cambios := cambios || 'existencias'::text; end if;
    end if;
    if cardinality(cambios) > 0 then
      perform public.tienda_aviso_emitir('articulo_modificado', 'Artículo modificado · ' || a.nombre,
        vend.nombre_comercial || ' cambió: ' || array_to_string(cambios, '; ') || '.',
        'art-mod:' || a.id || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint, v, false);
    end if;
  end if;
  return a.id;
end; $function$;

CREATE OR REPLACE FUNCTION public.tienda_vendedores_opciones()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (public.has_admin_module_permission('store_articles', 'view') or public.has_admin_module_permission('store_vendors', 'view')
          or public.has_admin_module_permission('store_vendors', 'manage')) then
    raise exception 'No tienes permiso para consultar colaboradores.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'codigo', v.codigo, 'nombre', v.nombre_comercial, 'activo', v.activo,
                                                       'aporte_modo', v.aporte_modo, 'aporte_pct', v.aporte_pct, 'pais', v.pais, 'impuesto', public.tienda_impuesto_de(v.id))
                                    order by v.activo desc, v.nombre_comercial) from public.tienda_vendedores v), '[]'::jsonb);
end; $function$;
