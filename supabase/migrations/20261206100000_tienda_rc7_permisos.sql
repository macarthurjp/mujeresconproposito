-- Tienda Solidaria · RC7 (1/3): seguridad financiera (DEC-1), historial de permisos y plantillas de perfiles (DEC-5).
-- Migración INCREMENTAL: no modifica migraciones anteriores.
--
--  * DEC-1 (sustituye la excepción del superadministrador de DR-49): las 6 claves financieras NO se obtienen por ser
--    superadministrador, ni por rol, plantilla, excepción individual ni grupo heredado. Solo por una AUTORIZACIÓN FINANCIERA
--    vigente, concedida mediante solicitud + aprobación de OTRA persona (quien aprueba no puede ser ni quien solicita ni quien
--    recibe el permiso). Desaparece la intervención excepcional con motivo.
--  * Historial persistente e inmutable de asignaciones, revocaciones, roles, plantillas, excepciones, grupos, superadministración,
--    solicitudes, aprobaciones, rechazos e intentos de autoaprobación.
--  * Plantillas (DEC-5): seis perfiles predefinidos, inmutables, que se copian a roles personalizables; las claves financieras
--    de una plantilla son solo «sugeridas» y requieren autorización financiera.
--  * Las comprobaciones se hacen en cada llamada contra las tablas: una revocación surte efecto en la siguiente operación
--    aunque la persona mantenga su sesión abierta.

-- 0. Catálogo y conjunto financiero ---------------------------------------------------------------------------------------
insert into public.admin_permission_catalog (permission_key, module_key, action_key, label)
  values ('roles_audit.view', 'roles_audit', 'view', 'Consultar historial de permisos')
  on conflict (permission_key) do nothing;

create or replace function public.admin_es_permiso_financiero(p_key text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_key = any (array['store_orders.confirm_payment', 'store_finance.refund', 'store_finance.prepare',
                                     'store_finance.settle', 'store_finance.receipts', 'store_finance.export']), false);
$$;
revoke all on function public.admin_es_permiso_financiero(text) from public, anon;
grant execute on function public.admin_es_permiso_financiero(text) to authenticated, service_role;

-- 1. Tablas ----------------------------------------------------------------------------------------------------------
create table if not exists public.admin_permiso_solicitudes (
  id uuid primary key default gen_random_uuid(),
  beneficiario uuid not null references auth.users(id) on delete cascade,
  permission_key text not null references public.admin_permission_catalog(permission_key),
  motivo text not null check (char_length(btrim(motivo)) between 10 and 500),
  solicitante uuid not null,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada', 'cancelada')),
  resuelta_por uuid,
  resuelta_at timestamptz,
  resolucion_motivo text check (resolucion_motivo is null or char_length(resolucion_motivo) <= 500),
  created_at timestamptz not null default now(),
  constraint admin_solicitud_financiera check (public.admin_es_permiso_financiero(permission_key)),
  constraint admin_solicitud_resuelta check (estado = 'pendiente' or (resuelta_por is not null and resuelta_at is not null)),
  -- Nadie aprueba ni rechaza su propia elevación ni la que él mismo solicitó (también frente a escrituras con service_role).
  constraint admin_solicitud_dos_personas check (estado not in ('aprobada', 'rechazada') or (resuelta_por <> beneficiario and resuelta_por <> solicitante))
);
create unique index if not exists admin_solicitud_pendiente_unica on public.admin_permiso_solicitudes (beneficiario, permission_key) where estado = 'pendiente';

create table if not exists public.admin_permisos_financieros (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  permission_key text not null references public.admin_permission_catalog(permission_key),
  solicitud_id uuid not null unique references public.admin_permiso_solicitudes(id),
  concedido_at timestamptz not null default now(),
  revocado_at timestamptz,
  revocado_por uuid,
  revocacion_motivo text check (revocacion_motivo is null or char_length(revocacion_motivo) <= 500),
  constraint admin_permiso_financiero check (public.admin_es_permiso_financiero(permission_key))
);
create unique index if not exists admin_permiso_financiero_vigente_unico on public.admin_permisos_financieros (user_id, permission_key) where revocado_at is null;

create table if not exists public.admin_permisos_historial (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default clock_timestamp(),
  evento text not null,
  resultado text not null default 'aplicado' check (resultado in ('aplicado', 'rechazado', 'pendiente')),
  actor uuid,
  autorizador uuid,
  afectado uuid,
  rol_id uuid,
  permisos_antes jsonb,
  permisos_despues jsonb,
  motivo text,
  origen text not null,
  detalle jsonb not null default '{}'::jsonb
);
create index if not exists admin_permisos_historial_afectado_idx on public.admin_permisos_historial (afectado, created_at);

alter table public.admin_roles add column if not exists es_plantilla boolean not null default false;
alter table public.admin_roles add column if not exists plantilla_clave text unique;
alter table public.admin_roles add column if not exists plantilla_origen uuid references public.admin_roles(id) on delete set null;
alter table public.admin_roles add column if not exists permisos_financieros_sugeridos text[] not null default '{}';
do $$ begin
  alter table public.admin_roles add constraint admin_roles_sugeridos_financieros
    check (permisos_financieros_sugeridos <@ array['store_orders.confirm_payment', 'store_finance.refund', 'store_finance.prepare',
                                                   'store_finance.settle', 'store_finance.receipts', 'store_finance.export']);
exception when duplicate_object then null; end $$;

-- 2. RLS y privilegios: solo lectura autorizada; ninguna escritura directa ------------------------------------------------
alter table public.admin_permiso_solicitudes enable row level security;
alter table public.admin_permisos_financieros enable row level security;
alter table public.admin_permisos_historial enable row level security;
revoke all on public.admin_permiso_solicitudes, public.admin_permisos_financieros, public.admin_permisos_historial from anon, authenticated;
grant select on public.admin_permiso_solicitudes, public.admin_permisos_financieros, public.admin_permisos_historial to authenticated;
drop policy if exists "permission requests read" on public.admin_permiso_solicitudes;
create policy "permission requests read" on public.admin_permiso_solicitudes for select to authenticated
  using (public.is_super_admin() or public.has_admin_module_permission('roles_audit', 'view') or beneficiario = auth.uid());
drop policy if exists "financial grants read" on public.admin_permisos_financieros;
create policy "financial grants read" on public.admin_permisos_financieros for select to authenticated
  using (public.is_super_admin() or public.has_admin_module_permission('roles_audit', 'view') or user_id = auth.uid());
drop policy if exists "permission history read" on public.admin_permisos_historial;
create policy "permission history read" on public.admin_permisos_historial for select to authenticated
  using (public.is_super_admin() or public.has_admin_module_permission('roles_audit', 'view'));

