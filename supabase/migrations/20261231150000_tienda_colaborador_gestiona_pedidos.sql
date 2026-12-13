-- =====================================================================================================================
-- El colaborador gestiona sus pedidos (decisión de la propietaria, 2026-12-13)
--   El comprador paga directamente al colaborador, y el colaborador lo coordina todo con él. Por eso el colaborador
--   CONFIRMA (ya no «informa») el pago recibido, la entrega y la cancelación antes del pago, con los mismos efectos que
--   las acciones de la administración: existencias, estado, correos y avisos (los disparan los triggers de siempre).
--   MCP930 conserva sus acciones para corregir o actuar en nombre del colaborador.
--   · Lógica común en tres funciones internas (sin permiso propio; nadie las ejecuta directamente).
--   · tienda_op_confirmar_pago / tienda_op_entregar / tienda_op_cancelar: mismo permiso y mismos mensajes que antes.
--   · tienda_portal_operacion_declarar: pago / entrega / cancelación se aplican; el reembolso sigue como solicitud.
--   · Avisos de pago y entrega: dicen quién lo confirmó (el colaborador o MCP930).
-- Reversión: supabase/rollbacks/tienda_colaborador_gestiona_pedidos.down.sql
-- =====================================================================================================================

-- 1. Lógica común -----------------------------------------------------------------------------------------------------
create or replace function public.tienda_op_aplicar_pago(p_operacion uuid, p_referencia text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.tienda_orden_vendedores%rowtype; l record;
begin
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
end; $$;

create or replace function public.tienda_op_aplicar_entrega(p_operacion uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.tienda_orden_vendedores%rowtype;
begin
  s := public.tienda_bloquear_operacion(p_operacion);
  if s.estado_pago not in ('pagado', 'reembolsado_parcial') then raise exception 'No se puede entregar una operación sin el pago confirmado.'; end if;
  if s.estado not in ('en_proceso', 'completada', 'recibida') then raise exception 'La operación no puede entregarse desde su estado actual.'; end if;
  update public.tienda_orden_vendedores set estado = 'entregada', entregada_at = now(), entregada_por = auth.uid(), updated_at = now() where id = s.id;
  perform public.tienda_derivar_orden(s.orden_id);
  perform public.tienda_auditar('operacion.entregada', 'tienda_orden_vendedores', s.id::text, jsonb_build_object('referencia', s.referencia, 'vendedor', s.vendedor_codigo));
end; $$;

create or replace function public.tienda_op_aplicar_cancelacion(p_operacion uuid, p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.tienda_orden_vendedores%rowtype; l record;
begin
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
end; $$;

revoke all on function public.tienda_op_aplicar_pago(uuid, text) from public, anon, authenticated;
revoke all on function public.tienda_op_aplicar_entrega(uuid) from public, anon, authenticated;
revoke all on function public.tienda_op_aplicar_cancelacion(uuid, text) from public, anon, authenticated;

-- 2. Acciones de la administración (mismo permiso y mismo comportamiento) ----------------------------------------------
create or replace function public.tienda_op_confirmar_pago(p_operacion uuid, p_referencia text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.tienda_exigir('confirm_payment');
  perform public.tienda_op_aplicar_pago(p_operacion, p_referencia);
end; $$;

create or replace function public.tienda_op_entregar(p_operacion uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.tienda_exigir('deliver');
  perform public.tienda_op_aplicar_entrega(p_operacion);
end; $$;

create or replace function public.tienda_op_cancelar(p_operacion uuid, p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.tienda_exigir('cancel');
  perform public.tienda_op_aplicar_cancelacion(p_operacion, p_motivo);
end; $$;

-- 3. Acciones del colaborador en Mi Tienda ------------------------------------------------------------------------------
create or replace function public.tienda_portal_operacion_declarar(p_operacion uuid, p_tipo text, p_texto text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := public.tienda_portal_exigir(); s record; vend text; nota text := nullif(btrim(coalesce(p_texto, '')), '');
begin
  select so.*, o.numero into s from public.tienda_orden_vendedores so join public.tienda_ordenes o on o.id = so.orden_id where so.id = p_operacion and so.vendedor_id = v;
  if not found then raise exception 'La operación no existe o no es tuya.' using errcode = '42501'; end if;
  if p_tipo not in ('pago', 'entrega', 'cancelacion', 'reembolso') then raise exception 'Tipo no válido.' using errcode = '22023'; end if;
  if p_tipo in ('cancelacion', 'reembolso') and char_length(coalesce(nota, '')) < 10 then raise exception 'Explica el motivo (mínimo 10 caracteres).' using errcode = '22023'; end if;
  if s.estado in ('cancelada', 'expirada') then raise exception 'La operación está %.', s.estado using errcode = '22023'; end if;

  if p_tipo = 'pago' then
    if s.estado_pago <> 'pendiente' then raise exception 'El pago ya consta como recibido.' using errcode = '22023'; end if;
    perform public.tienda_op_aplicar_pago(p_operacion, nota);
    update public.tienda_orden_vendedores set colab_pago_declarado_at = now(), colab_pago_referencia = nota where id = p_operacion;
  elsif p_tipo = 'entrega' then
    if s.estado = 'entregada' then raise exception 'La entrega ya consta como realizada.' using errcode = '22023'; end if;
    if s.estado_pago not in ('pagado', 'reembolsado_parcial') then raise exception 'Confirma primero que recibiste el pago.' using errcode = '22023'; end if;
    perform public.tienda_op_aplicar_entrega(p_operacion);
    update public.tienda_orden_vendedores set colab_entrega_declarada_at = now() where id = p_operacion;
  elsif p_tipo = 'cancelacion' then
    if s.estado_pago <> 'pendiente' then raise exception 'Con el pago recibido, registra un reembolso.' using errcode = '22023'; end if;
    perform public.tienda_op_aplicar_cancelacion(p_operacion, nota);
    update public.tienda_orden_vendedores set colab_cancelacion_solicitada_at = now(), colab_nota = nota where id = p_operacion;
  else
    -- Reembolso: sigue siendo una solicitud (el registro real es tienda_portal_reembolsar).
    if s.estado_pago not in ('pagado', 'reembolsado_parcial') then raise exception 'Solo se solicita un reembolso de una operación pagada.' using errcode = '22023'; end if;
    update public.tienda_orden_vendedores set colab_reembolso_solicitado_at = now(), colab_nota = nota where id = p_operacion;
    select nombre_comercial into vend from public.tienda_vendedores where id = v;
    perform public.tienda_aviso_emitir('reembolso', 'Solicitud de reembolso · ' || s.referencia, vend || ' solicita un reembolso del pedido ' || s.numero || '. Nota: ' || nota,
      'decl:reembolso:' || p_operacion, v, false);
  end if;
  perform public.tienda_auditar('portal.operacion_' || p_tipo, 'tienda_orden_vendedores', p_operacion::text, jsonb_build_object('texto', p_texto));
end; $$;
grant execute on function public.tienda_portal_operacion_declarar(uuid, text, text) to authenticated;

-- 4. Avisos: quién confirmó el pago y la entrega -------------------------------------------------------------------------
create or replace function public.tienda_eventos_operacion()
returns trigger language plpgsql security definer set search_path = '' as $$
declare num text; vend text; colab uuid;
begin
  -- INSERT: el aviso «Nuevo pedido» lo emite tienda_eventos_operacion_nueva() al confirmar (importe definitivo).
  if tg_op = 'INSERT' then return new; end if;
  select numero into num from public.tienda_ordenes where id = new.orden_id;
  select user_id into colab from public.tienda_vendedores where id = new.vendedor_id;
  vend := coalesce(new.vendedor_nombre, 'Sin colaborador');
  if new.estado_pago is distinct from old.estado_pago and new.estado_pago = 'pagado' then
    perform public.tienda_aviso_emitir('pago_confirmado', 'Pago confirmado · ' || new.referencia, vend || ' · pedido ' || num || '. '
      || case when colab is not null and new.pago_confirmado_por = colab then 'El colaborador confirmó que recibió el pago.' else 'Confirmado por MCP930.' end,
      'op-pago:' || new.id, new.vendedor_id, true);
  end if;
  if new.estado is distinct from old.estado and new.estado = 'entregada' then
    perform public.tienda_aviso_emitir('pedido_entregado', 'Pedido entregado · ' || new.referencia, vend || ' · pedido ' || num || '. '
      || case when colab is not null and new.entregada_por = colab then 'El colaborador confirmó la entrega.' else 'Entrega confirmada por MCP930.' end,
      'op-entrega:' || new.id, new.vendedor_id, true);
    perform public.tienda_aviso_emitir('aporte_pendiente', 'Aporte exigible · ' || new.referencia, vend || ' · aporte solidario ' || new.aporte || ' DOP pendiente de liquidar.', 'op-aporte:' || new.id, new.vendedor_id, true);
  end if;
  if new.estado is distinct from old.estado and new.estado = 'cancelada' then
    perform public.tienda_aviso_emitir('cancelacion', 'Operación cancelada · ' || new.referencia, vend || ' · pedido ' || num || '.'
      || case when colab is not null and new.cancelada_por = colab then ' Cancelada por el colaborador.' else '' end
      || coalesce(' Motivo: ' || new.cancelacion_motivo, ''), 'op-cancel:' || new.id, new.vendedor_id, true);
  end if;
  return new;
end; $$;
