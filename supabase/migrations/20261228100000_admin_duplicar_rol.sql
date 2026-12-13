-- Duplicar rol (petición de la propietaria, 2026-12-13): copia un rol con su descripción, su modo «solo lectura» y todos sus
-- permisos en un rol nuevo sin personas asignadas, en una sola transacción (o se copia todo o nada).
--   · Solo Super Admin (como crear y editar roles).
--   · Las plantillas de perfil también se pueden duplicar: la copia es un rol normal y editable.
--   · El rol de sistema «Colaborador · Tienda Solidaria» no se duplica.
--   · Los permisos financieros se copian; sus guardas siguen aplicándose al asignar el rol (nadie se los concede a sí mismo).
--   · Queda en el historial de roles (disparadores existentes) con origen «rpc:admin_duplicar_rol».
-- Reversión: supabase/rollbacks/admin_duplicar_rol.down.sql

create or replace function public.admin_duplicar_rol(p_role_id uuid, p_nombre text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare o public.admin_roles; nuevo uuid; nombre text := btrim(coalesce(p_nombre, ''));
begin
  if not public.is_super_admin() then raise exception 'Solo Super Admin puede administrar roles.' using errcode = '42501'; end if;
  select * into o from public.admin_roles where id = p_role_id;
  if not found then raise exception 'No se encontró el rol.'; end if;
  if p_role_id = public.tienda_rol_colaborador() then
    raise exception 'El rol de sistema «Colaborador · Tienda Solidaria» no se duplica: se asigna solo al vincular una cuenta de colaborador.' using errcode = '42501';
  end if;
  if nombre = '' or length(nombre) > 80 then raise exception 'El nombre del rol es obligatorio (máximo 80 caracteres).' using errcode = '22023'; end if;
  if exists (select 1 from public.admin_roles where lower(name) = lower(nombre)) then
    raise exception 'Ya existe un rol llamado «%». Elige otro nombre.', nombre using errcode = '23505';
  end if;
  perform set_config('mcp930.origen', 'rpc:admin_duplicar_rol', true);
  perform set_config('mcp930.motivo', 'Copia del rol «' || o.name || '»', true);
  insert into public.admin_roles (name, description, created_by, view_only)
    values (nombre, left(coalesce(nullif(o.description, ''), 'Copia de «' || o.name || '»'), 300), auth.uid(), o.view_only)
    returning id into nuevo;
  insert into public.admin_role_permissions (role_id, permission_key)
    select nuevo, permission_key from public.admin_role_permissions where role_id = p_role_id;
  return nuevo;
end; $$;
revoke all on function public.admin_duplicar_rol(uuid, text) from public, anon;
grant execute on function public.admin_duplicar_rol(uuid, text) to authenticated;
