-- Reversión de 20261231160000_tienda_excepcion_superadmin_finanzas (definiciones previas copiadas de la base).
begin;
CREATE OR REPLACE FUNCTION public.tienda_conc_inmutable()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare cambiables text[] := array['estado', 'anulada_por', 'anulada_at', 'anulacion_motivo', 'validada_por', 'validada_at', 'rechazada_por', 'rechazada_at', 'rechazo_motivo'];
begin
  if (to_jsonb(new) - cambiables) <> (to_jsonb(old) - cambiables)
     or not ((old.estado = 'registrada' and new.estado in ('validada', 'rechazada', 'anulada')) or (old.estado = 'validada' and new.estado = 'anulada')) then
    raise exception 'Un cobro no se modifica: se valida, se rechaza o se anula (con motivo) y se registra otro.' using errcode = '42501';
  end if;
  return new;
end; $function$;

CREATE OR REPLACE FUNCTION public.tienda_reg_inmutable()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare cambiables text[] := array['estado', 'resuelta_por', 'resuelta_at', 'resolucion_motivo', 'ajuste_id'];
begin
  if (to_jsonb(new) - cambiables) <> (to_jsonb(old) - cambiables) or old.estado <> 'propuesta' or new.estado = 'propuesta' then
    raise exception 'Una regularización no se modifica: se aprueba, se rechaza o se anula y, si procede, se propone otra.' using errcode = '42501';
  end if;
  return new;
end; $function$;

CREATE OR REPLACE FUNCTION public.admin_permiso_financiero_vigente(p_user uuid, p_key text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- RC8.1: sin excepción por superadministración (ni a favor ni en contra): solo cuenta lo concedido explícitamente.
  select p_user is not null and public.admin_es_permiso_financiero(p_key)
     and exists (select 1 from public.user_roles where user_id = p_user and not is_revoked)
     and (p_key in ('store_finance.receipts', 'store_finance.export') or not public.admin_user_is_view_only(p_user))
     and coalesce((select allowed from public.admin_user_permission_overrides where user_id = p_user and permission_key = p_key),
                  exists (select 1 from public.admin_role_assignments a join public.admin_role_permissions p on p.role_id = a.role_id
                           where a.user_id = p_user and p.permission_key = p_key));
$function$;

CREATE OR REPLACE FUNCTION public.tienda_liq_exigir_otra_persona(lv tienda_liquidaciones_vendedor)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or auth.uid() = lv.preparada_por or auth.uid() = lv.reenviada_por then
    raise exception 'Doble validación (DEC-2): quien preparó la liquidación % no puede validarla ni cerrarla, aunque tenga ambos permisos o sea superadministrador.', lv.numero
      using errcode = '42501';
  end if;
end; $function$;

CREATE OR REPLACE FUNCTION public.tienda_cobro_validar(p_cobro uuid, p_aprobar boolean, p_motivo text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.tienda_conciliaciones%rowtype; lv public.tienda_liquidaciones_vendedor%rowtype;
begin
  perform public.tienda_exigir_financiero('settle');
  select * into c from public.tienda_conciliaciones where id = p_cobro for update;
  if not found then raise exception 'El cobro no existe.' using errcode = 'P0002'; end if;
  select * into lv from public.tienda_liquidaciones_vendedor where id = c.liquidacion_id for update;
  if c.created_by = auth.uid() then raise exception 'Doble validación: quien registró el cobro no puede validarlo.' using errcode = '42501'; end if;
  if lv.estado not in ('validada', 'conciliada_parcial') then raise exception 'La liquidación % no admite cambios en sus cobros (está %).', lv.numero, lv.estado; end if;
  if c.estado <> 'registrada' then raise exception 'El cobro ya está %.', c.estado; end if;
  if p_aprobar then
    if not exists (select 1 from public.tienda_justificantes where conciliacion_id = c.id) then
      raise exception 'El cobro no tiene justificante: adjúntalo antes de validarlo.' using errcode = '23514';
    end if;
    update public.tienda_conciliaciones set estado = 'validada', validada_por = auth.uid(), validada_at = now() where id = c.id;
  else
    if char_length(btrim(coalesce(p_motivo, ''))) < 10 then raise exception 'Indica el motivo del rechazo (mínimo 10 caracteres).' using errcode = '22023'; end if;
    update public.tienda_conciliaciones set estado = 'rechazada', rechazada_por = auth.uid(), rechazada_at = now(), rechazo_motivo = left(btrim(p_motivo), 500) where id = c.id;
  end if;
  perform public.tienda_liquidacion_actualizar_estado(lv.id);
  perform public.tienda_auditar(case when p_aprobar then 'cobro.validado' else 'cobro.rechazado' end, 'tienda_conciliaciones', c.id::text,
    jsonb_build_object('liquidacion', lv.numero, 'equivalente_dop', c.equivalente_dop, 'registrado_por', c.created_by, 'motivo', left(btrim(coalesce(p_motivo, '')), 300)));
  return public.tienda_liquidacion_saldo(lv.id);
end; $function$;

CREATE OR REPLACE FUNCTION public.tienda_regularizacion_resolver(p_regularizacion uuid, p_aprobar boolean, p_motivo text DEFAULT NULL::text)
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

CREATE OR REPLACE FUNCTION public.tienda_eventos_operacion_nueva()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end; $function$;

CREATE OR REPLACE FUNCTION public.tienda_eventos_reembolso()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

CREATE OR REPLACE FUNCTION public.tienda_eventos_operacion()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end; $function$;

drop trigger if exists tienda_liq_excepcion_superadmin on public.tienda_liquidaciones_vendedor;
drop trigger if exists tienda_conc_excepcion_superadmin on public.tienda_conciliaciones;
drop trigger if exists tienda_reg_excepcion_superadmin on public.tienda_regularizaciones;
drop function if exists public.tienda_marcar_excepcion_superadmin();
-- Si alguna fila usó la excepción, las restricciones originales fallarían: se conservan las columnas en ese caso.
alter table public.tienda_liquidaciones_vendedor drop constraint if exists tienda_liq_dos_personas;
alter table public.tienda_liquidaciones_vendedor add constraint tienda_liq_dos_personas check (excepcion_superadmin or (((validada_por is null) or ((validada_por <> preparada_por) and (validada_por is distinct from reenviada_por))) and ((estado <> 'confirmada') or (not doble_validacion) or ((confirmada_por <> preparada_por) and (confirmada_por is distinct from reenviada_por) and (validada_por is not null)))));
CREATE OR REPLACE FUNCTION public.tienda_mis_permisos_financieros()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'superadministrador', public.is_super_admin(),
    'explicitos', coalesce((select jsonb_agg(c.action_key order by c.action_key) from public.admin_permission_catalog c
                             where c.module_key = 'store_finance' and public.tienda_permiso_explicito('store_finance', c.action_key)), '[]'::jsonb),
    'confirmar_pagos', public.has_admin_module_permission('store_orders', 'confirm_payment'),
    'excepcion_superadministrador', false);
$function$;

drop function if exists public.tienda_excepcion_superadmin(uuid);
drop table if exists public.tienda_finanzas_excepcion;
drop function if exists public.tienda_fmt_dinero(numeric, text);
commit;
