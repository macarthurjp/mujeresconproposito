-- Tienda Solidaria · RC8: simplificación definitiva (RC8-01 moneda única, RC8-02 permisos granulares, RC8-06 compensaciones).
-- Migración INCREMENTAL: no modifica migraciones anteriores, no borra columnas ni registros financieros históricos.
--
--  RC8-01 · Una sola moneda operativa (DOP o EUR) en tienda_config. Pedidos, liquidaciones, cobros, créditos y ajustes nuevos usan
--           la moneda activa; sin tipos de cambio ni conversiones. El cambio de moneda se BLOQUEA mientras exista cualquier operación
--           financiera pendiente. Los registros históricos conservan su moneda e importes (nada se convierte).
--  RC8-02 · Las claves financieras vuelven al sistema granular CENTRAL de MCP930 (roles y excepciones por persona). Se retiran las
--           plantillas de la tienda y el circuito de solicitudes/aprobaciones de RC7. Reglas: las claves financieras solo tienen
--           efecto en cuentas que NO son superadministradoras (ninguna concesión automática y separación entre quien administra
--           permisos y quien opera dinero: nadie puede concederse ni aprobarse a sí mismo, ni hay reciprocidad posible); nadie se
--           asigna claves financieras a sí mismo por ninguna vía (disparadores); todo cambio queda en el historial inmutable.
--  RC8-06 · Sin compensación automática (FIFO) al preparar: modelo esperado / recibido / ajustes autorizados / pendiente. Los créditos
--           a favor del vendedor se aplican con un ajuste manual («crédito aplicado») propuesto y aprobado por dos personas.

-- 0. Moneda operativa --------------------------------------------------------------------------------------------------
do $$ begin
  alter table public.tienda_config add constraint tienda_config_moneda_unica check (moneda in ('DOP', 'EUR'));
exception when duplicate_object then null; end $$;
alter table public.tienda_liquidaciones_vendedor add column if not exists moneda text not null default 'DOP' check (moneda ~ '^[A-Z]{3}$');
alter table public.tienda_ajustes_vendedor add column if not exists moneda text not null default 'DOP' check (moneda ~ '^[A-Z]{3}$');
-- Históricos: la moneda de cada liquidación y crédito es la de sus pedidos (hoy todo es DOP; no se convierte nada).
-- Se desactivan la guarda de inmutabilidad y el aviso diferido de liquidación (rellenar la moneda no es un cambio de estado
-- y no debe generar avisos ni dejar eventos diferidos pendientes que impidan reactivar los disparadores).
alter table public.tienda_liquidaciones_vendedor disable trigger tienda_liq_inmutable;
alter table public.tienda_liquidaciones_vendedor disable trigger tienda_notif_liquidacion;
update public.tienda_liquidaciones_vendedor lv set moneda = coalesce((select o.moneda from public.tienda_liquidacion_items i
  join public.tienda_orden_vendedores s on s.id = i.orden_vendedor_id join public.tienda_ordenes o on o.id = s.orden_id
  where i.liquidacion_id = lv.id limit 1), lv.moneda);
alter table public.tienda_liquidaciones_vendedor enable trigger tienda_liq_inmutable;
alter table public.tienda_liquidaciones_vendedor enable trigger tienda_notif_liquidacion;
update public.tienda_ajustes_vendedor a set moneda = coalesce((select o.moneda from public.tienda_orden_vendedores s join public.tienda_ordenes o on o.id = s.orden_id
  where s.id = a.orden_vendedor_id), (select lv.moneda from public.tienda_liquidaciones_vendedor lv where lv.id = a.liquidacion_origen_id), a.moneda);