-- 3. Historial inmutable ----------------------------------------------------------------------------------------------
create or replace function public.admin_historial_inmutable() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'El historial de permisos no se modifica ni se elimina.' using errcode = '42501';
end; $$;
revoke all on function public.admin_historial_inmutable() from public, anon, authenticated;
drop trigger if exists admin_permisos_historial_inmutable on public.admin_permisos_historial;
create trigger admin_permisos_historial_inmutable before update or delete on public.admin_permisos_historial
  for each row execute function public.admin_historial_inmutable();
drop trigger if exists admin_permisos_historial_sin_truncate on public.admin_permisos_historial;
create trigger admin_permisos_historial_sin_truncate before truncate on public.admin_permisos_historial
  for each statement execute function public.admin_historial_inmutable();
-- Las solicitudes y autorizaciones tampoco se borran (se revocan o se cancelan).
drop trigger if exists admin_permiso_solicitudes_no_borrar on public.admin_permiso_solicitudes;
create trigger admin_permiso_solicitudes_no_borrar before delete on public.admin_permiso_solicitudes
  for each row when (pg_trigger_depth() = 0) execute function public.admin_historial_inmutable();
drop trigger if exists admin_permisos_financieros_no_borrar on public.admin_permisos_financieros;
create trigger admin_permisos_financieros_no_borrar before delete on public.admin_permisos_financieros
  for each row when (pg_trigger_depth() = 0) execute function public.admin_historial_inmutable();

-- Origen de la operación: las RPC lo declaran; si no, se deduce (API directa, service_role, sistema/migración).
create or replace function public.admin_origen() returns text language sql stable set search_path = '' as $$
  select coalesce(nullif(current_setting('mcp930.origen', true), ''),
                  case when auth.role() = 'service_role' then 'service_role'
                       when auth.uid() is not null then 'api_directa'
                       else 'sistema' end);
$$;
revoke all on function public.admin_origen() from public, anon, authenticated;

create or replace function public.admin_historial(p_evento text, p_resultado text, p_afectado uuid, p_rol uuid, p_antes jsonb, p_despues jsonb,
                                                  p_autorizador uuid default null, p_detalle jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.admin_permisos_historial (evento, resultado, actor, autorizador, afectado, rol_id, permisos_antes, permisos_despues, motivo, origen, detalle)
  values (p_evento, p_resultado, auth.uid(), p_autorizador, p_afectado, p_rol, p_antes, p_despues,
          nullif(left(current_setting('mcp930.motivo', true), 500), ''), public.admin_origen(), coalesce(p_detalle, '{}'::jsonb));
$$;
revoke all on function public.admin_historial(text, text, uuid, uuid, jsonb, jsonb, uuid, jsonb) from public, anon, authenticated;

create or replace function public.admin_permisos_de_rol(p_rol uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(permission_key order by permission_key), '[]'::jsonb) from public.admin_role_permissions where role_id = p_rol;
$$;
revoke all on function public.admin_permisos_de_rol(uuid) from public, anon, authenticated;

create or replace function public.admin_hist_asignacion() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform public.admin_historial('rol.asignado', 'aplicado', new.user_id, new.role_id, null,
      jsonb_build_object('rol', new.role_id, 'permisos', public.admin_permisos_de_rol(new.role_id)));
  elsif tg_op = 'UPDATE' then
    if new.role_id is distinct from old.role_id then
      perform public.admin_historial('rol.cambiado', 'aplicado', new.user_id, new.role_id,
        jsonb_build_object('rol', old.role_id, 'permisos', public.admin_permisos_de_rol(old.role_id)),
        jsonb_build_object('rol', new.role_id, 'permisos', public.admin_permisos_de_rol(new.role_id)));
    end if;
  else
    perform public.admin_historial('rol.quitado', 'aplicado', old.user_id, old.role_id,
      jsonb_build_object('rol', old.role_id, 'permisos', public.admin_permisos_de_rol(old.role_id)), null);
  end if;
  return null;
end; $$;
revoke all on function public.admin_hist_asignacion() from public, anon, authenticated;
drop trigger if exists admin_hist_asignacion on public.admin_role_assignments;
create trigger admin_hist_asignacion after insert or update or delete on public.admin_role_assignments
  for each row execute function public.admin_hist_asignacion();

create or replace function public.admin_hist_rol_permiso() returns trigger language plpgsql security definer set search_path = '' as $$
declare r uuid := coalesce(new.role_id, old.role_id); pl boolean;
begin
  select es_plantilla into pl from public.admin_roles where id = r;
  perform public.admin_historial(case when coalesce(pl, false) then 'plantilla.' else 'rol.' end
                                 || case when tg_op = 'INSERT' then 'permiso_anadido' else 'permiso_retirado' end, 'aplicado', null, r,
    case when tg_op = 'DELETE' then to_jsonb(array[old.permission_key]) end,
    case when tg_op = 'INSERT' then to_jsonb(array[new.permission_key]) end,
    null, jsonb_build_object('usuarios_afectados', (select count(*) from public.admin_role_assignments where role_id = r)));
  return null;
end; $$;
revoke all on function public.admin_hist_rol_permiso() from public, anon, authenticated;
drop trigger if exists admin_hist_rol_permiso on public.admin_role_permissions;
create trigger admin_hist_rol_permiso after insert or delete on public.admin_role_permissions
  for each row execute function public.admin_hist_rol_permiso();

create or replace function public.admin_hist_excepcion() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_historial('excepcion.' || lower(tg_op), 'aplicado', coalesce(new.user_id, old.user_id), null,
    case when tg_op <> 'INSERT' then jsonb_build_object(old.permission_key, old.allowed) end,
    case when tg_op <> 'DELETE' then jsonb_build_object(new.permission_key, new.allowed) end);
  return null;
end; $$;
revoke all on function public.admin_hist_excepcion() from public, anon, authenticated;
drop trigger if exists admin_hist_excepcion on public.admin_user_permission_overrides;
create trigger admin_hist_excepcion after insert or update or delete on public.admin_user_permission_overrides
  for each row execute function public.admin_hist_excepcion();

create or replace function public.admin_hist_rol() returns trigger language plpgsql security definer set search_path = '' as $$
declare pl boolean := coalesce(new.es_plantilla, old.es_plantilla);
begin
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'updated_at') = (to_jsonb(old) - 'updated_at') then return null; end if;
  perform public.admin_historial(case when pl then 'plantilla.' else 'rol.' end || case tg_op when 'INSERT' then 'creado' when 'UPDATE' then 'modificado' else 'eliminado' end,
    'aplicado', null, coalesce(new.id, old.id),
    case when tg_op <> 'INSERT' then to_jsonb(old) - 'updated_at' end, case when tg_op <> 'DELETE' then to_jsonb(new) - 'updated_at' end);
  return null;
end; $$;
revoke all on function public.admin_hist_rol() from public, anon, authenticated;
drop trigger if exists admin_hist_rol on public.admin_roles;
create trigger admin_hist_rol after insert or update or delete on public.admin_roles for each row execute function public.admin_hist_rol();

