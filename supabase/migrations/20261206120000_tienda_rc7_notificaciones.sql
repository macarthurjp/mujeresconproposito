-- Tienda Solidaria · RC7 (3/3): notificaciones automáticas a vendedores (DEC-4) y gestión administrativa de envíos.
-- Migración INCREMENTAL: no modifica migraciones anteriores. Sin webhooks ni servicios nuevos (DR-30): se usa Brevo como hasta
-- ahora y «enviada» significa ACEPTADA por Brevo, no entregada al destinatario.
--
--  * Bandeja de salida transaccional: cada evento se inserta en tienda_notificaciones desde triggers DIFERIDOS en la MISMA
--    transacción que lo causa. Si la transacción se revierte, no queda notificación. La instantánea («datos») se toma al final de
--    la transacción y contiene SOLO la operación/liquidación de ese vendedor (nunca datos de otros vendedores).
--  * Idempotencia: clave única por evento; un reintento reutiliza la fila (nunca duplica); un reenvío manual crea una fila nueva
--    enlazada, autorizada y auditada.
--  * Destinatario: SOLO el correo de contacto registrado del vendedor (tienda_vendedores.contacto_email). Sin correo: la
--    notificación queda «omitida» para contacto manual (WhatsApp, sin API).
--  * Un fallo de Brevo nunca afecta al pedido: el envío ocurre después, desde la Edge Function.

-- 1. Esquema ------------------------------------------------------------------------------------------------------------
alter table public.tienda_notificaciones alter column orden_id drop not null;
alter table public.tienda_notificaciones drop constraint if exists tienda_notificaciones_tipo_check;
alter table public.tienda_notificaciones add constraint tienda_notificaciones_tipo_check check (tipo in ('administracion', 'comprador', 'vendedor'));
alter table public.tienda_notificaciones drop constraint if exists tienda_notificaciones_estado_check;
alter table public.tienda_notificaciones add constraint tienda_notificaciones_estado_check check (estado in ('pendiente', 'enviando', 'enviada', 'fallida', 'omitida'));
alter table public.tienda_notificaciones add column if not exists evento text not null default 'orden_nueva';
alter table public.tienda_notificaciones add column if not exists clave text;
alter table public.tienda_notificaciones add column if not exists orden_vendedor_id uuid references public.tienda_orden_vendedores(id) on delete restrict;
alter table public.tienda_notificaciones add column if not exists vendedor_id uuid references public.tienda_vendedores(id) on delete restrict;
alter table public.tienda_notificaciones add column if not exists liquidacion_id uuid references public.tienda_liquidaciones_vendedor(id) on delete restrict;
alter table public.tienda_notificaciones add column if not exists financiero boolean not null default false;
alter table public.tienda_notificaciones add column if not exists datos jsonb;
alter table public.tienda_notificaciones add column if not exists reenvio_de uuid references public.tienda_notificaciones(id) on delete restrict;
alter table public.tienda_notificaciones add column if not exists solicitado_por uuid;
alter table public.tienda_notificaciones add column if not exists proveedor_id text;
create unique index if not exists tienda_notificaciones_clave_idx on public.tienda_notificaciones (clave) where clave is not null;
-- La unicidad (orden, tipo, destinatario) de RC5 solo aplica a administración y comprador: un vendedor recibe varios eventos.
drop index if exists public.tienda_notificaciones_unica_idx;
create unique index if not exists tienda_notificaciones_unica_idx on public.tienda_notificaciones (orden_id, tipo, lower(destinatario))
  where tipo in ('administracion', 'comprador') and reenvio_de is null;
create index if not exists tienda_notificaciones_pendientes_idx on public.tienda_notificaciones (created_at) where estado in ('pendiente', 'enviando');
alter table public.tienda_notificaciones add constraint tienda_notificaciones_vendedor_datos
  check (tipo <> 'vendedor' or (vendedor_id is not null and datos is not null and clave is not null));

drop policy if exists "store notifications read" on public.tienda_notificaciones;
create policy "store notifications read" on public.tienda_notificaciones for select to authenticated
  using (case when financiero then public.has_admin_module_permission('store_finance', 'view')
              else public.has_admin_module_permission('store_orders', 'view') end);