-- Operaciones financieras pendientes (bloquean el cambio de moneda).
create or replace function public.tienda_moneda_pendientes() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'pedidos_sin_pagar', (select count(*) from public.tienda_orden_vendedores where estado_pago = 'pendiente' and estado not in ('cancelada', 'expirada')),
    'aportes_sin_liquidar', (select count(*) from public.tienda_orden_vendedores s where s.estado_pago in ('pagado', 'reembolsado_parcial')
        and public.tienda_op_exigible(s.id) > 0
        and not exists (select 1 from public.tienda_liquidacion_items i join public.tienda_liquidaciones_vendedor lv on lv.id = i.liquidacion_id
                         where i.orden_vendedor_id = s.id and i.activo and lv.estado = 'confirmada')
        and not exists (select 1 from public.tienda_liquidacion_ordenes lo where lo.orden_id = s.orden_id)),
    'liquidaciones_abiertas', (select count(*) from public.tienda_liquidaciones_vendedor where estado not in ('confirmada', 'descartada')),
    'reembolsos_sin_ejecutar', (select count(*) from public.tienda_reembolsos where ejecutado_at is null),
    'regularizaciones_pendientes', (select count(*) from public.tienda_regularizaciones where estado = 'propuesta'),
    'creditos_con_saldo', (select count(*) from public.tienda_ajustes_vendedor a where a.tipo = 'credito_vendedor' and public.tienda_ajuste_saldo(a.id) > 0));
$$;
revoke all on function public.tienda_moneda_pendientes() from public, anon, authenticated;

create or replace function public.tienda_config_moneda_guardia() returns trigger language plpgsql security definer set search_path = '' as $$
declare p jsonb; n bigint;
begin
  if new.moneda is distinct from old.moneda then
    p := public.tienda_moneda_pendientes();
    select sum(value::bigint) into n from jsonb_each_text(p);
    if n > 0 then
      raise exception 'No se puede cambiar la moneda de la tienda (%→%) mientras haya operaciones financieras pendientes: %.', old.moneda, new.moneda, p
        using errcode = '23514';
    end if;
  end if;
  -- El símbolo acompaña siempre a la moneda operativa.
  new.simbolo := case new.moneda when 'EUR' then '€' else 'RD$' end;
  return new;
end; $$;
revoke all on function public.tienda_config_moneda_guardia() from public, anon, authenticated;
drop trigger if exists tienda_config_moneda_guardia on public.tienda_config;
create trigger tienda_config_moneda_guardia before update on public.tienda_config for each row execute function public.tienda_config_moneda_guardia();

-- Moneda de las liquidaciones y créditos nuevos; nada mezcla monedas.
create or replace function public.tienda_liq_moneda() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.moneda := (select moneda from public.tienda_config limit 1);
  return new;
end; $$;
revoke all on function public.tienda_liq_moneda() from public, anon, authenticated;
drop trigger if exists tienda_liq_moneda on public.tienda_liquidaciones_vendedor;
create trigger tienda_liq_moneda before insert on public.tienda_liquidaciones_vendedor for each row execute function public.tienda_liq_moneda();

create or replace function public.tienda_partida_moneda() returns trigger language plpgsql security definer set search_path = '' as $$
declare m_liq text; m_op text;
begin
  select moneda into m_liq from public.tienda_liquidaciones_vendedor where id = new.liquidacion_id;
  select o.moneda into m_op from public.tienda_orden_vendedores s join public.tienda_ordenes o on o.id = s.orden_id where s.id = new.orden_vendedor_id;
  if m_op is distinct from m_liq then
    raise exception 'La operación está en % y la liquidación en %: no se mezclan monedas.', m_op, m_liq using errcode = '23514';
  end if;
  return new;
end; $$;
revoke all on function public.tienda_partida_moneda() from public, anon, authenticated;
drop trigger if exists tienda_partida_moneda on public.tienda_liquidacion_items;
create trigger tienda_partida_moneda before insert on public.tienda_liquidacion_items for each row execute function public.tienda_partida_moneda();

create or replace function public.tienda_ajuste_moneda() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.moneda := coalesce((select o.moneda from public.tienda_orden_vendedores s join public.tienda_ordenes o on o.id = s.orden_id where s.id = new.orden_vendedor_id),
                         (select moneda from public.tienda_liquidaciones_vendedor where id = new.liquidacion_origen_id),
                         (select moneda from public.tienda_config limit 1));
  return new;
end; $$;
revoke all on function public.tienda_ajuste_moneda() from public, anon, authenticated;
drop trigger if exists tienda_ajuste_moneda on public.tienda_ajustes_vendedor;
create trigger tienda_ajuste_moneda before insert on public.tienda_ajustes_vendedor for each row execute function public.tienda_ajuste_moneda();