-- Grupos heredados, superadministración y acceso (tabla user_roles).
create or replace function public.admin_hist_usuario() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform public.admin_historial('usuario.alta', 'aplicado', new.user_id, null, null,
      jsonb_build_object('superadministrador', new.is_super_admin, 'grupos', new.permissions, 'revocado', new.is_revoked));
  elsif tg_op = 'DELETE' then
    perform public.admin_historial('usuario.baja', 'aplicado', old.user_id, null,
      jsonb_build_object('superadministrador', old.is_super_admin, 'grupos', old.permissions, 'revocado', old.is_revoked), null);
  else
    if new.is_super_admin is distinct from old.is_super_admin then
      perform public.admin_historial(case when new.is_super_admin then 'superadmin.concedido' else 'superadmin.retirado' end, 'aplicado', new.user_id, null,
        jsonb_build_object('superadministrador', old.is_super_admin), jsonb_build_object('superadministrador', new.is_super_admin));
    end if;
    if new.permissions is distinct from old.permissions then
      perform public.admin_historial('grupo.cambiado', 'aplicado', new.user_id, null, to_jsonb(old.permissions), to_jsonb(new.permissions));
    end if;
    if new.is_revoked is distinct from old.is_revoked then
      perform public.admin_historial(case when new.is_revoked then 'acceso.revocado' else 'acceso.restaurado' end, 'aplicado', new.user_id, null,
        jsonb_build_object('revocado', old.is_revoked), jsonb_build_object('revocado', new.is_revoked));
      -- Revocar el acceso revoca también las autorizaciones financieras: restaurar el acceso NO las devuelve.
      if new.is_revoked then
        update public.admin_permisos_financieros set revocado_at = now(), revocado_por = auth.uid(), revocacion_motivo = 'Acceso de la cuenta revocado'
         where user_id = new.user_id and revocado_at is null;
      end if;
    end if;
  end if;
  return null;
end; $$;
revoke all on function public.admin_hist_usuario() from public, anon, authenticated;
drop trigger if exists admin_hist_usuario on public.user_roles;
create trigger admin_hist_usuario after insert or update or delete on public.user_roles for each row execute function public.admin_hist_usuario();

create or replace function public.admin_hist_financiero() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform public.admin_historial('financiero.concedido', 'aplicado', new.user_id, null, null, to_jsonb(array[new.permission_key]),
      (select resuelta_por from public.admin_permiso_solicitudes where id = new.solicitud_id), jsonb_build_object('solicitud', new.solicitud_id));
  elsif new.revocado_at is not null and old.revocado_at is null then
    perform public.admin_historial('financiero.revocado', 'aplicado', new.user_id, null, to_jsonb(array[new.permission_key]), null, null,
      jsonb_build_object('motivo_revocacion', new.revocacion_motivo));
  elsif (to_jsonb(new) - array['revocado_at', 'revocado_por', 'revocacion_motivo']) <> (to_jsonb(old) - array['revocado_at', 'revocado_por', 'revocacion_motivo'])
        or old.revocado_at is not null then
    raise exception 'Una autorización financiera no se modifica: se revoca y, si procede, se solicita otra.' using errcode = '42501';
  end if;
  return null;
end; $$;
revoke all on function public.admin_hist_financiero() from public, anon, authenticated;
drop trigger if exists admin_hist_financiero on public.admin_permisos_financieros;
create trigger admin_hist_financiero after insert or update on public.admin_permisos_financieros for each row execute function public.admin_hist_financiero();

create or replace function public.admin_hist_solicitud() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform public.admin_historial('financiero.solicitado', 'pendiente', new.beneficiario, null, null, to_jsonb(array[new.permission_key]), null,
      jsonb_build_object('solicitud', new.id, 'solicitante', new.solicitante, 'motivo_solicitud', new.motivo, 'autosolicitud', new.solicitante = new.beneficiario));
  elsif new.estado <> old.estado then
    if old.estado <> 'pendiente' then raise exception 'La solicitud ya está resuelta.' using errcode = '42501'; end if;
    perform public.admin_historial('financiero.' || case new.estado when 'aprobada' then 'aprobado' when 'rechazada' then 'rechazado' else 'cancelado' end,
      case when new.estado = 'aprobada' then 'aplicado' else 'rechazado' end, new.beneficiario, null, null, to_jsonb(array[new.permission_key]),
      new.resuelta_por, jsonb_build_object('solicitud', new.id, 'solicitante', new.solicitante, 'motivo_resolucion', new.resolucion_motivo));
  elsif (to_jsonb(new) - array['estado', 'resuelta_por', 'resuelta_at', 'resolucion_motivo']) <> (to_jsonb(old) - array['estado', 'resuelta_por', 'resuelta_at', 'resolucion_motivo']) then
    raise exception 'Una solicitud no se modifica.' using errcode = '42501';
  end if;
  return null;
end; $$;
revoke all on function public.admin_hist_solicitud() from public, anon, authenticated;
drop trigger if exists admin_hist_solicitud on public.admin_permiso_solicitudes;
create trigger admin_hist_solicitud after insert or update on public.admin_permiso_solicitudes for each row execute function public.admin_hist_solicitud();

-- 4. Migración de datos: las claves financieras dejan de obtenerse por rol o excepción (no se inventan aprobaciones) -------
select set_config('mcp930.origen', 'migracion_rc7', true);
select set_config('mcp930.motivo', 'DEC-1: los permisos financieros solo se obtienen con autorización financiera de dos personas', true);
delete from public.admin_role_permissions where public.admin_es_permiso_financiero(permission_key);
delete from public.admin_user_permission_overrides where public.admin_es_permiso_financiero(permission_key);
select set_config('mcp930.origen', '', true);
select set_config('mcp930.motivo', '', true);

-- 5. Bloqueos: ninguna clave financiera en roles, plantillas ni excepciones; plantillas inmutables -------------------------
create or replace function public.admin_guardia_rol_permiso() returns trigger language plpgsql security definer set search_path = '' as $$
declare r uuid := coalesce(new.role_id, old.role_id);
begin
  if tg_op = 'INSERT' and public.admin_es_permiso_financiero(new.permission_key) then
    raise exception 'El permiso «%» es financiero: no se asigna por rol ni por plantilla, sino mediante una autorización financiera aprobada por otra persona.', new.permission_key
      using errcode = '42501';
  end if;
  if auth.uid() is not null and exists (select 1 from public.admin_roles where id = r and es_plantilla) then
    raise exception 'Las plantillas de perfil no se modifican: crea un rol a partir de la plantilla y personalízalo.' using errcode = '42501';
  end if;
  return coalesce(new, old);
end; $$;
revoke all on function public.admin_guardia_rol_permiso() from public, anon, authenticated;
drop trigger if exists admin_guardia_rol_permiso on public.admin_role_permissions;
create trigger admin_guardia_rol_permiso before insert or update or delete on public.admin_role_permissions
  for each row execute function public.admin_guardia_rol_permiso();

