-- ROLLBACK de RC8.1 → RC8 de la Tienda Solidaria (migración 20261208100000).
-- GENERADO por supabase/scripts/generar_rollback_rc81.py: no editar a mano (regenerar y comprobar con --comprobar).
-- Restaura el ESQUEMA de RC8 (solo funciones; RC8.1 no cambió tablas, columnas ni disparadores). Probado en local
-- (supabase/scripts/recuperacion_rc81_docker.sh). NO ejecutado nunca en producción.
--
-- Guarda: aborta si alguna superadministradora tiene un permiso financiero explícito (excepción o rol): RC8 no los representa
-- (los ignoraría en silencio). Antes del rollback, otra superadministradora debe retirarlos (queda en el historial).
begin;

do $$
declare n bigint;
begin
  select count(*) into n from public.user_roles u cross join unnest(array['store_orders.confirm_payment', 'store_finance.refund',
         'store_finance.prepare', 'store_finance.settle', 'store_finance.receipts', 'store_finance.export']) k
   where u.is_super_admin and not u.is_revoked
     and coalesce((select allowed from public.admin_user_permission_overrides o where o.user_id = u.user_id and o.permission_key = k),
                  exists (select 1 from public.admin_role_assignments a join public.admin_role_permissions p on p.role_id = a.role_id
                           where a.user_id = u.user_id and p.permission_key = k));
  if n > 0 then
    raise exception 'Hay % permisos financieros explícitos de superadministradoras que RC8 no puede representar: retíralos antes (no hay rollback silencioso).', n;
  end if;
end $$;

-- public.admin_guardar_excepciones (de 20261207100000_tienda_rc8_simplificacion.sql)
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
    if (item.value)::text::boolean and public.admin_user_is_view_only(p_user_id)
       and exists(select 1 from public.admin_permission_catalog where permission_key=item.key and action_key<>'view')
       and item.key not in ('store_finance.receipts', 'store_finance.export') then
      raise exception 'Esta persona tiene un rol de solo lectura: no se le pueden permitir acciones de modificar.' using errcode='42501';
    end if;
    insert into public.admin_user_permission_overrides(user_id,permission_key,allowed,updated_by) values(p_user_id,item.key,(item.value)::text::boolean,auth.uid());
  end loop;
end;
$$;

-- public.admin_guardia_fin_asignacion (de 20261207100000_tienda_rc8_simplificacion.sql)
create or replace function public.admin_guardia_fin_asignacion() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.admin_role_permissions where role_id = new.role_id and public.admin_es_permiso_financiero(permission_key)) then
    if auth.uid() is not null and new.user_id = auth.uid() then
      raise exception 'No puedes asignarte un rol con permisos financieros: debe hacerlo otra persona.' using errcode = '42501';
    end if;
    if exists (select 1 from public.user_roles where user_id = new.user_id and is_super_admin and not is_revoked) then
      raise exception 'Los permisos financieros solo se asignan a cuentas que no son superadministradoras.' using errcode = '42501';
    end if;
  end if;
  return new;
end; $$;
revoke all on function public.admin_guardia_fin_asignacion() from public, anon, authenticated;

-- public.admin_guardia_fin_excepcion (de 20261207100000_tienda_rc8_simplificacion.sql)
create or replace function public.admin_guardia_fin_excepcion() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.admin_es_permiso_financiero(new.permission_key) and new.allowed then
    if auth.uid() is not null and new.user_id = auth.uid() then
      raise exception 'No puedes concederte el permiso financiero «%»: debe hacerlo otra persona.', new.permission_key using errcode = '42501';
    end if;
    if exists (select 1 from public.user_roles where user_id = new.user_id and is_super_admin and not is_revoked) then
      raise exception 'Los permisos financieros solo se asignan a cuentas que no son superadministradoras.' using errcode = '42501';
    end if;
  end if;
  return new;
end; $$;
revoke all on function public.admin_guardia_fin_excepcion() from public, anon, authenticated;

-- public.admin_guardia_fin_rol_permiso (de 20261207100000_tienda_rc8_simplificacion.sql)
create or replace function public.admin_guardia_fin_rol_permiso() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.admin_es_permiso_financiero(new.permission_key) and auth.uid() is not null
     and exists (select 1 from public.admin_role_assignments where role_id = new.role_id and user_id = auth.uid()) then
    raise exception 'No puedes añadir el permiso financiero «%» a un rol que tienes asignado: nadie se concede permisos financieros a sí mismo.', new.permission_key
      using errcode = '42501';
  end if;
  if public.admin_es_permiso_financiero(new.permission_key) and exists (select 1 from public.admin_role_assignments a join public.user_roles u on u.user_id = a.user_id
                                                                        where a.role_id = new.role_id and u.is_super_admin and not u.is_revoked) then
    raise exception 'El rol está asignado a una superadministradora: los permisos financieros solo se asignan a cuentas que no son superadministradoras.'
      using errcode = '42501';
  end if;
  return new;
end; $$;
revoke all on function public.admin_guardia_fin_rol_permiso() from public, anon, authenticated;

-- public.admin_permiso_financiero_vigente (de 20261207100000_tienda_rc8_simplificacion.sql)
create or replace function public.admin_permiso_financiero_vigente(p_user uuid, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user is not null and public.admin_es_permiso_financiero(p_key)
     and exists (select 1 from public.user_roles where user_id = p_user and not is_revoked and not is_super_admin)
     and (p_key in ('store_finance.receipts', 'store_finance.export') or not public.admin_user_is_view_only(p_user))
     and coalesce((select allowed from public.admin_user_permission_overrides where user_id = p_user and permission_key = p_key),
                  exists (select 1 from public.admin_role_assignments a join public.admin_role_permissions p on p.role_id = a.role_id
                           where a.user_id = p_user and p.permission_key = p_key));
$$;
revoke all on function public.admin_permiso_financiero_vigente(uuid, text) from public, anon, authenticated;

-- public.admin_permisos_financieros_resumen (de 20261207100000_tienda_rc8_simplificacion.sql)
create or replace function public.admin_permisos_financieros_resumen() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.is_super_admin() or public.has_admin_module_permission('roles_audit', 'view')) then
    raise exception 'No autorizado.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', ur.user_id, 'email', ur.email, 'nombre', ur.nombre, 'permiso', c.permission_key) order by ur.email, c.permission_key)
    from public.user_roles ur cross join public.admin_permission_catalog c
   where public.admin_es_permiso_financiero(c.permission_key) and public.admin_permiso_financiero_vigente(ur.user_id, c.permission_key)), '[]'::jsonb);
end; $$;
revoke all on function public.admin_permisos_financieros_resumen() from public, anon;
grant execute on function public.admin_permisos_financieros_resumen() to authenticated;

commit;
