-- Descuentos con fechas de inicio y fin (petición de la propietaria, 2026-12-13).
--   · tienda_articulos.descuento_desde / descuento_hasta (date, opcionales, días completos en hora de República Dominicana).
--     Sin fechas el descuento se comporta como antes (siempre vigente).
--   · tienda_descuento_vigente(a): el % que se aplica hoy (0 fuera de las fechas).
--   · tienda_catalogo y tienda_crear_orden usan el descuento vigente: la app y la web (congelada) muestran y cobran
--     solo dentro de las fechas sin cambiar su código. Los pedidos ya creados conservan su descuento (sin cambios).
--   · Portal del colaborador: lee y guarda las fechas (aplicación directa, como el precio y el %).
-- Las cuatro funciones se copian de su definición vigente (20261223100000) con cambios mínimos; los permisos se conservan.
-- Reversión: supabase/rollbacks/tienda_descuento_fechas.down.sql

alter table public.tienda_articulos
  add column if not exists descuento_desde date,
  add column if not exists descuento_hasta date;
alter table public.tienda_articulos drop constraint if exists tienda_articulos_descuento_fechas;
alter table public.tienda_articulos add constraint tienda_articulos_descuento_fechas
  check (descuento_desde is null or descuento_hasta is null or descuento_hasta >= descuento_desde);

-- «Hoy» de la tienda: República Dominicana (la moneda y los pedidos de la tienda son de RD).
create or replace function public.tienda_hoy()
returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'America/Santo_Domingo')::date
$$;

create or replace function public.tienda_descuento_vigente(a public.tienda_articulos)
returns numeric language sql stable set search_path = '' as $$
  select case
    when coalesce(a.descuento_pct, 0) <= 0 then 0
    when a.descuento_desde is not null and a.descuento_desde > public.tienda_hoy() then 0
    when a.descuento_hasta is not null and a.descuento_hasta < public.tienda_hoy() then 0
    else a.descuento_pct end
$$;
grant execute on function public.tienda_hoy() to anon, authenticated;
grant execute on function public.tienda_descuento_vigente(public.tienda_articulos) to anon, authenticated;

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