create or replace function public.admin_guardia_excepcion() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.admin_es_permiso_financiero(new.permission_key) then
    raise exception 'El permiso «%» es financiero: no se concede ni se retira con excepciones individuales.', new.permission_key using errcode = '42501';
  end if;
  return new;
end; $$;
revoke all on function public.admin_guardia_excepcion() from public, anon, authenticated;
drop trigger if exists admin_guardia_excepcion on public.admin_user_permission_overrides;
create trigger admin_guardia_excepcion before insert or update on public.admin_user_permission_overrides
  for each row execute function public.admin_guardia_excepcion();

create or replace function public.admin_guardia_plantilla() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and (old.es_plantilla or (tg_op = 'UPDATE' and (new.es_plantilla or new.plantilla_clave is distinct from old.plantilla_clave
                                                                            or new.permisos_financieros_sugeridos is distinct from old.permisos_financieros_sugeridos))) then
    raise exception 'Las plantillas de perfil no se modifican ni se eliminan.' using errcode = '42501';
  end if;
  return coalesce(new, old);
end; $$;
revoke all on function public.admin_guardia_plantilla() from public, anon, authenticated;
drop trigger if exists admin_guardia_plantilla on public.admin_roles;
create trigger admin_guardia_plantilla before update or delete on public.admin_roles for each row execute function public.admin_guardia_plantilla();

create or replace function public.admin_guardia_plantilla_alta() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and (new.es_plantilla or new.plantilla_clave is not null or cardinality(new.permisos_financieros_sugeridos) > 0) then
    raise exception 'Las plantillas de perfil solo las define el sistema.' using errcode = '42501';
  end if;
  return new;
end; $$;
revoke all on function public.admin_guardia_plantilla_alta() from public, anon, authenticated;
drop trigger if exists admin_guardia_plantilla_alta on public.admin_roles;
create trigger admin_guardia_plantilla_alta before insert on public.admin_roles for each row execute function public.admin_guardia_plantilla_alta();

