-- Tienda Solidaria · Mi Tienda Solidaria: colaboradores con acceso supervisado (DR-UX01 a DR-UX08).
-- Reutiliza la autenticación, la invitación (manage-users), los roles/permisos centrales (un rol más, sin RBAC paralelo) y la cola
-- de avisos de la tienda (tienda_notificaciones + notification_recipients). No cambia fórmulas financieras, ni la doble validación,
-- ni las claves financieras explícitas de RC8.1. Migración incremental: no borra datos.

-- =====================================================================================================================
-- 1. Permisos (catálogo central) y rol de sistema del colaborador
-- =====================================================================================================================
insert into public.admin_permission_catalog (permission_key, module_key, action_key, label) values
  ('store_portal.access', 'store_portal', 'access', 'Acceder a Mi Tienda Solidaria (cuenta de colaborador)'),
  ('store_articles.review', 'store_articles', 'review', 'Revisar, aprobar y rechazar artículos de colaboradores'),
  ('store_agreements.manage', 'store_agreements', 'manage', 'Modificar acuerdos de aporte solidario (modalidad y porcentajes)')
on conflict (permission_key) do nothing;

insert into public.admin_roles (id, name, description, view_only, created_at, updated_at)
values ('00000000-0000-4000-8000-00000000c01a', 'Colaborador · Tienda Solidaria',
        'Rol de sistema: se asigna al aceptar la invitación de colaborador. Solo da acceso a Mi Tienda Solidaria (sus propias operaciones).', false, now(), now())
on conflict (id) do nothing;
insert into public.admin_role_permissions (role_id, permission_key) values ('00000000-0000-4000-8000-00000000c01a', 'store_portal.access')
on conflict do nothing;

create or replace function public.tienda_rol_colaborador() returns uuid language sql immutable as $$ select '00000000-0000-4000-8000-00000000c01a'::uuid $$;

-- Permiso vigente de OTRA persona (destinatarios de avisos): misma lógica que has_admin_module_permission, para un usuario dado.
create or replace function public.tienda_usuario_permiso(p_user uuid, p_key text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare r record; ov boolean; rol uuid;
begin
  if p_user is null or not exists (select 1 from public.admin_permission_catalog where permission_key = p_key) then return false; end if;
  if public.admin_es_permiso_financiero(p_key) then return public.admin_permiso_financiero_vigente(p_user, p_key); end if;
  select is_super_admin, is_revoked into r from public.user_roles where user_id = p_user;
  if not found or r.is_revoked then return false; end if;
  if r.is_super_admin then return true; end if;
  if split_part(p_key, '.', 2) <> 'view' and public.admin_user_is_view_only(p_user) then return false; end if;
  select allowed into ov from public.admin_user_permission_overrides where user_id = p_user and permission_key = p_key;
  if found then return ov; end if;
  select role_id into rol from public.admin_role_assignments where user_id = p_user;
  if not found then return false; end if;
  return exists (select 1 from public.admin_role_permissions where role_id = rol and permission_key = p_key);
end; $$;
revoke all on function public.tienda_usuario_permiso(uuid, text) from public, anon, authenticated;

-- =====================================================================================================================
-- 2. Ficha del colaborador: vínculo con la cuenta, acceso y datos de autogestión
-- =====================================================================================================================
alter table public.tienda_vendedores add column if not exists user_id uuid references auth.users(id) on delete set null;
alter table public.tienda_vendedores add column if not exists acceso_estado text not null default 'sin_acceso';
alter table public.tienda_vendedores add column if not exists logo_url text;
alter table public.tienda_vendedores add column if not exists descripcion_comercial text;
alter table public.tienda_vendedores add column if not exists direccion text;
alter table public.tienda_vendedores add column if not exists redes jsonb not null default '{}'::jsonb;
alter table public.tienda_vendedores add column if not exists datos_bancarios text;
alter table public.tienda_vendedores add column if not exists perfil_pendiente jsonb;
alter table public.tienda_vendedores add column if not exists perfil_pendiente_at timestamptz;
alter table public.tienda_vendedores add column if not exists perfil_revision_motivo text;
create unique index if not exists tienda_vendedores_user_unico on public.tienda_vendedores (user_id) where user_id is not null;
alter table public.tienda_vendedores drop constraint if exists tienda_vendedores_acceso_estado_check;
alter table public.tienda_vendedores add constraint tienda_vendedores_acceso_estado_check check (acceso_estado in ('sin_acceso', 'invitado', 'activo', 'suspendido'));
alter table public.tienda_vendedores drop constraint if exists tienda_vendedores_textos_colab_check;
alter table public.tienda_vendedores add constraint tienda_vendedores_textos_colab_check check (
  (descripcion_comercial is null or char_length(descripcion_comercial) <= 1000) and (direccion is null or char_length(direccion) <= 300)
  and (datos_bancarios is null or char_length(datos_bancarios) <= 500) and (logo_url is null or char_length(logo_url) <= 500));

-- Invitaciones de colaborador: de uso único, con caducidad y revocables. La identidad se fija al invitar (user_id), no por correo.
create table if not exists public.tienda_colab_invitaciones (
  id uuid primary key default gen_random_uuid(),
  vendedor_id uuid not null references public.tienda_vendedores(id),
  user_id uuid not null references auth.users(id),
  email text not null,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'usada', 'revocada', 'expirada', 'bloqueada')),
  cuenta_existente boolean not null default false,
  expira_at timestamptz not null default now() + interval '7 days',
  created_by uuid, created_at timestamptz not null default now(),
  usada_at timestamptz, revocada_at timestamptz, revocada_por uuid, motivo text
);
create unique index if not exists tienda_colab_inv_pendiente_unica on public.tienda_colab_invitaciones (vendedor_id) where estado = 'pendiente';
alter table public.tienda_colab_invitaciones enable row level security;   -- sin políticas: solo mediante funciones

-- Colaborador vinculado, con acceso activo, ficha activa y el permiso del portal (rol de sistema). Si no, null.
create or replace function public.tienda_mi_vendedor()
returns uuid language sql stable security definer set search_path = '' as $$
  select v.id from public.tienda_vendedores v
   where v.user_id = auth.uid() and v.activo and v.acceso_estado = 'activo'
     and public.has_admin_module_permission('store_portal', 'access')
$$;
create or replace function public.tienda_portal_exigir()
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v uuid := public.tienda_mi_vendedor();
begin
  if v is null then raise exception 'Tu cuenta no tiene acceso activo a Mi Tienda Solidaria.' using errcode = '42501'; end if;
  return v;
end; $$;
grant execute on function public.tienda_mi_vendedor() to authenticated;
revoke all on function public.tienda_portal_exigir() from public, anon;
grant execute on function public.tienda_portal_exigir() to authenticated;

-- =====================================================================================================================
-- 3. Artículos: revisión selectiva y protección del ITBIS / aporte
-- =====================================================================================================================
alter table public.tienda_articulos add column if not exists revision_estado text not null default 'ninguna';
alter table public.tienda_articulos add column if not exists revision_motivo text;
alter table public.tienda_articulos add column if not exists contenido_pendiente jsonb;
alter table public.tienda_articulos add column if not exists enviado_revision_at timestamptz;
alter table public.tienda_articulos add column if not exists aprobado_at timestamptz;
alter table public.tienda_articulos add column if not exists aprobado_por uuid;
alter table public.tienda_articulos add column if not exists creado_por_colaborador boolean not null default false;
alter table public.tienda_articulos drop constraint if exists tienda_articulos_revision_check;
alter table public.tienda_articulos add constraint tienda_articulos_revision_check check (revision_estado in ('ninguna', 'pendiente', 'rechazada'));
-- Artículos ya publicados antes de esta versión: cuentan como aprobados.
update public.tienda_articulos set aprobado_at = coalesce(aprobado_at, updated_at, created_at) where estado in ('publicado', 'agotado') and aprobado_at is null;
-- El aporte puede quedar sin fijar mientras el artículo no se publica (lo fija quien tiene el permiso de acuerdos).
alter table public.tienda_articulos alter column aporte_pct drop not null;
alter table public.tienda_articulos drop constraint if exists tienda_articulos_aporte_publicado_check;
alter table public.tienda_articulos add constraint tienda_articulos_aporte_publicado_check check (estado not in ('publicado', 'agotado') or aporte_pct is not null);

-- DR-UX04: el porcentaje de aporte de un artículo solo cambia (a) por el acuerdo general del colaborador o (b) por
-- tienda_articulo_aporte_fijar (permiso de acuerdos + justificación). Las altas internas del servicio (auth.uid() nulo) no se tocan.
create or replace function public.tienda_articulo_aporte_guardia()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v record;
begin
  if auth.uid() is null or coalesce(current_setting('tienda.aporte_autorizado', true), '') = 'on' then return new; end if;
  if tg_op = 'UPDATE' and new.aporte_pct is not distinct from old.aporte_pct then return new; end if;
  if tg_op = 'INSERT' and new.aporte_pct is null then return new; end if;
  select aporte_modo, aporte_pct into v from public.tienda_vendedores where id = new.vendedor_id;
  if found and v.aporte_modo = 'general' and new.aporte_pct = v.aporte_pct then return new; end if;
  raise exception 'El aporte solidario solo lo modifica quien tiene el permiso de acuerdos, con una justificación.' using errcode = '42501';
end; $$;
drop trigger if exists tienda_articulos_aporte_guardia on public.tienda_articulos;
create trigger tienda_articulos_aporte_guardia before insert or update on public.tienda_articulos
  for each row execute function public.tienda_articulo_aporte_guardia();

-- =====================================================================================================================
-- 4. Operaciones: declaraciones del colaborador (no cambian el estado oficial)
-- =====================================================================================================================
alter table public.tienda_orden_vendedores add column if not exists colab_pago_declarado_at timestamptz;
alter table public.tienda_orden_vendedores add column if not exists colab_pago_referencia text;
alter table public.tienda_orden_vendedores add column if not exists colab_entrega_declarada_at timestamptz;
alter table public.tienda_orden_vendedores add column if not exists colab_cancelacion_solicitada_at timestamptz;
alter table public.tienda_orden_vendedores add column if not exists colab_reembolso_solicitado_at timestamptz;
alter table public.tienda_orden_vendedores add column if not exists colab_nota text;

-- Aportes informados por el colaborador con su justificante (MCP930 los registra como cobro con la doble validación existente).
create table if not exists public.tienda_aportes_declarados (
  id uuid primary key default gen_random_uuid(),
  liquidacion_id uuid not null references public.tienda_liquidaciones_vendedor(id),
  vendedor_id uuid not null references public.tienda_vendedores(id),
  importe numeric(12,2) not null check (importe > 0),
  fecha date not null,
  referencia text check (referencia is null or char_length(referencia) <= 200),
  storage_path text not null, nombre_archivo text not null,
  estado text not null default 'presentado' check (estado in ('presentado', 'procesado', 'rechazado')),
  conciliacion_id uuid references public.tienda_conciliaciones(id),
  motivo text, revisado_por uuid, revisado_at timestamptz,
  created_by uuid not null, created_at timestamptz not null default now()
);
alter table public.tienda_aportes_declarados enable row level security;   -- solo mediante funciones

-- =====================================================================================================================
-- 5. Avisos: misma cola de la tienda, con avisos internos por usuario y destinatarios por evento
-- =====================================================================================================================
alter table public.tienda_notificaciones add column if not exists user_id uuid;
alter table public.tienda_notificaciones add column if not exists titulo text;
alter table public.tienda_notificaciones add column if not exists cuerpo text;
alter table public.tienda_notificaciones add column if not exists leida_at timestamptz;
alter table public.tienda_notificaciones drop constraint if exists tienda_notificaciones_tipo_check;
alter table public.tienda_notificaciones add constraint tienda_notificaciones_tipo_check check (tipo in ('administracion', 'comprador', 'vendedor', 'interno', 'equipo'));
create index if not exists tienda_notificaciones_usuario_idx on public.tienda_notificaciones (user_id, created_at desc) where tipo = 'interno';

