-- Correcciones LOCALES al esquema base del repositorio (supabase-schema.sql está desactualizado respecto a producción).
-- Se deducen del código y de las pruebas existentes (rbac_audit.py inserta eventos.id entero). No son un volcado de producción.
-- Pendiente para el propietario: `supabase db dump --schema public` de PRODUCCIÓN (solo lectura) para reemplazar esto por el esquema real.
alter table public.eventos drop constraint if exists eventos_pkey;
alter table public.eventos alter column id drop default;
alter table public.eventos alter column id type bigint using 0;
create sequence if not exists public.eventos_id_seq owned by public.eventos.id;
alter table public.eventos alter column id set default nextval('public.eventos_id_seq');
alter table public.eventos add primary key (id);
