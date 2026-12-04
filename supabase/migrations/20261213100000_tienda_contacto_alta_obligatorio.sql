-- El alta de colaboradores exige los contactos usados para el flujo de invitación.
-- Los colaboradores históricos incompletos no se alteran; la regla solo aplica al INSERT.
create or replace function public.tienda_contacto_obligatorio()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op='INSERT' and (nullif(btrim(new.contacto_email),'') is null or nullif(btrim(new.contacto_telefono),'') is null) then
    raise exception 'Para crear un colaborador, el correo y teléfono de contacto son obligatorios.' using errcode = '22023';
  end if;
  if new.contacto_email is not null and (tg_op='INSERT' or new.contacto_email is distinct from old.contacto_email) and new.contacto_email !~* '^[^\s@"(),:;<>\[\]\\]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,}$' then
    raise exception 'Introduce un correo de contacto válido.' using errcode = '22023';
  end if;
  if new.contacto_telefono is not null and (tg_op='INSERT' or new.contacto_telefono is distinct from old.contacto_telefono) and new.contacto_telefono !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'El teléfono de contacto debe estar normalizado en formato internacional.' using errcode = '22023';
  end if;
  if old.id is not null then
    if old.contacto_email is not null and new.contacto_email is null then raise exception 'El correo de contacto no se puede eliminar.' using errcode = '22023'; end if;
    if old.contacto_telefono is not null and new.contacto_telefono is null then raise exception 'El teléfono de contacto no se puede eliminar.' using errcode = '22023'; end if;
  end if;
  return new;
end; $$;