alter table public.notification_recipients add column if not exists evento text;
alter table public.notification_recipients add column if not exists user_id uuid references auth.users(id) on delete cascade;
drop index if exists public.notification_recipients_unique;
create unique index notification_recipients_unique on public.notification_recipients (form, coalesce(comunidad, '*'), coalesce(evento, '*'), lower(email));

create or replace function public.tienda_eventos_aviso()
returns table (evento text, etiqueta text, permiso text) language sql immutable as $$
  values ('nuevo_pedido', 'Nuevo pedido', 'store_orders.view'), ('pago_confirmado', 'Pago confirmado o informado', 'store_orders.view'),
         ('pedido_entregado', 'Pedido entregado o informado', 'store_orders.view'), ('cancelacion', 'Cancelación (o solicitud)', 'store_orders.view'),
         ('reembolso', 'Reembolso (o solicitud)', 'store_orders.view'), ('stock_bajo', 'Stock bajo', 'store_articles.view'),
         ('articulo_pendiente', 'Artículo pendiente de aprobación', 'store_articles.review'), ('articulo_aprobado', 'Artículo aprobado', 'store_articles.view'),
         ('articulo_rechazado', 'Artículo rechazado', 'store_articles.view'), ('acuerdo_modificado', 'Modificación del acuerdo solidario', 'store_vendors.view'),
         ('aporte_pendiente', 'Aporte pendiente (exigible o informado)', 'store_finance.view'), ('liquidacion_preparada', 'Liquidación preparada', 'store_finance.view'),
         ('liquidacion_pendiente_validacion', 'Liquidación pendiente de validación', 'store_finance.view'), ('liquidacion_confirmada', 'Liquidación confirmada', 'store_finance.view')
$$;

-- Emite un evento: avisos internos (centro de avisos + correo) a los destinatarios configurados que conservan el permiso del
-- evento (si lo perdieron, su suscripción se desactiva) y aviso interno al colaborador afectado. Sin duplicados (clave única).
create or replace function public.tienda_aviso_emitir(p_evento text, p_titulo text, p_cuerpo text, p_clave text, p_vendedor uuid default null, p_colaborador boolean default true, p_correo boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare r record; perm text; colab uuid; correo text;
begin
  select e.permiso into perm from public.tienda_eventos_aviso() e where e.evento = p_evento;
  if perm is null then raise exception 'Evento de aviso desconocido: %', p_evento; end if;
  for r in select * from public.notification_recipients where form = 'store' and active and evento = p_evento loop
    if r.user_id is not null then
      if not public.tienda_usuario_permiso(r.user_id, perm) then
        update public.notification_recipients set active = false where id = r.id;
        perform public.tienda_auditar('aviso.destinatario_revocado', 'notification_recipients', r.id::text, jsonb_build_object('evento', p_evento, 'motivo', 'sin permiso ' || perm));
        continue;
      end if;
      insert into public.tienda_notificaciones (tipo, destinatario, user_id, evento, titulo, cuerpo, estado, clave, vendedor_id, datos)
      values ('interno', 'Mis avisos', r.user_id, p_evento, p_titulo, p_cuerpo, 'enviada', 'int:' || r.user_id || ':' || p_evento || ':' || p_clave, p_vendedor, jsonb_build_object('generico', true))
      on conflict do nothing;
    end if;
    correo := lower(btrim(r.email));
    if p_correo and correo ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
      insert into public.tienda_notificaciones (tipo, destinatario, evento, titulo, cuerpo, estado, clave, vendedor_id, datos)
      values ('equipo', correo, p_evento, p_titulo, p_cuerpo, 'pendiente', 'eq:' || correo || ':' || p_evento || ':' || p_clave, p_vendedor,
              jsonb_build_object('generico', true, 'titulo', p_titulo, 'cuerpo', p_cuerpo))
      on conflict do nothing;
    end if;
  end loop;
  if p_colaborador and p_vendedor is not null then
    select user_id into colab from public.tienda_vendedores where id = p_vendedor and acceso_estado = 'activo';
    if colab is not null then
      insert into public.tienda_notificaciones (tipo, destinatario, user_id, evento, titulo, cuerpo, estado, clave, vendedor_id, datos)
      values ('interno', 'Mis avisos', colab, p_evento, p_titulo, p_cuerpo, 'enviada', 'int:' || colab || ':' || p_evento || ':' || p_clave, p_vendedor, jsonb_build_object('generico', true))
      on conflict do nothing;
    end if;
  end if;
end; $$;
revoke all on function public.tienda_aviso_emitir(text, text, text, text, uuid, boolean, boolean) from public, anon, authenticated;

-- Correo directo al colaborador para eventos nuevos (artículo, acuerdo, perfil), por la cola existente de colaboradores.
create or replace function public.tienda_aviso_correo_colaborador(p_vendedor uuid, p_evento text, p_titulo text, p_cuerpo text, p_clave text)
returns void language plpgsql security definer set search_path = '' as $$
declare v record;
begin
  select contacto_email, nombre_comercial into v from public.tienda_vendedores where id = p_vendedor;
  if v.contacto_email is null then return; end if;
  insert into public.tienda_notificaciones (tipo, destinatario, evento, estado, clave, vendedor_id, datos, titulo, cuerpo)
  values ('vendedor', v.contacto_email, p_evento, 'pendiente', 'col:' || p_evento || ':' || p_clave, p_vendedor,
          jsonb_build_object('generico', true, 'titulo', p_titulo, 'cuerpo', p_cuerpo, 'vendedor', v.nombre_comercial), p_titulo, p_cuerpo)
  on conflict do nothing;
end; $$;
revoke all on function public.tienda_aviso_correo_colaborador(uuid, text, text, text, text) from public, anon, authenticated;

-- Centro de avisos de cada usuario (personal de MCP930 o colaborador): solo sus avisos internos.
create or replace function public.tienda_mis_avisos(p_limite integer default 50)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'evento', n.evento, 'titulo', n.titulo, 'cuerpo', n.cuerpo, 'fecha', n.created_at, 'leida', n.leida_at is not null)
         order by n.created_at desc), '[]'::jsonb)
    from (select * from public.tienda_notificaciones where tipo = 'interno' and user_id = auth.uid() order by created_at desc limit greatest(1, least(coalesce(p_limite, 50), 200))) n
$$;
create or replace function public.tienda_mis_avisos_leer(p_id uuid default null)
returns void language sql security definer set search_path = '' as $$
  update public.tienda_notificaciones set leida_at = now() where tipo = 'interno' and user_id = auth.uid() and leida_at is null and (p_id is null or id = p_id)
$$;
grant execute on function public.tienda_mis_avisos(integer) to authenticated;
grant execute on function public.tienda_mis_avisos_leer(uuid) to authenticated;

-- =====================================================================================================================
-- 6. Invitación, activación, suspensión (DR-UX08)
-- =====================================================================================================================
-- La crea la función manage-users (acción invite_collaborator, solo superadministradora, como toda invitación) tras invitar
-- la cuenta con el servicio existente o seleccionar una cuenta existente. Nunca se llama desde el navegador.
create or replace function public.tienda_colab_invitacion_crear(p_vendedor uuid, p_user uuid, p_email text, p_por uuid, p_cuenta_existente boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v record; inv uuid;
begin
  select * into v from public.tienda_vendedores where id = p_vendedor for update;
  if not found then raise exception 'El colaborador no existe.'; end if;
  if not v.activo then raise exception 'El colaborador está desactivado: actívalo antes de invitarlo.'; end if;
  if v.user_id is not null then raise exception 'Este colaborador ya tiene una cuenta vinculada.'; end if;
  if exists (select 1 from public.tienda_vendedores where user_id = p_user) then
    raise exception 'Esa cuenta ya está vinculada a otro colaborador. Una cuenta solo puede vincularse a una ficha (decisión del propietario).';
  end if;
  update public.tienda_colab_invitaciones set estado = 'revocada', revocada_at = now(), revocada_por = p_por, motivo = 'Sustituida por una invitación nueva'
   where vendedor_id = p_vendedor and estado = 'pendiente';
  insert into public.tienda_colab_invitaciones (vendedor_id, user_id, email, created_by, cuenta_existente)
  values (p_vendedor, p_user, lower(btrim(p_email)), p_por, coalesce(p_cuenta_existente, false)) returning id into inv;
  update public.tienda_vendedores set acceso_estado = 'invitado' where id = p_vendedor and acceso_estado <> 'suspendido';
  insert into public.tienda_auditoria (user_id, accion, entidad, entidad_id, detalle)
  values (p_por, 'colaborador.invitado', 'tienda_vendedores', p_vendedor::text, jsonb_build_object('invitacion', inv, 'email', lower(btrim(p_email)), 'cuenta_existente', p_cuenta_existente));
  return inv;
end; $$;
revoke all on function public.tienda_colab_invitacion_crear(uuid, uuid, text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.tienda_colab_invitacion_crear(uuid, uuid, text, uuid, boolean) to service_role;

create or replace function public.tienda_colab_invitacion_revocar(p_id uuid, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare i record;
begin
  if not public.has_admin_module_permission('store_vendors', 'manage') then raise exception 'No tienes permiso para gestionar colaboradores.' using errcode = '42501'; end if;
  select * into i from public.tienda_colab_invitaciones where id = p_id for update;
  if not found or i.estado <> 'pendiente' then raise exception 'La invitación no está pendiente.'; end if;
  update public.tienda_colab_invitaciones set estado = 'revocada', revocada_at = now(), revocada_por = auth.uid(), motivo = nullif(btrim(coalesce(p_motivo, '')), '') where id = p_id;
  update public.tienda_vendedores set acceso_estado = 'sin_acceso' where id = i.vendedor_id and acceso_estado = 'invitado';
  perform public.tienda_auditar('colaborador.invitacion_revocada', 'tienda_vendedores', i.vendedor_id::text, jsonb_build_object('invitacion', p_id, 'motivo', p_motivo));
end; $$;
grant execute on function public.tienda_colab_invitacion_revocar(uuid, text) to authenticated;

create or replace function public.tienda_colab_acceso_admin(p_vendedor uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.has_admin_module_permission('store_vendors', 'view') or public.has_admin_module_permission('store_vendors', 'manage')) then
    raise exception 'No tienes permiso para consultar colaboradores.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'acceso_estado', (select acceso_estado from public.tienda_vendedores where id = p_vendedor),
    'cuenta', (select jsonb_build_object('email', u.email, 'nombre', ur.nombre) from public.tienda_vendedores v join auth.users u on u.id = v.user_id
                 left join public.user_roles ur on ur.user_id = u.id where v.id = p_vendedor),
    'invitaciones', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'estado',
                       case when i.estado = 'pendiente' and i.expira_at < now() then 'expirada' else i.estado end,
                       'expira_at', i.expira_at, 'created_at', i.created_at, 'usada_at', i.usada_at, 'motivo', i.motivo, 'cuenta_existente', i.cuenta_existente) order by i.created_at desc)
                     from public.tienda_colab_invitaciones i where i.vendedor_id = p_vendedor), '[]'::jsonb));
end; $$;
grant execute on function public.tienda_colab_acceso_admin(uuid) to authenticated;

-- Invitación pendiente de la cuenta que inició sesión (para aceptarla en Mi Tienda Solidaria).
create or replace function public.tienda_colab_mi_invitacion()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', i.id, 'colaborador', v.nombre_comercial, 'codigo', v.codigo, 'expira_at', i.expira_at, 'vigente', i.expira_at > now())
    from public.tienda_colab_invitaciones i join public.tienda_vendedores v on v.id = i.vendedor_id
   where i.user_id = auth.uid() and i.estado = 'pendiente' order by i.created_at desc limit 1
