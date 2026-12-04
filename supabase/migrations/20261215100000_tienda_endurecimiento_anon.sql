-- Auditoría integral (2026-12-04) — correcciones de seguridad locales. Sin cambios de reglas de negocio ni de fórmulas.
--
-- AUD-01 (P0): tienda_acuerdo_historial comprobaba «not (permiso or tienda_mi_vendedor() = p_vendedor)». Para una sesión
--   anónima o una cuenta sin colaborador vinculado, tienda_mi_vendedor() es NULL, la condición vale NULL y el RAISE no se
--   ejecuta: cualquiera (incluso sin sesión) leía el historial del acuerdo de cualquier colaborador (porcentajes, motivos
--   y responsables). Los id de colaborador son públicos en tienda_catalogo().
-- AUD-02 (P2): las funciones nuevas de DR-UX01..08 (migr. 20261210-20261213) no retiraron el EXECUTE que Supabase concede
--   por defecto a anon/PUBLIC, y dos tablas nuevas conservaban los privilegios por defecto de anon. Se restablece la regla
--   aprobada desde RC6 (prueba P2-8): anon solo ejecuta tienda_catalogo, tienda_orden_publica y tienda_publica_config, y no
--   tiene privilegios sobre tablas tienda_*. Los privilegios efectivos de authenticated y service_role NO cambian.
-- AUD-03 (P3): tienda_articulo_aporte_fijar aceptaba p_pct NULL (la validación «not (p_pct > 0 ...)» vale NULL) y podía
--   dejar sin porcentaje un artículo no publicado.

create or replace function public.tienda_acuerdo_historial(p_vendedor uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.has_admin_module_permission('store_vendors', 'view') or coalesce(public.tienda_mi_vendedor() = p_vendedor, false)) then
    raise exception 'No tienes permiso para consultar este acuerdo.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('fecha', au.at, 'accion', au.accion, 'detalle', au.detalle,
           'responsable', coalesce(ur.nombre, ur.email, 'MCP930')) order by au.at desc)
    from public.tienda_auditoria au left join public.user_roles ur on ur.user_id = au.user_id
   where (au.entidad = 'tienda_vendedores' and au.entidad_id = p_vendedor::text and au.accion = 'acuerdo.modificado')
      or (au.entidad = 'tienda_articulos' and au.accion = 'acuerdo.articulo' and au.entidad_id in (select id::text from public.tienda_articulos where vendedor_id = p_vendedor))), '[]'::jsonb);
end; $$;

