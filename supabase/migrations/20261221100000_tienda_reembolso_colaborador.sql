-- Regla del propietario (2026-12-06): el REEMBOLSO lo gestiona el colaborador y lo informa a MCP930.
--  * El colaborador devuelve el dinero al comprador y lo registra en su portal (líneas/unidades, motivo y cómo lo devolvió).
--    Queda registrado y ejecutado a la vez; MCP930 recibe el aviso (sin confirmación previa).
--  * El aporte solidario se ajusta: si aún no se había pagado, se reduce lo exigible; si YA se pagó (liquidación cerrada),
--    no se devuelve dinero: queda un crédito a favor que se DESCUENTA AUTOMÁTICAMENTE de la próxima liquidación
--    (del más antiguo al más reciente, misma moneda, nunca entre colaboradores). Sustituye RC8-06 «créditos por ajuste manual».
--    La compensación sigue sometida a doble validación: quien prepara la liquidación no puede validarla.
--  * O-14 revisada: el colaborador puede registrar reembolsos parciales, solo por unidades completas.
-- El personal de MCP930 con permiso de reembolso conserva tienda_reembolsar para casos excepcionales.

-- 1) Núcleo común del reembolso (sin comprobación de permisos: solo lo invocan las funciones públicas de abajo).
CREATE OR REPLACE FUNCTION public.tienda_reembolsar_nucleo(p_operacion uuid, p_lineas jsonb, p_motivo text, p_referencia text, p_fecha date, p_exc boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  exc boolean; s public.tienda_orden_vendedores%rowtype; l public.tienda_orden_lineas%rowtype; e record;
  rid uuid := gen_random_uuid(); liq_conf uuid; liq_prep text; liq_viva uuid; trat text; restante numeric(12,2); m numeric(12,2); cum numeric(12,2);
  n_cum numeric(12,2); d_cum numeric(12,2); i_cum numeric(12,2); a_cum numeric(12,2); rl uuid; repo integer;
  t_sub numeric(12,2) := 0; t_des numeric(12,2) := 0; t_net numeric(12,2) := 0; t_itb numeric(12,2) := 0; t_tot numeric(12,2) := 0; t_apo numeric(12,2) := 0;
  unidades integer := 0; completo boolean; v_tipo text;
begin
  exc := coalesce(p_exc, false);   -- el permiso lo comprueba quien llama (personal de MCP930 o colaborador dueño de la operación)
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indica el motivo del reembolso (mínimo 5 caracteres).' using errcode = '22023'; end if;
  if p_fecha is not null and p_fecha > current_date then raise exception 'La fecha del reembolso no puede ser futura.' using errcode = '22023'; end if;
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) < 1 then raise exception 'Indica al menos una línea a reembolsar.' using errcode = '22023'; end if;
  s := public.tienda_bloquear_operacion(p_operacion);
  if s.estado_pago not in ('pagado', 'reembolsado_parcial') then raise exception 'Solo se reembolsan operaciones pagadas con importe pendiente de reembolsar.'; end if;
  -- RC7 (DEC-2): un reembolso sobre una operación incluida en una liquidación VIVA es una modificación financiera material.
  -- Con cobros o regularizaciones en curso no se admite; sin ellos, la liquidación vuelve a «devuelta» (su validación queda
  -- invalidada) y debe descartarse y prepararse de nuevo con el aporte actualizado.
  select lv.id, lv.numero into liq_viva, liq_prep from public.tienda_liquidacion_items i join public.tienda_liquidaciones_vendedor lv on lv.id = i.liquidacion_id
   where i.orden_vendedor_id = s.id and i.activo and lv.estado in ('preparada', 'devuelta', 'validada', 'conciliada_parcial') for update of lv;
  if found then
    if exists (select 1 from public.tienda_conciliaciones where liquidacion_id = liq_viva and estado in ('registrada', 'validada'))
       or exists (select 1 from public.tienda_regularizaciones where liquidacion_id = liq_viva and estado in ('propuesta', 'aprobada')) then
      raise exception 'La operación está en la liquidación % con cobros o regularizaciones en curso: ciérrala o anúlalos antes de registrar el reembolso.', liq_prep;
    end if;
    update public.tienda_liquidaciones_vendedor set estado = 'devuelta', devuelta_por = auth.uid(), devuelta_at = now(),
           devolucion_motivo = 'Modificación material después de preparar: reembolso en la operación ' || s.referencia || '. Descártala y prepara una nueva.'
     where id = liq_viva and estado <> 'devuelta';
    perform public.tienda_auditar('liquidacion.invalidada', 'tienda_liquidaciones_vendedor', liq_viva::text,
      jsonb_build_object('numero', liq_prep, 'causa', 'reembolso', 'operacion', s.referencia));
  end if;
  select i.liquidacion_id into liq_conf from public.tienda_liquidacion_items i join public.tienda_liquidaciones_vendedor lv on lv.id = i.liquidacion_id
   where i.orden_vendedor_id = s.id and i.activo and lv.estado = 'confirmada';
  -- RC5: operación legado liquidada con el sistema anterior → también cuenta como ya liquidada.
  if liq_conf is null and exists (select 1 from public.tienda_liquidacion_ordenes lo where lo.orden_id = s.orden_id) then
    select liquidacion_id into liq_conf from public.tienda_liquidacion_ordenes where orden_id = s.orden_id;
  end if;

  insert into public.tienda_reembolsos (id, orden_vendedor_id, orden_id, vendedor_id, tipo, motivo, referencia, fecha, aporte_ya_liquidado, excepcional)
    values (rid, s.id, s.orden_id, s.vendedor_id, 'parcial', left(btrim(p_motivo), 500), nullif(left(btrim(coalesce(p_referencia, '')), 300), ''),
            coalesce(p_fecha, current_date), liq_conf is not null, exc);

  for e in select * from jsonb_to_recordset(p_lineas) as x(linea_id uuid, cantidad integer, importe numeric, tratamiento text) loop
    select * into l from public.tienda_orden_lineas where id = e.linea_id and orden_vendedor_id = s.id for update;
    if not found then raise exception 'La línea indicada no pertenece a esta operación.' using errcode = '22023'; end if;
    if (e.cantidad is null) = (e.importe is null) then raise exception 'Indica unidades O importe (uno de los dos) para «%».', l.nombre using errcode = '22023'; end if;
    trat := coalesce(e.tratamiento, 'sin_devolucion');
    if trat not in ('sin_devolucion', 'devolucion_reponer', 'defectuoso', 'cancelacion_previa') then raise exception 'Tratamiento de inventario no válido.' using errcode = '22023'; end if;
    if trat = 'cancelacion_previa' and s.estado = 'entregada' then raise exception 'Una operación entregada no admite «cancelación antes de la entrega».' using errcode = '22023'; end if;
    restante := l.total - l.reemb_total;
    if e.cantidad is not null then
      if e.cantidad < 1 or e.cantidad > l.cantidad - l.cantidad_reembolsada then
        raise exception 'Unidades a reembolsar no válidas para «%» (disponibles: %).', l.nombre, l.cantidad - l.cantidad_reembolsada using errcode = '22023';
      end if;
      m := case when l.cantidad_reembolsada + e.cantidad = l.cantidad then restante else round(l.total * e.cantidad / l.cantidad, 2) end;
      if m > restante then raise exception 'El reembolso de «%» supera el importe pendiente de reembolsar (%).', l.nombre, restante using errcode = '22023'; end if;
    else
      if trat in ('devolucion_reponer', 'cancelacion_previa') then raise exception 'Reponer inventario exige indicar unidades.' using errcode = '22023'; end if;
      if e.importe <= 0 or e.importe <> round(e.importe, 2) then raise exception 'Importe de reembolso no válido.' using errcode = '22023'; end if;
      if e.importe > restante then raise exception 'El reembolso de «%» supera el importe pendiente de reembolsar (%).', l.nombre, restante using errcode = '22023'; end if;
      m := e.importe;
    end if;
    cum := l.reemb_total + m;
    if cum = l.total then
      n_cum := l.venta_neta; d_cum := l.descuento; i_cum := l.itbis; a_cum := l.aporte;
    else
      -- Fracción acumulada cum/total aplicada a cada concepto (multiplicar antes de dividir: sin truncar la fracción).
      n_cum := round(l.venta_neta * cum / l.total, 2); d_cum := round(l.descuento * cum / l.total, 2); i_cum := cum - n_cum;
      -- Monotonía (cada reembolso suma, nunca resta, en cada concepto).
      if i_cum < l.reemb_itbis then i_cum := l.reemb_itbis; n_cum := cum - i_cum; end if;
      if n_cum < l.reemb_neta then n_cum := l.reemb_neta; i_cum := cum - n_cum; end if;
      if d_cum < l.reemb_descuento then d_cum := l.reemb_descuento; end if;
      a_cum := case when l.venta_neta = 0 then 0 else round(l.aporte * n_cum / l.venta_neta, 2) end;
      if a_cum < l.reemb_aporte then a_cum := l.reemb_aporte; end if;
    end if;
    repo := case when trat in ('devolucion_reponer', 'cancelacion_previa') then e.cantidad else 0 end;
    insert into public.tienda_reembolso_lineas (reembolso_id, linea_id, cantidad, tratamiento, cantidad_repuesta, subtotal, descuento, venta_neta, itbis, total, aporte)
      values (rid, l.id, coalesce(e.cantidad, 0), trat, repo, (n_cum + d_cum) - l.reemb_subtotal, d_cum - l.reemb_descuento, n_cum - l.reemb_neta,
              i_cum - l.reemb_itbis, m, a_cum - l.reemb_aporte)
      returning id into rl;
    update public.tienda_orden_lineas set
      cantidad_reembolsada = cantidad_reembolsada + coalesce(e.cantidad, 0), cantidad_repuesta = cantidad_repuesta + repo,
      reemb_subtotal = n_cum + d_cum, reemb_descuento = d_cum, reemb_neta = n_cum, reemb_itbis = i_cum, reemb_total = cum, reemb_aporte = a_cum,
      reemb_aporte_liquidado = reemb_aporte_liquidado + case when liq_conf is not null then a_cum - l.reemb_aporte else 0 end
    where id = l.id;
    if repo > 0 then
      update public.tienda_variantes set cantidad = cantidad + repo where id = l.variante_id;
      insert into public.tienda_movimientos_stock (variante_id, cantidad, tipo, reembolso_linea_id) values (l.variante_id, repo, 'reposicion_reembolso', rl);
    end if;
    t_sub := t_sub + (n_cum + d_cum) - l.reemb_subtotal; t_des := t_des + d_cum - l.reemb_descuento; t_net := t_net + n_cum - l.reemb_neta;
    t_itb := t_itb + i_cum - l.reemb_itbis; t_tot := t_tot + m; t_apo := t_apo + a_cum - l.reemb_aporte; unidades := unidades + coalesce(e.cantidad, 0);
  end loop;
  if t_tot = 0 and unidades = 0 then raise exception 'No hay nada que reembolsar.' using errcode = '22023'; end if;

  completo := not exists (select 1 from public.tienda_orden_lineas where orden_vendedor_id = s.id and (reemb_total < total or (total = 0 and cantidad_reembolsada < cantidad)));
  v_tipo := case when completo then 'total' else 'parcial' end;
  update public.tienda_reembolsos set tipo = v_tipo, subtotal = t_sub, descuento = t_des, venta_neta = t_net, itbis = t_itb, total = t_tot, aporte = t_apo where id = rid;
  if t_apo > 0 then
    insert into public.tienda_ajustes_vendedor (vendedor_id, orden_vendedor_id, reembolso_id, liquidacion_origen_id, tipo, importe, motivo)
      values (s.vendedor_id, s.id, rid, liq_conf, case when liq_conf is not null then 'credito_vendedor' else 'reduccion_exigible' end, t_apo,
              'Reembolso ' || v_tipo || ' de ' || s.referencia || ': ' || left(btrim(p_motivo), 200));
  end if;
  if completo then
    update public.tienda_orden_vendedores set estado_pago = 'reembolsado',
      estado = case when estado in ('recibida', 'en_proceso', 'completada') then 'cancelada' else estado end,
      cancelada_at = case when estado in ('recibida', 'en_proceso', 'completada') then now() else cancelada_at end,
      cancelada_por = case when estado in ('recibida', 'en_proceso', 'completada') then auth.uid() else cancelada_por end,
      cancelacion_motivo = case when estado in ('recibida', 'en_proceso', 'completada') then 'Reembolso total' else cancelacion_motivo end,
      updated_at = now()
    where id = s.id;
  else
    update public.tienda_orden_vendedores set estado_pago = 'reembolsado_parcial', updated_at = now() where id = s.id;
  end if;
  perform public.tienda_derivar_orden(s.orden_id);
  perform public.tienda_auditar('reembolso.registrado', 'tienda_reembolsos', rid::text, jsonb_build_object(
    'operacion', s.referencia, 'vendedor', s.vendedor_codigo, 'tipo', v_tipo, 'total', t_tot, 'venta_neta', t_net, 'itbis', t_itb,
    'aporte_ajustado', t_apo, 'aporte_ya_liquidado', liq_conf is not null, 'unidades', unidades, 'excepcional', exc));
  return rid;