-- 6. Comprobación de permisos (todas las vías: RLS, RPC, Edge Functions, web y móvil) --------------------------------------
create or replace function public.admin_permiso_financiero_vigente(p_user uuid, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user is not null and public.admin_es_permiso_financiero(p_key)
     and exists (select 1 from public.user_roles where user_id = p_user and not is_revoked)
     and exists (select 1 from public.admin_permisos_financieros where user_id = p_user and permission_key = p_key and revocado_at is null)
     -- Un rol de solo lectura no habilita acciones financieras de modificación (sí la consulta de justificantes y la exportación).
     and (p_key in ('store_finance.receipts', 'store_finance.export') or not public.admin_user_is_view_only(p_user));
$$;
revoke all on function public.admin_permiso_financiero_vigente(uuid, text) from public, anon, authenticated;

create or replace function public.has_admin_module_permission(p_module text, p_action text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  permission_name text := p_module || '.' || p_action;
  assigned_role uuid;
  overridden boolean;
begin
  if uid is null or not exists (select 1 from public.admin_permission_catalog where permission_key = permission_name) then return false; end if;
  -- DEC-1: las claves financieras nunca se heredan del superadministrador, del rol ni de excepciones.
  if public.admin_es_permiso_financiero(permission_name) then return public.admin_permiso_financiero_vigente(uid, permission_name); end if;
  if public.is_super_admin() then return true; end if;
  if not exists (select 1 from public.user_roles where user_id = uid and not is_revoked) then return false; end if;
  if p_action <> 'view' and public.admin_user_is_view_only(uid) then return false; end if;
  select allowed into overridden from public.admin_user_permission_overrides where user_id = uid and permission_key = permission_name;
  if found then return overridden; end if;
  select role_id into assigned_role from public.admin_role_assignments where user_id = uid;
  if not found then return false; end if;
  return exists (select 1 from public.admin_role_permissions where role_id = assigned_role and permission_key = permission_name);
end;
$$;
revoke all on function public.has_admin_module_permission(text, text) from public, anon;
grant execute on function public.has_admin_module_permission(text, text) to authenticated;

create or replace function public.admin_user_has_permission(p_user_id uuid, p_module text, p_action text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare allowed_value boolean; assigned_role uuid; k text := p_module || '.' || p_action;
begin
  if auth.role() <> 'service_role' then raise exception 'Forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.admin_permission_catalog where permission_key = k) then return false; end if;
  if public.admin_es_permiso_financiero(k) then return public.admin_permiso_financiero_vigente(p_user_id, k); end if;
  if not exists (select 1 from public.user_roles where user_id = p_user_id and not is_revoked) then return false; end if;
  if exists (select 1 from public.user_roles where user_id = p_user_id and is_super_admin and not is_revoked) then return true; end if;
  if p_action <> 'view' and public.admin_user_is_view_only(p_user_id) then return false; end if;
  select allowed into allowed_value from public.admin_user_permission_overrides where user_id = p_user_id and permission_key = k;
  if found then return allowed_value; end if;
  select role_id into assigned_role from public.admin_role_assignments where user_id = p_user_id;
  if not found then return false; end if;
  return exists (select 1 from public.admin_role_permissions where role_id = assigned_role and permission_key = k);
end;
$$;
revoke all on function public.admin_user_has_permission(uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_user_has_permission(uuid, text, text) to service_role;

create or replace function public.tienda_permiso_explicito(p_module text, p_action text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); k text := p_module || '.' || p_action; r uuid; o boolean;
begin
  if uid is null or not exists (select 1 from public.admin_permission_catalog where permission_key = k) then return false; end if;
  if public.admin_es_permiso_financiero(k) then return public.admin_permiso_financiero_vigente(uid, k); end if;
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

-- DEC-1: sin intervención excepcional. Se conserva la firma (clientes antiguos que envían p_excepcion): el motivo se ignora.
-- Devuelve siempre false («no excepcional») cuando hay permiso; si no, error.
create or replace function public.tienda_exigir_financiero(p_accion text, p_excepcion text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if public.tienda_permiso_explicito('store_finance', p_accion) then return false; end if;
  raise exception 'No tienes el permiso explícito «store_finance.%»: es una autorización financiera que debe concederte otra persona (DEC-1). Ser superadministrador o indicar un motivo no lo sustituye.', p_accion
    using errcode = '42501';
end; $$;
revoke all on function public.tienda_exigir_financiero(text, text) from public, anon, authenticated;

create or replace function public.tienda_mis_permisos_financieros() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'superadministrador', public.is_super_admin(),
    'explicitos', coalesce((select jsonb_agg(c.action_key order by c.action_key) from public.admin_permission_catalog c
                             where c.module_key = 'store_finance' and public.tienda_permiso_explicito('store_finance', c.action_key)), '[]'::jsonb),
    'confirmar_pagos', public.has_admin_module_permission('store_orders', 'confirm_payment'),
    'excepcion_superadministrador', false);
$$;
revoke all on function public.tienda_mis_permisos_financieros() from public, anon;
grant execute on function public.tienda_mis_permisos_financieros() to authenticated;

-- 7. Procedimiento de autorización financiera (dos personas) ---------------------------------------------------------------
create or replace function public.admin_fin_solicitar(p_email text, p_permisos text[], p_motivo text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare target uuid; k text; creadas jsonb := '[]'::jsonb; omitidas jsonb := '[]'::jsonb; sid uuid;
begin
  if not public.is_super_admin() then raise exception 'Solo un superadministrador puede solicitar autorizaciones financieras.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 10 then raise exception 'Indica el motivo de la solicitud (mínimo 10 caracteres).' using errcode = '22023'; end if;
  if coalesce(cardinality(p_permisos), 0) = 0 then raise exception 'Selecciona al menos un permiso financiero.' using errcode = '22023'; end if;
  select id into target from auth.users where lower(email) = lower(btrim(coalesce(p_email, '')));
  if target is null or not exists (select 1 from public.user_roles where user_id = target and not is_revoked) then
    raise exception 'La cuenta no existe o no tiene acceso autorizado al panel.' using errcode = '22023';
  end if;
  perform set_config('mcp930.origen', 'rpc:admin_fin_solicitar', true);
  perform set_config('mcp930.motivo', left(btrim(p_motivo), 500), true);
  foreach k in array (select array_agg(distinct x) from unnest(p_permisos) x) loop
    if not public.admin_es_permiso_financiero(k) then raise exception '«%» no es un permiso financiero.', k using errcode = '22023'; end if;
    if exists (select 1 from public.admin_permisos_financieros where user_id = target and permission_key = k and revocado_at is null) then
      omitidas := omitidas || jsonb_build_object('permiso', k, 'motivo', 'ya concedido');
    elsif exists (select 1 from public.admin_permiso_solicitudes where beneficiario = target and permission_key = k and estado = 'pendiente') then
      omitidas := omitidas || jsonb_build_object('permiso', k, 'motivo', 'ya hay una solicitud pendiente');
    else
      insert into public.admin_permiso_solicitudes (beneficiario, permission_key, motivo, solicitante) values (target, k, left(btrim(p_motivo), 500), auth.uid()) returning id into sid;
      creadas := creadas || jsonb_build_object('permiso', k, 'solicitud', sid);
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'creadas', creadas, 'omitidas', omitidas);
end; $$;
revoke all on function public.admin_fin_solicitar(text, text[], text) from public, anon;
grant execute on function public.admin_fin_solicitar(text, text[], text) to authenticated;

-- Aprobar o rechazar. Los intentos de autoaprobación NO lanzan error (se devolvería ok:false y quedarían sin rastro al
-- revertirse la transacción): se registran en el historial como «rechazado» y se informa a quien lo intentó.
create or replace function public.admin_fin_resolver(p_solicitud uuid, p_aprobar boolean, p_motivo text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.admin_permiso_solicitudes%rowtype; me uuid := auth.uid(); reciproca boolean; reciente boolean;
begin
  if not public.is_super_admin() then raise exception 'Solo un superadministrador puede resolver autorizaciones financieras.' using errcode = '42501'; end if;
  select * into s from public.admin_permiso_solicitudes where id = p_solicitud for update;
  if not found then raise exception 'La solicitud no existe.' using errcode = 'P0002'; end if;
  perform set_config('mcp930.origen', 'rpc:admin_fin_resolver', true);
  perform set_config('mcp930.motivo', left(btrim(coalesce(p_motivo, '')), 500), true);
  if me = s.beneficiario or me = s.solicitante then
    perform public.admin_historial('intento.autoaprobacion', 'rechazado', s.beneficiario, null, null, to_jsonb(array[s.permission_key]), me,
      jsonb_build_object('solicitud', s.id, 'motivo_rechazo', case when me = s.beneficiario then 'es el beneficiario' else 'es quien la solicitó' end));
    return jsonb_build_object('ok', false, 'error', 'No puedes resolver esta solicitud: debe hacerlo otra persona distinta de quien la pidió y de quien recibe el permiso. El intento queda registrado.');
  end if;
  if s.estado <> 'pendiente' then return jsonb_build_object('ok', false, 'error', 'La solicitud ya está resuelta (' || s.estado || ').'); end if;
  if not p_aprobar then
    if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indica el motivo del rechazo.' using errcode = '22023'; end if;
    update public.admin_permiso_solicitudes set estado = 'rechazada', resuelta_por = me, resuelta_at = now(), resolucion_motivo = left(btrim(p_motivo), 500) where id = s.id;
    return jsonb_build_object('ok', true, 'estado', 'rechazada');
  end if;
  if not exists (select 1 from public.user_roles where user_id = s.beneficiario and not is_revoked) then
    return jsonb_build_object('ok', false, 'error', 'La cuenta beneficiaria ya no tiene acceso autorizado.');
  end if;
  -- Señales para la revisión del propietario (no bloquean: con dos superadministradores el procedimiento sería imposible).
  reciproca := exists (select 1 from public.admin_permiso_solicitudes x where x.estado = 'aprobada' and x.beneficiario = me and x.resuelta_por = s.beneficiario);
  reciente := exists (select 1 from public.admin_permisos_historial h where h.evento = 'superadmin.concedido' and h.afectado = me and h.created_at > now() - interval '30 days');
  update public.admin_permiso_solicitudes set estado = 'aprobada', resuelta_por = me, resuelta_at = now(), resolucion_motivo = nullif(left(btrim(coalesce(p_motivo, '')), 500), '') where id = s.id;
  insert into public.admin_permisos_financieros (user_id, permission_key, solicitud_id) values (s.beneficiario, s.permission_key, s.id);
  if reciproca or reciente then
    perform public.admin_historial('alerta.aprobacion', 'aplicado', s.beneficiario, null, null, to_jsonb(array[s.permission_key]), me,
      jsonb_build_object('solicitud', s.id, 'aprobacion_reciproca', reciproca, 'aprobador_superadmin_reciente', reciente));
  end if;
  return jsonb_build_object('ok', true, 'estado', 'aprobada', 'alertas', jsonb_build_object('reciproca', reciproca, 'aprobador_reciente', reciente));
end; $$;
revoke all on function public.admin_fin_resolver(uuid, boolean, text) from public, anon;
grant execute on function public.admin_fin_resolver(uuid, boolean, text) to authenticated;

create or replace function public.admin_fin_cancelar(p_solicitud uuid, p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.admin_permiso_solicitudes%rowtype;
begin
  select * into s from public.admin_permiso_solicitudes where id = p_solicitud for update;
  if not found then raise exception 'La solicitud no existe.' using errcode = 'P0002'; end if;
  if not (public.is_super_admin() or s.solicitante = auth.uid() or s.beneficiario = auth.uid()) then raise exception 'No puedes cancelar esta solicitud.' using errcode = '42501'; end if;
  if s.estado <> 'pendiente' then raise exception 'La solicitud ya está resuelta.'; end if;
  perform set_config('mcp930.origen', 'rpc:admin_fin_cancelar', true);
  update public.admin_permiso_solicitudes set estado = 'cancelada', resuelta_por = auth.uid(), resuelta_at = now(),
         resolucion_motivo = nullif(left(btrim(coalesce(p_motivo, '')), 500), '') where id = s.id;
end; $$;
revoke all on function public.admin_fin_cancelar(uuid, text) from public, anon;
grant execute on function public.admin_fin_cancelar(uuid, text) to authenticated;

-- Revocar reduce privilegios: basta una persona (superadministrador, o la propia persona que renuncia). Efecto inmediato.
create or replace function public.admin_fin_revocar(p_user uuid, p_permiso text, p_motivo text)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not (public.is_super_admin() or p_user = auth.uid()) then raise exception 'Solo un superadministrador (o la propia persona) puede revocar.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indica el motivo de la revocación.' using errcode = '22023'; end if;
  perform set_config('mcp930.origen', 'rpc:admin_fin_revocar', true);
  perform set_config('mcp930.motivo', left(btrim(p_motivo), 500), true);
  update public.admin_permisos_financieros set revocado_at = now(), revocado_por = auth.uid(), revocacion_motivo = left(btrim(p_motivo), 500)
   where user_id = p_user and revocado_at is null and (p_permiso is null or permission_key = p_permiso);
  get diagnostics n = row_count;
  return n;
end; $$;
revoke all on function public.admin_fin_revocar(uuid, text, text) from public, anon;
grant execute on function public.admin_fin_revocar(uuid, text, text) to authenticated;

create or replace function public.admin_fin_estado() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.is_super_admin() or public.has_admin_module_permission('roles_audit', 'view')) then
    raise exception 'No tienes permiso para consultar las autorizaciones financieras.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'superadministradores_activos', (select count(*) from public.user_roles where is_super_admin and not is_revoked),
    'permisos', (select coalesce(jsonb_agg(jsonb_build_object('permiso', c.permission_key, 'etiqueta', c.label) order by c.permission_key), '[]'::jsonb)
                   from public.admin_permission_catalog c where public.admin_es_permiso_financiero(c.permission_key)),
    'vigentes', (select coalesce(jsonb_agg(jsonb_build_object('user_id', f.user_id, 'email', u.email, 'nombre', ur.nombre, 'permiso', f.permission_key,
                   'concedido_at', f.concedido_at, 'solicitante', s.solicitante, 'aprobador', s.resuelta_por,
                   'aprobador_email', (select email from auth.users where id = s.resuelta_por)) order by u.email, f.permission_key), '[]'::jsonb)
                   from public.admin_permisos_financieros f join auth.users u on u.id = f.user_id
                   join public.admin_permiso_solicitudes s on s.id = f.solicitud_id left join public.user_roles ur on ur.user_id = f.user_id
                  where f.revocado_at is null),
    'solicitudes', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'beneficiario', s.beneficiario, 'email', u.email, 'permiso', s.permission_key,
                      'motivo', s.motivo, 'solicitante', s.solicitante, 'solicitante_email', (select email from auth.users where id = s.solicitante),
                      'estado', s.estado, 'resuelta_por', s.resuelta_por, 'created_at', s.created_at, 'resuelta_at', s.resuelta_at) order by s.created_at desc), '[]'::jsonb)
                      from public.admin_permiso_solicitudes s join auth.users u on u.id = s.beneficiario
                     where s.estado = 'pendiente' or s.resuelta_at > now() - interval '90 days'),
    'yo', auth.uid());
