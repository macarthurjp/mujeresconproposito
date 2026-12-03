-- Tienda Solidaria · RC7 (2/3): doble validación obligatoria (DEC-2) y conciliación parcial con regularizaciones (DEC-3).
-- Migración INCREMENTAL: no modifica migraciones anteriores. Las fórmulas de línea, reembolso y compensación FIFO NO cambian.
--
-- Ciclo de una liquidación por vendedor (estados reutilizados y ampliados):
--   preparada (= pendiente de validación) ──validar (OTRA persona, settle)──▶ validada ──cobros validados──▶ conciliada_parcial
--        │  ▲                                    │                                     │
--        │  └──reenviar (sin cambios)── devuelta ◀┘ devolver (motivo) / modificación material (reembolso)
--        └──descartar──▶ descartada                                                      └──cerrar (OTRA persona que el preparador;
--                                                                                          pendiente 0, exceso tratado) ──▶ confirmada
--  * «Borrador» no se persiste: es la selección previa en la pantalla; al preparar, la liquidación queda pendiente de validación.
--  * Quien prepara NUNCA valida ni cierra su liquidación (tenga los permisos que tenga, sea o no superadministrador, por
--    cualquier interfaz o por la API). Quien registra un cobro no lo valida. Quien propone una regularización no la aprueba.
--  * Cobros: varios por liquidación, cada uno con su justificante y su validación. Solo cuentan los VALIDADOS.
--    esperado = aporte neto (DOP, no cambia por el tipo de cambio)
--    cubierto = Σ equivalente DOP de cobros validados + Σ regularizaciones de diferencia aprobadas
--    pendiente = max(esperado − cubierto, 0) · exceso = max(Σ validados − esperado, 0) (nunca se apropia como aporte)
--    Se cierra solo con pendiente 0, exceso tratado (devuelto o crédito a favor del vendedor), sin cobros ni regularizaciones
--    pendientes de validar. Las comisiones se registran aparte y no se descuentan (quién las soporta: pendiente de DR-10, Q6).
--  * Liquidaciones confirmadas antes de RC7: registros históricos (doble_validacion = false), sin aprobaciones inventadas.

-- 1. Liquidaciones: estados y responsables -----------------------------------------------------------------------------
do $$ declare c text; begin
  select conname into c from pg_constraint where conrelid = 'public.tienda_liquidaciones_vendedor'::regclass and contype = 'c'
     and pg_get_constraintdef(oid) like '%estado%preparada%confirmada%descartada%' and conname <> 'tienda_liq_confirmada';
  if c is not null then execute format('alter table public.tienda_liquidaciones_vendedor drop constraint %I', c); end if;
end $$;
alter table public.tienda_liquidaciones_vendedor add constraint tienda_liq_estado_rc7
  check (estado in ('preparada', 'devuelta', 'validada', 'conciliada_parcial', 'confirmada', 'descartada'));
alter table public.tienda_liquidaciones_vendedor add column if not exists doble_validacion boolean not null default true;
alter table public.tienda_liquidaciones_vendedor add column if not exists validada_por uuid;
alter table public.tienda_liquidaciones_vendedor add column if not exists validada_at timestamptz;
alter table public.tienda_liquidaciones_vendedor add column if not exists devuelta_por uuid;
alter table public.tienda_liquidaciones_vendedor add column if not exists devuelta_at timestamptz;
alter table public.tienda_liquidaciones_vendedor add column if not exists devolucion_motivo text check (devolucion_motivo is null or char_length(devolucion_motivo) <= 500);
alter table public.tienda_liquidaciones_vendedor add column if not exists reenviada_por uuid;
alter table public.tienda_liquidaciones_vendedor add column if not exists reenviada_at timestamptz;
alter table public.tienda_liquidaciones_vendedor add column if not exists revisiones integer not null default 0;

-- Antes de RC7 nadie validaba: las confirmadas quedan como históricas (sin doble validación). Las vivas siguen el nuevo ciclo.
alter table public.tienda_liquidaciones_vendedor disable trigger tienda_liq_inmutable;
update public.tienda_liquidaciones_vendedor set doble_validacion = false where estado = 'confirmada';
alter table public.tienda_liquidaciones_vendedor enable trigger tienda_liq_inmutable;

alter table public.tienda_liquidaciones_vendedor add constraint tienda_liq_dos_personas check (
  (validada_por is null or (validada_por <> preparada_por and validada_por is distinct from reenviada_por))
  and (estado <> 'confirmada' or not doble_validacion or (confirmada_por <> preparada_por and confirmada_por is distinct from reenviada_por and validada_por is not null)));

-- Inmutabilidad: importes y autoría fijos; solo cambian estado y responsables por las transiciones permitidas.
create or replace function public.tienda_liq_inmutable() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.estado in ('confirmada', 'descartada') then
    raise exception 'La liquidación % está %: no se modifica (corrige con un ajuste).', old.numero, old.estado using errcode = '42501';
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
end; $$;
revoke all on function public.tienda_liq_inmutable() from public, anon, authenticated;

-- 2. Cobros (reutiliza tienda_conciliaciones: un registro por cobro) -----------------------------------------------------
do $$ declare c text; begin
  select conname into c from pg_constraint where conrelid = 'public.tienda_conciliaciones'::regclass and contype = 'c'
     and pg_get_constraintdef(oid) like '%estado%registrada%anulada%';
  if c is not null then execute format('alter table public.tienda_conciliaciones drop constraint %I', c); end if;
end $$;
alter table public.tienda_conciliaciones add constraint tienda_conc_estado_rc7 check (estado in ('registrada', 'validada', 'rechazada', 'anulada'));
alter table public.tienda_conciliaciones add column if not exists validada_por uuid;
alter table public.tienda_conciliaciones add column if not exists validada_at timestamptz;
alter table public.tienda_conciliaciones add column if not exists rechazada_por uuid;
alter table public.tienda_conciliaciones add column if not exists rechazada_at timestamptz;
alter table public.tienda_conciliaciones add column if not exists rechazo_motivo text check (rechazo_motivo is null or char_length(rechazo_motivo) <= 500);
alter table public.tienda_conciliaciones add constraint tienda_conc_dos_personas check (validada_por is null or validada_por <> created_by);
create index if not exists tienda_conc_ref_idx on public.tienda_conciliaciones (upper(btrim(referencia_bancaria))) where referencia_bancaria is not null;

