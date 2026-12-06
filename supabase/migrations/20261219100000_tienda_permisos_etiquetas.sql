-- Terminología: en todo texto visible se dice «colaborador/colaboradores», nunca «vendedor».
-- Las etiquetas del catálogo de permisos se muestran en Roles y permisos, en la ficha del colaborador (app y web) y en
-- Configuración › Notificaciones. Solo cambia el texto; las claves (store_vendors.*) y los permisos asignados no cambian.
update public.admin_permission_catalog set label = 'Consultar colaboradores'   where permission_key = 'store_vendors.view';
update public.admin_permission_catalog set label = 'Administrar colaboradores' where permission_key = 'store_vendors.manage';
update public.admin_permission_catalog set label = 'Consultar ajustes y saldos de colaboradores' where permission_key = 'store_finance.adjust';
