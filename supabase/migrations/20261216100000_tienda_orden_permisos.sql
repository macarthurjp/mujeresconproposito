-- Cierre técnico web (2026-12-04): observaciones finales de la auditoría integral. Depende de 20261205120000 (rc6_finanzas),
-- 20261206110000 (rc7_liquidaciones), 20261208100000 (rc81: tienda_permiso_explicito sin privilegios implícitos) y 20261215100000.
-- Sin cambios de fórmulas, estados ni reglas financieras: solo el ORDEN de las comprobaciones y la respuesta externa.
--
-- OBS-1: tienda_reembolsar_total, tienda_conciliacion_anular y tienda_regularizacion_resolver consultaban el objeto antes de
--   comprobar la autorización: una cuenta sin permiso distinguía «no existe» (400) de «sin permiso» (403). Ahora la autorización
--   va primero; cuando depende del objeto (quién registró/propuso, estado), «no existe» y «sin autorización sobre él» devuelven el
--   mismo 403 con el mismo mensaje.
-- OBS-2: tienda_regularizacion_resolver con un id inexistente lanzaba P0002 → HTTP 500 en PostgREST. Ahora 42501 controlado.
-- OBS-3: tienda_reembolso_estado (SECURITY DEFINER) consultaba reembolsos y justificantes para cualquier sesión (existencia de un
--   reembolso y de su evidencia). No la usa ningún cliente: solo tienda_orden_admin y tienda_reporte (SECURITY DEFINER, con sus
--   propios permisos). Se retira la ejecución directa a las sesiones; los llamadores internos no cambian.