$$;
grant execute on function public.tienda_colab_mi_invitacion() to authenticated;

-- Aceptación: solo la cuenta invitada, una vez, antes de caducar. Casos ambiguos → bloqueo y decisión del propietario.
-- Devuelve {vendedor} al vincular, o {bloqueada, mensaje} en un caso ambiguo (sin excepción: el bloqueo y su auditoría persisten).
drop function if exists public.tienda_colab_aceptar(uuid);
create or replace function public.tienda_colab_aceptar(p_invitacion uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare i record; v record; uid uuid := auth.uid(); conflicto text;
begin
  if uid is null then raise exception 'Inicia sesión para aceptar la invitación.' using errcode = '42501'; end if;
  select * into i from public.tienda_colab_invitaciones where id = p_invitacion for update;
  if not found or i.user_id <> uid then raise exception 'Esta invitación no corresponde a tu cuenta.' using errcode = '42501'; end if;
  if i.estado = 'usada' then raise exception 'Esta invitación ya se utilizó.' using errcode = '22023'; end if;
  if i.estado <> 'pendiente' then raise exception 'Esta invitación ya no es válida (%).', i.estado using errcode = '22023'; end if;
  if i.expira_at < now() then
    update public.tienda_colab_invitaciones set estado = 'expirada' where id = p_invitacion;
    raise exception 'La invitación caducó. Pide a MCP930 una nueva.' using errcode = '22023';
  end if;
  select * into v from public.tienda_vendedores where id = i.vendedor_id for update;
  if not v.activo then raise exception 'El colaborador está desactivado.' using errcode = '42501'; end if;
  -- Casos ambiguos: no se inventan reglas; se bloquea y queda para el propietario.
  if v.user_id is not null and v.user_id <> uid then conflicto := 'la ficha ya está vinculada a otra cuenta';
  elsif exists (select 1 from public.tienda_vendedores where user_id = uid and id <> v.id) then conflicto := 'la cuenta ya está vinculada a otra ficha de colaborador';
  elsif exists (select 1 from public.user_roles where user_id = uid and is_super_admin) then conflicto := 'la cuenta es de superadministradora';
  elsif exists (select 1 from public.admin_role_assignments where user_id = uid and role_id <> public.tienda_rol_colaborador()) then conflicto := 'la cuenta ya tiene un rol administrativo';
  elsif exists (select 1 from public.admin_user_permission_overrides where user_id = uid and allowed) then conflicto := 'la cuenta tiene permisos administrativos individuales';
  end if;
  if conflicto is not null then
    update public.tienda_colab_invitaciones set estado = 'bloqueada', motivo = conflicto where id = p_invitacion;
    perform public.tienda_auditar('colaborador.vinculacion_bloqueada', 'tienda_vendedores', v.id::text, jsonb_build_object('invitacion', p_invitacion, 'motivo', conflicto));
    return jsonb_build_object('bloqueada', true, 'mensaje', 'No se pudo vincular la cuenta: ' || conflicto || '. MCP930 revisará el caso y te avisará.');
  end if;
  insert into public.user_roles (user_id, email, nombre, is_super_admin, permissions, is_revoked)
  values (uid, i.email, v.nombre_comercial, false, array['read_only'], false) on conflict (user_id) do update set is_revoked = false where public.user_roles.is_super_admin = false;
  update public.tienda_vendedores set user_id = uid, acceso_estado = 'activo' where id = v.id;
  insert into public.admin_role_assignments (user_id, role_id, assigned_by) values (uid, public.tienda_rol_colaborador(), i.created_by)
  on conflict (user_id) do nothing;
  update public.tienda_colab_invitaciones set estado = 'usada', usada_at = now() where id = p_invitacion;
  perform public.tienda_auditar('colaborador.vinculado', 'tienda_vendedores', v.id::text, jsonb_build_object('invitacion', p_invitacion, 'usuario', uid));
  perform public.tienda_aviso_colaborador(v.id, 'acuerdo_modificado', 'Bienvenida a Mi Tienda Solidaria',
    'Tu cuenta quedó vinculada a ' || v.nombre_comercial || '. Ya puedes gestionar tus artículos, pedidos y aportes.', 'bienvenida:' || v.id);
  return jsonb_build_object('vendedor', v.id);
end; $$;
grant execute on function public.tienda_colab_aceptar(uuid) to authenticated;

-- Suspensión y reactivación controladas por MCP930 (el historial se conserva; el rol del portal se retira y se restituye).
create or replace function public.tienda_colab_acceso(p_vendedor uuid, p_activo boolean, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare v record;
begin
  if not public.has_admin_module_permission('store_vendors', 'manage') then raise exception 'No tienes permiso para gestionar colaboradores.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 10 then raise exception 'Indica el motivo (mínimo 10 caracteres).' using errcode = '22023'; end if;
  select * into v from public.tienda_vendedores where id = p_vendedor for update;
  if not found or v.user_id is null then raise exception 'El colaborador no tiene una cuenta vinculada.'; end if;
  if p_activo then
    if not v.activo then raise exception 'Activa primero la ficha del colaborador.'; end if;
    update public.tienda_vendedores set acceso_estado = 'activo' where id = p_vendedor;
    insert into public.admin_role_assignments (user_id, role_id, assigned_by) values (v.user_id, public.tienda_rol_colaborador(), auth.uid()) on conflict (user_id) do nothing;
  else
    update public.tienda_vendedores set acceso_estado = 'suspendido' where id = p_vendedor;
    delete from public.admin_role_assignments where user_id = v.user_id and role_id = public.tienda_rol_colaborador();
  end if;
  perform public.tienda_auditar(case when p_activo then 'colaborador.acceso_reactivado' else 'colaborador.acceso_suspendido' end, 'tienda_vendedores', p_vendedor::text,
    jsonb_build_object('motivo', p_motivo, 'usuario', v.user_id));
end; $$;
grant execute on function public.tienda_colab_acceso(uuid, boolean, text) to authenticated;

-- =====================================================================================================================
-- 7. Acuerdos solidarios (DR-UX04): permiso propio, justificación, auditoría antes/después y aviso al colaborador
-- =====================================================================================================================
create or replace function public.tienda_acuerdo_guardar(p_vendedor uuid, p_modo text, p_pct numeric, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare v record; nuevo numeric(5,2);
begin
  if not public.has_admin_module_permission('store_agreements', 'manage') then raise exception 'No tienes permiso para modificar acuerdos solidarios.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 10 then raise exception 'Indica la justificación (mínimo 10 caracteres).' using errcode = '22023'; end if;
  if p_modo not in ('general', 'por_articulo') then raise exception 'Modalidad no válida.' using errcode = '22023'; end if;
  nuevo := case when p_modo = 'general' then p_pct else null end;
  if p_modo = 'general' and not (nuevo > 0 and nuevo <= 100) then raise exception 'El porcentaje debe ser mayor que 0 %% y no superar el 100 %%.' using errcode = '22023'; end if;
  select * into v from public.tienda_vendedores where id = p_vendedor for update;
  if not found then raise exception 'El colaborador no existe.'; end if;
  if v.aporte_modo = p_modo and v.aporte_pct is not distinct from nuevo then return; end if;
  perform set_config('tienda.aporte_autorizado', 'on', true);
  update public.tienda_vendedores set aporte_modo = p_modo, aporte_pct = nuevo, updated_at = now(), updated_by = auth.uid() where id = p_vendedor;
  perform set_config('tienda.aporte_autorizado', '', true);
  perform public.tienda_auditar('acuerdo.modificado', 'tienda_vendedores', p_vendedor::text,
    jsonb_build_object('antes', jsonb_build_object('modo', v.aporte_modo, 'pct', v.aporte_pct), 'despues', jsonb_build_object('modo', p_modo, 'pct', nuevo), 'motivo', btrim(p_motivo)));
  perform public.tienda_aviso_emitir('acuerdo_modificado', 'Acuerdo solidario modificado · ' || v.nombre_comercial,
    case when p_modo = 'general' then 'Aporte solidario general: ' || trim(to_char(nuevo, 'FM990.99')) || ' %. ' else 'Aporte solidario por artículo. ' end
    || 'Se aplica a pedidos nuevos; los anteriores conservan su porcentaje. Motivo: ' || btrim(p_motivo), 'acuerdo:' || p_vendedor || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint, p_vendedor, true);
  perform public.tienda_aviso_correo_colaborador(p_vendedor, 'acuerdo_modificado', 'Tu acuerdo solidario con MCP930 cambió',
    case when p_modo = 'general' then 'Nuevo aporte solidario general: ' || trim(to_char(nuevo, 'FM990.99')) || ' %.' else 'Tu aporte solidario pasa a definirse por artículo.' end
    || ' Se aplica a pedidos nuevos. Motivo: ' || btrim(p_motivo), 'acuerdo:' || p_vendedor || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint);
end; $$;
grant execute on function public.tienda_acuerdo_guardar(uuid, text, numeric, text) to authenticated;

create or replace function public.tienda_articulo_aporte_fijar(p_articulo uuid, p_pct numeric, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare a record; modo text;
begin
  if not public.has_admin_module_permission('store_agreements', 'manage') then raise exception 'No tienes permiso para modificar acuerdos solidarios.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 10 then raise exception 'Indica la justificación (mínimo 10 caracteres).' using errcode = '22023'; end if;
  if not (p_pct > 0 and p_pct <= 100) then raise exception 'El porcentaje debe ser mayor que 0 %% y no superar el 100 %%.' using errcode = '22023'; end if;
  select * into a from public.tienda_articulos where id = p_articulo for update;
  if not found then raise exception 'El artículo no existe.'; end if;
  select aporte_modo into modo from public.tienda_vendedores where id = a.vendedor_id;
  if modo = 'general' then raise exception 'Este artículo sigue el acuerdo general de su colaborador: cámbialo en el acuerdo.' using errcode = '22023'; end if;
  if a.aporte_pct is not distinct from p_pct then return; end if;
  perform set_config('tienda.aporte_autorizado', 'on', true);
  update public.tienda_articulos set aporte_pct = p_pct where id = p_articulo;
  perform set_config('tienda.aporte_autorizado', '', true);
  perform public.tienda_auditar('acuerdo.articulo', 'tienda_articulos', p_articulo::text,
    jsonb_build_object('antes', a.aporte_pct, 'despues', p_pct, 'motivo', btrim(p_motivo), 'articulo', a.nombre));
  if a.vendedor_id is not null then
    perform public.tienda_aviso_emitir('acuerdo_modificado', 'Aporte solidario de «' || a.nombre || '»: ' || trim(to_char(p_pct, 'FM990.99')) || ' %',
      'Antes: ' || coalesce(trim(to_char(a.aporte_pct, 'FM990.99')) || ' %', 'sin fijar') || '. Se aplica a pedidos nuevos. Motivo: ' || btrim(p_motivo),
      'aporte-art:' || p_articulo || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint, a.vendedor_id, true);
  end if;
end; $$;
grant execute on function public.tienda_articulo_aporte_fijar(uuid, numeric, text) to authenticated;

-- Historial de un acuerdo (ficha del colaborador): quién, cuándo, antes, después y motivo.
create or replace function public.tienda_acuerdo_historial(p_vendedor uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.has_admin_module_permission('store_vendors', 'view') or public.tienda_mi_vendedor() = p_vendedor) then
    raise exception 'No tienes permiso para consultar este acuerdo.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('fecha', au.at, 'accion', au.accion, 'detalle', au.detalle,
           'responsable', coalesce(ur.nombre, ur.email, 'MCP930')) order by au.at desc)
    from public.tienda_auditoria au left join public.user_roles ur on ur.user_id = au.user_id
   where (au.entidad = 'tienda_vendedores' and au.entidad_id = p_vendedor::text and au.accion = 'acuerdo.modificado')
      or (au.entidad = 'tienda_articulos' and au.accion = 'acuerdo.articulo' and au.entidad_id in (select id::text from public.tienda_articulos where vendedor_id = p_vendedor))), '[]'::jsonb);
