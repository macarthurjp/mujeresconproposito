-- Datos de REFERENCIA para una instalación nueva con el baseline estructural (estrategia A, DR-13).
-- El baseline es solo estructura (DR-14): no trae las filas de catálogo que crearon las migraciones históricas.
-- Cada sentencia está copiada LITERALMENTE de la migración indicada (generado; no editar a mano).
-- Idempotente. Excluye a propósito: asignación de rol a una cuenta concreta (dato personal) y cuentas_aporte (datos financieros).
-- Uso: después del baseline y ANTES de las migraciones posteriores al corte. Nunca contra producción (ya tiene estos datos).


-- origen: migrations/20261116120000_central_admin_roles.sql
insert into public.admin_permission_catalog (permission_key, module_key, action_key, label) values
  ('events.view','events','view','Visualizar'), ('events.create','events','create','Crear'), ('events.edit','events','edit','Editar'), ('events.delete','events','delete','Eliminar'),
  ('devotionals.view','devotionals','view','Visualizar'), ('devotionals.create','devotionals','create','Crear'), ('devotionals.edit','devotionals','edit','Editar'), ('devotionals.delete','devotionals','delete','Eliminar'), ('devotionals.publish','devotionals','publish','Publicar'),
  ('gallery.view','gallery','view','Visualizar imágenes'), ('gallery.add','gallery','add','Agregar imágenes'), ('gallery.edit','gallery','edit','Modificar imágenes'), ('gallery.delete','gallery','delete','Eliminar imágenes'),
  ('content.view','content','view','Visualizar'), ('content.create','content','create','Crear'), ('content.edit','content','edit','Editar'), ('content.delete','content','delete','Eliminar'), ('content.publish','content','publish','Publicar'),
  ('notices.view','notices','view','Acceder al módulo'), ('notices.send','notices','send','Enviar avisos'),
  ('dashboard.view','dashboard','view','Visualizar')
on conflict (permission_key) do update set module_key = excluded.module_key, action_key = excluded.action_key, label = excluded.label;

-- origen: migrations/20261116150000_unify_permissions.sql
insert into public.admin_permission_catalog (permission_key, module_key, action_key, label) values
  ('dashboard.contacts', 'dashboard', 'contacts', 'Ver contactos y exportar'),
  ('dashboard.followup', 'dashboard', 'followup', 'Seguimiento y estadísticas')
on conflict (permission_key) do update set module_key = excluded.module_key, action_key = excluded.action_key, label = excluded.label;

-- origen: migrations/20261116120000_central_admin_roles.sql
insert into public.admin_roles (name, description) values
  ('Manager','Rol configurable para gestionar los módulos asignados.'),
  ('Editor','Rol configurable para editar contenido permitido.'),
  ('Viewer','Rol configurable de solo lectura.')
on conflict (lower(name)) do nothing;

-- origen: migrations/20261116130000_view_only_roles.sql
update public.admin_roles set view_only = true where lower(name) = 'viewer';

-- origen: migrations/20261116140000_no_role_no_access.sql
insert into public.admin_roles (name, description, view_only)
values ('Revisión App Store', 'Cuenta de revisión de Apple: solo ver el Dashboard.', true)
on conflict (lower(name)) do update set view_only = true;

-- origen: migrations/20261116140000_no_role_no_access.sql
insert into public.admin_role_permissions (role_id, permission_key)
select id, 'dashboard.view' from public.admin_roles where lower(name) = lower('Revisión App Store')
on conflict do nothing;

-- origen: migrations/20260905120000_add_site_banner_table.sql
insert into public.site_banner (id, titulo, mensaje, activa)
values (1, '', '', false)
on conflict (id) do nothing;

-- origen: migrations/20261119110000_site_confetti.sql
insert into public.site_confetti (id) values (1) on conflict (id) do nothing;

-- Bucket de imágenes (hallazgo F-4AR-4). NO lo crea ninguna migración: se creó desde el panel.
-- CONFIRMADO con los metadatos de producción (DR-20, 2026-12-02): id/nombre 'mcp930-images', public = true,
-- file_size_limit = null, allowed_mime_types = null (los límites los aplica la aplicación). Sin leer archivos.
insert into storage.buckets (id, name, public) values ('mcp930-images', 'mcp930-images', true)
on conflict (id) do nothing;
