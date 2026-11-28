-- Eventos: a newly created event is published in first position.
--
-- 1) BEFORE INSERT on eventos: the new row gets orden = 1 and the existing
--    events are renumbered 2..n (keeping their relative order; ties broken by
--    the newest first). Runs in the database, so the web panel, the app and
--    older app versions all behave the same.
-- 2) set_audit_fields(): changing only the position (orden) or the automatic
--    meeting-alert marks (ultimo_aviso_*) is not a content edit, so it no
--    longer overwrites "Modificado por/el". Every other change is audited as before.
--
-- Rollback: supabase/rollbacks/20261128100000_eventos_new_first.down.sql

create or replace function public.eventos_new_first()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.eventos e
     set orden = r.pos + 1
    from (select id, row_number() over (order by orden, created_at desc) as pos from public.eventos) r
   where e.id = r.id
     and e.orden is distinct from r.pos + 1;
  new.orden := 1;
  return new;
end; $$;
revoke all on function public.eventos_new_first() from public, anon, authenticated;

drop trigger if exists eventos_new_first on public.eventos;
create trigger eventos_new_first
  before insert on public.eventos
  for each row execute function public.eventos_new_first();

create or replace function public.set_audit_fields()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  who uuid := auth.uid();
  who_name text;
  ignored text[] := array['orden', 'ultimo_aviso_inicio', 'ultimo_aviso_previo', 'modificado_at', 'modificado_por', 'modificado_por_nombre'];
begin
  if TG_OP = 'UPDATE' and (to_jsonb(new) - ignored) = (to_jsonb(old) - ignored) then
    -- Only the position or automatic marks changed: keep the audit trail as is.
    new.creado_at := old.creado_at;
    new.creado_por := old.creado_por;
    new.creado_por_nombre := old.creado_por_nombre;
    new.modificado_at := old.modificado_at;
    new.modificado_por := old.modificado_por;
    new.modificado_por_nombre := old.modificado_por_nombre;
    return new;
  end if;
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
