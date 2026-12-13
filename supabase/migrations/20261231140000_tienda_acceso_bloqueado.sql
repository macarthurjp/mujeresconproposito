-- Tienda Solidaria · estado «bloqueado» del acceso del colaborador (2026-12-13).
-- Cuando la cuenta invitada no se puede vincular (rol administrativo, superadministradora, otra ficha…), tienda_colab_aceptar
-- marca la invitación «bloqueada»; la ficha seguía en acceso_estado = 'invitado' y la administración mostraba «Invitación
-- pendiente». Ahora la ficha pasa a 'bloqueado' («Vinculación bloqueada»). Una invitación nueva la devuelve a 'invitado'
-- (tienda_colab_invitacion_crear) y aceptarla, a 'activo'. Corrige también las fichas ya afectadas.
alter table public.tienda_vendedores drop constraint if exists tienda_vendedores_acceso_estado_check;
alter table public.tienda_vendedores add constraint tienda_vendedores_acceso_estado_check
  check (acceso_estado in ('sin_acceso', 'invitado', 'activo', 'suspendido', 'bloqueado'));

create or replace function public.tienda_colab_aceptar(p_invitacion uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  elsif exists (select 1 from public.user_roles where user_id = uid and is_revoked) then conflicto := 'la cuenta está revocada en MCP930';
  elsif exists (select 1 from public.user_roles where user_id = uid and is_super_admin) then conflicto := 'la cuenta es de superadministradora';
  elsif exists (select 1 from public.admin_role_assignments where user_id = uid and role_id <> public.tienda_rol_colaborador()) then conflicto := 'la cuenta ya tiene un rol administrativo';
  elsif exists (select 1 from public.admin_user_permission_overrides where user_id = uid and allowed) then conflicto := 'la cuenta tiene permisos administrativos individuales';
  end if;
  if conflicto is not null then
    update public.tienda_colab_invitaciones set estado = 'bloqueada', motivo = conflicto where id = p_invitacion;
    -- 2026-12-13: la ficha refleja el bloqueo (antes seguía en «invitado» y se veía «Invitación pendiente»).
    update public.tienda_vendedores set acceso_estado = 'bloqueado' where id = v.id and acceso_estado = 'invitado';
    perform public.tienda_auditar('colaborador.vinculacion_bloqueada', 'tienda_vendedores', v.id::text, jsonb_build_object('invitacion', p_invitacion, 'motivo', conflicto));
    return jsonb_build_object('bloqueada', true, 'mensaje', 'No se pudo vincular la cuenta: ' || conflicto || '. MCP930 revisará el caso y te avisará.');
  end if;
  insert into public.user_roles (user_id, email, nombre, is_super_admin, permissions, is_revoked)
  values (uid, i.email, v.nombre_comercial, false, array['read_only'], false) on conflict (user_id) do nothing;
  update public.tienda_vendedores set user_id = uid, acceso_estado = 'activo' where id = v.id;
  insert into public.admin_role_assignments (user_id, role_id, assigned_by) values (uid, public.tienda_rol_colaborador(), i.created_by)
  on conflict (user_id) do nothing;
  update public.tienda_colab_invitaciones set estado = 'usada', usada_at = now() where id = p_invitacion;
  perform public.tienda_auditar('colaborador.vinculado', 'tienda_vendedores', v.id::text, jsonb_build_object('invitacion', p_invitacion, 'usuario', uid));
  perform public.tienda_aviso_colaborador(v.id, 'acuerdo_modificado', 'Bienvenida a Mi Tienda Solidaria',
    'Tu cuenta quedó vinculada a ' || v.nombre_comercial || '. Ya puedes gestionar tus artículos, pedidos y aportes.', 'bienvenida:' || v.id);
  return jsonb_build_object('vendedor', v.id);
end; $function$;

revoke all on function public.tienda_colab_aceptar(uuid) from public, anon;
grant execute on function public.tienda_colab_aceptar(uuid) to authenticated;

-- Fichas ya afectadas: en «invitado» sin invitación pendiente y cuya última invitación quedó bloqueada.
update public.tienda_vendedores v set acceso_estado = 'bloqueado'
 where v.acceso_estado = 'invitado' and v.user_id is null
   and not exists (select 1 from public.tienda_colab_invitaciones i where i.vendedor_id = v.id and i.estado = 'pendiente')
   and (select i.estado from public.tienda_colab_invitaciones i where i.vendedor_id = v.id order by i.created_at desc limit 1) = 'bloqueada';
