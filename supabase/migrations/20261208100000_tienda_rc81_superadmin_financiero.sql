-- Tienda Solidaria · RC8.1: autorización financiera granular explícita también para superadministradoras.
-- Migración INCREMENTAL (no modifica migraciones anteriores, no toca fórmulas, moneda ni datos).
--
-- Decisión del propietario (RC8.1): las superadministradoras pueden operar dinero SOLO con un permiso financiero explícito del
-- sistema granular central, concedido por OTRA persona. Ser superadministradora no concede nada (ninguna concesión implícita).
-- Se mantiene todo lo demás de RC8-02: sin autoasignación directa ni indirecta (por cualquier vía: RPC, API directa, clientes
-- antiguos), doble validación entre dos personas distintas, historial inmutable de asignaciones y revocaciones.
--
--  1. admin_permiso_financiero_vigente: deja de excluir a las superadministradoras. Para ellas el único origen posible es una
--     excepción individual explícita (o un rol asignado antes de su ascenso, igualmente concedido por otra persona).
--  2. Guardas: se retira la prohibición de conceder a superadministradoras; se mantiene la de concederse a uno mismo y se cierra
--     la carrera (TOCTOU) entre «añadir clave financiera a un rol» y «asignarse ese rol» bloqueando la fila del rol.
--  3. admin_guardar_excepciones: admite superadministradoras como destino SOLO para claves financieras (sus demás permisos siguen
--     protegidos); nadie cambia sus propios permisos.
--  4. admin_permisos_financieros_resumen: añade vía, quién concedió, si es superadministradora y alta de la cuenta (control de
--     detección de cuentas secundarias, que el sistema no puede impedir por sí solo).