create or replace function public.tienda_articulo_aporte_fijar(p_articulo uuid, p_pct numeric, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare a record; modo text;
begin
  if not public.has_admin_module_permission('store_agreements', 'manage') then raise exception 'No tienes permiso para modificar acuerdos solidarios.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 10 then raise exception 'Indica la justificación (mínimo 10 caracteres).' using errcode = '22023'; end if;
  if p_pct is null or not (p_pct > 0 and p_pct <= 100) then raise exception 'El porcentaje debe ser mayor que 0 %% y no superar el 100 %%.' using errcode = '22023'; end if;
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

-- AUD-02: anon y PUBLIC fuera de toda función tienda_* salvo las tres públicas. Antes de retirar PUBLIC se concede de
-- forma explícita a authenticated / service_role lo que hoy ejecutan (aunque fuera vía PUBLIC), para no cambiar su acceso.
do $$
declare f record; sig text; auth_ok boolean; svc_ok boolean;
begin
  for f in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'tienda\_%' and p.prokind = 'f'
              and p.proname not in ('tienda_catalogo', 'tienda_orden_publica', 'tienda_publica_config') loop
    sig := f.oid::regprocedure::text;
    auth_ok := has_function_privilege('authenticated', f.oid, 'execute');
    svc_ok := has_function_privilege('service_role', f.oid, 'execute');
    if auth_ok then execute format('grant execute on function %s to authenticated', sig); end if;
    if svc_ok then execute format('grant execute on function %s to service_role', sig); end if;
    execute format('revoke all on function %s from public, anon', sig);
  end loop;
end $$;

-- Tablas nuevas sin políticas (solo se usan desde funciones SECURITY DEFINER y service_role): sin privilegios de cliente.
revoke all on public.tienda_colab_invitaciones from anon, authenticated;
revoke all on public.tienda_aportes_declarados from anon, authenticated;

-- AUD-04 (P2): el trigger de auditoría del perfil (migr. 20261212) guardaba en la auditoría inmutable los valores anteriores y
--   posteriores de TODOS los campos, incluidos los personales y bancarios. Regla aprobada en RC6 (RC6-M21, migr. 20261205,
--   «Auditoría de vendedores sin datos personales»): de los campos personales solo consta que cambiaron. Se aplica la misma
--   lista de RC6 más datos_bancarios; de perfil_pendiente (propuesta de datos sensibles) solo constan los campos propuestos.
create or replace function public.tienda_vendedor_auditar_perfil()
returns trigger language plpgsql security definer set search_path = '' as $$
declare campos text[] := array['logo_url','nombre_comercial','nombre_legal','descripcion_comercial','pais','direccion','contacto_nombre',
  'contacto_email','contacto_telefono','telefono_publico','redes','instrucciones_pago','datos_bancarios','aporte_modo','aporte_pct',
  'frecuencia_liquidacion','moneda','activo','acceso_estado','user_id','perfil_pendiente'];
  personales text[] := array['nombre_legal','contacto_nombre','contacto_email','contacto_telefono','identificacion_fiscal','telefono_publico',
  'instrucciones_pago','acuerdo_notas','datos_bancarios'];
  k text; antes jsonb := '{}'::jsonb; despues jsonb := '{}'::jsonb;
begin
  foreach k in array campos loop
    if to_jsonb(old)->k is distinct from to_jsonb(new)->k then
      if k = any(personales) then
        antes := antes || jsonb_build_object(k, 'protegido'); despues := despues || jsonb_build_object(k, 'modificado');
      elsif k = 'perfil_pendiente' then
        antes := antes || jsonb_build_object(k, coalesce((select jsonb_agg(x order by x) from jsonb_object_keys(coalesce(old.perfil_pendiente, '{}'::jsonb)) x), '[]'::jsonb));
        despues := despues || jsonb_build_object(k, coalesce((select jsonb_agg(x order by x) from jsonb_object_keys(coalesce(new.perfil_pendiente, '{}'::jsonb)) x), '[]'::jsonb));
      else
        antes := antes || jsonb_build_object(k, to_jsonb(old)->k); despues := despues || jsonb_build_object(k, to_jsonb(new)->k);
      end if;
    end if;
  end loop;
  if antes <> '{}'::jsonb then
    perform public.tienda_auditar('vendedor.modificado','tienda_vendedores',new.id::text,
      jsonb_build_object('antes',antes,'despues',despues,'revision',old.perfil_pendiente is distinct from new.perfil_pendiente));
  end if;
  return new;
end; $$;
revoke all on function public.tienda_vendedor_auditar_perfil() from public, anon, authenticated;

-- AUD-05 (P1): tienda_colab_aceptar reactivaba una cuenta revocada en el sistema central. La revocación (manage-users «revoke»)
--   marca user_roles.is_revoked y bloquea el inicio de sesión, pero los tokens ya emitidos siguen vigentes hasta caducar: con una
--   invitación pendiente, la propia cuenta revocada la aceptaba y el «on conflict ... set is_revoked = false» deshacía la
--   revocación (portal accesible de nuevo). Ahora una cuenta revocada es un caso bloqueado para el propietario (como los demás
--   casos ambiguos) y aceptar nunca cambia is_revoked.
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

-- AUD-06 (P2): la propuesta de datos sensibles (perfil_pendiente) podía contener datos_bancarios y era legible sin permiso
--   financiero: por PostgREST (permiso de columna para authenticated) y en la ficha (tienda_vendedor_admin_detalle solo retiraba
--   datos_bancarios). Regla de la migr. 20261212: «datos sensibles solo con permiso financiero vigente» (el historial ya la
--   aplicaba). Ahora: sin acceso directo a la columna; en la ficha, sin store_finance.view, el valor propuesto se protege
--   (consta que hay una propuesta bancaria pendiente y se puede revisar, sin ver el dato).
revoke select (perfil_pendiente) on public.tienda_vendedores from authenticated;

create or replace function public.tienda_vendedor_admin_detalle(p_vendedor uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v public.tienda_vendedores%rowtype; fin boolean; vinculo jsonb; pend jsonb;
begin
  if not (public.has_admin_module_permission('store_vendors','view') or public.has_admin_module_permission('store_vendors','manage')) then
    raise exception 'No tienes permiso para consultar colaboradores.' using errcode = '42501';
  end if;
  select * into v from public.tienda_vendedores where id=p_vendedor;
  if not found then raise exception 'El colaborador no existe.' using errcode='P0002'; end if;
  fin := public.has_admin_module_permission('store_finance','view');
  pend := v.perfil_pendiente;
  if not fin and pend ? 'datos_bancarios' then pend := pend || jsonb_build_object('datos_bancarios', '•••• (requiere permiso financiero)'); end if;
  select case when v.user_id is null then null else jsonb_build_object(
    'user_id',v.user_id,'email',u.email,'nombre',ur.nombre,'estado',case when coalesce(ur.is_revoked,false) then 'revocada' when u.deleted_at is not null then 'eliminada' else 'activa' end,
    'rol',ar.name,'permisos',coalesce((select jsonb_agg(c.permission_key order by c.permission_key) from public.admin_permission_catalog c
      where public.tienda_usuario_permiso(v.user_id,c.permission_key)),'[]'::jsonb)) end into vinculo
    from public.tienda_vendedores x left join auth.users u on u.id=x.user_id left join public.user_roles ur on ur.user_id=x.user_id
    left join public.admin_role_assignments aa on aa.user_id=x.user_id left join public.admin_roles ar on ar.id=aa.role_id where x.id=p_vendedor;
  return jsonb_build_object('perfil', (to_jsonb(v)-'datos_bancarios'-'perfil_pendiente') || jsonb_build_object('perfil_pendiente', pend)
      || case when fin then jsonb_build_object('datos_bancarios',v.datos_bancarios) else '{}'::jsonb end,
    'puede_ver_banco',fin,'cuenta',vinculo,'acceso',public.tienda_colab_acceso_admin(p_vendedor));
end; $$;
revoke all on function public.tienda_vendedor_admin_detalle(uuid) from public,anon;
grant execute on function public.tienda_vendedor_admin_detalle(uuid) to authenticated;
