-- Reembolsos sin intervención de MCP930 (decisión de la propietaria, 2026-12-13).
-- · Liquidación abierta sin cobros ni regularizaciones: se recalcula sola (mismo estado, importe menor; si queda en 0 se descarta sola).
-- · Liquidación abierta con cobros o regularizaciones: el aporte reembolsado pasa a crédito y se descuenta en la próxima liquidación.
-- · El colaborador ya no recibe «escribe a MCP930»: su reembolso siempre se registra.
-- La inmutabilidad de liquidaciones y partidas se mantiene; la única excepción es este recálculo, marcado por la función de
-- reembolso para una liquidación concreta y solo para bajar importes. Rollback: supabase/rollbacks/tienda_reembolso_sin_intervencion.down.sql

CREATE OR REPLACE FUNCTION public.tienda_liq_inmutable()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if old.estado in ('confirmada', 'descartada') then
    raise exception 'La liquidación % está %: no se modifica (corrige con un ajuste).', old.numero, old.estado using errcode = '42501';
  end if;
  -- 2026-12-13: un reembolso del colaborador recalcula sola la liquidación abierta SIN cobros (decisión de la propietaria).
  -- Solo la función de reembolso activa esta marca, solo para esta liquidación y solo para bajar importes.
  if coalesce(current_setting('mcp930.recalculo_liquidacion', true), '') = old.id::text and old.estado = new.estado
     and new.aporte_bruto <= old.aporte_bruto and new.aporte_neto = new.aporte_bruto - new.ajustes_aplicados and new.ajustes_aplicados >= 0
     and new.numero = old.numero and new.vendedor_id = old.vendedor_id and new.preparada_por is not distinct from old.preparada_por then
    return new;
  end if;
  if new.numero <> old.numero or new.vendedor_id <> old.vendedor_id or new.aporte_bruto <> old.aporte_bruto
     or new.periodo_desde is distinct from old.periodo_desde or new.periodo_hasta is distinct from old.periodo_hasta
     or new.preparada_at <> old.preparada_at or new.preparada_por is distinct from old.preparada_por
     or new.doble_validacion is distinct from old.doble_validacion then
    raise exception 'Los datos de una liquidación no se modifican.' using errcode = '42501';
  end if;
  if (new.ajustes_aplicados <> old.ajustes_aplicados or new.aporte_neto <> old.aporte_neto) and old.estado <> 'preparada' then
    raise exception 'Los importes de una liquidación no se modifican después de prepararla.' using errcode = '42501';
  end if;
  if not ((old.estado = new.estado)
       or (old.estado = 'preparada' and new.estado in ('validada', 'devuelta', 'descartada'))
       or (old.estado = 'devuelta' and new.estado in ('preparada', 'descartada'))
       or (old.estado = 'validada' and new.estado in ('conciliada_parcial', 'devuelta', 'descartada', 'confirmada'))
       or (old.estado = 'conciliada_parcial' and new.estado in ('validada', 'confirmada'))) then
    raise exception 'Transición no permitida: % → %.', old.estado, new.estado using errcode = '42501';
  end if;
  return new;
end; $function$;

CREATE OR REPLACE FUNCTION public.tienda_validar_partida()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v uuid; motivo text;
begin
  if tg_op = 'UPDATE' then
    if coalesce(current_setting('mcp930.recalculo_liquidacion', true), '') = old.liquidacion_id::text and old.activo and new.activo
       and new.liquidacion_id = old.liquidacion_id and new.orden_vendedor_id = old.orden_vendedor_id
       and new.aporte_exigible <= old.aporte_exigible and new.aporte_exigible = public.tienda_op_exigible(new.orden_vendedor_id) then
      return new;
    end if;
    -- Venta reembolsada por completo: su partida sale de la liquidación (sin aporte que cobrar).
    if coalesce(current_setting('mcp930.recalculo_liquidacion', true), '') = old.liquidacion_id::text and old.activo and not new.activo
       and new.aporte_exigible = old.aporte_exigible and public.tienda_op_exigible(new.orden_vendedor_id) = 0 then
      return new;
    end if;
    if new.liquidacion_id <> old.liquidacion_id or new.orden_vendedor_id <> old.orden_vendedor_id or new.aporte_exigible <> old.aporte_exigible
       or (new.activo and not old.activo) then
      raise exception 'Las partidas de una liquidación no se modifican.' using errcode = '42501';
    end if;
    if old.activo and not new.activo and (select estado from public.tienda_liquidaciones_vendedor where id = new.liquidacion_id) <> 'descartada' then
      raise exception 'Solo se liberan partidas de liquidaciones descartadas.' using errcode = '42501';
    end if;
    return new;
  end if;
  select vendedor_id into v from public.tienda_liquidaciones_vendedor where id = new.liquidacion_id;
  motivo := public.tienda_op_no_liquidable(new.orden_vendedor_id, v);
  if motivo is not null then raise exception 'Operación no liquidable: %.', motivo using errcode = '23514'; end if;
  if new.aporte_exigible <> public.tienda_op_exigible(new.orden_vendedor_id) then
    raise exception 'El importe de la partida no coincide con el aporte exigible.' using errcode = '23514';
  end if;
  return new;