create or replace function public.tienda_reembolsar_total(p_operacion uuid, p_motivo text, p_tratamiento text, p_referencia text DEFAULT NULL::text, p_fecha date DEFAULT NULL::date, p_excepcion text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare lineas jsonb;
begin
  perform public.tienda_exigir_financiero('refund', p_excepcion);   -- OBS-1: autorización antes de consultar la operación
  if p_tratamiento is null then raise exception 'Indica qué ocurre con el inventario (tratamiento).' using errcode = '22023'; end if;
  select jsonb_agg(jsonb_build_object('linea_id', l.id, 'cantidad', l.cantidad - l.cantidad_reembolsada,
           'tratamiento', case when p_tratamiento in ('devolucion_reponer', 'cancelacion_previa') and l.cantidad - l.cantidad_reembolsada = 0 then 'sin_devolucion' else p_tratamiento end)
           || case when l.cantidad - l.cantidad_reembolsada = 0 then jsonb_build_object('cantidad', null, 'importe', l.total - l.reemb_total) else '{}'::jsonb end)
    into lineas
    from public.tienda_orden_lineas l
   where l.orden_vendedor_id = p_operacion and (l.reemb_total < l.total or l.cantidad_reembolsada < l.cantidad);
  if lineas is null then raise exception 'Solo se reembolsan operaciones pagadas con importe pendiente de reembolsar.'; end if;
  return public.tienda_reembolsar(p_operacion, lineas, p_motivo, p_referencia, p_fecha, p_excepcion);
end; $function$;

create or replace function public.tienda_conciliacion_anular(p_conciliacion uuid, p_motivo text, p_excepcion text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.tienda_conciliaciones%rowtype; lv public.tienda_liquidaciones_vendedor%rowtype;
begin
  -- OBS-1: sin autorización financiera no se revela nada del cobro; la que depende del cobro responde igual que «no existe».
  if not (public.tienda_permiso_explicito('store_finance', 'prepare') or public.tienda_permiso_explicito('store_finance', 'settle')) then raise exception 'No tienes autorización sobre este registro o no existe.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indica el motivo de la anulación.' using errcode = '22023'; end if;
  select * into c from public.tienda_conciliaciones where id = p_conciliacion for update;
  if not found then raise exception 'No tienes autorización sobre este registro o no existe.' using errcode = '42501'; end if;
  if (c.estado = 'validada' or c.created_by is distinct from auth.uid()) and not public.tienda_permiso_explicito('store_finance', 'settle') then
    raise exception 'No tienes autorización sobre este registro o no existe.' using errcode = '42501';
  end if;
  if c.estado not in ('registrada', 'validada') then raise exception 'El cobro ya está %.', c.estado; end if;
  select * into lv from public.tienda_liquidaciones_vendedor where id = c.liquidacion_id for update;
  if lv.estado not in ('validada', 'conciliada_parcial') then
    raise exception 'La liquidación ya está cerrada: las diferencias se documentan con un ajuste, no anulando el cobro.';
  end if;
  update public.tienda_conciliaciones set estado = 'anulada', anulada_por = auth.uid(), anulada_at = now(), anulacion_motivo = left(btrim(p_motivo), 500) where id = c.id;
  perform public.tienda_liquidacion_actualizar_estado(lv.id);
  perform public.tienda_auditar('cobro.anulado', 'tienda_conciliaciones', c.id::text, jsonb_build_object('liquidacion', lv.numero, 'estado_anterior', c.estado, 'motivo', left(btrim(p_motivo), 300)));
end; $function$;

create or replace function public.tienda_regularizacion_resolver(p_regularizacion uuid, p_aprobar boolean, p_motivo text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.tienda_regularizaciones%rowtype; lv public.tienda_liquidaciones_vendedor%rowtype; s jsonb; limite numeric; aid uuid;
        c record; resto numeric(12,2); q numeric(12,2);
begin
  -- OBS-1/OBS-2: autorización antes de consultar; «no existe» y «sin autorización sobre ella» responden igual (403 controlado, no 500).
  if not (public.tienda_permiso_explicito('store_finance', 'prepare') or public.tienda_permiso_explicito('store_finance', 'settle')) then raise exception 'No tienes autorización sobre este registro o no existe.' using errcode = '42501'; end if;
  select * into r from public.tienda_regularizaciones where id = p_regularizacion for update;
  if not found then raise exception 'No tienes autorización sobre este registro o no existe.' using errcode = '42501'; end if;
  if not p_aprobar and r.propuesta_por = auth.uid() then
    -- Retirar la propia propuesta (anular) no es aprobarla.
    update public.tienda_regularizaciones set estado = 'anulada', resuelta_por = auth.uid(), resuelta_at = now(), resolucion_motivo = left(btrim(coalesce(p_motivo, 'Retirada')), 500)
     where id = r.id;
    perform public.tienda_auditar('regularizacion.anulada', 'tienda_regularizaciones', r.id::text, jsonb_build_object('motivo', left(btrim(coalesce(p_motivo, '')), 300)));
    return jsonb_build_object('estado', 'anulada');
  end if;
  if not public.tienda_permiso_explicito('store_finance', 'settle') then raise exception 'No tienes autorización sobre este registro o no existe.' using errcode = '42501'; end if;
  if r.propuesta_por = auth.uid() then raise exception 'Doble validación: quien propone una regularización no puede aprobarla.' using errcode = '42501'; end if;
  if r.estado <> 'propuesta' then raise exception 'La regularización ya está %.', r.estado; end if;
  select * into lv from public.tienda_liquidaciones_vendedor where id = r.liquidacion_id for update;
  if lv.estado not in ('validada', 'conciliada_parcial') then raise exception 'La liquidación % ya no admite regularizaciones.', lv.numero; end if;
  if not p_aprobar then
    if char_length(btrim(coalesce(p_motivo, ''))) < 10 then raise exception 'Indica el motivo del rechazo (mínimo 10 caracteres).' using errcode = '22023'; end if;
    update public.tienda_regularizaciones set estado = 'rechazada', resuelta_por = auth.uid(), resuelta_at = now(), resolucion_motivo = left(btrim(p_motivo), 500) where id = r.id;
    perform public.tienda_auditar('regularizacion.rechazada', 'tienda_regularizaciones', r.id::text, jsonb_build_object('liquidacion', lv.numero, 'motivo', left(btrim(p_motivo), 300)));
    return public.tienda_liquidacion_saldo(lv.id);
  end if;
  -- El crédito aplicado se justifica con el propio crédito registrado (reembolso o exceso anterior); el resto exige evidencia.
  if r.tipo <> 'credito_aplicado' and not exists (select 1 from public.tienda_justificantes where regularizacion_id = r.id) then
    raise exception 'La regularización no tiene justificante o evidencia: adjúntalo antes de aprobarla.' using errcode = '23514';
  end if;
  s := public.tienda_liquidacion_saldo(lv.id);   -- se recalcula: entre la propuesta y la aprobación pudo cambiar
  limite := case when r.tipo = 'diferencia' then (s ->> 'pendiente')::numeric
                 when r.tipo = 'credito_aplicado' then least((s ->> 'pendiente')::numeric, (s ->> 'credito_disponible')::numeric)
                 else (s ->> 'exceso_pendiente')::numeric end;
  if r.importe > limite then raise exception 'El importe ya no es regularizable (máximo % %): recházala y propón otra.', limite, lv.moneda using errcode = '23514'; end if;
  if r.tipo = 'credito_aplicado' then
    -- Se consumen los créditos del MISMO vendedor y moneda, del más antiguo al más reciente, solo por el importe aprobado.
    resto := r.importe;
    for c in select a.id, public.tienda_ajuste_saldo(a.id) saldo from public.tienda_ajustes_vendedor a
              where a.vendedor_id = r.vendedor_id and a.tipo = 'credito_vendedor' and a.moneda = lv.moneda order by a.created_at, a.id for update of a loop
      exit when resto <= 0;
      continue when c.saldo <= 0;
      q := least(c.saldo, resto);
      insert into public.tienda_ajuste_aplicaciones (ajuste_id, liquidacion_id, importe) values (c.id, lv.id, q);
      resto := resto - q;
    end loop;
    if resto > 0 then raise exception 'El vendedor ya no tiene crédito suficiente.' using errcode = '23514'; end if;
  end if;
  if r.tipo = 'exceso_credito' then
    insert into public.tienda_ajustes_vendedor (vendedor_id, regularizacion_id, liquidacion_origen_id, tipo, importe, motivo)
      values (r.vendedor_id, r.id, lv.id, 'credito_vendedor', r.importe, 'Exceso recibido en ' || lv.numero || ': ' || left(r.motivo, 300)) returning id into aid;
  end if;
  update public.tienda_regularizaciones set estado = 'aprobada', resuelta_por = auth.uid(), resuelta_at = now(),
         resolucion_motivo = nullif(left(btrim(coalesce(p_motivo, '')), 500), ''), ajuste_id = aid where id = r.id;
  perform public.tienda_liquidacion_actualizar_estado(lv.id);
  perform public.tienda_auditar('regularizacion.aprobada', 'tienda_regularizaciones', r.id::text, jsonb_build_object(
    'liquidacion', lv.numero, 'tipo', r.tipo, 'importe', r.importe, 'propuesta_por', r.propuesta_por, 'aprobada_por', auth.uid(), 'credito', aid));
  return public.tienda_liquidacion_saldo(lv.id);
end; $function$;

revoke all on function public.tienda_reembolso_estado(uuid) from public, anon, authenticated;