-- 2. Construcción de eventos (instantánea limitada al vendedor) ----------------------------------------------------------
create or replace function public.tienda_notif_operacion(p_op uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'pedido', o.numero, 'operacion', s.referencia, 'vendedor', s.vendedor_nombre, 'vendedor_codigo', s.vendedor_codigo,
    'estado', s.estado, 'estado_pago', s.estado_pago, 'reserva_vence_at', o.reserva_vence_at, 'fecha', o.created_at, 'moneda', o.moneda,
    -- Mínimo necesario para gestionar el cobro y la entrega (sin correo ni observaciones del comprador).
    'comprador', jsonb_build_object('nombre', btrim(o.nombre || ' ' || coalesce(o.apellido, '')), 'telefono', o.telefono),
    'lineas', coalesce((select jsonb_agg(jsonb_build_object('articulo', l.nombre, 'sku', l.sku, 'talla', l.talla, 'color', l.color, 'cantidad', l.cantidad,
                         'precio_unitario', l.precio_unitario, 'subtotal', l.subtotal, 'descuento', l.descuento, 'itbis', l.itbis, 'total', l.total,
                         'aporte', l.aporte, 'cantidad_reembolsada', l.cantidad_reembolsada, 'reembolsado', l.reemb_total) order by l.nombre, l.talla, l.color)
                         from public.tienda_orden_lineas l where l.orden_vendedor_id = s.id), '[]'::jsonb),
    'subtotal', s.subtotal, 'descuento', s.descuento, 'itbis', s.itbis, 'total', s.total, 'aporte', s.aporte,
    'aporte_exigible', public.tienda_op_exigible(s.id),
    'aporte_tipo', case when s.estado_pago in ('pagado', 'reembolsado_parcial') and s.estado = 'entregada' then 'exigible' else 'estimado' end)
  from public.tienda_orden_vendedores s join public.tienda_ordenes o on o.id = s.orden_id where s.id = p_op;
$$;
revoke all on function public.tienda_notif_operacion(uuid) from public, anon, authenticated;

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