end; $function$;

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
  modo text; nb numeric(12,2); ap numeric(12,2); sobra numeric(12,2); a record; antes jsonb;
begin
  exc := coalesce(p_exc, false);   -- el permiso lo comprueba quien llama (personal de MCP930 o colaborador dueño de la operación)
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indica el motivo del reembolso (mínimo 5 caracteres).' using errcode = '22023'; end if;
  if p_fecha is not null and p_fecha > current_date then raise exception 'La fecha del reembolso no puede ser futura.' using errcode = '22023'; end if;
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) < 1 then raise exception 'Indica al menos una línea a reembolsar.' using errcode = '22023'; end if;
  s := public.tienda_bloquear_operacion(p_operacion);
  if s.estado_pago not in ('pagado', 'reembolsado_parcial') then raise exception 'Solo se reembolsan operaciones pagadas con importe pendiente de reembolsar.'; end if;
  -- 2026-12-13 (decisión de la propietaria): un reembolso nunca necesita intervención de MCP930.
  -- · Liquidación abierta SIN cobros ni regularizaciones → se recalcula sola (mismo estado, importe menor).
  -- · Liquidación abierta CON cobros o regularizaciones → el aporte reembolsado pasa a crédito para la próxima liquidación.
  select lv.id, lv.numero into liq_viva, liq_prep from public.tienda_liquidacion_items i join public.tienda_liquidaciones_vendedor lv on lv.id = i.liquidacion_id
   where i.orden_vendedor_id = s.id and i.activo and lv.estado in ('preparada', 'devuelta', 'validada', 'conciliada_parcial') for update of lv;
  if found then
    modo := case when exists (select 1 from public.tienda_conciliaciones where liquidacion_id = liq_viva and estado in ('registrada', 'validada'))
                   or exists (select 1 from public.tienda_regularizaciones where liquidacion_id = liq_viva and estado in ('propuesta', 'aprobada'))
                 then 'credito' else 'recalcular' end;
  end if;
  select i.liquidacion_id into liq_conf from public.tienda_liquidacion_items i join public.tienda_liquidaciones_vendedor lv on lv.id = i.liquidacion_id
   where i.orden_vendedor_id = s.id and i.activo and lv.estado = 'confirmada';
  -- RC5: operación legado liquidada con el sistema anterior → también cuenta como ya liquidada.
  if liq_conf is null and exists (select 1 from public.tienda_liquidacion_ordenes lo where lo.orden_id = s.orden_id) then
    select liquidacion_id into liq_conf from public.tienda_liquidacion_ordenes where orden_id = s.orden_id;
  end if;
  -- Liquidación con cobros en curso: su aporte ya se está cobrando → el reembolso genera crédito (como si estuviera cerrada).
  if liq_conf is null and modo = 'credito' then liq_conf := liq_viva; end if;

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
  if modo = 'recalcular' then
    select to_jsonb(lv) - 'notas' into antes from public.tienda_liquidaciones_vendedor lv where id = liq_viva;
    perform set_config('mcp930.recalculo_liquidacion', liq_viva::text, true);
    if public.tienda_op_exigible(s.id) = 0 then
      update public.tienda_liquidacion_items set activo = false where liquidacion_id = liq_viva and orden_vendedor_id = s.id and activo;
    else
      update public.tienda_liquidacion_items set aporte_exigible = public.tienda_op_exigible(s.id)
       where liquidacion_id = liq_viva and orden_vendedor_id = s.id and activo;
    end if;
    select coalesce(sum(aporte_exigible), 0) into nb from public.tienda_liquidacion_items where liquidacion_id = liq_viva and activo;
    -- Créditos ya descontados en esta liquidación que ahora superan el aporte: se liberan (los más recientes primero) y vuelven a quedar disponibles.
    select coalesce(sum(importe), 0) into ap from public.tienda_ajuste_aplicaciones where liquidacion_id = liq_viva and activo;
    sobra := ap - nb;
    for a in select * from public.tienda_ajuste_aplicaciones where liquidacion_id = liq_viva and activo order by created_at desc, id desc loop
      exit when sobra <= 0;
      update public.tienda_ajuste_aplicaciones set activo = false where id = a.id;
      if a.importe > sobra then
        insert into public.tienda_ajuste_aplicaciones (ajuste_id, liquidacion_id, importe) values (a.ajuste_id, liq_viva, a.importe - sobra);
      end if;
      sobra := sobra - a.importe;
    end loop;
    select coalesce(sum(importe), 0) into ap from public.tienda_ajuste_aplicaciones where liquidacion_id = liq_viva and activo;
    if nb = 0 then
      -- Todas sus ventas se reembolsaron: la liquidación ya no tiene nada que cobrar y se descarta sola.
      update public.tienda_liquidaciones_vendedor set estado = 'descartada', descartada_at = now(), descartada_por = auth.uid(),
             descarte_motivo = 'Descartada automáticamente: todas sus ventas se reembolsaron (último reembolso en ' || s.referencia || ').'
       where id = liq_viva;
      update public.tienda_liquidacion_items set activo = false where liquidacion_id = liq_viva and activo;
      update public.tienda_ajuste_aplicaciones set activo = false where liquidacion_id = liq_viva and activo;
    else
      update public.tienda_liquidaciones_vendedor set aporte_bruto = nb, ajustes_aplicados = ap, aporte_neto = nb - ap where id = liq_viva;
    end if;
    perform set_config('mcp930.recalculo_liquidacion', '', true);
    perform public.tienda_auditar(case when nb = 0 then 'liquidacion.descartada_por_reembolso' else 'liquidacion.recalculada' end,
      'tienda_liquidaciones_vendedor', liq_viva::text, jsonb_build_object('numero', liq_prep, 'causa', 'reembolso', 'operacion', s.referencia,
      'aporte_bruto_antes', antes ->> 'aporte_bruto', 'aporte_bruto_despues', nb, 'creditos_despues', ap, 'neto_despues', greatest(nb - ap, 0)));
  end if;
  perform public.tienda_derivar_orden(s.orden_id);
  perform public.tienda_auditar('reembolso.registrado', 'tienda_reembolsos', rid::text, jsonb_build_object(
    'operacion', s.referencia, 'vendedor', s.vendedor_codigo, 'tipo', v_tipo, 'total', t_tot, 'venta_neta', t_net, 'itbis', t_itb,
    'aporte_ajustado', t_apo, 'aporte_ya_liquidado', liq_conf is not null, 'unidades', unidades, 'excepcional', exc,
    'liquidacion', liq_prep, 'efecto_liquidacion', modo));
  return rid;
