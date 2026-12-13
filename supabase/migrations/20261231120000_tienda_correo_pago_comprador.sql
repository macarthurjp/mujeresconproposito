-- 2026-12-13 · Correo «Recibimos tu pago» al COMPRADOR.
-- Cuando el equipo confirma el pago de una operación (estado_pago pendiente → pagado), además del aviso «Pago registrado» al
-- colaborador se encola un correo al comprador (si dejó correo). Va por la misma cola que los avisos a colaboradores
-- (tienda_notificaciones_vendedor_por_enviar), con tipo «comprador» y evento «pago_registrado».
-- La instantánea NO incluye el aporte, ni enlaces ni tokens: solo lo que el comprador ya vio en su orden.
-- Rollback: supabase/rollbacks/tienda_correo_pago_comprador.down.sql

-- 1) El índice «un correo de orden por destinatario» solo aplica al correo inicial de la orden.
drop index if exists public.tienda_notificaciones_unica_idx;
create unique index tienda_notificaciones_unica_idx on public.tienda_notificaciones using btree (orden_id, tipo, lower(destinatario))
  where tipo = any (array['administracion'::text, 'comprador'::text]) and reenvio_de is null and evento = 'orden_nueva';

-- 2) Instantánea para el comprador (sin aporte).
create or replace function public.tienda_notif_pago_comprador(p_op uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'para', 'comprador', 'evento', 'pago_registrado',
    'pedido', o.numero, 'operacion', s.referencia, 'nombre', btrim(o.nombre), 'moneda', o.moneda,
    'colaborador', s.vendedor_nombre, 'telefono', s.vendedor_telefono,
    'fecha_pago', coalesce(s.pago_confirmado_at, now()),
    'lineas', coalesce((select jsonb_agg(jsonb_build_object('articulo', l.nombre, 'talla', l.talla, 'color', l.color, 'cantidad', l.cantidad, 'total', l.total)
                                 order by l.nombre, l.talla, l.color)
                          from public.tienda_orden_lineas l where l.orden_vendedor_id = s.id), '[]'::jsonb),
    'subtotal', s.subtotal, 'descuento', s.descuento, 'itbis', s.itbis, 'total', s.total,
    'pendientes', (select count(*) from public.tienda_orden_vendedores x
                    where x.orden_id = s.orden_id and x.id <> s.id and x.estado_pago = 'pendiente' and x.estado not in ('cancelada', 'expirada')))
  from public.tienda_orden_vendedores s join public.tienda_ordenes o on o.id = s.orden_id where s.id = p_op;
$$;
revoke all on function public.tienda_notif_pago_comprador(uuid) from public, anon, authenticated;

-- 3) Trigger de operación: al registrarse el pago, también el correo al comprador. Nunca bloquea la confirmación del pago.
create or replace function public.tienda_notif_trg_operacion()
returns trigger language plpgsql security definer set search_path = '' as $function$
declare ev text; correo text;
begin
  if new.vendedor_id is null or new.legado then return null; end if;
  if tg_op = 'INSERT' then ev := 'pedido_nuevo';
  elsif new.estado_pago = 'pagado' and old.estado_pago = 'pendiente' then ev := 'pago_registrado';
  elsif new.estado = 'cancelada' and old.estado <> 'cancelada' then ev := 'cancelacion';
  elsif new.estado = 'expirada' and old.estado <> 'expirada' then ev := 'expiracion';
  else return null; end if;
  perform public.tienda_notif_encolar(ev, ev || ':' || new.id, new.vendedor_id, new.orden_id, new.id, null, false, public.tienda_notif_operacion(new.id));
  if ev = 'pago_registrado' then
    begin
      select nullif(lower(btrim(email)), '') into correo from public.tienda_ordenes where id = new.orden_id;
      if correo is not null then
        insert into public.tienda_notificaciones (orden_id, tipo, destinatario, estado, evento, clave, orden_vendedor_id, financiero, datos)
          values (new.orden_id, 'comprador', correo, 'pendiente', 'pago_registrado', 'comprador_pago:' || new.id, new.id, false,
                  public.tienda_notif_pago_comprador(new.id))
        on conflict (clave) where clave is not null do nothing;
      end if;
    exception when others then
      insert into public.tienda_auditoria (user_id, accion, entidad, entidad_id, detalle)
        values (auth.uid(), 'notificacion.error_registro', 'tienda_notificaciones', 'comprador_pago:' || new.id,
                jsonb_build_object('evento', 'pago_registrado', 'error', left(sqlerrm, 300)));
    end;
  end if;
  return null;
end; $function$;

-- 4) La cola de avisos (colaboradores y equipo) también envía el correo de pago al comprador.
create or replace function public.tienda_notificaciones_vendedor_por_enviar(p_limite integer default 50)
returns table(id uuid, destinatario text, evento text, datos jsonb) language sql security definer set search_path = '' as $function$
  update public.tienda_notificaciones n set estado = 'enviando', updated_at = now()
   where n.id in (select c.id from public.tienda_notificaciones c
                   where (c.tipo in ('vendedor', 'equipo') or (c.tipo = 'comprador' and c.evento = 'pago_registrado')) and c.intentos < 5
                     and (c.estado = 'pendiente' or (c.estado = 'enviando' and c.updated_at < now() - interval '10 minutes'))
                   order by c.created_at limit greatest(1, least(coalesce(p_limite, 50), 200)) for update skip locked)
  returning n.id, n.destinatario, n.evento, n.datos;
$function$;

-- 5) …y el envío por orden (correo inicial) deja de tomarlo, para no mandar dos veces el correo de la orden.
create or replace function public.tienda_notificaciones_por_enviar(p_orden uuid)
returns table(id uuid, tipo text, destinatario text) language sql security definer set search_path = '' as $function$
  update public.tienda_notificaciones n
     set estado = 'enviando', updated_at = now()
   where n.id in (select c.id from public.tienda_notificaciones c
                   where c.orden_id = p_orden and c.tipo <> 'vendedor' and not (c.tipo = 'comprador' and c.evento = 'pago_registrado')
                     and c.intentos < 5
                     and (c.estado = 'pendiente' or (c.estado = 'enviando' and c.updated_at < now() - interval '10 minutes'))
                   order by c.created_at for update skip locked)
  returning n.id, n.tipo, n.destinatario;
$function$;