end; $$;
revoke all on function public.admin_fin_estado() from public, anon;
grant execute on function public.admin_fin_estado() to authenticated;

-- 8. RPC de roles: protegidas frente a clientes antiguos (DR-40/DR-41) ---------------------------------------------------
-- Versión heredada (app móvil publicada y versiones antiguas): ya no puede tocar los permisos de la tienda (store_*) —que se
-- gestionan solo en la web— ni claves financieras ni plantillas. Las claves store_* del rol se conservan tal cual.
create or replace function public.admin_save_role_permissions(p_role_id uuid, p_permissions text[])
returns void language plpgsql security definer set search_path = '' as $$
declare pedidos text[];
begin
  if not public.is_super_admin() then raise exception 'Solo Super Admin puede administrar roles.' using errcode='42501'; end if;
  if not exists(select 1 from public.admin_roles where id=p_role_id) then raise exception 'No se encontró el rol.'; end if;
  if exists(select 1 from public.admin_roles where id=p_role_id and es_plantilla) then raise exception 'Las plantillas de perfil no se modifican.' using errcode='42501'; end if;
  if exists(select 1 from unnest(coalesce(p_permissions,'{}')) x where not exists(select 1 from public.admin_permission_catalog c where c.permission_key=x)) then raise exception 'La lista contiene permisos desconocidos.'; end if;
  select array_agg(distinct x) into pedidos from unnest(coalesce(p_permissions,'{}')) x where x not like 'store\_%' and x not like 'roles\_audit.%';
  if exists(select 1 from public.admin_roles where id=p_role_id and view_only)
     and exists(select 1 from unnest(coalesce(pedidos,'{}')) x join public.admin_permission_catalog c on c.permission_key=x where c.action_key<>'view') then
    raise exception 'Este rol es de solo lectura: solo admite permisos de visualizar.' using errcode='42501';
  end if;
  perform set_config('mcp930.origen', 'rpc:admin_save_role_permissions (heredada)', true);
  delete from public.admin_role_permissions where role_id=p_role_id and permission_key not like 'store\_%' and permission_key not like 'roles\_audit.%'
    and permission_key <> all(coalesce(pedidos,'{}'));
  insert into public.admin_role_permissions(role_id,permission_key) select p_role_id, x from unnest(coalesce(pedidos,'{}')) x on conflict do nothing;
  update public.admin_roles set updated_at=now() where id=p_role_id;
end;
$$;

