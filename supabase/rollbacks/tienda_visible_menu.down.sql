-- Rollback de 20261231130000_tienda_visible_menu.
begin;
create or replace function public.tienda_publica_config()
returns jsonb language sql stable security definer set search_path = '' as $function$
  select jsonb_build_object(
    'activa', c.activa, 'moneda', c.moneda, 'simbolo', c.simbolo,
    'contacto_email', c.contacto_email, 'contacto_telefono', c.contacto_telefono,
    'mensaje_confirmacion', c.mensaje_confirmacion, 'reserva_horas', c.reserva_horas,
    'categorias', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'nombre', k.nombre) order by k.orden, k.nombre)
                            from public.tienda_categorias k where k.activa), '[]'::jsonb))
  from public.tienda_config c;
$function$;
alter table public.tienda_config drop column if exists visible;
commit;
notify pgrst, 'reload schema';