create or replace function public.tienda_conc_inmutable() returns trigger language plpgsql set search_path = '' as $$
declare cambiables text[] := array['estado', 'anulada_por', 'anulada_at', 'anulacion_motivo', 'validada_por', 'validada_at', 'rechazada_por', 'rechazada_at', 'rechazo_motivo'];
begin
  if (to_jsonb(new) - cambiables) <> (to_jsonb(old) - cambiables)
     or not ((old.estado = 'registrada' and new.estado in ('validada', 'rechazada', 'anulada')) or (old.estado = 'validada' and new.estado = 'anulada')) then
    raise exception 'Un cobro no se modifica: se valida, se rechaza o se anula (con motivo) y se registra otro.' using errcode = '42501';
  end if;
  return new;
end; $$;
revoke all on function public.tienda_conc_inmutable() from public, anon, authenticated;

-- 3. Regularizaciones (diferencias y tratamiento del exceso) -------------------------------------------------------------
create table if not exists public.tienda_regularizaciones (
  id uuid primary key default gen_random_uuid(),
  liquidacion_id uuid not null references public.tienda_liquidaciones_vendedor(id) on delete restrict,
  vendedor_id uuid not null references public.tienda_vendedores(id) on delete restrict,
  tipo text not null check (tipo in ('diferencia', 'exceso_devolucion', 'exceso_credito')),
  importe numeric(12,2) not null check (importe > 0),
  motivo text not null check (char_length(btrim(motivo)) between 15 and 1000),
  estado text not null default 'propuesta' check (estado in ('propuesta', 'aprobada', 'rechazada', 'anulada')),
  propuesta_por uuid not null default auth.uid(),
  propuesta_at timestamptz not null default now(),
  resuelta_por uuid,
  resuelta_at timestamptz,
  resolucion_motivo text check (resolucion_motivo is null or char_length(resolucion_motivo) <= 500),
  ajuste_id uuid,
  constraint tienda_reg_dos_personas check (resuelta_por is null or estado = 'anulada' or resuelta_por <> propuesta_por)
);
create index if not exists tienda_reg_liq_idx on public.tienda_regularizaciones (liquidacion_id, estado);
-- Sin duplicados: una sola regularización en curso por liquidación.
create unique index if not exists tienda_reg_una_propuesta on public.tienda_regularizaciones (liquidacion_id) where estado = 'propuesta';

alter table public.tienda_regularizaciones enable row level security;
revoke all on public.tienda_regularizaciones from anon, authenticated;
grant select on public.tienda_regularizaciones to authenticated;
drop policy if exists "store regularizations read" on public.tienda_regularizaciones;
create policy "store regularizations read" on public.tienda_regularizaciones for select to authenticated
  using (public.has_admin_module_permission('store_finance', 'view') or public.has_admin_module_permission('store_finance', 'contributions'));
drop trigger if exists tienda_regularizaciones_no_borrar on public.tienda_regularizaciones;
create trigger tienda_regularizaciones_no_borrar before delete on public.tienda_regularizaciones for each row execute function public.tienda_no_borrar();

create or replace function public.tienda_reg_inmutable() returns trigger language plpgsql set search_path = '' as $$
declare cambiables text[] := array['estado', 'resuelta_por', 'resuelta_at', 'resolucion_motivo', 'ajuste_id'];
begin
  if (to_jsonb(new) - cambiables) <> (to_jsonb(old) - cambiables) or old.estado <> 'propuesta' or new.estado = 'propuesta' then
    raise exception 'Una regularización no se modifica: se aprueba, se rechaza o se anula y, si procede, se propone otra.' using errcode = '42501';
  end if;
  return new;
end; $$;
revoke all on function public.tienda_reg_inmutable() from public, anon, authenticated;
drop trigger if exists tienda_reg_inmutable on public.tienda_regularizaciones;
create trigger tienda_reg_inmutable before update on public.tienda_regularizaciones for each row execute function public.tienda_reg_inmutable();

-- Crédito a favor del vendedor por un exceso (compensado FIFO en sus próximas liquidaciones, como los de RC6).
alter table public.tienda_ajustes_vendedor alter column orden_vendedor_id drop not null;
alter table public.tienda_ajustes_vendedor add column if not exists regularizacion_id uuid unique references public.tienda_regularizaciones(id) on delete restrict;
do $$ begin
  alter table public.tienda_ajustes_vendedor add constraint tienda_ajuste_origen check (orden_vendedor_id is not null or regularizacion_id is not null);
exception when duplicate_object then null; end $$;

-- Justificantes también para regularizaciones.
alter table public.tienda_justificantes add column if not exists regularizacion_id uuid references public.tienda_regularizaciones(id) on delete restrict;
alter table public.tienda_justificantes drop constraint if exists tienda_just_un_padre;
alter table public.tienda_justificantes add constraint tienda_just_un_padre
  check ((conciliacion_id is not null)::int + (reembolso_id is not null)::int + (regularizacion_id is not null)::int = 1);

drop policy if exists "store receipts upload" on storage.objects;
create policy "store receipts upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'tienda-justificantes' and (storage.foldername(name))[1] in ('conciliaciones', 'reembolsos', 'regularizaciones')
              and (public.has_admin_module_permission('store_finance', 'settle') or public.has_admin_module_permission('store_finance', 'prepare')
                   or public.has_admin_module_permission('store_finance', 'refund')));
drop policy if exists "store receipts metadata read" on public.tienda_justificantes;
create policy "store receipts metadata read" on public.tienda_justificantes for select to authenticated
  using (public.has_admin_module_permission('store_finance', 'receipts') or public.has_admin_module_permission('store_finance', 'settle')
         or public.has_admin_module_permission('store_finance', 'prepare') or public.has_admin_module_permission('store_finance', 'refund'));

