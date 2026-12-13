-- Tienda Solidaria · RC6 (1/3): vendedores colaboradores y su vínculo con los artículos (DR-44, DR-49).
-- Migración INCREMENTAL: no modifica migraciones anteriores. Rollback: supabase/rollbacks/20261205100000_tienda_rc6_vendedores.down.sql
--
--  * tienda_vendedores: ficha administrativa del vendedor (sin portal ni acceso propio). Identificador estable «V0001».
--    Solo se escribe mediante RPC auditadas; nunca se borra (se desactiva) para no perder trazabilidad.
--  * Datos que ve el comprador: SOLO nombre comercial, teléfono público e instrucciones de pago. El resto es interno.
--  * tienda_articulos.vendedor_id: obligatorio para PUBLICAR (no para borradores). Los artículos anteriores quedan sin
--    vendedor: no se inventan asignaciones; no se venden ni se muestran hasta que una persona autorizada los asigne.
--  * Permisos nuevos (mismo catálogo): store_vendors.view/manage y store_finance.refund/prepare/adjust/receipts. En RC5 el reembolso
--    exigía store_orders.cancel + confirm_payment; en RC6 exige store_finance.refund EXPLÍCITO (DR-49). No se asigna automáticamente a
--    ningún rol: lo asigna el propietario desde la web (DR-40).

-- 1. Permisos ------------------------------------------------------------------------------------------
insert into public.admin_permission_catalog (permission_key, module_key, action_key, label) values
  ('store_vendors.view', 'store_vendors', 'view', 'Consultar vendedores'),
  ('store_vendors.manage', 'store_vendors', 'manage', 'Administrar vendedores'),
  ('store_finance.refund', 'store_finance', 'refund', 'Registrar reembolsos'),
  ('store_finance.prepare', 'store_finance', 'prepare', 'Preparar liquidaciones'),
  ('store_finance.adjust', 'store_finance', 'adjust', 'Consultar ajustes y saldos de vendedores'),
  ('store_finance.receipts', 'store_finance', 'receipts', 'Consultar justificantes')
on conflict (permission_key) do update
  set module_key = excluded.module_key, action_key = excluded.action_key, label = excluded.label;
update public.admin_permission_catalog set label = 'Confirmar liquidaciones y registrar conciliaciones' where permission_key = 'store_finance.settle';

