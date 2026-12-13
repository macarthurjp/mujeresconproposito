-- Roles y cuentas de colaborador (petición de la propietaria, 2026-12-13).
-- Cada persona tiene UN rol (admin_role_assignments.user_id es único). Hasta ahora nada impedía:
--   · sustituir el rol «Colaborador · Tienda Solidaria» de una cuenta vinculada a una ficha por un rol del equipo
--     (perdía el portal y ganaba acceso a los datos de todos los colaboradores);
--   · dar permisos individuales (excepciones permitidas) a una cuenta de colaborador;
--   · dar el rol de colaborador a una cuenta del equipo sin ficha.
-- Disparadores en las tablas (valen para la app, la web congelada y cualquier función):
--   · cuenta vinculada a una ficha → solo el rol de colaborador y ninguna excepción que conceda permisos;
--   · rol de colaborador → solo para cuentas vinculadas (lo asigna la aceptación de la invitación).
-- Datos de Demo comprobados antes de aplicar: 0 conflictos.
-- Reversión: supabase/rollbacks/roles_cuentas_colaborador.down.sql

create or replace function public.admin_guardia_rol_colaborador()
returns trigger language plpgsql security definer set search_path = '' as $$
declare tienda text;
begin
  select nombre_comercial into tienda from public.tienda_vendedores where user_id = new.user_id limit 1;
  if tienda is not null and new.role_id <> public.tienda_rol_colaborador() then
    raise exception 'Esta cuenta es del colaborador «%»: solo puede tener el rol «Colaborador · Tienda Solidaria». Para darle acceso del equipo usa otra cuenta, con otro correo.', tienda
      using errcode = '42501';
  end if;
  if tienda is null and new.role_id = public.tienda_rol_colaborador() then
    raise exception 'El rol «Colaborador · Tienda Solidaria» se asigna solo al vincular la cuenta a una ficha de colaborador (invitación desde Tienda Solidaria → Colaboradores).'
      using errcode = '42501';
  end if;
  return new;
end; $$;
revoke all on function public.admin_guardia_rol_colaborador() from public, anon, authenticated;
drop trigger if exists admin_guardia_rol_colaborador on public.admin_role_assignments;
create trigger admin_guardia_rol_colaborador before insert or update on public.admin_role_assignments
  for each row execute function public.admin_guardia_rol_colaborador();

create or replace function public.admin_guardia_excepciones_colaborador()
returns trigger language plpgsql security definer set search_path = '' as $$
declare tienda text;
begin
  if not new.allowed then return new; end if;   -- quitar un permiso sí se permite
  select nombre_comercial into tienda from public.tienda_vendedores where user_id = new.user_id limit 1;
  if tienda is not null then
    raise exception 'Esta cuenta es del colaborador «%»: no admite permisos adicionales. Su acceso se limita a Mi Tienda Solidaria.', tienda
      using errcode = '42501';
  end if;
  return new;
end; $$;
revoke all on function public.admin_guardia_excepciones_colaborador() from public, anon, authenticated;
drop trigger if exists admin_guardia_excepciones_colaborador on public.admin_user_permission_overrides;
create trigger admin_guardia_excepciones_colaborador before insert or update on public.admin_user_permission_overrides
  for each row execute function public.admin_guardia_excepciones_colaborador();