end; $$;
grant execute on function public.tienda_acuerdo_historial(uuid) to authenticated;

-- Aviso interno solo al colaborador (sin destinatarios internos).
create or replace function public.tienda_aviso_colaborador(p_vendedor uuid, p_evento text, p_titulo text, p_cuerpo text, p_clave text)
returns void language plpgsql security definer set search_path = '' as $$
declare colab uuid;
begin
  select user_id into colab from public.tienda_vendedores where id = p_vendedor and acceso_estado = 'activo';
  if colab is null then return; end if;
  insert into public.tienda_notificaciones (tipo, destinatario, user_id, evento, titulo, cuerpo, estado, clave, vendedor_id, datos)
  values ('interno', 'Mis avisos', colab, p_evento, p_titulo, p_cuerpo, 'enviada', 'int:' || colab || ':' || p_evento || ':' || p_clave, p_vendedor, jsonb_build_object('generico', true))
  on conflict do nothing;
end; $$;
revoke all on function public.tienda_aviso_colaborador(uuid, text, text, text, text) from public, anon, authenticated;

-- =====================================================================================================================
-- 8. Artículos del colaborador (DR-UX02 / DR-UX03)
-- =====================================================================================================================
-- Estado visible: Borrador · Pendiente de revisión · Rechazado · Publicado (± cambios en revisión) · Retirado · Desactivado por MCP930 · Agotado.
create or replace function public.tienda_articulo_estado_visible(a public.tienda_articulos)
returns text language sql immutable as $$
  select case
    when a.estado = 'desactivado' then 'desactivado'
    when a.aprobado_at is null and a.revision_estado = 'pendiente' then 'pendiente'
    when a.aprobado_at is null and a.revision_estado = 'rechazada' then 'rechazado'
    when a.aprobado_at is null then 'borrador'
    when a.estado = 'borrador' then 'retirado'
    when a.revision_estado = 'pendiente' then 'publicado_cambios'
    when a.estado = 'agotado' then 'agotado'
    else 'publicado' end
$$;

create or replace function public.tienda_portal_articulos()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := public.tienda_portal_exigir();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'sku', a.sku, 'nombre', a.nombre, 'descripcion', a.descripcion, 'categoria_id', a.categoria_id,
      'precio', a.precio, 'descuento_pct', a.descuento_pct, 'itbis_pct', a.itbis_pct, 'aporte_pct', a.aporte_pct, 'usa_variantes', a.usa_variantes,
      'estado', a.estado, 'estado_visible', public.tienda_articulo_estado_visible(a), 'revision_estado', a.revision_estado, 'revision_motivo', a.revision_motivo,
      'contenido_pendiente', a.contenido_pendiente, 'aprobado_at', a.aprobado_at, 'updated_at', a.updated_at,
      'variantes', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'talla', x.talla, 'color', x.color, 'cantidad', x.cantidad, 'reservada', x.reservada) order by x.talla, x.color)
                             from public.tienda_variantes x where x.articulo_id = a.id), '[]'::jsonb),
      'imagenes', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'url', i.url, 'orden', i.orden, 'principal', i.principal) order by i.orden)
                            from public.tienda_imagenes i where i.articulo_id = a.id), '[]'::jsonb)) order by a.updated_at desc)
    from public.tienda_articulos a where a.vendedor_id = v), '[]'::jsonb);
end; $$;
grant execute on function public.tienda_portal_articulos() to authenticated;

-- Lectura mínima para el portal: categorías activas y la configuración que necesita para presentar importes.
drop policy if exists "store categories portal read" on public.tienda_categorias;
create policy "store categories portal read" on public.tienda_categorias for select to authenticated
  using (activa and public.tienda_mi_vendedor() is not null);
create or replace function public.tienda_portal_config()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := public.tienda_portal_exigir();
begin
  return (select jsonb_build_object('moneda', c.moneda, 'simbolo', c.simbolo, 'itbis_pct_default', c.itbis_pct_default, 'contacto_email', c.contacto_email, 'contacto_telefono', c.contacto_telefono)
            from public.tienda_config c limit 1);
end; $$;
grant execute on function public.tienda_portal_config() to authenticated;

