-- Las acciones de la colaboradora (solicitar publicación, informar pagos o aportes, cambios de perfil) registran correos para el
-- equipo; el portal pide entonces a la Edge Function send-store-notifications que procese la cola. Hasta ahora el servidor solo
-- lo permitía a personal con store_orders.view o store_finance.view: la petición de la colaboradora recibía 401 y esos correos
-- esperaban hasta que alguien del equipo abriera la administración.
-- Procesar la cola no crea ni elige avisos (solo envía lo ya registrado por la base), así que basta con una cuenta de
-- colaboradora con acceso activo y el permiso del portal (mismas condiciones que tienda_mi_vendedor).
create or replace function public.tienda_puede_procesar_notificaciones(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.admin_user_has_permission(p_user, 'store_orders', 'view')
      or public.admin_user_has_permission(p_user, 'store_finance', 'view')
      or exists (select 1 from public.tienda_vendedores v
                  where v.user_id = p_user and v.activo and v.acceso_estado = 'activo'
                    and public.admin_user_has_permission(p_user, 'store_portal', 'access'));
$$;
revoke all on function public.tienda_puede_procesar_notificaciones(uuid) from public, anon, authenticated;
grant execute on function public.tienda_puede_procesar_notificaciones(uuid) to service_role;
