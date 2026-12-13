-- Tienda Solidaria · resultados de las pruebas de la build 9 (2026-12-13).
-- 1. tienda_vendedor_perfil_revisar: además del aviso en la app, envía un CORREO al colaborador cuando MCP930 aprueba o
--    rechaza sus cambios de perfil (por la cola existente tienda_notificaciones, tipo «vendedor», genérico).
-- 2. tienda_portal_reembolsar: el colaborador puede devolver una PARTE del precio (línea con «importe»), no solo unidades
--    completas. MCP930 ya no reembolsa compras de colaboradores (solo la tienda). El núcleo ya admitía importes y liquidaciones abiertas.
-- Rollback: supabase/rollbacks/tienda_pruebas_build9.down.sql

create or replace function public.tienda_vendedor_perfil_revisar(p_vendedor uuid, p_aprobar boolean, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare r record; c jsonb; clave text; titulo text; cuerpo text;
begin
  if not public.has_admin_module_permission('store_vendors', 'manage') then raise exception 'No tienes permiso para gestionar colaboradores.' using errcode = '42501'; end if;
  select * into r from public.tienda_vendedores where id = p_vendedor for update;
  if not found or r.perfil_pendiente is null then raise exception 'No hay cambios de perfil pendientes.' using errcode = '22023'; end if;
  c := r.perfil_pendiente;
  if p_aprobar then
    update public.tienda_vendedores set
      nombre_legal = case when c ? 'nombre_legal' then nullif(btrim(c ->> 'nombre_legal'), '') else nombre_legal end,
      pais = case when c ? 'pais' then nullif(c ->> 'pais', '') else pais end,
      instrucciones_pago = case when c ? 'instrucciones_pago' then nullif(btrim(c ->> 'instrucciones_pago'), '') else instrucciones_pago end,
      datos_bancarios = case when c ? 'datos_bancarios' then nullif(btrim(c ->> 'datos_bancarios'), '') else datos_bancarios end,
      perfil_pendiente = null, perfil_pendiente_at = null, perfil_revision_motivo = null, updated_at = now(), updated_by = auth.uid()
    where id = p_vendedor;
  else
    if char_length(btrim(coalesce(p_motivo, ''))) < 10 then raise exception 'Explica el motivo del rechazo (mínimo 10 caracteres).' using errcode = '22023'; end if;
    update public.tienda_vendedores set perfil_pendiente = null, perfil_pendiente_at = null, perfil_revision_motivo = btrim(p_motivo) where id = p_vendedor;
  end if;
  perform public.tienda_auditar(case when p_aprobar then 'perfil.aprobado' else 'perfil.rechazado' end, 'tienda_vendedores', p_vendedor::text,
    jsonb_build_object('campos', (select jsonb_agg(x) from jsonb_object_keys(c) x), 'motivo', p_motivo));
  clave := 'perfil:' || p_vendedor || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint;
  titulo := case when p_aprobar then 'Cambios de perfil aprobados' else 'Cambios de perfil rechazados' end;
  cuerpo := case when p_aprobar
    then 'MCP930 revisó y aprobó los cambios de tu perfil de colaborador. Ya están aplicados en Mi Tienda.'
    else 'MCP930 revisó los cambios de tu perfil de colaborador y no los aplicó. Motivo: ' || rtrim(btrim(p_motivo), '.') || '. Puedes corregirlos y enviarlos de nuevo desde Mi Tienda › Perfil.' end;
  perform public.tienda_aviso_colaborador(p_vendedor, 'acuerdo_modificado', titulo,
    case when p_aprobar then 'MCP930 aprobó tus datos de perfil.' else 'Motivo: ' || btrim(p_motivo) end, clave);
  -- 2026-12-13 (pruebas build 9): además, un correo al colaborador con el resultado de la revisión.
  perform public.tienda_aviso_correo_colaborador(p_vendedor, 'perfil_revisado', titulo, cuerpo, clave);
end; $$;
grant execute on function public.tienda_vendedor_perfil_revisar(uuid, boolean, text) to authenticated;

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
  -- 2026-12-13 (pruebas build 9): solo la tienda reembolsa. Cada línea lleva unidades completas O un importe (parte del precio);
  -- el núcleo valida el máximo pendiente, exige unidades para reponer inventario y reparte ITBIS y aporte en proporción.
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 or exists (select 1 from jsonb_array_elements(p_lineas) e
       where jsonb_typeof(e) <> 'object'
          or (e ? 'cantidad' and jsonb_typeof(e -> 'cantidad') <> 'number')
          or (e ? 'importe' and jsonb_typeof(e -> 'importe') <> 'number')
          or ((e ? 'cantidad') = (e ? 'importe'))) then
    raise exception 'Indica, para cada artículo, las unidades reembolsadas o el importe devuelto.' using errcode = '22023';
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

revoke all on function public.tienda_portal_reembolsar(uuid, jsonb, text, text, date) from public, anon;
grant execute on function public.tienda_portal_reembolsar(uuid, jsonb, text, text, date) to authenticated;