-- Permiso EXPLÍCITO (DR-49): igual que has_admin_module_permission pero SIN el atajo de superadministrador.
create or replace function public.tienda_permiso_explicito(p_module text, p_action text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  k text := p_module || '.' || p_action;
  r uuid; o boolean;
begin
  if uid is null or not exists (select 1 from public.admin_permission_catalog where permission_key = k) then return false; end if;
  if not exists (select 1 from public.user_roles where user_id = uid and not is_revoked) then return false; end if;
  if p_action <> 'view' and public.admin_user_is_view_only(uid) then return false; end if;
  select allowed into o from public.admin_user_permission_overrides where user_id = uid and permission_key = k;
  if found then return o; end if;
  select role_id into r from public.admin_role_assignments where user_id = uid;
  if found then return exists (select 1 from public.admin_role_permissions where role_id = r and permission_key = k); end if;
  return false;
end; $$;
revoke all on function public.tienda_permiso_explicito(text, text) from public, anon;
grant execute on function public.tienda_permiso_explicito(text, text) to authenticated;

-- Exige un permiso financiero explícito. Un superadministrador sin él solo puede actuar como INTERVENCIÓN EXCEPCIONAL:
-- motivo obligatorio (≥ 15 caracteres) y registro reforzado en la auditoría. Devuelve true si la intervención fue excepcional.
create or replace function public.tienda_exigir_financiero(p_accion text, p_excepcion text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if public.tienda_permiso_explicito('store_finance', p_accion) then return false; end if;
  if public.is_super_admin() then
    if char_length(btrim(coalesce(p_excepcion, ''))) >= 15 then
      insert into public.tienda_auditoria (user_id, accion, entidad, entidad_id, detalle)
        values (auth.uid(), 'acceso_excepcional', 'store_finance', p_accion,
                jsonb_build_object('permiso', 'store_finance.' || p_accion, 'motivo', left(btrim(p_excepcion), 500), 'superadministrador', true));
      return true;
    end if;
    raise exception 'Se requiere el permiso explícito «store_finance.%». Un superadministrador solo puede intervenir de forma excepcional indicando el motivo (mínimo 15 caracteres), que queda auditado.', p_accion
      using errcode = '42501';
  end if;
  raise exception 'No tienes permiso para esta acción.' using errcode = '42501';
end; $$;
revoke all on function public.tienda_exigir_financiero(text, text) from public, anon, authenticated;

-- Para la interfaz: qué permisos financieros tiene la persona de forma explícita.
create or replace function public.tienda_mis_permisos_financieros() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'superadministrador', public.is_super_admin(),
    'explicitos', coalesce((select jsonb_agg(c.action_key order by c.action_key) from public.admin_permission_catalog c
                             where c.module_key = 'store_finance' and public.tienda_permiso_explicito('store_finance', c.action_key)), '[]'::jsonb));
$$;
revoke all on function public.tienda_mis_permisos_financieros() from public, anon;
grant execute on function public.tienda_mis_permisos_financieros() to authenticated;

-- 2. Vendedores ------------------------------------------------------------------------------------------
create sequence if not exists public.tienda_vendedor_seq;
revoke all on sequence public.tienda_vendedor_seq from anon, authenticated;

create table if not exists public.tienda_vendedores (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique check (codigo ~ '^V[0-9]{4,}$'),
  nombre_comercial text not null check (char_length(btrim(nombre_comercial)) between 1 and 120),
  nombre_legal text check (nombre_legal is null or char_length(nombre_legal) <= 200),
  contacto_nombre text check (contacto_nombre is null or char_length(contacto_nombre) <= 120),
  contacto_email text check (contacto_email is null or contacto_email ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  contacto_telefono text check (contacto_telefono is null or char_length(contacto_telefono) <= 40),
  telefono_publico text check (telefono_publico is null or char_length(telefono_publico) <= 40),
  instrucciones_pago text check (instrucciones_pago is null or char_length(instrucciones_pago) <= 1000),
  pais text not null default 'DO' check (pais ~ '^[A-Z]{2}$'),
  moneda text not null default 'DOP' check (moneda ~ '^[A-Z]{3}$'),
  identificacion_fiscal text check (identificacion_fiscal is null or char_length(identificacion_fiscal) <= 40),
  acuerdo_referencia text check (acuerdo_referencia is null or char_length(acuerdo_referencia) <= 200),
  acuerdo_fecha date,
  acuerdo_notas text check (acuerdo_notas is null or char_length(acuerdo_notas) <= 2000),
  frecuencia_liquidacion text not null default 'a_demanda'
    check (frecuencia_liquidacion in ('a_demanda', 'semanal', 'quincenal', 'mensual', 'trimestral', 'otra')),
  condiciones_liquidacion text check (condiciones_liquidacion is null or char_length(condiciones_liquidacion) <= 1000),
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
create unique index if not exists tienda_vendedores_nombre_idx on public.tienda_vendedores (lower(btrim(nombre_comercial)));

alter table public.tienda_vendedores enable row level security;
revoke all on public.tienda_vendedores from anon, authenticated;
grant select on public.tienda_vendedores to authenticated;
drop policy if exists "store vendors read" on public.tienda_vendedores;
create policy "store vendors read" on public.tienda_vendedores for select to authenticated
  using (public.has_admin_module_permission('store_vendors', 'view') or public.has_admin_module_permission('store_vendors', 'manage')
         or public.has_admin_module_permission('store_finance', 'view') or public.has_admin_module_permission('store_finance', 'contributions'));

-- Lista mínima para elegir vendedor al editar artículos (sin datos personales ni fiscales).
create or replace function public.tienda_vendedores_opciones() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.has_admin_module_permission('store_articles', 'view') or public.has_admin_module_permission('store_vendors', 'view')
          or public.has_admin_module_permission('store_vendors', 'manage')) then
    raise exception 'No tienes permiso para consultar vendedores.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'codigo', v.codigo, 'nombre', v.nombre_comercial, 'activo', v.activo)
                                    order by v.activo desc, v.nombre_comercial) from public.tienda_vendedores v), '[]'::jsonb);