-- 4. Saldo de una liquidación (cálculo único para RPC, panel e informes) --------------------------------------------------
create or replace function public.tienda_liquidacion_recibido(p_liquidacion uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  -- Históricas (antes de RC7): cuentan sus conciliaciones registradas. Nuevas: solo los cobros VALIDADOS.
  select coalesce(sum(c.equivalente_dop), 0)::numeric(12,2) from public.tienda_conciliaciones c join public.tienda_liquidaciones_vendedor lv on lv.id = c.liquidacion_id
   where c.liquidacion_id = p_liquidacion and (c.estado = 'validada' or (not lv.doble_validacion and c.estado = 'registrada'));
$$;
revoke all on function public.tienda_liquidacion_recibido(uuid) from public, anon, authenticated;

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

create or replace function public.tienda_liquidacion_actualizar_estado(p_liquidacion uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare est text; s jsonb;
begin
  select estado into est from public.tienda_liquidaciones_vendedor where id = p_liquidacion;
  if est not in ('validada', 'conciliada_parcial') then return; end if;
  s := public.tienda_liquidacion_saldo(p_liquidacion);
  update public.tienda_liquidaciones_vendedor
     set estado = case when (s ->> 'validado')::numeric > 0 or (s ->> 'regularizado')::numeric > 0 then 'conciliada_parcial' else 'validada' end
   where id = p_liquidacion and estado in ('validada', 'conciliada_parcial');
end; $$;
revoke all on function public.tienda_liquidacion_actualizar_estado(uuid) from public, anon, authenticated;

-- ¿Puede la persona actual actuar como segunda persona sobre esta liquidación?
create or replace function public.tienda_liq_exigir_otra_persona(lv public.tienda_liquidaciones_vendedor) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or auth.uid() = lv.preparada_por or auth.uid() = lv.reenviada_por then
    raise exception 'Doble validación (DEC-2): quien preparó la liquidación % no puede validarla ni cerrarla, aunque tenga ambos permisos o sea superadministrador.', lv.numero
      using errcode = '42501';
  end if;
end; $$;
revoke all on function public.tienda_liq_exigir_otra_persona(public.tienda_liquidaciones_vendedor) from public, anon, authenticated;

-- 5. Transiciones de la liquidación ---------------------------------------------------------------------------------
create or replace function public.tienda_liquidacion_validar(p_liquidacion uuid, p_aprobar boolean, p_motivo text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare lv public.tienda_liquidaciones_vendedor%rowtype; obsoleta text;
begin
  perform public.tienda_exigir_financiero('settle');
  select * into lv from public.tienda_liquidaciones_vendedor where id = p_liquidacion for update;
  if not found then raise exception 'La liquidación no existe.' using errcode = 'P0002'; end if;
  perform public.tienda_liq_exigir_otra_persona(lv);
  if lv.estado <> 'preparada' then raise exception 'Solo se validan liquidaciones pendientes de validación (está %).', lv.estado; end if;
  select s.referencia into obsoleta from public.tienda_liquidacion_items i join public.tienda_orden_vendedores s on s.id = i.orden_vendedor_id
   where i.liquidacion_id = lv.id and i.activo and i.aporte_exigible <> public.tienda_op_exigible(i.orden_vendedor_id) limit 1;
  if p_aprobar and obsoleta is not null then
    raise exception 'El aporte de la operación % cambió después de preparar: devuélvela para que se prepare de nuevo.', obsoleta using errcode = '23514';
  end if;
  if p_aprobar then
    update public.tienda_liquidaciones_vendedor set estado = 'validada', validada_por = auth.uid(), validada_at = now() where id = lv.id;
    perform public.tienda_auditar('liquidacion.validada', 'tienda_liquidaciones_vendedor', lv.id::text, jsonb_build_object(
      'numero', lv.numero, 'neto', lv.aporte_neto, 'preparada_por', lv.preparada_por, 'validada_por', auth.uid()));
    return 'validada';
  end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 10 then raise exception 'Indica qué hay que corregir (mínimo 10 caracteres).' using errcode = '22023'; end if;
  update public.tienda_liquidaciones_vendedor set estado = 'devuelta', devuelta_por = auth.uid(), devuelta_at = now(), devolucion_motivo = left(btrim(p_motivo), 500)
   where id = lv.id;
  perform public.tienda_auditar('liquidacion.devuelta', 'tienda_liquidaciones_vendedor', lv.id::text, jsonb_build_object('numero', lv.numero, 'motivo', left(btrim(p_motivo), 300)));
  return 'devuelta';
end; $$;
revoke all on function public.tienda_liquidacion_validar(uuid, boolean, text) from public, anon;
grant execute on function public.tienda_liquidacion_validar(uuid, boolean, text) to authenticated;

-- Devolver una liquidación YA validada (sin cobros ni regularizaciones): por quien valida, con motivo.
create or replace function public.tienda_liquidacion_devolver(p_liquidacion uuid, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare lv public.tienda_liquidaciones_vendedor%rowtype;
begin
  perform public.tienda_exigir_financiero('settle');
  select * into lv from public.tienda_liquidaciones_vendedor where id = p_liquidacion for update;
  if not found then raise exception 'La liquidación no existe.' using errcode = 'P0002'; end if;
  perform public.tienda_liq_exigir_otra_persona(lv);
  if lv.estado not in ('preparada', 'validada') then raise exception 'Solo se devuelven liquidaciones pendientes de validación o validadas sin cobros.'; end if;
  if exists (select 1 from public.tienda_conciliaciones where liquidacion_id = lv.id and estado in ('registrada', 'validada'))
     or exists (select 1 from public.tienda_regularizaciones where liquidacion_id = lv.id and estado in ('propuesta', 'aprobada')) then
    raise exception 'La liquidación tiene cobros o regularizaciones: anúlalos antes de devolverla.';
  end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 10 then raise exception 'Indica qué hay que corregir (mínimo 10 caracteres).' using errcode = '22023'; end if;
  update public.tienda_liquidaciones_vendedor set estado = 'devuelta', devuelta_por = auth.uid(), devuelta_at = now(), devolucion_motivo = left(btrim(p_motivo), 500)
   where id = lv.id;
  perform public.tienda_auditar('liquidacion.devuelta', 'tienda_liquidaciones_vendedor', lv.id::text, jsonb_build_object('numero', lv.numero, 'motivo', left(btrim(p_motivo), 300)));
end; $$;
revoke all on function public.tienda_liquidacion_devolver(uuid, text) from public, anon;
grant execute on function public.tienda_liquidacion_devolver(uuid, text) to authenticated;

-- Reenviar a validación una liquidación devuelta cuyos importes siguen vigentes (si cambiaron: descartar y preparar otra).
create or replace function public.tienda_liquidacion_reenviar(p_liquidacion uuid, p_notas text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare lv public.tienda_liquidaciones_vendedor%rowtype; obsoleta text;
begin
  perform public.tienda_exigir_financiero('prepare');
  select * into lv from public.tienda_liquidaciones_vendedor where id = p_liquidacion for update;
  if not found then raise exception 'La liquidación no existe.' using errcode = 'P0002'; end if;
  if lv.estado <> 'devuelta' then raise exception 'Solo se reenvían liquidaciones devueltas.'; end if;
  select s.referencia into obsoleta from public.tienda_liquidacion_items i join public.tienda_orden_vendedores s on s.id = i.orden_vendedor_id
   where i.liquidacion_id = lv.id and i.activo and i.aporte_exigible <> public.tienda_op_exigible(i.orden_vendedor_id) limit 1;
  if obsoleta is not null then
    raise exception 'El aporte de la operación % cambió: descarta esta liquidación y prepara una nueva.', obsoleta using errcode = '23514';
  end if;
  update public.tienda_liquidaciones_vendedor set estado = 'preparada', validada_por = null, validada_at = null,
         reenviada_por = case when auth.uid() <> preparada_por then auth.uid() else reenviada_por end, reenviada_at = now(), revisiones = revisiones + 1,
         notas = coalesce(nullif(left(btrim(coalesce(p_notas, '')), 1000), ''), notas)
   where id = lv.id;
  perform public.tienda_auditar('liquidacion.reenviada', 'tienda_liquidaciones_vendedor', lv.id::text, jsonb_build_object('numero', lv.numero, 'revision', lv.revisiones + 1));
end; $$;
revoke all on function public.tienda_liquidacion_reenviar(uuid, text) from public, anon;
grant execute on function public.tienda_liquidacion_reenviar(uuid, text) to authenticated;

create or replace function public.tienda_liquidacion_descartar(p_liquidacion uuid, p_motivo text, p_excepcion text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare lv public.tienda_liquidaciones_vendedor%rowtype;
begin
  perform public.tienda_exigir_financiero('prepare');
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indica el motivo del descarte.' using errcode = '22023'; end if;
  select * into lv from public.tienda_liquidaciones_vendedor where id = p_liquidacion for update;
  if not found then raise exception 'La liquidación no existe.'; end if;
  if lv.estado not in ('preparada', 'devuelta', 'validada') then raise exception 'Solo se descartan liquidaciones sin cobros ni cierre (está %).', lv.estado; end if;
  if exists (select 1 from public.tienda_conciliaciones where liquidacion_id = p_liquidacion and estado in ('registrada', 'validada'))
     or exists (select 1 from public.tienda_regularizaciones where liquidacion_id = p_liquidacion and estado in ('propuesta', 'aprobada')) then
    raise exception 'Anula primero los cobros y regularizaciones de esta liquidación.';
  end if;
  update public.tienda_liquidaciones_vendedor set estado = 'descartada', descartada_por = auth.uid(), descartada_at = now(), descarte_motivo = left(btrim(p_motivo), 500)
   where id = p_liquidacion;
  update public.tienda_liquidacion_items set activo = false where liquidacion_id = p_liquidacion and activo;
  update public.tienda_ajuste_aplicaciones set activo = false where liquidacion_id = p_liquidacion and activo;
  perform public.tienda_auditar('liquidacion.descartada', 'tienda_liquidaciones_vendedor', p_liquidacion::text,
    jsonb_build_object('numero', lv.numero, 'motivo', left(btrim(p_motivo), 300)));
end; $$;
revoke all on function public.tienda_liquidacion_descartar(uuid, text, text) from public, anon;
grant execute on function public.tienda_liquidacion_descartar(uuid, text, text) to authenticated;

-- Cierre (conciliada completamente). Misma firma que RC6; p_excepcion se ignora (DEC-1).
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

-- 6. Cobros ----------------------------------------------------------------------------------------------------------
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

create or replace function public.tienda_cobro_validar(p_cobro uuid, p_aprobar boolean, p_motivo text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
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
end; $$;
revoke all on function public.tienda_cobro_validar(uuid, boolean, text) from public, anon;
grant execute on function public.tienda_cobro_validar(uuid, boolean, text) to authenticated;

-- Anular (reversión de un cobro incorrecto, antes del cierre): un cobro pendiente lo anula quien lo registró o quien valida;
-- uno validado, solo quien valida (settle). Queda el registro anulado con su motivo.
create or replace function public.tienda_conciliacion_anular(p_conciliacion uuid, p_motivo text, p_excepcion text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.tienda_conciliaciones%rowtype; lv public.tienda_liquidaciones_vendedor%rowtype;
begin
  if char_length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Indica el motivo de la anulación.' using errcode = '22023'; end if;
  select * into c from public.tienda_conciliaciones where id = p_conciliacion for update;
  if not found then raise exception 'El cobro no existe.'; end if;
  if c.estado = 'validada' or c.created_by is distinct from auth.uid() then perform public.tienda_exigir_financiero('settle');
  elsif not (public.has_admin_module_permission('store_finance', 'prepare') or public.has_admin_module_permission('store_finance', 'settle')) then
    perform public.tienda_exigir_financiero('prepare');
  end if;
  if c.estado not in ('registrada', 'validada') then raise exception 'El cobro ya está %.', c.estado; end if;
  select * into lv from public.tienda_liquidaciones_vendedor where id = c.liquidacion_id for update;
  if lv.estado not in ('validada', 'conciliada_parcial') then
    raise exception 'La liquidación ya está cerrada: las diferencias se documentan con un ajuste, no anulando el cobro.';
  end if;
  update public.tienda_conciliaciones set estado = 'anulada', anulada_por = auth.uid(), anulada_at = now(), anulacion_motivo = left(btrim(p_motivo), 500) where id = c.id;
  perform public.tienda_liquidacion_actualizar_estado(lv.id);
  perform public.tienda_auditar('cobro.anulado', 'tienda_conciliaciones', c.id::text, jsonb_build_object('liquidacion', lv.numero, 'estado_anterior', c.estado, 'motivo', left(btrim(p_motivo), 300)));
end; $$;
revoke all on function public.tienda_conciliacion_anular(uuid, text, text) from public, anon;
grant execute on function public.tienda_conciliacion_anular(uuid, text, text) to authenticated;

-- 7. Regularizaciones --------------------------------------------------------------------------------------------------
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

-- 8. Justificantes (cobros, reembolsos y regularizaciones) ---------------------------------------------------------------
create or replace function public.tienda_justificante_registrar(p_tipo text, p_padre uuid, p_ruta text, p_nombre text, p_excepcion text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare obj record; jid uuid; v_mime text; v_tam bigint; nom text; carpeta text;
begin
  if p_tipo = 'conciliacion' then
    if not (public.has_admin_module_permission('store_finance', 'prepare') or public.has_admin_module_permission('store_finance', 'settle')) then
      perform public.tienda_exigir_financiero('prepare');
    end if;
    if not exists (select 1 from public.tienda_conciliaciones c join public.tienda_liquidaciones_vendedor lv on lv.id = c.liquidacion_id
                    where c.id = p_padre and c.estado in ('registrada', 'validada') and lv.estado in ('validada', 'conciliada_parcial')) then
      raise exception 'El cobro no existe, está anulado o su liquidación ya está cerrada.';
    end if;
    carpeta := 'conciliaciones';
  elsif p_tipo = 'reembolso' then
    perform public.tienda_exigir_financiero('refund');
    if not exists (select 1 from public.tienda_reembolsos where id = p_padre) then raise exception 'El reembolso no existe.'; end if;
    carpeta := 'reembolsos';
  elsif p_tipo = 'regularizacion' then
    if not (public.has_admin_module_permission('store_finance', 'prepare') or public.has_admin_module_permission('store_finance', 'settle')) then
      perform public.tienda_exigir_financiero('prepare');
    end if;
    if not exists (select 1 from public.tienda_regularizaciones where id = p_padre and estado = 'propuesta') then raise exception 'La regularización no existe o ya está resuelta.'; end if;
    carpeta := 'regularizaciones';
  else
    raise exception 'Tipo de justificante no válido.' using errcode = '22023';
  end if;
  if p_ruta !~ ('^' || carpeta || '/' || p_padre::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|jpeg|png|webp)$') then
    raise exception 'Ruta del justificante no válida.' using errcode = '22023';
  end if;
  select o.* into obj from storage.objects o where o.bucket_id = 'tienda-justificantes' and o.name = p_ruta;
  if not found then raise exception 'El archivo no se encontró en el almacenamiento privado.' using errcode = 'P0002'; end if;
  if auth.uid() is null or not (coalesce(obj.owner = auth.uid(), false) or coalesce((to_jsonb(obj) ->> 'owner_id') = auth.uid()::text, false)) then
    raise exception 'Solo quien subió el archivo puede registrarlo.' using errcode = '42501';
  end if;
  v_mime := obj.metadata ->> 'mimetype'; v_tam := (obj.metadata ->> 'size')::bigint;
  if v_mime is null or v_mime not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp') then raise exception 'Tipo de archivo no admitido (PDF, JPG, PNG o WebP).' using errcode = '22023'; end if;
  if v_tam is null or v_tam <= 0 or v_tam > 10485760 then raise exception 'El archivo supera 10 MB o está vacío.' using errcode = '22023'; end if;
  nom := left(regexp_replace(btrim(coalesce(p_nombre, '')), '[[:cntrl:]/\\<>]', '', 'g'), 150);
  if nom = '' then nom := 'justificante'; end if;
  insert into public.tienda_justificantes (conciliacion_id, reembolso_id, regularizacion_id, storage_path, nombre_archivo, mime, tamano)
    values (case when p_tipo = 'conciliacion' then p_padre end, case when p_tipo = 'reembolso' then p_padre end,
            case when p_tipo = 'regularizacion' then p_padre end, p_ruta, nom, v_mime, v_tam)
    returning id into jid;
  perform public.tienda_auditar('justificante.registrado', 'tienda_justificantes', jid::text,
    jsonb_build_object('tipo', p_tipo, 'padre', p_padre, 'mime', v_mime, 'tamano', v_tam, 'etag', obj.metadata ->> 'eTag'));
  return jid;
end; $$;
revoke all on function public.tienda_justificante_registrar(text, uuid, text, text, text) from public, anon;
grant execute on function public.tienda_justificante_registrar(text, uuid, text, text, text) to authenticated;

-- Consulta auditada (DEC-1: el superadministrador no consulta justificantes sin autorización financiera).
create or replace function public.tienda_justificante_acceso(p_justificante uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare j public.tienda_justificantes%rowtype;
begin
  if not (public.has_admin_module_permission('store_finance', 'receipts') or public.has_admin_module_permission('store_finance', 'settle')
          or public.has_admin_module_permission('store_finance', 'prepare')) then
    raise exception 'No tienes permiso explícito (autorización financiera) para consultar justificantes.' using errcode = '42501';
  end if;
  select * into j from public.tienda_justificantes where id = p_justificante;
  if not found then raise exception 'El justificante no existe.'; end if;
  perform public.tienda_auditar('justificante.consultado', 'tienda_justificantes', j.id::text, jsonb_build_object('ruta', j.storage_path));
  return j.storage_path;
end; $$;
revoke all on function public.tienda_justificante_acceso(uuid) from public, anon;
grant execute on function public.tienda_justificante_acceso(uuid) to authenticated;

drop policy if exists "store receipts read" on storage.objects;
create policy "store receipts read" on storage.objects for select to authenticated
  using (bucket_id = 'tienda-justificantes'
         and (public.has_admin_module_permission('store_finance', 'receipts') or public.has_admin_module_permission('store_finance', 'settle')
              or public.has_admin_module_permission('store_finance', 'prepare')));

-- 9. Reembolsos: modificación material e invalidación; estados de ejecución ------------------------------------------------
create or replace function public.tienda_reembolso_estado(p_reembolso uuid) returns text
language sql stable security definer set search_path = '' as $$
  -- «verificado» no existe: el sistema no puede comprobar una transferencia externa sin integración bancaria.
  select case when r.ejecutado_at is null then 'pendiente_ejecucion'
              when exists (select 1 from public.tienda_justificantes j where j.reembolso_id = r.id) then 'declarado_ejecutado_con_evidencia'
              else 'declarado_ejecutado_sin_evidencia' end
    from public.tienda_reembolsos r where r.id = p_reembolso;
$$;
revoke all on function public.tienda_reembolso_estado(uuid) from public, anon;
grant execute on function public.tienda_reembolso_estado(uuid) to authenticated;

-- tienda_reembolsar: idéntica a RC6 salvo el bloque de liquidación viva (modificación material).
create or replace function public.tienda_reembolsar(p_operacion uuid, p_lineas jsonb, p_motivo text, p_referencia text default null,
                                                    p_fecha date default null, p_excepcion text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  exc boolean; s public.tienda_orden_vendedores%rowtype; l public.tienda_orden_lineas%rowtype; e record;
  rid uuid := gen_random_uuid(); liq_conf uuid; liq_prep text; liq_viva uuid; trat text; restante numeric(12,2); m numeric(12,2); cum numeric(12,2);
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
end; $$;
revoke all on function public.tienda_reembolsar(uuid, jsonb, text, text, date, text) from public, anon;
grant execute on function public.tienda_reembolsar(uuid, jsonb, text, text, date, text) to authenticated;

-- 10. Detalle administrativo y liquidaciones para la web ------------------------------------------------------------------
create or replace function public.admin_nombre(p_user uuid) returns text language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(btrim(ur.nombre), ''), u.email) from auth.users u left join public.user_roles ur on ur.user_id = u.id where u.id = p_user;
$$;
revoke all on function public.admin_nombre(uuid) from public, anon, authenticated;

create or replace function public.tienda_liquidaciones_admin(p_vendedor uuid default null, p_incluir_cerradas boolean default true)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.has_admin_module_permission('store_finance', 'view') or public.has_admin_module_permission('store_finance', 'contributions')) then
    raise exception 'No tienes permiso para consultar liquidaciones.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', lv.id, 'numero', lv.numero, 'vendedor_id', lv.vendedor_id, 'vendedor', v.nombre_comercial, 'codigo', v.codigo, 'estado', lv.estado,
      'aporte_bruto', lv.aporte_bruto, 'ajustes_aplicados', lv.ajustes_aplicados, 'aporte_neto', lv.aporte_neto, 'notas', lv.notas,
      'doble_validacion', lv.doble_validacion, 'revisiones', lv.revisiones,
      'preparada_por', lv.preparada_por, 'preparada_por_nombre', public.admin_nombre(lv.preparada_por), 'preparada_at', lv.preparada_at,
      'reenviada_por', lv.reenviada_por, 'validada_por', lv.validada_por, 'validada_por_nombre', public.admin_nombre(lv.validada_por), 'validada_at', lv.validada_at,
      'devuelta_por_nombre', public.admin_nombre(lv.devuelta_por), 'devuelta_at', lv.devuelta_at, 'devolucion_motivo', lv.devolucion_motivo,
      'confirmada_por', lv.confirmada_por, 'confirmada_por_nombre', public.admin_nombre(lv.confirmada_por), 'confirmada_at', lv.confirmada_at,
      'fecha_confirmacion', lv.fecha_confirmacion, 'descartada_at', lv.descartada_at, 'descarte_motivo', lv.descarte_motivo,
      'excepcional', lv.excepcional_preparacion or lv.excepcional_confirmacion,
      'saldo', public.tienda_liquidacion_saldo(lv.id),
      'operaciones', (select coalesce(jsonb_agg(jsonb_build_object('referencia', s.referencia, 'aporte_exigible', i.aporte_exigible,
                         'vigente', i.aporte_exigible = public.tienda_op_exigible(i.orden_vendedor_id)) order by s.referencia), '[]'::jsonb)
                        from public.tienda_liquidacion_items i join public.tienda_orden_vendedores s on s.id = i.orden_vendedor_id
                       where i.liquidacion_id = lv.id and (i.activo or lv.estado = 'descartada')),
      'cobros', (select coalesce(jsonb_agg(to_jsonb(c) || jsonb_build_object('registrado_por_nombre', public.admin_nombre(c.created_by),
                    'validada_por_nombre', public.admin_nombre(c.validada_por),
                    'justificantes', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'nombre', j.nombre_archivo, 'mime', j.mime) order by j.created_at), '[]'::jsonb)
                                        from public.tienda_justificantes j where j.conciliacion_id = c.id)) order by c.created_at), '[]'::jsonb)
                   from public.tienda_conciliaciones c where c.liquidacion_id = lv.id),
      'regularizaciones', (select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('propuesta_por_nombre', public.admin_nombre(r.propuesta_por),
                    'resuelta_por_nombre', public.admin_nombre(r.resuelta_por),
                    'justificantes', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'nombre', j.nombre_archivo, 'mime', j.mime) order by j.created_at), '[]'::jsonb)
                                        from public.tienda_justificantes j where j.regularizacion_id = r.id)) order by r.propuesta_at), '[]'::jsonb)
                   from public.tienda_regularizaciones r where r.liquidacion_id = lv.id)
    ) order by lv.preparada_at desc)
    from public.tienda_liquidaciones_vendedor lv join public.tienda_vendedores v on v.id = lv.vendedor_id
   where (p_vendedor is null or lv.vendedor_id = p_vendedor) and (p_incluir_cerradas or lv.estado not in ('confirmada', 'descartada'))), '[]'::jsonb);
