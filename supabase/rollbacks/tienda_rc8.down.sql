-- ROLLBACK de RC8 → RC7 de la Tienda Solidaria (migración 20261207100000).
-- GENERADO por supabase/scripts/generar_rollback_rc8.py: no editar a mano (regenerar y comprobar con --comprobar).
-- Restaura el ESQUEMA de RC7. Probado en local (supabase/scripts/recuperacion_rc8_docker.sh). NO ejecutado nunca en producción.
--
-- Guarda: aborta si existe cualquier dato que RC7 no puede representar: ajustes «credito_aplicado», claves financieras en roles
-- o excepciones (RC7 solo las admitía como autorización financiera), o moneda distinta de DOP (configuración, liquidaciones,
-- ajustes). En ese caso NO hay rollback destructivo: se corrige hacia delante o se restaura el respaldo previo a RC8.
-- Límites documentados: (1) las autorizaciones financieras de RC7 que RC8 convirtió en excepciones quedan revocadas (constan en
-- el historial con el motivo «Convertida en permiso granular central (RC8-02)»); se vuelven a pedir con el circuito de RC7.
-- (2) Las solicitudes pendientes que RC8 canceló no se reabren. (3) Las plantillas eliminadas se vuelven a crear con el texto
-- literal de RC7 (las que RC8 convirtió en roles normales siguen siendo roles normales). El historial de permisos SE CONSERVA.
begin;

do $$
declare n bigint;
begin
  if to_regprocedure('public.tienda_monedas_resumen()') is null then raise exception 'RC8 no está aplicada en esta base.'; end if;
  select (select count(*) from public.tienda_regularizaciones where tipo = 'credito_aplicado')
       + (select count(*) from public.admin_role_permissions where public.admin_es_permiso_financiero(permission_key))
       + (select count(*) from public.admin_user_permission_overrides where allowed and public.admin_es_permiso_financiero(permission_key))
       + (select count(*) from public.tienda_config where moneda <> 'DOP')
       + (select count(*) from public.tienda_liquidaciones_vendedor where moneda <> 'DOP')
       + (select count(*) from public.tienda_ajustes_vendedor where moneda <> 'DOP')
    into n;
  if n > 0 then
    raise exception 'Hay % registros propios de RC8 que RC7 no puede representar: no hay rollback destructivo; corrige hacia delante o restaura el respaldo previo a RC8.', n;
  end if;
end $$;

-- Disparadores de RC8.
drop trigger if exists tienda_config_moneda_guardia on public.tienda_config;
drop trigger if exists tienda_liq_moneda on public.tienda_liquidaciones_vendedor;
drop trigger if exists tienda_partida_moneda on public.tienda_liquidacion_items;
drop trigger if exists tienda_ajuste_moneda on public.tienda_ajustes_vendedor;
drop trigger if exists admin_guardia_fin_rol_permiso on public.admin_role_permissions;
drop trigger if exists admin_guardia_fin_asignacion on public.admin_role_assignments;
drop trigger if exists admin_guardia_fin_excepcion on public.admin_user_permission_overrides;

-- Moneda única: restricciones y columnas de RC8 (el historial de importes no cambia: RC8 no convirtió nada).
alter table public.tienda_config drop constraint if exists tienda_config_moneda_unica;
alter table public.tienda_liquidaciones_vendedor drop column if exists moneda;
alter table public.tienda_ajustes_vendedor drop column if exists moneda;

-- Tipos de regularización de RC7 (sin «credito_aplicado»: comprobado arriba).
alter table public.tienda_regularizaciones drop constraint if exists tienda_reg_tipo_rc8;
alter table public.tienda_regularizaciones add constraint tienda_regularizaciones_tipo_check check (tipo in ('diferencia', 'exceso_devolucion', 'exceso_credito'));

-- Funciones nuevas de RC8.
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_guardia_fin_asignacion' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_guardia_fin_excepcion' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_guardia_fin_rol_permiso' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_permisos_financieros_resumen' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_ajuste_moneda' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_config_moneda_guardia' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_liq_moneda' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_moneda_pendientes' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_monedas_resumen' loop execute format('drop function %s cascade', r.f); end loop; end $$;
do $$ declare r record; begin for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'tienda_partida_moneda' loop execute format('drop function %s cascade', r.f); end loop; end $$;

-- Funciones sustituidas o eliminadas por RC8: última definición literal anterior a RC8.

