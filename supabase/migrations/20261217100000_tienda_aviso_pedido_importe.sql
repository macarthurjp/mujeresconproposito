-- Cambio incremental (2026-12-04, M4), PENDIENTE DE ACEPTACIÓN; independiente del SHA web congelado 8481de2.
-- Depende de 20261211100000 (tienda_eventos_operacion, tienda_aviso_emitir) y 20261216100000 (última de la cadena).
--
-- Defecto: el aviso interno «Nuevo pedido» (Mis avisos del colaborador y destinatarios internos del evento) mostraba
-- «total 0.00 DOP». Causa raíz: tienda_eventos_operacion() lo emitía en el AFTER INSERT de tienda_orden_vendedores, cuando la
-- operación aún no tiene líneas ni totales (tienda_crear_orden los escribe después, en la misma transacción); además la moneda
-- estaba fija en «DOP». Alcance: solo avisos internos «nuevo_pedido» (los correos al colaborador y a la administración ya usan
-- el trigger diferido tienda_notif_operacion y el importe correcto; el comprador no recibe avisos internos).
--
-- Corrección: el aviso se emite en un trigger de restricción DIFERIDO (al confirmar la transacción), leyendo el importe
-- PERSISTIDO de la operación y la moneda de su orden. Misma clave de deduplicación («op-nueva:<id>») y mismos destinatarios.
-- Sin cambios de fórmulas, importes, estados, permisos ni del resto de eventos.

create or replace function public.tienda_eventos_operacion()
returns trigger language plpgsql security definer set search_path = '' as $$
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
end; $$;

create or replace function public.tienda_eventos_operacion_nueva()
returns trigger language plpgsql security definer set search_path = '' as $$
declare s record; num text; mon text;
begin
  -- Diferido: NEW es la fila del momento del INSERT; se lee la fila PERSISTIDA (totales ya escritos por tienda_crear_orden).
  select * into s from public.tienda_orden_vendedores where id = new.id;
  if not found then return null; end if;
  select numero, moneda into num, mon from public.tienda_ordenes where id = s.orden_id;
  perform public.tienda_aviso_emitir('nuevo_pedido', 'Nuevo pedido · ' || num,
    coalesce(s.vendedor_nombre, 'Sin colaborador') || ' · ' || s.referencia || ' · total ' || trim(to_char(s.total, 'FM999G999G990D00')) || ' ' || coalesce(mon, 'DOP') || '.',
    'op-nueva:' || s.id, s.vendedor_id, true, false);
  return null;
end; $$;
revoke all on function public.tienda_eventos_operacion_nueva() from public, anon, authenticated;

drop trigger if exists tienda_eventos_operacion_nueva on public.tienda_orden_vendedores;
create constraint trigger tienda_eventos_operacion_nueva after insert on public.tienda_orden_vendedores
  deferrable initially deferred for each row execute function public.tienda_eventos_operacion_nueva();