end; $function$;

CREATE OR REPLACE FUNCTION public.tienda_portal_reembolsar(p_operacion uuid, p_lineas jsonb, p_motivo text, p_referencia text, p_fecha date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v uuid := public.tienda_portal_exigir(); s public.tienda_orden_vendedores%rowtype; rid uuid; r public.tienda_reembolsos%rowtype;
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
  -- 2026-12-13: sin bloqueo. Si la venta está en una liquidación abierta, el núcleo la recalcula o genera crédito.
  rid := public.tienda_reembolsar_nucleo(p_operacion, p_lineas, p_motivo, null, p_fecha, false);
  update public.tienda_reembolsos set ejecutado_at = now(), ejecutado_por = auth.uid(), ejecutado_referencia = left(btrim(p_referencia), 300) where id = rid
    returning * into r;
  update public.tienda_orden_vendedores set colab_reembolso_solicitado_at = null where id = p_operacion;
  perform public.tienda_auditar('portal.reembolso_registrado', 'tienda_reembolsos', rid::text, jsonb_build_object(
    'operacion', s.referencia, 'total', r.total, 'aporte', r.aporte, 'aporte_ya_liquidado', r.aporte_ya_liquidado, 'referencia', left(btrim(p_referencia), 300)));
  return jsonb_build_object('id', rid, 'tipo', r.tipo, 'total', r.total, 'aporte', r.aporte,
    'efecto_aporte', case when r.aporte = 0 then 'sin_efecto' when r.aporte_ya_liquidado then 'credito_proxima_liquidacion' else 'reduce_aporte' end);
end; $function$;