end; $function$;
revoke all on function public.tienda_reembolsar_nucleo(uuid, jsonb, text, text, date, boolean) from public, anon, authenticated;

create or replace function public.tienda_reembolsar(p_operacion uuid, p_lineas jsonb, p_motivo text, p_referencia text default null,
  p_fecha date default null, p_excepcion text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  return public.tienda_reembolsar_nucleo(p_operacion, p_lineas, p_motivo, p_referencia, p_fecha, public.tienda_exigir_financiero('refund', p_excepcion));
end; $$;
revoke all on function public.tienda_reembolsar(uuid, jsonb, text, text, date, text) from public, anon;
grant execute on function public.tienda_reembolsar(uuid, jsonb, text, text, date, text) to authenticated;

-- 2) El colaborador registra el reembolso que ya hizo al comprador.
create or replace function public.tienda_portal_reembolsar(p_operacion uuid, p_lineas jsonb, p_motivo text, p_referencia text, p_fecha date default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := public.tienda_portal_exigir(); s public.tienda_orden_vendedores%rowtype; liq text; rid uuid; r public.tienda_reembolsos%rowtype;
begin
  select * into s from public.tienda_orden_vendedores where id = p_operacion and vendedor_id = v;
  if not found then raise exception 'La operación no existe o no es tuya.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 10 then raise exception 'Explica el motivo del reembolso (mínimo 10 caracteres).' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_referencia, ''))) < 3 then raise exception 'Indica cómo devolviste el dinero (transferencia, efectivo, referencia…).' using errcode = '22023'; end if;
  if s.estado_pago not in ('pagado', 'reembolsado_parcial') then raise exception 'Solo se registra un reembolso de una operación con el pago confirmado.' using errcode = '22023'; end if;
  -- O-14 revisada (2026-12-06): el colaborador reembolsa por UNIDADES completas (reparto exacto de ITBIS y aporte por línea).
  -- Un importe libre (p. ej. descuento por defecto) solo lo registra MCP930 con tienda_reembolsar.
  if jsonb_typeof(p_lineas) <> 'array' or exists (select 1 from jsonb_array_elements(p_lineas) e
       where jsonb_typeof(e) <> 'object' or e ? 'importe' or jsonb_typeof(e -> 'cantidad') is distinct from 'number') then
    raise exception 'Indica las unidades completas reembolsadas de cada artículo. Para devolver solo una parte del precio, escribe a MCP930.' using errcode = '22023';
  end if;
  -- Una liquidación con cobros o ajustes en curso la gestiona MCP930: mensaje claro para el colaborador.
  select lv.numero into liq from public.tienda_liquidacion_items i join public.tienda_liquidaciones_vendedor lv on lv.id = i.liquidacion_id
   where i.orden_vendedor_id = s.id and i.activo and lv.estado in ('preparada', 'devuelta', 'validada', 'conciliada_parcial')
     and (exists (select 1 from public.tienda_conciliaciones c where c.liquidacion_id = lv.id and c.estado in ('registrada', 'validada'))
          or exists (select 1 from public.tienda_regularizaciones g where g.liquidacion_id = lv.id and g.estado in ('propuesta', 'aprobada')));
  if found then
    raise exception 'Este pedido está en la liquidación %, que MCP930 está cobrando. Escribe a MCP930 para registrar el reembolso cuando la cierre.', liq using errcode = '23514';
  end if;
  rid := public.tienda_reembolsar_nucleo(p_operacion, p_lineas, p_motivo, null, p_fecha, false);
  update public.tienda_reembolsos set ejecutado_at = now(), ejecutado_por = auth.uid(), ejecutado_referencia = left(btrim(p_referencia), 300) where id = rid
    returning * into r;
  update public.tienda_orden_vendedores set colab_reembolso_solicitado_at = null where id = p_operacion;
  perform public.tienda_auditar('portal.reembolso_registrado', 'tienda_reembolsos', rid::text, jsonb_build_object(
    'operacion', s.referencia, 'total', r.total, 'aporte', r.aporte, 'aporte_ya_liquidado', r.aporte_ya_liquidado, 'referencia', left(btrim(p_referencia), 300)));
  return jsonb_build_object('id', rid, 'tipo', r.tipo, 'total', r.total, 'aporte', r.aporte,
    'efecto_aporte', case when r.aporte = 0 then 'sin_efecto' when r.aporte_ya_liquidado then 'credito_proxima_liquidacion' else 'reduce_aporte' end);
end; $$;
revoke all on function public.tienda_portal_reembolsar(uuid, jsonb, text, text, date) from public, anon;
grant execute on function public.tienda_portal_reembolsar(uuid, jsonb, text, text, date) to authenticated;

-- 3) Pedidos del portal: id de cada línea, lo ya reembolsado y el historial de reembolsos.
CREATE OR REPLACE FUNCTION public.tienda_portal_pedidos(p_desde date DEFAULT NULL::date, p_hasta date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v uuid := public.tienda_portal_exigir();
begin
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', s.id, 'referencia', s.referencia, 'pedido', o.numero, 'fecha', o.created_at, 'estado', s.estado, 'estado_pago', s.estado_pago,
      'subtotal', s.subtotal, 'descuento', s.descuento, 'venta_neta', s.venta_neta, 'itbis', s.itbis, 'total', s.total, 'aporte', s.aporte,
      'pago_confirmado_at', s.pago_confirmado_at, 'entregada_at', s.entregada_at, 'cancelada_at', s.cancelada_at,
      'colab_pago_declarado_at', s.colab_pago_declarado_at, 'colab_pago_referencia', s.colab_pago_referencia, 'colab_entrega_declarada_at', s.colab_entrega_declarada_at,
      'colab_cancelacion_solicitada_at', s.colab_cancelacion_solicitada_at, 'colab_reembolso_solicitado_at', s.colab_reembolso_solicitado_at, 'colab_nota', s.colab_nota,
      -- Datos mínimos del comprador para coordinar pago y entrega (sin observaciones de otros colaboradores ni importes ajenos).
      'comprador', jsonb_build_object('nombre', o.nombre, 'apellido', o.apellido, 'telefono', o.telefono, 'whatsapp', o.whatsapp, 'email', o.email),
      'liquidacion', (select jsonb_build_object('numero', lv.numero, 'estado', lv.estado) from public.tienda_liquidacion_items li join public.tienda_liquidaciones_vendedor lv on lv.id = li.liquidacion_id
                       where li.orden_vendedor_id = s.id and li.activo and lv.estado <> 'descartada' order by lv.preparada_at desc limit 1),
      'reembolsado', (select coalesce(sum(r.total), 0) from public.tienda_reembolsos r where r.orden_vendedor_id = s.id),
      'reembolsos', (select jsonb_agg(jsonb_build_object('fecha', r.fecha, 'total', r.total, 'aporte', r.aporte, 'aporte_ya_liquidado', r.aporte_ya_liquidado,
                       'motivo', r.motivo, 'referencia', coalesce(r.ejecutado_referencia, r.referencia), 'por_colaborador', r.created_by = auth.uid() or r.ejecutado_por = auth.uid())
                       order by r.created_at) from public.tienda_reembolsos r where r.orden_vendedor_id = s.id),
      'lineas', (select jsonb_agg(jsonb_build_object('id', l.id, 'cantidad_reembolsada', l.cantidad_reembolsada, 'reemb_total', l.reemb_total, 'nombre', l.nombre, 'sku', l.sku, 'talla', l.talla, 'color', l.color, 'cantidad', l.cantidad, 'precio_unitario', l.precio_unitario,
                   'descuento', l.descuento, 'itbis', l.itbis, 'total', l.total, 'aporte_pct', l.aporte_pct, 'aporte', l.aporte)) from public.tienda_orden_lineas l where l.orden_vendedor_id = s.id)
    ) order by o.created_at desc)
    from public.tienda_orden_vendedores s join public.tienda_ordenes o on o.id = s.orden_id
   where s.vendedor_id = v and (p_desde is null or o.created_at::date >= p_desde) and (p_hasta is null or o.created_at::date <= p_hasta)), '[]'::jsonb);
