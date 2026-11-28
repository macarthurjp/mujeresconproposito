drop trigger if exists eventos_new_first on public.eventos;
drop function if exists public.eventos_new_first();

-- Original audit function (20261116100000_community_features.sql).
create or replace function public.set_audit_fields()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  who uuid := auth.uid();
  who_name text;
begin
  if who is not null then
    select coalesce(nullif(trim(nombre), ''), email) into who_name from public.user_roles where user_id = who;
  end if;
  if TG_OP = 'INSERT' then
    new.creado_at := now();
    new.creado_por := who;
    new.creado_por_nombre := who_name;
  else
    new.creado_at := old.creado_at;
    new.creado_por := old.creado_por;
    new.creado_por_nombre := old.creado_por_nombre;
  end if;
  new.modificado_at := now();
  new.modificado_por := who;
  new.modificado_por_nombre := who_name;
  return new;
end; $$;
revoke all on function public.set_audit_fields() from public, anon, authenticated;