-- Imágenes propias: URL pública del bucket en la carpeta del colaborador, o imágenes que el artículo ya tenía.
create or replace function public.tienda_portal_imagen_valida(p_vendedor uuid, p_articulo uuid, p_url text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_url ~ ('/storage/v1/object/public/mcp930-images/tienda/colaboradores/' || p_vendedor::text || '/[A-Za-z0-9._-]+$')
      or exists (select 1 from public.tienda_imagenes where articulo_id = p_articulo and url = p_url)
$$;

-- Guarda un artículo del colaborador. ITBIS y aporte: reservados a MCP930 (se rechazan). Precio, descuento, tallas, colores y
-- existencias se aplican al momento; nombre, descripción, categoría e imágenes de un artículo ya aprobado quedan en revisión
-- (la versión aprobada sigue publicada). Devuelve el id.
create or replace function public.tienda_portal_articulo_guardar(p_id uuid, p_datos jsonb, p_variantes jsonb, p_imagenes jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := public.tienda_portal_exigir(); a public.tienda_articulos; k text; nuevo boolean := p_id is null; vend record;
  contenido jsonb := '{}'::jsonb; cambia boolean := false; x jsonb; ids uuid[] := '{}'; n int := 0; cfg record; sku text; vid uuid;
begin
  for k in select jsonb_object_keys(coalesce(p_datos, '{}'::jsonb)) loop
    if k in ('itbis_pct', 'aporte_pct') then raise exception 'El ITBIS y el aporte solidario los fija MCP930.' using errcode = '42501'; end if;
    if k not in ('nombre', 'descripcion', 'categoria_id', 'precio', 'descuento_pct') then raise exception 'Campo no admitido: %.', k using errcode = '22023'; end if;
  end loop;
  if p_datos ? 'categoria_id' and not exists (select 1 from public.tienda_categorias where id = (p_datos ->> 'categoria_id')::uuid and activa) then
    raise exception 'Elige una categoría activa.' using errcode = '22023';
  end if;
  if p_imagenes is not null and jsonb_array_length(p_imagenes) > 10 then raise exception 'Máximo 10 imágenes por artículo.' using errcode = '22023'; end if;
  select * into vend from public.tienda_vendedores where id = v;
  if nuevo then
    select * into cfg from public.tienda_config limit 1;
    sku := 'C' || substr(vend.codigo, 2) || '-' || to_char(now(), 'YYMMDDHH24MISS') || lpad((floor(random() * 100))::text, 2, '0');
    insert into public.tienda_articulos (sku, nombre, descripcion, categoria_id, precio, descuento_pct, itbis_pct, aporte_pct, usa_variantes, estado, vendedor_id, created_by, creado_por_colaborador)
    values (sku, btrim(p_datos ->> 'nombre'), btrim(p_datos ->> 'descripcion'), (p_datos ->> 'categoria_id')::uuid, (p_datos ->> 'precio')::numeric,
            coalesce((p_datos ->> 'descuento_pct')::numeric, 0), coalesce(cfg.itbis_pct_default, 18), case when vend.aporte_modo = 'general' then vend.aporte_pct end,
            coalesce(jsonb_array_length(p_variantes), 0) > 1 or exists (select 1 from jsonb_array_elements(coalesce(p_variantes, '[]')) e where coalesce(e ->> 'talla', '') <> '' or coalesce(e ->> 'color', '') <> ''),
            'borrador', v, auth.uid(), true)
    returning * into a;
  else
    select * into a from public.tienda_articulos where id = p_id and vendedor_id = v for update;
    if not found then raise exception 'El artículo no existe o no es tuyo.' using errcode = '42501'; end if;
    if a.estado = 'desactivado' then raise exception 'MCP930 desactivó este artículo: contacta con el equipo.' using errcode = '42501'; end if;
    -- Precio y descuento: directos.
    update public.tienda_articulos set precio = coalesce((p_datos ->> 'precio')::numeric, precio), descuento_pct = coalesce((p_datos ->> 'descuento_pct')::numeric, descuento_pct),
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
end; $$;
grant execute on function public.tienda_portal_articulo_guardar(uuid, jsonb, jsonb, jsonb) to authenticated;

-- Solicitar la publicación inicial (revisión de MCP930).
create or replace function public.tienda_portal_articulo_enviar(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := public.tienda_portal_exigir(); a record; vend text;
begin
  select * into a from public.tienda_articulos where id = p_id and vendedor_id = v for update;
  if not found then raise exception 'El artículo no existe o no es tuyo.' using errcode = '42501'; end if;
  if a.aprobado_at is not null then raise exception 'Este artículo ya fue aprobado: sus cambios de contenido se envían a revisión al guardarlos.'; end if;
  if a.revision_estado = 'pendiente' then raise exception 'Ya está pendiente de revisión.'; end if;
  if not exists (select 1 from public.tienda_imagenes where articulo_id = p_id) then raise exception 'Añade al menos una imagen antes de solicitar la publicación.' using errcode = '22023'; end if;
  if not exists (select 1 from public.tienda_variantes where articulo_id = p_id) then raise exception 'Indica las existencias antes de solicitar la publicación.' using errcode = '22023'; end if;
  update public.tienda_articulos set revision_estado = 'pendiente', revision_motivo = null, enviado_revision_at = now() where id = p_id;
  select nombre_comercial into vend from public.tienda_vendedores where id = v;
  perform public.tienda_auditar('portal.articulo_enviado', 'tienda_articulos', p_id::text, '{}'::jsonb);
  perform public.tienda_aviso_emitir('articulo_pendiente', 'Artículo pendiente de aprobación · ' || a.nombre, vend || ' solicita publicar un artículo nuevo.',
    'art-pend:' || p_id || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint, v, false);
end; $$;
grant execute on function public.tienda_portal_articulo_enviar(uuid) to authenticated;

-- Retirada temporal / reactivación por el colaborador (sin eludir revisión pendiente ni desactivación de MCP930).
create or replace function public.tienda_portal_articulo_visible(p_id uuid, p_visible boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := public.tienda_portal_exigir(); a record;
begin
  select * into a from public.tienda_articulos where id = p_id and vendedor_id = v for update;
  if not found then raise exception 'El artículo no existe o no es tuyo.' using errcode = '42501'; end if;
  if a.estado = 'desactivado' then raise exception 'MCP930 desactivó este artículo: no puedes reactivarlo.' using errcode = '42501'; end if;
  if a.aprobado_at is null then raise exception 'El artículo todavía no está aprobado.' using errcode = '22023'; end if;
  perform set_config('tienda.estado_autorizado', 'on', true);
  update public.tienda_articulos set estado = case when p_visible then 'publicado' else 'borrador' end where id = p_id;
  perform set_config('tienda.estado_autorizado', '', true);
  perform public.tienda_auditar(case when p_visible then 'portal.articulo_reactivado' else 'portal.articulo_retirado' end, 'tienda_articulos', p_id::text, '{}'::jsonb);
end; $$;
grant execute on function public.tienda_portal_articulo_visible(uuid, boolean) to authenticated;

-- Publicar/retirar desde funciones controladas (retirada del colaborador, aprobación con «review»): la transición la
-- autoriza la propia función con un indicador local de la transacción; las reglas de imágenes se siguen exigiendo.
create or replace function public.tienda_validar_articulo() returns trigger
language plpgsql set search_path = '' as $$
declare
  was_live boolean := tg_op = 'UPDATE' and old.estado in ('publicado', 'agotado');
  will_live boolean := new.estado in ('publicado', 'agotado');
  was_off boolean := tg_op = 'UPDATE' and old.estado = 'desactivado';
  img_count integer;
  autorizado boolean := coalesce(current_setting('tienda.estado_autorizado', true), '') = 'on';
begin
  new.updated_at := now();
  if coalesce(auth.role(), 'service_role') = 'service_role' then return new; end if;
  if not autorizado then
    if tg_op = 'INSERT' and will_live and not public.has_admin_module_permission('store_articles', 'publish') then
      raise exception 'No tienes permiso para publicar artículos.' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and will_live <> was_live and not public.has_admin_module_permission('store_articles', 'publish')
       and not (new.estado = 'desactivado' and was_live and public.has_admin_module_permission('store_articles', 'delete')) then
      raise exception 'No tienes permiso para publicar o retirar artículos.' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and (new.estado = 'desactivado') <> was_off and not public.has_admin_module_permission('store_articles', 'delete') then
      raise exception 'No tienes permiso para desactivar o reactivar artículos.' using errcode = '42501';
    end if;
  end if;
  if will_live and (tg_op = 'INSERT' or not was_live) then
    select count(*) into img_count from public.tienda_imagenes where articulo_id = new.id;
    if img_count < 1 or img_count > 10 then
      raise exception 'Para publicar, el artículo necesita entre 1 y 10 imágenes.' using errcode = '23514';
    end if;
  end if;
  return new;
end; $$;
revoke all on function public.tienda_validar_articulo() from public, anon, authenticated;

-- Revisión de MCP930: aprueba la publicación inicial o aplica el contenido pendiente (sin tocar precio ni existencias);
-- o rechaza con explicación. Avisa al colaborador.
create or replace function public.tienda_articulo_revisar(p_id uuid, p_aprobar boolean, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare a record; c jsonb; x jsonb; titulo text; cuerpo text;
begin
  if not public.has_admin_module_permission('store_articles', 'review') then raise exception 'No tienes permiso para revisar artículos.' using errcode = '42501'; end if;
  select * into a from public.tienda_articulos where id = p_id for update;
  if not found or a.revision_estado <> 'pendiente' then raise exception 'El artículo no está pendiente de revisión.' using errcode = '22023'; end if;
  if not p_aprobar then
    if char_length(btrim(coalesce(p_motivo, ''))) < 10 then raise exception 'Explica el motivo del rechazo (mínimo 10 caracteres).' using errcode = '22023'; end if;
    update public.tienda_articulos set revision_estado = 'rechazada', revision_motivo = btrim(p_motivo), contenido_pendiente = null where id = p_id;
    titulo := 'Artículo rechazado · ' || a.nombre; cuerpo := 'Motivo: ' || btrim(p_motivo) || case when a.aprobado_at is not null then ' La versión aprobada sigue publicada.' else '' end;
  else
    c := a.contenido_pendiente;
    if a.aprobado_at is null then
      if a.aporte_pct is null then raise exception 'Fija antes el aporte solidario del artículo (permiso de acuerdos).' using errcode = '22023'; end if;
      perform set_config('tienda.estado_autorizado', 'on', true);
      update public.tienda_articulos set estado = 'publicado', aprobado_at = now(), aprobado_por = auth.uid(), revision_estado = 'ninguna', revision_motivo = null where id = p_id;
      perform set_config('tienda.estado_autorizado', '', true);
    else
      update public.tienda_articulos set nombre = coalesce(c ->> 'nombre', nombre), descripcion = coalesce(c ->> 'descripcion', descripcion),
             categoria_id = coalesce((c ->> 'categoria_id')::uuid, categoria_id), contenido_pendiente = null, revision_estado = 'ninguna', revision_motivo = null,
             aprobado_at = now(), aprobado_por = auth.uid()
       where id = p_id;
      if c ? 'imagenes' then
        delete from public.tienda_imagenes where articulo_id = p_id and url not in (select e ->> 'url' from jsonb_array_elements(c -> 'imagenes') e);
        for x in select * from jsonb_array_elements(c -> 'imagenes') loop
          update public.tienda_imagenes set orden = (x ->> 'orden')::int, principal = coalesce((x ->> 'principal')::boolean, false) where articulo_id = p_id and url = x ->> 'url';
          if not found then insert into public.tienda_imagenes (articulo_id, url, orden, principal) values (p_id, x ->> 'url', (x ->> 'orden')::int, coalesce((x ->> 'principal')::boolean, false)); end if;
        end loop;
      end if;
    end if;
    titulo := 'Artículo aprobado · ' || coalesce(c ->> 'nombre', a.nombre); cuerpo := 'Ya está publicado en la Tienda Solidaria con su versión aprobada.';
  end if;
  perform public.tienda_auditar(case when p_aprobar then 'articulo.aprobado' else 'articulo.rechazado' end, 'tienda_articulos', p_id::text,
    jsonb_build_object('motivo', p_motivo, 'contenido', c));
  perform public.tienda_aviso_emitir(case when p_aprobar then 'articulo_aprobado' else 'articulo_rechazado' end, titulo, cuerpo,
    'art-rev:' || p_id || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint, a.vendedor_id, true);
  if a.vendedor_id is not null then
    perform public.tienda_aviso_correo_colaborador(a.vendedor_id, case when p_aprobar then 'articulo_aprobado' else 'articulo_rechazado' end, titulo, cuerpo,
      'art-rev:' || p_id || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint);
  end if;
end; $$;
grant execute on function public.tienda_articulo_revisar(uuid, boolean, text) to authenticated;

-- =====================================================================================================================
-- 9. Perfil del colaborador (DR-UX06): directo lo comercial; en revisión lo sensible; solo lectura el acuerdo
-- =====================================================================================================================
create or replace function public.tienda_portal_perfil()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := public.tienda_portal_exigir(); r record;
begin
  select * into r from public.tienda_vendedores where id = v;
  return jsonb_build_object('id', r.id, 'codigo', r.codigo, 'activo', r.activo, 'acceso_estado', r.acceso_estado,
    'logo_url', r.logo_url, 'nombre_comercial', r.nombre_comercial, 'descripcion_comercial', r.descripcion_comercial, 'direccion', r.direccion,
    'telefono_publico', r.telefono_publico, 'contacto_telefono', r.contacto_telefono, 'contacto_email', r.contacto_email, 'contacto_nombre', r.contacto_nombre, 'redes', r.redes,
    'nombre_legal', r.nombre_legal, 'pais', r.pais, 'instrucciones_pago', r.instrucciones_pago, 'datos_bancarios', r.datos_bancarios,
    'perfil_pendiente', r.perfil_pendiente, 'perfil_pendiente_at', r.perfil_pendiente_at, 'perfil_revision_motivo', r.perfil_revision_motivo,
    'aporte_modo', r.aporte_modo, 'aporte_pct', r.aporte_pct, 'frecuencia_liquidacion', r.frecuencia_liquidacion, 'moneda', r.moneda,
    'correo_acceso', (select email from auth.users where id = r.user_id));
end; $$;
grant execute on function public.tienda_portal_perfil() to authenticated;

create or replace function public.tienda_portal_perfil_guardar(p_datos jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := public.tienda_portal_exigir(); k text; directos jsonb := '{}'::jsonb; sensibles jsonb := '{}'::jsonb; r record; mail text;
begin
  for k in select jsonb_object_keys(coalesce(p_datos, '{}'::jsonb)) loop
    if k in ('logo_url', 'nombre_comercial', 'descripcion_comercial', 'direccion', 'telefono_publico', 'contacto_telefono', 'contacto_email', 'contacto_nombre', 'redes') then
      directos := directos || jsonb_build_object(k, p_datos -> k);
    elsif k in ('nombre_legal', 'pais', 'instrucciones_pago', 'datos_bancarios') then
      sensibles := sensibles || jsonb_build_object(k, p_datos -> k);
    else raise exception 'Este dato no lo modifica el colaborador: %.', k using errcode = '42501';
    end if;
  end loop;
  select * into r from public.tienda_vendedores where id = v for update;
  if directos ? 'nombre_comercial' and char_length(btrim(directos ->> 'nombre_comercial')) < 1 then raise exception 'El nombre comercial es obligatorio.' using errcode = '22023'; end if;
  mail := nullif(lower(btrim(coalesce(directos ->> 'contacto_email', ''))), '');
  if directos ? 'contacto_email' and mail is not null and mail !~* '^[^\s@"(),:;<>\[\]\\]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,}$' then
    raise exception 'Introduce una dirección de correo electrónico válida.' using errcode = '22023';
  end if;
  if directos ? 'logo_url' and nullif(directos ->> 'logo_url', '') is not null
     and (directos ->> 'logo_url') !~ ('/storage/v1/object/public/mcp930-images/tienda/colaboradores/' || v::text || '/[A-Za-z0-9._-]+$') then
    raise exception 'Logotipo no válido: súbelo desde Mi Tienda Solidaria.' using errcode = '42501';
  end if;
  if sensibles ? 'pais' and nullif(sensibles ->> 'pais', '') is not null and (sensibles ->> 'pais') !~ '^[A-Z]{2}$' then raise exception 'País no válido.' using errcode = '22023'; end if;
  update public.tienda_vendedores set
    logo_url = case when directos ? 'logo_url' then nullif(directos ->> 'logo_url', '') else logo_url end,
    nombre_comercial = case when directos ? 'nombre_comercial' then btrim(directos ->> 'nombre_comercial') else nombre_comercial end,
    descripcion_comercial = case when directos ? 'descripcion_comercial' then nullif(btrim(directos ->> 'descripcion_comercial'), '') else descripcion_comercial end,
    direccion = case when directos ? 'direccion' then nullif(btrim(directos ->> 'direccion'), '') else direccion end,
    telefono_publico = case when directos ? 'telefono_publico' then nullif(btrim(directos ->> 'telefono_publico'), '') else telefono_publico end,
    contacto_telefono = case when directos ? 'contacto_telefono' then nullif(btrim(directos ->> 'contacto_telefono'), '') else contacto_telefono end,
    contacto_email = case when directos ? 'contacto_email' then mail else contacto_email end,
    contacto_nombre = case when directos ? 'contacto_nombre' then nullif(btrim(directos ->> 'contacto_nombre'), '') else contacto_nombre end,
    redes = case when directos ? 'redes' and jsonb_typeof(directos -> 'redes') = 'object' then directos -> 'redes' else redes end,
    perfil_pendiente = case when sensibles <> '{}'::jsonb then coalesce(perfil_pendiente, '{}'::jsonb) || sensibles else perfil_pendiente end,
    perfil_pendiente_at = case when sensibles <> '{}'::jsonb then now() else perfil_pendiente_at end,
    perfil_revision_motivo = case when sensibles <> '{}'::jsonb then null else perfil_revision_motivo end,
    updated_at = now(), updated_by = auth.uid()
  where id = v;
  perform public.tienda_auditar('portal.perfil_modificado', 'tienda_vendedores', v::text,
    jsonb_build_object('directos', (select jsonb_agg(x) from jsonb_object_keys(directos) x), 'en_revision', (select jsonb_agg(x) from jsonb_object_keys(sensibles) x)));
  return jsonb_build_object('aplicados', (select coalesce(jsonb_agg(x), '[]') from jsonb_object_keys(directos) x), 'en_revision', (select coalesce(jsonb_agg(x), '[]') from jsonb_object_keys(sensibles) x));
end; $$;
grant execute on function public.tienda_portal_perfil_guardar(jsonb) to authenticated;

-- Revisión de MCP930 de los datos sensibles del perfil (nombre legal, país, instrucciones de pago, datos bancarios).
create or replace function public.tienda_vendedor_perfil_revisar(p_vendedor uuid, p_aprobar boolean, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare r record; c jsonb;
begin
  if not public.has_admin_module_permission('store_vendors', 'manage') then raise exception 'No tienes permiso para gestionar colaboradores.' using errcode = '42501'; end if;
  select * into r from public.tienda_vendedores where id = p_vendedor for update;
  if not found or r.perfil_pendiente is null then raise exception 'No hay cambios de perfil pendientes.' using errcode = '22023'; end if;
  c := r.perfil_pendiente;
  if p_aprobar then
    update public.tienda_vendedores set
      nombre_legal = case when c ? 'nombre_legal' then nullif(btrim(c ->> 'nombre_legal'), '') else nombre_legal end,
      pais = case when c ? 'pais' then nullif(c ->> 'pais', '') else pais end,
      instrucciones_pago = case when c ? 'instrucciones_pago' then nullif(btrim(c ->> 'instrucciones_pago'), '') else instrucciones_pago end,
      datos_bancarios = case when c ? 'datos_bancarios' then nullif(btrim(c ->> 'datos_bancarios'), '') else datos_bancarios end,
      perfil_pendiente = null, perfil_pendiente_at = null, perfil_revision_motivo = null, updated_at = now(), updated_by = auth.uid()
    where id = p_vendedor;
  else
    if char_length(btrim(coalesce(p_motivo, ''))) < 10 then raise exception 'Explica el motivo del rechazo (mínimo 10 caracteres).' using errcode = '22023'; end if;
    update public.tienda_vendedores set perfil_pendiente = null, perfil_pendiente_at = null, perfil_revision_motivo = btrim(p_motivo) where id = p_vendedor;
  end if;
  perform public.tienda_auditar(case when p_aprobar then 'perfil.aprobado' else 'perfil.rechazado' end, 'tienda_vendedores', p_vendedor::text,
    jsonb_build_object('campos', (select jsonb_agg(x) from jsonb_object_keys(c) x), 'motivo', p_motivo));
  perform public.tienda_aviso_colaborador(p_vendedor, 'acuerdo_modificado', case when p_aprobar then 'Cambios de perfil aprobados' else 'Cambios de perfil rechazados' end,
    case when p_aprobar then 'MCP930 aprobó tus datos de perfil.' else 'Motivo: ' || btrim(p_motivo) end, 'perfil:' || p_vendedor || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint);
end; $$;
grant execute on function public.tienda_vendedor_perfil_revisar(uuid, boolean, text) to authenticated;

-- =====================================================================================================================
-- 10. Pedidos del colaborador (DR-UX07): solo su parte; declaraciones sin efecto financiero
-- =====================================================================================================================
create or replace function public.tienda_portal_pedidos(p_desde date default null, p_hasta date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := public.tienda_portal_exigir();
begin
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', s.id, 'referencia', s.referencia, 'pedido', o.numero, 'fecha', o.created_at, 'estado', s.estado, 'estado_pago', s.estado_pago,
      'subtotal', s.subtotal, 'descuento', s.descuento, 'venta_neta', s.venta_neta, 'itbis', s.itbis, 'total', s.total, 'aporte', s.aporte,
      'pago_confirmado_at', s.pago_confirmado_at, 'entregada_at', s.entregada_at, 'cancelada_at', s.cancelada_at,
      'colab_pago_declarado_at', s.colab_pago_declarado_at, 'colab_pago_referencia', s.colab_pago_referencia, 'colab_entrega_declarada_at', s.colab_entrega_declarada_at,
      'colab_cancelacion_solicitada_at', s.colab_cancelacion_solicitada_at, 'colab_reembolso_solicitado_at', s.colab_reembolso_solicitado_at, 'colab_nota', s.colab_nota,
      -- Datos mínimos del comprador para coordinar pago y entrega (sin observaciones de otros colaboradores ni importes ajenos).
      'comprador', jsonb_build_object('nombre', o.nombre, 'apellido', o.apellido, 'telefono', o.telefono, 'whatsapp', o.whatsapp, 'email', o.email),
      'liquidacion', (select jsonb_build_object('numero', lv.numero, 'estado', lv.estado) from public.tienda_liquidacion_items li join public.tienda_liquidaciones_vendedor lv on lv.id = li.liquidacion_id
                       where li.orden_vendedor_id = s.id and li.activo and lv.estado <> 'descartada' order by lv.preparada_at desc limit 1),
      'lineas', (select jsonb_agg(jsonb_build_object('nombre', l.nombre, 'sku', l.sku, 'talla', l.talla, 'color', l.color, 'cantidad', l.cantidad, 'precio_unitario', l.precio_unitario,
                   'descuento', l.descuento, 'itbis', l.itbis, 'total', l.total, 'aporte_pct', l.aporte_pct, 'aporte', l.aporte)) from public.tienda_orden_lineas l where l.orden_vendedor_id = s.id)
    ) order by o.created_at desc)
    from public.tienda_orden_vendedores s join public.tienda_ordenes o on o.id = s.orden_id
   where s.vendedor_id = v and (p_desde is null or o.created_at::date >= p_desde) and (p_hasta is null or o.created_at::date <= p_hasta)), '[]'::jsonb);
end; $$;
grant execute on function public.tienda_portal_pedidos(date, date) to authenticated;

create or replace function public.tienda_portal_operacion_declarar(p_operacion uuid, p_tipo text, p_texto text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := public.tienda_portal_exigir(); s record; vend text; ev text; tit text;
begin
  select so.*, o.numero into s from public.tienda_orden_vendedores so join public.tienda_ordenes o on o.id = so.orden_id where so.id = p_operacion and so.vendedor_id = v for update of so;
  if not found then raise exception 'La operación no existe o no es tuya.' using errcode = '42501'; end if;
  if p_tipo not in ('pago', 'entrega', 'cancelacion', 'reembolso') then raise exception 'Tipo no válido.' using errcode = '22023'; end if;
  if p_tipo in ('cancelacion', 'reembolso') and char_length(btrim(coalesce(p_texto, ''))) < 10 then raise exception 'Explica el motivo (mínimo 10 caracteres).' using errcode = '22023'; end if;
  if s.estado in ('cancelada', 'expirada') then raise exception 'La operación está %.', s.estado using errcode = '22023'; end if;
  if p_tipo = 'pago' and s.estado_pago <> 'pendiente' then raise exception 'El pago ya consta como confirmado.' using errcode = '22023'; end if;
  if p_tipo = 'entrega' and s.estado = 'entregada' then raise exception 'La entrega ya consta como confirmada.' using errcode = '22023'; end if;
  if p_tipo = 'cancelacion' and s.estado_pago <> 'pendiente' then raise exception 'Con el pago confirmado, solicita un reembolso.' using errcode = '22023'; end if;
  if p_tipo = 'reembolso' and s.estado_pago not in ('pagado', 'reembolsado_parcial') then raise exception 'Solo se solicita un reembolso de una operación pagada.' using errcode = '22023'; end if;
  update public.tienda_orden_vendedores set
    colab_pago_declarado_at = case when p_tipo = 'pago' then now() else colab_pago_declarado_at end,
    colab_pago_referencia = case when p_tipo = 'pago' then nullif(btrim(coalesce(p_texto, '')), '') else colab_pago_referencia end,
    colab_entrega_declarada_at = case when p_tipo = 'entrega' then now() else colab_entrega_declarada_at end,
    colab_cancelacion_solicitada_at = case when p_tipo = 'cancelacion' then now() else colab_cancelacion_solicitada_at end,
    colab_reembolso_solicitado_at = case when p_tipo = 'reembolso' then now() else colab_reembolso_solicitado_at end,
    colab_nota = case when p_tipo in ('cancelacion', 'reembolso') then btrim(p_texto) else colab_nota end
  where id = p_operacion;
  select nombre_comercial into vend from public.tienda_vendedores where id = v;
  ev := case p_tipo when 'pago' then 'pago_confirmado' when 'entrega' then 'pedido_entregado' when 'cancelacion' then 'cancelacion' else 'reembolso' end;
  tit := case p_tipo when 'pago' then 'Pago informado por el colaborador' when 'entrega' then 'Entrega informada por el colaborador'
         when 'cancelacion' then 'Solicitud de cancelación' else 'Solicitud de reembolso' end || ' · ' || s.referencia;
  perform public.tienda_auditar('portal.operacion_' || p_tipo, 'tienda_orden_vendedores', p_operacion::text, jsonb_build_object('texto', p_texto));
  perform public.tienda_aviso_emitir(ev, tit, vend || ' informa sobre el pedido ' || s.numero || '. Pendiente de confirmación oficial de MCP930.' || coalesce(' Nota: ' || nullif(btrim(coalesce(p_texto, '')), ''), ''),
    'decl:' || p_tipo || ':' || p_operacion, v, false);
end; $$;
grant execute on function public.tienda_portal_operacion_declarar(uuid, text, text) to authenticated;

-- =====================================================================================================================
-- 11. Aportes, liquidaciones y resumen del colaborador (mismas fuentes que los informes de MCP930)
-- =====================================================================================================================
create or replace function public.tienda_portal_resumen(p_desde date default null, p_hasta date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := public.tienda_portal_exigir();
begin
  return jsonb_build_object(
    'ventas_registradas', coalesce((select sum(f.total - f.reemb_total) from public.tienda_lineas_rc6(p_desde, p_hasta, null, null, null, null, v) f where f.op_estado not in ('cancelada', 'expirada')), 0),
    'ventas_pagadas', coalesce((select sum(f.total - f.reemb_total) from public.tienda_lineas_rc6(p_desde, p_hasta, null, null, null, null, v) f where f.op_pago <> 'pendiente'), 0),
    'ventas_completadas', coalesce((select sum(f.total - f.reemb_total) from public.tienda_lineas_rc6(p_desde, p_hasta, null, null, null, null, v) f where f.op_pago <> 'pendiente' and f.op_estado = 'entregada'), 0),
    'articulos_activos', (select count(*) from public.tienda_articulos where vendedor_id = v and estado in ('publicado', 'agotado')),
    'pedidos_recibidos', (select count(*) from public.tienda_orden_vendedores s join public.tienda_ordenes o on o.id = s.orden_id where s.vendedor_id = v
                           and (p_desde is null or o.created_at::date >= p_desde) and (p_hasta is null or o.created_at::date <= p_hasta)),
    'pendientes_pago', (select count(*) from public.tienda_orden_vendedores where vendedor_id = v and estado_pago = 'pendiente' and estado not in ('cancelada', 'expirada')),
    'pendientes_entrega', (select count(*) from public.tienda_orden_vendedores where vendedor_id = v and estado_pago <> 'pendiente' and estado not in ('entregada', 'cancelada', 'expirada')),
    'completados', (select count(*) from public.tienda_orden_vendedores where vendedor_id = v and estado = 'entregada'),
    'aporte_generado', coalesce((select sum(f.aporte - f.reemb_aporte) from public.tienda_lineas_rc6(p_desde, p_hasta, null, null, null, null, v) f where f.op_pago <> 'pendiente'), 0),
    'aporte_exigible', coalesce((select sum(f.aporte - f.reemb_aporte + f.reemb_aporte_liquidado) from public.tienda_lineas_rc6(p_desde, p_hasta, null, null, null, null, v) f
                                  where f.op_pago <> 'pendiente' and f.op_estado = 'entregada'), 0),
    'aporte_recibido', coalesce((select sum(public.tienda_liquidacion_recibido(id)) from public.tienda_liquidaciones_vendedor where vendedor_id = v and estado in ('validada', 'conciliada_parcial', 'confirmada')), 0),
    'aporte_pendiente', coalesce((select sum(f.aporte - f.reemb_aporte + f.reemb_aporte_liquidado) from public.tienda_lineas_rc6(null, null, null, null, null, null, v) f
                                  where f.op_pago <> 'pendiente' and f.op_estado = 'entregada' and f.liq_estado is null), 0)
                        + coalesce((select sum((public.tienda_liquidacion_saldo(id) ->> 'pendiente')::numeric) from public.tienda_liquidaciones_vendedor where vendedor_id = v and estado in ('validada', 'conciliada_parcial')), 0)
                        + coalesce((select sum(aporte_neto) from public.tienda_liquidaciones_vendedor where vendedor_id = v and estado in ('preparada', 'devuelta')), 0),
    'creditos', coalesce((select sum(public.tienda_ajuste_saldo(id)) from public.tienda_ajustes_vendedor where vendedor_id = v and tipo = 'credito_vendedor'), 0),
    'acuerdo', (select jsonb_build_object('modo', aporte_modo, 'pct', aporte_pct) from public.tienda_vendedores where id = v),
    'moneda', (select moneda from public.tienda_config limit 1));
end; $$;
grant execute on function public.tienda_portal_resumen(date, date) to authenticated;

create or replace function public.tienda_portal_liquidaciones()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := public.tienda_portal_exigir();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', lv.id, 'numero', lv.numero, 'estado', lv.estado, 'aporte_bruto', lv.aporte_bruto, 'ajustes_aplicados', lv.ajustes_aplicados,
      'aporte_neto', lv.aporte_neto, 'preparada_at', lv.preparada_at, 'fecha_confirmacion', lv.fecha_confirmacion,
      'saldo', case when lv.estado in ('validada', 'conciliada_parcial', 'confirmada') then public.tienda_liquidacion_saldo(lv.id) end,
      'operaciones', (select jsonb_agg(s.referencia) from public.tienda_liquidacion_items li join public.tienda_orden_vendedores s on s.id = li.orden_vendedor_id where li.liquidacion_id = lv.id and li.activo),
      'cobros', (select jsonb_agg(jsonb_build_object('fecha', c.fecha, 'importe', c.importe_bruto, 'estado', c.estado) order by c.fecha) from public.tienda_conciliaciones c where c.liquidacion_id = lv.id and c.estado in ('registrada', 'validada')),
      'declarados', (select jsonb_agg(jsonb_build_object('id', d.id, 'fecha', d.fecha, 'importe', d.importe, 'referencia', d.referencia, 'estado', d.estado, 'motivo', d.motivo, 'archivo', d.nombre_archivo) order by d.created_at desc)
                     from public.tienda_aportes_declarados d where d.liquidacion_id = lv.id)) order by lv.preparada_at desc)
    from public.tienda_liquidaciones_vendedor lv where lv.vendedor_id = v and lv.estado <> 'descartada'), '[]'::jsonb);
end; $$;
grant execute on function public.tienda_portal_liquidaciones() to authenticated;

-- El colaborador informa de un aporte pagado con su justificante (carpeta privada aportes/<colaborador>/).
create or replace function public.tienda_portal_aporte_declarar(p_liquidacion uuid, p_importe numeric, p_fecha date, p_referencia text, p_ruta text, p_nombre text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := public.tienda_portal_exigir(); lv record; d uuid;
begin
  select * into lv from public.tienda_liquidaciones_vendedor where id = p_liquidacion and vendedor_id = v;
  if not found then raise exception 'La liquidación no existe o no es tuya.' using errcode = '42501'; end if;
  if lv.estado not in ('validada', 'conciliada_parcial') then raise exception 'Esta liquidación no admite pagos ahora (%).', lv.estado using errcode = '22023'; end if;
  if not (p_importe > 0) then raise exception 'Indica el importe pagado.' using errcode = '22023'; end if;
  if p_ruta !~ ('^aportes/' || v::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|jpeg|png|webp)$') then
    raise exception 'Justificante no válido: súbelo desde Mi Tienda Solidaria.' using errcode = '42501';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'tienda-justificantes' and name = p_ruta) then raise exception 'No se encontró el archivo del justificante.' using errcode = '22023'; end if;
  insert into public.tienda_aportes_declarados (liquidacion_id, vendedor_id, importe, fecha, referencia, storage_path, nombre_archivo, created_by)
  values (p_liquidacion, v, round(p_importe, 2), coalesce(p_fecha, current_date), nullif(btrim(coalesce(p_referencia, '')), ''), p_ruta, left(coalesce(p_nombre, 'justificante'), 200), auth.uid())
  returning id into d;
  perform public.tienda_auditar('portal.aporte_informado', 'tienda_liquidaciones_vendedor', p_liquidacion::text, jsonb_build_object('declaracion', d, 'importe', p_importe));
  perform public.tienda_aviso_emitir('aporte_pendiente', 'Aporte informado · ' || lv.numero,
    (select nombre_comercial from public.tienda_vendedores where id = v) || ' informa un pago de aporte con justificante. Regístralo como cobro (doble validación).',
    'aporte-decl:' || d, v, false);
  return d;
end; $$;
grant execute on function public.tienda_portal_aporte_declarar(uuid, numeric, date, text, text, text) to authenticated;

-- MCP930: vincula una declaración a un cobro ya registrado (adjunta su justificante al cobro) o la rechaza con motivo.
create or replace function public.tienda_aporte_declarado_resolver(p_declaracion uuid, p_conciliacion uuid, p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare d record; obj record;
begin
  if not (public.has_admin_module_permission('store_finance', 'prepare') or public.has_admin_module_permission('store_finance', 'settle')) then
    perform public.tienda_exigir_financiero('prepare');
  end if;
  select * into d from public.tienda_aportes_declarados where id = p_declaracion for update;
  if not found or d.estado <> 'presentado' then raise exception 'La declaración no está pendiente.' using errcode = '22023'; end if;
  if p_conciliacion is null then
    if char_length(btrim(coalesce(p_motivo, ''))) < 10 then raise exception 'Explica el motivo del rechazo (mínimo 10 caracteres).' using errcode = '22023'; end if;
    update public.tienda_aportes_declarados set estado = 'rechazado', motivo = btrim(p_motivo), revisado_por = auth.uid(), revisado_at = now() where id = p_declaracion;
    perform public.tienda_aviso_colaborador(d.vendedor_id, 'aporte_pendiente', 'Pago de aporte no aceptado', 'Motivo: ' || btrim(p_motivo), 'aporte-decl-r:' || d.id);
  else
    if not exists (select 1 from public.tienda_conciliaciones where id = p_conciliacion and liquidacion_id = d.liquidacion_id and estado = 'registrada') then
      raise exception 'El cobro debe estar registrado en la misma liquidación.' using errcode = '22023';
    end if;
    select (metadata ->> 'mimetype') as mime, (metadata ->> 'size')::bigint as tam into obj from storage.objects where bucket_id = 'tienda-justificantes' and name = d.storage_path;
    insert into public.tienda_justificantes (conciliacion_id, storage_path, nombre_archivo, mime, tamano, created_by)
    values (p_conciliacion, d.storage_path, d.nombre_archivo, coalesce(obj.mime, 'application/octet-stream'), coalesce(obj.tam, 0), auth.uid());
    update public.tienda_aportes_declarados set estado = 'procesado', conciliacion_id = p_conciliacion, revisado_por = auth.uid(), revisado_at = now() where id = p_declaracion;
  end if;
  perform public.tienda_auditar(case when p_conciliacion is null then 'aporte_informado.rechazado' else 'aporte_informado.registrado' end, 'tienda_liquidaciones_vendedor', d.liquidacion_id::text,
    jsonb_build_object('declaracion', d.id, 'conciliacion', p_conciliacion, 'motivo', p_motivo));
end; $$;
grant execute on function public.tienda_aporte_declarado_resolver(uuid, uuid, text) to authenticated;

create or replace function public.tienda_aportes_declarados_admin(p_liquidacion uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.has_admin_module_permission('store_finance', 'view') or public.has_admin_module_permission('store_finance', 'contributions')) then
    raise exception 'No tienes permiso para consultar aportes.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'fecha', d.fecha, 'importe', d.importe, 'referencia', d.referencia, 'estado', d.estado, 'motivo', d.motivo,
      'archivo', d.nombre_archivo, 'ruta', d.storage_path, 'conciliacion_id', d.conciliacion_id, 'created_at', d.created_at) order by d.created_at desc)
    from public.tienda_aportes_declarados d where d.liquidacion_id = p_liquidacion), '[]'::jsonb);