end; $$;
revoke all on function public.tienda_vendedores_opciones() from public, anon;
grant execute on function public.tienda_vendedores_opciones() to authenticated;

-- Crear o editar (p_id null = crear). Auditoría con valores anteriores/posteriores de los campos NO personales;
-- de los personales (contacto, identificación fiscal, nombre legal) solo consta que cambiaron.
create or replace function public.tienda_vendedor_guardar(p_id uuid, p_datos jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v public.tienda_vendedores%rowtype; antes jsonb; despues jsonb; cambios jsonb := '{}'::jsonb; k text;
  personales text[] := array['nombre_legal', 'contacto_nombre', 'contacto_email', 'contacto_telefono', 'identificacion_fiscal', 'telefono_publico', 'instrucciones_pago', 'acuerdo_notas'];
  campos text[] := array['nombre_comercial', 'nombre_legal', 'contacto_nombre', 'contacto_email', 'contacto_telefono', 'telefono_publico',
                         'instrucciones_pago', 'pais', 'moneda', 'identificacion_fiscal', 'acuerdo_referencia', 'acuerdo_fecha', 'acuerdo_notas',
                         'frecuencia_liquidacion', 'condiciones_liquidacion'];
  t text;
begin
  if not public.has_admin_module_permission('store_vendors', 'manage') then
    raise exception 'No tienes permiso para administrar vendedores.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_datos) <> 'object' then raise exception 'Datos del vendedor no válidos.' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_datos) loop
    if not (k = any(campos)) then raise exception 'Campo no admitido: %.', k using errcode = '22023'; end if;
  end loop;
  -- Texto vacío = sin dato.
  t := nullif(btrim(coalesce(p_datos ->> 'nombre_comercial', '')), '');
  if p_id is null then
    if t is null then raise exception 'El nombre comercial es obligatorio.' using errcode = '22023'; end if;
    -- Código estable y único: si alguno ya existe (alta manual o restauración), se salta.
    loop
      k := 'V' || lpad(nextval('public.tienda_vendedor_seq')::text, 4, '0');
      exit when not exists (select 1 from public.tienda_vendedores where codigo = k);
    end loop;
    insert into public.tienda_vendedores (codigo, nombre_comercial) values (k, t) returning * into v;
    antes := '{}'::jsonb;
  else
    select * into v from public.tienda_vendedores where id = p_id for update;
    if not found then raise exception 'El vendedor no existe.'; end if;
    antes := to_jsonb(v);
  end if;
  update public.tienda_vendedores set
    nombre_comercial = case when p_datos ? 'nombre_comercial' then coalesce(t, nombre_comercial) else nombre_comercial end,
    nombre_legal = case when p_datos ? 'nombre_legal' then nullif(btrim(p_datos ->> 'nombre_legal'), '') else nombre_legal end,
    contacto_nombre = case when p_datos ? 'contacto_nombre' then nullif(btrim(p_datos ->> 'contacto_nombre'), '') else contacto_nombre end,
    contacto_email = case when p_datos ? 'contacto_email' then nullif(lower(btrim(p_datos ->> 'contacto_email')), '') else contacto_email end,
    contacto_telefono = case when p_datos ? 'contacto_telefono' then nullif(btrim(p_datos ->> 'contacto_telefono'), '') else contacto_telefono end,
    telefono_publico = case when p_datos ? 'telefono_publico' then nullif(btrim(p_datos ->> 'telefono_publico'), '') else telefono_publico end,
    instrucciones_pago = case when p_datos ? 'instrucciones_pago' then nullif(btrim(p_datos ->> 'instrucciones_pago'), '') else instrucciones_pago end,
    pais = case when p_datos ? 'pais' then upper(btrim(p_datos ->> 'pais')) else pais end,
    moneda = case when p_datos ? 'moneda' then upper(btrim(p_datos ->> 'moneda')) else moneda end,
    identificacion_fiscal = case when p_datos ? 'identificacion_fiscal' then nullif(btrim(p_datos ->> 'identificacion_fiscal'), '') else identificacion_fiscal end,
    acuerdo_referencia = case when p_datos ? 'acuerdo_referencia' then nullif(btrim(p_datos ->> 'acuerdo_referencia'), '') else acuerdo_referencia end,
    acuerdo_fecha = case when p_datos ? 'acuerdo_fecha' then nullif(btrim(p_datos ->> 'acuerdo_fecha'), '')::date else acuerdo_fecha end,
    acuerdo_notas = case when p_datos ? 'acuerdo_notas' then nullif(btrim(p_datos ->> 'acuerdo_notas'), '') else acuerdo_notas end,
    frecuencia_liquidacion = case when p_datos ? 'frecuencia_liquidacion' then btrim(p_datos ->> 'frecuencia_liquidacion') else frecuencia_liquidacion end,
    condiciones_liquidacion = case when p_datos ? 'condiciones_liquidacion' then nullif(btrim(p_datos ->> 'condiciones_liquidacion'), '') else condiciones_liquidacion end,
    updated_at = now(), updated_by = auth.uid()
  where id = v.id returning * into v;
  despues := to_jsonb(v);
  for k in select unnest(campos) loop
    if (antes -> k) is distinct from (despues -> k) then
      cambios := cambios || jsonb_build_object(k, case when k = any(personales) then to_jsonb('modificado'::text)
                                                     else jsonb_build_object('antes', antes -> k, 'despues', despues -> k) end);
    end if;
  end loop;
  perform public.tienda_auditar(case when p_id is null then 'vendedor.creado' else 'vendedor.modificado' end, 'tienda_vendedores', v.id::text,
    jsonb_build_object('codigo', v.codigo, 'cambios', cambios));
  return v.id;
end; $$;
revoke all on function public.tienda_vendedor_guardar(uuid, jsonb) from public, anon;
grant execute on function public.tienda_vendedor_guardar(uuid, jsonb) to authenticated;

-- Activar / desactivar. Desactivar impide nuevas ventas de sus artículos; las operaciones existentes siguen accesibles.
create or replace function public.tienda_vendedor_activar(p_id uuid, p_activo boolean, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.tienda_vendedores%rowtype;
begin
  if not public.has_admin_module_permission('store_vendors', 'manage') then
    raise exception 'No tienes permiso para administrar vendedores.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 3 then raise exception 'Indica el motivo.' using errcode = '22023'; end if;
  select * into v from public.tienda_vendedores where id = p_id for update;
  if not found then raise exception 'El vendedor no existe.'; end if;
  if v.activo = p_activo then raise exception 'El vendedor ya está %.', case when p_activo then 'activo' else 'inactivo' end; end if;
  update public.tienda_vendedores set activo = p_activo, updated_at = now(), updated_by = auth.uid() where id = p_id;
  perform public.tienda_auditar(case when p_activo then 'vendedor.activado' else 'vendedor.desactivado' end, 'tienda_vendedores', p_id::text,
    jsonb_build_object('codigo', v.codigo, 'motivo', left(btrim(p_motivo), 300)));
end; $$;
revoke all on function public.tienda_vendedor_activar(uuid, boolean, text) from public, anon;
grant execute on function public.tienda_vendedor_activar(uuid, boolean, text) to authenticated;

-- 3. Artículos ↔ vendedor ----------------------------------------------------------------------------------
alter table public.tienda_articulos add column if not exists vendedor_id uuid references public.tienda_vendedores(id) on delete restrict;
create index if not exists tienda_articulos_vendedor_idx on public.tienda_articulos (vendedor_id);

-- Publicar exige un vendedor ACTIVO. Se comprueba al pasar a visible (desde borrador/desactivado), al crear visible y al cambiar
-- de vendedor siendo visible. El paso automático publicado↔agotado (inventario) no se bloquea. Vale también para service_role.
create or replace function public.tienda_validar_vendedor_articulo() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  will_live boolean := new.estado in ('publicado', 'agotado');
  was_live boolean := tg_op = 'UPDATE' and old.estado in ('publicado', 'agotado');
begin
  if will_live and (not was_live or new.vendedor_id is distinct from old.vendedor_id) then
    if new.vendedor_id is null then
      raise exception 'Para publicar, el artículo necesita un vendedor asignado.' using errcode = '23514';
    end if;
    if not exists (select 1 from public.tienda_vendedores where id = new.vendedor_id and activo) then
      raise exception 'Para publicar, el vendedor del artículo debe estar activo.' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'UPDATE' and new.vendedor_id is distinct from old.vendedor_id then
    perform public.tienda_auditar('articulo.vendedor', 'tienda_articulos', new.id::text,
      jsonb_build_object('sku', new.sku, 'antes', old.vendedor_id, 'despues', new.vendedor_id));
  end if;
  return new;
end; $$;
revoke all on function public.tienda_validar_vendedor_articulo() from public, anon, authenticated;
drop trigger if exists tienda_articulos_validar_vendedor on public.tienda_articulos;
create trigger tienda_articulos_validar_vendedor before insert or update on public.tienda_articulos
  for each row execute function public.tienda_validar_vendedor_articulo();

-- Revisión de artículos sin vendedor (anteriores a RC6) y asignación administrativa con motivo.
create or replace function public.tienda_articulos_sin_vendedor() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_admin_module_permission('store_articles', 'view') then
    raise exception 'No tienes permiso para consultar artículos.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'sku', a.sku, 'nombre', a.nombre, 'estado', a.estado,
           'ventas', (select count(*) from public.tienda_orden_lineas l where l.articulo_id = a.id)) order by a.nombre)
           from public.tienda_articulos a where a.vendedor_id is null), '[]'::jsonb);
