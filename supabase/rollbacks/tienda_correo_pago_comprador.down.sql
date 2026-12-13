-- Rollback de 20261231120000_tienda_correo_pago_comprador: restaura las definiciones anteriores y borra los avisos de pago al comprador.
begin;
delete from public.tienda_notificaciones where tipo = 'comprador' and evento = 'pago_registrado';
drop function if exists public.tienda_notif_pago_comprador(uuid);
drop index if exists public.tienda_notificaciones_unica_idx;
CREATE UNIQUE INDEX tienda_notificaciones_unica_idx ON public.tienda_notificaciones USING btree (orden_id, tipo, lower(destinatario)) WHERE ((tipo = ANY (ARRAY['administracion'::text, 'comprador'::text])) AND (reenvio_de IS NULL));
CREATE OR REPLACE FUNCTION public.tienda_notif_trg_operacion()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare ev text;
begin
  if new.vendedor_id is null or new.legado then return null; end if;
  if tg_op = 'INSERT' then ev := 'pedido_nuevo';
  elsif new.estado_pago = 'pagado' and old.estado_pago = 'pendiente' then ev := 'pago_registrado';
  elsif new.estado = 'cancelada' and old.estado <> 'cancelada' then ev := 'cancelacion';
  elsif new.estado = 'expirada' and old.estado <> 'expirada' then ev := 'expiracion';
  else return null; end if;
  perform public.tienda_notif_encolar(ev, ev || ':' || new.id, new.vendedor_id, new.orden_id, new.id, null, false, public.tienda_notif_operacion(new.id));
  return null;
end; $function$

;
CREATE OR REPLACE FUNCTION public.tienda_notificaciones_vendedor_por_enviar(p_limite integer DEFAULT 50)
 RETURNS TABLE(id uuid, destinatario text, evento text, datos jsonb)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  update public.tienda_notificaciones n set estado = 'enviando', updated_at = now()
   where n.id in (select c.id from public.tienda_notificaciones c
                   where c.tipo in ('vendedor', 'equipo') and c.intentos < 5
                     and (c.estado = 'pendiente' or (c.estado = 'enviando' and c.updated_at < now() - interval '10 minutes'))
                   order by c.created_at limit greatest(1, least(coalesce(p_limite, 50), 200)) for update skip locked)
  returning n.id, n.destinatario, n.evento, n.datos;
$function$

;
CREATE OR REPLACE FUNCTION public.tienda_notificaciones_por_enviar(p_orden uuid)
 RETURNS TABLE(id uuid, tipo text, destinatario text)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  update public.tienda_notificaciones n
     set estado = 'enviando', updated_at = now()
   where n.id in (select c.id from public.tienda_notificaciones c
                   where c.orden_id = p_orden and c.tipo <> 'vendedor' and c.intentos < 5
                     and (c.estado = 'pendiente' or (c.estado = 'enviando' and c.updated_at < now() - interval '10 minutes'))
                   order by c.created_at for update skip locked)
  returning n.id, n.tipo, n.destinatario;
$function$

;
commit;
notify pgrst, 'reload schema';