end; $$;
grant execute on function public.tienda_aportes_declarados_admin(uuid) to authenticated;

-- =====================================================================================================================
-- 12. Almacenamiento: carpetas propias del colaborador
-- =====================================================================================================================
drop policy if exists "store collaborator upload images" on storage.objects;
create policy "store collaborator upload images" on storage.objects for insert to authenticated
  with check (bucket_id = 'mcp930-images' and (storage.foldername(name))[1] = 'tienda' and (storage.foldername(name))[2] = 'colaboradores'
              and (storage.foldername(name))[3] = public.tienda_mi_vendedor()::text);
drop policy if exists "store collaborator upload receipts" on storage.objects;
create policy "store collaborator upload receipts" on storage.objects for insert to authenticated
  with check (bucket_id = 'tienda-justificantes' and (storage.foldername(name))[1] = 'aportes' and (storage.foldername(name))[2] = public.tienda_mi_vendedor()::text);
drop policy if exists "store collaborator read own receipts" on storage.objects;
create policy "store collaborator read own receipts" on storage.objects for select to authenticated
  using (bucket_id = 'tienda-justificantes' and (storage.foldername(name))[1] = 'aportes' and (storage.foldername(name))[2] = public.tienda_mi_vendedor()::text);

-- =====================================================================================================================
-- 13. Eventos automáticos (DR-UX05) sobre las tablas existentes, sin tocar las funciones financieras
-- =====================================================================================================================
create or replace function public.tienda_eventos_operacion()
returns trigger language plpgsql security definer set search_path = '' as $$
declare num text; vend text;
begin
  select numero into num from public.tienda_ordenes where id = new.orden_id;
  vend := coalesce(new.vendedor_nombre, 'Sin colaborador');
  if tg_op = 'INSERT' then
    -- El correo del pedido nuevo ya lo envía el flujo existente de la orden: aquí solo el aviso interno.
    perform public.tienda_aviso_emitir('nuevo_pedido', 'Nuevo pedido · ' || num, vend || ' · ' || new.referencia || ' · total ' || new.total || ' DOP.', 'op-nueva:' || new.id, new.vendedor_id, true, false);
    return new;
  end if;
  if new.estado_pago is distinct from old.estado_pago and new.estado_pago = 'pagado' then
    perform public.tienda_aviso_emitir('pago_confirmado', 'Pago confirmado · ' || new.referencia, vend || ' · pedido ' || num || '. Confirmado por MCP930.', 'op-pago:' || new.id, new.vendedor_id, true);
  end if;
  if new.estado is distinct from old.estado and new.estado = 'entregada' then
    perform public.tienda_aviso_emitir('pedido_entregado', 'Pedido entregado · ' || new.referencia, vend || ' · pedido ' || num || '. Entrega confirmada por MCP930.', 'op-entrega:' || new.id, new.vendedor_id, true);
    perform public.tienda_aviso_emitir('aporte_pendiente', 'Aporte exigible · ' || new.referencia, vend || ' · aporte solidario ' || new.aporte || ' DOP pendiente de liquidar.', 'op-aporte:' || new.id, new.vendedor_id, true);
  end if;
  if new.estado is distinct from old.estado and new.estado = 'cancelada' then
    perform public.tienda_aviso_emitir('cancelacion', 'Operación cancelada · ' || new.referencia, vend || ' · pedido ' || num || '.', 'op-cancel:' || new.id, new.vendedor_id, true);
  end if;
  return new;