end; $$;
revoke all on function public.tienda_liquidaciones_admin(uuid, boolean) from public, anon;
grant execute on function public.tienda_liquidaciones_admin(uuid, boolean) to authenticated;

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
        'vendedor_contacto', (select jsonb_build_object('telefono', v.contacto_telefono, 'tiene_email', v.contacto_email is not null)
                                from public.tienda_vendedores v where v.id = s.vendedor_id),
        'liquidacion', (select jsonb_build_object('id', lv.id, 'numero', lv.numero, 'estado', lv.estado) from public.tienda_liquidacion_items i
                          join public.tienda_liquidaciones_vendedor lv on lv.id = i.liquidacion_id where i.orden_vendedor_id = s.id and i.activo),
        'liquidada_rc5', exists (select 1 from public.tienda_liquidacion_ordenes lo where lo.orden_id = s.orden_id),
        'reembolsos', coalesce((select jsonb_agg(to_jsonb(r) || jsonb_build_object('estado_ejecucion', public.tienda_reembolso_estado(r.id),
                                  'justificantes', (select count(*) from public.tienda_justificantes j where j.reembolso_id = r.id)) order by r.created_at)
                                  from public.tienda_reembolsos r where r.orden_vendedor_id = s.id), '[]'::jsonb))
      order by s.referencia) from public.tienda_orden_vendedores s where s.orden_id = o.id), '[]'::jsonb))
    into result from public.tienda_ordenes o where o.id = p_orden;
  return result;
