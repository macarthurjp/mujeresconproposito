-- Tienda Solidaria (1/3): permisos, tablas, RLS, reglas de integridad y lectura pública.
--
-- Principios:
--  * Dinero en numeric(12,2); porcentajes en numeric(5,2) con check.
--  * El público NO lee tablas: solo las RPC tienda_publica_config() y tienda_catalogo().
--  * El stock siempre vive en tienda_variantes (un artículo sin variantes tiene una sola
--    fila con talla y color vacíos). cantidad = existencias; reservada = apartadas por
--    órdenes sin pagar; disponible = cantidad - reservada.
--  * Ningún cliente escribe órdenes, aportes ni auditoría directamente (ver migraciones 2 y 3).

-- 1. Permisos (mismo sistema de roles existente) ---------------------------------------
insert into public.admin_permission_catalog (permission_key, module_key, action_key, label) values
  ('store_articles.view','store_articles','view','Ver artículos'),
  ('store_articles.create','store_articles','create','Crear artículos'),
  ('store_articles.edit','store_articles','edit','Modificar artículos'),
  ('store_articles.delete','store_articles','delete','Eliminar o desactivar artículos'),
  ('store_articles.publish','store_articles','publish','Publicar y retirar del catálogo'),
  ('store_orders.view','store_orders','view','Consultar órdenes'),
  ('store_orders.status','store_orders','status','Actualizar estados'),
  ('store_orders.confirm_payment','store_orders','confirm_payment','Confirmar pagos'),
  ('store_orders.cancel','store_orders','cancel','Cancelar órdenes'),
  ('store_orders.deliver','store_orders','deliver','Confirmar entregas'),
  ('store_finance.view','store_finance','view','Consultar reportes de ventas y aportes'),
  ('store_finance.contributions','store_finance','contributions','Consultar aportes a la comunidad'),
  ('store_finance.settle','store_finance','settle','Registrar aportes entregados'),
  ('store_finance.export','store_finance','export','Exportar reportes'),
  ('store_settings.recipients','store_settings','recipients','Gestionar destinatarios de notificaciones'),
  ('store_settings.params','store_settings','params','Gestionar parámetros de la tienda')
on conflict (permission_key) do update
  set module_key = excluded.module_key, action_key = excluded.action_key, label = excluded.label;

-- Los destinatarios de la tienda comparten la tabla de destinatarios existente.
alter table public.notification_recipients drop constraint if exists notification_recipients_form_check;
alter table public.notification_recipients
  add constraint notification_recipients_form_check check (form in ('contact', 'join', 'store'));

drop policy if exists "Store settings manage store recipients" on public.notification_recipients;
create policy "Store settings manage store recipients" on public.notification_recipients
  for all to authenticated
  using (form = 'store' and public.has_admin_module_permission('store_settings', 'recipients'))
  with check (form = 'store' and public.has_admin_module_permission('store_settings', 'recipients'));