end; $function$;

-- 4) Liquidación: los créditos a favor del colaborador se descuentan automáticamente del aporte (FIFO, misma moneda).
create or replace function public.tienda_liquidacion_preparar(p_vendedor uuid, p_operaciones uuid[], p_desde date default null, p_hasta date default null,
  p_notas text default null, p_excepcion text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  exc boolean; vd public.tienda_vendedores%rowtype; ids uuid[]; n integer; x uuid; motivo text; ref text; ent timestamptz; mon text;
  liq uuid := gen_random_uuid(); bruto numeric(12,2) := 0; restante numeric(12,2); aplicado numeric(12,2) := 0; c record; q numeric(12,2);
begin
  exc := public.tienda_exigir_financiero('prepare', p_excepcion);
  select * into vd from public.tienda_vendedores where id = p_vendedor for update;   -- serializa las liquidaciones del vendedor
  if not found then raise exception 'El vendedor no existe.'; end if;
  select array_agg(distinct y order by y) into ids from unnest(coalesce(p_operaciones, '{}')) y;
  n := coalesce(array_length(ids, 1), 0);
  if n < 1 or n > 500 then raise exception 'Selecciona entre 1 y 500 operaciones.' using errcode = '22023'; end if;
  if p_desde is not null and p_hasta is not null and p_desde > p_hasta then raise exception 'El periodo no es válido.' using errcode = '22023'; end if;
  perform 1 from public.tienda_ordenes where id in (select orden_id from public.tienda_orden_vendedores where id = any(ids)) order by id for update;
  perform 1 from public.tienda_orden_vendedores where id = any(ids) order by id for update;
  foreach x in array ids loop
    motivo := public.tienda_op_no_liquidable(x, p_vendedor);
    select referencia, entregada_at into ref, ent from public.tienda_orden_vendedores where id = x;
    if motivo is not null then raise exception 'La operación % no es liquidable: %.', coalesce(ref, x::text), motivo using errcode = '23514'; end if;
    if (p_desde is not null and ent::date < p_desde) or (p_hasta is not null and ent::date > p_hasta) then
      raise exception 'La operación % se entregó fuera del periodo indicado.', ref using errcode = '23514';
    end if;
    bruto := bruto + public.tienda_op_exigible(x);
  end loop;
  insert into public.tienda_liquidaciones_vendedor (id, numero, vendedor_id, periodo_desde, periodo_hasta, aporte_bruto, ajustes_aplicados, aporte_neto, notas, excepcional_preparacion)
    values (liq, 'LIQ-' || vd.codigo || '-' || lpad(nextval('public.tienda_liquidacion_seq')::text, 6, '0'), p_vendedor, p_desde, p_hasta, bruto, 0, bruto,
            nullif(left(btrim(coalesce(p_notas, '')), 1000), ''), exc)
    returning moneda into mon;
  insert into public.tienda_liquidacion_items (liquidacion_id, orden_vendedor_id, aporte_exigible)
    select liq, y, public.tienda_op_exigible(y) from unnest(ids) y;
  -- Regla 2026-12-06: el aporte ya pagado de una venta reembolsada no se devuelve; se descuenta aquí del siguiente aporte.
  restante := bruto;
  for c in select a.id, public.tienda_ajuste_saldo(a.id) saldo from public.tienda_ajustes_vendedor a
            where a.vendedor_id = p_vendedor and a.tipo = 'credito_vendedor' and a.moneda = mon order by a.created_at, a.id for update of a loop
    exit when restante <= 0;
    continue when c.saldo <= 0;
    q := least(c.saldo, restante);
    insert into public.tienda_ajuste_aplicaciones (ajuste_id, liquidacion_id, importe) values (c.id, liq, q);
    restante := restante - q; aplicado := aplicado + q;
  end loop;
  if aplicado > 0 then
    update public.tienda_liquidaciones_vendedor set ajustes_aplicados = aplicado, aporte_neto = bruto - aplicado where id = liq;
  end if;
  perform public.tienda_auditar('liquidacion.preparada', 'tienda_liquidaciones_vendedor', liq::text, jsonb_build_object(
    'vendedor', vd.codigo, 'operaciones', n, 'bruto', bruto, 'creditos_descontados', aplicado, 'neto', bruto - aplicado, 'excepcional', exc));
  return liq;
end; $$;
revoke all on function public.tienda_liquidacion_preparar(uuid, uuid[], date, date, text, text) from public, anon;
grant execute on function public.tienda_liquidacion_preparar(uuid, uuid[], date, date, text, text) to authenticated;
