-- Descripciones explícitas para las plantillas genéricas de rol.
-- Solo cambia el texto si sigue siendo el original de 20261116120000
-- (no pisa descripciones que el Super Admin ya haya editado).
select set_config('mcp930.origen', 'migracion:roles_descripciones_explicitas', true);

update public.admin_roles set description =
  'Plantilla para responsables de área: gestiona los módulos que le actives (ver, crear, editar, publicar).'
where name = 'Manager' and description = 'Rol configurable para gestionar los módulos asignados.';

update public.admin_roles set description =
  'Plantilla para quien edita contenido de los módulos que le actives.'
where name = 'Editor' and description = 'Rol configurable para editar contenido permitido.';

update public.admin_roles set description =
  'Plantilla de solo lectura: consulta los módulos que le actives, sin modificar nada.'
where name = 'Viewer' and description = 'Rol configurable de solo lectura.';