end; $$;
drop trigger if exists tienda_eventos_operacion on public.tienda_orden_vendedores;
create trigger tienda_eventos_operacion after insert or update of estado, estado_pago on public.tienda_orden_vendedores
  for each row execute function public.tienda_eventos_operacion();

create or replace function public.tienda_eventos_reembolso()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.tienda_aviso_emitir('reembolso', 'Reembolso registrado · ' || coalesce((select referencia from public.tienda_orden_vendedores where id = new.orden_vendedor_id), ''),
    'Total ' || new.total || ' DOP. Motivo: ' || coalesce(new.motivo, '—'), 'reemb:' || new.id, new.vendedor_id, true);
  return new;
end; $$;
drop trigger if exists tienda_eventos_reembolso on public.tienda_reembolsos;
create trigger tienda_eventos_reembolso after insert on public.tienda_reembolsos for each row execute function public.tienda_eventos_reembolso();

create or replace function public.tienda_eventos_stock()
returns trigger language plpgsql security definer set search_path = '' as $$
declare a record; libre int := new.cantidad - new.reservada; antes int := old.cantidad - old.reservada;
begin
  if libre <= 3 and antes > 3 then
    select nombre, vendedor_id, estado into a from public.tienda_articulos where id = new.articulo_id;
    if a.estado in ('publicado', 'agotado') then
      perform public.tienda_aviso_emitir('stock_bajo', 'Stock bajo · ' || a.nombre, 'Quedan ' || greatest(libre, 0) || ' disponibles' ||
        coalesce(' (' || nullif(concat_ws(' · ', nullif(new.talla, ''), nullif(new.color, '')), '') || ')', '') || '.', 'stock:' || new.id || ':' || current_date, a.vendedor_id, true);
    end if;
  end if;
  return new;
