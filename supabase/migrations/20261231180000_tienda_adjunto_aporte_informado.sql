-- Tienda Solidaria · el correo «Aporte informado» a MCP930 lleva adjunto el justificante que subió el colaborador (2026-12-13).
-- Regla de la propietaria: solo hay adjunto cuando se adjuntó un archivo en el momento de la acción.
-- Rollback: supabase/rollbacks/tienda_adjunto_aporte_informado.down.sql

create or replace function public.tienda_portal_aporte_declarar(p_liquidacion uuid, p_importe numeric, p_fecha date, p_referencia text, p_ruta text, p_nombre text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid := public.tienda_portal_exigir(); lv record; d uuid;
begin
  select * into lv from public.tienda_liquidaciones_vendedor where id = p_liquidacion and vendedor_id = v;
  if not found then raise exception 'La liquidación no existe o no es tuya.' using errcode = '42501'; end if;
  if lv.estado not in ('validada', 'conciliada_parcial') then raise exception 'Esta liquidación no admite pagos ahora (%).', lv.estado using errcode = '22023'; end if;
  if not (p_importe > 0) then raise exception 'Indica el importe pagado.' using errcode = '22023'; end if;
  if p_ruta !~ ('^aportes/' || v::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|jpeg|png|webp)$') then
    raise exception 'Justificante no válido: súbelo desde Mi Tienda Solidaria.' using errcode = '42501';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'tienda-justificantes' and name = p_ruta) then raise exception 'No se encontró el archivo del justificante.' using errcode = '22023'; end if;
  insert into public.tienda_aportes_declarados (liquidacion_id, vendedor_id, importe, fecha, referencia, storage_path, nombre_archivo, created_by)
  values (p_liquidacion, v, round(p_importe, 2), coalesce(p_fecha, current_date), nullif(btrim(coalesce(p_referencia, '')), ''), p_ruta, left(coalesce(p_nombre, 'justificante'), 200), auth.uid())
  returning id into d;
  perform public.tienda_auditar('portal.aporte_informado', 'tienda_liquidaciones_vendedor', p_liquidacion::text, jsonb_build_object('declaracion', d, 'importe', p_importe));
  perform public.tienda_aviso_emitir('aporte_pendiente', 'Aporte informado · ' || lv.numero,
    (select nombre_comercial from public.tienda_vendedores where id = v) || ' informa un pago de aporte con justificante. Regístralo como cobro (doble validación).',
    'aporte-decl:' || d, v, false);
  -- 2026-12-13 (pruebas build 9): el justificante que el colaborador sube en esta misma acción va adjunto al correo a MCP930
  -- (solo a los correos del equipo; el aviso interno no cambia). Lo descarga send-store-notifications del bucket privado.
  update public.tienda_notificaciones
     set datos = coalesce(datos, '{}'::jsonb) || jsonb_build_object('adjunto', jsonb_build_object('ruta', p_ruta, 'nombre', left(coalesce(p_nombre, 'justificante'), 200)))
   where tipo = 'equipo' and evento = 'aporte_pendiente' and clave like 'eq:%:aporte_pendiente:aporte-decl:' || d::text;
  return d;
end; $$;
grant execute on function public.tienda_portal_aporte_declarar(uuid, numeric, date, text, text, text) to authenticated;