-- tienda_crear_orden
CREATE OR REPLACE FUNCTION public.tienda_crear_orden(p_idempotency_key text, p_comprador jsonb, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  cfg public.tienda_config%rowtype;
  existing public.tienda_ordenes%rowtype;
  v_nombre text := btrim(coalesce(p_comprador ->> 'nombre', ''));
  v_apellido text := btrim(coalesce(p_comprador ->> 'apellido', ''));
  v_email text := nullif(lower(btrim(coalesce(p_comprador ->> 'email', ''))), '');
  v_tel text := btrim(coalesce(p_comprador ->> 'telefono', ''));
  v_obs text := nullif(btrim(coalesce(p_comprador ->> 'observaciones', '')), '');
  v_wa boolean := coalesce((p_comprador ->> 'whatsapp')::boolean, false);
  v_priv boolean := coalesce((p_comprador ->> 'privacidad')::boolean, false);
  rec record;
  new_id uuid := gen_random_uuid();
  numero text;
  token text;
  v_op uuid;
  sub numeric(12,2) := 0; des numeric(12,2) := 0; net numeric(12,2) := 0; itb numeric(12,2) := 0; tot numeric(12,2) := 0; apo numeric(12,2) := 0;
  l_sub numeric(12,2); l_des numeric(12,2); l_net numeric(12,2); l_itb numeric(12,2); l_apo numeric(12,2);
  n_items integer;
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 100 then
    raise exception 'Solicitud inválida.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('tienda_orden:' || p_idempotency_key, 0));
  select * into existing from public.tienda_ordenes where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('id', existing.id, 'numero', existing.numero, 'token', existing.token_publico,
                              'total', existing.total, 'moneda', existing.moneda, 'duplicada', true,
      'operaciones', (select jsonb_agg(jsonb_build_object('referencia', s.referencia, 'vendedor', s.vendedor_nombre, 'total', s.total) order by s.referencia)
                        from public.tienda_orden_vendedores s where s.orden_id = existing.id));
  end if;

  select * into cfg from public.tienda_config;
  if not cfg.activa then raise exception 'La tienda no está disponible en este momento.' using errcode = 'P0001'; end if;

  if v_nombre = '' or char_length(v_nombre) > 80 or v_apellido = '' or char_length(v_apellido) > 80 then
    raise exception 'Escribe tu nombre y apellido.' using errcode = '22023';
  end if;
  if v_tel !~ '^\+?[0-9 ()\-.]{7,24}$' or char_length(regexp_replace(v_tel, '[^0-9]', '', 'g')) not between 7 and 15 then
    raise exception 'Escribe un teléfono válido, con código de país si es internacional.' using errcode = '22023';
  end if;
  if v_email is not null and v_email !~* '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'El correo electrónico no es válido.' using errcode = '22023';
  end if;
  if v_obs is not null and char_length(v_obs) > 1000 then raise exception 'Las observaciones son demasiado largas.' using errcode = '22023'; end if;
  if not v_priv then raise exception 'Debes aceptar la política de privacidad.' using errcode = '22023'; end if;

  if (select count(*) from public.tienda_ordenes
       where regexp_replace(telefono, '[^0-9]', '', 'g') = regexp_replace(v_tel, '[^0-9]', '', 'g')
         and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Has realizado demasiadas órdenes seguidas. Inténtalo más tarde.' using errcode = 'P0001';
  end if;

  if jsonb_typeof(p_items) <> 'array' then raise exception 'El carrito no es válido.' using errcode = '22023'; end if;
  select count(*) into n_items from jsonb_array_elements(p_items);
  if n_items < 1 or n_items > 30 then raise exception 'El carrito debe tener entre 1 y 30 artículos.' using errcode = '22023'; end if;

  numero := 'MCP-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.tienda_orden_seq')::text, 6, '0');
  token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

  insert into public.tienda_ordenes (id, numero, token_publico, idempotency_key, nombre, apellido, email, telefono, whatsapp,
      observaciones, privacidad_aceptada_at, moneda, subtotal, descuento_total, venta_neta, itbis_total, total, aporte_total)
    values (new_id, numero, token, p_idempotency_key, v_nombre, v_apellido, v_email, v_tel, v_wa, v_obs, now(), cfg.moneda, 0, 0, 0, 0, 0, 0);

  for rec in
    select v.id as variante_id, v.talla, v.color, v.cantidad as existencias, v.reservada,
           a.id as articulo_id, a.sku, a.nombre, a.estado, a.precio, public.tienda_descuento_vigente(a) as descuento_pct, a.itbis_pct, a.aporte_pct,
           k.nombre as categoria, q.qty,
           a.vendedor_id, vd.activo as vendedor_activo, vd.codigo as vendedor_codigo, vd.nombre_comercial as vendedor_nombre,
           vd.telefono_publico as vendedor_telefono, vd.instrucciones_pago as vendedor_instrucciones
      from (select (i ->> 'variante_id')::uuid as variante_id, sum((i ->> 'cantidad')::integer) as qty
              from jsonb_array_elements(p_items) i group by 1) q
      join public.tienda_variantes v on v.id = q.variante_id
      join public.tienda_articulos a on a.id = v.articulo_id
      left join public.tienda_categorias k on k.id = a.categoria_id
      left join public.tienda_vendedores vd on vd.id = a.vendedor_id
     order by v.id
       for update of v
  loop
    if rec.qty < 1 or rec.qty > 50 then raise exception 'Cantidad no válida para %.', rec.nombre using errcode = '22023'; end if;
    if rec.estado <> 'publicado' or rec.vendedor_id is null or not rec.vendedor_activo then
      raise exception '«%» no está disponible.', rec.nombre using errcode = 'P0001';
    end if;
    if rec.existencias - rec.reservada < rec.qty then
      raise exception 'No hay existencias suficientes de «%».', rec.nombre using errcode = 'P0001';
    end if;

    -- Fórmulas aprobadas (sin cambios desde RC1): por línea, redondeo a 2 decimales.
    l_sub := round(rec.precio * rec.qty, 2);
    l_des := round(l_sub * rec.descuento_pct / 100, 2);
    l_net := l_sub - l_des;
    l_itb := round(l_net * rec.itbis_pct / 100, 2);
    l_apo := round(l_net * rec.aporte_pct / 100, 2);

    select id into v_op from public.tienda_orden_vendedores where orden_id = new_id and vendedor_id = rec.vendedor_id;
    if not found then
      insert into public.tienda_orden_vendedores (orden_id, vendedor_id, referencia, vendedor_codigo, vendedor_nombre, vendedor_telefono, vendedor_instrucciones)
        values (new_id, rec.vendedor_id, numero || '-' || rec.vendedor_codigo, rec.vendedor_codigo, rec.vendedor_nombre, rec.vendedor_telefono, rec.vendedor_instrucciones)
        returning id into v_op;
    end if;

    insert into public.tienda_orden_lineas (orden_id, orden_vendedor_id, vendedor_id, articulo_id, variante_id, sku, nombre, talla, color, categoria, cantidad,
        precio_unitario, descuento_pct, itbis_pct, aporte_pct, subtotal, descuento, venta_neta, itbis, total, aporte)
      values (new_id, v_op, rec.vendedor_id, rec.articulo_id, rec.variante_id, rec.sku, rec.nombre, rec.talla, rec.color, rec.categoria, rec.qty,
        rec.precio, rec.descuento_pct, rec.itbis_pct, rec.aporte_pct, l_sub, l_des, l_net, l_itb, l_net + l_itb, l_apo);

    update public.tienda_variantes set reservada = reservada + rec.qty where id = rec.variante_id;
    sub := sub + l_sub; des := des + l_des; net := net + l_net; itb := itb + l_itb; apo := apo + l_apo;
  end loop;

  if not exists (select 1 from public.tienda_orden_lineas where orden_id = new_id) or
     (select count(*) from public.tienda_orden_lineas where orden_id = new_id) <> (select count(distinct (i ->> 'variante_id')) from jsonb_array_elements(p_items) i) then
    raise exception 'Alguno de los artículos del carrito ya no existe.' using errcode = 'P0001';
  end if;

  tot := net + itb;
  update public.tienda_ordenes set subtotal = sub, descuento_total = des, venta_neta = net, itbis_total = itb, total = tot, aporte_total = apo
   where id = new_id;
  -- Totales de cada operación = suma de SUS líneas (sin doble cómputo: el pedido es la suma de las operaciones).
  update public.tienda_orden_vendedores s set subtotal = x.sub, descuento = x.des, venta_neta = x.net, itbis = x.itb, total = x.tot, aporte = x.apo
    from (select orden_vendedor_id, sum(subtotal) sub, sum(descuento) des, sum(venta_neta) net, sum(itbis) itb, sum(total) tot, sum(aporte) apo
            from public.tienda_orden_lineas where orden_id = new_id group by 1) x
   where s.id = x.orden_vendedor_id;

  insert into public.tienda_notificaciones (orden_id, tipo, destinatario)
    select new_id, 'administracion', lower(r.email) from public.notification_recipients r where r.form = 'store' and r.active and coalesce(r.evento, 'nuevo_pedido') = 'nuevo_pedido'
    on conflict do nothing;
  if v_email is not null then
    insert into public.tienda_notificaciones (orden_id, tipo, destinatario) values (new_id, 'comprador', v_email) on conflict do nothing;
  end if;

  perform public.tienda_auditar('orden.creada', 'tienda_ordenes', new_id::text, jsonb_build_object('numero', numero, 'total', tot,
    'operaciones', (select count(*) from public.tienda_orden_vendedores where orden_id = new_id)));
  return jsonb_build_object('id', new_id, 'numero', numero, 'token', token, 'total', tot, 'moneda', cfg.moneda, 'duplicada', false,
    'operaciones', (select jsonb_agg(jsonb_build_object('referencia', s.referencia, 'vendedor', s.vendedor_nombre, 'total', s.total) order by s.referencia)
                      from public.tienda_orden_vendedores s where s.orden_id = new_id));
