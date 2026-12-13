-- Restaura las descripciones originales de las plantillas genéricas.
update public.admin_roles set description = 'Rol configurable para gestionar los módulos asignados.'
where name = 'Manager' and description like 'Plantilla para responsables de área:%';
update public.admin_roles set description = 'Rol configurable para editar contenido permitido.'
where name = 'Editor' and description like 'Plantilla para quien edita contenido%';
update public.admin_roles set description = 'Rol configurable de solo lectura.'
where name = 'Viewer' and description like 'Plantilla de solo lectura:%';
