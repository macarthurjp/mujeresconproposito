-- Tienda Solidaria (2/3): órdenes, inventario transaccional, pagos manuales y notificaciones.
--
--  * tienda_crear_orden() es la ÚNICA vía para crear órdenes (solo service_role, desde la Edge
--    Function submit-store-order). Recalcula precios y descuentos en el servidor, bloquea las
--    variantes con FOR UPDATE, reserva existencias y es idempotente por clave.
--  * Las órdenes y sus líneas guardan una copia histórica de precios, porcentajes e importes:
--    cambiar un artículo después no altera órdenes anteriores.
--  * Ninguna escritura directa sobre órdenes: todo cambio pasa por una RPC con su permiso y auditoría.

create sequence if not exists public.tienda_orden_seq;

create table if not exists public.tienda_ordenes (
  id uuid primary key default gen_random_uuid(),
  numero text not null unique,
  -- Credencial de descarga del comprador: 64 hex aleatorios; nunca se deriva del número.
  token_publico text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  idempotency_key text not null unique check (char_length(idempotency_key) between 8 and 100),
  nombre text not null check (char_length(btrim(nombre)) between 1 and 80),
  apellido text not null check (char_length(btrim(apellido)) between 1 and 80),
  email text check (email is null or email ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  telefono text not null check (char_length(telefono) between 7 and 24),
  whatsapp boolean not null default false,
  observaciones text check (observaciones is null or char_length(observaciones) <= 1000),
  privacidad_aceptada_at timestamptz not null,
  estado text not null default 'recibida' check (estado in ('recibida', 'en_proceso', 'completada', 'entregada', 'cancelada')),
  estado_pago text not null default 'pendiente' check (estado_pago in ('pendiente', 'pagado', 'reembolsado')),
  moneda text not null,
  subtotal numeric(12,2) not null check (subtotal >= 0),
  descuento_total numeric(12,2) not null check (descuento_total >= 0),
  venta_neta numeric(12,2) not null check (venta_neta >= 0),
  itbis_total numeric(12,2) not null check (itbis_total >= 0),
  total numeric(12,2) not null check (total >= 0),
  aporte_total numeric(12,2) not null check (aporte_total >= 0),
  pago_confirmado_at timestamptz,
  pago_confirmado_por uuid,
  pago_referencia text check (pago_referencia is null or char_length(pago_referencia) <= 300),
  reembolsado_at timestamptz,
  reembolsado_por uuid,
  reembolso_nota text check (reembolso_nota is null or char_length(reembolso_nota) <= 500),
  entregada_at timestamptz,
  entregada_por uuid,
  cancelada_at timestamptz,
  cancelada_por uuid,
  cancelacion_motivo text check (cancelacion_motivo is null or char_length(cancelacion_motivo) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Reglas de negocio también en la base: sin pago confirmado no hay completada ni entregada.
  constraint tienda_orden_pago_requerido check (estado not in ('completada', 'entregada') or estado_pago = 'pagado'),
  constraint tienda_orden_reembolso_cancelada check (estado_pago <> 'reembolsado' or estado = 'cancelada')
);
create index if not exists tienda_ordenes_created_idx on public.tienda_ordenes (created_at desc);
create index if not exists tienda_ordenes_estado_idx on public.tienda_ordenes (estado, estado_pago);
create index if not exists tienda_ordenes_telefono_idx on public.tienda_ordenes (telefono, created_at);

create table if not exists public.tienda_orden_lineas (
  id uuid primary key default gen_random_uuid(),
  orden_id uuid not null references public.tienda_ordenes(id) on delete cascade,
  articulo_id uuid not null references public.tienda_articulos(id) on delete restrict,
  variante_id uuid not null references public.tienda_variantes(id) on delete restrict,
  sku text not null,
  nombre text not null,
  talla text not null default '',
  color text not null default '',
  categoria text,
  cantidad integer not null check (cantidad > 0),
  precio_unitario numeric(12,2) not null,
  descuento_pct numeric(5,2) not null,
  itbis_pct numeric(5,2) not null,
  aporte_pct numeric(5,2) not null,
  subtotal numeric(12,2) not null,
  descuento numeric(12,2) not null,
  venta_neta numeric(12,2) not null,
  itbis numeric(12,2) not null,
  total numeric(12,2) not null,
  aporte numeric(12,2) not null
);
create index if not exists tienda_orden_lineas_orden_idx on public.tienda_orden_lineas (orden_id);
create index if not exists tienda_orden_lineas_articulo_idx on public.tienda_orden_lineas (articulo_id);

-- Liquidación de aportes (las RPC de liquidación están en la migración 3).
create table if not exists public.tienda_liquidaciones (
  id uuid primary key default gen_random_uuid(),
  fecha_entrega date not null,
  importe_total numeric(12,2) not null check (importe_total > 0),
  referencia text check (referencia is null or char_length(referencia) <= 300),
  created_by uuid,
  created_at timestamptz not null default now()
);
create table if not exists public.tienda_liquidacion_ordenes (
  liquidacion_id uuid not null references public.tienda_liquidaciones(id) on delete restrict,
  orden_id uuid not null unique references public.tienda_ordenes(id) on delete restrict,  -- una venta, una sola liquidación
  importe_aporte numeric(12,2) not null check (importe_aporte >= 0),
  primary key (liquidacion_id, orden_id)
);
create table if not exists public.tienda_ajustes (
  id uuid primary key default gen_random_uuid(),
  orden_id uuid not null references public.tienda_ordenes(id) on delete restrict,
  liquidacion_id uuid references public.tienda_liquidaciones(id) on delete restrict,
  importe numeric(12,2) not null,   -- negativo: aporte ya entregado que debe devolverse/compensarse
  motivo text not null,
  created_by uuid,
  created_at timestamptz not null default now()
);

create table if not exists public.tienda_notificaciones (
  id uuid primary key default gen_random_uuid(),
  orden_id uuid not null references public.tienda_ordenes(id) on delete cascade,
  tipo text not null check (tipo in ('administracion', 'comprador')),
  destinatario text not null,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'enviando', 'enviada', 'fallida')),
  intentos integer not null default 0,
  ultimo_error text,
  enviada_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists tienda_notificaciones_unica_idx on public.tienda_notificaciones (orden_id, tipo, lower(destinatario));

-- RLS: lectura con permiso; ninguna escritura directa desde clientes. ----------------------------------
alter table public.tienda_ordenes enable row level security;
alter table public.tienda_orden_lineas enable row level security;
alter table public.tienda_liquidaciones enable row level security;
alter table public.tienda_liquidacion_ordenes enable row level security;
alter table public.tienda_ajustes enable row level security;
alter table public.tienda_notificaciones enable row level security;

revoke all on public.tienda_ordenes, public.tienda_orden_lineas, public.tienda_liquidaciones,
  public.tienda_liquidacion_ordenes, public.tienda_ajustes, public.tienda_notificaciones from anon, authenticated;
revoke all on sequence public.tienda_orden_seq from anon, authenticated;

-- El administrador nunca recibe el token público ni la clave de idempotencia.
grant select (id, numero, nombre, apellido, email, telefono, whatsapp, observaciones, privacidad_aceptada_at, estado, estado_pago,
              moneda, subtotal, descuento_total, venta_neta, itbis_total, total, aporte_total, pago_confirmado_at, pago_confirmado_por,
              pago_referencia, reembolsado_at, reembolsado_por, reembolso_nota, entregada_at, entregada_por, cancelada_at,
              cancelada_por, cancelacion_motivo, created_at, updated_at) on public.tienda_ordenes to authenticated;
grant select on public.tienda_orden_lineas, public.tienda_notificaciones to authenticated;
grant select on public.tienda_liquidaciones, public.tienda_liquidacion_ordenes, public.tienda_ajustes to authenticated;

drop policy if exists "store orders read" on public.tienda_ordenes;
create policy "store orders read" on public.tienda_ordenes for select to authenticated
  using (public.has_admin_module_permission('store_orders', 'view'));
drop policy if exists "store order lines read" on public.tienda_orden_lineas;
create policy "store order lines read" on public.tienda_orden_lineas for select to authenticated
  using (public.has_admin_module_permission('store_orders', 'view'));
drop policy if exists "store notifications read" on public.tienda_notificaciones;
create policy "store notifications read" on public.tienda_notificaciones for select to authenticated
  using (public.has_admin_module_permission('store_orders', 'view'));
drop policy if exists "store settlements read" on public.tienda_liquidaciones;
create policy "store settlements read" on public.tienda_liquidaciones for select to authenticated
  using (public.has_admin_module_permission('store_finance', 'view'));
drop policy if exists "store settlement orders read" on public.tienda_liquidacion_ordenes;
create policy "store settlement orders read" on public.tienda_liquidacion_ordenes for select to authenticated
  using (public.has_admin_module_permission('store_finance', 'view'));
drop policy if exists "store adjustments read" on public.tienda_ajustes;
create policy "store adjustments read" on public.tienda_ajustes for select to authenticated
  using (public.has_admin_module_permission('store_finance', 'view'));

-- 1. Crear orden --------------------------------------------------------------------------------
create or replace function public.tienda_crear_orden(p_idempotency_key text, p_comprador jsonb, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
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
  sub numeric(12,2) := 0; des numeric(12,2) := 0; net numeric(12,2) := 0; itb numeric(12,2) := 0; tot numeric(12,2) := 0; apo numeric(12,2) := 0;
  l_sub numeric(12,2); l_des numeric(12,2); l_net numeric(12,2); l_itb numeric(12,2); l_apo numeric(12,2);
  n_items integer;
begin
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 100 then
    raise exception 'Solicitud inválida.' using errcode = '22023';
  end if;
  -- Serializa reintentos simultáneos con la misma clave.
  perform pg_advisory_xact_lock(hashtextextended('tienda_orden:' || p_idempotency_key, 0));
  select * into existing from public.tienda_ordenes where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object('id', existing.id, 'numero', existing.numero, 'token', existing.token_publico,
                              'total', existing.total, 'moneda', existing.moneda, 'duplicada', true);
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

  -- Freno básico a órdenes abusivas desde un mismo teléfono.
  -- Se compara por dígitos: «+1 809 555 0100», «+18095550100» y «1-809-555-0100» son el mismo número.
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

  -- Una línea por variante (se suman duplicados) y bloqueo en orden estable para evitar interbloqueos.
  for rec in
    select v.id as variante_id, v.talla, v.color, v.cantidad as existencias, v.reservada,
           a.id as articulo_id, a.sku, a.nombre, a.estado, a.precio, a.descuento_pct, a.itbis_pct, a.aporte_pct,
           k.nombre as categoria, q.qty
      from (select (i ->> 'variante_id')::uuid as variante_id, sum((i ->> 'cantidad')::integer) as qty
              from jsonb_array_elements(p_items) i group by 1) q
      join public.tienda_variantes v on v.id = q.variante_id
      join public.tienda_articulos a on a.id = v.articulo_id
      left join public.tienda_categorias k on k.id = a.categoria_id
     order by v.id
       for update of v
  loop
    if rec.qty < 1 or rec.qty > 50 then raise exception 'Cantidad no válida para %.', rec.nombre using errcode = '22023'; end if;
    if rec.estado <> 'publicado' then raise exception '«%» no está disponible.', rec.nombre using errcode = 'P0001'; end if;
    if rec.existencias - rec.reservada < rec.qty then
      raise exception 'No hay existencias suficientes de «%».', rec.nombre using errcode = 'P0001';
    end if;

    l_sub := round(rec.precio * rec.qty, 2);
    l_des := round(l_sub * rec.descuento_pct / 100, 2);
    l_net := l_sub - l_des;
    l_itb := round(l_net * rec.itbis_pct / 100, 2);
    l_apo := round(l_net * rec.aporte_pct / 100, 2);

    insert into public.tienda_orden_lineas (orden_id, articulo_id, variante_id, sku, nombre, talla, color, categoria, cantidad,
        precio_unitario, descuento_pct, itbis_pct, aporte_pct, subtotal, descuento, venta_neta, itbis, total, aporte)
      values (new_id, rec.articulo_id, rec.variante_id, rec.sku, rec.nombre, rec.talla, rec.color, rec.categoria, rec.qty,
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

  -- Notificaciones pendientes (la Edge Function las envía y registra el resultado).
  insert into public.tienda_notificaciones (orden_id, tipo, destinatario)
    select new_id, 'administracion', lower(r.email) from public.notification_recipients r where r.form = 'store' and r.active
    on conflict do nothing;
  if v_email is not null then
    insert into public.tienda_notificaciones (orden_id, tipo, destinatario) values (new_id, 'comprador', v_email) on conflict do nothing;
  end if;

  perform public.tienda_auditar('orden.creada', 'tienda_ordenes', new_id::text, jsonb_build_object('numero', numero, 'total', tot));
  return jsonb_build_object('id', new_id, 'numero', numero, 'token', token, 'total', tot, 'moneda', cfg.moneda, 'duplicada', false);
end; $$;
revoke all on function public.tienda_crear_orden(text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.tienda_crear_orden(text, jsonb, jsonb) to service_role;

-- 2. Consulta de una orden por su dueño (sin cuenta) o por administración ---------------------------------
-- El comprador necesita número Y token; el token es aleatorio de 256 bits. No devuelve aportes.
create or replace function public.tienda_orden_publica(p_numero text, p_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'numero', o.numero, 'fecha', o.created_at, 'estado', o.estado, 'estado_pago', o.estado_pago, 'moneda', o.moneda,
    'comprador', jsonb_build_object('nombre', o.nombre, 'apellido', o.apellido, 'email', o.email, 'telefono', o.telefono, 'whatsapp', o.whatsapp),
    'observaciones', o.observaciones,
    'subtotal', o.subtotal, 'descuento_total', o.descuento_total, 'itbis_total', o.itbis_total, 'total', o.total,
    'lineas', coalesce((select jsonb_agg(jsonb_build_object('nombre', l.nombre, 'sku', l.sku, 'talla', l.talla, 'color', l.color, 'cantidad', l.cantidad,
        'precio_unitario', l.precio_unitario, 'descuento_pct', l.descuento_pct, 'descuento', l.descuento, 'itbis_pct', l.itbis_pct, 'itbis', l.itbis,
        'total', l.total) order by l.nombre, l.talla, l.color) from public.tienda_orden_lineas l where l.orden_id = o.id), '[]'::jsonb))
  from public.tienda_ordenes o
  where o.numero = p_numero and p_token is not null and char_length(p_token) = 64 and o.token_publico = p_token;
$$;
revoke all on function public.tienda_orden_publica(text, text) from public;
grant execute on function public.tienda_orden_publica(text, text) to anon, authenticated;

create or replace function public.tienda_orden_admin(p_orden uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if not public.has_admin_module_permission('store_orders', 'view') then
    raise exception 'No tienes permiso para consultar órdenes.' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'id', o.id, 'numero', o.numero, 'fecha', o.created_at, 'estado', o.estado, 'estado_pago', o.estado_pago, 'moneda', o.moneda,
    'comprador', jsonb_build_object('nombre', o.nombre, 'apellido', o.apellido, 'email', o.email, 'telefono', o.telefono, 'whatsapp', o.whatsapp),
    'observaciones', o.observaciones, 'subtotal', o.subtotal, 'descuento_total', o.descuento_total, 'itbis_total', o.itbis_total,
    'total', o.total, 'aporte_total', o.aporte_total,
    'lineas', coalesce((select jsonb_agg(to_jsonb(l) - 'orden_id' order by l.nombre, l.talla, l.color) from public.tienda_orden_lineas l where l.orden_id = o.id), '[]'::jsonb))
    into result from public.tienda_ordenes o where o.id = p_orden;
  return result;
end; $$;
revoke all on function public.tienda_orden_admin(uuid) from public, anon;
grant execute on function public.tienda_orden_admin(uuid) to authenticated;

-- 3. Flujo administrativo de la orden --------------------------------------------------------------------
create or replace function public.tienda_exigir(p_accion text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_admin_module_permission('store_orders', p_accion) then
    raise exception 'No tienes permiso para esta acción.' using errcode = '42501';
  end if;
end; $$;
revoke all on function public.tienda_exigir(text) from public, anon;
grant execute on function public.tienda_exigir(text) to authenticated;

create or replace function public.tienda_cambiar_estado(p_orden uuid, p_estado text)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.tienda_ordenes%rowtype;
begin
  perform public.tienda_exigir('status');
  select * into o from public.tienda_ordenes where id = p_orden for update;
  if not found then raise exception 'La orden no existe.'; end if;
  if p_estado = 'en_proceso' then
    if o.estado <> 'recibida' then raise exception 'Solo una orden recibida puede pasar a en proceso.'; end if;
  elsif p_estado = 'completada' then
    if o.estado not in ('recibida', 'en_proceso') then raise exception 'La orden no puede completarse desde su estado actual.'; end if;
    if o.estado_pago <> 'pagado' then raise exception 'No se puede completar una orden sin el pago confirmado.'; end if;
  else
    raise exception 'Estado no permitido en esta acción.';
  end if;
  update public.tienda_ordenes set estado = p_estado, updated_at = now() where id = p_orden;
  perform public.tienda_auditar('orden.estado', 'tienda_ordenes', p_orden::text, jsonb_build_object('de', o.estado, 'a', p_estado));
end; $$;
revoke all on function public.tienda_cambiar_estado(uuid, text) from public, anon;
grant execute on function public.tienda_cambiar_estado(uuid, text) to authenticated;

-- Confirmar pago: consolida la salida de inventario (existencias y reserva bajan juntas).
create or replace function public.tienda_confirmar_pago(p_orden uuid, p_referencia text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.tienda_ordenes%rowtype; l record;
begin
  perform public.tienda_exigir('confirm_payment');
  select * into o from public.tienda_ordenes where id = p_orden for update;
  if not found then raise exception 'La orden no existe.'; end if;
  if o.estado = 'cancelada' then raise exception 'La orden está cancelada.'; end if;
  if o.estado_pago <> 'pendiente' then raise exception 'El pago de esta orden ya fue gestionado.'; end if;
  for l in select variante_id, cantidad from public.tienda_orden_lineas where orden_id = p_orden order by variante_id loop
    update public.tienda_variantes set cantidad = cantidad - l.cantidad, reservada = reservada - l.cantidad where id = l.variante_id;
  end loop;
  update public.tienda_ordenes
     set estado_pago = 'pagado', pago_confirmado_at = now(), pago_confirmado_por = auth.uid(),
         pago_referencia = nullif(left(btrim(coalesce(p_referencia, '')), 300), ''), updated_at = now()
   where id = p_orden;
  perform public.tienda_auditar('orden.pago_confirmado', 'tienda_ordenes', p_orden::text, jsonb_build_object('numero', o.numero, 'total', o.total, 'referencia', p_referencia));
end; $$;
revoke all on function public.tienda_confirmar_pago(uuid, text) from public, anon;
grant execute on function public.tienda_confirmar_pago(uuid, text) to authenticated;

-- Cancelar una orden NO pagada: libera lo reservado. Las pagadas exigen gestionar el reembolso.
create or replace function public.tienda_cancelar_orden(p_orden uuid, p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.tienda_ordenes%rowtype; l record;
begin
  perform public.tienda_exigir('cancel');
  select * into o from public.tienda_ordenes where id = p_orden for update;
  if not found then raise exception 'La orden no existe.'; end if;
  if o.estado = 'cancelada' then raise exception 'La orden ya está cancelada.'; end if;
  if o.estado_pago = 'pagado' then
    raise exception 'La orden está pagada: gestiona primero el reembolso antes de cancelarla.';
  end if;
  for l in select variante_id, cantidad from public.tienda_orden_lineas where orden_id = p_orden order by variante_id loop
    update public.tienda_variantes set reservada = reservada - l.cantidad where id = l.variante_id;
  end loop;
  update public.tienda_ordenes
     set estado = 'cancelada', cancelada_at = now(), cancelada_por = auth.uid(),
         cancelacion_motivo = nullif(left(btrim(coalesce(p_motivo, '')), 500), ''), updated_at = now()
   where id = p_orden;
  perform public.tienda_auditar('orden.cancelada', 'tienda_ordenes', p_orden::text, jsonb_build_object('numero', o.numero, 'motivo', p_motivo));
end; $$;
revoke all on function public.tienda_cancelar_orden(uuid, text) from public, anon;
grant execute on function public.tienda_cancelar_orden(uuid, text) to authenticated;

-- Reembolso de una orden pagada: cancela la orden, anula su aporte y, si ya se había entregado
-- el aporte, deja un ajuste visible (nunca se reescribe la liquidación).
create or replace function public.tienda_reembolsar_orden(p_orden uuid, p_nota text, p_reponer_inventario boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.tienda_ordenes%rowtype; l record; liq public.tienda_liquidacion_ordenes%rowtype;
begin
  perform public.tienda_exigir('cancel');
  perform public.tienda_exigir('confirm_payment');
  select * into o from public.tienda_ordenes where id = p_orden for update;
  if not found then raise exception 'La orden no existe.'; end if;
  if o.estado_pago <> 'pagado' then raise exception 'Solo se reembolsan órdenes pagadas.'; end if;
  if coalesce(btrim(p_nota), '') = '' then raise exception 'Indica la referencia u observación del reembolso.'; end if;
  if p_reponer_inventario then
    for l in select variante_id, cantidad from public.tienda_orden_lineas where orden_id = p_orden order by variante_id loop
      update public.tienda_variantes set cantidad = cantidad + l.cantidad where id = l.variante_id;
    end loop;
  end if;
  update public.tienda_ordenes
     set estado_pago = 'reembolsado', estado = 'cancelada', reembolsado_at = now(), reembolsado_por = auth.uid(),
         reembolso_nota = left(btrim(p_nota), 500), cancelada_at = now(), cancelada_por = auth.uid(),
         cancelacion_motivo = 'Reembolso', updated_at = now()
   where id = p_orden;
  select * into liq from public.tienda_liquidacion_ordenes where orden_id = p_orden;
  if found then
    insert into public.tienda_ajustes (orden_id, liquidacion_id, importe, motivo, created_by)
      values (p_orden, liq.liquidacion_id, -liq.importe_aporte, 'Reembolso de una orden con aporte ya entregado: ' || left(btrim(p_nota), 200), auth.uid());
  end if;
  perform public.tienda_auditar('orden.reembolsada', 'tienda_ordenes', p_orden::text,
    jsonb_build_object('numero', o.numero, 'total', o.total, 'reponer_inventario', p_reponer_inventario, 'aporte_ya_entregado', liq.orden_id is not null));
end; $$;
revoke all on function public.tienda_reembolsar_orden(uuid, text, boolean) from public, anon;
grant execute on function public.tienda_reembolsar_orden(uuid, text, boolean) to authenticated;

create or replace function public.tienda_entregar_orden(p_orden uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.tienda_ordenes%rowtype;
begin
  perform public.tienda_exigir('deliver');
  select * into o from public.tienda_ordenes where id = p_orden for update;
  if not found then raise exception 'La orden no existe.'; end if;
  if o.estado_pago <> 'pagado' then raise exception 'No se puede entregar una orden sin el pago confirmado.'; end if;
  if o.estado not in ('en_proceso', 'completada', 'recibida') then raise exception 'La orden no puede entregarse desde su estado actual.'; end if;
  update public.tienda_ordenes set estado = 'entregada', entregada_at = now(), entregada_por = auth.uid(), updated_at = now() where id = p_orden;
  perform public.tienda_auditar('orden.entregada', 'tienda_ordenes', p_orden::text, jsonb_build_object('numero', o.numero));
end; $$;
revoke all on function public.tienda_entregar_orden(uuid) from public, anon;
grant execute on function public.tienda_entregar_orden(uuid) to authenticated;

-- 4. Notificaciones: reintento desde administración y registro de resultados (Edge Function) ---------
create or replace function public.tienda_reintentar_notificaciones(p_orden uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  perform public.tienda_exigir('status');
  update public.tienda_notificaciones set estado = 'pendiente', updated_at = now() where orden_id = p_orden and estado = 'fallida';
  get diagnostics n = row_count;
  return n;
end; $$;
revoke all on function public.tienda_reintentar_notificaciones(uuid) from public, anon;
grant execute on function public.tienda_reintentar_notificaciones(uuid) to authenticated;

create or replace function public.tienda_notificaciones_por_enviar(p_orden uuid)
returns table (id uuid, tipo text, destinatario text) language sql volatile security definer set search_path = '' as $$
  -- Reclama las notificaciones de forma atómica: dos invocaciones simultáneas (envío inicial y reintento manual)
  -- nunca reciben la misma fila, así no se duplican los correos. Un reclamo abandonado (función caída) se recupera a los 10 min.
  update public.tienda_notificaciones n
     set estado = 'enviando', updated_at = now()
   where n.id in (select c.id from public.tienda_notificaciones c
                   where c.orden_id = p_orden and c.intentos < 5
                     and (c.estado = 'pendiente' or (c.estado = 'enviando' and c.updated_at < now() - interval '10 minutes'))
                   order by c.created_at for update skip locked)
  returning n.id, n.tipo, n.destinatario;
$$;
revoke all on function public.tienda_notificaciones_por_enviar(uuid) from public, anon, authenticated;
grant execute on function public.tienda_notificaciones_por_enviar(uuid) to service_role;

create or replace function public.tienda_notificacion_resultado(p_id uuid, p_ok boolean, p_error text default null)
returns void language sql security definer set search_path = '' as $$
  update public.tienda_notificaciones
     set estado = case when p_ok then 'enviada' else 'fallida' end, intentos = intentos + 1,
         ultimo_error = case when p_ok then null else left(p_error, 500) end,
         enviada_at = case when p_ok then now() else enviada_at end, updated_at = now()
   where id = p_id and estado <> 'enviada';
$$;
revoke all on function public.tienda_notificacion_resultado(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.tienda_notificacion_resultado(uuid, boolean, text) to service_role;
