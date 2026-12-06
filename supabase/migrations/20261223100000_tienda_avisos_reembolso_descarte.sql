-- Avisos de la tienda: importe real del reembolso y aviso de liquidación descartada (pasada iOS + finanzas, Demo 2026-12-06).
--
-- 1) Reembolso a 0.00: el reembolso se inserta primero (total 0) y sus líneas e importes se calculan después en la misma
--    transacción. El aviso interno («Total 0.00 DOP») se emitía en el acto con la fila recién insertada, y el aviso al
--    colaborador (correo «Se registró un reembolso de RD$ 0.00 … el aporte se reduce en RD$ 0.00»), aunque diferido al
--    final de la transacción, copiaba la fila tal como se insertó. Ahora ambos leen el reembolso ya terminado al confirmar
--    (disparador diferido + lectura de la fila por id).
-- 2) Liquidación descartada: el colaborador recibe «Liquidación preparada» (y, si se validó, el correo para entregar el
--    aporte), pero nada cuando se descarta, así que creía tener un importe pendiente. Nuevo evento «liquidacion_descartada»:
--    aviso en la app (colaborador y destinatarios configurados) y, si ya se le había pedido el aporte, correo que lo anula.
-- El resto de cada función es idéntico a la versión vigente. Solo Demo y clones; la base validada RC8 no se toca.

-- Catálogo de eventos (Configuración → Destinatarios): + liquidacion_descartada.
create or replace function public.tienda_eventos_aviso()
 returns table(evento text, etiqueta text, permiso text)
 language sql
 immutable
as $function$
  values ('nuevo_pedido','Nuevo pedido','store_orders.view'),('pago_confirmado','Pago confirmado o informado','store_orders.view'),
  ('pedido_entregado','Pedido entregado o informado','store_orders.view'),('cancelacion','Cancelación (o solicitud)','store_orders.view'),
  ('reembolso','Reembolso (o solicitud)','store_orders.view'),('stock_bajo','Stock bajo','store_articles.view'),
  ('articulo_pendiente','Artículo pendiente de aprobación','store_articles.review'),('articulo_aprobado','Artículo aprobado','store_articles.view'),
  ('articulo_rechazado','Artículo rechazado','store_articles.view'),('acuerdo_modificado','Modificación del acuerdo solidario','store_vendors.view'),
  ('aporte_pendiente','Aporte pendiente (exigible o informado)','store_finance.view'),('liquidacion_preparada','Liquidación preparada','store_finance.view'),
  ('liquidacion_pendiente_validacion','Liquidación pendiente de validación','store_finance.view'),('liquidacion_confirmada','Liquidación confirmada','store_finance.view'),
  ('liquidacion_descartada','Liquidación descartada','store_finance.view'),
  ('perfil_actualizado','Perfil de colaborador actualizado','store_vendors.view')
$function$;

-- Avisos internos de liquidaciones: + descartada (también al colaborador).
create or replace function public.tienda_eventos_liquidacion()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare vend text;
begin
  select nombre_comercial into vend from public.tienda_vendedores where id = new.vendedor_id;
  if (tg_op = 'INSERT' or new.estado is distinct from old.estado) and new.estado = 'preparada' then
    perform public.tienda_aviso_emitir('liquidacion_preparada', 'Liquidación preparada · ' || new.numero, vend || ' · neto esperado ' || new.aporte_neto || ' DOP.', 'liq-prep:' || new.id || ':' || coalesce(new.revisiones, 0), new.vendedor_id, true);
    perform public.tienda_aviso_emitir('liquidacion_pendiente_validacion', 'Liquidación pendiente de validación · ' || new.numero, vend || ' · la valida otra persona (doble validación).', 'liq-val:' || new.id || ':' || coalesce(new.revisiones, 0), new.vendedor_id, false);
  elsif tg_op = 'UPDATE' and new.estado is distinct from old.estado and new.estado = 'confirmada' then
    perform public.tienda_aviso_emitir('liquidacion_confirmada', 'Liquidación cerrada · ' || new.numero, vend || ' · aporte de ' || new.aporte_neto || ' DOP conciliado y cerrado.', 'liq-conf:' || new.id, new.vendedor_id, true);
  elsif tg_op = 'UPDATE' and new.estado is distinct from old.estado and new.estado = 'descartada' then
    perform public.tienda_aviso_emitir('liquidacion_descartada', 'Liquidación descartada · ' || new.numero,
      vend || ' · no hay que entregar este importe: sus operaciones se incluirán en una nueva liquidación.', 'liq-desc:' || new.id, new.vendedor_id, true);
  end if;
  return new;
end; $function$;

-- Aviso interno de reembolso: diferido y con el reembolso ya terminado (importe y aporte reales).
create or replace function public.tienda_eventos_reembolso()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare r public.tienda_reembolsos;
begin
  select * into r from public.tienda_reembolsos where id = new.id;
  if not found then return null; end if;
  perform public.tienda_aviso_emitir('reembolso', 'Reembolso registrado · ' || coalesce((select referencia from public.tienda_orden_vendedores where id = r.orden_vendedor_id), ''),
    'Total ' || r.total || ' DOP · Aporte ' || r.aporte || ' DOP' ||
      case when r.aporte = 0 then '' when r.aporte_ya_liquidado then ' (crédito en la próxima liquidación)' else ' (reduce el aporte exigible)' end ||
      '. Motivo: ' || coalesce(r.motivo, '—'),
    'reemb:' || r.id, r.vendedor_id, true);
  return null;
end; $function$;
drop trigger if exists tienda_eventos_reembolso on public.tienda_reembolsos;
create constraint trigger tienda_eventos_reembolso after insert on public.tienda_reembolsos
  deferrable initially deferred for each row execute function public.tienda_eventos_reembolso();

-- Aviso (correo) al colaborador: lee el reembolso ya terminado, no la fila tal como se insertó.
create or replace function public.tienda_notif_trg_reembolso()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare r public.tienda_reembolsos;
begin
  select * into r from public.tienda_reembolsos where id = new.id;
  if not found or r.vendedor_id is null then return null; end if;
  perform public.tienda_notif_encolar('reembolso', 'reembolso:' || r.id, r.vendedor_id, r.orden_id, r.orden_vendedor_id, null, false,
    public.tienda_notif_operacion(r.orden_vendedor_id) || jsonb_build_object('reembolso', jsonb_build_object(
      'tipo', r.tipo, 'fecha', r.fecha, 'total', r.total, 'itbis', r.itbis, 'aporte', r.aporte, 'aporte_ya_liquidado', r.aporte_ya_liquidado,
      'efecto_aporte', case when r.aporte_ya_liquidado then 'credito_a_favor' else 'reduce_aporte' end)));
  return null;
end; $function$;

-- Correo al colaborador: si se le había pedido el aporte (liquidación validada) y se descarta, se le avisa de que no lo entregue.
create or replace function public.tienda_notif_trg_liquidacion()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare ev text; k text;
begin
  if new.estado = old.estado then return null; end if;
  if new.estado = 'validada' and old.estado = 'preparada' then ev := 'liquidacion_validada'; k := ev || ':' || new.id || ':' || new.revisiones;
  elsif new.estado = 'confirmada' then ev := 'liquidacion_cerrada'; k := ev || ':' || new.id;
  elsif new.estado = 'descartada' and old.estado = 'validada' then ev := 'liquidacion_descartada'; k := ev || ':' || new.id;
  else return null; end if;
  perform public.tienda_notif_encolar(ev, k, new.vendedor_id, null, null, new.id, true, public.tienda_notif_liquidacion(new.id));
  return null;
end; $function$;
