-- Tienda Solidaria · RC6 (2/3): pedidos multivendedor con operaciones independientes por vendedor (DR-44, DR-45, DR-47).
-- Migración INCREMENTAL: no modifica migraciones anteriores. Rollback: supabase/rollbacks/20261205110000_tienda_rc6_operaciones.down.sql
--
--  * Un carrito → UN pedido principal (tienda_ordenes, número MCP-AAAA-NNNNNN) → una OPERACIÓN por vendedor
--    (tienda_orden_vendedores, referencia MCP-AAAA-NNNNNN-V0001). Cada línea pertenece a una sola operación.
--  * Pago, preparación, entrega, cancelación, expiración y reembolso se gestionan POR OPERACIÓN. El estado del pedido principal
--    se DERIVA de sus operaciones (tienda_derivar_orden); nunca se edita a mano.
--  * Las fórmulas financieras NO cambian (mismo bloque que RC1-RC5, por línea, redondeo a 2 decimales).
--  * La creación sigue siendo atómica: si una línea no puede reservarse, no se crea nada (ni pedido ni operaciones).
--  * Pedidos anteriores a RC6: una operación «legado» por pedido, SIN vendedor (no se inventa). Puede clasificarse después
--    con motivo (tienda_clasificar_operacion). Las RPC de RC5 que actúan sobre el pedido se mantienen como envoltorios.

-- 1. Operaciones por vendedor ----------------------------------------------------------------------------
create table if not exists public.tienda_orden_vendedores (
  id uuid primary key default gen_random_uuid(),
  orden_id uuid not null references public.tienda_ordenes(id) on delete restrict,
  vendedor_id uuid references public.tienda_vendedores(id) on delete restrict,
  legado boolean not null default false,
  referencia text not null unique,
  -- Copia histórica de lo que vio el comprador (cambios posteriores del vendedor no la alteran).
  vendedor_codigo text,
  vendedor_nombre text,
  vendedor_telefono text,
  vendedor_instrucciones text,
  estado text not null default 'recibida' check (estado in ('recibida', 'en_proceso', 'completada', 'entregada', 'cancelada', 'expirada')),
  estado_pago text not null default 'pendiente' check (estado_pago in ('pendiente', 'pagado', 'reembolsado_parcial', 'reembolsado')),
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  descuento numeric(12,2) not null default 0 check (descuento >= 0),
  venta_neta numeric(12,2) not null default 0 check (venta_neta >= 0),
  itbis numeric(12,2) not null default 0 check (itbis >= 0),
  total numeric(12,2) not null default 0 check (total >= 0),
  aporte numeric(12,2) not null default 0 check (aporte >= 0),
  pago_confirmado_at timestamptz,
  pago_confirmado_por uuid,
  pago_referencia text check (pago_referencia is null or char_length(pago_referencia) <= 300),
  entregada_at timestamptz,
  entregada_por uuid,
  cancelada_at timestamptz,
  cancelada_por uuid,
  cancelacion_motivo text check (cancelacion_motivo is null or char_length(cancelacion_motivo) <= 500),
  expirada_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tienda_op_vendedor_requerido check (vendedor_id is not null or legado),
  constraint tienda_op_pago_requerido check (estado not in ('completada', 'entregada') or estado_pago <> 'pendiente'),
  constraint tienda_op_expirada_sin_pago check (estado <> 'expirada' or (estado_pago = 'pendiente' and expirada_at is not null)),
  constraint tienda_op_cancelada check (estado <> 'cancelada' or estado_pago in ('pendiente', 'reembolsado')),
  unique (orden_id, vendedor_id)
);
create index if not exists tienda_op_orden_idx on public.tienda_orden_vendedores (orden_id);
create index if not exists tienda_op_vendedor_idx on public.tienda_orden_vendedores (vendedor_id, estado, estado_pago);
create index if not exists tienda_op_pendientes_idx on public.tienda_orden_vendedores (orden_id)
  where estado in ('recibida', 'en_proceso') and estado_pago = 'pendiente';

-- 2. Líneas: operación, vendedor (copia) y acumulados de reembolso ------------------------------------------
alter table public.tienda_orden_lineas
  add column if not exists orden_vendedor_id uuid references public.tienda_orden_vendedores(id) on delete restrict,
  add column if not exists vendedor_id uuid,
  add column if not exists cantidad_reembolsada integer not null default 0,
  add column if not exists cantidad_repuesta integer not null default 0,
  add column if not exists reemb_subtotal numeric(12,2) not null default 0,
  add column if not exists reemb_descuento numeric(12,2) not null default 0,
  add column if not exists reemb_neta numeric(12,2) not null default 0,
  add column if not exists reemb_itbis numeric(12,2) not null default 0,
  add column if not exists reemb_total numeric(12,2) not null default 0,
  add column if not exists reemb_aporte numeric(12,2) not null default 0,
  add column if not exists reemb_aporte_liquidado numeric(12,2) not null default 0;