end; $$;
revoke all on function public.tienda_orden_admin(uuid) from public, anon;
grant execute on function public.tienda_orden_admin(uuid) to authenticated;

-- tienda_reporte: misma firma y fórmulas que RC6 (VOLATILE desde 20261205130000); añade preparador/validador, cobros validados,
-- pendiente, regularizaciones y exceso; exportaciones sin teléfono del comprador.
create or replace function public.tienda_reporte(p_desde date default null, p_hasta date default null, p_estado text default null,
                                                 p_pago text default null, p_articulo uuid default null, p_categoria uuid default null,
                                                 p_para_exportar boolean default false, p_vendedor uuid default null, p_tipo text default 'pedidos')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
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
        'recibido', coalesce((select sum(public.tienda_liquidacion_recibido(id)) from public.tienda_liquidaciones_vendedor where vendedor_id = v.id and estado in ('validada', 'conciliada_parcial', 'confirmada')), 0),
        'en_validacion', coalesce((select sum((public.tienda_liquidacion_saldo(id) ->> 'en_validacion')::numeric) from public.tienda_liquidaciones_vendedor where vendedor_id = v.id and estado in ('validada', 'conciliada_parcial')), 0),
        'exceso_pendiente', coalesce((select sum((public.tienda_liquidacion_saldo(id) ->> 'exceso_pendiente')::numeric) from public.tienda_liquidaciones_vendedor where vendedor_id = v.id and estado in ('validada', 'conciliada_parcial')), 0),
        'liquidaciones_abiertas', (select count(*) from public.tienda_liquidaciones_vendedor where vendedor_id = v.id and estado in ('preparada', 'devuelta', 'validada', 'conciliada_parcial')),
        'saldo_pendiente', coalesce((select sum((public.tienda_liquidacion_saldo(id) ->> 'pendiente')::numeric)::numeric(12,2) from public.tienda_liquidaciones_vendedor where vendedor_id = v.id and estado in ('validada', 'conciliada_parcial', 'confirmada')), 0),
        'saldo_favor_vendedor', coalesce((select sum(public.tienda_ajuste_saldo(id)) from public.tienda_ajustes_vendedor where vendedor_id = v.id and tipo = 'credito_vendedor'), 0)) as row
        from public.tienda_vendedores v where p_vendedor is null or v.id = p_vendedor) q;
  elsif p_tipo = 'reembolsos' then
    select jsonb_agg(jsonb_build_object('fecha', r.fecha, 'registrado', r.created_at, 'operacion', s.referencia, 'vendedor', coalesce(s.vendedor_nombre, 'Sin vendedor'),
        'tipo', r.tipo, 'motivo', r.motivo, 'referencia', r.referencia, 'subtotal', r.subtotal, 'descuento', r.descuento, 'venta_neta', r.venta_neta,
        'itbis', r.itbis, 'total', r.total, 'aporte', r.aporte, 'aporte_ya_liquidado', r.aporte_ya_liquidado, 'ejecutado', r.ejecutado_at is not null, 'estado_ejecucion', public.tienda_reembolso_estado(r.id),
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
        'saldo_pendiente', (public.tienda_liquidacion_saldo(lv.id) ->> 'pendiente')::numeric(12,2),
        'regularizado', (public.tienda_liquidacion_saldo(lv.id) ->> 'regularizado')::numeric(12,2),
        'exceso', (public.tienda_liquidacion_saldo(lv.id) ->> 'exceso')::numeric(12,2),
        'exceso_pendiente', (public.tienda_liquidacion_saldo(lv.id) ->> 'exceso_pendiente')::numeric(12,2),
        'cobros_validados', (select count(*) from public.tienda_conciliaciones c where c.liquidacion_id = lv.id and c.estado = 'validada'),
        'preparada_por', public.admin_nombre(lv.preparada_por), 'validada_por', public.admin_nombre(lv.validada_por), 'validada_at', lv.validada_at,
        'confirmada_por', public.admin_nombre(lv.confirmada_por), 'doble_validacion', lv.doble_validacion,
        'excepcional', lv.excepcional_preparacion or lv.excepcional_confirmacion) order by lv.preparada_at desc) into res
      from public.tienda_liquidaciones_vendedor lv join public.tienda_vendedores v on v.id = lv.vendedor_id
     where (p_vendedor is null or lv.vendedor_id = p_vendedor) and (p_desde is null or lv.preparada_at >= p_desde::timestamptz) and (p_hasta is null or lv.preparada_at < (p_hasta + 1)::timestamptz);
  elsif p_tipo = 'conciliaciones' then
    select jsonb_agg(jsonb_build_object('fecha', c.fecha, 'liquidacion', lv.numero, 'vendedor', v.nombre_comercial, 'metodo', c.metodo, 'referencia_bancaria', c.referencia_bancaria,
        'moneda', c.moneda, 'importe_bruto', c.importe_bruto, 'comision', c.comision, 'comision_moneda', c.comision_moneda, 'importe_neto', c.importe_neto,
        'tipo_cambio', c.tipo_cambio, 'equivalente_dop', c.equivalente_dop, 'equivalente_neto_dop', c.equivalente_neto_dop, 'comision_dop', c.comision_dop,
        'tipo_cambio_referencia', c.tipo_cambio_referencia, 'diferencia_cambio_dop', c.diferencia_cambio_dop, 'estado', c.estado,
        'registrado_por', public.admin_nombre(c.created_by), 'validado_por', public.admin_nombre(c.validada_por), 'validado_at', c.validada_at,
        'justificantes', (select count(*) from public.tienda_justificantes j where j.conciliacion_id = c.id)) order by c.fecha desc) into res
      from public.tienda_conciliaciones c join public.tienda_liquidaciones_vendedor lv on lv.id = c.liquidacion_id join public.tienda_vendedores v on v.id = lv.vendedor_id
     where (p_vendedor is null or lv.vendedor_id = p_vendedor) and (p_desde is null or c.fecha >= p_desde) and (p_hasta is null or c.fecha <= p_hasta);
  elsif p_tipo = 'regularizaciones' then
    select jsonb_agg(jsonb_build_object('fecha', r.propuesta_at, 'liquidacion', lv.numero, 'vendedor', v.nombre_comercial, 'tipo', r.tipo, 'importe', r.importe,
        'motivo', r.motivo, 'estado', r.estado, 'propuesta_por', public.admin_nombre(r.propuesta_por), 'resuelta_por', public.admin_nombre(r.resuelta_por),
        'resuelta_at', r.resuelta_at, 'justificantes', (select count(*) from public.tienda_justificantes j where j.regularizacion_id = r.id)) order by r.propuesta_at desc) into res
      from public.tienda_regularizaciones r join public.tienda_liquidaciones_vendedor lv on lv.id = r.liquidacion_id join public.tienda_vendedores v on v.id = r.vendedor_id
     where (p_vendedor is null or r.vendedor_id = p_vendedor) and (p_desde is null or r.propuesta_at >= p_desde::timestamptz) and (p_hasta is null or r.propuesta_at < (p_hasta + 1)::timestamptz);
  else
    raise exception 'Tipo de informe no válido.' using errcode = '22023';
  end if;
  if p_para_exportar then
    -- Minimización (RC7): las exportaciones financieras no incluyen el teléfono del comprador (la pantalla de órdenes sí lo muestra).
    res := (select jsonb_agg(e - 'telefono') from jsonb_array_elements(coalesce(res, '[]'::jsonb)) e);
    perform public.tienda_auditar('informe.exportado', 'tienda_reporte', p_tipo, jsonb_build_object('desde', p_desde, 'hasta', p_hasta, 'vendedor', p_vendedor, 'filas', jsonb_array_length(coalesce(res, '[]'::jsonb))));
  end if;
  return coalesce(res, '[]'::jsonb);