create or replace function public.tienda_notif_encolar(p_evento text, p_clave text, p_vendedor uuid, p_orden uuid, p_op uuid, p_liq uuid,
                                                       p_financiero boolean, p_datos jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare correo text;
begin
  if p_vendedor is null or p_datos is null then return; end if;   -- operaciones legado sin vendedor: nada que notificar
  select contacto_email into correo from public.tienda_vendedores where id = p_vendedor;
  insert into public.tienda_notificaciones (orden_id, tipo, destinatario, estado, ultimo_error, evento, clave, orden_vendedor_id, vendedor_id, liquidacion_id, financiero, datos)
    values (p_orden, 'vendedor', coalesce(lower(btrim(correo)), ''), case when correo is null then 'omitida' else 'pendiente' end,
            case when correo is null then 'El vendedor no tiene correo de contacto: avísale manualmente (WhatsApp).' end,
            p_evento, p_clave, p_op, p_vendedor, p_liq, p_financiero, p_datos || jsonb_build_object('evento', p_evento))
  on conflict (clave) where clave is not null do nothing;
exception when others then
  -- Un fallo al registrar el aviso nunca debe impedir el pedido ni la operación financiera: queda en la auditoría para revisión.
  insert into public.tienda_auditoria (user_id, accion, entidad, entidad_id, detalle)
    values (auth.uid(), 'notificacion.error_registro', 'tienda_notificaciones', p_clave, jsonb_build_object('evento', p_evento, 'error', left(sqlerrm, 300)));
end; $$;
revoke all on function public.tienda_notif_encolar(text, text, uuid, uuid, uuid, uuid, boolean, jsonb) from public, anon, authenticated;

-- 3. Triggers diferidos (se ejecutan al confirmar la transacción; nada si se revierte) ----------------------------------------
create or replace function public.tienda_notif_trg_operacion() returns trigger language plpgsql security definer set search_path = '' as $$
declare ev text;
begin
  if new.vendedor_id is null or new.legado then return null; end if;
  if tg_op = 'INSERT' then ev := 'pedido_nuevo';
  elsif new.estado_pago = 'pagado' and old.estado_pago = 'pendiente' then ev := 'pago_registrado';
  elsif new.estado = 'cancelada' and old.estado <> 'cancelada' then ev := 'cancelacion';
  elsif new.estado = 'expirada' and old.estado <> 'expirada' then ev := 'expiracion';
  else return null; end if;
  perform public.tienda_notif_encolar(ev, ev || ':' || new.id, new.vendedor_id, new.orden_id, new.id, null, false, public.tienda_notif_operacion(new.id));
  return null;
end; $$;
revoke all on function public.tienda_notif_trg_operacion() from public, anon, authenticated;
drop trigger if exists tienda_notif_operacion on public.tienda_orden_vendedores;
create constraint trigger tienda_notif_operacion after insert or update on public.tienda_orden_vendedores
  deferrable initially deferred for each row execute function public.tienda_notif_trg_operacion();

create or replace function public.tienda_notif_trg_prorroga() returns trigger language plpgsql security definer set search_path = '' as $$
declare s record;
begin
  for s in select id, vendedor_id, orden_id from public.tienda_orden_vendedores
            where orden_id = new.orden_id and vendedor_id is not null and not legado and estado_pago = 'pendiente' and estado not in ('cancelada', 'expirada') loop
    perform public.tienda_notif_encolar('prorroga', 'prorroga:' || new.id || ':' || s.id, s.vendedor_id, s.orden_id, s.id, null, false,
      public.tienda_notif_operacion(s.id) || jsonb_build_object('prorroga', jsonb_build_object('anterior', new.anterior, 'nueva', new.nueva)));
  end loop;
  return null;
end; $$;
revoke all on function public.tienda_notif_trg_prorroga() from public, anon, authenticated;
drop trigger if exists tienda_notif_prorroga on public.tienda_reserva_prorrogas;
create constraint trigger tienda_notif_prorroga after insert on public.tienda_reserva_prorrogas
  deferrable initially deferred for each row execute function public.tienda_notif_trg_prorroga();

create or replace function public.tienda_notif_trg_reembolso() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.vendedor_id is null then return null; end if;
  perform public.tienda_notif_encolar('reembolso', 'reembolso:' || new.id, new.vendedor_id, new.orden_id, new.orden_vendedor_id, null, false,
    public.tienda_notif_operacion(new.orden_vendedor_id) || jsonb_build_object('reembolso', jsonb_build_object(
      'tipo', new.tipo, 'fecha', new.fecha, 'total', new.total, 'itbis', new.itbis, 'aporte', new.aporte, 'aporte_ya_liquidado', new.aporte_ya_liquidado,
      'efecto_aporte', case when new.aporte_ya_liquidado then 'credito_a_favor' else 'reduce_aporte' end)));
  return null;
end; $$;
revoke all on function public.tienda_notif_trg_reembolso() from public, anon, authenticated;
drop trigger if exists tienda_notif_reembolso on public.tienda_reembolsos;
create constraint trigger tienda_notif_reembolso after insert on public.tienda_reembolsos
  deferrable initially deferred for each row execute function public.tienda_notif_trg_reembolso();

-- Liquidaciones: se avisa cuando la validó otra persona (no antes: una liquidación preparada aún puede devolverse) y al cerrarla.
create or replace function public.tienda_notif_trg_liquidacion() returns trigger language plpgsql security definer set search_path = '' as $$
declare ev text; k text;
begin
  if new.estado = old.estado then return null; end if;
  if new.estado = 'validada' and old.estado = 'preparada' then ev := 'liquidacion_validada'; k := ev || ':' || new.id || ':' || new.revisiones;
  elsif new.estado = 'confirmada' then ev := 'liquidacion_cerrada'; k := ev || ':' || new.id;
  else return null; end if;
  perform public.tienda_notif_encolar(ev, k, new.vendedor_id, null, null, new.id, true, public.tienda_notif_liquidacion(new.id));
  return null;
end; $$;
revoke all on function public.tienda_notif_trg_liquidacion() from public, anon, authenticated;
drop trigger if exists tienda_notif_liquidacion on public.tienda_liquidaciones_vendedor;
create constraint trigger tienda_notif_liquidacion after update on public.tienda_liquidaciones_vendedor
  deferrable initially deferred for each row execute function public.tienda_notif_trg_liquidacion();

create or replace function public.tienda_notif_trg_cobro() returns trigger language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if not (new.estado = 'validada' and old.estado = 'registrada') then return null; end if;
  select vendedor_id into v from public.tienda_liquidaciones_vendedor where id = new.liquidacion_id;
  perform public.tienda_notif_encolar('aporte_recibido', 'aporte_recibido:' || new.id, v, null, null, new.liquidacion_id, true,
    public.tienda_notif_liquidacion(new.liquidacion_id) || jsonb_build_object('cobro', jsonb_build_object(
      'fecha', new.fecha, 'moneda', new.moneda, 'importe', new.importe_bruto, 'equivalente_dop', new.equivalente_dop, 'referencia', new.referencia_bancaria)));
  return null;
end; $$;
revoke all on function public.tienda_notif_trg_cobro() from public, anon, authenticated;
drop trigger if exists tienda_notif_cobro on public.tienda_conciliaciones;
create constraint trigger tienda_notif_cobro after update on public.tienda_conciliaciones
  deferrable initially deferred for each row execute function public.tienda_notif_trg_cobro();

create or replace function public.tienda_notif_trg_regularizacion() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not (new.estado = 'aprobada' and old.estado = 'propuesta') then return null; end if;
  perform public.tienda_notif_encolar('ajuste', 'ajuste:' || new.id, new.vendedor_id, null, null, new.liquidacion_id, true,
    public.tienda_notif_liquidacion(new.liquidacion_id) || jsonb_build_object('ajuste', jsonb_build_object('tipo', new.tipo, 'importe', new.importe, 'motivo', new.motivo)));
  return null;
end; $$;
revoke all on function public.tienda_notif_trg_regularizacion() from public, anon, authenticated;
drop trigger if exists tienda_notif_regularizacion on public.tienda_regularizaciones;
create constraint trigger tienda_notif_regularizacion after update on public.tienda_regularizaciones
  deferrable initially deferred for each row execute function public.tienda_notif_trg_regularizacion();

-- 4. Envío (Edge Function, service_role) ----------------------------------------------------------------------------------
-- Reclama de forma atómica las notificaciones de vendedor pendientes (cualquier pedido o liquidación). Dos invocaciones a la vez
-- nunca reciben la misma fila; un reclamo abandonado se recupera a los 10 minutos; máximo 5 intentos.
create or replace function public.tienda_notificaciones_vendedor_por_enviar(p_limite integer default 50)
returns table (id uuid, destinatario text, evento text, datos jsonb) language sql volatile security definer set search_path = '' as $$
  update public.tienda_notificaciones n set estado = 'enviando', updated_at = now()
   where n.id in (select c.id from public.tienda_notificaciones c
                   where c.tipo = 'vendedor' and c.intentos < 5
                     and (c.estado = 'pendiente' or (c.estado = 'enviando' and c.updated_at < now() - interval '10 minutes'))
                   order by c.created_at limit greatest(1, least(coalesce(p_limite, 50), 200)) for update skip locked)
  returning n.id, n.destinatario, n.evento, n.datos;
$$;
revoke all on function public.tienda_notificaciones_vendedor_por_enviar(integer) from public, anon, authenticated;
grant execute on function public.tienda_notificaciones_vendedor_por_enviar(integer) to service_role;

create or replace function public.tienda_notificacion_resultado(p_id uuid, p_ok boolean, p_error text, p_proveedor_id text)
returns void language sql security definer set search_path = '' as $$
  update public.tienda_notificaciones
     set estado = case when p_ok then 'enviada' else 'fallida' end, intentos = intentos + 1,
         ultimo_error = case when p_ok then null else left(p_error, 500) end, proveedor_id = case when p_ok then left(p_proveedor_id, 200) else proveedor_id end,
         enviada_at = case when p_ok then now() else enviada_at end, updated_at = now()
   where id = p_id and estado <> 'enviada';
$$;
revoke all on function public.tienda_notificacion_resultado(uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.tienda_notificacion_resultado(uuid, boolean, text, text) to service_role;

-- La cola por pedido de RC5 (administración y comprador) ya no reclama avisos de vendedor: estos usan su propia cola y plantilla.
create or replace function public.tienda_notificaciones_por_enviar(p_orden uuid)
returns table (id uuid, tipo text, destinatario text) language sql volatile security definer set search_path = '' as $$
  update public.tienda_notificaciones n
     set estado = 'enviando', updated_at = now()
   where n.id in (select c.id from public.tienda_notificaciones c
                   where c.orden_id = p_orden and c.tipo <> 'vendedor' and c.intentos < 5
                     and (c.estado = 'pendiente' or (c.estado = 'enviando' and c.updated_at < now() - interval '10 minutes'))
                   order by c.created_at for update skip locked)
  returning n.id, n.tipo, n.destinatario;
$$;
revoke all on function public.tienda_notificaciones_por_enviar(uuid) from public, anon, authenticated;
grant execute on function public.tienda_notificaciones_por_enviar(uuid) to service_role;

-- Permiso para pedir el procesamiento de la cola desde la web (no envía nada nuevo: solo lo ya registrado).
create or replace function public.tienda_puede_procesar_notificaciones(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.admin_user_has_permission(p_user, 'store_orders', 'view') or public.admin_user_has_permission(p_user, 'store_finance', 'view');
$$;
revoke all on function public.tienda_puede_procesar_notificaciones(uuid) from public, anon, authenticated;
grant execute on function public.tienda_puede_procesar_notificaciones(uuid) to service_role;

-- 5. Administración: reintento y reenvío autorizados --------------------------------------------------------------------
create or replace function public.tienda_notificacion_exigir(p_financiero boolean) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_financiero then
    if not (public.has_admin_module_permission('store_finance', 'prepare') or public.has_admin_module_permission('store_finance', 'settle')) then
      raise exception 'Reenviar avisos financieros requiere autorización financiera (preparar o validar liquidaciones).' using errcode = '42501';
    end if;
  elsif not public.has_admin_module_permission('store_orders', 'status') then
    raise exception 'No tienes permiso para gestionar notificaciones de pedidos.' using errcode = '42501';
  end if;
end; $$;
revoke all on function public.tienda_notificacion_exigir(boolean) from public, anon, authenticated;

-- Reintento: solo de envíos FALLIDOS (misma fila; no puede duplicar uno ya aceptado por Brevo).
create or replace function public.tienda_notificacion_reintentar(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare n public.tienda_notificaciones%rowtype;
begin
  select * into n from public.tienda_notificaciones where id = p_id for update;
  if not found then raise exception 'La notificación no existe.' using errcode = 'P0002'; end if;
  perform public.tienda_notificacion_exigir(n.financiero);
  if n.estado <> 'fallida' then raise exception 'Solo se reintentan envíos fallidos (está %).', n.estado; end if;
  update public.tienda_notificaciones set estado = 'pendiente', intentos = least(intentos, 4), updated_at = now() where id = p_id;
  perform public.tienda_auditar('notificacion.reintento', 'tienda_notificaciones', p_id::text, jsonb_build_object('evento', n.evento, 'destinatario', n.destinatario));
end; $$;
revoke all on function public.tienda_notificacion_reintentar(uuid) from public, anon;
grant execute on function public.tienda_notificacion_reintentar(uuid) to authenticated;

-- Reenvío manual (p. ej. el vendedor no lo encuentra): crea una fila NUEVA enlazada, con el correo VIGENTE del vendedor.
create or replace function public.tienda_notificacion_reenviar(p_id uuid, p_motivo text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare n public.tienda_notificaciones%rowtype; correo text; nid uuid; k integer;
begin
  select * into n from public.tienda_notificaciones where id = p_id;
  if not found then raise exception 'La notificación no existe.' using errcode = 'P0002'; end if;
  if n.tipo <> 'vendedor' then raise exception 'Solo se reenvían avisos a vendedores (los del pedido se reintentan desde la orden).'; end if;
  perform public.tienda_notificacion_exigir(n.financiero);
  if char_length(btrim(coalesce(p_motivo, ''))) < 10 then raise exception 'Indica el motivo del reenvío (mínimo 10 caracteres).' using errcode = '22023'; end if;
  if n.estado in ('pendiente', 'enviando') then raise exception 'Esta notificación todavía se está procesando.'; end if;
  select contacto_email into correo from public.tienda_vendedores where id = n.vendedor_id;
  if correo is null then raise exception 'El vendedor no tiene correo de contacto: avísale manualmente.'; end if;
  select count(*) + 1 into k from public.tienda_notificaciones where reenvio_de = coalesce(n.reenvio_de, n.id);
  if k > 5 then raise exception 'Se alcanzó el máximo de reenvíos de este aviso.'; end if;
  insert into public.tienda_notificaciones (orden_id, tipo, destinatario, evento, clave, orden_vendedor_id, vendedor_id, liquidacion_id, financiero, datos, reenvio_de, solicitado_por)
    values (n.orden_id, 'vendedor', lower(btrim(correo)), n.evento, coalesce(n.clave, n.id::text) || ':reenvio:' || k, n.orden_vendedor_id, n.vendedor_id, n.liquidacion_id,
            n.financiero, n.datos || jsonb_build_object('reenvio', true), coalesce(n.reenvio_de, n.id), auth.uid())
    returning id into nid;
  perform public.tienda_auditar('notificacion.reenvio', 'tienda_notificaciones', nid::text,
    jsonb_build_object('original', n.id, 'evento', n.evento, 'destinatario', lower(btrim(correo)), 'motivo', left(btrim(p_motivo), 300)));
  return nid;
end; $$;
revoke all on function public.tienda_notificacion_reenviar(uuid, text) from public, anon;
grant execute on function public.tienda_notificacion_reenviar(uuid, text) to authenticated;