-- Resumen para la web y la app (configuración e informes): moneda activa, monedas con historia y pendientes.
create or replace function public.tienda_monedas_resumen() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.has_admin_module_permission('store_finance', 'view') or public.has_admin_module_permission('store_settings', 'params')
          or public.has_admin_module_permission('store_orders', 'view')) then
    raise exception 'No tienes permiso para consultar la configuración de moneda.' using errcode = '42501';
  end if;
  return jsonb_build_object('activa', (select moneda from public.tienda_config limit 1),
    'historicas', coalesce((select jsonb_agg(jsonb_build_object('moneda', moneda, 'pedidos', n) order by moneda)
                              from (select moneda, count(*) n from public.tienda_ordenes group by moneda) x), '[]'::jsonb),
    'pendientes', public.tienda_moneda_pendientes(),
    'cambio_permitido', (select coalesce(sum(value::bigint), 0) = 0 from jsonb_each_text(public.tienda_moneda_pendientes())));
end; $$;
revoke all on function public.tienda_monedas_resumen() from public, anon;
grant execute on function public.tienda_monedas_resumen() to authenticated;

-- 1. Cobros en la moneda de la liquidación, sin tipos de cambio (RC8-01) ------------------------------------------------
create or replace function public.tienda_conciliacion_registrar(p_liquidacion uuid, p_datos jsonb, p_excepcion text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  lv public.tienda_liquidaciones_vendedor%rowtype; cid uuid; k text; v_metodo text; v_refb text;
  v_bruto numeric(14,2); v_com numeric(14,2); v_fecha date;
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
  -- RC8-01: una sola moneda; sin conversiones ni tipos de cambio.
  if nullif(p_datos ->> 'moneda', '') is not null and upper(btrim(p_datos ->> 'moneda')) <> lv.moneda then
    raise exception 'La liquidación % se cobra en %: no se admiten cobros en otra moneda.', lv.numero, lv.moneda using errcode = '23514';
  end if;
  if (nullif(p_datos ->> 'tipo_cambio', '') is not null and (p_datos ->> 'tipo_cambio')::numeric <> 1)
     or nullif(p_datos ->> 'tipo_cambio_referencia', '') is not null
     or (nullif(p_datos ->> 'comision_moneda', '') is not null and upper(btrim(p_datos ->> 'comision_moneda')) <> lv.moneda) then
    raise exception 'La tienda opera en una sola moneda (%): no se registran tipos de cambio ni importes en otra moneda.', lv.moneda using errcode = '22023';
  end if;
  v_fecha := (p_datos ->> 'fecha')::date;
  if v_fecha is null or v_fecha > current_date then raise exception 'Indica la fecha de recepción (no futura).' using errcode = '22023'; end if;
  v_metodo := coalesce(nullif(p_datos ->> 'metodo', ''), 'transferencia');
  v_refb := nullif(left(btrim(coalesce(p_datos ->> 'referencia_bancaria', '')), 200), '');
  if v_refb is not null and exists (select 1 from public.tienda_conciliaciones where upper(btrim(referencia_bancaria)) = upper(v_refb) and estado in ('registrada', 'validada')) then
    raise exception 'La referencia bancaria % ya está registrada en otro cobro.', v_refb using errcode = '23505';
  end if;
  v_bruto := (p_datos ->> 'importe_bruto')::numeric;
  v_com := coalesce(nullif(p_datos ->> 'comision', '')::numeric, 0);
  if v_bruto is null or v_bruto <= 0 or v_bruto <> round(v_bruto, 2) then raise exception 'Importe recibido no válido.' using errcode = '22023'; end if;
  if v_com < 0 or v_com <> round(v_com, 2) or v_com >= v_bruto then raise exception 'Comisión no válida.' using errcode = '22023'; end if;
  insert into public.tienda_conciliaciones (liquidacion_id, fecha, metodo, referencia_bancaria, moneda, importe_bruto, comision, comision_moneda, importe_neto,
      tipo_cambio, tipo_cambio_referencia, equivalente_dop, equivalente_neto_dop, comision_dop, diferencia_cambio_dop, observaciones, excepcional)
    values (p_liquidacion, v_fecha, v_metodo, v_refb, lv.moneda, v_bruto, v_com, lv.moneda, v_bruto - v_com, 1, null, v_bruto, v_bruto - v_com, v_com, null,
      nullif(left(btrim(coalesce(p_datos ->> 'observaciones', '')), 1000), ''), false)
    returning id into cid;
  perform public.tienda_auditar('cobro.registrado', 'tienda_conciliaciones', cid::text, jsonb_build_object(
    'liquidacion', lv.numero, 'moneda', lv.moneda, 'importe', v_bruto, 'comision', v_com, 'referencia', v_refb));
  return cid;
end; $$;
revoke all on function public.tienda_conciliacion_registrar(uuid, jsonb, text) from public, anon;
grant execute on function public.tienda_conciliacion_registrar(uuid, jsonb, text) to authenticated;

-- 2. Compensaciones simplificadas (RC8-06) ------------------------------------------------------------------------------
do $$ declare c text; begin
  select conname into c from pg_constraint where conrelid = 'public.tienda_regularizaciones'::regclass and contype = 'c'
     and pg_get_constraintdef(oid) like '%tipo%diferencia%exceso_devolucion%';
  if c is not null then execute format('alter table public.tienda_regularizaciones drop constraint %I', c); end if;
end $$;
alter table public.tienda_regularizaciones add constraint tienda_reg_tipo_rc8 check (tipo in ('diferencia', 'credito_aplicado', 'exceso_devolucion', 'exceso_credito'));

-- Saldo: esperado − recibido (cobros validados) − ajustes autorizados (diferencia y créditos aplicados) = pendiente.
create or replace function public.tienda_liquidacion_saldo(p_liquidacion uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare lv public.tienda_liquidaciones_vendedor%rowtype; validado numeric(12,2); en_validacion numeric(12,2); ajustes numeric(12,2);
        exc_tratado numeric(12,2); exceso numeric(12,2); pendiente numeric(12,2); n_reg_prop integer; n_cobros_pend integer;
begin
  select * into lv from public.tienda_liquidaciones_vendedor where id = p_liquidacion;
  if not found then return null; end if;
  validado := public.tienda_liquidacion_recibido(p_liquidacion);
  select coalesce(sum(equivalente_dop), 0), count(*) into en_validacion, n_cobros_pend
    from public.tienda_conciliaciones where liquidacion_id = p_liquidacion and estado = 'registrada' and lv.doble_validacion;
  select coalesce(sum(importe) filter (where tipo in ('diferencia', 'credito_aplicado') and estado = 'aprobada'), 0),
         coalesce(sum(importe) filter (where tipo in ('exceso_devolucion', 'exceso_credito') and estado = 'aprobada'), 0),
         count(*) filter (where estado = 'propuesta')
    into ajustes, exc_tratado, n_reg_prop from public.tienda_regularizaciones where liquidacion_id = p_liquidacion;
  pendiente := greatest(lv.aporte_neto - validado - ajustes, 0);
  -- El exceso cuenta lo recibido MÁS los ajustes autorizados: si se aplicó un crédito y el vendedor paga además, la diferencia
  -- es un exceso que debe tratarse (devolución o nuevo crédito); así el crédito consumido nunca se pierde ni cuenta como aporte.
  exceso := greatest(validado + ajustes - lv.aporte_neto, 0);
  return jsonb_build_object(
    'moneda', lv.moneda, 'esperado', lv.aporte_neto, 'recibido', validado, 'validado', validado, 'en_validacion', en_validacion,
    'cobros_pendientes', n_cobros_pend, 'ajustes', ajustes, 'regularizado', ajustes, 'pendiente', pendiente,
    'exceso', exceso, 'exceso_tratado', exc_tratado, 'exceso_pendiente', greatest(exceso - exc_tratado, 0), 'regularizaciones_pendientes', n_reg_prop,
    'comisiones_dop', (select coalesce(sum(comision_dop), 0) from public.tienda_conciliaciones where liquidacion_id = p_liquidacion and estado = 'validada'),
    'diferencias_cambio_dop', (select coalesce(sum(diferencia_cambio_dop), 0) from public.tienda_conciliaciones where liquidacion_id = p_liquidacion and estado = 'validada'),
    'credito_disponible', (select coalesce(sum(public.tienda_ajuste_saldo(a.id)), 0) from public.tienda_ajustes_vendedor a
                            where a.vendedor_id = lv.vendedor_id and a.tipo = 'credito_vendedor' and a.moneda = lv.moneda),
    'elegible_cierre', lv.estado in ('validada', 'conciliada_parcial') and pendiente = 0 and greatest(exceso - exc_tratado, 0) = 0
                       and n_cobros_pend = 0 and n_reg_prop = 0);
end; $$;
revoke all on function public.tienda_liquidacion_saldo(uuid) from public, anon, authenticated;

-- Funciones regeneradas desde su definición literal anterior (RC6/RC7) con cambios mínimos y comentados.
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
  -- RC8-06: sin compensación automática. Los créditos del vendedor se aplican, si procede, con un ajuste «crédito aplicado»
  -- propuesto y aprobado por dos personas (tienda_regularizacion_proponer/resolver).
  perform public.tienda_auditar('liquidacion.preparada', 'tienda_liquidaciones_vendedor', liq::text, jsonb_build_object(
    'vendedor', vd.codigo, 'operaciones', n, 'bruto', bruto, 'ajustes_aplicados', aplicado, 'neto', bruto - aplicado, 'excepcional', exc));
  return liq;
end; $$;
revoke all on function public.tienda_liquidacion_preparar(uuid, uuid[], date, date, text, text) from public, anon;
grant execute on function public.tienda_liquidacion_preparar(uuid, uuid[], date, date, text, text) to authenticated;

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
  -- RC8-01: un crédito solo se aplica a una liquidación de su misma moneda.
  if aj.moneda is distinct from (select moneda from public.tienda_liquidaciones_vendedor where id = new.liquidacion_id) then
    raise exception 'El crédito y la liquidación están en monedas distintas.' using errcode = '23514';
  end if;
  select coalesce(sum(importe), 0) into usado from public.tienda_ajuste_aplicaciones where ajuste_id = new.ajuste_id and activo;
  if usado + new.importe > aj.importe then raise exception 'El ajuste no tiene saldo suficiente.' using errcode = '23514'; end if;
  return new;
end; $$;
revoke all on function public.tienda_validar_aplicacion() from public, anon, authenticated;

create or replace function public.tienda_regularizacion_proponer(p_liquidacion uuid, p_tipo text, p_importe numeric, p_motivo text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare lv public.tienda_liquidaciones_vendedor%rowtype; s jsonb; rid uuid; limite numeric;
begin
  if not (public.has_admin_module_permission('store_finance', 'prepare') or public.has_admin_module_permission('store_finance', 'settle')) then
    perform public.tienda_exigir_financiero('prepare');
  end if;
  if p_tipo not in ('diferencia', 'credito_aplicado', 'exceso_devolucion', 'exceso_credito') then raise exception 'Tipo de regularización no válido.' using errcode = '22023'; end if;
  if p_importe is null or p_importe <= 0 or p_importe <> round(p_importe, 2) then raise exception 'Importe no válido.' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 15 then raise exception 'Justifica la regularización (mínimo 15 caracteres).' using errcode = '22023'; end if;
  select * into lv from public.tienda_liquidaciones_vendedor where id = p_liquidacion for update;
  if not found then raise exception 'La liquidación no existe.'; end if;
  if lv.estado not in ('validada', 'conciliada_parcial') then raise exception 'La liquidación % no admite regularizaciones (está %).', lv.numero, lv.estado; end if;
  if exists (select 1 from public.tienda_regularizaciones where liquidacion_id = lv.id and estado = 'propuesta') then
    raise exception 'Ya hay una regularización pendiente de aprobar en %.', lv.numero using errcode = '23505';
  end if;
  s := public.tienda_liquidacion_saldo(lv.id);
  limite := case when p_tipo = 'diferencia' then (s ->> 'pendiente')::numeric
                 when p_tipo = 'credito_aplicado' then least((s ->> 'pendiente')::numeric, (s ->> 'credito_disponible')::numeric)
                 else (s ->> 'exceso_pendiente')::numeric end;
  if p_importe > limite then
    raise exception 'El importe (%) supera lo regularizable (% % %).', p_importe, limite, lv.moneda,
      case when p_tipo = 'diferencia' then 'pendiente' when p_tipo = 'credito_aplicado' then 'pendiente o de crédito disponible del vendedor' else 'de exceso sin tratar' end using errcode = '23514';
  end if;
  insert into public.tienda_regularizaciones (liquidacion_id, vendedor_id, tipo, importe, motivo) values (lv.id, lv.vendedor_id, p_tipo, p_importe, left(btrim(p_motivo), 1000))
    returning id into rid;
  perform public.tienda_auditar('regularizacion.propuesta', 'tienda_regularizaciones', rid::text,
    jsonb_build_object('liquidacion', lv.numero, 'tipo', p_tipo, 'importe', p_importe, 'motivo', left(btrim(p_motivo), 300)));
  return rid;
end; $$;
revoke all on function public.tienda_regularizacion_proponer(uuid, text, numeric, text) from public, anon;
grant execute on function public.tienda_regularizacion_proponer(uuid, text, numeric, text) to authenticated;

create or replace function public.tienda_regularizacion_resolver(p_regularizacion uuid, p_aprobar boolean, p_motivo text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.tienda_regularizaciones%rowtype; lv public.tienda_liquidaciones_vendedor%rowtype; s jsonb; limite numeric; aid uuid;
        c record; resto numeric(12,2); q numeric(12,2);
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
end; $$;
revoke all on function public.tienda_regularizacion_resolver(uuid, boolean, text) from public, anon;
grant execute on function public.tienda_regularizacion_resolver(uuid, boolean, text) to authenticated;

create or replace function public.tienda_notif_liquidacion(p_liq uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('liquidacion', lv.numero, 'moneda', lv.moneda, 'vendedor', v.nombre_comercial, 'vendedor_codigo', v.codigo, 'estado', lv.estado,
    'aporte_bruto', lv.aporte_bruto, 'ajustes_aplicados', lv.ajustes_aplicados, 'aporte_neto', lv.aporte_neto,
    'operaciones', (select coalesce(jsonb_agg(jsonb_build_object('referencia', s.referencia, 'aporte', i.aporte_exigible) order by s.referencia), '[]'::jsonb)
                      from public.tienda_liquidacion_items i join public.tienda_orden_vendedores s on s.id = i.orden_vendedor_id where i.liquidacion_id = lv.id and i.activo),
    'saldo', public.tienda_liquidacion_saldo(lv.id), 'instrucciones', 'Entrega el aporte solidario según lo acordado con Mujeres con Propósito.', 'credito_disponible', (public.tienda_liquidacion_saldo(lv.id) ->> 'credito_disponible'))
  from public.tienda_liquidaciones_vendedor lv join public.tienda_vendedores v on v.id = lv.vendedor_id where lv.id = p_liq;
$$;
revoke all on function public.tienda_notif_liquidacion(uuid) from public, anon, authenticated;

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
    raise exception 'La liquidación % tiene un saldo pendiente de % %: registra el cobro o una regularización autorizada.', lv.numero, s ->> 'pendiente', lv.moneda using errcode = '23514';
  end if;
  if (s ->> 'exceso_pendiente')::numeric > 0 then
    raise exception 'Se recibió un exceso de % % sin tratar en %: registra su devolución o su crédito a favor del vendedor.', s ->> 'exceso_pendiente', lv.moneda, lv.numero using errcode = '23514';
  end if;
  if lv.aporte_neto > 0 and not exists (select 1 from public.tienda_conciliaciones c join public.tienda_justificantes j on j.conciliacion_id = c.id
                                         where c.liquidacion_id = lv.id and c.estado = 'validada')
     and not exists (select 1 from public.tienda_regularizaciones r join public.tienda_justificantes j on j.regularizacion_id = r.id
                      where r.liquidacion_id = lv.id and r.estado = 'aprobada')
     -- RC8-06: un crédito aplicado (aprobado por otra persona) se justifica con el propio crédito registrado.
     and not exists (select 1 from public.tienda_regularizaciones r where r.liquidacion_id = lv.id and r.estado = 'aprobada' and r.tipo = 'credito_aplicado') then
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

-- 3. Permisos granulares centrales (RC8-02) --------------------------------------------------------------------------
-- Una clave financiera vale si la persona (no superadministradora, con acceso vigente) la tiene por su excepción individual o,
-- si no la tiene definida, por su rol. El superadministrador administra permisos pero no opera dinero.
create or replace function public.admin_permiso_financiero_vigente(p_user uuid, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user is not null and public.admin_es_permiso_financiero(p_key)
     and exists (select 1 from public.user_roles where user_id = p_user and not is_revoked and not is_super_admin)
     and (p_key in ('store_finance.receipts', 'store_finance.export') or not public.admin_user_is_view_only(p_user))
     and coalesce((select allowed from public.admin_user_permission_overrides where user_id = p_user and permission_key = p_key),
                  exists (select 1 from public.admin_role_assignments a join public.admin_role_permissions p on p.role_id = a.role_id
                           where a.user_id = p_user and p.permission_key = p_key));
$$;
revoke all on function public.admin_permiso_financiero_vigente(uuid, text) from public, anon, authenticated;

-- Retirada del circuito paralelo de RC7: las autorizaciones vigentes pasan a ser excepciones individuales (mismo derecho, sin
-- inventar nada) y las solicitudes pendientes se cancelan. Las tablas se conservan como historia (solo lectura).
-- Las guardas de RC7 que prohibían claves financieras en roles y excepciones se retiran (las sustituyen las guardas del final).
drop trigger if exists admin_guardia_rol_permiso on public.admin_role_permissions;
drop trigger if exists admin_guardia_excepcion on public.admin_user_permission_overrides;
select set_config('mcp930.origen', 'migracion_rc8', true);
select set_config('mcp930.motivo', 'RC8-02: permisos financieros integrados en el sistema granular central', true);
insert into public.admin_user_permission_overrides (user_id, permission_key, allowed)
  select f.user_id, f.permission_key, true from public.admin_permisos_financieros f
    join public.user_roles ur on ur.user_id = f.user_id and not ur.is_revoked and not ur.is_super_admin
   where f.revocado_at is null
  on conflict (user_id, permission_key) do update set allowed = true;
update public.admin_permisos_financieros set revocado_at = now(), revocacion_motivo = 'Convertida en permiso granular central (RC8-02)' where revocado_at is null;
update public.admin_permiso_solicitudes set estado = 'cancelada', resuelta_por = solicitante, resuelta_at = now(),
       resolucion_motivo = 'Circuito de solicitudes retirado en RC8: los permisos financieros se asignan con el sistema granular' where estado = 'pendiente';

-- Plantillas retiradas de la operativa: las que nadie usa se eliminan; las asignadas pasan a ser roles normales.
drop trigger if exists admin_guardia_plantilla on public.admin_roles;
drop trigger if exists admin_guardia_plantilla_alta on public.admin_roles;
delete from public.admin_roles r where r.es_plantilla and not exists (select 1 from public.admin_role_assignments a where a.role_id = r.id);
update public.admin_roles set es_plantilla = false, plantilla_clave = null, permisos_financieros_sugeridos = '{}' where es_plantilla;
select set_config('mcp930.origen', '', true);
select set_config('mcp930.motivo', '', true);

do $$ declare r record; begin
  for r in select p.oid::regprocedure f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('admin_fin_solicitar', 'admin_fin_resolver', 'admin_fin_cancelar', 'admin_fin_revocar',
                                                         'admin_fin_estado', 'admin_rol_desde_plantilla', 'admin_rol_diferencias',
                                                         'admin_guardia_rol_permiso', 'admin_guardia_excepcion', 'admin_guardia_plantilla', 'admin_guardia_plantilla_alta') loop
    execute format('drop function %s', r.f);
  end loop;
end $$;

-- Guardas (todas las vías: RPC, API directa, clientes antiguos): nadie se concede claves financieras a sí mismo y las claves
-- financieras no se conceden a superadministradoras. auth.uid() nulo = migración o mantenimiento del propietario de la base.
create or replace function public.admin_guardia_fin_rol_permiso() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.admin_es_permiso_financiero(new.permission_key) and auth.uid() is not null
     and exists (select 1 from public.admin_role_assignments where role_id = new.role_id and user_id = auth.uid()) then
    raise exception 'No puedes añadir el permiso financiero «%» a un rol que tienes asignado: nadie se concede permisos financieros a sí mismo.', new.permission_key
      using errcode = '42501';
  end if;
  if public.admin_es_permiso_financiero(new.permission_key) and exists (select 1 from public.admin_role_assignments a join public.user_roles u on u.user_id = a.user_id
                                                                        where a.role_id = new.role_id and u.is_super_admin and not u.is_revoked) then
    raise exception 'El rol está asignado a una superadministradora: los permisos financieros solo se asignan a cuentas que no son superadministradoras.'
      using errcode = '42501';
  end if;
  return new;
end; $$;
revoke all on function public.admin_guardia_fin_rol_permiso() from public, anon, authenticated;
drop trigger if exists admin_guardia_fin_rol_permiso on public.admin_role_permissions;
create trigger admin_guardia_fin_rol_permiso before insert or update on public.admin_role_permissions for each row execute function public.admin_guardia_fin_rol_permiso();

create or replace function public.admin_guardia_fin_asignacion() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.admin_role_permissions where role_id = new.role_id and public.admin_es_permiso_financiero(permission_key)) then
    if auth.uid() is not null and new.user_id = auth.uid() then
      raise exception 'No puedes asignarte un rol con permisos financieros: debe hacerlo otra persona.' using errcode = '42501';
    end if;
    if exists (select 1 from public.user_roles where user_id = new.user_id and is_super_admin and not is_revoked) then
      raise exception 'Los permisos financieros solo se asignan a cuentas que no son superadministradoras.' using errcode = '42501';
    end if;
  end if;
  return new;
end; $$;
revoke all on function public.admin_guardia_fin_asignacion() from public, anon, authenticated;
drop trigger if exists admin_guardia_fin_asignacion on public.admin_role_assignments;
create trigger admin_guardia_fin_asignacion before insert or update on public.admin_role_assignments for each row execute function public.admin_guardia_fin_asignacion();

create or replace function public.admin_guardia_fin_excepcion() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.admin_es_permiso_financiero(new.permission_key) and new.allowed then
    if auth.uid() is not null and new.user_id = auth.uid() then
      raise exception 'No puedes concederte el permiso financiero «%»: debe hacerlo otra persona.', new.permission_key using errcode = '42501';
    end if;
    if exists (select 1 from public.user_roles where user_id = new.user_id and is_super_admin and not is_revoked) then
      raise exception 'Los permisos financieros solo se asignan a cuentas que no son superadministradoras.' using errcode = '42501';
    end if;
  end if;
  return new;
end; $$;
revoke all on function public.admin_guardia_fin_excepcion() from public, anon, authenticated;
drop trigger if exists admin_guardia_fin_excepcion on public.admin_user_permission_overrides;
create trigger admin_guardia_fin_excepcion before insert or update on public.admin_user_permission_overrides for each row execute function public.admin_guardia_fin_excepcion();

-- Versiones web de guardado: ya no rechazan claves financieras (las guardas anteriores deciden).
create or replace function public.admin_guardar_permisos_rol(p_role_id uuid, p_permisos text[], p_motivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_super_admin() then raise exception 'Solo Super Admin puede administrar roles.' using errcode='42501'; end if;
  if not exists(select 1 from public.admin_roles where id=p_role_id) then raise exception 'No se encontró el rol.'; end if;
  if exists(select 1 from unnest(coalesce(p_permisos,'{}')) x where not exists(select 1 from public.admin_permission_catalog c where c.permission_key=x)) then raise exception 'La lista contiene permisos desconocidos.'; end if;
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
    if (item.value)::text::boolean and public.admin_user_is_view_only(p_user_id)
       and exists(select 1 from public.admin_permission_catalog where permission_key=item.key and action_key<>'view')
       and item.key not in ('store_finance.receipts', 'store_finance.export') then
      raise exception 'Esta persona tiene un rol de solo lectura: no se le pueden permitir acciones de modificar.' using errcode='42501';
    end if;
    insert into public.admin_user_permission_overrides(user_id,permission_key,allowed,updated_by) values(p_user_id,item.key,(item.value)::text::boolean,auth.uid());
  end loop;
end;
$$;

-- Para la interfaz: quién tiene cada permiso financiero (consulta de superadministración o auditoría).
create or replace function public.admin_permisos_financieros_resumen() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.is_super_admin() or public.has_admin_module_permission('roles_audit', 'view')) then
    raise exception 'No autorizado.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', ur.user_id, 'email', ur.email, 'nombre', ur.nombre, 'permiso', c.permission_key) order by ur.email, c.permission_key)
    from public.user_roles ur cross join public.admin_permission_catalog c
   where public.admin_es_permiso_financiero(c.permission_key) and public.admin_permiso_financiero_vigente(ur.user_id, c.permission_key)), '[]'::jsonb);
end; $$;
revoke all on function public.admin_permisos_financieros_resumen() from public, anon;
grant execute on function public.admin_permisos_financieros_resumen() to authenticated;