-- Ningún reembolso puede superar lo vendido (también frente a errores de programación: lo garantiza la base de datos).
alter table public.tienda_orden_lineas drop constraint if exists tienda_linea_reembolso_limites;
alter table public.tienda_orden_lineas add constraint tienda_linea_reembolso_limites check (
  cantidad_reembolsada between 0 and cantidad and cantidad_repuesta between 0 and cantidad_reembolsada
  and reemb_subtotal between 0 and subtotal and reemb_descuento between 0 and descuento and reemb_neta between 0 and venta_neta
  and reemb_itbis between 0 and itbis and reemb_total between 0 and total and reemb_aporte between 0 and aporte
  and reemb_aporte_liquidado between 0 and reemb_aporte);
create index if not exists tienda_lineas_operacion_idx on public.tienda_orden_lineas (orden_vendedor_id);

-- 3. Pedido principal: estados derivados ---------------------------------------------------------------------
-- «parcial» = unas operaciones pagadas y otras pendientes; «reembolsado_parcial» = algún reembolso sin serlo todo.
alter table public.tienda_ordenes drop constraint if exists tienda_ordenes_estado_pago_check;
alter table public.tienda_ordenes add constraint tienda_ordenes_estado_pago_check
  check (estado_pago in ('pendiente', 'parcial', 'pagado', 'reembolsado_parcial', 'reembolsado'));
alter table public.tienda_ordenes drop constraint if exists tienda_orden_pago_requerido;
alter table public.tienda_ordenes add constraint tienda_orden_pago_requerido check (estado not in ('completada', 'entregada') or estado_pago <> 'pendiente');
-- RC5 exigía «reembolsado ⇒ cancelada». En RC6 un pedido ENTREGADO puede reembolsarse (devolución) sin dejar de constar entregado.
alter table public.tienda_ordenes drop constraint if exists tienda_orden_reembolso_cancelada;
alter table public.tienda_ordenes add constraint tienda_orden_reembolso_estado check (estado_pago <> 'reembolsado' or estado in ('cancelada', 'entregada', 'completada'));

-- 4. Migración de pedidos anteriores: una operación «legado» por pedido, sin vendedor (no se inventa). -------------
insert into public.tienda_orden_vendedores (orden_id, vendedor_id, legado, referencia, estado, estado_pago, subtotal, descuento, venta_neta,
    itbis, total, aporte, pago_confirmado_at, pago_confirmado_por, pago_referencia, entregada_at, entregada_por, cancelada_at, cancelada_por,
    cancelacion_motivo, expirada_at, created_at, updated_at)
  select o.id, null, true, o.numero || '-SV', o.estado, o.estado_pago, o.subtotal, o.descuento_total, o.venta_neta, o.itbis_total, o.total,
         o.aporte_total, o.pago_confirmado_at, o.pago_confirmado_por, o.pago_referencia, o.entregada_at, o.entregada_por, o.cancelada_at,
         o.cancelada_por, o.cancelacion_motivo, o.expirada_at, o.created_at, o.updated_at
    from public.tienda_ordenes o
   where not exists (select 1 from public.tienda_orden_vendedores s where s.orden_id = o.id);
update public.tienda_orden_lineas l set orden_vendedor_id = s.id
  from public.tienda_orden_vendedores s where s.orden_id = l.orden_id and l.orden_vendedor_id is null;
-- Reembolsos de RC5 (siempre totales): se reflejan en los acumulados de la línea; si la orden estaba liquidada, la parte del aporte
-- reembolsada consta como «liquidada» (el ajuste negativo de RC5 se conserva en tienda_ajustes, sin cambios).
update public.tienda_orden_lineas l set cantidad_reembolsada = l.cantidad, reemb_subtotal = l.subtotal, reemb_descuento = l.descuento,
       reemb_neta = l.venta_neta, reemb_itbis = l.itbis, reemb_total = l.total, reemb_aporte = l.aporte,
       reemb_aporte_liquidado = case when exists (select 1 from public.tienda_liquidacion_ordenes lo where lo.orden_id = l.orden_id) then l.aporte else 0 end
  from public.tienda_ordenes o
 where o.id = l.orden_id and o.estado_pago = 'reembolsado' and l.reemb_total = 0;
alter table public.tienda_orden_lineas alter column orden_vendedor_id set not null;

alter table public.tienda_orden_vendedores enable row level security;
revoke all on public.tienda_orden_vendedores from anon, authenticated;
grant select on public.tienda_orden_vendedores to authenticated;
drop policy if exists "store operations read" on public.tienda_orden_vendedores;
create policy "store operations read" on public.tienda_orden_vendedores for select to authenticated
  using (public.has_admin_module_permission('store_orders', 'view') or public.has_admin_module_permission('store_finance', 'view')
         or public.has_admin_module_permission('store_finance', 'contributions'));

