-- Tienda Solidaria · RC6 (3/3): reembolsos parciales, ajustes compensables, liquidaciones por vendedor, conciliación DOP/EUR,
-- justificantes privados, panel e informes ampliados (DR-45, DR-46, DR-48, DR-49, DR-50).
-- Migración INCREMENTAL: no modifica migraciones anteriores. Rollback: supabase/rollbacks/20261205120000_tienda_rc6_finanzas.down.sql
--
-- Reglas (todas en la base de datos; la interfaz solo presenta):
--  * Exigible (P10/DR-45): solo operaciones PAGADAS y ENTREGADAS. Lo garantizan la RPC de preparación Y un trigger sobre las
--    partidas de liquidación (también frente a escrituras directas o service_role).
--  * Reembolso (P12/DR-46): por unidades o por importe, varios por línea, nunca por encima de lo vendido (restricción CHECK en la
--    línea). Reparto con fracción ACUMULADA y redondeo a 2 decimales: el último reembolso cuadra exactamente con la línea.
--    Aporte ajustado = aporte × base neta reembolsada acumulada / base neta (P12), redondeado a 2 decimales.
--  * Antes de liquidar: el ajuste reduce lo exigible. Después: crédito a favor del VENDEDOR que se compensa en sus próximas
--    liquidaciones (nunca entre vendedores; nunca dos veces; sin transferencias negativas; el saldo restante se conserva).
--  * Liquidación por vendedor en dos pasos: preparar (store_finance.prepare) y confirmar (store_finance.settle, permiso EXPLÍCITO;
--    superadministrador solo como intervención excepcional auditada). Confirmar exige conciliación con justificante si hay importe.
--  * Conciliación (P16/DR-48): datos manuales; el aporte en DOP nunca cambia por el tipo de cambio; las comisiones se registran
--    sin asumir quién las soporta.
--  * Nada financiero se borra: las correcciones son operaciones compensatorias o anulaciones auditadas (antes de confirmar).