end; $$;
drop trigger if exists tienda_eventos_stock on public.tienda_variantes;
create trigger tienda_eventos_stock after update of cantidad, reservada on public.tienda_variantes for each row execute function public.tienda_eventos_stock();

create or replace function public.tienda_eventos_liquidacion()
returns trigger language plpgsql security definer set search_path = '' as $$
declare vend text;
begin
  select nombre_comercial into vend from public.tienda_vendedores where id = new.vendedor_id;
  if (tg_op = 'INSERT' or new.estado is distinct from old.estado) and new.estado = 'preparada' then
    perform public.tienda_aviso_emitir('liquidacion_preparada', 'Liquidación preparada · ' || new.numero, vend || ' · neto esperado ' || new.aporte_neto || ' DOP.', 'liq-prep:' || new.id || ':' || coalesce(new.revisiones, 0), new.vendedor_id, true);
    perform public.tienda_aviso_emitir('liquidacion_pendiente_validacion', 'Liquidación pendiente de validación · ' || new.numero, vend || ' · la valida otra persona (doble validación).', 'liq-val:' || new.id || ':' || coalesce(new.revisiones, 0), new.vendedor_id, false);
  elsif tg_op = 'UPDATE' and new.estado is distinct from old.estado and new.estado = 'confirmada' then
    perform public.tienda_aviso_emitir('liquidacion_confirmada', 'Liquidación cerrada · ' || new.numero, vend || ' · aporte de ' || new.aporte_neto || ' DOP conciliado y cerrado.', 'liq-conf:' || new.id, new.vendedor_id, true);
  end if;
  return new;
end; $$;
drop trigger if exists tienda_eventos_liquidacion on public.tienda_liquidaciones_vendedor;
create trigger tienda_eventos_liquidacion after insert or update of estado on public.tienda_liquidaciones_vendedor for each row execute function public.tienda_eventos_liquidacion();

-- Destinatarios por evento (personal de MCP930 o direcciones externas autorizadas): lectura y gestión para Configuración → Destinatarios.
create or replace function public.tienda_destinatarios_eventos()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_admin_module_permission('store_settings', 'recipients') then raise exception 'No tienes permiso para gestionar destinatarios.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'eventos', (select jsonb_agg(jsonb_build_object('evento', e.evento, 'etiqueta', e.etiqueta, 'permiso', e.permiso)) from public.tienda_eventos_aviso() e),
    'destinatarios', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'evento', coalesce(r.evento, 'nuevo_pedido'), 'email', r.email, 'nombre', r.nombre, 'user_id', r.user_id, 'activo', r.active,
                      'tiene_permiso', case when r.user_id is null then null else public.tienda_usuario_permiso(r.user_id, (select permiso from public.tienda_eventos_aviso() where evento = coalesce(r.evento, 'nuevo_pedido'))) end) order by r.email)
                      from public.notification_recipients r where r.form = 'store'), '[]'::jsonb),
    'usuarios', coalesce((select jsonb_agg(jsonb_build_object('user_id', u.user_id, 'email', u.email, 'nombre', u.nombre) order by coalesce(u.nombre, u.email))
                 from public.user_roles u where not u.is_revoked and not exists (select 1 from public.tienda_vendedores v where v.user_id = u.user_id)), '[]'::jsonb));
end; $$;
grant execute on function public.tienda_destinatarios_eventos() to authenticated;

create or replace function public.tienda_destinatario_evento_guardar(p_evento text, p_user uuid, p_email text, p_activo boolean default true)
returns uuid language plpgsql security definer set search_path = '' as $$
declare rid uuid; mail text; nom text; perm text;
begin
  if not public.has_admin_module_permission('store_settings', 'recipients') then raise exception 'No tienes permiso para gestionar destinatarios.' using errcode = '42501'; end if;
  select permiso into perm from public.tienda_eventos_aviso() where evento = p_evento;
  if perm is null then raise exception 'Evento no válido.' using errcode = '22023'; end if;
  if p_user is not null then
    select email, nombre into mail, nom from public.user_roles where user_id = p_user and not is_revoked;
    if mail is null then raise exception 'Usuario no válido.' using errcode = '22023'; end if;
    if not public.tienda_usuario_permiso(p_user, perm) then raise exception 'Ese usuario no tiene el permiso necesario para este aviso.' using errcode = '22023'; end if;
  else
    mail := lower(btrim(coalesce(p_email, '')));
    if mail !~* '^[^\s@"(),:;<>\[\]\\]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,}$' then
      raise exception 'Introduce una dirección de correo electrónico válida.' using errcode = '22023';
    end if;
  end if;
  insert into public.notification_recipients (form, evento, email, nombre, user_id, active, created_by)
  values ('store', p_evento, lower(mail), nom, p_user, coalesce(p_activo, true), auth.uid())
  on conflict (form, coalesce(comunidad, '*'), coalesce(evento, '*'), lower(email)) do update set active = excluded.active, user_id = excluded.user_id
  returning id into rid;
  perform public.tienda_auditar('aviso.destinatario', 'notification_recipients', rid::text, jsonb_build_object('evento', p_evento, 'email', lower(mail), 'activo', p_activo));
  return rid;
end; $$;
grant execute on function public.tienda_destinatario_evento_guardar(text, uuid, text, boolean) to authenticated;
-- Los destinatarios de «nuevo pedido» anteriores (sin evento) se tratan como tales.
update public.notification_recipients set evento = 'nuevo_pedido' where form = 'store' and evento is null;

-- =====================================================================================================================
-- 14. Ajustes mínimos de funciones existentes
--   · tienda_crear_orden: el correo de pedido nuevo solo a destinatarios del evento «nuevo_pedido» (una condición más).
--   · tienda_notificaciones_vendedor_por_enviar: la cola también envía los correos del equipo (tipo 'equipo').
--   · tienda_vendedor_guardar: el acuerdo (modalidad y %) ya NO se guarda aquí (tienda_acuerdo_guardar, permiso propio);
--     admite los nuevos datos de perfil.
-- =====================================================================================================================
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
end; $function$;

CREATE OR REPLACE FUNCTION public.tienda_notificaciones_vendedor_por_enviar(p_limite integer DEFAULT 50)
 RETURNS TABLE(id uuid, destinatario text, evento text, datos jsonb)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  update public.tienda_notificaciones n set estado = 'enviando', updated_at = now()
   where n.id in (select c.id from public.tienda_notificaciones c
                   where c.tipo in ('vendedor', 'equipo') and c.intentos < 5
                     and (c.estado = 'pendiente' or (c.estado = 'enviando' and c.updated_at < now() - interval '10 minutes'))
                   order by c.created_at limit greatest(1, least(coalesce(p_limite, 50), 200)) for update skip locked)
  returning n.id, n.destinatario, n.evento, n.datos;
$function$;

create or replace function public.tienda_vendedor_guardar(p_id uuid, p_datos jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v public.tienda_vendedores%rowtype; antes jsonb; despues jsonb; cambios jsonb := '{}'::jsonb; k text;
  personales text[] := array['nombre_legal', 'contacto_nombre', 'contacto_email', 'contacto_telefono', 'identificacion_fiscal', 'telefono_publico', 'instrucciones_pago', 'acuerdo_notas'];
  campos text[] := array['nombre_comercial', 'nombre_legal', 'contacto_nombre', 'contacto_email', 'contacto_telefono', 'telefono_publico',
                         'instrucciones_pago', 'pais', 'moneda', 'identificacion_fiscal', 'acuerdo_referencia', 'acuerdo_fecha', 'acuerdo_notas',
                         'frecuencia_liquidacion', 'condiciones_liquidacion', 'logo_url', 'descripcion_comercial', 'direccion', 'redes', 'datos_bancarios'];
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
    pais = case when p_datos ? 'pais' then nullif(upper(btrim(p_datos ->> 'pais')), '') else pais end,
    moneda = case when p_datos ? 'moneda' then upper(btrim(p_datos ->> 'moneda')) else moneda end,
    identificacion_fiscal = case when p_datos ? 'identificacion_fiscal' then nullif(btrim(p_datos ->> 'identificacion_fiscal'), '') else identificacion_fiscal end,
    acuerdo_referencia = case when p_datos ? 'acuerdo_referencia' then nullif(btrim(p_datos ->> 'acuerdo_referencia'), '') else acuerdo_referencia end,
    acuerdo_fecha = case when p_datos ? 'acuerdo_fecha' then nullif(btrim(p_datos ->> 'acuerdo_fecha'), '')::date else acuerdo_fecha end,
    acuerdo_notas = case when p_datos ? 'acuerdo_notas' then nullif(btrim(p_datos ->> 'acuerdo_notas'), '') else acuerdo_notas end,
    frecuencia_liquidacion = case when p_datos ? 'frecuencia_liquidacion' then btrim(p_datos ->> 'frecuencia_liquidacion') else frecuencia_liquidacion end,
    condiciones_liquidacion = case when p_datos ? 'condiciones_liquidacion' then nullif(btrim(p_datos ->> 'condiciones_liquidacion'), '') else condiciones_liquidacion end,
    logo_url = case when p_datos ? 'logo_url' then nullif(btrim(p_datos ->> 'logo_url'), '') else logo_url end,
    descripcion_comercial = case when p_datos ? 'descripcion_comercial' then nullif(btrim(p_datos ->> 'descripcion_comercial'), '') else descripcion_comercial end,
    direccion = case when p_datos ? 'direccion' then nullif(btrim(p_datos ->> 'direccion'), '') else direccion end,
    redes = case when p_datos ? 'redes' and jsonb_typeof(p_datos -> 'redes') = 'object' then p_datos -> 'redes' else redes end,
    datos_bancarios = case when p_datos ? 'datos_bancarios' then nullif(btrim(p_datos ->> 'datos_bancarios'), '') else datos_bancarios end,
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