-- 5. Derivación del estado del pedido principal ------------------------------------------------------------------
-- Estado: todas expiradas → expirada; ninguna activa → cancelada; todas las activas entregadas → entregada; todas
-- completadas/entregadas → completada; alguna en curso → en_proceso; si no → recibida.
-- Pago (sin contar expiradas ni canceladas sin pagar): todas reembolsadas → reembolsado; algún reembolso → reembolsado_parcial;
-- todas pagadas → pagado; alguna pagada → parcial; si no → pendiente.
create or replace function public.tienda_derivar_orden(p_orden uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  n integer; n_exp integer; n_act integer; n_ent integer; n_comp integer; n_proc integer;
  n_rel integer; n_reemb integer; n_reemb_alg integer; n_pag integer; v_estado text; v_pago text;
begin
  select count(*),
         count(*) filter (where estado = 'expirada'),
         count(*) filter (where estado not in ('cancelada', 'expirada')),
         count(*) filter (where estado = 'entregada'),
         count(*) filter (where estado in ('completada', 'entregada')),
         count(*) filter (where estado in ('en_proceso', 'completada', 'entregada')),
         count(*) filter (where not (estado = 'expirada' or (estado = 'cancelada' and estado_pago = 'pendiente'))),
         count(*) filter (where not (estado = 'expirada' or (estado = 'cancelada' and estado_pago = 'pendiente')) and estado_pago = 'reembolsado'),
         count(*) filter (where not (estado = 'expirada' or (estado = 'cancelada' and estado_pago = 'pendiente')) and estado_pago in ('reembolsado', 'reembolsado_parcial')),
         count(*) filter (where not (estado = 'expirada' or (estado = 'cancelada' and estado_pago = 'pendiente')) and estado_pago <> 'pendiente')
    into n, n_exp, n_act, n_ent, n_comp, n_proc, n_rel, n_reemb, n_reemb_alg, n_pag
    from public.tienda_orden_vendedores where orden_id = p_orden;
  if n = 0 then return; end if;
  v_estado := case when n_exp = n then 'expirada' when n_act = 0 then 'cancelada' when n_ent = n_act then 'entregada'
                   when n_comp = n_act then 'completada' when n_proc > 0 then 'en_proceso' else 'recibida' end;
  v_pago := case when n_rel = 0 then 'pendiente' when n_reemb = n_rel then 'reembolsado' when n_reemb_alg > 0 then 'reembolsado_parcial'
                 when n_pag = n_rel then 'pagado' when n_pag > 0 then 'parcial' else 'pendiente' end;
  update public.tienda_ordenes o set
    estado = v_estado, estado_pago = v_pago,
    pago_confirmado_at = coalesce(o.pago_confirmado_at, (select min(s.pago_confirmado_at) from public.tienda_orden_vendedores s where s.orden_id = p_orden)),
    -- Compatibilidad RC5: referencia y autor del PRIMER pago confirmado del pedido (el detalle está en cada operación).
    pago_confirmado_por = coalesce(o.pago_confirmado_por, (select s.pago_confirmado_por from public.tienda_orden_vendedores s
                                     where s.orden_id = p_orden and s.pago_confirmado_at is not null order by s.pago_confirmado_at, s.referencia limit 1)),
    pago_referencia = coalesce(o.pago_referencia, (select s.pago_referencia from public.tienda_orden_vendedores s
                                     where s.orden_id = p_orden and s.pago_confirmado_at is not null order by s.pago_confirmado_at, s.referencia limit 1)),
    entregada_at = case when v_estado = 'entregada' then coalesce(o.entregada_at, (select max(s.entregada_at) from public.tienda_orden_vendedores s where s.orden_id = p_orden)) else o.entregada_at end,
    expirada_at = case when v_estado = 'expirada' then coalesce(o.expirada_at, now()) else o.expirada_at end,
    cancelada_at = case when v_estado = 'cancelada' then coalesce(o.cancelada_at, now()) else o.cancelada_at end,
    reembolsado_at = case when v_pago = 'reembolsado' then coalesce(o.reembolsado_at, now()) else o.reembolsado_at end,
    updated_at = now()
  where o.id = p_orden;
end; $$;
revoke all on function public.tienda_derivar_orden(uuid) from public, anon, authenticated;

-- Bloqueo coherente: primero el pedido, después la operación (mismo orden que la expiración → sin interbloqueos).
create or replace function public.tienda_bloquear_operacion(p_operacion uuid)
returns public.tienda_orden_vendedores language plpgsql security definer set search_path = '' as $$
declare v_orden uuid; s public.tienda_orden_vendedores%rowtype;
begin
  select orden_id into v_orden from public.tienda_orden_vendedores where id = p_operacion;
  if not found then raise exception 'La operación no existe.' using errcode = 'P0002'; end if;
  perform 1 from public.tienda_ordenes where id = v_orden for update;
  select * into s from public.tienda_orden_vendedores where id = p_operacion for update;
  return s;
end; $$;
revoke all on function public.tienda_bloquear_operacion(uuid) from public, anon, authenticated;

-- 6. Crear pedido (misma firma; agrupa por vendedor; fórmulas idénticas) --------------------------------------------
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
           a.id as articulo_id, a.sku, a.nombre, a.estado, a.precio, a.descuento_pct, a.itbis_pct, a.aporte_pct,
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
    select new_id, 'administracion', lower(r.email) from public.notification_recipients r where r.form = 'store' and r.active
    on conflict do nothing;
  if v_email is not null then
    insert into public.tienda_notificaciones (orden_id, tipo, destinatario) values (new_id, 'comprador', v_email) on conflict do nothing;
  end if;

  perform public.tienda_auditar('orden.creada', 'tienda_ordenes', new_id::text, jsonb_build_object('numero', numero, 'total', tot,
    'operaciones', (select count(*) from public.tienda_orden_vendedores where orden_id = new_id)));
  return jsonb_build_object('id', new_id, 'numero', numero, 'token', token, 'total', tot, 'moneda', cfg.moneda, 'duplicada', false,
    'operaciones', (select jsonb_agg(jsonb_build_object('referencia', s.referencia, 'vendedor', s.vendedor_nombre, 'total', s.total) order by s.referencia)
                      from public.tienda_orden_vendedores s where s.orden_id = new_id));
end; $$;
revoke all on function public.tienda_crear_orden(text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.tienda_crear_orden(text, jsonb, jsonb) to service_role;

-- 7. Acciones por operación -----------------------------------------------------------------------------------------
create or replace function public.tienda_op_confirmar_pago(p_operacion uuid, p_referencia text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.tienda_orden_vendedores%rowtype; l record;
begin
  perform public.tienda_exigir('confirm_payment');
  s := public.tienda_bloquear_operacion(p_operacion);
  if s.estado = 'expirada' then raise exception 'La reserva de esta operación expiró y el inventario fue liberado: el comprador debe generar una orden nueva.'; end if;
  if s.estado = 'cancelada' then raise exception 'La operación está cancelada.'; end if;
  if s.estado_pago <> 'pendiente' then raise exception 'El pago de esta operación ya fue gestionado.'; end if;
  for l in select variante_id, cantidad from public.tienda_orden_lineas where orden_vendedor_id = s.id order by variante_id loop
    update public.tienda_variantes set cantidad = cantidad - l.cantidad, reservada = reservada - l.cantidad where id = l.variante_id;
  end loop;
  update public.tienda_orden_vendedores
     set estado_pago = 'pagado', pago_confirmado_at = now(), pago_confirmado_por = auth.uid(),
         pago_referencia = nullif(left(btrim(coalesce(p_referencia, '')), 300), ''), updated_at = now()
   where id = s.id;
  perform public.tienda_derivar_orden(s.orden_id);
  perform public.tienda_auditar('operacion.pago_confirmado', 'tienda_orden_vendedores', s.id::text,
    jsonb_build_object('referencia', s.referencia, 'vendedor', s.vendedor_codigo, 'total', s.total, 'referencia_pago', p_referencia));
end; $$;
revoke all on function public.tienda_op_confirmar_pago(uuid, text) from public, anon;
grant execute on function public.tienda_op_confirmar_pago(uuid, text) to authenticated;

create or replace function public.tienda_op_cambiar_estado(p_operacion uuid, p_estado text)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.tienda_orden_vendedores%rowtype;
begin
  perform public.tienda_exigir('status');
  s := public.tienda_bloquear_operacion(p_operacion);
  if p_estado = 'en_proceso' then
    if s.estado <> 'recibida' then raise exception 'Solo una operación recibida puede pasar a en proceso.'; end if;
  elsif p_estado = 'completada' then
    if s.estado not in ('recibida', 'en_proceso') then raise exception 'La operación no puede completarse desde su estado actual.'; end if;
    if s.estado_pago not in ('pagado', 'reembolsado_parcial') then raise exception 'No se puede completar una operación sin el pago confirmado.'; end if;
  else
    raise exception 'Estado no permitido en esta acción.';
  end if;
  update public.tienda_orden_vendedores set estado = p_estado, updated_at = now() where id = s.id;
  perform public.tienda_derivar_orden(s.orden_id);
  perform public.tienda_auditar('operacion.estado', 'tienda_orden_vendedores', s.id::text, jsonb_build_object('referencia', s.referencia, 'de', s.estado, 'a', p_estado));
end; $$;
revoke all on function public.tienda_op_cambiar_estado(uuid, text) from public, anon;
grant execute on function public.tienda_op_cambiar_estado(uuid, text) to authenticated;

create or replace function public.tienda_op_entregar(p_operacion uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.tienda_orden_vendedores%rowtype;
begin
  perform public.tienda_exigir('deliver');
  s := public.tienda_bloquear_operacion(p_operacion);
  if s.estado_pago not in ('pagado', 'reembolsado_parcial') then raise exception 'No se puede entregar una operación sin el pago confirmado.'; end if;
  if s.estado not in ('en_proceso', 'completada', 'recibida') then raise exception 'La operación no puede entregarse desde su estado actual.'; end if;
  update public.tienda_orden_vendedores set estado = 'entregada', entregada_at = now(), entregada_por = auth.uid(), updated_at = now() where id = s.id;
  perform public.tienda_derivar_orden(s.orden_id);
  perform public.tienda_auditar('operacion.entregada', 'tienda_orden_vendedores', s.id::text, jsonb_build_object('referencia', s.referencia, 'vendedor', s.vendedor_codigo));
end; $$;
revoke all on function public.tienda_op_entregar(uuid) from public, anon;
grant execute on function public.tienda_op_entregar(uuid) to authenticated;

create or replace function public.tienda_op_cancelar(p_operacion uuid, p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.tienda_orden_vendedores%rowtype; l record;
begin
  perform public.tienda_exigir('cancel');
  s := public.tienda_bloquear_operacion(p_operacion);
  if s.estado = 'expirada' then raise exception 'La reserva de esta operación ya expiró y el inventario fue liberado.'; end if;
  if s.estado = 'cancelada' then raise exception 'La operación ya está cancelada.'; end if;
  if s.estado_pago <> 'pendiente' then raise exception 'La operación está pagada: registra primero el reembolso.'; end if;
  for l in select variante_id, cantidad from public.tienda_orden_lineas where orden_vendedor_id = s.id order by variante_id loop
    update public.tienda_variantes set reservada = reservada - l.cantidad where id = l.variante_id;
  end loop;
  update public.tienda_orden_vendedores
     set estado = 'cancelada', cancelada_at = now(), cancelada_por = auth.uid(),
         cancelacion_motivo = nullif(left(btrim(coalesce(p_motivo, '')), 500), ''), updated_at = now()
   where id = s.id;
  perform public.tienda_derivar_orden(s.orden_id);
  perform public.tienda_auditar('operacion.cancelada', 'tienda_orden_vendedores', s.id::text, jsonb_build_object('referencia', s.referencia, 'motivo', p_motivo));
end; $$;
revoke all on function public.tienda_op_cancelar(uuid, text) from public, anon;
grant execute on function public.tienda_op_cancelar(uuid, text) to authenticated;

-- Clasificación administrativa de una operación «legado» (pedido anterior a RC6, sin vendedor). Nunca automática.
create or replace function public.tienda_clasificar_operacion(p_operacion uuid, p_vendedor uuid, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.tienda_orden_vendedores%rowtype; vd public.tienda_vendedores%rowtype;
begin
  if not public.has_admin_module_permission('store_vendors', 'manage') then
    raise exception 'No tienes permiso para administrar vendedores.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 10 then raise exception 'Indica el motivo de la clasificación (mínimo 10 caracteres).' using errcode = '22023'; end if;
  s := public.tienda_bloquear_operacion(p_operacion);
  if s.vendedor_id is not null then raise exception 'La operación ya tiene vendedor; no se reclasifica.'; end if;
  select * into vd from public.tienda_vendedores where id = p_vendedor;
  if not found then raise exception 'El vendedor no existe.'; end if;
  update public.tienda_orden_vendedores set vendedor_id = vd.id, vendedor_codigo = vd.codigo, vendedor_nombre = vd.nombre_comercial, updated_at = now() where id = s.id;
  update public.tienda_orden_lineas set vendedor_id = vd.id where orden_vendedor_id = s.id;
  perform public.tienda_auditar('operacion.clasificada', 'tienda_orden_vendedores', s.id::text,
    jsonb_build_object('referencia', s.referencia, 'vendedor', vd.codigo, 'motivo', left(btrim(p_motivo), 300)));
end; $$;
revoke all on function public.tienda_clasificar_operacion(uuid, uuid, text) from public, anon;
grant execute on function public.tienda_clasificar_operacion(uuid, uuid, text) to authenticated;

-- 8. RPC de RC5 sobre el pedido completo: se conservan (mismas firmas y mensajes) y actúan sobre TODAS sus operaciones.
create or replace function public.tienda_confirmar_pago(p_orden uuid, p_referencia text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.tienda_ordenes%rowtype; s record;
begin
  perform public.tienda_exigir('confirm_payment');
  select * into o from public.tienda_ordenes where id = p_orden for update;
  if not found then raise exception 'La orden no existe.'; end if;
  if o.estado = 'expirada' then raise exception 'La reserva de esta orden expiró y el inventario fue liberado: el comprador debe generar una orden nueva.'; end if;
  if o.estado = 'cancelada' then raise exception 'La orden está cancelada.'; end if;
  if not exists (select 1 from public.tienda_orden_vendedores where orden_id = p_orden and estado in ('recibida', 'en_proceso') and estado_pago = 'pendiente') then
    raise exception 'El pago de esta orden ya fue gestionado.';
  end if;
  for s in select id from public.tienda_orden_vendedores where orden_id = p_orden and estado in ('recibida', 'en_proceso') and estado_pago = 'pendiente' order by referencia loop
    perform public.tienda_op_confirmar_pago(s.id, p_referencia);
  end loop;
  perform public.tienda_auditar('orden.pago_confirmado', 'tienda_ordenes', p_orden::text, jsonb_build_object('numero', o.numero, 'total', o.total, 'referencia', p_referencia));
end; $$;
revoke all on function public.tienda_confirmar_pago(uuid, text) from public, anon;
grant execute on function public.tienda_confirmar_pago(uuid, text) to authenticated;

create or replace function public.tienda_cambiar_estado(p_orden uuid, p_estado text)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.tienda_ordenes%rowtype; s record; n integer := 0;
begin
  perform public.tienda_exigir('status');
  select * into o from public.tienda_ordenes where id = p_orden for update;
  if not found then raise exception 'La orden no existe.'; end if;
  if p_estado = 'en_proceso' then
    for s in select id from public.tienda_orden_vendedores where orden_id = p_orden and estado = 'recibida' order by referencia loop
      perform public.tienda_op_cambiar_estado(s.id, p_estado); n := n + 1;
    end loop;
    if n = 0 then raise exception 'Solo una orden recibida puede pasar a en proceso.'; end if;
  elsif p_estado = 'completada' then
    if exists (select 1 from public.tienda_orden_vendedores where orden_id = p_orden and estado in ('recibida', 'en_proceso') and estado_pago not in ('pagado', 'reembolsado_parcial')) then
      raise exception 'No se puede completar una orden sin el pago confirmado.';
    end if;
    for s in select id from public.tienda_orden_vendedores where orden_id = p_orden and estado in ('recibida', 'en_proceso') order by referencia loop
      perform public.tienda_op_cambiar_estado(s.id, p_estado); n := n + 1;
    end loop;
    if n = 0 then raise exception 'La orden no puede completarse desde su estado actual.'; end if;
  else
    raise exception 'Estado no permitido en esta acción.';
  end if;
  perform public.tienda_auditar('orden.estado', 'tienda_ordenes', p_orden::text, jsonb_build_object('de', o.estado, 'a', p_estado));
end; $$;
revoke all on function public.tienda_cambiar_estado(uuid, text) from public, anon;
grant execute on function public.tienda_cambiar_estado(uuid, text) to authenticated;

create or replace function public.tienda_entregar_orden(p_orden uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.tienda_ordenes%rowtype; s record; n integer := 0;
begin
  perform public.tienda_exigir('deliver');
  select * into o from public.tienda_ordenes where id = p_orden for update;
  if not found then raise exception 'La orden no existe.'; end if;
  if exists (select 1 from public.tienda_orden_vendedores where orden_id = p_orden and estado in ('recibida', 'en_proceso', 'completada') and estado_pago = 'pendiente') then
    raise exception 'No se puede entregar una orden sin el pago confirmado.';
  end if;
  for s in select id from public.tienda_orden_vendedores where orden_id = p_orden and estado in ('recibida', 'en_proceso', 'completada')
                                                                   and estado_pago in ('pagado', 'reembolsado_parcial') order by referencia loop
    perform public.tienda_op_entregar(s.id); n := n + 1;
  end loop;
  if n = 0 then
    if not exists (select 1 from public.tienda_orden_vendedores where orden_id = p_orden and estado_pago in ('pagado', 'reembolsado_parcial')) then
      raise exception 'No se puede entregar una orden sin el pago confirmado.';
    end if;
    raise exception 'La orden no puede entregarse desde su estado actual.';
  end if;
  perform public.tienda_auditar('orden.entregada', 'tienda_ordenes', p_orden::text, jsonb_build_object('numero', o.numero));
end; $$;
revoke all on function public.tienda_entregar_orden(uuid) from public, anon;
grant execute on function public.tienda_entregar_orden(uuid) to authenticated;

create or replace function public.tienda_cancelar_orden(p_orden uuid, p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.tienda_ordenes%rowtype; s record;
begin
  perform public.tienda_exigir('cancel');
  select * into o from public.tienda_ordenes where id = p_orden for update;
  if not found then raise exception 'La orden no existe.'; end if;
  if o.estado = 'expirada' then raise exception 'La reserva de esta orden ya expiró y el inventario fue liberado.'; end if;
  if o.estado = 'cancelada' then raise exception 'La orden ya está cancelada.'; end if;
  if exists (select 1 from public.tienda_orden_vendedores where orden_id = p_orden and estado not in ('cancelada', 'expirada') and estado_pago <> 'pendiente') then
    raise exception 'La orden está pagada: gestiona primero el reembolso antes de cancelarla.';
  end if;
  for s in select id from public.tienda_orden_vendedores where orden_id = p_orden and estado in ('recibida', 'en_proceso') and estado_pago = 'pendiente' order by referencia loop
    perform public.tienda_op_cancelar(s.id, p_motivo);
  end loop;
  update public.tienda_ordenes set cancelada_por = auth.uid(), cancelacion_motivo = nullif(left(btrim(coalesce(p_motivo, '')), 500), ''), updated_at = now() where id = p_orden;
  perform public.tienda_auditar('orden.cancelada', 'tienda_ordenes', p_orden::text, jsonb_build_object('numero', o.numero, 'motivo', p_motivo));
end; $$;
revoke all on function public.tienda_cancelar_orden(uuid, text) from public, anon;
grant execute on function public.tienda_cancelar_orden(uuid, text) to authenticated;

-- 9. Reservas por operación: una operación pagada nunca expira porque otra siga pendiente ---------------------------
create or replace function public.tienda_expirar_reservas(p_ahora timestamptz default now())
returns integer language plpgsql security definer set search_path = '' as $$
declare c record; o public.tienda_ordenes%rowtype; s record; l record; n integer := 0; k integer;
begin
  for c in select distinct sv.orden_id, ov.reserva_vence_at
             from public.tienda_orden_vendedores sv join public.tienda_ordenes ov on ov.id = sv.orden_id
            where sv.estado in ('recibida', 'en_proceso') and sv.estado_pago = 'pendiente' and ov.reserva_vence_at <= p_ahora
            order by ov.reserva_vence_at, sv.orden_id loop
    -- Se vuelve a comprobar con el pedido bloqueado; si otra transacción (pago, cancelación, prórroga) lo tiene, se omite.
    select * into o from public.tienda_ordenes where id = c.orden_id and reserva_vence_at <= p_ahora for update skip locked;
    if not found then continue; end if;
    k := 0;
    for s in select id, referencia from public.tienda_orden_vendedores
              where orden_id = o.id and estado in ('recibida', 'en_proceso') and estado_pago = 'pendiente' order by id for update loop
      for l in select variante_id, cantidad from public.tienda_orden_lineas where orden_vendedor_id = s.id order by variante_id loop
        update public.tienda_variantes set reservada = reservada - l.cantidad where id = l.variante_id;
      end loop;
      update public.tienda_orden_vendedores set estado = 'expirada', expirada_at = now(), cancelacion_motivo = 'Reserva vencida', updated_at = now() where id = s.id;
      k := k + 1;
    end loop;
    if k = 0 then continue; end if;
    perform public.tienda_derivar_orden(o.id);
    update public.tienda_ordenes set cancelacion_motivo = coalesce(cancelacion_motivo, 'Reserva vencida') where id = o.id and estado = 'expirada';
    perform public.tienda_auditar('orden.reserva_expirada', 'tienda_ordenes', o.id::text,
      jsonb_build_object('numero', o.numero, 'vencia', o.reserva_vence_at, 'ejecutado_con', p_ahora, 'operaciones', k));
    n := n + 1;
  end loop;
  return n;
end; $$;
revoke all on function public.tienda_expirar_reservas(timestamptz) from public, anon, authenticated;
grant execute on function public.tienda_expirar_reservas(timestamptz) to service_role;

create or replace function public.tienda_prorrogar_reserva(p_orden uuid, p_horas integer, p_motivo text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o public.tienda_ordenes%rowtype; v_nueva timestamptz;
begin
  perform public.tienda_exigir('status');
  if p_horas is null or p_horas < 1 or p_horas > 720 then raise exception 'La prórroga debe ser de 1 a 720 horas.'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 3 then raise exception 'Indica el motivo de la prórroga.'; end if;
  select * into o from public.tienda_ordenes where id = p_orden for update;
  if not found then raise exception 'La orden no existe.'; end if;
  if o.estado = 'expirada' then raise exception 'La reserva ya expiró: el comprador debe generar una orden nueva.'; end if;
  if not exists (select 1 from public.tienda_orden_vendedores where orden_id = p_orden and estado in ('recibida', 'en_proceso') and estado_pago = 'pendiente') then
    raise exception 'Solo se prorrogan reservas de órdenes sin pagar y activas.';
  end if;
  if o.reserva_vence_at <= now() then
    raise exception 'La reserva ya venció y será liberada en la próxima ejecución: el comprador debe generar una orden nueva.';
  end if;
  v_nueva := o.reserva_vence_at + make_interval(hours => p_horas);
  if v_nueva > now() + interval '720 hours' then raise exception 'El vencimiento no puede superar 720 horas desde hoy.'; end if;
  insert into public.tienda_reserva_prorrogas (orden_id, anterior, nueva, motivo) values (p_orden, o.reserva_vence_at, v_nueva, left(btrim(p_motivo), 300));
  update public.tienda_ordenes set reserva_vence_at = v_nueva, updated_at = now() where id = p_orden;
  perform public.tienda_auditar('orden.reserva_prorrogada', 'tienda_ordenes', p_orden::text,
    jsonb_build_object('numero', o.numero, 'anterior', o.reserva_vence_at, 'nueva', v_nueva, 'motivo', left(btrim(p_motivo), 300)));
  return jsonb_build_object('anterior', o.reserva_vence_at, 'nueva', v_nueva);
end; $$;
revoke all on function public.tienda_prorrogar_reserva(uuid, integer, text) from public, anon;
grant execute on function public.tienda_prorrogar_reserva(uuid, integer, text) to authenticated;

create or replace function public.tienda_reservas_resumen(p_alerta_horas integer default 24)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.tienda_exigir('view');
  return (select jsonb_build_object(
    'reserva_horas', (select reserva_horas from public.tienda_config),
    'activas', count(*) filter (where pend and o.reserva_vence_at > now()),
    'proximas', count(*) filter (where pend and o.reserva_vence_at > now() and o.reserva_vence_at <= now() + make_interval(hours => greatest(coalesce(p_alerta_horas, 24), 1))),
    'vencidas_sin_liberar', count(*) filter (where pend and o.reserva_vence_at <= now()),
    'expiradas', count(*) filter (where o.estado = 'expirada'))
    from (select o.*, exists (select 1 from public.tienda_orden_vendedores s where s.orden_id = o.id and s.estado in ('recibida', 'en_proceso')
                                and s.estado_pago = 'pendiente') as pend from public.tienda_ordenes o) o);
end; $$;
revoke all on function public.tienda_reservas_resumen(integer) from public, anon;
grant execute on function public.tienda_reservas_resumen(integer) to authenticated;

-- 10. Consulta del comprador: agrupada por vendedor, con instrucciones de pago de cada uno. Nunca el aporte. ----------
create or replace function public.tienda_orden_publica(p_numero text, p_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'numero', o.numero, 'fecha', o.created_at, 'estado', o.estado, 'estado_pago', o.estado_pago, 'moneda', o.moneda,
    'reserva_vence_at', case when exists (select 1 from public.tienda_orden_vendedores s where s.orden_id = o.id and s.estado in ('recibida', 'en_proceso')
                                           and s.estado_pago = 'pendiente') then o.reserva_vence_at end,
    'comprador', jsonb_build_object('nombre', o.nombre, 'apellido', o.apellido, 'email', o.email, 'telefono', o.telefono, 'whatsapp', o.whatsapp),
    'observaciones', o.observaciones,
    'subtotal', o.subtotal, 'descuento_total', o.descuento_total, 'itbis_total', o.itbis_total, 'total', o.total,
    'lineas', coalesce((select jsonb_agg(jsonb_build_object('nombre', l.nombre, 'sku', l.sku, 'talla', l.talla, 'color', l.color, 'cantidad', l.cantidad,
        'precio_unitario', l.precio_unitario, 'descuento_pct', l.descuento_pct, 'descuento', l.descuento, 'itbis_pct', l.itbis_pct, 'itbis', l.itbis,
        'total', l.total, 'operacion', s.referencia, 'vendedor', s.vendedor_nombre) order by s.referencia, l.nombre, l.talla, l.color)
        from public.tienda_orden_lineas l join public.tienda_orden_vendedores s on s.id = l.orden_vendedor_id where l.orden_id = o.id), '[]'::jsonb),
    'operaciones', coalesce((select jsonb_agg(jsonb_build_object('referencia', s.referencia, 'vendedor', s.vendedor_nombre,
        'telefono', s.vendedor_telefono, 'instrucciones_pago', s.vendedor_instrucciones, 'estado', s.estado, 'estado_pago', s.estado_pago,
        'subtotal', s.subtotal, 'descuento', s.descuento, 'itbis', s.itbis, 'total', s.total) order by s.referencia)
        from public.tienda_orden_vendedores s where s.orden_id = o.id), '[]'::jsonb))
  from public.tienda_ordenes o
  where o.numero = p_numero and p_token is not null and char_length(p_token) = 64 and o.token_publico = p_token;
$$;
revoke all on function public.tienda_orden_publica(text, text) from public;
grant execute on function public.tienda_orden_publica(text, text) to anon, authenticated;