-- 1. Permiso financiero vigente ----------------------------------------------------------------------------------------------
create or replace function public.admin_permiso_financiero_vigente(p_user uuid, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  -- RC8.1: sin excepción por superadministración (ni a favor ni en contra): solo cuenta lo concedido explícitamente.
  select p_user is not null and public.admin_es_permiso_financiero(p_key)
     and exists (select 1 from public.user_roles where user_id = p_user and not is_revoked)
     and (p_key in ('store_finance.receipts', 'store_finance.export') or not public.admin_user_is_view_only(p_user))
     and coalesce((select allowed from public.admin_user_permission_overrides where user_id = p_user and permission_key = p_key),
                  exists (select 1 from public.admin_role_assignments a join public.admin_role_permissions p on p.role_id = a.role_id
                           where a.user_id = p_user and p.permission_key = p_key));
$$;
revoke all on function public.admin_permiso_financiero_vigente(uuid, text) from public, anon, authenticated;

-- 2. Guardas (todas las vías). auth.uid() nulo = migración o mantenimiento del propietario de la base (nunca un cliente). -------
create or replace function public.admin_guardia_fin_rol_permiso() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.admin_es_permiso_financiero(new.permission_key) then
    -- Serializa con las asignaciones del mismo rol: sin esto, «añadir la clave» y «asignarse el rol» en dos transacciones
    -- simultáneas pasarían cada una su comprobación (RC8.1).
    perform 1 from public.admin_roles where id = new.role_id for update;
    if auth.uid() is not null and exists (select 1 from public.admin_role_assignments where role_id = new.role_id and user_id = auth.uid()) then
      raise exception 'No puedes añadir el permiso financiero «%» a un rol que tienes asignado: nadie se concede permisos financieros a sí mismo.', new.permission_key
        using errcode = '42501';
    end if;
  end if;
  return new;
end; $$;
revoke all on function public.admin_guardia_fin_rol_permiso() from public, anon, authenticated;

create or replace function public.admin_guardia_fin_asignacion() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.admin_roles where id = new.role_id for update;   -- misma serialización que la guarda anterior
  if auth.uid() is not null and new.user_id = auth.uid()
     and exists (select 1 from public.admin_role_permissions where role_id = new.role_id and public.admin_es_permiso_financiero(permission_key)) then
    raise exception 'No puedes asignarte un rol con permisos financieros: debe hacerlo otra persona.' using errcode = '42501';
  end if;
  return new;
end; $$;
revoke all on function public.admin_guardia_fin_asignacion() from public, anon, authenticated;

create or replace function public.admin_guardia_fin_excepcion() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.admin_es_permiso_financiero(new.permission_key) and new.allowed and auth.uid() is not null and new.user_id = auth.uid() then
    raise exception 'No puedes concederte el permiso financiero «%»: debe hacerlo otra persona.', new.permission_key using errcode = '42501';
  end if;
  return new;
end; $$;
revoke all on function public.admin_guardia_fin_excepcion() from public, anon, authenticated;
-- Los disparadores de RC8 (admin_guardia_fin_rol_permiso, admin_guardia_fin_asignacion, admin_guardia_fin_excepcion) ya apuntan a
-- estas funciones: no se recrean.

-- 3. Excepciones desde la web ---------------------------------------------------------------------------------------------------
create or replace function public.admin_guardar_excepciones(p_user_id uuid, p_overrides jsonb, p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare item record; destino_sa boolean;
begin
  if not public.is_super_admin() then raise exception 'Solo Super Admin puede cambiar excepciones.' using errcode='42501'; end if;
  if p_user_id=auth.uid() then raise exception 'No puedes cambiar tus propios permisos.' using errcode='42501'; end if;
  if jsonb_typeof(coalesce(p_overrides,'{}'::jsonb)) <> 'object' then raise exception 'Formato de excepciones inválido.'; end if;
  destino_sa := exists(select 1 from public.user_roles where user_id=p_user_id and is_super_admin and not is_revoked);
  if destino_sa then
    -- RC8.1: a una superadministradora solo se le conceden o retiran permisos FINANCIEROS explícitos; el resto sigue protegido.
    if exists(select 1 from jsonb_object_keys(coalesce(p_overrides,'{}'::jsonb)) k where not public.admin_es_permiso_financiero(k)) then
      raise exception 'Las cuentas Super Admin conservan sus permisos protegidos: solo admiten permisos financieros explícitos.' using errcode='42501';
    end if;
  elsif not exists(select 1 from public.admin_role_assignments where user_id=p_user_id) then
    raise exception 'Asigna un rol antes de configurar excepciones.';
  end if;
  perform set_config('mcp930.origen', 'rpc:admin_guardar_excepciones', true);
  perform set_config('mcp930.motivo', left(btrim(coalesce(p_motivo, '')), 500), true);
  delete from public.admin_user_permission_overrides where user_id=p_user_id;
  for item in select key,value from jsonb_each(coalesce(p_overrides,'{}'::jsonb)) loop
    if not exists(select 1 from public.admin_permission_catalog where permission_key=item.key) or jsonb_typeof(item.value)<>'boolean' then raise exception 'Excepción de permiso inválida.'; end if;
    if (item.value)::text::boolean and public.admin_user_is_view_only(p_user_id)
       and exists(select 1 from public.admin_permission_catalog where permission_key=item.key and action_key<>'view')
       and item.key not in ('store_finance.receipts', 'store_finance.export') then
      raise exception 'Esta persona tiene un rol de solo lectura: no se le pueden permitir acciones de modificar.' using errcode='42501';
    end if;
    insert into public.admin_user_permission_overrides(user_id,permission_key,allowed,updated_by) values(p_user_id,item.key,(item.value)::text::boolean,auth.uid());
  end loop;
end;
$$;
revoke all on function public.admin_guardar_excepciones(uuid, jsonb, text) from public, anon;
grant execute on function public.admin_guardar_excepciones(uuid, jsonb, text) to authenticated;

-- 4. Resumen de permisos financieros (solo lectura) -----------------------------------------------------------------------------
create or replace function public.admin_permisos_financieros_resumen() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.is_super_admin() or public.has_admin_module_permission('roles_audit', 'view')) then
    raise exception 'No autorizado.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', ur.user_id, 'email', ur.email, 'nombre', ur.nombre, 'permiso', c.permission_key,
      'superadministradora', ur.is_super_admin, 'alta', ur.created_at,
      'via', case when o.user_id is not null then 'excepcion' else 'rol' end,
      'concedido_por', (select g.email from public.user_roles g where g.user_id = coalesce(o.updated_by, a.assigned_by)))
      order by ur.email, c.permission_key)
    from public.user_roles ur cross join public.admin_permission_catalog c
    left join public.admin_user_permission_overrides o on o.user_id = ur.user_id and o.permission_key = c.permission_key and o.allowed
    left join public.admin_role_assignments a on a.user_id = ur.user_id
   where public.admin_es_permiso_financiero(c.permission_key) and public.admin_permiso_financiero_vigente(ur.user_id, c.permission_key)), '[]'::jsonb);
end; $$;
revoke all on function public.admin_permisos_financieros_resumen() from public, anon;
grant execute on function public.admin_permisos_financieros_resumen() to authenticated;
