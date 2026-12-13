-- 2026-12-13 · Tienda oculta para la prueba en vivo: «acepta pedidos» (activa) separado de «se muestra en menús» (visible).
-- activa = true + visible = false → la tienda funciona completa con el enlace directo (mcp930.org/tienda.html) y en la app de
-- pruebas (TestFlight), pero la web pública y la app de producción no la enlazan en ningún menú.
-- Rollback: supabase/rollbacks/tienda_visible_menu.down.sql
alter table public.tienda_config add column if not exists visible boolean not null default false;
comment on column public.tienda_config.visible is
  'Se muestra en los menús (web «Apóyanos», app de producción). false = solo enlace directo y TestFlight. Independiente de activa (acepta pedidos).';

create or replace function public.tienda_publica_config()
returns jsonb language sql stable security definer set search_path = '' as $function$
  select jsonb_build_object(
    'activa', c.activa, 'visible', c.visible, 'moneda', c.moneda, 'simbolo', c.simbolo,
    'contacto_email', c.contacto_email, 'contacto_telefono', c.contacto_telefono,
    'mensaje_confirmacion', c.mensaje_confirmacion, 'reserva_horas', c.reserva_horas,
    'categorias', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'nombre', k.nombre) order by k.orden, k.nombre)
                            from public.tienda_categorias k where k.activa), '[]'::jsonb))
  from public.tienda_config c;
$function$;