end; $$;
revoke all on function public.tienda_articulos_sin_vendedor() from public, anon;
grant execute on function public.tienda_articulos_sin_vendedor() to authenticated;

create or replace function public.tienda_asignar_vendedor_articulo(p_articulo uuid, p_vendedor uuid, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.tienda_articulos%rowtype;
begin
  if not public.has_admin_module_permission('store_articles', 'edit') then
    raise exception 'No tienes permiso para modificar artículos.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indica el motivo de la asignación.' using errcode = '22023'; end if;
  select * into a from public.tienda_articulos where id = p_articulo for update;
  if not found then raise exception 'El artículo no existe.'; end if;
  if not exists (select 1 from public.tienda_vendedores where id = p_vendedor) then raise exception 'El vendedor no existe.'; end if;
  update public.tienda_articulos set vendedor_id = p_vendedor where id = p_articulo;
  perform public.tienda_auditar('articulo.vendedor_asignado', 'tienda_articulos', p_articulo::text,
    jsonb_build_object('sku', a.sku, 'antes', a.vendedor_id, 'despues', p_vendedor, 'motivo', left(btrim(p_motivo), 300)));
end; $$;
revoke all on function public.tienda_asignar_vendedor_articulo(uuid, uuid, text) from public, anon;
grant execute on function public.tienda_asignar_vendedor_articulo(uuid, uuid, text) to authenticated;

-- 4. Catálogo público: solo artículos con vendedor ACTIVO; expone el nombre comercial (nunca datos internos).
create or replace function public.tienda_catalogo(p_busqueda text default null, p_categoria uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(item order by nombre), '[]'::jsonb) from (
    select a.nombre,
      jsonb_build_object(
        'id', a.id, 'nombre', a.nombre, 'descripcion', a.descripcion, 'categoria_id', a.categoria_id,
        'precio', a.precio, 'descuento_pct', a.descuento_pct, 'itbis_pct', a.itbis_pct,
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
$$;
revoke all on function public.tienda_catalogo(text, uuid) from public;
grant execute on function public.tienda_catalogo(text, uuid) to anon, authenticated;