end; $$;
revoke all on function public.tienda_reporte(date, date, text, text, uuid, uuid, boolean, uuid, text) from public, anon;
grant execute on function public.tienda_reporte(date, date, text, text, uuid, uuid, boolean, uuid, text) to authenticated;

-- 11. Estado del aporte y panel: los nuevos estados vivos (devuelta, validada, parcialmente conciliada) cuentan «en liquidación».
-- Defecto que RC7 habría introducido (hallado en la auditoría): RC6 solo reconocía «preparada». Misma firma y fórmulas.
create or replace function public.tienda_estado_aporte(p_estado text, p_pago text, p_liq text, p_rc5 boolean) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_estado = 'expirada' or (p_estado = 'cancelada' and p_pago = 'pendiente') then 'sin aporte'
    when p_pago = 'pendiente' then 'estimado'
    when p_rc5 then 'liquidado (RC5)'
    when p_liq = 'confirmada' then 'liquidado'
    when p_liq in ('preparada', 'devuelta', 'validada', 'conciliada_parcial') then 'en liquidación'
    when p_pago = 'reembolsado' and p_estado <> 'entregada' then 'sin aporte'
    when p_estado = 'entregada' then 'exigible'
    else 'devengado' end;
$$;
revoke all on function public.tienda_estado_aporte(text, text, text, boolean) from public, anon;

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
        'en_liquidacion', coalesce(sum(vivo) filter (where liq_estado in ('preparada', 'devuelta', 'validada', 'conciliada_parcial')), 0),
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
      'preparadas', count(*) filter (where estado in ('preparada', 'devuelta', 'validada', 'conciliada_parcial')), 'confirmadas', count(*) filter (where estado = 'confirmada'),
      'pendientes_validacion', count(*) filter (where estado = 'preparada'), 'devueltas', count(*) filter (where estado = 'devuelta'),
      'validadas', count(*) filter (where estado = 'validada'), 'parcialmente_conciliadas', count(*) filter (where estado = 'conciliada_parcial'),
      'neto_confirmado', coalesce(sum(aporte_neto) filter (where estado = 'confirmada'), 0),
      'ajustes_compensados', coalesce(sum(ajustes_aplicados) filter (where estado = 'confirmada'), 0),
      'recibido', coalesce(sum(public.tienda_liquidacion_recibido(id)) filter (where estado in ('validada', 'conciliada_parcial', 'confirmada')), 0),
      'saldo_pendiente', coalesce(sum((public.tienda_liquidacion_saldo(id) ->> 'pendiente')::numeric) filter (where estado in ('validada', 'conciliada_parcial')), 0)::numeric(12,2),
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