-- 2. Configuración y categorías ---------------------------------------------------------
create table if not exists public.tienda_config (
  id boolean primary key default true check (id),
  activa boolean not null default false,
  moneda text not null default 'DOP' check (moneda ~ '^[A-Z]{3}$'),
  simbolo text not null default 'RD$' check (char_length(simbolo) between 1 and 6),
  itbis_pct_default numeric(5,2) not null default 18 check (itbis_pct_default between 0 and 100),
  -- Regla financiera confirmada por el responsable: el precio se registra SIN ITBIS.
  precios_sin_itbis boolean not null default true check (precios_sin_itbis),
  contacto_email text check (contacto_email is null or contacto_email ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  contacto_telefono text check (contacto_telefono is null or char_length(contacto_telefono) <= 40),
  mensaje_confirmacion text not null default
    E'¡Gracias por comprar con propósito!\n\nHemos recibido tu orden correctamente. Nuestro equipo se pondrá en contacto contigo para coordinar la forma de pago y la entrega de tus artículos.\n\nCada compra contribuye al crecimiento de nuestra comunidad.'
    check (char_length(mensaje_confirmacion) between 1 and 2000),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
insert into public.tienda_config (id) values (true) on conflict (id) do nothing;

create table if not exists public.tienda_categorias (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (char_length(btrim(nombre)) between 1 and 80),
  orden integer not null default 0,
  activa boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists tienda_categorias_nombre_idx on public.tienda_categorias (lower(btrim(nombre)));

-- 3. Artículos, variantes e imágenes -----------------------------------------------------
create table if not exists public.tienda_articulos (
  id uuid primary key default gen_random_uuid(),
  sku text not null check (char_length(btrim(sku)) between 1 and 60),
  nombre text not null check (char_length(btrim(nombre)) between 1 and 160),
  descripcion text not null check (char_length(btrim(descripcion)) between 1 and 4000),
  categoria_id uuid not null references public.tienda_categorias(id) on delete restrict,
  precio numeric(12,2) not null check (precio >= 0),
  descuento_pct numeric(5,2) not null default 0 check (descuento_pct >= 0 and descuento_pct <= 100),
  itbis_pct numeric(5,2) not null default 18 check (itbis_pct >= 0 and itbis_pct <= 100),
  aporte_pct numeric(5,2) not null check (aporte_pct > 0 and aporte_pct <= 100),
  usa_variantes boolean not null default false,
  estado text not null default 'borrador' check (estado in ('borrador', 'publicado', 'agotado', 'desactivado')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists tienda_articulos_sku_idx on public.tienda_articulos (lower(btrim(sku)));
create index if not exists tienda_articulos_estado_idx on public.tienda_articulos (estado);

create table if not exists public.tienda_variantes (
  id uuid primary key default gen_random_uuid(),
  articulo_id uuid not null references public.tienda_articulos(id) on delete cascade,
  talla text not null default '' check (char_length(talla) <= 30),
  color text not null default '' check (char_length(color) <= 40),
  cantidad integer not null default 0 check (cantidad >= 0),
  reservada integer not null default 0 check (reservada >= 0),
  constraint tienda_variantes_reserva_valida check (reservada <= cantidad),
  unique (articulo_id, talla, color)
);
create index if not exists tienda_variantes_articulo_idx on public.tienda_variantes (articulo_id);

create table if not exists public.tienda_imagenes (
  id uuid primary key default gen_random_uuid(),
  articulo_id uuid not null references public.tienda_articulos(id) on delete cascade,
  url text not null check (url ~ '^https://' and char_length(url) <= 600),
  orden integer not null default 0,
  principal boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists tienda_imagenes_articulo_idx on public.tienda_imagenes (articulo_id, orden);
create unique index if not exists tienda_imagenes_una_principal_idx on public.tienda_imagenes (articulo_id) where principal;

-- Máximo 10 imágenes por artículo (la 11.ª se rechaza en la base de datos).
create or replace function public.tienda_limitar_imagenes() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.tienda_imagenes where articulo_id = new.articulo_id) >= 10 then
    raise exception 'Un artículo admite como máximo 10 imágenes.' using errcode = '23514';
  end if;
  return new;
end; $$;
drop trigger if exists tienda_imagenes_limite on public.tienda_imagenes;
create trigger tienda_imagenes_limite before insert on public.tienda_imagenes
  for each row execute function public.tienda_limitar_imagenes();
revoke all on function public.tienda_limitar_imagenes() from public, anon, authenticated;

-- Reglas al publicar y permisos por transición de estado.
create or replace function public.tienda_validar_articulo() returns trigger
language plpgsql set search_path = '' as $$
declare
  was_live boolean := tg_op = 'UPDATE' and old.estado in ('publicado', 'agotado');
  will_live boolean := new.estado in ('publicado', 'agotado');
  was_off boolean := tg_op = 'UPDATE' and old.estado = 'desactivado';
  img_count integer;
begin
  new.updated_at := now();
  -- Solo se exigen permisos a personas autenticadas por la API. service_role y las sesiones
  -- directas de base de datos (sin JWT, p. ej. el editor SQL) son de confianza.
  if coalesce(auth.role(), 'service_role') = 'service_role' then return new; end if;

  if tg_op = 'INSERT' and will_live and not public.has_admin_module_permission('store_articles', 'publish') then
    raise exception 'No tienes permiso para publicar artículos.' using errcode = '42501';
  end if;
  -- Publicar y retirar exigen «publish». Desactivar un artículo visible solo exige «delete»: es dejar de mostrarlo,
  -- y quien puede desactivar no debe depender de otra persona para hacerlo (requerimiento 3: Delete = eliminar o desactivar).
  if tg_op = 'UPDATE' and will_live <> was_live and not public.has_admin_module_permission('store_articles', 'publish')
     and not (new.estado = 'desactivado' and was_live and public.has_admin_module_permission('store_articles', 'delete')) then
    raise exception 'No tienes permiso para publicar o retirar artículos.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (new.estado = 'desactivado') <> was_off and not public.has_admin_module_permission('store_articles', 'delete') then
    raise exception 'No tienes permiso para desactivar o reactivar artículos.' using errcode = '42501';
  end if;

  if will_live and (tg_op = 'INSERT' or not was_live) then
    select count(*) into img_count from public.tienda_imagenes where articulo_id = new.id;
    if img_count < 1 or img_count > 10 then
      raise exception 'Para publicar, el artículo necesita entre 1 y 10 imágenes.' using errcode = '23514';
    end if;
  end if;
  return new;
end; $$;
drop trigger if exists tienda_articulos_validar on public.tienda_articulos;
create trigger tienda_articulos_validar before insert or update on public.tienda_articulos
  for each row execute function public.tienda_validar_articulo();
-- Las funciones de trigger no se invocan como RPC: sin permiso de ejecución para anon/authenticated.
revoke all on function public.tienda_validar_articulo() from public, anon, authenticated;

-- «Agotado» se calcula solo: sin existencias disponibles pasa a agotado y al reponer vuelve a publicado.
create or replace function public.tienda_sincronizar_agotado() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  art uuid := coalesce(new.articulo_id, old.articulo_id);
  disponible bigint;
begin
  select coalesce(sum(cantidad - reservada), 0) into disponible from public.tienda_variantes where articulo_id = art;
  if disponible <= 0 then
    update public.tienda_articulos set estado = 'agotado' where id = art and estado = 'publicado';
  else
    update public.tienda_articulos set estado = 'publicado' where id = art and estado = 'agotado';
  end if;
  return null;
end; $$;
revoke all on function public.tienda_sincronizar_agotado() from public, anon, authenticated;
drop trigger if exists tienda_variantes_agotado on public.tienda_variantes;
create trigger tienda_variantes_agotado after insert or update or delete on public.tienda_variantes
  for each row execute function public.tienda_sincronizar_agotado();

-- 4. Auditoría de acciones sensibles ------------------------------------------------------
create table if not exists public.tienda_auditoria (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  user_id uuid,
  accion text not null,
  entidad text not null,
  entidad_id text,
  detalle jsonb not null default '{}'::jsonb
);
create index if not exists tienda_auditoria_at_idx on public.tienda_auditoria (at desc);

create or replace function public.tienda_auditar(p_accion text, p_entidad text, p_entidad_id text, p_detalle jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.tienda_auditoria (user_id, accion, entidad, entidad_id, detalle)
  values (auth.uid(), p_accion, p_entidad, p_entidad_id, coalesce(p_detalle, '{}'::jsonb));
$$;
revoke all on function public.tienda_auditar(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.tienda_auditar(text, text, text, jsonb) to service_role;

create or replace function public.tienda_auditar_cambios() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'tienda_config' then
    perform public.tienda_auditar('config.actualizada', 'tienda_config', 'singleton',
      jsonb_build_object('antes', to_jsonb(old), 'despues', to_jsonb(new)));
  elsif tg_table_name = 'tienda_articulos' then
    if tg_op = 'INSERT' then
      perform public.tienda_auditar('articulo.creado', 'tienda_articulos', new.id::text, jsonb_build_object('sku', new.sku, 'estado', new.estado));
    elsif old.estado is distinct from new.estado or old.precio is distinct from new.precio
       or old.aporte_pct is distinct from new.aporte_pct or old.descuento_pct is distinct from new.descuento_pct
       or old.itbis_pct is distinct from new.itbis_pct then
      perform public.tienda_auditar('articulo.modificado', 'tienda_articulos', new.id::text,
        jsonb_build_object('estado_antes', old.estado, 'estado_despues', new.estado, 'precio_antes', old.precio, 'precio_despues', new.precio,
                           'aporte_antes', old.aporte_pct, 'aporte_despues', new.aporte_pct));
    end if;
  end if;
  return new;
end; $$;
revoke all on function public.tienda_auditar_cambios() from public, anon, authenticated;
drop trigger if exists tienda_config_auditar on public.tienda_config;
create trigger tienda_config_auditar after update on public.tienda_config for each row execute function public.tienda_auditar_cambios();
drop trigger if exists tienda_articulos_auditar on public.tienda_articulos;
create trigger tienda_articulos_auditar after insert or update on public.tienda_articulos for each row execute function public.tienda_auditar_cambios();

-- 5. RLS y privilegios -------------------------------------------------------------------------
alter table public.tienda_config enable row level security;
alter table public.tienda_categorias enable row level security;
alter table public.tienda_articulos enable row level security;
alter table public.tienda_variantes enable row level security;
alter table public.tienda_imagenes enable row level security;
alter table public.tienda_auditoria enable row level security;

-- Nada abierto por defecto: se reabre solo lo necesario.
revoke all on public.tienda_config, public.tienda_categorias, public.tienda_articulos, public.tienda_variantes,
  public.tienda_imagenes, public.tienda_auditoria from anon, authenticated;

grant select, update on public.tienda_config to authenticated;
grant select, insert, update, delete on public.tienda_categorias to authenticated;
grant select, insert, update, delete on public.tienda_articulos to authenticated;
grant select, insert, delete on public.tienda_variantes to authenticated;
-- La reserva solo la mueven las órdenes (RPC); un administrador solo ajusta existencias, talla y color.
grant update (talla, color, cantidad) on public.tienda_variantes to authenticated;
grant select, insert, update, delete on public.tienda_imagenes to authenticated;
grant select on public.tienda_auditoria to authenticated;

drop policy if exists "store config read" on public.tienda_config;
create policy "store config read" on public.tienda_config for select to authenticated
  using (public.has_admin_module_permission('store_settings', 'params') or public.has_admin_module_permission('store_settings', 'recipients')
         or public.has_admin_module_permission('store_articles', 'view') or public.has_admin_module_permission('store_orders', 'view'));
drop policy if exists "store config update" on public.tienda_config;
create policy "store config update" on public.tienda_config for update to authenticated
  using (public.has_admin_module_permission('store_settings', 'params'))
  with check (public.has_admin_module_permission('store_settings', 'params'));

drop policy if exists "store categories read" on public.tienda_categorias;
create policy "store categories read" on public.tienda_categorias for select to authenticated
  using (public.has_admin_module_permission('store_articles', 'view') or public.has_admin_module_permission('store_settings', 'params'));
drop policy if exists "store categories write" on public.tienda_categorias;
create policy "store categories write" on public.tienda_categorias for all to authenticated
  using (public.has_admin_module_permission('store_settings', 'params'))
  with check (public.has_admin_module_permission('store_settings', 'params'));

drop policy if exists "store articles read" on public.tienda_articulos;
create policy "store articles read" on public.tienda_articulos for select to authenticated
  using (public.has_admin_module_permission('store_articles', 'view'));
drop policy if exists "store articles insert" on public.tienda_articulos;
create policy "store articles insert" on public.tienda_articulos for insert to authenticated
  with check (public.has_admin_module_permission('store_articles', 'create'));
drop policy if exists "store articles update" on public.tienda_articulos;
create policy "store articles update" on public.tienda_articulos for update to authenticated
  using (public.has_admin_module_permission('store_articles', 'edit'))
  with check (public.has_admin_module_permission('store_articles', 'edit'));
-- Borrado físico solo si nunca se vendió; en cualquier otro caso se desactiva (migración 2 añade la comprobación).
drop policy if exists "store articles delete" on public.tienda_articulos;
create policy "store articles delete" on public.tienda_articulos for delete to authenticated
  using (public.has_admin_module_permission('store_articles', 'delete'));

drop policy if exists "store variants read" on public.tienda_variantes;
create policy "store variants read" on public.tienda_variantes for select to authenticated
  using (public.has_admin_module_permission('store_articles', 'view'));
drop policy if exists "store variants insert" on public.tienda_variantes;
create policy "store variants insert" on public.tienda_variantes for insert to authenticated
  with check (public.has_admin_module_permission('store_articles', 'create') or public.has_admin_module_permission('store_articles', 'edit'));
drop policy if exists "store variants update" on public.tienda_variantes;
create policy "store variants update" on public.tienda_variantes for update to authenticated
  using (public.has_admin_module_permission('store_articles', 'edit'))
  with check (public.has_admin_module_permission('store_articles', 'edit'));
drop policy if exists "store variants delete" on public.tienda_variantes;
create policy "store variants delete" on public.tienda_variantes for delete to authenticated
  using (public.has_admin_module_permission('store_articles', 'edit') and reservada = 0);

drop policy if exists "store images read" on public.tienda_imagenes;
create policy "store images read" on public.tienda_imagenes for select to authenticated
  using (public.has_admin_module_permission('store_articles', 'view'));
drop policy if exists "store images write" on public.tienda_imagenes;
create policy "store images write" on public.tienda_imagenes for all to authenticated
  using (public.has_admin_module_permission('store_articles', 'edit') or public.has_admin_module_permission('store_articles', 'create'))
  with check (public.has_admin_module_permission('store_articles', 'edit') or public.has_admin_module_permission('store_articles', 'create'));

drop policy if exists "store audit read" on public.tienda_auditoria;
create policy "store audit read" on public.tienda_auditoria for select to authenticated
  using (public.has_admin_module_permission('store_finance', 'view'));

-- Imágenes de artículos: carpeta tienda/ del bucket existente.
drop policy if exists "store articles upload images" on storage.objects;
create policy "store articles upload images" on storage.objects for insert to authenticated
  with check (bucket_id = 'mcp930-images' and (storage.foldername(name))[1] = 'tienda'
              and (public.has_admin_module_permission('store_articles', 'create') or public.has_admin_module_permission('store_articles', 'edit')));
drop policy if exists "store articles delete images" on storage.objects;
create policy "store articles delete images" on storage.objects for delete to authenticated
  using (bucket_id = 'mcp930-images' and (storage.foldername(name))[1] = 'tienda' and public.has_admin_module_permission('store_articles', 'edit'));

-- 6. Lectura pública (sin acceso a tablas) -----------------------------------------------------
create or replace function public.tienda_publica_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'activa', c.activa, 'moneda', c.moneda, 'simbolo', c.simbolo,
    'contacto_email', c.contacto_email, 'contacto_telefono', c.contacto_telefono,
    'mensaje_confirmacion', c.mensaje_confirmacion,
    'categorias', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'nombre', k.nombre) order by k.orden, k.nombre)
                            from public.tienda_categorias k where k.activa), '[]'::jsonb))
  from public.tienda_config c;
$$;
revoke all on function public.tienda_publica_config() from public;
grant execute on function public.tienda_publica_config() to anon, authenticated;

-- Catálogo: solo artículos publicados o agotados, y solo si la tienda está activa.
-- Nunca devuelve existencias reales: solo «disponible» por variante (tope 99).
create or replace function public.tienda_catalogo(p_busqueda text default null, p_categoria uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(item order by nombre), '[]'::jsonb) from (
    select a.nombre,
      jsonb_build_object(
        'id', a.id, 'nombre', a.nombre, 'descripcion', a.descripcion, 'categoria_id', a.categoria_id,
        'precio', a.precio, 'descuento_pct', a.descuento_pct, 'itbis_pct', a.itbis_pct,
        'agotado', a.estado = 'agotado', 'usa_variantes', a.usa_variantes,
        'imagenes', coalesce((select jsonb_agg(jsonb_build_object('url', i.url, 'principal', i.principal) order by i.principal desc, i.orden)
                              from public.tienda_imagenes i where i.articulo_id = a.id), '[]'::jsonb),
        'variantes', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'talla', v.talla, 'color', v.color,
                                 'disponible', least(greatest(v.cantidad - v.reservada, 0), 99)) order by v.talla, v.color)
                               from public.tienda_variantes v where v.articulo_id = a.id), '[]'::jsonb)
      ) as item
    from public.tienda_articulos a
    where a.estado in ('publicado', 'agotado')
      and (select activa from public.tienda_config)
      and (p_categoria is null or a.categoria_id = p_categoria)
      and (p_busqueda is null or btrim(p_busqueda) = '' or a.nombre ilike '%' || replace(replace(replace(btrim(p_busqueda), '\', '\\'), '%', '\%'), '_', '\_') || '%')
  ) q;
$$;
revoke all on function public.tienda_catalogo(text, uuid) from public;
grant execute on function public.tienda_catalogo(text, uuid) to anon, authenticated;