-- 1. Tablas -----------------------------------------------------------------------------------------------------
create table if not exists public.tienda_reembolsos (
  id uuid primary key default gen_random_uuid(),
  orden_vendedor_id uuid not null references public.tienda_orden_vendedores(id) on delete restrict,
  orden_id uuid not null references public.tienda_ordenes(id) on delete restrict,
  vendedor_id uuid references public.tienda_vendedores(id) on delete restrict,
  tipo text not null check (tipo in ('parcial', 'total')),
  motivo text not null check (char_length(btrim(motivo)) between 5 and 500),
  referencia text check (referencia is null or char_length(referencia) <= 300),
  fecha date not null default current_date,
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  descuento numeric(12,2) not null default 0 check (descuento >= 0),
  venta_neta numeric(12,2) not null default 0 check (venta_neta >= 0),
  itbis numeric(12,2) not null default 0 check (itbis >= 0),
  total numeric(12,2) not null default 0 check (total >= 0),
  aporte numeric(12,2) not null default 0 check (aporte >= 0),
  aporte_ya_liquidado boolean not null default false,
  -- Registrar el reembolso NO es pagarlo: lo paga el vendedor; aquí solo se anota cuándo consta ejecutado.
  ejecutado_at timestamptz,
  ejecutado_por uuid,
  ejecutado_referencia text check (ejecutado_referencia is null or char_length(ejecutado_referencia) <= 300),
  excepcional boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists tienda_reembolsos_op_idx on public.tienda_reembolsos (orden_vendedor_id);

create table if not exists public.tienda_reembolso_lineas (
  id uuid primary key default gen_random_uuid(),
  reembolso_id uuid not null references public.tienda_reembolsos(id) on delete restrict,
  linea_id uuid not null references public.tienda_orden_lineas(id) on delete restrict,
  cantidad integer not null default 0 check (cantidad >= 0),
  tratamiento text not null check (tratamiento in ('sin_devolucion', 'devolucion_reponer', 'defectuoso', 'cancelacion_previa')),
  cantidad_repuesta integer not null default 0 check (cantidad_repuesta >= 0 and cantidad_repuesta <= cantidad),
  subtotal numeric(12,2) not null default 0, descuento numeric(12,2) not null default 0, venta_neta numeric(12,2) not null default 0,
  itbis numeric(12,2) not null default 0, total numeric(12,2) not null default 0, aporte numeric(12,2) not null default 0,
  check (subtotal >= 0 and descuento >= 0 and venta_neta >= 0 and itbis >= 0 and total >= 0 and aporte >= 0)
);
create index if not exists tienda_reembolso_lineas_idx on public.tienda_reembolso_lineas (reembolso_id);

-- Movimientos de inventario por reembolso: solo cuando se repone de verdad; uno por línea de reembolso (sin duplicados).
create table if not exists public.tienda_movimientos_stock (
  id bigint generated always as identity primary key,
  variante_id uuid not null references public.tienda_variantes(id) on delete restrict,
  cantidad integer not null check (cantidad <> 0),
  tipo text not null check (tipo in ('reposicion_reembolso')),
  reembolso_linea_id uuid unique references public.tienda_reembolso_lineas(id) on delete restrict,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.tienda_ajustes_vendedor (
  id uuid primary key default gen_random_uuid(),
  vendedor_id uuid references public.tienda_vendedores(id) on delete restrict,
  orden_vendedor_id uuid not null references public.tienda_orden_vendedores(id) on delete restrict,
  reembolso_id uuid references public.tienda_reembolsos(id) on delete restrict,
  liquidacion_origen_id uuid,
  tipo text not null check (tipo in ('reduccion_exigible', 'credito_vendedor')),
  importe numeric(12,2) not null check (importe > 0),
  motivo text not null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists tienda_ajustes_vendedor_idx on public.tienda_ajustes_vendedor (vendedor_id, tipo, created_at);

create sequence if not exists public.tienda_liquidacion_seq;
revoke all on sequence public.tienda_liquidacion_seq from anon, authenticated;

create table if not exists public.tienda_liquidaciones_vendedor (
  id uuid primary key default gen_random_uuid(),
  numero text not null unique,
  vendedor_id uuid not null references public.tienda_vendedores(id) on delete restrict,
  periodo_desde date,
  periodo_hasta date,
  aporte_bruto numeric(12,2) not null check (aporte_bruto > 0),
  ajustes_aplicados numeric(12,2) not null default 0 check (ajustes_aplicados >= 0),
  aporte_neto numeric(12,2) not null check (aporte_neto >= 0),
  estado text not null default 'preparada' check (estado in ('preparada', 'confirmada', 'descartada')),
  notas text check (notas is null or char_length(notas) <= 1000),
  preparada_por uuid default auth.uid(),
  preparada_at timestamptz not null default now(),
  excepcional_preparacion boolean not null default false,
  confirmada_por uuid,
  confirmada_at timestamptz,
  fecha_confirmacion date,
  excepcional_confirmacion boolean not null default false,
  descartada_por uuid,
  descartada_at timestamptz,
  descarte_motivo text,
  constraint tienda_liq_neto check (aporte_neto = aporte_bruto - ajustes_aplicados and ajustes_aplicados <= aporte_bruto),
  constraint tienda_liq_periodo check (periodo_desde is null or periodo_hasta is null or periodo_desde <= periodo_hasta),
  constraint tienda_liq_confirmada check (estado <> 'confirmada' or (confirmada_at is not null and fecha_confirmacion is not null))
);
create index if not exists tienda_liq_vendedor_idx on public.tienda_liquidaciones_vendedor (vendedor_id, estado);

create table if not exists public.tienda_liquidacion_items (
  id uuid primary key default gen_random_uuid(),
  liquidacion_id uuid not null references public.tienda_liquidaciones_vendedor(id) on delete restrict,
  orden_vendedor_id uuid not null references public.tienda_orden_vendedores(id) on delete restrict,
  aporte_exigible numeric(12,2) not null check (aporte_exigible > 0),
  activo boolean not null default true
);
-- Una operación solo puede estar en UNA liquidación viva (preparada o confirmada): sin duplicados ni con concurrencia.
create unique index if not exists tienda_liq_items_unica_idx on public.tienda_liquidacion_items (orden_vendedor_id) where activo;
create index if not exists tienda_liq_items_liq_idx on public.tienda_liquidacion_items (liquidacion_id);

create table if not exists public.tienda_ajuste_aplicaciones (
  id uuid primary key default gen_random_uuid(),
  ajuste_id uuid not null references public.tienda_ajustes_vendedor(id) on delete restrict,
  liquidacion_id uuid not null references public.tienda_liquidaciones_vendedor(id) on delete restrict,
  importe numeric(12,2) not null check (importe > 0),
  activo boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists tienda_aplicaciones_ajuste_idx on public.tienda_ajuste_aplicaciones (ajuste_id) where activo;

create table if not exists public.tienda_conciliaciones (
  id uuid primary key default gen_random_uuid(),
  liquidacion_id uuid not null references public.tienda_liquidaciones_vendedor(id) on delete restrict,
  fecha date not null,
  metodo text not null check (metodo in ('transferencia', 'deposito', 'efectivo', 'otro')),
  referencia_bancaria text check (referencia_bancaria is null or char_length(referencia_bancaria) <= 200),
  moneda text not null check (moneda ~ '^[A-Z]{3}$'),
  importe_bruto numeric(14,2) not null check (importe_bruto > 0),
  comision numeric(14,2) not null default 0 check (comision >= 0),
  comision_moneda text not null check (comision_moneda ~ '^[A-Z]{3}$'),
  importe_neto numeric(14,2) not null check (importe_neto > 0),
  -- Convención: DOP por 1 unidad de la moneda recibida (DOP → 1).
  tipo_cambio numeric(18,6) not null check (tipo_cambio > 0),
  convencion text not null default 'DOP_por_unidad' check (convencion = 'DOP_por_unidad'),
  tipo_cambio_referencia numeric(18,6) check (tipo_cambio_referencia is null or tipo_cambio_referencia > 0),
  equivalente_dop numeric(12,2) not null,
  equivalente_neto_dop numeric(12,2) not null,
  comision_dop numeric(12,2),
  diferencia_cambio_dop numeric(12,2),
  observaciones text check (observaciones is null or char_length(observaciones) <= 1000),
  estado text not null default 'registrada' check (estado in ('registrada', 'anulada')),
  anulada_por uuid,
  anulada_at timestamptz,
  anulacion_motivo text,
  excepcional boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint tienda_conc_dop check (moneda <> 'DOP' or tipo_cambio = 1),
  constraint tienda_conc_neto check (comision_moneda <> moneda or importe_neto = importe_bruto - comision)
);
create index if not exists tienda_conc_liq_idx on public.tienda_conciliaciones (liquidacion_id);

create table if not exists public.tienda_justificantes (
  id uuid primary key default gen_random_uuid(),
  conciliacion_id uuid references public.tienda_conciliaciones(id) on delete restrict,
  reembolso_id uuid references public.tienda_reembolsos(id) on delete restrict,
  storage_path text not null unique,
  nombre_archivo text not null check (char_length(nombre_archivo) between 1 and 150),
  mime text not null check (mime in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  tamano bigint not null check (tamano > 0 and tamano <= 10485760),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint tienda_just_un_padre check ((conciliacion_id is null) <> (reembolso_id is null))
);

-- 2. RLS: lectura con permiso; ninguna escritura directa ---------------------------------------------------------------
alter table public.tienda_reembolsos enable row level security;
alter table public.tienda_reembolso_lineas enable row level security;
alter table public.tienda_movimientos_stock enable row level security;
alter table public.tienda_ajustes_vendedor enable row level security;
alter table public.tienda_liquidaciones_vendedor enable row level security;
alter table public.tienda_liquidacion_items enable row level security;
alter table public.tienda_ajuste_aplicaciones enable row level security;
alter table public.tienda_conciliaciones enable row level security;
alter table public.tienda_justificantes enable row level security;
revoke all on public.tienda_reembolsos, public.tienda_reembolso_lineas, public.tienda_movimientos_stock, public.tienda_ajustes_vendedor,
  public.tienda_liquidaciones_vendedor, public.tienda_liquidacion_items, public.tienda_ajuste_aplicaciones, public.tienda_conciliaciones,
  public.tienda_justificantes from anon, authenticated;
grant select on public.tienda_reembolsos, public.tienda_reembolso_lineas, public.tienda_movimientos_stock, public.tienda_ajustes_vendedor,
  public.tienda_liquidaciones_vendedor, public.tienda_liquidacion_items, public.tienda_ajuste_aplicaciones, public.tienda_conciliaciones,
  public.tienda_justificantes to authenticated;

drop policy if exists "store refunds read" on public.tienda_reembolsos;
create policy "store refunds read" on public.tienda_reembolsos for select to authenticated
  using (public.has_admin_module_permission('store_orders', 'view') or public.has_admin_module_permission('store_finance', 'view'));
drop policy if exists "store refund lines read" on public.tienda_reembolso_lineas;
create policy "store refund lines read" on public.tienda_reembolso_lineas for select to authenticated
  using (public.has_admin_module_permission('store_orders', 'view') or public.has_admin_module_permission('store_finance', 'view'));
drop policy if exists "store stock moves read" on public.tienda_movimientos_stock;
create policy "store stock moves read" on public.tienda_movimientos_stock for select to authenticated
  using (public.has_admin_module_permission('store_articles', 'view') or public.has_admin_module_permission('store_orders', 'view'));
drop policy if exists "store vendor adjustments read" on public.tienda_ajustes_vendedor;
create policy "store vendor adjustments read" on public.tienda_ajustes_vendedor for select to authenticated
  using (public.has_admin_module_permission('store_finance', 'view') or public.has_admin_module_permission('store_finance', 'contributions')
         or public.has_admin_module_permission('store_finance', 'adjust'));
drop policy if exists "store vendor settlements read" on public.tienda_liquidaciones_vendedor;
create policy "store vendor settlements read" on public.tienda_liquidaciones_vendedor for select to authenticated
  using (public.has_admin_module_permission('store_finance', 'view') or public.has_admin_module_permission('store_finance', 'contributions'));
drop policy if exists "store settlement items read" on public.tienda_liquidacion_items;
create policy "store settlement items read" on public.tienda_liquidacion_items for select to authenticated
  using (public.has_admin_module_permission('store_finance', 'view') or public.has_admin_module_permission('store_finance', 'contributions'));
drop policy if exists "store adjustment applications read" on public.tienda_ajuste_aplicaciones;
create policy "store adjustment applications read" on public.tienda_ajuste_aplicaciones for select to authenticated
  using (public.has_admin_module_permission('store_finance', 'view') or public.has_admin_module_permission('store_finance', 'contributions')
         or public.has_admin_module_permission('store_finance', 'adjust'));
drop policy if exists "store reconciliations read" on public.tienda_conciliaciones;
create policy "store reconciliations read" on public.tienda_conciliaciones for select to authenticated
  using (public.has_admin_module_permission('store_finance', 'view') or public.has_admin_module_permission('store_finance', 'contributions'));
drop policy if exists "store receipts metadata read" on public.tienda_justificantes;
create policy "store receipts metadata read" on public.tienda_justificantes for select to authenticated
  using (public.has_admin_module_permission('store_finance', 'receipts') or public.has_admin_module_permission('store_finance', 'settle')
         or public.has_admin_module_permission('store_finance', 'refund'));

-- 3. Inmutabilidad: los registros financieros no se borran; las partidas solo se desactivan al descartar -------------------
create or replace function public.tienda_no_borrar() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Registro financiero: no se elimina; se corrige con una operación compensatoria o una anulación auditada.' using errcode = '42501';
end; $$;
revoke all on function public.tienda_no_borrar() from public, anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['tienda_reembolsos', 'tienda_reembolso_lineas', 'tienda_movimientos_stock', 'tienda_ajustes_vendedor',
                           'tienda_liquidaciones_vendedor', 'tienda_liquidacion_items', 'tienda_ajuste_aplicaciones', 'tienda_conciliaciones',
                           'tienda_justificantes', 'tienda_vendedores', 'tienda_orden_vendedores'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_no_borrar', t);
    execute format('create trigger %I before delete on public.%I for each row execute function public.tienda_no_borrar()', t || '_no_borrar', t);
  end loop;
end $$;

-- Liquidaciones y conciliaciones: importes inmutables; una liquidación confirmada o descartada queda congelada (también para
-- service_role). Las RPC solo cambian estado/compensación mientras la liquidación está preparada.
create or replace function public.tienda_liq_inmutable() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.estado <> 'preparada' then
    raise exception 'La liquidación % está %: no se modifica (corrige con un ajuste).', old.numero, old.estado using errcode = '42501';
  end if;
  if new.numero <> old.numero or new.vendedor_id <> old.vendedor_id or new.aporte_bruto <> old.aporte_bruto
     or new.periodo_desde is distinct from old.periodo_desde or new.periodo_hasta is distinct from old.periodo_hasta
     or new.preparada_at <> old.preparada_at or new.preparada_por is distinct from old.preparada_por then
    raise exception 'Los datos de una liquidación no se modifican.' using errcode = '42501';
  end if;
  return new;
end; $$;
revoke all on function public.tienda_liq_inmutable() from public, anon, authenticated;
drop trigger if exists tienda_liq_inmutable on public.tienda_liquidaciones_vendedor;
create trigger tienda_liq_inmutable before update on public.tienda_liquidaciones_vendedor for each row execute function public.tienda_liq_inmutable();

create or replace function public.tienda_conc_inmutable() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.estado <> 'registrada' or new.estado <> 'anulada'
     or (to_jsonb(new) - array['estado', 'anulada_por', 'anulada_at', 'anulacion_motivo']) <> (to_jsonb(old) - array['estado', 'anulada_por', 'anulada_at', 'anulacion_motivo']) then
    raise exception 'Una conciliación no se modifica: se anula (antes de confirmar) y se registra otra.' using errcode = '42501';
  end if;
  return new;
end; $$;
revoke all on function public.tienda_conc_inmutable() from public, anon, authenticated;
drop trigger if exists tienda_conc_inmutable on public.tienda_conciliaciones;
create trigger tienda_conc_inmutable before update on public.tienda_conciliaciones for each row execute function public.tienda_conc_inmutable();

-- 4. Exigibilidad (DR-45) -------------------------------------------------------------------------------------------
-- Aporte exigible de una operación = Σ líneas (aporte − aporte reembolsado ANTES de liquidar).
create or replace function public.tienda_op_exigible(p_operacion uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(l.aporte - l.reemb_aporte + l.reemb_aporte_liquidado), 0)::numeric(12,2)
    from public.tienda_orden_lineas l where l.orden_vendedor_id = p_operacion;
$$;
revoke all on function public.tienda_op_exigible(uuid) from public, anon, authenticated;

-- Motivo por el que una operación NO es liquidable para un vendedor (null = liquidable).
create or replace function public.tienda_op_no_liquidable(p_operacion uuid, p_vendedor uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare s public.tienda_orden_vendedores%rowtype; liq text;
begin
  select * into s from public.tienda_orden_vendedores where id = p_operacion;
  if not found then return 'no existe'; end if;
  if s.vendedor_id is null then return 'no tiene vendedor asignado (pedido anterior a RC6)'; end if;
  if s.vendedor_id is distinct from p_vendedor then return 'pertenece a otro vendedor'; end if;
  if s.estado_pago not in ('pagado', 'reembolsado_parcial') then return 'no está pagada'; end if;
  if s.estado <> 'entregada' then return 'no está entregada'; end if;
  select lv.numero into liq from public.tienda_liquidacion_items i join public.tienda_liquidaciones_vendedor lv on lv.id = i.liquidacion_id
   where i.orden_vendedor_id = p_operacion and i.activo;
  if found then return 'ya está incluida en la liquidación ' || liq; end if;
  if exists (select 1 from public.tienda_liquidacion_ordenes lo where lo.orden_id = s.orden_id) then return 'ya fue liquidada en RC5'; end if;
  if public.tienda_op_exigible(p_operacion) <= 0 then return 'no tiene aporte exigible'; end if;
  return null;
end; $$;
revoke all on function public.tienda_op_no_liquidable(uuid, uuid) from public, anon, authenticated;

-- Garantía en la base de datos: ninguna partida se crea si la operación no es exigible (también para service_role).
create or replace function public.tienda_validar_partida() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v uuid; motivo text;
begin
  if tg_op = 'UPDATE' then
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
end; $$;
revoke all on function public.tienda_validar_partida() from public, anon, authenticated;
drop trigger if exists tienda_liq_items_validar on public.tienda_liquidacion_items;
create trigger tienda_liq_items_validar before insert or update on public.tienda_liquidacion_items
  for each row execute function public.tienda_validar_partida();

-- Compensaciones: mismo vendedor, solo créditos, nunca por encima del saldo (también para service_role).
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
drop trigger if exists tienda_aplicaciones_validar on public.tienda_ajuste_aplicaciones;
create trigger tienda_aplicaciones_validar before insert or update on public.tienda_ajuste_aplicaciones
  for each row execute function public.tienda_validar_aplicacion();

create or replace function public.tienda_ajuste_saldo(p_ajuste uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select (a.importe - coalesce((select sum(x.importe) from public.tienda_ajuste_aplicaciones x where x.ajuste_id = a.id and x.activo), 0))::numeric(12,2)
    from public.tienda_ajustes_vendedor a where a.id = p_ajuste;
$$;
revoke all on function public.tienda_ajuste_saldo(uuid) from public, anon, authenticated;

-- 5. Reembolsos (DR-46) -------------------------------------------------------------------------------------------
-- p_lineas: [{"linea_id": uuid, "cantidad": n | "importe": n.nn, "tratamiento": "sin_devolucion"|"devolucion_reponer"|"defectuoso"|"cancelacion_previa"}]
create or replace function public.tienda_reembolsar(p_operacion uuid, p_lineas jsonb, p_motivo text, p_referencia text default null,
                                                    p_fecha date default null, p_excepcion text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  exc boolean; s public.tienda_orden_vendedores%rowtype; l public.tienda_orden_lineas%rowtype; e record;
  rid uuid := gen_random_uuid(); liq_conf uuid; liq_prep text; trat text; restante numeric(12,2); m numeric(12,2); cum numeric(12,2);
  n_cum numeric(12,2); d_cum numeric(12,2); i_cum numeric(12,2); a_cum numeric(12,2); rl uuid; repo integer;
  t_sub numeric(12,2) := 0; t_des numeric(12,2) := 0; t_net numeric(12,2) := 0; t_itb numeric(12,2) := 0; t_tot numeric(12,2) := 0; t_apo numeric(12,2) := 0;
  unidades integer := 0; completo boolean; v_tipo text;
begin
  exc := public.tienda_exigir_financiero('refund', p_excepcion);
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indica el motivo del reembolso (mínimo 5 caracteres).' using errcode = '22023'; end if;
  if p_fecha is not null and p_fecha > current_date then raise exception 'La fecha del reembolso no puede ser futura.' using errcode = '22023'; end if;
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) < 1 then raise exception 'Indica al menos una línea a reembolsar.' using errcode = '22023'; end if;
  s := public.tienda_bloquear_operacion(p_operacion);
  if s.estado_pago not in ('pagado', 'reembolsado_parcial') then raise exception 'Solo se reembolsan operaciones pagadas con importe pendiente de reembolsar.'; end if;
  select lv.numero into liq_prep from public.tienda_liquidacion_items i join public.tienda_liquidaciones_vendedor lv on lv.id = i.liquidacion_id
   where i.orden_vendedor_id = s.id and i.activo and lv.estado = 'preparada';
  if found then raise exception 'La operación está en la liquidación preparada %: descártala o confírmala antes de registrar el reembolso.', liq_prep; end if;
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
end; $$;
revoke all on function public.tienda_reembolsar(uuid, jsonb, text, text, date, text) from public, anon;
grant execute on function public.tienda_reembolsar(uuid, jsonb, text, text, date, text) to authenticated;

-- Reembolso total de una operación: todo lo pendiente de cada línea, con un mismo tratamiento de inventario.
create or replace function public.tienda_reembolsar_total(p_operacion uuid, p_motivo text, p_tratamiento text, p_referencia text default null,
                                                          p_fecha date default null, p_excepcion text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare lineas jsonb;
begin
  if p_tratamiento is null then raise exception 'Indica qué ocurre con el inventario (tratamiento).' using errcode = '22023'; end if;
  select jsonb_agg(jsonb_build_object('linea_id', l.id, 'cantidad', l.cantidad - l.cantidad_reembolsada,
           'tratamiento', case when p_tratamiento in ('devolucion_reponer', 'cancelacion_previa') and l.cantidad - l.cantidad_reembolsada = 0 then 'sin_devolucion' else p_tratamiento end)
           || case when l.cantidad - l.cantidad_reembolsada = 0 then jsonb_build_object('cantidad', null, 'importe', l.total - l.reemb_total) else '{}'::jsonb end)
    into lineas
    from public.tienda_orden_lineas l
   where l.orden_vendedor_id = p_operacion and (l.reemb_total < l.total or l.cantidad_reembolsada < l.cantidad);
  if lineas is null then raise exception 'Solo se reembolsan operaciones pagadas con importe pendiente de reembolsar.'; end if;
  return public.tienda_reembolsar(p_operacion, lineas, p_motivo, p_referencia, p_fecha, p_excepcion);
end; $$;
revoke all on function public.tienda_reembolsar_total(uuid, text, text, text, date, text) from public, anon;
grant execute on function public.tienda_reembolsar_total(uuid, text, text, text, date, text) to authenticated;

create or replace function public.tienda_reembolso_ejecutado(p_reembolso uuid, p_referencia text, p_excepcion text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare exc boolean; r public.tienda_reembolsos%rowtype;
begin
  exc := public.tienda_exigir_financiero('refund', p_excepcion);
  if char_length(btrim(coalesce(p_referencia, ''))) < 3 then raise exception 'Indica la referencia del pago del reembolso.' using errcode = '22023'; end if;
  select * into r from public.tienda_reembolsos where id = p_reembolso for update;
  if not found then raise exception 'El reembolso no existe.'; end if;
  if r.ejecutado_at is not null then raise exception 'El reembolso ya consta como ejecutado.'; end if;
  update public.tienda_reembolsos set ejecutado_at = now(), ejecutado_por = auth.uid(), ejecutado_referencia = left(btrim(p_referencia), 300) where id = p_reembolso;
  perform public.tienda_auditar('reembolso.ejecutado', 'tienda_reembolsos', p_reembolso::text, jsonb_build_object('referencia', left(btrim(p_referencia), 300), 'excepcional', exc));
end; $$;
revoke all on function public.tienda_reembolso_ejecutado(uuid, text, text) from public, anon;
grant execute on function public.tienda_reembolso_ejecutado(uuid, text, text) to authenticated;

-- RC5 (misma firma): reembolso TOTAL de todo lo pagado del pedido. Ahora exige store_finance.refund EXPLÍCITO (DR-46/DR-49).
create or replace function public.tienda_reembolsar_orden(p_orden uuid, p_nota text, p_reponer_inventario boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare s record; n integer := 0;
begin
  perform public.tienda_exigir_financiero('refund', null);
  if coalesce(btrim(p_nota), '') = '' then raise exception 'Indica la referencia u observación del reembolso.'; end if;
  perform 1 from public.tienda_ordenes where id = p_orden for update;
  if not found then raise exception 'La orden no existe.'; end if;
  for s in select id, estado from public.tienda_orden_vendedores where orden_id = p_orden and estado_pago in ('pagado', 'reembolsado_parcial') order by referencia loop
    perform public.tienda_reembolsar_total(s.id, case when char_length(btrim(p_nota)) >= 5 then p_nota else 'Reembolso: ' || btrim(p_nota) end,
      case when not p_reponer_inventario then 'sin_devolucion' when s.estado = 'entregada' then 'devolucion_reponer' else 'cancelacion_previa' end);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Solo se reembolsan órdenes pagadas.'; end if;
end; $$;
revoke all on function public.tienda_reembolsar_orden(uuid, text, boolean) from public, anon;
grant execute on function public.tienda_reembolsar_orden(uuid, text, boolean) to authenticated;

-- 6. Liquidaciones por vendedor (DR-45, DR-47) ---------------------------------------------------------------------------
create or replace function public.tienda_liquidables(p_vendedor uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.has_admin_module_permission('store_finance', 'contributions') or public.has_admin_module_permission('store_finance', 'view')
          or public.has_admin_module_permission('store_finance', 'prepare')) then
    raise exception 'No tienes permiso para consultar aportes.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'referencia', s.referencia, 'pedido', o.numero, 'comprador', o.nombre || ' ' || o.apellido,
           'entregada_at', s.entregada_at, 'total', s.total, 'aporte', s.aporte, 'exigible', public.tienda_op_exigible(s.id)) order by s.entregada_at, s.referencia)
      from public.tienda_orden_vendedores s join public.tienda_ordenes o on o.id = s.orden_id
     where s.vendedor_id = p_vendedor and public.tienda_op_no_liquidable(s.id, p_vendedor) is null), '[]'::jsonb);
end; $$;
revoke all on function public.tienda_liquidables(uuid) from public, anon;
grant execute on function public.tienda_liquidables(uuid) to authenticated;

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

create or replace function public.tienda_liquidacion_descartar(p_liquidacion uuid, p_motivo text, p_excepcion text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare exc boolean; lv public.tienda_liquidaciones_vendedor%rowtype;
begin
  exc := public.tienda_exigir_financiero('prepare', p_excepcion);
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indica el motivo del descarte.' using errcode = '22023'; end if;
  select * into lv from public.tienda_liquidaciones_vendedor where id = p_liquidacion for update;
  if not found then raise exception 'La liquidación no existe.'; end if;
  if lv.estado <> 'preparada' then raise exception 'Solo se descartan liquidaciones preparadas (no confirmadas).'; end if;
  if exists (select 1 from public.tienda_conciliaciones where liquidacion_id = p_liquidacion and estado = 'registrada') then
    raise exception 'Anula primero las conciliaciones registradas de esta liquidación.';
  end if;
  update public.tienda_liquidaciones_vendedor set estado = 'descartada', descartada_por = auth.uid(), descartada_at = now(), descarte_motivo = left(btrim(p_motivo), 500)
   where id = p_liquidacion;
  update public.tienda_liquidacion_items set activo = false where liquidacion_id = p_liquidacion and activo;
  update public.tienda_ajuste_aplicaciones set activo = false where liquidacion_id = p_liquidacion and activo;
  perform public.tienda_auditar('liquidacion.descartada', 'tienda_liquidaciones_vendedor', p_liquidacion::text,
    jsonb_build_object('numero', lv.numero, 'motivo', left(btrim(p_motivo), 300), 'excepcional', exc));
end; $$;
revoke all on function public.tienda_liquidacion_descartar(uuid, text, text) from public, anon;
grant execute on function public.tienda_liquidacion_descartar(uuid, text, text) to authenticated;

create or replace function public.tienda_liquidacion_recibido(p_liquidacion uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(equivalente_dop), 0)::numeric(12,2) from public.tienda_conciliaciones where liquidacion_id = p_liquidacion and estado = 'registrada';
$$;
revoke all on function public.tienda_liquidacion_recibido(uuid) from public, anon, authenticated;

create or replace function public.tienda_liquidacion_confirmar(p_liquidacion uuid, p_fecha date default null, p_excepcion text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare exc boolean; lv public.tienda_liquidaciones_vendedor%rowtype; rec numeric(12,2);
begin
  exc := public.tienda_exigir_financiero('settle', p_excepcion);
  select * into lv from public.tienda_liquidaciones_vendedor where id = p_liquidacion for update;
  if not found then raise exception 'La liquidación no existe.'; end if;
  if lv.estado <> 'preparada' then raise exception 'Solo se confirman liquidaciones preparadas.'; end if;
  if coalesce(p_fecha, current_date) > current_date then raise exception 'La fecha de confirmación no puede ser futura.' using errcode = '22023'; end if;
  -- P17: con importe a recibir, debe constar al menos una conciliación con justificante.
  if lv.aporte_neto > 0 and not exists (select 1 from public.tienda_conciliaciones c join public.tienda_justificantes j on j.conciliacion_id = c.id
                                         where c.liquidacion_id = p_liquidacion and c.estado = 'registrada') then
    raise exception 'Para confirmar, registra la conciliación del importe recibido y adjunta su justificante.' using errcode = '23514';
  end if;
  rec := public.tienda_liquidacion_recibido(p_liquidacion);
  update public.tienda_liquidaciones_vendedor set estado = 'confirmada', confirmada_por = auth.uid(), confirmada_at = now(),
         fecha_confirmacion = coalesce(p_fecha, current_date), excepcional_confirmacion = exc where id = p_liquidacion;
  perform public.tienda_auditar('liquidacion.confirmada', 'tienda_liquidaciones_vendedor', p_liquidacion::text, jsonb_build_object(
    'numero', lv.numero, 'neto', lv.aporte_neto, 'recibido_dop', rec, 'diferencia', rec - lv.aporte_neto,
    'misma_persona_que_preparo', lv.preparada_por = auth.uid(), 'excepcional', exc));
end; $$;
revoke all on function public.tienda_liquidacion_confirmar(uuid, date, text) from public, anon;
grant execute on function public.tienda_liquidacion_confirmar(uuid, date, text) to authenticated;

-- 7. Conciliación (DR-48) ---------------------------------------------------------------------------------------------
create or replace function public.tienda_conciliacion_registrar(p_liquidacion uuid, p_datos jsonb, p_excepcion text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  exc boolean; lv public.tienda_liquidaciones_vendedor%rowtype; cid uuid; k text;
  v_moneda text; v_cmon text; v_bruto numeric(14,2); v_com numeric(14,2); v_neto numeric(14,2); v_tc numeric(18,6); v_ref numeric(18,6); v_fecha date;
  campos text[] := array['fecha', 'metodo', 'referencia_bancaria', 'moneda', 'importe_bruto', 'comision', 'comision_moneda', 'importe_neto',
                         'tipo_cambio', 'tipo_cambio_referencia', 'observaciones'];
begin
  exc := public.tienda_exigir_financiero('settle', p_excepcion);
  if jsonb_typeof(p_datos) <> 'object' then raise exception 'Datos de conciliación no válidos.' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_datos) loop
    if not (k = any(campos)) then raise exception 'Campo no admitido: %.', k using errcode = '22023'; end if;
  end loop;
  select * into lv from public.tienda_liquidaciones_vendedor where id = p_liquidacion for update;
  if not found then raise exception 'La liquidación no existe.'; end if;
  if lv.estado = 'descartada' then raise exception 'La liquidación está descartada.'; end if;
  v_fecha := (p_datos ->> 'fecha')::date;
  if v_fecha is null or v_fecha > current_date then raise exception 'Indica la fecha de recepción (no futura).' using errcode = '22023'; end if;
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
    values (p_liquidacion, v_fecha, coalesce(nullif(p_datos ->> 'metodo', ''), 'transferencia'), nullif(left(btrim(coalesce(p_datos ->> 'referencia_bancaria', '')), 200), ''),
      v_moneda, v_bruto, v_com, v_cmon, v_neto, v_tc, v_ref, round(v_bruto * v_tc, 2), round(v_neto * v_tc, 2),
      case when v_cmon = v_moneda then round(v_com * v_tc, 2) when v_cmon = 'DOP' then v_com end,
      case when v_ref is not null then round(v_bruto * (v_tc - v_ref), 2) end,
      nullif(left(btrim(coalesce(p_datos ->> 'observaciones', '')), 1000), ''), exc)
    returning id into cid;
  perform public.tienda_auditar('conciliacion.registrada', 'tienda_conciliaciones', cid::text, jsonb_build_object(
    'liquidacion', lv.numero, 'moneda', v_moneda, 'bruto', v_bruto, 'comision', v_com, 'comision_moneda', v_cmon, 'neto', v_neto,
    'tipo_cambio', v_tc, 'equivalente_dop', round(v_bruto * v_tc, 2), 'excepcional', exc));
  return cid;
end; $$;
revoke all on function public.tienda_conciliacion_registrar(uuid, jsonb, text) from public, anon;
grant execute on function public.tienda_conciliacion_registrar(uuid, jsonb, text) to authenticated;

create or replace function public.tienda_conciliacion_anular(p_conciliacion uuid, p_motivo text, p_excepcion text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare exc boolean; c public.tienda_conciliaciones%rowtype; est text;
begin
  exc := public.tienda_exigir_financiero('settle', p_excepcion);
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indica el motivo de la anulación.' using errcode = '22023'; end if;
  select * into c from public.tienda_conciliaciones where id = p_conciliacion for update;
  if not found then raise exception 'La conciliación no existe.'; end if;
  if c.estado <> 'registrada' then raise exception 'La conciliación ya está anulada.'; end if;
  select estado into est from public.tienda_liquidaciones_vendedor where id = c.liquidacion_id for update;
  if est <> 'preparada' then raise exception 'La liquidación ya está confirmada: las diferencias se documentan con una nueva conciliación, no anulando la anterior.'; end if;
  update public.tienda_conciliaciones set estado = 'anulada', anulada_por = auth.uid(), anulada_at = now(), anulacion_motivo = left(btrim(p_motivo), 500) where id = p_conciliacion;
  perform public.tienda_auditar('conciliacion.anulada', 'tienda_conciliaciones', p_conciliacion::text, jsonb_build_object('motivo', left(btrim(p_motivo), 300), 'excepcional', exc));
end; $$;
revoke all on function public.tienda_conciliacion_anular(uuid, text, text) from public, anon;
grant execute on function public.tienda_conciliacion_anular(uuid, text, text) to authenticated;

-- 8. Justificantes privados -------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('tienda-justificantes', 'tienda-justificantes', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "store receipts upload" on storage.objects;
create policy "store receipts upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'tienda-justificantes' and (storage.foldername(name))[1] in ('conciliaciones', 'reembolsos')
              and (public.has_admin_module_permission('store_finance', 'settle') or public.has_admin_module_permission('store_finance', 'refund')));
drop policy if exists "store receipts read" on storage.objects;
create policy "store receipts read" on storage.objects for select to authenticated
  using (bucket_id = 'tienda-justificantes'
         and (public.has_admin_module_permission('store_finance', 'receipts') or public.has_admin_module_permission('store_finance', 'settle')));
-- Sin políticas de UPDATE ni DELETE: nadie puede sobrescribir ni borrar un justificante desde la API.

create or replace function public.tienda_justificante_registrar(p_tipo text, p_padre uuid, p_ruta text, p_nombre text, p_excepcion text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare exc boolean; obj record; jid uuid; v_mime text; v_tam bigint; nom text;
begin
  if p_tipo = 'conciliacion' then
    exc := public.tienda_exigir_financiero('settle', p_excepcion);
    if not exists (select 1 from public.tienda_conciliaciones where id = p_padre and estado = 'registrada') then raise exception 'La conciliación no existe o está anulada.'; end if;
  elsif p_tipo = 'reembolso' then
    exc := public.tienda_exigir_financiero('refund', p_excepcion);
    if not exists (select 1 from public.tienda_reembolsos where id = p_padre) then raise exception 'El reembolso no existe.'; end if;
  else
    raise exception 'Tipo de justificante no válido.' using errcode = '22023';
  end if;
  if p_ruta !~ ('^' || case when p_tipo = 'conciliacion' then 'conciliaciones' else 'reembolsos' end || '/' || p_padre::text
                || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|jpeg|png|webp)$') then
    raise exception 'Ruta del justificante no válida.' using errcode = '22023';
  end if;
  select o.* into obj from storage.objects o where o.bucket_id = 'tienda-justificantes' and o.name = p_ruta;
  if not found then raise exception 'El archivo no se encontró en el almacenamiento privado.' using errcode = 'P0002'; end if;
  -- Lógica de tres valores: sin owner_id (o con owner nulo) la comparación da NULL; se trata como «no es el propietario».
  if auth.uid() is null or not (coalesce(obj.owner = auth.uid(), false) or coalesce((to_jsonb(obj) ->> 'owner_id') = auth.uid()::text, false)) then
    raise exception 'Solo quien subió el archivo puede registrarlo.' using errcode = '42501';
  end if;
  v_mime := obj.metadata ->> 'mimetype'; v_tam := (obj.metadata ->> 'size')::bigint;
  if v_mime is null or v_mime not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp') then raise exception 'Tipo de archivo no admitido (PDF, JPG, PNG o WebP).' using errcode = '22023'; end if;
  if v_tam is null or v_tam <= 0 or v_tam > 10485760 then raise exception 'El archivo supera 10 MB o está vacío.' using errcode = '22023'; end if;
  nom := left(regexp_replace(btrim(coalesce(p_nombre, '')), '[[:cntrl:]/\\<>]', '', 'g'), 150);
  if nom = '' then nom := 'justificante'; end if;
  insert into public.tienda_justificantes (conciliacion_id, reembolso_id, storage_path, nombre_archivo, mime, tamano)
    values (case when p_tipo = 'conciliacion' then p_padre end, case when p_tipo = 'reembolso' then p_padre end, p_ruta, nom, v_mime, v_tam)
    returning id into jid;
  perform public.tienda_auditar('justificante.registrado', 'tienda_justificantes', jid::text,
    jsonb_build_object('tipo', p_tipo, 'padre', p_padre, 'mime', v_mime, 'tamano', v_tam, 'excepcional', exc));
  return jid;
end; $$;
revoke all on function public.tienda_justificante_registrar(text, uuid, text, text, text) from public, anon;
grant execute on function public.tienda_justificante_registrar(text, uuid, text, text, text) to authenticated;

-- Consulta auditada: devuelve la ruta para pedir una URL firmada de corta duración (Storage aplica su propia política).
create or replace function public.tienda_justificante_acceso(p_justificante uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare j public.tienda_justificantes%rowtype;
begin
  if not (public.has_admin_module_permission('store_finance', 'receipts') or public.has_admin_module_permission('store_finance', 'settle')) then
    raise exception 'No tienes permiso para consultar justificantes.' using errcode = '42501';
  end if;
  select * into j from public.tienda_justificantes where id = p_justificante;
  if not found then raise exception 'El justificante no existe.'; end if;
  perform public.tienda_auditar('justificante.consultado', 'tienda_justificantes', j.id::text, jsonb_build_object('ruta', j.storage_path));
  return j.storage_path;
end; $$;
revoke all on function public.tienda_justificante_acceso(uuid) from public, anon;
grant execute on function public.tienda_justificante_acceso(uuid) to authenticated;

-- 9. RPC de RC5 sustituidas ------------------------------------------------------------------------------------------
-- tienda_liquidar (por pedido, sin exigir entrega) eludiría DR-45: queda inutilizable (misma firma, error explícito).
create or replace function public.tienda_liquidar(p_ordenes uuid[], p_fecha date, p_referencia text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'Función sustituida en RC6 (DR-45/DR-47): las liquidaciones se preparan y confirman por vendedor.' using errcode = '0A000';
end; $$;
revoke all on function public.tienda_liquidar(uuid[], date, text) from public, anon;
grant execute on function public.tienda_liquidar(uuid[], date, text) to authenticated;

-- Aportes listos para liquidar (exigibles: pagados y entregados), por operación. Misma forma que en RC5.
create or replace function public.tienda_aportes_pendientes()
returns table (orden_id uuid, numero text, fecha timestamptz, comprador text, total numeric, aporte numeric, pago_confirmado_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.has_admin_module_permission('store_finance', 'contributions') or public.has_admin_module_permission('store_finance', 'view')) then
    raise exception 'No tienes permiso para consultar aportes.' using errcode = '42501';
  end if;
  return query
    select s.id, s.referencia, o.created_at, o.nombre || ' ' || o.apellido, s.total, public.tienda_op_exigible(s.id), s.pago_confirmado_at
      from public.tienda_orden_vendedores s join public.tienda_ordenes o on o.id = s.orden_id
     where s.vendedor_id is not null and public.tienda_op_no_liquidable(s.id, s.vendedor_id) is null
     order by s.entregada_at;
end; $$;
revoke all on function public.tienda_aportes_pendientes() from public, anon;
grant execute on function public.tienda_aportes_pendientes() to authenticated;

-- 10. Detalle administrativo del pedido (operaciones, reembolsos, liquidación) -------------------------------------------
create or replace function public.tienda_orden_admin(p_orden uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if not public.has_admin_module_permission('store_orders', 'view') then
    raise exception 'No tienes permiso para consultar órdenes.' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'id', o.id, 'numero', o.numero, 'fecha', o.created_at, 'estado', o.estado, 'estado_pago', o.estado_pago, 'moneda', o.moneda,
    'reserva_vence_at', o.reserva_vence_at, 'expirada_at', o.expirada_at, 'cancelacion_motivo', o.cancelacion_motivo,
    'comprador', jsonb_build_object('nombre', o.nombre, 'apellido', o.apellido, 'email', o.email, 'telefono', o.telefono, 'whatsapp', o.whatsapp),
    'observaciones', o.observaciones, 'subtotal', o.subtotal, 'descuento_total', o.descuento_total, 'itbis_total', o.itbis_total,
    'total', o.total, 'aporte_total', o.aporte_total,
    'prorrogas', coalesce((select jsonb_agg(jsonb_build_object('anterior', p.anterior, 'nueva', p.nueva, 'motivo', p.motivo, 'por', p.created_by, 'fecha', p.created_at) order by p.created_at)
                             from public.tienda_reserva_prorrogas p where p.orden_id = o.id), '[]'::jsonb),
    'lineas', coalesce((select jsonb_agg(to_jsonb(l) - 'orden_id' order by l.nombre, l.talla, l.color) from public.tienda_orden_lineas l where l.orden_id = o.id), '[]'::jsonb),
    'operaciones', coalesce((select jsonb_agg(to_jsonb(s) || jsonb_build_object(
        'exigible', public.tienda_op_exigible(s.id),
        'liquidacion', (select jsonb_build_object('id', lv.id, 'numero', lv.numero, 'estado', lv.estado) from public.tienda_liquidacion_items i
                          join public.tienda_liquidaciones_vendedor lv on lv.id = i.liquidacion_id where i.orden_vendedor_id = s.id and i.activo),
        'liquidada_rc5', exists (select 1 from public.tienda_liquidacion_ordenes lo where lo.orden_id = s.orden_id),
        'reembolsos', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at) from public.tienda_reembolsos r where r.orden_vendedor_id = s.id), '[]'::jsonb))
      order by s.referencia) from public.tienda_orden_vendedores s where s.orden_id = o.id), '[]'::jsonb))
    into result from public.tienda_ordenes o where o.id = p_orden;
  return result;
end; $$;
revoke all on function public.tienda_orden_admin(uuid) from public, anon;
grant execute on function public.tienda_orden_admin(uuid) to authenticated;

-- 11. Panel e informes (DR-50) -----------------------------------------------------------------------------------------
-- Base por LÍNEA (una fila por línea vendida): los importes del pedido principal nunca se suman además de los de sus operaciones.
create or replace function public.tienda_lineas_rc6(p_desde date, p_hasta date, p_estado text, p_pago text, p_articulo uuid, p_categoria uuid, p_vendedor uuid)
returns table (linea_id uuid, orden_id uuid, pedido text, fecha timestamptz, comprador text, telefono text, operacion_id uuid, operacion text,
               vendedor_id uuid, vendedor text, legado boolean, articulo_id uuid, sku text, articulo text, categoria text,
               op_estado text, op_pago text, entregada_at timestamptz, liq_estado text, liq_numero text, liquidada_rc5 boolean,
               cantidad integer, precio_unitario numeric, descuento_pct numeric, itbis_pct numeric, aporte_pct numeric,
               subtotal numeric, descuento numeric, venta_neta numeric, itbis numeric, total numeric, aporte numeric,
               cantidad_reembolsada integer, reemb_subtotal numeric, reemb_descuento numeric, reemb_neta numeric, reemb_itbis numeric,
               reemb_total numeric, reemb_aporte numeric, reemb_aporte_liquidado numeric)
language sql stable security definer set search_path = '' as $$
  select l.id, o.id, o.numero, o.created_at, o.nombre || ' ' || o.apellido, o.telefono, s.id, s.referencia,
         s.vendedor_id, coalesce(s.vendedor_nombre, 'Sin vendedor (anterior a RC6)'), s.legado, l.articulo_id, l.sku, l.nombre, l.categoria,
         s.estado, s.estado_pago, s.entregada_at, li.estado, li.numero, lo.orden_id is not null,
         l.cantidad, l.precio_unitario, l.descuento_pct, l.itbis_pct, l.aporte_pct,
         l.subtotal, l.descuento, l.venta_neta, l.itbis, l.total, l.aporte,
         l.cantidad_reembolsada, l.reemb_subtotal, l.reemb_descuento, l.reemb_neta, l.reemb_itbis, l.reemb_total, l.reemb_aporte, l.reemb_aporte_liquidado
    from public.tienda_orden_lineas l
    join public.tienda_orden_vendedores s on s.id = l.orden_vendedor_id
    join public.tienda_ordenes o on o.id = l.orden_id
    join public.tienda_articulos a on a.id = l.articulo_id
    left join lateral (select lv.estado, lv.numero from public.tienda_liquidacion_items i join public.tienda_liquidaciones_vendedor lv on lv.id = i.liquidacion_id
                        where i.orden_vendedor_id = s.id and i.activo) li on true
    left join public.tienda_liquidacion_ordenes lo on lo.orden_id = o.id
   where (p_desde is null or o.created_at >= p_desde::timestamptz)
     and (p_hasta is null or o.created_at < (p_hasta + 1)::timestamptz)
     and (p_estado is null or s.estado = p_estado)
     and (p_pago is null or s.estado_pago = p_pago)
     and (p_articulo is null or l.articulo_id = p_articulo)
     and (p_categoria is null or a.categoria_id = p_categoria)
     and (p_vendedor is null or s.vendedor_id = p_vendedor);
$$;
revoke all on function public.tienda_lineas_rc6(date, date, text, text, uuid, uuid, uuid) from public, anon, authenticated;

-- Estado del aporte de una línea/operación (para informes).
create or replace function public.tienda_estado_aporte(p_estado text, p_pago text, p_liq text, p_rc5 boolean) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_estado = 'expirada' or (p_estado = 'cancelada' and p_pago = 'pendiente') then 'sin aporte'
    when p_pago = 'pendiente' then 'estimado'
    when p_rc5 then 'liquidado (RC5)'
    when p_liq = 'confirmada' then 'liquidado'
    when p_liq = 'preparada' then 'en liquidación'
    when p_pago = 'reembolsado' and p_estado <> 'entregada' then 'sin aporte'
    when p_estado = 'entregada' then 'exigible'
    else 'devengado' end;
$$;
revoke all on function public.tienda_estado_aporte(text, text, text, boolean) from public, anon;

drop function if exists public.tienda_dashboard(date, date, text, text, uuid, uuid);
create or replace function public.tienda_dashboard(p_desde date default null, p_hasta date default null, p_estado text default null,
                                                   p_pago text default null, p_articulo uuid default null, p_categoria uuid default null,
                                                   p_vendedor uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb; a jsonb; liqs jsonb; aj jsonb; legado jsonb;
begin
  perform public.tienda_exigir_finanzas('view');
  with f as (select *, (op_estado = 'expirada' or (op_estado = 'cancelada' and op_pago = 'pendiente')) as excl,
                    (aporte - reemb_aporte + reemb_aporte_liquidado) as vivo
               from public.tienda_lineas_rc6(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria, p_vendedor))
  select jsonb_build_object(
      'ordenes', jsonb_build_object(
        'total', (select count(distinct o.id) from public.tienda_ordenes o where o.id in (select orden_id from f)),
        'recibidas', (select count(*) from public.tienda_ordenes o where o.id in (select orden_id from f) and o.estado = 'recibida'),
        'en_proceso', (select count(*) from public.tienda_ordenes o where o.id in (select orden_id from f) and o.estado = 'en_proceso'),
        'completadas', (select count(*) from public.tienda_ordenes o where o.id in (select orden_id from f) and o.estado = 'completada'),
        'entregadas', (select count(*) from public.tienda_ordenes o where o.id in (select orden_id from f) and o.estado = 'entregada'),
        'canceladas', (select count(*) from public.tienda_ordenes o where o.id in (select orden_id from f) and o.estado = 'cancelada'),
        'expiradas', (select count(*) from public.tienda_ordenes o where o.id in (select orden_id from f) and o.estado = 'expirada')),
      'operaciones', jsonb_build_object('total', count(distinct operacion_id),
        'pendientes_pago', count(distinct operacion_id) filter (where op_pago = 'pendiente' and not excl),
        'pagadas_sin_entregar', count(distinct operacion_id) filter (where op_pago in ('pagado', 'reembolsado_parcial') and op_estado <> 'entregada'),
        'entregadas', count(distinct operacion_id) filter (where op_estado = 'entregada'),
        'canceladas', count(distinct operacion_id) filter (where op_estado = 'cancelada'),
        'expiradas', count(distinct operacion_id) filter (where op_estado = 'expirada')),
      'ventas_registradas', coalesce(sum(total) filter (where not excl), 0),
      'ventas_pendientes_pago', coalesce(sum(total) filter (where op_pago = 'pendiente' and not excl), 0),
      'ventas_pagadas', coalesce(sum(total - reemb_total) filter (where op_pago <> 'pendiente'), 0),
      'ventas_entregadas', coalesce(sum(total - reemb_total) filter (where op_estado = 'entregada'), 0),
      'ventas_canceladas', coalesce(sum(total) filter (where excl), 0),
      'reembolsos', coalesce(sum(reemb_total), 0),
      'total_descuentos', coalesce(sum(descuento - reemb_descuento) filter (where not excl), 0),
      'total_itbis', coalesce(sum(itbis - reemb_itbis) filter (where not excl), 0),
      'aportes_base', jsonb_build_object(
        -- Aporte vigente de lo pagado, neto de reembolsos (lo liquidado y reembolsado después se ve como crédito del vendedor).
        'neto_vigente', coalesce(sum(aporte - reemb_aporte) filter (where op_pago <> 'pendiente' and not excl), 0),
        'estimado', coalesce(sum(aporte) filter (where op_pago = 'pendiente' and not excl), 0),
        'devengado', coalesce(sum(vivo) filter (where op_pago in ('pagado', 'reembolsado_parcial') and op_estado <> 'entregada' and not liquidada_rc5), 0),
        'exigible', coalesce(sum(vivo) filter (where op_pago <> 'pendiente' and op_estado = 'entregada' and not liquidada_rc5), 0),
        'pendiente_liquidacion', coalesce(sum(vivo) filter (where op_pago <> 'pendiente' and op_estado = 'entregada' and liq_estado is null and not liquidada_rc5 and vendedor_id is not null), 0),
        'sin_vendedor', coalesce(sum(vivo) filter (where op_pago <> 'pendiente' and op_estado = 'entregada' and vendedor_id is null and not liquidada_rc5), 0),
        'en_liquidacion', coalesce(sum(vivo) filter (where liq_estado = 'preparada'), 0),
        'liquidado', coalesce(sum(vivo) filter (where liq_estado = 'confirmada'), 0),
        'liquidado_rc5', coalesce(sum(aporte) filter (where liquidada_rc5 and op_pago <> 'pendiente'), 0)))
    into r from f;
  a := r -> 'aportes_base';
  -- Ajustes, liquidaciones y conciliaciones: por vendedor y por fecha del propio registro.
  select jsonb_build_object(
      'creditos', coalesce(sum(importe) filter (where tipo = 'credito_vendedor'), 0),
      'reducciones', coalesce(sum(importe) filter (where tipo = 'reduccion_exigible'), 0),
      'saldo_favor_vendedores', coalesce(sum(public.tienda_ajuste_saldo(id)) filter (where tipo = 'credito_vendedor'), 0))
    into aj from public.tienda_ajustes_vendedor
   where (p_vendedor is null or vendedor_id = p_vendedor)
     and (p_desde is null or created_at >= p_desde::timestamptz) and (p_hasta is null or created_at < (p_hasta + 1)::timestamptz);
  select jsonb_build_object(
      'preparadas', count(*) filter (where estado = 'preparada'), 'confirmadas', count(*) filter (where estado = 'confirmada'),
      'neto_confirmado', coalesce(sum(aporte_neto) filter (where estado = 'confirmada'), 0),
      'ajustes_compensados', coalesce(sum(ajustes_aplicados) filter (where estado = 'confirmada'), 0),
      'recibido', coalesce(sum(public.tienda_liquidacion_recibido(id)) filter (where estado in ('preparada', 'confirmada')), 0),
      'saldo_pendiente', coalesce(sum(greatest(aporte_neto - public.tienda_liquidacion_recibido(id), 0)) filter (where estado = 'confirmada'), 0)::numeric(12,2),
      'diferencias', coalesce(sum(public.tienda_liquidacion_recibido(id) - aporte_neto) filter (where estado = 'confirmada'), 0))
    into liqs from public.tienda_liquidaciones_vendedor
   where (p_vendedor is null or vendedor_id = p_vendedor)
     and (p_desde is null or preparada_at >= p_desde::timestamptz) and (p_hasta is null or preparada_at < (p_hasta + 1)::timestamptz);
  select jsonb_build_object('liquidado_rc5', coalesce((select sum(importe_total) from public.tienda_liquidaciones), 0),
                            'ajustes_rc5', coalesce((select sum(importe) from public.tienda_ajustes), 0)) into legado;
  return (r - 'aportes_base') || jsonb_build_object(
    'aportes', a || jsonb_build_object(
        'ajustes_credito', aj -> 'creditos', 'reducciones_por_reembolso', aj -> 'reducciones', 'saldo_favor_vendedores', aj -> 'saldo_favor_vendedores',
        'recibido', liqs -> 'recibido', 'saldo_pendiente', liqs -> 'saldo_pendiente', 'diferencias_conciliacion', liqs -> 'diferencias',
        -- Claves de RC5 (compatibilidad): confirmado = pagado vivo; pendiente_entrega = pagado sin liquidar; entregado = liquidado.
        'confirmado', (a ->> 'neto_vigente')::numeric,
        'pendiente_entrega', (a ->> 'devengado')::numeric + (a ->> 'pendiente_liquidacion')::numeric + (a ->> 'en_liquidacion')::numeric + (a ->> 'sin_vendedor')::numeric,
        'entregado', (a ->> 'liquidado')::numeric + (a ->> 'liquidado_rc5')::numeric,
        'ajustes_por_reembolso', ((legado ->> 'ajustes_rc5')::numeric - (aj ->> 'creditos')::numeric)::numeric(12,2)),
    'liquidaciones', liqs, 'legado_rc5', legado);
end; $$;
revoke all on function public.tienda_dashboard(date, date, text, text, uuid, uuid, uuid) from public, anon;
grant execute on function public.tienda_dashboard(date, date, text, text, uuid, uuid, uuid) to authenticated;

drop function if exists public.tienda_reporte(date, date, text, text, uuid, uuid, boolean);
create or replace function public.tienda_reporte(p_desde date default null, p_hasta date default null, p_estado text default null,
                                                 p_pago text default null, p_articulo uuid default null, p_categoria uuid default null,
                                                 p_para_exportar boolean default false, p_vendedor uuid default null, p_tipo text default 'pedidos')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  perform public.tienda_exigir_finanzas(case when p_para_exportar then 'export' else 'view' end);
  if p_tipo = 'pedidos' then
    select jsonb_agg(row order by (row ->> 'fecha') desc) into res from (
      select jsonb_build_object('numero', f.pedido, 'fecha', f.fecha, 'comprador', f.comprador, 'telefono', f.telefono,
        'estado', o.estado, 'estado_pago', o.estado_pago, 'operaciones', count(distinct f.operacion_id),
        'subtotal', sum(f.subtotal), 'descuento', sum(f.descuento), 'itbis', sum(f.itbis), 'total', sum(f.total), 'reembolsado', sum(f.reemb_total),
        -- Aporte vigente (neto de reembolsos); lo ya liquidado y después reembolsado figura en el informe de ajustes (crédito).
        'aporte', sum(case when f.op_estado = 'expirada' or (f.op_estado = 'cancelada' and f.op_pago = 'pendiente') then 0 else f.aporte - f.reemb_aporte end),
        -- Vocabulario de RC5 (compatibilidad de la web/app y de las exportaciones existentes).
        'aporte_tipo', case when o.estado in ('cancelada', 'expirada') or o.estado_pago = 'reembolsado' then 'sin aporte' when o.estado_pago = 'pendiente' then 'estimado'
                            when bool_or(f.liq_estado = 'confirmada' or f.liquidada_rc5) then 'entregado' else 'confirmado' end,
        -- Vocabulario de RC6 (DR-45): estimado, devengado, exigible, en liquidación, liquidado, sin aporte; «mixto» si sus operaciones difieren.
        'estado_aporte', case when count(distinct public.tienda_estado_aporte(f.op_estado, f.op_pago, f.liq_estado, f.liquidada_rc5)) = 1
                            then min(public.tienda_estado_aporte(f.op_estado, f.op_pago, f.liq_estado, f.liquidada_rc5)) else 'mixto' end) as row
        from public.tienda_lineas_rc6(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria, p_vendedor) f
        join public.tienda_ordenes o on o.id = f.orden_id
       group by f.orden_id, f.pedido, f.fecha, f.comprador, f.telefono, o.estado, o.estado_pago) q;
  elsif p_tipo = 'operaciones' then
    select jsonb_agg(row order by (row ->> 'fecha') desc, row ->> 'referencia') into res from (
      select jsonb_build_object('referencia', f.operacion, 'pedido', f.pedido, 'fecha', f.fecha, 'comprador', f.comprador, 'vendedor', f.vendedor,
        'estado', f.op_estado, 'estado_pago', f.op_pago, 'entregada_at', f.entregada_at,
        'subtotal', sum(f.subtotal), 'descuento', sum(f.descuento), 'venta_neta', sum(f.venta_neta), 'itbis', sum(f.itbis), 'total', sum(f.total),
        'reembolsado', sum(f.reemb_total), 'aporte', sum(f.aporte), 'aporte_vivo', sum(f.aporte - f.reemb_aporte + f.reemb_aporte_liquidado),
        'estado_aporte', public.tienda_estado_aporte(f.op_estado, f.op_pago, f.liq_estado, f.liquidada_rc5), 'liquidacion', f.liq_numero) as row
        from public.tienda_lineas_rc6(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria, p_vendedor) f
       group by f.operacion_id, f.operacion, f.pedido, f.fecha, f.comprador, f.vendedor, f.op_estado, f.op_pago, f.entregada_at, f.liq_estado, f.liq_numero, f.liquidada_rc5) q;
  elsif p_tipo = 'lineas' then
    select jsonb_agg(jsonb_build_object('pedido', f.pedido, 'fecha', f.fecha, 'operacion', f.operacion, 'vendedor', f.vendedor, 'sku', f.sku, 'articulo', f.articulo,
        'categoria', f.categoria, 'cantidad', f.cantidad, 'precio_unitario', f.precio_unitario, 'descuento_pct', f.descuento_pct, 'itbis_pct', f.itbis_pct,
        'aporte_pct', f.aporte_pct, 'subtotal', f.subtotal, 'descuento', f.descuento, 'venta_neta', f.venta_neta, 'itbis', f.itbis, 'total', f.total,
        'aporte', f.aporte, 'cantidad_reembolsada', f.cantidad_reembolsada, 'reembolsado', f.reemb_total, 'aporte_reembolsado', f.reemb_aporte,
        'estado_aporte', public.tienda_estado_aporte(f.op_estado, f.op_pago, f.liq_estado, f.liquidada_rc5)) order by f.fecha desc, f.operacion, f.sku) into res
      from public.tienda_lineas_rc6(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria, p_vendedor) f;
  elsif p_tipo = 'articulos' then
    select jsonb_agg(row order by row ->> 'articulo') into res from (
      select jsonb_build_object('sku', f.sku, 'articulo', f.articulo, 'vendedor', f.vendedor,
        'unidades', sum(f.cantidad) filter (where not (f.op_estado = 'expirada' or (f.op_estado = 'cancelada' and f.op_pago = 'pendiente'))),
        'unidades_reembolsadas', sum(f.cantidad_reembolsada), 'venta_neta', sum(f.venta_neta - f.reemb_neta) filter (where f.op_pago <> 'pendiente'),
        'itbis', sum(f.itbis - f.reemb_itbis) filter (where f.op_pago <> 'pendiente'), 'total_pagado', sum(f.total - f.reemb_total) filter (where f.op_pago <> 'pendiente'),
        'reembolsado', sum(f.reemb_total), 'aporte', sum(f.aporte - f.reemb_aporte + f.reemb_aporte_liquidado) filter (where f.op_pago <> 'pendiente')) as row
        from public.tienda_lineas_rc6(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria, p_vendedor) f
       group by f.articulo_id, f.sku, f.articulo, f.vendedor) q;
  elsif p_tipo = 'vendedores' or p_tipo = 'saldos' then
    select jsonb_agg(row order by row ->> 'codigo') into res from (
      select jsonb_build_object('codigo', v.codigo, 'vendedor', v.nombre_comercial, 'activo', v.activo,
        'operaciones', (select count(distinct f.operacion_id) from public.tienda_lineas_rc6(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria, v.id) f),
        'ventas_pagadas', coalesce((select sum(f.total - f.reemb_total) from public.tienda_lineas_rc6(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria, v.id) f where f.op_pago <> 'pendiente'), 0),
        'reembolsos', coalesce((select sum(f.reemb_total) from public.tienda_lineas_rc6(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria, v.id) f), 0),
        'aporte_exigible', coalesce((select sum(f.aporte - f.reemb_aporte + f.reemb_aporte_liquidado) from public.tienda_lineas_rc6(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria, v.id) f
                                      where f.op_pago <> 'pendiente' and f.op_estado = 'entregada'), 0),
        'pendiente_liquidacion', coalesce((select sum(f.aporte - f.reemb_aporte + f.reemb_aporte_liquidado) from public.tienda_lineas_rc6(p_desde, p_hasta, p_estado, p_pago, p_articulo, p_categoria, v.id) f
                                      where f.op_pago <> 'pendiente' and f.op_estado = 'entregada' and f.liq_estado is null), 0),
        'liquidado_neto', coalesce((select sum(aporte_neto) from public.tienda_liquidaciones_vendedor where vendedor_id = v.id and estado = 'confirmada'), 0),
        'recibido', coalesce((select sum(public.tienda_liquidacion_recibido(id)) from public.tienda_liquidaciones_vendedor where vendedor_id = v.id and estado in ('preparada', 'confirmada')), 0),
        'saldo_pendiente', coalesce((select sum(greatest(aporte_neto - public.tienda_liquidacion_recibido(id), 0))::numeric(12,2) from public.tienda_liquidaciones_vendedor where vendedor_id = v.id and estado = 'confirmada'), 0),
        'saldo_favor_vendedor', coalesce((select sum(public.tienda_ajuste_saldo(id)) from public.tienda_ajustes_vendedor where vendedor_id = v.id and tipo = 'credito_vendedor'), 0)) as row
        from public.tienda_vendedores v where p_vendedor is null or v.id = p_vendedor) q;
  elsif p_tipo = 'reembolsos' then
    select jsonb_agg(jsonb_build_object('fecha', r.fecha, 'registrado', r.created_at, 'operacion', s.referencia, 'vendedor', coalesce(s.vendedor_nombre, 'Sin vendedor'),
        'tipo', r.tipo, 'motivo', r.motivo, 'referencia', r.referencia, 'subtotal', r.subtotal, 'descuento', r.descuento, 'venta_neta', r.venta_neta,
        'itbis', r.itbis, 'total', r.total, 'aporte', r.aporte, 'aporte_ya_liquidado', r.aporte_ya_liquidado, 'ejecutado', r.ejecutado_at is not null,
        'excepcional', r.excepcional) order by r.created_at desc) into res
      from public.tienda_reembolsos r join public.tienda_orden_vendedores s on s.id = r.orden_vendedor_id
     where (p_vendedor is null or r.vendedor_id = p_vendedor) and (p_desde is null or r.fecha >= p_desde) and (p_hasta is null or r.fecha <= p_hasta);
  elsif p_tipo = 'ajustes' then
    select jsonb_agg(jsonb_build_object('fecha', a.created_at, 'vendedor', coalesce(v.nombre_comercial, 'Sin vendedor'), 'operacion', s.referencia, 'tipo', a.tipo,
        'importe', a.importe, 'aplicado', case when a.tipo = 'credito_vendedor' then a.importe - public.tienda_ajuste_saldo(a.id) else a.importe end,
        'saldo', case when a.tipo = 'credito_vendedor' then public.tienda_ajuste_saldo(a.id) else 0 end, 'motivo', a.motivo) order by a.created_at desc) into res
      from public.tienda_ajustes_vendedor a join public.tienda_orden_vendedores s on s.id = a.orden_vendedor_id left join public.tienda_vendedores v on v.id = a.vendedor_id
     where (p_vendedor is null or a.vendedor_id = p_vendedor) and (p_desde is null or a.created_at >= p_desde::timestamptz) and (p_hasta is null or a.created_at < (p_hasta + 1)::timestamptz);
  elsif p_tipo = 'liquidaciones' then
    select jsonb_agg(jsonb_build_object('numero', lv.numero, 'vendedor', v.nombre_comercial, 'estado', lv.estado, 'periodo_desde', lv.periodo_desde, 'periodo_hasta', lv.periodo_hasta,
        'preparada_at', lv.preparada_at, 'confirmada_at', lv.confirmada_at, 'fecha_confirmacion', lv.fecha_confirmacion,
        'operaciones', (select count(*) from public.tienda_liquidacion_items i where i.liquidacion_id = lv.id and (i.activo or lv.estado = 'descartada')),
        'aporte_bruto', lv.aporte_bruto, 'ajustes_aplicados', lv.ajustes_aplicados, 'aporte_neto', lv.aporte_neto,
        'recibido_dop', public.tienda_liquidacion_recibido(lv.id), 'diferencia', public.tienda_liquidacion_recibido(lv.id) - lv.aporte_neto,
        'saldo_pendiente', greatest(lv.aporte_neto - public.tienda_liquidacion_recibido(lv.id), 0)::numeric(12,2),
        'excepcional', lv.excepcional_preparacion or lv.excepcional_confirmacion) order by lv.preparada_at desc) into res
      from public.tienda_liquidaciones_vendedor lv join public.tienda_vendedores v on v.id = lv.vendedor_id
     where (p_vendedor is null or lv.vendedor_id = p_vendedor) and (p_desde is null or lv.preparada_at >= p_desde::timestamptz) and (p_hasta is null or lv.preparada_at < (p_hasta + 1)::timestamptz);
  elsif p_tipo = 'conciliaciones' then
    select jsonb_agg(jsonb_build_object('fecha', c.fecha, 'liquidacion', lv.numero, 'vendedor', v.nombre_comercial, 'metodo', c.metodo, 'referencia_bancaria', c.referencia_bancaria,
        'moneda', c.moneda, 'importe_bruto', c.importe_bruto, 'comision', c.comision, 'comision_moneda', c.comision_moneda, 'importe_neto', c.importe_neto,
        'tipo_cambio', c.tipo_cambio, 'equivalente_dop', c.equivalente_dop, 'equivalente_neto_dop', c.equivalente_neto_dop, 'comision_dop', c.comision_dop,
        'tipo_cambio_referencia', c.tipo_cambio_referencia, 'diferencia_cambio_dop', c.diferencia_cambio_dop, 'estado', c.estado,
        'justificantes', (select count(*) from public.tienda_justificantes j where j.conciliacion_id = c.id)) order by c.fecha desc) into res
      from public.tienda_conciliaciones c join public.tienda_liquidaciones_vendedor lv on lv.id = c.liquidacion_id join public.tienda_vendedores v on v.id = lv.vendedor_id
     where (p_vendedor is null or lv.vendedor_id = p_vendedor) and (p_desde is null or c.fecha >= p_desde) and (p_hasta is null or c.fecha <= p_hasta);
  else
    raise exception 'Tipo de informe no válido.' using errcode = '22023';
  end if;
  if p_para_exportar then
    perform public.tienda_auditar('informe.exportado', 'tienda_reporte', p_tipo, jsonb_build_object('desde', p_desde, 'hasta', p_hasta, 'vendedor', p_vendedor, 'filas', jsonb_array_length(coalesce(res, '[]'::jsonb))));
  end if;
  return coalesce(res, '[]'::jsonb);
end; $$;
revoke all on function public.tienda_reporte(date, date, text, text, uuid, uuid, boolean, uuid, text) from public, anon;
grant execute on function public.tienda_reporte(date, date, text, text, uuid, uuid, boolean, uuid, text) to authenticated;
