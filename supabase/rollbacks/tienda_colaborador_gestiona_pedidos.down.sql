-- Reversión de 20261231150000_tienda_colaborador_gestiona_pedidos: definiciones previas (copiadas de la base antes del cambio).
begin;
CREATE OR REPLACE FUNCTION public.tienda_op_confirmar_pago(p_operacion uuid, p_referencia text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.tienda_orden_vendedores%rowtype; l record;
begin
  perform public.tienda_exigir('confirm_payment');
  s := public.tienda_bloquear_operacion(p_operacion);
  if s.estado = 'expirada' then raise exception 'La reserva de esta operación expiró y el inventario fue liberado: el comprador debe generar una orden nueva.'; end if;
  if s.estado = 'cancelada' then raise exception 'La operación está cancelada.'; end if;
  if s.estado_pago <> 'pendiente' then raise exception 'El pago de esta operación ya fue gestionado.'; end if;
  for l in select variante_id, cantidad from public.tienda_orden_lineas where orden_vendedor_id = s.id order by variante_id loop
    update public.tienda_variantes set cantidad = cantidad - l.cantidad, reservada = reservada - l.cantidad where id = l.variante_id;
  end loop;
  update public.tienda_orden_vendedores
     set estado_pago = 'pagado', pago_confirmado_at = now(), pago_confirmado_por = auth.uid(),
         pago_referencia = nullif(left(btrim(coalesce(p_referencia, '')), 300), ''), updated_at = now()
   where id = s.id;
  perform public.tienda_derivar_orden(s.orden_id);
  perform public.tienda_auditar('operacion.pago_confirmado', 'tienda_orden_vendedores', s.id::text,
    jsonb_build_object('referencia', s.referencia, 'vendedor', s.vendedor_codigo, 'total', s.total, 'referencia_pago', p_referencia));
end; $function$

;
CREATE OR REPLACE FUNCTION public.tienda_op_entregar(p_operacion uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.tienda_orden_vendedores%rowtype;
begin
  perform public.tienda_exigir('deliver');
  s := public.tienda_bloquear_operacion(p_operacion);
  if s.estado_pago not in ('pagado', 'reembolsado_parcial') then raise exception 'No se puede entregar una operación sin el pago confirmado.'; end if;
  if s.estado not in ('en_proceso', 'completada', 'recibida') then raise exception 'La operación no puede entregarse desde su estado actual.'; end if;
  update public.tienda_orden_vendedores set estado = 'entregada', entregada_at = now(), entregada_por = auth.uid(), updated_at = now() where id = s.id;
  perform public.tienda_derivar_orden(s.orden_id);
  perform public.tienda_auditar('operacion.entregada', 'tienda_orden_vendedores', s.id::text, jsonb_build_object('referencia', s.referencia, 'vendedor', s.vendedor_codigo));
end; $function$

;
CREATE OR REPLACE FUNCTION public.tienda_op_cancelar(p_operacion uuid, p_motivo text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.tienda_orden_vendedores%rowtype; l record;
begin
  perform public.tienda_exigir('cancel');
  s := public.tienda_bloquear_operacion(p_operacion);
  if s.estado = 'expirada' then raise exception 'La reserva de esta operación ya expiró y el inventario fue liberado.'; end if;
  if s.estado = 'cancelada' then raise exception 'La operación ya está cancelada.'; end if;
  if s.estado_pago <> 'pendiente' then raise exception 'La operación está pagada: registra primero el reembolso.'; end if;
  for l in select variante_id, cantidad from public.tienda_orden_lineas where orden_vendedor_id = s.id order by variante_id loop
    update public.tienda_variantes set reservada = reservada - l.cantidad where id = l.variante_id;
  end loop;
  update public.tienda_orden_vendedores
     set estado = 'cancelada', cancelada_at = now(), cancelada_por = auth.uid(),
         cancelacion_motivo = nullif(left(btrim(coalesce(p_motivo, '')), 500), ''), updated_at = now()
   where id = s.id;
  perform public.tienda_derivar_orden(s.orden_id);
  perform public.tienda_auditar('operacion.cancelada', 'tienda_orden_vendedores', s.id::text, jsonb_build_object('referencia', s.referencia, 'motivo', p_motivo));
end; $function$

;
CREATE OR REPLACE FUNCTION public.tienda_portal_operacion_declarar(p_operacion uuid, p_tipo text, p_texto text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v uuid := public.tienda_portal_exigir(); s record; vend text; ev text; tit text;
begin
  select so.*, o.numero into s from public.tienda_orden_vendedores so join public.tienda_ordenes o on o.id = so.orden_id where so.id = p_operacion and so.vendedor_id = v for update of so;
  if not found then raise exception 'La operación no existe o no es tuya.' using errcode = '42501'; end if;
  if p_tipo not in ('pago', 'entrega', 'cancelacion', 'reembolso') then raise exception 'Tipo no válido.' using errcode = '22023'; end if;
  if p_tipo in ('cancelacion', 'reembolso') and char_length(btrim(coalesce(p_texto, ''))) < 10 then raise exception 'Explica el motivo (mínimo 10 caracteres).' using errcode = '22023'; end if;
  if s.estado in ('cancelada', 'expirada') then raise exception 'La operación está %.', s.estado using errcode = '22023'; end if;
  if p_tipo = 'pago' and s.estado_pago <> 'pendiente' then raise exception 'El pago ya consta como confirmado.' using errcode = '22023'; end if;
  if p_tipo = 'entrega' and s.estado = 'entregada' then raise exception 'La entrega ya consta como confirmada.' using errcode = '22023'; end if;
  if p_tipo = 'cancelacion' and s.estado_pago <> 'pendiente' then raise exception 'Con el pago confirmado, solicita un reembolso.' using errcode = '22023'; end if;
  if p_tipo = 'reembolso' and s.estado_pago not in ('pagado', 'reembolsado_parcial') then raise exception 'Solo se solicita un reembolso de una operación pagada.' using errcode = '22023'; end if;
  update public.tienda_orden_vendedores set
    colab_pago_declarado_at = case when p_tipo = 'pago' then now() else colab_pago_declarado_at end,
    colab_pago_referencia = case when p_tipo = 'pago' then nullif(btrim(coalesce(p_texto, '')), '') else colab_pago_referencia end,
    colab_entrega_declarada_at = case when p_tipo = 'entrega' then now() else colab_entrega_declarada_at end,
    colab_cancelacion_solicitada_at = case when p_tipo = 'cancelacion' then now() else colab_cancelacion_solicitada_at end,
    colab_reembolso_solicitado_at = case when p_tipo = 'reembolso' then now() else colab_reembolso_solicitado_at end,
    colab_nota = case when p_tipo in ('cancelacion', 'reembolso') then btrim(p_texto) else colab_nota end
  where id = p_operacion;
  select nombre_comercial into vend from public.tienda_vendedores where id = v;
  ev := case p_tipo when 'pago' then 'pago_confirmado' when 'entrega' then 'pedido_entregado' when 'cancelacion' then 'cancelacion' else 'reembolso' end;
  tit := case p_tipo when 'pago' then 'Pago informado por el colaborador' when 'entrega' then 'Entrega informada por el colaborador'
         when 'cancelacion' then 'Solicitud de cancelación' else 'Solicitud de reembolso' end || ' · ' || s.referencia;
  perform public.tienda_auditar('portal.operacion_' || p_tipo, 'tienda_orden_vendedores', p_operacion::text, jsonb_build_object('texto', p_texto));
  perform public.tienda_aviso_emitir(ev, tit, vend || ' informa sobre el pedido ' || s.numero || '. Pendiente de confirmación oficial de MCP930.' || coalesce(' Nota: ' || nullif(btrim(coalesce(p_texto, '')), ''), ''),
    'decl:' || p_tipo || ':' || p_operacion, v, false);
end; $function$

;
CREATE OR REPLACE FUNCTION public.tienda_eventos_operacion()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare num text; vend text;
begin
  -- INSERT: el aviso «Nuevo pedido» lo emite tienda_eventos_operacion_nueva() al confirmar (importe definitivo).
  if tg_op = 'INSERT' then return new; end if;
  select numero into num from public.tienda_ordenes where id = new.orden_id;
  vend := coalesce(new.vendedor_nombre, 'Sin colaborador');
  if new.estado_pago is distinct from old.estado_pago and new.estado_pago = 'pagado' then
    perform public.tienda_aviso_emitir('pago_confirmado', 'Pago confirmado · ' || new.referencia, vend || ' · pedido ' || num || '. Confirmado por MCP930.', 'op-pago:' || new.id, new.vendedor_id, true);
  end if;
  if new.estado is distinct from old.estado and new.estado = 'entregada' then
    perform public.tienda_aviso_emitir('pedido_entregado', 'Pedido entregado · ' || new.referencia, vend || ' · pedido ' || num || '. Entrega confirmada por MCP930.', 'op-entrega:' || new.id, new.vendedor_id, true);
    perform public.tienda_aviso_emitir('aporte_pendiente', 'Aporte exigible · ' || new.referencia, vend || ' · aporte solidario ' || new.aporte || ' DOP pendiente de liquidar.', 'op-aporte:' || new.id, new.vendedor_id, true);
  end if;
  if new.estado is distinct from old.estado and new.estado = 'cancelada' then
    perform public.tienda_aviso_emitir('cancelacion', 'Operación cancelada · ' || new.referencia, vend || ' · pedido ' || num || '.', 'op-cancel:' || new.id, new.vendedor_id, true);
  end if;
  return new;
end; $function$

;
drop function if exists public.tienda_op_aplicar_pago(uuid, text);
drop function if exists public.tienda_op_aplicar_entrega(uuid);
drop function if exists public.tienda_op_aplicar_cancelacion(uuid, text);
commit;
