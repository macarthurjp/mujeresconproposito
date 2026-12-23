-- Periodos bloqueados del calendario (vacaciones, cierres). Se muestran en la web
-- y la app, y durante ellos no se envían avisos de reuniones.
-- Permisos: mismo módulo que Eventos (events.view/create/edit/delete).
create table if not exists public.calendario_bloqueos (
  id uuid primary key default gen_random_uuid(),
  titulo text not null check (char_length(btrim(titulo)) between 1 and 120),
  mensaje text check (mensaje is null or char_length(mensaje) <= 500),
  fecha_inicio date not null,
  fecha_fin date not null,
  activa boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  constraint calendario_bloqueos_rango_check check (fecha_fin >= fecha_inicio)
);
create index if not exists calendario_bloqueos_activa_rango_idx
  on public.calendario_bloqueos (fecha_inicio, fecha_fin) where activa;

alter table public.calendario_bloqueos enable row level security;

-- Público: solo periodos activos.
drop policy if exists "calendario bloqueos lectura publica" on public.calendario_bloqueos;
create policy "calendario bloqueos lectura publica" on public.calendario_bloqueos
  for select to anon, authenticated using (activa);

-- Administración: también ve los pausados.
drop policy if exists "calendario bloqueos admin ver" on public.calendario_bloqueos;
create policy "calendario bloqueos admin ver" on public.calendario_bloqueos
  for select to authenticated using (public.has_admin_module_permission('events','view'));

drop policy if exists "calendario bloqueos admin crear" on public.calendario_bloqueos;
create policy "calendario bloqueos admin crear" on public.calendario_bloqueos
  for insert to authenticated with check (public.has_admin_module_permission('events','create'));

drop policy if exists "calendario bloqueos admin editar" on public.calendario_bloqueos;
create policy "calendario bloqueos admin editar" on public.calendario_bloqueos
  for update to authenticated
  using (public.has_admin_module_permission('events','edit'))
  with check (public.has_admin_module_permission('events','edit'));

drop policy if exists "calendario bloqueos admin borrar" on public.calendario_bloqueos;
create policy "calendario bloqueos admin borrar" on public.calendario_bloqueos
  for delete to authenticated using (public.has_admin_module_permission('events','delete'));

revoke all on public.calendario_bloqueos from anon, authenticated;
grant select on public.calendario_bloqueos to anon, authenticated;
grant insert, update, delete on public.calendario_bloqueos to authenticated;
