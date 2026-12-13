-- Entorno LOCAL mínimo que imita Supabase para probar la Tienda Solidaria.
-- Nunca se ejecuta contra la base remota. Reproduce solo lo que la tienda usa:
-- roles, auth.uid()/auth.role(), el sistema de permisos vigente (migración
-- 20261116150000), notification_recipients y storage.objects.

drop schema if exists public cascade;
drop schema if exists auth cascade;
drop schema if exists storage cascade;
create schema public;
create schema auth;
create schema storage;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;

grant usage on schema public, auth, storage to anon, authenticated, service_role;
-- Igual que Supabase: lo que se crea en public queda abierto a los tres roles.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

create table auth.users (id uuid primary key, email text);

create function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid $$;
create function auth.role() returns text language sql stable as
$$ select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') $$;

create table public.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  nombre text,
  is_super_admin boolean not null default false,
  permissions text[] not null default '{read_only}',
  is_revoked boolean not null default false
);

create table public.admin_permission_catalog (
  permission_key text primary key, module_key text not null, action_key text not null, label text not null,
  unique (module_key, action_key));
create table public.admin_roles (
  id uuid primary key default gen_random_uuid(), name text not null, description text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  view_only boolean not null default false);
create table public.admin_role_permissions (
  role_id uuid not null references public.admin_roles(id) on delete cascade,
  permission_key text not null references public.admin_permission_catalog(permission_key) on delete cascade,
  primary key (role_id, permission_key));
create table public.admin_role_assignments (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role_id uuid not null references public.admin_roles(id) on delete restrict);
create table public.admin_user_permission_overrides (
  user_id uuid not null references auth.users(id) on delete cascade,
  permission_key text not null references public.admin_permission_catalog(permission_key) on delete cascade,
  allowed boolean not null, primary key (user_id, permission_key));

create function public.is_super_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select is_super_admin and not is_revoked from public.user_roles where user_id = auth.uid()), false) $$;

create function public.admin_user_is_view_only(p_user_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_role_assignments a join public.admin_roles r on r.id = a.role_id
                 where a.user_id = p_user_id and r.view_only) $$;
revoke all on function public.admin_user_is_view_only(uuid) from public, anon, authenticated;

create function public.has_admin_module_permission(p_module text, p_action text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  permission_name text := p_module || '.' || p_action;
  assigned_role uuid;
  overridden boolean;
begin
  if uid is null or not exists (select 1 from public.admin_permission_catalog where permission_key = permission_name) then return false; end if;
  if public.is_super_admin() then return true; end if;
  if not exists (select 1 from public.user_roles where user_id = uid and not is_revoked) then return false; end if;
  if p_action <> 'view' and public.admin_user_is_view_only(uid) then return false; end if;
  select allowed into overridden from public.admin_user_permission_overrides where user_id = uid and permission_key = permission_name;
  if found then return overridden; end if;
  select role_id into assigned_role from public.admin_role_assignments where user_id = uid;
  if not found then return false; end if;
  return exists (select 1 from public.admin_role_permissions where role_id = assigned_role and permission_key = permission_name);
end; $$;
revoke all on function public.has_admin_module_permission(text,text) from public, anon;
grant execute on function public.has_admin_module_permission(text,text) to authenticated;

create function public.admin_user_has_permission(p_user_id uuid, p_module text, p_action text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare allowed_value boolean; assigned_role uuid;
begin
  if auth.role() <> 'service_role' then raise exception 'Forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.admin_permission_catalog where permission_key = p_module || '.' || p_action) then return false; end if;
  if not exists (select 1 from public.user_roles where user_id = p_user_id and not is_revoked) then return false; end if;
  if exists (select 1 from public.user_roles where user_id = p_user_id and is_super_admin and not is_revoked) then return true; end if;
  if p_action <> 'view' and public.admin_user_is_view_only(p_user_id) then return false; end if;
  select allowed into allowed_value from public.admin_user_permission_overrides where user_id = p_user_id and permission_key = p_module || '.' || p_action;
  if found then return allowed_value; end if;
  select role_id into assigned_role from public.admin_role_assignments where user_id = p_user_id;
  if not found then return false; end if;
  return exists (select 1 from public.admin_role_permissions where role_id = assigned_role and permission_key = p_module || '.' || p_action);
end; $$;
revoke all on function public.admin_user_has_permission(uuid,text,text) from public, anon, authenticated;
grant execute on function public.admin_user_has_permission(uuid,text,text) to service_role;

-- notification_recipients tal como existe hoy (migración 20261115140000).
create table public.notification_recipients (
  id uuid primary key default gen_random_uuid(),
  form text not null check (form in ('contact', 'join')),
  comunidad text check (comunidad is null or comunidad in ('Europa', 'Estados Unidos', 'República Dominicana')),
  email text not null check (email ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  nombre text, active boolean not null default true,
  created_at timestamptz not null default now(), created_by uuid default auth.uid());
create unique index notification_recipients_unique on public.notification_recipients (form, coalesce(comunidad, '*'), lower(email));
alter table public.notification_recipients enable row level security;
create policy "Super admin manages notification recipients" on public.notification_recipients
  for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());
revoke all on public.notification_recipients from anon;

-- storage.objects mínimo, con las políticas actuales del bucket de imágenes.
create table storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text not null, name text not null, owner uuid, created_at timestamptz default now(), metadata jsonb);
-- RC6: buckets privados (justificantes).
create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
grant select on storage.buckets to anon, authenticated, service_role;
create function storage.foldername(name text) returns text[] language sql immutable as
$$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to anon, authenticated, service_role;
create policy "super admin upload mcp930 images" on storage.objects for insert to authenticated
  with check (bucket_id = 'mcp930-images' and public.is_super_admin());
create policy "public read mcp930 images" on storage.objects for select to anon, authenticated
  using (bucket_id = 'mcp930-images');

-- Tabla existente de la verificación de respaldo (migración 20261117100000), necesaria para la migración de la tienda.
create table if not exists public.form_verification_fallbacks (
  id bigserial primary key, created_at timestamptz not null default now(), ip_hash text not null,
  action text not null check (action in ('join', 'contact')), error_code text, nonce text not null unique, used_at timestamptz);