end; $function$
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

-- tienda_portal_articulo_guardar
CREATE OR REPLACE FUNCTION public.tienda_portal_articulo_guardar(p_id uuid, p_datos jsonb, p_variantes jsonb, p_imagenes jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v uuid := public.tienda_portal_exigir(); a public.tienda_articulos; k text; nuevo boolean := p_id is null; vend record;
  contenido jsonb := '{}'::jsonb; cambia boolean := false; x jsonb; ids uuid[] := '{}'; n int := 0; cfg record; sku text; vid uuid;
begin
  for k in select jsonb_object_keys(coalesce(p_datos, '{}'::jsonb)) loop
    if k in ('itbis_pct', 'aporte_pct') then raise exception 'El ITBIS y el aporte solidario los fija MCP930.' using errcode = '42501'; end if;
    if k not in ('nombre', 'descripcion', 'categoria_id', 'precio', 'descuento_pct', 'descuento_desde', 'descuento_hasta') then raise exception 'Campo no admitido: %.', k using errcode = '22023'; end if;
  end loop;
  if p_datos ? 'categoria_id' and not exists (select 1 from public.tienda_categorias where id = (p_datos ->> 'categoria_id')::uuid and activa) then
    raise exception 'Elige una categoría activa.' using errcode = '22023';
  end if;
  if p_imagenes is not null and jsonb_array_length(p_imagenes) > 10 then raise exception 'Máximo 10 imágenes por artículo.' using errcode = '22023'; end if;
  select * into vend from public.tienda_vendedores where id = v;
  if nuevo then
    select * into cfg from public.tienda_config limit 1;
    sku := 'C' || substr(vend.codigo, 2) || '-' || to_char(now(), 'YYMMDDHH24MISS') || lpad((floor(random() * 100))::text, 2, '0');
    insert into public.tienda_articulos (sku, nombre, descripcion, categoria_id, precio, descuento_pct, descuento_desde, descuento_hasta, itbis_pct, aporte_pct, usa_variantes, estado, vendedor_id, created_by, creado_por_colaborador)
    values (sku, btrim(p_datos ->> 'nombre'), btrim(p_datos ->> 'descripcion'), (p_datos ->> 'categoria_id')::uuid, (p_datos ->> 'precio')::numeric,
            coalesce((p_datos ->> 'descuento_pct')::numeric, 0), nullif(p_datos ->> 'descuento_desde', '')::date, nullif(p_datos ->> 'descuento_hasta', '')::date, coalesce(cfg.itbis_pct_default, 18), case when vend.aporte_modo = 'general' then vend.aporte_pct end,
            coalesce(jsonb_array_length(p_variantes), 0) > 1 or exists (select 1 from jsonb_array_elements(coalesce(p_variantes, '[]')) e where coalesce(e ->> 'talla', '') <> '' or coalesce(e ->> 'color', '') <> ''),
            'borrador', v, auth.uid(), true)
    returning * into a;
  else
    select * into a from public.tienda_articulos where id = p_id and vendedor_id = v for update;
    if not found then raise exception 'El artículo no existe o no es tuyo.' using errcode = '42501'; end if;
    if a.estado = 'desactivado' then raise exception 'MCP930 desactivó este artículo: contacta con el equipo.' using errcode = '42501'; end if;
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
  return a.id;
end; $function$
;