create or replace function public.admin_save_user_overrides(p_user_id uuid, p_overrides jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare item record;
begin
  if not public.is_super_admin() then raise exception 'Solo Super Admin puede cambiar excepciones.' using errcode='42501'; end if;
  if p_user_id=auth.uid() then raise exception 'No puedes cambiar tus propios permisos.' using errcode='42501'; end if;
  if exists(select 1 from public.user_roles where user_id=p_user_id and is_super_admin and not is_revoked) then raise exception 'Las cuentas Super Admin conservan sus permisos protegidos.' using errcode='42501'; end if;
  if not exists(select 1 from public.admin_role_assignments where user_id=p_user_id) then raise exception 'Asigna un rol antes de configurar excepciones.'; end if;
  if jsonb_typeof(coalesce(p_overrides,'{}'::jsonb)) <> 'object' then raise exception 'Formato de excepciones inválido.'; end if;
  perform set_config('mcp930.origen', 'rpc:admin_save_user_overrides (heredada)', true);
  delete from public.admin_user_permission_overrides where user_id=p_user_id and permission_key not like 'store\_%' and permission_key not like 'roles\_audit.%';
  for item in select key,value from jsonb_each(coalesce(p_overrides,'{}'::jsonb)) where key not like 'store\_%' and key not like 'roles\_audit.%' loop
    if not exists(select 1 from public.admin_permission_catalog where permission_key=item.key) or jsonb_typeof(item.value)<>'boolean' then raise exception 'Excepción de permiso inválida.'; end if;
    if (item.value)::text::boolean and public.admin_user_is_view_only(p_user_id)
       and exists(select 1 from public.admin_permission_catalog where permission_key=item.key and action_key<>'view') then
      raise exception 'Esta persona tiene un rol de solo lectura: no se le pueden permitir acciones de modificar.' using errcode='42501';
    end if;
    insert into public.admin_user_permission_overrides(user_id,permission_key,allowed,updated_by) values(p_user_id,item.key,(item.value)::text::boolean,auth.uid());
  end loop;
end;
$$;

-- Versión web (RC7): reemplazo completo, incluidos los permisos de la tienda NO financieros; motivo opcional para el historial.
create or replace function public.admin_guardar_permisos_rol(p_role_id uuid, p_permisos text[], p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare fin text;
begin
  if not public.is_super_admin() then raise exception 'Solo Super Admin puede administrar roles.' using errcode='42501'; end if;
  if not exists(select 1 from public.admin_roles where id=p_role_id) then raise exception 'No se encontró el rol.'; end if;
  if exists(select 1 from public.admin_roles where id=p_role_id and es_plantilla) then raise exception 'Las plantillas de perfil no se modifican: crea un rol a partir de la plantilla.' using errcode='42501'; end if;
  if exists(select 1 from unnest(coalesce(p_permisos,'{}')) x where not exists(select 1 from public.admin_permission_catalog c where c.permission_key=x)) then raise exception 'La lista contiene permisos desconocidos.'; end if;
  select x into fin from unnest(coalesce(p_permisos,'{}')) x where public.admin_es_permiso_financiero(x) limit 1;
  if fin is not null then
    raise exception 'El permiso «%» es financiero: se concede con una autorización financiera aprobada por otra persona, no en el rol.', fin using errcode='42501';
  end if;
  if exists(select 1 from public.admin_roles where id=p_role_id and view_only)
     and exists(select 1 from unnest(coalesce(p_permisos,'{}')) x join public.admin_permission_catalog c on c.permission_key=x where c.action_key<>'view') then
    raise exception 'Este rol es de solo lectura: solo admite permisos de visualizar.' using errcode='42501';
  end if;
  perform set_config('mcp930.origen', 'rpc:admin_guardar_permisos_rol', true);
  perform set_config('mcp930.motivo', left(btrim(coalesce(p_motivo, '')), 500), true);
  delete from public.admin_role_permissions where role_id=p_role_id and permission_key <> all(coalesce(p_permisos,'{}'));
  insert into public.admin_role_permissions(role_id,permission_key) select distinct p_role_id, x from unnest(coalesce(p_permisos,'{}')) x on conflict do nothing;
  update public.admin_roles set updated_at=now() where id=p_role_id;
end;
$$;
revoke all on function public.admin_guardar_permisos_rol(uuid, text[], text) from public, anon;
grant execute on function public.admin_guardar_permisos_rol(uuid, text[], text) to authenticated;

create or replace function public.admin_guardar_excepciones(p_user_id uuid, p_overrides jsonb, p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare item record;
begin
  if not public.is_super_admin() then raise exception 'Solo Super Admin puede cambiar excepciones.' using errcode='42501'; end if;
  if p_user_id=auth.uid() then raise exception 'No puedes cambiar tus propios permisos.' using errcode='42501'; end if;
  if exists(select 1 from public.user_roles where user_id=p_user_id and is_super_admin and not is_revoked) then raise exception 'Las cuentas Super Admin conservan sus permisos protegidos.' using errcode='42501'; end if;
  if not exists(select 1 from public.admin_role_assignments where user_id=p_user_id) then raise exception 'Asigna un rol antes de configurar excepciones.'; end if;
  if jsonb_typeof(coalesce(p_overrides,'{}'::jsonb)) <> 'object' then raise exception 'Formato de excepciones inválido.'; end if;
  perform set_config('mcp930.origen', 'rpc:admin_guardar_excepciones', true);
  perform set_config('mcp930.motivo', left(btrim(coalesce(p_motivo, '')), 500), true);
  delete from public.admin_user_permission_overrides where user_id=p_user_id;
  for item in select key,value from jsonb_each(coalesce(p_overrides,'{}'::jsonb)) loop
    if not exists(select 1 from public.admin_permission_catalog where permission_key=item.key) or jsonb_typeof(item.value)<>'boolean' then raise exception 'Excepción de permiso inválida.'; end if;
    if public.admin_es_permiso_financiero(item.key) then
      raise exception 'El permiso «%» es financiero: no admite excepciones individuales.', item.key using errcode='42501';
    end if;
    if (item.value)::text::boolean and public.admin_user_is_view_only(p_user_id)
       and exists(select 1 from public.admin_permission_catalog where permission_key=item.key and action_key<>'view') then
      raise exception 'Esta persona tiene un rol de solo lectura: no se le pueden permitir acciones de modificar.' using errcode='42501';
    end if;
    insert into public.admin_user_permission_overrides(user_id,permission_key,allowed,updated_by) values(p_user_id,item.key,(item.value)::text::boolean,auth.uid());
  end loop;
end;
$$;
revoke all on function public.admin_guardar_excepciones(uuid, jsonb, text) from public, anon;
grant execute on function public.admin_guardar_excepciones(uuid, jsonb, text) to authenticated;

create or replace function public.admin_save_role(p_name text, p_description text default '', p_role_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare result_id uuid;
begin
  if not public.is_super_admin() then raise exception 'Solo Super Admin puede administrar roles.' using errcode='42501'; end if;
  if nullif(btrim(p_name),'') is null or length(btrim(p_name)) > 80 then raise exception 'El nombre del rol es obligatorio (máximo 80 caracteres).'; end if;
  if p_role_id is null then
    insert into public.admin_roles(name,description,created_by) values (btrim(p_name),left(coalesce(p_description,''),300),auth.uid()) returning id into result_id;
  else
    if exists(select 1 from public.admin_roles where id=p_role_id and es_plantilla) then raise exception 'Las plantillas de perfil no se modifican.' using errcode='42501'; end if;
    update public.admin_roles set name=btrim(p_name),description=left(coalesce(p_description,''),300),updated_at=now() where id=p_role_id returning id into result_id;
    if result_id is null then raise exception 'No se encontró el rol.'; end if;
  end if;
  return result_id;
end;
$$;

-- 9. Plantillas de perfil (DEC-5) ------------------------------------------------------------------------------------
create or replace function public.admin_rol_desde_plantilla(p_plantilla uuid, p_nombre text, p_descripcion text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare t public.admin_roles%rowtype; rid uuid;
begin
  if not public.is_super_admin() then raise exception 'Solo Super Admin puede administrar roles.' using errcode='42501'; end if;
  select * into t from public.admin_roles where id = p_plantilla and es_plantilla;
  if not found then raise exception 'La plantilla no existe.' using errcode = 'P0002'; end if;
  if nullif(btrim(p_nombre),'') is null or length(btrim(p_nombre)) > 80 then raise exception 'El nombre del rol es obligatorio (máximo 80 caracteres).'; end if;
  perform set_config('mcp930.origen', 'rpc:admin_rol_desde_plantilla', true);
  insert into public.admin_roles(name, description, created_by, plantilla_origen, view_only)
    values (btrim(p_nombre), left(coalesce(nullif(btrim(p_descripcion), ''), t.description), 300), auth.uid(), t.id, t.view_only) returning id into rid;
  insert into public.admin_role_permissions(role_id, permission_key) select rid, permission_key from public.admin_role_permissions where role_id = t.id;
  return rid;
end; $$;
revoke all on function public.admin_rol_desde_plantilla(uuid, text, text) from public, anon;
grant execute on function public.admin_rol_desde_plantilla(uuid, text, text) to authenticated;

create or replace function public.admin_rol_diferencias(p_rol uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.admin_roles%rowtype; t public.admin_roles%rowtype;
begin
  if not (public.is_super_admin() or public.has_admin_module_permission('roles_audit', 'view')) then raise exception 'No autorizado.' using errcode = '42501'; end if;
  select * into r from public.admin_roles where id = p_rol;
  if not found then raise exception 'El rol no existe.' using errcode = 'P0002'; end if;
  if r.plantilla_origen is null then return jsonb_build_object('plantilla', null); end if;
  select * into t from public.admin_roles where id = r.plantilla_origen;
  return jsonb_build_object('plantilla', t.name, 'plantilla_id', t.id,
    'anadidos', coalesce((select jsonb_agg(permission_key order by permission_key) from public.admin_role_permissions where role_id = r.id
                           and permission_key not in (select permission_key from public.admin_role_permissions where role_id = t.id)), '[]'::jsonb),
    'retirados', coalesce((select jsonb_agg(permission_key order by permission_key) from public.admin_role_permissions where role_id = t.id
                            and permission_key not in (select permission_key from public.admin_role_permissions where role_id = r.id)), '[]'::jsonb),
    'financieros_sugeridos', to_jsonb(t.permisos_financieros_sugeridos));
end; $$;
revoke all on function public.admin_rol_diferencias(uuid) from public, anon;
grant execute on function public.admin_rol_diferencias(uuid) to authenticated;

do $$
declare
  p record; rid uuid;
  plantillas jsonb := jsonb_build_array(
    jsonb_build_object('clave', 'superadministrador', 'nombre', 'Plantilla · 1 Superadministración general',
      'desc', 'Administración general y configuración. Sin privilegios financieros: estos solo se obtienen con autorización financiera.',
      'permisos', (select jsonb_agg(permission_key) from public.admin_permission_catalog where not public.admin_es_permiso_financiero(permission_key)), 'fin', '[]'::jsonb),
    jsonb_build_object('clave', 'responsable_tienda', 'nombre', 'Plantilla · 2 Responsable de tienda',
      'desc', 'Vendedores, artículos, catálogo y publicación.',
      'permisos', jsonb_build_array('store_articles.view', 'store_articles.create', 'store_articles.edit', 'store_articles.delete', 'store_articles.publish',
                                    'store_vendors.view', 'store_vendors.manage', 'store_orders.view'), 'fin', '[]'::jsonb),
    jsonb_build_object('clave', 'responsable_pedidos', 'nombre', 'Plantilla · 3 Responsable de pedidos',
      'desc', 'Seguimiento de pedidos, pagos del comprador, entregas y atención operativa.',
      'permisos', jsonb_build_array('store_orders.view', 'store_orders.status', 'store_orders.deliver', 'store_orders.cancel', 'store_articles.view', 'store_vendors.view'),
      'fin', jsonb_build_array('store_orders.confirm_payment')),
    jsonb_build_object('clave', 'tesoreria_preparacion', 'nombre', 'Plantilla · 4 Tesorería: preparación',
      'desc', 'Prepara liquidaciones, registra cobros, propone regularizaciones y adjunta justificantes.',
      'permisos', jsonb_build_array('store_finance.view', 'store_finance.contributions', 'store_finance.adjust', 'store_orders.view', 'store_vendors.view'),
      'fin', jsonb_build_array('store_finance.prepare', 'store_finance.refund', 'store_finance.receipts')),
    jsonb_build_object('clave', 'tesoreria_validacion', 'nombre', 'Plantilla · 5 Tesorería: validación',
      'desc', 'Verifica y confirma lo preparado por OTRA persona: liquidaciones, cobros y regularizaciones.',
      'permisos', jsonb_build_array('store_finance.view', 'store_finance.contributions', 'store_finance.adjust', 'store_orders.view', 'store_vendors.view'),
      'fin', jsonb_build_array('store_finance.settle', 'store_finance.receipts', 'store_finance.export')),
    jsonb_build_object('clave', 'auditor', 'nombre', 'Plantilla · 6 Auditor / Consultor',
      'desc', 'Consulta de información e historial, sin permisos de modificación.',
      'permisos', jsonb_build_array('store_articles.view', 'store_orders.view', 'store_vendors.view', 'store_finance.view', 'store_finance.contributions',
                                    'store_finance.adjust', 'roles_audit.view', 'dashboard.view'),
      'fin', jsonb_build_array('store_finance.receipts', 'store_finance.export')));
begin
  perform set_config('mcp930.origen', 'migracion_rc7', true);
  for p in select e from jsonb_array_elements(plantillas) e loop
    select id into rid from public.admin_roles where plantilla_clave = p.e ->> 'clave';
    if rid is null then
      insert into public.admin_roles (name, description, es_plantilla, plantilla_clave, permisos_financieros_sugeridos)
        values (p.e ->> 'nombre', p.e ->> 'desc', true, p.e ->> 'clave', array(select jsonb_array_elements_text(p.e -> 'fin')))
        returning id into rid;
      insert into public.admin_role_permissions (role_id, permission_key)
        select rid, k from jsonb_array_elements_text(p.e -> 'permisos') k
         where exists (select 1 from public.admin_permission_catalog c where c.permission_key = k)
        on conflict do nothing;
    end if;
  end loop;
  perform set_config('mcp930.origen', '', true);
end $$;