-- public.admin_guardar_excepciones (de 20261206100000_tienda_rc7_permisos.sql)
create or replace function public.admin_guardar_excepciones(p_user_id uuid, p_overrides jsonb, p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare item record;
begin
  if not public.is_super_admin() then raise exception 'Solo Super Admin puede cambiar excepciones.' using errcode='42501'; end if;
  if p_user_id=auth.uid() then raise exception 'No puedes cambiar tus propios permisos.' using errcode='42501'; end if;
  if exists(select 1 from public.user_roles where user_id=p_user_id and is_super_admin and not is_revoked) then raise exception 'Las cuentas Super Admin conservan sus permisos protegidos.' using errcode='42501'; end if;
  if not exists(select 1 from public.admin_role_assignments where user_id=p_user_id) then raise exception 'Asigna un rol antes de configurar excepciones.'; end if;
  if jsonb_typeof(coalesce(p_overrides,'{}'::jsonb)) <> 'object' then raise exception 'Formato de excepciones inválido.'; end if;
  perform set_config('mcp930.origen', 'rpc:admin_guardar_excepciones', true);
  perform set_config('mcp930.motivo', left(btrim(coalesce(p_motivo, '')), 500), true);
  delete from public.admin_user_permission_overrides where user_id=p_user_id;
  for item in select key,value from jsonb_each(coalesce(p_overrides,'{}'::jsonb)) loop
    if not exists(select 1 from public.admin_permission_catalog where permission_key=item.key) or jsonb_typeof(item.value)<>'boolean' then raise exception 'Excepción de permiso inválida.'; end if;
    if public.admin_es_permiso_financiero(item.key) then
      raise exception 'El permiso «%» es financiero: no admite excepciones individuales.', item.key using errcode='42501';
    end if;
    if (item.value)::text::boolean and public.admin_user_is_view_only(p_user_id)
       and exists(select 1 from public.admin_permission_catalog where permission_key=item.key and action_key<>'view') then
      raise exception 'Esta persona tiene un rol de solo lectura: no se le pueden permitir acciones de modificar.' using errcode='42501';
    end if;
    insert into public.admin_user_permission_overrides(user_id,permission_key,allowed,updated_by) values(p_user_id,item.key,(item.value)::text::boolean,auth.uid());
  end loop;
end;
$$;
revoke all on function public.admin_guardar_excepciones(uuid, jsonb, text) from public, anon;
grant execute on function public.admin_guardar_excepciones(uuid, jsonb, text) to authenticated;

-- public.admin_guardar_permisos_rol (de 20261206100000_tienda_rc7_permisos.sql)
create or replace function public.admin_guardar_permisos_rol(p_role_id uuid, p_permisos text[], p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare fin text;
begin
  if not public.is_super_admin() then raise exception 'Solo Super Admin puede administrar roles.' using errcode='42501'; end if;
  if not exists(select 1 from public.admin_roles where id=p_role_id) then raise exception 'No se encontró el rol.'; end if;
  if exists(select 1 from public.admin_roles where id=p_role_id and es_plantilla) then raise exception 'Las plantillas de perfil no se modifican: crea un rol a partir de la plantilla.' using errcode='42501'; end if;
  if exists(select 1 from unnest(coalesce(p_permisos,'{}')) x where not exists(select 1 from public.admin_permission_catalog c where c.permission_key=x)) then raise exception 'La lista contiene permisos desconocidos.'; end if;
  select x into fin from unnest(coalesce(p_permisos,'{}')) x where public.admin_es_permiso_financiero(x) limit 1;
  if fin is not null then
    raise exception 'El permiso «%» es financiero: se concede con una autorización financiera aprobada por otra persona, no en el rol.', fin using errcode='42501';
  end if;
  if exists(select 1 from public.admin_roles where id=p_role_id and view_only)
     and exists(select 1 from unnest(coalesce(p_permisos,'{}')) x join public.admin_permission_catalog c on c.permission_key=x where c.action_key<>'view') then
    raise exception 'Este rol es de solo lectura: solo admite permisos de visualizar.' using errcode='42501';
  end if;
  perform set_config('mcp930.origen', 'rpc:admin_guardar_permisos_rol', true);
  perform set_config('mcp930.motivo', left(btrim(coalesce(p_motivo, '')), 500), true);
  delete from public.admin_role_permissions where role_id=p_role_id and permission_key <> all(coalesce(p_permisos,'{}'));
  insert into public.admin_role_permissions(role_id,permission_key) select distinct p_role_id, x from unnest(coalesce(p_permisos,'{}')) x on conflict do nothing;
  update public.admin_roles set updated_at=now() where id=p_role_id;
end;
$$;
revoke all on function public.admin_guardar_permisos_rol(uuid, text[], text) from public, anon;
grant execute on function public.admin_guardar_permisos_rol(uuid, text[], text) to authenticated;

-- public.admin_permiso_financiero_vigente (de 20261206100000_tienda_rc7_permisos.sql)
create or replace function public.admin_permiso_financiero_vigente(p_user uuid, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user is not null and public.admin_es_permiso_financiero(p_key)
     and exists (select 1 from public.user_roles where user_id = p_user and not is_revoked)
     and exists (select 1 from public.admin_permisos_financieros where user_id = p_user and permission_key = p_key and revocado_at is null)
     -- Un rol de solo lectura no habilita acciones financieras de modificación (sí la consulta de justificantes y la exportación).
     and (p_key in ('store_finance.receipts', 'store_finance.export') or not public.admin_user_is_view_only(p_user));
$$;
revoke all on function public.admin_permiso_financiero_vigente(uuid, text) from public, anon, authenticated;

-- public.tienda_conciliacion_registrar (de 20261206110000_tienda_rc7_liquidaciones.sql)
create or replace function public.tienda_conciliacion_registrar(p_liquidacion uuid, p_datos jsonb, p_excepcion text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  lv public.tienda_liquidaciones_vendedor%rowtype; cid uuid; k text; v_metodo text; v_refb text;
  v_moneda text; v_cmon text; v_bruto numeric(14,2); v_com numeric(14,2); v_neto numeric(14,2); v_tc numeric(18,6); v_ref numeric(18,6); v_fecha date;
  campos text[] := array['fecha', 'metodo', 'referencia_bancaria', 'moneda', 'importe_bruto', 'comision', 'comision_moneda', 'importe_neto',
                         'tipo_cambio', 'tipo_cambio_referencia', 'observaciones'];
begin
  if not (public.has_admin_module_permission('store_finance', 'prepare') or public.has_admin_module_permission('store_finance', 'settle')) then
    perform public.tienda_exigir_financiero('prepare');
  end if;
  if jsonb_typeof(p_datos) <> 'object' then raise exception 'Datos del cobro no válidos.' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_datos) loop
    if not (k = any(campos)) then raise exception 'Campo no admitido: %.', k using errcode = '22023'; end if;
  end loop;
  select * into lv from public.tienda_liquidaciones_vendedor where id = p_liquidacion for update;
  if not found then raise exception 'La liquidación no existe.'; end if;
  if lv.estado = 'preparada' then raise exception 'La liquidación % aún no está validada: los cobros se registran después de la validación.', lv.numero using errcode = '23514'; end if;
  if lv.estado not in ('validada', 'conciliada_parcial') then raise exception 'La liquidación % está % y no admite cobros.', lv.numero, lv.estado; end if;
  v_fecha := (p_datos ->> 'fecha')::date;
  if v_fecha is null or v_fecha > current_date then raise exception 'Indica la fecha de recepción (no futura).' using errcode = '22023'; end if;
  v_metodo := coalesce(nullif(p_datos ->> 'metodo', ''), 'transferencia');
  v_refb := nullif(left(btrim(coalesce(p_datos ->> 'referencia_bancaria', '')), 200), '');
  if v_refb is not null and exists (select 1 from public.tienda_conciliaciones where upper(btrim(referencia_bancaria)) = upper(v_refb) and estado in ('registrada', 'validada')) then
    raise exception 'La referencia bancaria % ya está registrada en otro cobro.', v_refb using errcode = '23505';
  end if;
  v_moneda := upper(btrim(coalesce(p_datos ->> 'moneda', 'DOP')));
  v_cmon := upper(btrim(coalesce(nullif(p_datos ->> 'comision_moneda', ''), v_moneda)));
  v_bruto := (p_datos ->> 'importe_bruto')::numeric;
  v_com := coalesce(nullif(p_datos ->> 'comision', '')::numeric, 0);
  v_tc := case when v_moneda = 'DOP' then 1 else (p_datos ->> 'tipo_cambio')::numeric end;
  v_ref := nullif(p_datos ->> 'tipo_cambio_referencia', '')::numeric;
  if v_bruto is null or v_bruto <= 0 or v_bruto <> round(v_bruto, 2) then raise exception 'Importe bruto no válido.' using errcode = '22023'; end if;
  if v_com < 0 or v_com <> round(v_com, 2) then raise exception 'Comisión no válida.' using errcode = '22023'; end if;
  if v_tc is null or v_tc <= 0 then raise exception 'Indica el tipo de cambio efectivo (DOP por 1 %).', v_moneda using errcode = '22023'; end if;
  if v_moneda = 'DOP' and nullif(p_datos ->> 'tipo_cambio', '') is not null and (p_datos ->> 'tipo_cambio')::numeric <> 1 then
    raise exception 'En DOP el tipo de cambio es 1.' using errcode = '22023';
  end if;
  v_neto := coalesce(nullif(p_datos ->> 'importe_neto', '')::numeric, case when v_cmon = v_moneda then v_bruto - v_com end);
  if v_neto is null or v_neto <= 0 then raise exception 'Indica el importe neto recibido.' using errcode = '22023'; end if;
  insert into public.tienda_conciliaciones (liquidacion_id, fecha, metodo, referencia_bancaria, moneda, importe_bruto, comision, comision_moneda, importe_neto,
      tipo_cambio, tipo_cambio_referencia, equivalente_dop, equivalente_neto_dop, comision_dop, diferencia_cambio_dop, observaciones, excepcional)
    values (p_liquidacion, v_fecha, v_metodo, v_refb, v_moneda, v_bruto, v_com, v_cmon, v_neto, v_tc, v_ref, round(v_bruto * v_tc, 2), round(v_neto * v_tc, 2),
      case when v_cmon = v_moneda then round(v_com * v_tc, 2) when v_cmon = 'DOP' then v_com end,
      case when v_ref is not null then round(v_bruto * (v_tc - v_ref), 2) end,
      nullif(left(btrim(coalesce(p_datos ->> 'observaciones', '')), 1000), ''), false)
    returning id into cid;
  perform public.tienda_auditar('cobro.registrado', 'tienda_conciliaciones', cid::text, jsonb_build_object(
    'liquidacion', lv.numero, 'moneda', v_moneda, 'bruto', v_bruto, 'comision', v_com, 'comision_moneda', v_cmon, 'neto', v_neto,
    'tipo_cambio', v_tc, 'equivalente_dop', round(v_bruto * v_tc, 2), 'referencia', v_refb));
  return cid;
end; $$;
revoke all on function public.tienda_conciliacion_registrar(uuid, jsonb, text) from public, anon;
grant execute on function public.tienda_conciliacion_registrar(uuid, jsonb, text) to authenticated;

-- public.tienda_liquidacion_confirmar (de 20261206110000_tienda_rc7_liquidaciones.sql)
create or replace function public.tienda_liquidacion_confirmar(p_liquidacion uuid, p_fecha date default null, p_excepcion text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare lv public.tienda_liquidaciones_vendedor%rowtype; s jsonb;
begin
  perform public.tienda_exigir_financiero('settle');
  select * into lv from public.tienda_liquidaciones_vendedor where id = p_liquidacion for update;
  if not found then raise exception 'La liquidación no existe.'; end if;
  if lv.estado = 'confirmada' then raise exception 'La liquidación % ya está cerrada.', lv.numero using errcode = '23505'; end if;
  perform public.tienda_liq_exigir_otra_persona(lv);
  if lv.estado = 'preparada' then raise exception 'La liquidación % está pendiente de validación: primero debe validarla otra persona.', lv.numero using errcode = '23514'; end if;
  if lv.estado not in ('validada', 'conciliada_parcial') then raise exception 'La liquidación % está % y no se puede cerrar.', lv.numero, lv.estado; end if;
  if coalesce(p_fecha, current_date) > current_date then raise exception 'La fecha de cierre no puede ser futura.' using errcode = '22023'; end if;
  s := public.tienda_liquidacion_saldo(lv.id);
  if (s ->> 'cobros_pendientes')::int > 0 then raise exception 'Hay cobros pendientes de validar en %.', lv.numero using errcode = '23514'; end if;
  if (s ->> 'regularizaciones_pendientes')::int > 0 then raise exception 'Hay una regularización pendiente de aprobar en %.', lv.numero using errcode = '23514'; end if;
  if (s ->> 'pendiente')::numeric > 0 then
    raise exception 'La liquidación % tiene un saldo pendiente de % DOP: registra el cobro o una regularización autorizada.', lv.numero, s ->> 'pendiente' using errcode = '23514';
  end if;
  if (s ->> 'exceso_pendiente')::numeric > 0 then
    raise exception 'Se recibió un exceso de % DOP sin tratar en %: registra su devolución o su crédito a favor del vendedor.', s ->> 'exceso_pendiente', lv.numero using errcode = '23514';
  end if;
  if lv.aporte_neto > 0 and not exists (select 1 from public.tienda_conciliaciones c join public.tienda_justificantes j on j.conciliacion_id = c.id
                                         where c.liquidacion_id = lv.id and c.estado = 'validada')
     and not exists (select 1 from public.tienda_regularizaciones r join public.tienda_justificantes j on j.regularizacion_id = r.id
                      where r.liquidacion_id = lv.id and r.estado = 'aprobada') then
    raise exception 'Para cerrar, debe constar al menos un cobro validado (o una regularización aprobada) con justificante.' using errcode = '23514';
  end if;
  update public.tienda_liquidaciones_vendedor set estado = 'confirmada', confirmada_por = auth.uid(), confirmada_at = now(),
         fecha_confirmacion = coalesce(p_fecha, current_date), excepcional_confirmacion = false where id = lv.id;
  perform public.tienda_auditar('liquidacion.confirmada', 'tienda_liquidaciones_vendedor', lv.id::text, jsonb_build_object(
    'numero', lv.numero, 'neto', lv.aporte_neto, 'recibido_dop', s ->> 'validado', 'regularizado', s ->> 'regularizado',
    'exceso', s ->> 'exceso', 'preparada_por', lv.preparada_por, 'validada_por', lv.validada_por, 'confirmada_por', auth.uid()));
end; $$;
revoke all on function public.tienda_liquidacion_confirmar(uuid, date, text) from public, anon;
grant execute on function public.tienda_liquidacion_confirmar(uuid, date, text) to authenticated;

-- public.tienda_liquidacion_preparar (de 20261205120000_tienda_rc6_finanzas.sql)
create or replace function public.tienda_liquidacion_preparar(p_vendedor uuid, p_operaciones uuid[], p_desde date default null, p_hasta date default null,
                                                              p_notas text default null, p_excepcion text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  exc boolean; vd public.tienda_vendedores%rowtype; ids uuid[]; n integer; x uuid; motivo text; ref text; ent timestamptz;
  liq uuid := gen_random_uuid(); bruto numeric(12,2) := 0; restante numeric(12,2); aplicado numeric(12,2) := 0; a record; q numeric(12,2);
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
            nullif(left(btrim(coalesce(p_notas, '')), 1000), ''), exc);
  insert into public.tienda_liquidacion_items (liquidacion_id, orden_vendedor_id, aporte_exigible)
    select liq, y, public.tienda_op_exigible(y) from unnest(ids) y;
  -- Compensación de créditos del MISMO vendedor, del más antiguo al más reciente, hasta agotar el bruto.
  restante := bruto;
  for a in select aj.id, aj.importe - coalesce((select sum(ap.importe) from public.tienda_ajuste_aplicaciones ap where ap.ajuste_id = aj.id and ap.activo), 0) as saldo
             from public.tienda_ajustes_vendedor aj
            where aj.vendedor_id = p_vendedor and aj.tipo = 'credito_vendedor'
            order by aj.created_at, aj.id for update of aj loop
    exit when restante <= 0;
    continue when a.saldo <= 0;
    q := least(a.saldo, restante);
    insert into public.tienda_ajuste_aplicaciones (ajuste_id, liquidacion_id, importe) values (a.id, liq, q);
    restante := restante - q; aplicado := aplicado + q;
  end loop;
  update public.tienda_liquidaciones_vendedor set ajustes_aplicados = aplicado, aporte_neto = bruto - aplicado where id = liq;
  perform public.tienda_auditar('liquidacion.preparada', 'tienda_liquidaciones_vendedor', liq::text, jsonb_build_object(
    'vendedor', vd.codigo, 'operaciones', n, 'bruto', bruto, 'ajustes_aplicados', aplicado, 'neto', bruto - aplicado, 'excepcional', exc));
  return liq;
end; $$;
revoke all on function public.tienda_liquidacion_preparar(uuid, uuid[], date, date, text, text) from public, anon;
grant execute on function public.tienda_liquidacion_preparar(uuid, uuid[], date, date, text, text) to authenticated;

-- public.tienda_liquidacion_saldo (de 20261206110000_tienda_rc7_liquidaciones.sql)
create or replace function public.tienda_liquidacion_saldo(p_liquidacion uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare lv public.tienda_liquidaciones_vendedor%rowtype; validado numeric(12,2); en_validacion numeric(12,2); reg_dif numeric(12,2);
        exc_tratado numeric(12,2); exceso numeric(12,2); pendiente numeric(12,2); n_reg_prop integer; n_cobros_pend integer;
begin
  select * into lv from public.tienda_liquidaciones_vendedor where id = p_liquidacion;
  if not found then return null; end if;
  validado := public.tienda_liquidacion_recibido(p_liquidacion);
  select coalesce(sum(equivalente_dop), 0), count(*) into en_validacion, n_cobros_pend
    from public.tienda_conciliaciones where liquidacion_id = p_liquidacion and estado = 'registrada' and lv.doble_validacion;
  select coalesce(sum(importe) filter (where tipo = 'diferencia' and estado = 'aprobada'), 0),
         coalesce(sum(importe) filter (where tipo <> 'diferencia' and estado = 'aprobada'), 0),
         count(*) filter (where estado = 'propuesta')
    into reg_dif, exc_tratado, n_reg_prop from public.tienda_regularizaciones where liquidacion_id = p_liquidacion;
  pendiente := greatest(lv.aporte_neto - validado - reg_dif, 0);
  exceso := greatest(validado - lv.aporte_neto, 0);
  return jsonb_build_object(
    'esperado', lv.aporte_neto, 'validado', validado, 'en_validacion', en_validacion, 'cobros_pendientes', n_cobros_pend,
    'regularizado', reg_dif, 'pendiente', pendiente, 'exceso', exceso, 'exceso_tratado', exc_tratado,
    'exceso_pendiente', greatest(exceso - exc_tratado, 0), 'regularizaciones_pendientes', n_reg_prop,
    'comisiones_dop', (select coalesce(sum(comision_dop), 0) from public.tienda_conciliaciones where liquidacion_id = p_liquidacion and estado = 'validada'),
    'diferencias_cambio_dop', (select coalesce(sum(diferencia_cambio_dop), 0) from public.tienda_conciliaciones where liquidacion_id = p_liquidacion and estado = 'validada'),
    'elegible_cierre', lv.estado in ('validada', 'conciliada_parcial') and pendiente = 0 and greatest(exceso - exc_tratado, 0) = 0
                       and n_cobros_pend = 0 and n_reg_prop = 0);
end; $$;
revoke all on function public.tienda_liquidacion_saldo(uuid) from public, anon, authenticated;

-- public.tienda_notif_liquidacion (de 20261206120000_tienda_rc7_notificaciones.sql)
create or replace function public.tienda_notif_liquidacion(p_liq uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('liquidacion', lv.numero, 'vendedor', v.nombre_comercial, 'vendedor_codigo', v.codigo, 'estado', lv.estado,
    'aporte_bruto', lv.aporte_bruto, 'ajustes_aplicados', lv.ajustes_aplicados, 'aporte_neto', lv.aporte_neto,
    'operaciones', (select coalesce(jsonb_agg(jsonb_build_object('referencia', s.referencia, 'aporte', i.aporte_exigible) order by s.referencia), '[]'::jsonb)
                      from public.tienda_liquidacion_items i join public.tienda_orden_vendedores s on s.id = i.orden_vendedor_id where i.liquidacion_id = lv.id and i.activo),
    'saldo', public.tienda_liquidacion_saldo(lv.id), 'instrucciones', 'Entrega el aporte solidario según lo acordado con Mujeres con Propósito.')
  from public.tienda_liquidaciones_vendedor lv join public.tienda_vendedores v on v.id = lv.vendedor_id where lv.id = p_liq;
$$;
revoke all on function public.tienda_notif_liquidacion(uuid) from public, anon, authenticated;

-- public.tienda_regularizacion_proponer (de 20261206110000_tienda_rc7_liquidaciones.sql)
create or replace function public.tienda_regularizacion_proponer(p_liquidacion uuid, p_tipo text, p_importe numeric, p_motivo text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare lv public.tienda_liquidaciones_vendedor%rowtype; s jsonb; rid uuid; limite numeric;
begin
  if not (public.has_admin_module_permission('store_finance', 'prepare') or public.has_admin_module_permission('store_finance', 'settle')) then
    perform public.tienda_exigir_financiero('prepare');
  end if;
  if p_tipo not in ('diferencia', 'exceso_devolucion', 'exceso_credito') then raise exception 'Tipo de regularización no válido.' using errcode = '22023'; end if;
  if p_importe is null or p_importe <= 0 or p_importe <> round(p_importe, 2) then raise exception 'Importe no válido.' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 15 then raise exception 'Justifica la regularización (mínimo 15 caracteres).' using errcode = '22023'; end if;
  select * into lv from public.tienda_liquidaciones_vendedor where id = p_liquidacion for update;
  if not found then raise exception 'La liquidación no existe.'; end if;
  if lv.estado not in ('validada', 'conciliada_parcial') then raise exception 'La liquidación % no admite regularizaciones (está %).', lv.numero, lv.estado; end if;
  if exists (select 1 from public.tienda_regularizaciones where liquidacion_id = lv.id and estado = 'propuesta') then
    raise exception 'Ya hay una regularización pendiente de aprobar en %.', lv.numero using errcode = '23505';
  end if;
  s := public.tienda_liquidacion_saldo(lv.id);
  limite := case when p_tipo = 'diferencia' then (s ->> 'pendiente')::numeric else (s ->> 'exceso_pendiente')::numeric end;
  if p_importe > limite then
    raise exception 'El importe (%) supera lo regularizable (% DOP %).', p_importe, limite,
      case when p_tipo = 'diferencia' then 'pendiente' else 'de exceso sin tratar' end using errcode = '23514';
  end if;
  insert into public.tienda_regularizaciones (liquidacion_id, vendedor_id, tipo, importe, motivo) values (lv.id, lv.vendedor_id, p_tipo, p_importe, left(btrim(p_motivo), 1000))
    returning id into rid;
  perform public.tienda_auditar('regularizacion.propuesta', 'tienda_regularizaciones', rid::text,
    jsonb_build_object('liquidacion', lv.numero, 'tipo', p_tipo, 'importe', p_importe, 'motivo', left(btrim(p_motivo), 300)));
  return rid;
end; $$;
revoke all on function public.tienda_regularizacion_proponer(uuid, text, numeric, text) from public, anon;
grant execute on function public.tienda_regularizacion_proponer(uuid, text, numeric, text) to authenticated;

-- public.tienda_regularizacion_resolver (de 20261206110000_tienda_rc7_liquidaciones.sql)
create or replace function public.tienda_regularizacion_resolver(p_regularizacion uuid, p_aprobar boolean, p_motivo text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.tienda_regularizaciones%rowtype; lv public.tienda_liquidaciones_vendedor%rowtype; s jsonb; limite numeric; aid uuid;
begin
  select * into r from public.tienda_regularizaciones where id = p_regularizacion for update;
  if not found then raise exception 'La regularización no existe.' using errcode = 'P0002'; end if;
  if not p_aprobar and r.propuesta_por = auth.uid() then
    -- Retirar la propia propuesta (anular) no es aprobarla.
    update public.tienda_regularizaciones set estado = 'anulada', resuelta_por = auth.uid(), resuelta_at = now(), resolucion_motivo = left(btrim(coalesce(p_motivo, 'Retirada')), 500)
     where id = r.id;
    perform public.tienda_auditar('regularizacion.anulada', 'tienda_regularizaciones', r.id::text, jsonb_build_object('motivo', left(btrim(coalesce(p_motivo, '')), 300)));
    return jsonb_build_object('estado', 'anulada');
  end if;
  perform public.tienda_exigir_financiero('settle');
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
  if not exists (select 1 from public.tienda_justificantes where regularizacion_id = r.id) then
    raise exception 'La regularización no tiene justificante o evidencia: adjúntalo antes de aprobarla.' using errcode = '23514';
  end if;
  s := public.tienda_liquidacion_saldo(lv.id);   -- se recalcula: entre la propuesta y la aprobación pudo cambiar
  limite := case when r.tipo = 'diferencia' then (s ->> 'pendiente')::numeric else (s ->> 'exceso_pendiente')::numeric end;
  if r.importe > limite then raise exception 'El importe ya no es regularizable (máximo % DOP): recházala y propón otra.', limite using errcode = '23514'; end if;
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
end; $$;
revoke all on function public.tienda_regularizacion_resolver(uuid, boolean, text) from public, anon;
grant execute on function public.tienda_regularizacion_resolver(uuid, boolean, text) to authenticated;

-- public.tienda_validar_aplicacion (de 20261205120000_tienda_rc6_finanzas.sql)
create or replace function public.tienda_validar_aplicacion() returns trigger
language plpgsql security definer set search_path = '' as $$
declare aj public.tienda_ajustes_vendedor%rowtype; v uuid; usado numeric;
begin
  if tg_op = 'UPDATE' then
    if new.ajuste_id <> old.ajuste_id or new.liquidacion_id <> old.liquidacion_id or new.importe <> old.importe or (new.activo and not old.activo) then
      raise exception 'Las compensaciones no se modifican.' using errcode = '42501';
    end if;
    return new;
  end if;
  select * into aj from public.tienda_ajustes_vendedor where id = new.ajuste_id for update;
  select vendedor_id into v from public.tienda_liquidaciones_vendedor where id = new.liquidacion_id;
  if aj.tipo <> 'credito_vendedor' then raise exception 'Solo se compensan créditos a favor del vendedor.' using errcode = '23514'; end if;
  if aj.vendedor_id is distinct from v then raise exception 'No se compensan ajustes entre vendedores diferentes.' using errcode = '23514'; end if;
  select coalesce(sum(importe), 0) into usado from public.tienda_ajuste_aplicaciones where ajuste_id = new.ajuste_id and activo;
  if usado + new.importe > aj.importe then raise exception 'El ajuste no tiene saldo suficiente.' using errcode = '23514'; end if;
  return new;
end; $$;
revoke all on function public.tienda_validar_aplicacion() from public, anon, authenticated;

-- public.admin_fin_solicitar (de 20261206100000_tienda_rc7_permisos.sql)
create or replace function public.admin_fin_solicitar(p_email text, p_permisos text[], p_motivo text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare target uuid; k text; creadas jsonb := '[]'::jsonb; omitidas jsonb := '[]'::jsonb; sid uuid;
begin
  if not public.is_super_admin() then raise exception 'Solo un superadministrador puede solicitar autorizaciones financieras.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 10 then raise exception 'Indica el motivo de la solicitud (mínimo 10 caracteres).' using errcode = '22023'; end if;
  if coalesce(cardinality(p_permisos), 0) = 0 then raise exception 'Selecciona al menos un permiso financiero.' using errcode = '22023'; end if;
  select id into target from auth.users where lower(email) = lower(btrim(coalesce(p_email, '')));
  if target is null or not exists (select 1 from public.user_roles where user_id = target and not is_revoked) then
    raise exception 'La cuenta no existe o no tiene acceso autorizado al panel.' using errcode = '22023';
  end if;
  perform set_config('mcp930.origen', 'rpc:admin_fin_solicitar', true);
  perform set_config('mcp930.motivo', left(btrim(p_motivo), 500), true);
  foreach k in array (select array_agg(distinct x) from unnest(p_permisos) x) loop
    if not public.admin_es_permiso_financiero(k) then raise exception '«%» no es un permiso financiero.', k using errcode = '22023'; end if;
    if exists (select 1 from public.admin_permisos_financieros where user_id = target and permission_key = k and revocado_at is null) then
      omitidas := omitidas || jsonb_build_object('permiso', k, 'motivo', 'ya concedido');
    elsif exists (select 1 from public.admin_permiso_solicitudes where beneficiario = target and permission_key = k and estado = 'pendiente') then
      omitidas := omitidas || jsonb_build_object('permiso', k, 'motivo', 'ya hay una solicitud pendiente');
    else
      insert into public.admin_permiso_solicitudes (beneficiario, permission_key, motivo, solicitante) values (target, k, left(btrim(p_motivo), 500), auth.uid()) returning id into sid;
      creadas := creadas || jsonb_build_object('permiso', k, 'solicitud', sid);
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'creadas', creadas, 'omitidas', omitidas);
end; $$;
revoke all on function public.admin_fin_solicitar(text, text[], text) from public, anon;
grant execute on function public.admin_fin_solicitar(text, text[], text) to authenticated;

-- public.admin_fin_resolver (de 20261206100000_tienda_rc7_permisos.sql)
create or replace function public.admin_fin_resolver(p_solicitud uuid, p_aprobar boolean, p_motivo text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.admin_permiso_solicitudes%rowtype; me uuid := auth.uid(); reciproca boolean; reciente boolean;
begin
  if not public.is_super_admin() then raise exception 'Solo un superadministrador puede resolver autorizaciones financieras.' using errcode = '42501'; end if;
  select * into s from public.admin_permiso_solicitudes where id = p_solicitud for update;
  if not found then raise exception 'La solicitud no existe.' using errcode = 'P0002'; end if;
  perform set_config('mcp930.origen', 'rpc:admin_fin_resolver', true);
  perform set_config('mcp930.motivo', left(btrim(coalesce(p_motivo, '')), 500), true);
  if me = s.beneficiario or me = s.solicitante then
    perform public.admin_historial('intento.autoaprobacion', 'rechazado', s.beneficiario, null, null, to_jsonb(array[s.permission_key]), me,
      jsonb_build_object('solicitud', s.id, 'motivo_rechazo', case when me = s.beneficiario then 'es el beneficiario' else 'es quien la solicitó' end));
    return jsonb_build_object('ok', false, 'error', 'No puedes resolver esta solicitud: debe hacerlo otra persona distinta de quien la pidió y de quien recibe el permiso. El intento queda registrado.');
  end if;
  if s.estado <> 'pendiente' then return jsonb_build_object('ok', false, 'error', 'La solicitud ya está resuelta (' || s.estado || ').'); end if;
  if not p_aprobar then
    if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indica el motivo del rechazo.' using errcode = '22023'; end if;
    update public.admin_permiso_solicitudes set estado = 'rechazada', resuelta_por = me, resuelta_at = now(), resolucion_motivo = left(btrim(p_motivo), 500) where id = s.id;
    return jsonb_build_object('ok', true, 'estado', 'rechazada');
  end if;
  if not exists (select 1 from public.user_roles where user_id = s.beneficiario and not is_revoked) then
    return jsonb_build_object('ok', false, 'error', 'La cuenta beneficiaria ya no tiene acceso autorizado.');
  end if;
  -- Señales para la revisión del propietario (no bloquean: con dos superadministradores el procedimiento sería imposible).
  reciproca := exists (select 1 from public.admin_permiso_solicitudes x where x.estado = 'aprobada' and x.beneficiario = me and x.resuelta_por = s.beneficiario);
  reciente := exists (select 1 from public.admin_permisos_historial h where h.evento = 'superadmin.concedido' and h.afectado = me and h.created_at > now() - interval '30 days');
  update public.admin_permiso_solicitudes set estado = 'aprobada', resuelta_por = me, resuelta_at = now(), resolucion_motivo = nullif(left(btrim(coalesce(p_motivo, '')), 500), '') where id = s.id;
  insert into public.admin_permisos_financieros (user_id, permission_key, solicitud_id) values (s.beneficiario, s.permission_key, s.id);
  if reciproca or reciente then
    perform public.admin_historial('alerta.aprobacion', 'aplicado', s.beneficiario, null, null, to_jsonb(array[s.permission_key]), me,
      jsonb_build_object('solicitud', s.id, 'aprobacion_reciproca', reciproca, 'aprobador_superadmin_reciente', reciente));
  end if;
  return jsonb_build_object('ok', true, 'estado', 'aprobada', 'alertas', jsonb_build_object('reciproca', reciproca, 'aprobador_reciente', reciente));
end; $$;
revoke all on function public.admin_fin_resolver(uuid, boolean, text) from public, anon;
grant execute on function public.admin_fin_resolver(uuid, boolean, text) to authenticated;

-- public.admin_fin_cancelar (de 20261206100000_tienda_rc7_permisos.sql)
create or replace function public.admin_fin_cancelar(p_solicitud uuid, p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.admin_permiso_solicitudes%rowtype;
begin
  select * into s from public.admin_permiso_solicitudes where id = p_solicitud for update;
  if not found then raise exception 'La solicitud no existe.' using errcode = 'P0002'; end if;
  if not (public.is_super_admin() or s.solicitante = auth.uid() or s.beneficiario = auth.uid()) then raise exception 'No puedes cancelar esta solicitud.' using errcode = '42501'; end if;
  if s.estado <> 'pendiente' then raise exception 'La solicitud ya está resuelta.'; end if;
  perform set_config('mcp930.origen', 'rpc:admin_fin_cancelar', true);
  update public.admin_permiso_solicitudes set estado = 'cancelada', resuelta_por = auth.uid(), resuelta_at = now(),
         resolucion_motivo = nullif(left(btrim(coalesce(p_motivo, '')), 500), '') where id = s.id;
end; $$;
revoke all on function public.admin_fin_cancelar(uuid, text) from public, anon;
grant execute on function public.admin_fin_cancelar(uuid, text) to authenticated;

-- public.admin_fin_revocar (de 20261206100000_tienda_rc7_permisos.sql)
create or replace function public.admin_fin_revocar(p_user uuid, p_permiso text, p_motivo text)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not (public.is_super_admin() or p_user = auth.uid()) then raise exception 'Solo un superadministrador (o la propia persona) puede revocar.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indica el motivo de la revocación.' using errcode = '22023'; end if;
  perform set_config('mcp930.origen', 'rpc:admin_fin_revocar', true);
  perform set_config('mcp930.motivo', left(btrim(p_motivo), 500), true);
  update public.admin_permisos_financieros set revocado_at = now(), revocado_por = auth.uid(), revocacion_motivo = left(btrim(p_motivo), 500)
   where user_id = p_user and revocado_at is null and (p_permiso is null or permission_key = p_permiso);
  get diagnostics n = row_count;
  return n;
end; $$;
revoke all on function public.admin_fin_revocar(uuid, text, text) from public, anon;
grant execute on function public.admin_fin_revocar(uuid, text, text) to authenticated;

-- public.admin_fin_estado (de 20261206100000_tienda_rc7_permisos.sql)
create or replace function public.admin_fin_estado() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.is_super_admin() or public.has_admin_module_permission('roles_audit', 'view')) then
    raise exception 'No tienes permiso para consultar las autorizaciones financieras.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'superadministradores_activos', (select count(*) from public.user_roles where is_super_admin and not is_revoked),
    'permisos', (select coalesce(jsonb_agg(jsonb_build_object('permiso', c.permission_key, 'etiqueta', c.label) order by c.permission_key), '[]'::jsonb)
                   from public.admin_permission_catalog c where public.admin_es_permiso_financiero(c.permission_key)),
    'vigentes', (select coalesce(jsonb_agg(jsonb_build_object('user_id', f.user_id, 'email', u.email, 'nombre', ur.nombre, 'permiso', f.permission_key,
                   'concedido_at', f.concedido_at, 'solicitante', s.solicitante, 'aprobador', s.resuelta_por,
                   'aprobador_email', (select email from auth.users where id = s.resuelta_por)) order by u.email, f.permission_key), '[]'::jsonb)
                   from public.admin_permisos_financieros f join auth.users u on u.id = f.user_id
                   join public.admin_permiso_solicitudes s on s.id = f.solicitud_id left join public.user_roles ur on ur.user_id = f.user_id
                  where f.revocado_at is null),
    'solicitudes', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'beneficiario', s.beneficiario, 'email', u.email, 'permiso', s.permission_key,
                      'motivo', s.motivo, 'solicitante', s.solicitante, 'solicitante_email', (select email from auth.users where id = s.solicitante),
                      'estado', s.estado, 'resuelta_por', s.resuelta_por, 'created_at', s.created_at, 'resuelta_at', s.resuelta_at) order by s.created_at desc), '[]'::jsonb)
                      from public.admin_permiso_solicitudes s join auth.users u on u.id = s.beneficiario
                     where s.estado = 'pendiente' or s.resuelta_at > now() - interval '90 days'),
    'yo', auth.uid());
end; $$;
revoke all on function public.admin_fin_estado() from public, anon;
grant execute on function public.admin_fin_estado() to authenticated;

-- public.admin_rol_desde_plantilla (de 20261206100000_tienda_rc7_permisos.sql)
create or replace function public.admin_rol_desde_plantilla(p_plantilla uuid, p_nombre text, p_descripcion text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare t public.admin_roles%rowtype; rid uuid;
begin
  if not public.is_super_admin() then raise exception 'Solo Super Admin puede administrar roles.' using errcode='42501'; end if;
  select * into t from public.admin_roles where id = p_plantilla and es_plantilla;
  if not found then raise exception 'La plantilla no existe.' using errcode = 'P0002'; end if;
  if nullif(btrim(p_nombre),'') is null or length(btrim(p_nombre)) > 80 then raise exception 'El nombre del rol es obligatorio (máximo 80 caracteres).'; end if;
  perform set_config('mcp930.origen', 'rpc:admin_rol_desde_plantilla', true);
  insert into public.admin_roles(name, description, created_by, plantilla_origen, view_only)
    values (btrim(p_nombre), left(coalesce(nullif(btrim(p_descripcion), ''), t.description), 300), auth.uid(), t.id, t.view_only) returning id into rid;
  insert into public.admin_role_permissions(role_id, permission_key) select rid, permission_key from public.admin_role_permissions where role_id = t.id;
  return rid;
end; $$;
revoke all on function public.admin_rol_desde_plantilla(uuid, text, text) from public, anon;
grant execute on function public.admin_rol_desde_plantilla(uuid, text, text) to authenticated;

-- public.admin_rol_diferencias (de 20261206100000_tienda_rc7_permisos.sql)
create or replace function public.admin_rol_diferencias(p_rol uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.admin_roles%rowtype; t public.admin_roles%rowtype;
begin
  if not (public.is_super_admin() or public.has_admin_module_permission('roles_audit', 'view')) then raise exception 'No autorizado.' using errcode = '42501'; end if;
  select * into r from public.admin_roles where id = p_rol;
  if not found then raise exception 'El rol no existe.' using errcode = 'P0002'; end if;
  if r.plantilla_origen is null then return jsonb_build_object('plantilla', null); end if;
  select * into t from public.admin_roles where id = r.plantilla_origen;
  return jsonb_build_object('plantilla', t.name, 'plantilla_id', t.id,
    'anadidos', coalesce((select jsonb_agg(permission_key order by permission_key) from public.admin_role_permissions where role_id = r.id
                           and permission_key not in (select permission_key from public.admin_role_permissions where role_id = t.id)), '[]'::jsonb),
    'retirados', coalesce((select jsonb_agg(permission_key order by permission_key) from public.admin_role_permissions where role_id = t.id
                            and permission_key not in (select permission_key from public.admin_role_permissions where role_id = r.id)), '[]'::jsonb),
    'financieros_sugeridos', to_jsonb(t.permisos_financieros_sugeridos));
end; $$;
revoke all on function public.admin_rol_diferencias(uuid) from public, anon;
grant execute on function public.admin_rol_diferencias(uuid) to authenticated;

-- public.admin_guardia_rol_permiso (de 20261206100000_tienda_rc7_permisos.sql)
create or replace function public.admin_guardia_rol_permiso() returns trigger language plpgsql security definer set search_path = '' as $$
declare r uuid := coalesce(new.role_id, old.role_id);
begin
  if tg_op = 'INSERT' and public.admin_es_permiso_financiero(new.permission_key) then
    raise exception 'El permiso «%» es financiero: no se asigna por rol ni por plantilla, sino mediante una autorización financiera aprobada por otra persona.', new.permission_key
      using errcode = '42501';
  end if;
  if auth.uid() is not null and exists (select 1 from public.admin_roles where id = r and es_plantilla) then
    raise exception 'Las plantillas de perfil no se modifican: crea un rol a partir de la plantilla y personalízalo.' using errcode = '42501';
  end if;
  return coalesce(new, old);
end; $$;
revoke all on function public.admin_guardia_rol_permiso() from public, anon, authenticated;

-- public.admin_guardia_excepcion (de 20261206100000_tienda_rc7_permisos.sql)
create or replace function public.admin_guardia_excepcion() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.admin_es_permiso_financiero(new.permission_key) then
    raise exception 'El permiso «%» es financiero: no se concede ni se retira con excepciones individuales.', new.permission_key using errcode = '42501';
  end if;
  return new;
end; $$;
revoke all on function public.admin_guardia_excepcion() from public, anon, authenticated;

-- public.admin_guardia_plantilla (de 20261206100000_tienda_rc7_permisos.sql)
create or replace function public.admin_guardia_plantilla() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and (old.es_plantilla or (tg_op = 'UPDATE' and (new.es_plantilla or new.plantilla_clave is distinct from old.plantilla_clave
                                                                            or new.permisos_financieros_sugeridos is distinct from old.permisos_financieros_sugeridos))) then
    raise exception 'Las plantillas de perfil no se modifican ni se eliminan.' using errcode = '42501';
  end if;
  return coalesce(new, old);
end; $$;
revoke all on function public.admin_guardia_plantilla() from public, anon, authenticated;

-- public.admin_guardia_plantilla_alta (de 20261206100000_tienda_rc7_permisos.sql)
create or replace function public.admin_guardia_plantilla_alta() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and (new.es_plantilla or new.plantilla_clave is not null or cardinality(new.permisos_financieros_sugeridos) > 0) then
    raise exception 'Las plantillas de perfil solo las define el sistema.' using errcode = '42501';
  end if;
  return new;
end; $$;
revoke all on function public.admin_guardia_plantilla_alta() from public, anon, authenticated;

-- Guardas de RC7 (texto literal de 20261206100000_tienda_rc7_permisos.sql).
create trigger admin_guardia_rol_permiso before insert or update or delete on public.admin_role_permissions
  for each row execute function public.admin_guardia_rol_permiso();
create trigger admin_guardia_excepcion before insert or update on public.admin_user_permission_overrides
  for each row execute function public.admin_guardia_excepcion();
create trigger admin_guardia_plantilla before update or delete on public.admin_roles for each row execute function public.admin_guardia_plantilla();
create trigger admin_guardia_plantilla_alta before insert on public.admin_roles for each row execute function public.admin_guardia_plantilla_alta();

-- Plantillas de perfil de RC7 (texto literal; solo crea las que falten).
do $$
declare
  p record; rid uuid;
  plantillas jsonb := jsonb_build_array(
    jsonb_build_object('clave', 'superadministrador', 'nombre', 'Plantilla · 1 Superadministración general',
      'desc', 'Administración general y configuración. Sin privilegios financieros: estos solo se obtienen con autorización financiera.',
      'permisos', (select jsonb_agg(permission_key) from public.admin_permission_catalog where not public.admin_es_permiso_financiero(permission_key)), 'fin', '[]'::jsonb),
    jsonb_build_object('clave', 'responsable_tienda', 'nombre', 'Plantilla · 2 Responsable de tienda',
      'desc', 'Vendedores, artículos, catálogo y publicación.',
      'permisos', jsonb_build_array('store_articles.view', 'store_articles.create', 'store_articles.edit', 'store_articles.delete', 'store_articles.publish',
                                    'store_vendors.view', 'store_vendors.manage', 'store_orders.view'), 'fin', '[]'::jsonb),
    jsonb_build_object('clave', 'responsable_pedidos', 'nombre', 'Plantilla · 3 Responsable de pedidos',
      'desc', 'Seguimiento de pedidos, pagos del comprador, entregas y atención operativa.',
      'permisos', jsonb_build_array('store_orders.view', 'store_orders.status', 'store_orders.deliver', 'store_orders.cancel', 'store_articles.view', 'store_vendors.view'),
      'fin', jsonb_build_array('store_orders.confirm_payment')),
    jsonb_build_object('clave', 'tesoreria_preparacion', 'nombre', 'Plantilla · 4 Tesorería: preparación',
      'desc', 'Prepara liquidaciones, registra cobros, propone regularizaciones y adjunta justificantes.',
      'permisos', jsonb_build_array('store_finance.view', 'store_finance.contributions', 'store_finance.adjust', 'store_orders.view', 'store_vendors.view'),
      'fin', jsonb_build_array('store_finance.prepare', 'store_finance.refund', 'store_finance.receipts')),
    jsonb_build_object('clave', 'tesoreria_validacion', 'nombre', 'Plantilla · 5 Tesorería: validación',
      'desc', 'Verifica y confirma lo preparado por OTRA persona: liquidaciones, cobros y regularizaciones.',
      'permisos', jsonb_build_array('store_finance.view', 'store_finance.contributions', 'store_finance.adjust', 'store_orders.view', 'store_vendors.view'),
      'fin', jsonb_build_array('store_finance.settle', 'store_finance.receipts', 'store_finance.export')),
    jsonb_build_object('clave', 'auditor', 'nombre', 'Plantilla · 6 Auditor / Consultor',
      'desc', 'Consulta de información e historial, sin permisos de modificación.',
      'permisos', jsonb_build_array('store_articles.view', 'store_orders.view', 'store_vendors.view', 'store_finance.view', 'store_finance.contributions',
                                    'store_finance.adjust', 'roles_audit.view', 'dashboard.view'),
      'fin', jsonb_build_array('store_finance.receipts', 'store_finance.export')));
begin
  perform set_config('mcp930.origen', 'migracion_rc7', true);
  for p in select e from jsonb_array_elements(plantillas) e loop
    select id into rid from public.admin_roles where plantilla_clave = p.e ->> 'clave';
    if rid is null then
      insert into public.admin_roles (name, description, es_plantilla, plantilla_clave, permisos_financieros_sugeridos)
        values (p.e ->> 'nombre', p.e ->> 'desc', true, p.e ->> 'clave', array(select jsonb_array_elements_text(p.e -> 'fin')))
        returning id into rid;
      insert into public.admin_role_permissions (role_id, permission_key)
        select rid, k from jsonb_array_elements_text(p.e -> 'permisos') k
         where exists (select 1 from public.admin_permission_catalog c where c.permission_key = k)
        on conflict do nothing;
    end if;
  end loop;
  perform set_config('mcp930.origen', '', true);
end $$;

commit;
