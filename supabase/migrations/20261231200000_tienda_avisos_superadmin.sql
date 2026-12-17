-- Tienda Solidaria · avisos a TODOS los superadmin, con detalles y push al teléfono (2026-12-17, pedido del propietario).
--
-- 1) Cualquier superadministrador activo recibe automáticamente todos los avisos de la tienda: campana (Mis avisos), correo
--    con detalles y notificación push en su teléfono. No hace falta apuntarlo evento por evento; la lista de Destinatarios
--    sigue igual para el resto del equipo. Nunca se avisa a la persona por su propia acción.
-- 2) Eventos nuevos: el colaborador activa su cuenta (o la invitación queda bloqueada), crea o modifica un artículo
--    (precio, descuento, existencias, visibilidad), crea/modifica/quita una promoción, y MCP930 valida un aporte recibido.
-- 3) Cada correo interno lleva «detalle»: el artículo (precio publicado, descuento, ITBIS, aporte, existencias, imagen), la
--    operación (comprador, líneas, totales) o la liquidación (importes y pago), y siempre la tienda que lo hace.
-- 4) Push: filas tipo «push» en la misma cola; las envía send-store-notifications a los teléfonos vinculados a la cuenta
--    (push_tokens.user_id, lo fija la app al iniciar sesión en Administración).
-- Rollback: supabase/rollbacks/tienda_avisos_superadmin.down.sql

-- ---------------------------------------------------------------------------------------------------------------------
-- Teléfonos vinculados a una cuenta (solo para los avisos de administración)
-- ---------------------------------------------------------------------------------------------------------------------
alter table public.push_tokens add column if not exists user_id uuid references auth.users(id) on delete set null;
create index if not exists push_tokens_user_idx on public.push_tokens (user_id) where user_id is not null;

create or replace function public.push_vincular_cuenta(p_token text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Inicia sesión.' using errcode = '42501'; end if;
  update public.push_tokens set user_id = auth.uid(), activo = true, last_seen_at = now() where token = p_token;
end $$;
create or replace function public.push_desvincular_cuenta(p_token text)
returns void language sql security definer set search_path = '' as $$
  update public.push_tokens set user_id = null where token = p_token and user_id = auth.uid();
$$;
revoke all on function public.push_vincular_cuenta(text) from public, anon;
revoke all on function public.push_desvincular_cuenta(text) from public, anon;
grant execute on function public.push_vincular_cuenta(text) to authenticated;
grant execute on function public.push_desvincular_cuenta(text) to authenticated;

alter table public.tienda_notificaciones drop constraint if exists tienda_notificaciones_tipo_check;
alter table public.tienda_notificaciones add constraint tienda_notificaciones_tipo_check
  check (tipo in ('administracion', 'comprador', 'vendedor', 'interno', 'equipo', 'push'));

-- ---------------------------------------------------------------------------------------------------------------------
-- Catálogo de eventos: + colaborador_activado, articulo_modificado, promocion_modificada, aporte_registrado
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.tienda_eventos_aviso()
 returns table(evento text, etiqueta text, permiso text)
 language sql
 immutable
as $function$
  values ('nuevo_pedido','Nuevo pedido','store_orders.view'),('pago_confirmado','Pago confirmado o informado','store_orders.view'),
  ('pedido_entregado','Pedido entregado o informado','store_orders.view'),('cancelacion','Cancelación (o solicitud)','store_orders.view'),
  ('reembolso','Reembolso (o solicitud)','store_orders.view'),('stock_bajo','Stock bajo','store_articles.view'),
  ('articulo_pendiente','Artículo pendiente de aprobación','store_articles.review'),('articulo_aprobado','Artículo aprobado','store_articles.view'),
  ('articulo_rechazado','Artículo rechazado','store_articles.view'),('acuerdo_modificado','Modificación del acuerdo solidario','store_vendors.view'),
  ('aporte_pendiente','Aporte pendiente (exigible o informado)','store_finance.view'),('liquidacion_preparada','Liquidación preparada','store_finance.view'),
  ('liquidacion_pendiente_validacion','Liquidación pendiente de validación','store_finance.view'),('liquidacion_confirmada','Liquidación confirmada','store_finance.view'),
  ('liquidacion_descartada','Liquidación descartada','store_finance.view'),
  ('perfil_actualizado','Perfil de colaborador actualizado','store_vendors.view'),
  ('colaborador_activado','Colaborador activó su cuenta (o invitación bloqueada)','store_vendors.view'),
  ('articulo_modificado','Artículo creado o modificado por el colaborador','store_articles.view'),
  ('promocion_modificada','Promoción del colaborador','store_articles.view'),
  ('aporte_registrado','Aporte recibido y validado','store_finance.view')
$function$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Destino de cada aviso (qué caso abre): + art-mod, cobro, activado, promo
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.tienda_aviso_destino(p_clave text, p_evento text, p_vendedor uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  resto text := regexp_replace(coalesce(p_clave, ''), '^int:[^:]+:[^:]+:', '');
  tipo text := split_part(resto, ':', 1);
  ref text := split_part(resto, ':', 2);
  rid uuid; d jsonb;
begin
  if tipo = 'decl' then ref := split_part(resto, ':', 3); end if;
  if ref !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return case when p_vendedor is not null then jsonb_build_object('tipo', 'vendedor', 'id', p_vendedor) end;
  end if;
  rid := ref::uuid;
  if tipo like 'op-%' or tipo = 'decl' then
    select jsonb_build_object('tipo', 'operacion', 'id', ov.id, 'orden_id', ov.orden_id) into d
      from public.tienda_orden_vendedores ov where ov.id = rid;
  elsif tipo in ('reemb', 'reembolso') then
    select jsonb_build_object('tipo', 'operacion', 'id', r.orden_vendedor_id, 'orden_id', r.orden_id) into d
      from public.tienda_reembolsos r where r.id = rid;
  elsif tipo like 'liq-%' then
    select jsonb_build_object('tipo', 'liquidacion', 'id', l.id) into d from public.tienda_liquidaciones_vendedor l where l.id = rid;
  elsif tipo in ('aporte-decl', 'aporte-decl-r') then
    select jsonb_build_object('tipo', 'liquidacion', 'id', a.liquidacion_id) into d from public.tienda_aportes_declarados a where a.id = rid;
  elsif tipo = 'cobro' then
    select jsonb_build_object('tipo', 'liquidacion', 'id', c.liquidacion_id) into d from public.tienda_conciliaciones c where c.id = rid;
  elsif tipo in ('art-pend', 'art-rev', 'aporte-art', 'art-mod') then
    select jsonb_build_object('tipo', 'articulo', 'id', a.id) into d from public.tienda_articulos a where a.id = rid;
  elsif tipo = 'stock' then
    select jsonb_build_object('tipo', 'articulo', 'id', v.articulo_id) into d from public.tienda_variantes v where v.id = rid;
  elsif tipo in ('acuerdo', 'perfil', 'bienvenida', 'activado') then
    select jsonb_build_object('tipo', 'vendedor', 'id', v.id) into d from public.tienda_vendedores v where v.id = rid;
  end if;
  if d is null and p_vendedor is not null then d := jsonb_build_object('tipo', 'vendedor', 'id', p_vendedor); end if;
  return d;
end $$;
revoke all on function public.tienda_aviso_destino(text, text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Detalle para el correo interno (solo equipo de MCP930: incluye aporte y datos de contacto)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.tienda_aviso_detalle(p_clave text, p_evento text, p_vendedor uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  dst jsonb := public.tienda_aviso_destino(p_clave, p_evento, p_vendedor);
  t text := dst ->> 'tipo';
  resto text := regexp_replace(coalesce(p_clave, ''), '^int:[^:]+:[^:]+:', '');
  prefijo text := split_part(resto, ':', 1);
  ref text := split_part(resto, ':', 2);
  vid uuid := p_vendedor; mon text; out jsonb := '{}'::jsonb; x jsonb;
begin
  if t = 'articulo' then
    select jsonb_build_object('nombre', a.nombre, 'sku', a.sku, 'categoria', c.nombre, 'descripcion', left(a.descripcion, 300),
             'precio', a.precio, 'descuento_pct', a.descuento_pct, 'descuento_desde', a.descuento_desde, 'descuento_hasta', a.descuento_hasta,
             'itbis_pct', a.itbis_pct, 'aporte_pct', a.aporte_pct, 'estado', a.estado, 'revision', a.revision_estado,
             'pendiente', case when a.contenido_pendiente is null then null else a.contenido_pendiente - 'imagenes' end,
             'imagen', (select i.url from public.tienda_imagenes i where i.articulo_id = a.id order by i.principal desc, i.orden limit 1),
             'disponibles', (select coalesce(sum(greatest(v.cantidad - v.reservada, 0)), 0) from public.tienda_variantes v where v.articulo_id = a.id),
             'variantes', (select jsonb_agg(jsonb_build_object('talla', v.talla, 'color', v.color, 'disponibles', greatest(v.cantidad - v.reservada, 0)) order by v.talla, v.color)
                             from public.tienda_variantes v where v.articulo_id = a.id and (v.talla <> '' or v.color <> ''))),
           a.vendedor_id
      into x, vid
      from public.tienda_articulos a left join public.tienda_categorias c on c.id = a.categoria_id
     where a.id = (dst ->> 'id')::uuid;
    out := jsonb_build_object('articulo', x);
  elsif t = 'operacion' then
    select jsonb_build_object('pedido', o.numero, 'referencia', ov.referencia, 'fecha', o.created_at, 'comprador', btrim(o.nombre || ' ' || o.apellido),
             'telefono', o.telefono, 'email', o.email, 'estado', ov.estado, 'estado_pago', ov.estado_pago,
             'subtotal', ov.subtotal, 'descuento', ov.descuento, 'itbis', ov.itbis, 'total', ov.total, 'aporte', ov.aporte,
             'reserva_vence_at', o.reserva_vence_at,
             'lineas', (select jsonb_agg(jsonb_build_object('articulo', l.nombre, 'talla', l.talla, 'color', l.color, 'cantidad', l.cantidad,
                                                            'precio', l.precio_unitario, 'itbis_pct', l.itbis_pct, 'total', l.total) order by l.nombre)
                          from public.tienda_orden_lineas l where l.orden_vendedor_id = ov.id)),
           o.moneda, coalesce(ov.vendedor_id, vid)
      into x, mon, vid
      from public.tienda_orden_vendedores ov join public.tienda_ordenes o on o.id = ov.orden_id
     where ov.id = (dst ->> 'id')::uuid;
    out := jsonb_build_object('operacion', x);
  elsif t = 'liquidacion' then
    select jsonb_build_object('numero', l.numero, 'periodo_desde', l.periodo_desde, 'periodo_hasta', l.periodo_hasta, 'estado', l.estado,
             'aporte_bruto', l.aporte_bruto, 'ajustes', l.ajustes_aplicados, 'aporte_neto', l.aporte_neto,
             'operaciones', (select count(*) from public.tienda_liquidacion_items i where i.liquidacion_id = l.id)),
           l.moneda, l.vendedor_id
      into x, mon, vid
      from public.tienda_liquidaciones_vendedor l where l.id = (dst ->> 'id')::uuid;
    out := jsonb_build_object('liquidacion', x);
    if prefijo in ('aporte-decl', 'aporte-decl-r') and ref ~* '^[0-9a-f-]{36}$' then
      select jsonb_build_object('tipo', 'informado', 'importe', a.importe, 'fecha', a.fecha, 'referencia', a.referencia, 'archivo', a.nombre_archivo)
        into x from public.tienda_aportes_declarados a where a.id = ref::uuid;
      out := out || jsonb_build_object('pago', x);
    elsif prefijo = 'cobro' and ref ~* '^[0-9a-f-]{36}$' then
      select jsonb_build_object('tipo', 'validado', 'importe', c.importe_bruto, 'moneda', c.moneda, 'fecha', c.fecha, 'metodo', c.metodo,
               'referencia', c.referencia_bancaria, 'equivalente_dop', c.equivalente_dop)
        into x from public.tienda_conciliaciones c where c.id = ref::uuid;
      out := out || jsonb_build_object('pago', x);
    end if;
  end if;
  if vid is not null then
    select jsonb_build_object('nombre', v.nombre_comercial, 'codigo', v.codigo, 'contacto', v.contacto_nombre, 'email', v.contacto_email,
             'telefono', v.contacto_telefono, 'pais', v.pais, 'acceso', v.acceso_estado,
             'aporte', case when v.aporte_modo = 'general' then v.aporte_pct end),
           coalesce(mon, v.moneda)
      into x, mon from public.tienda_vendedores v where v.id = vid;
    out := out || jsonb_build_object('tienda', x);
  end if;
  return out || jsonb_build_object('moneda', coalesce(mon, (select c.moneda from public.tienda_config c limit 1), 'DOP'), 'destino', dst);
exception when others then
  -- El detalle nunca puede impedir la acción: si algo falla, el aviso sale con su texto.
  return jsonb_build_object('destino', dst);
end $$;
revoke all on function public.tienda_aviso_detalle(text, text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Emisión: destinatarios configurados (igual que antes) + todos los superadmin (campana, correo con detalle y push)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.tienda_aviso_emitir(p_evento text, p_titulo text, p_cuerpo text, p_clave text, p_vendedor uuid default null, p_colaborador boolean default true, p_correo boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare r record; perm text; colab uuid; correo text; detalle jsonb; datos_correo jsonb; actor uuid := auth.uid();
begin
  select e.permiso into perm from public.tienda_eventos_aviso() e where e.evento = p_evento;
  if perm is null then raise exception 'Evento de aviso desconocido: %', p_evento; end if;
  detalle := public.tienda_aviso_detalle(p_clave, p_evento, p_vendedor);
  datos_correo := jsonb_build_object('generico', true, 'titulo', p_titulo, 'cuerpo', p_cuerpo, 'evento', p_evento, 'detalle', detalle);
  for r in select * from public.notification_recipients where form = 'store' and active and evento = p_evento loop
    if r.user_id is not null then
      if not public.tienda_usuario_permiso(r.user_id, perm) then
        update public.notification_recipients set active = false where id = r.id;
        perform public.tienda_auditar('aviso.destinatario_revocado', 'notification_recipients', r.id::text, jsonb_build_object('evento', p_evento, 'motivo', 'sin permiso ' || perm));
        continue;
      end if;
      insert into public.tienda_notificaciones (tipo, destinatario, user_id, evento, titulo, cuerpo, estado, clave, vendedor_id, datos)
      values ('interno', 'Mis avisos', r.user_id, p_evento, p_titulo, p_cuerpo, 'enviada', 'int:' || r.user_id || ':' || p_evento || ':' || p_clave, p_vendedor, jsonb_build_object('generico', true))
      on conflict do nothing;
    end if;
    correo := lower(btrim(r.email));
    if p_correo and correo ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
      insert into public.tienda_notificaciones (tipo, destinatario, evento, titulo, cuerpo, estado, clave, vendedor_id, datos)
      values ('equipo', correo, p_evento, p_titulo, p_cuerpo, 'pendiente', 'eq:' || correo || ':' || p_evento || ':' || p_clave, p_vendedor, datos_correo)
      on conflict do nothing;
    end if;
  end loop;
  -- Todos los superadmin activos, sin configuración. Mismas claves que arriba: si además están apuntados, no se duplica.
  -- El correo de «Nuevo pedido» ya lo reciben con todo el detalle por send-store-notifications (correo de la orden).
  for r in select ur.user_id, lower(btrim(coalesce(au.email, ur.email))) as email
             from public.user_roles ur left join auth.users au on au.id = ur.user_id
            where ur.is_super_admin and not ur.is_revoked loop
    continue when actor is not null and r.user_id = actor;
    insert into public.tienda_notificaciones (tipo, destinatario, user_id, evento, titulo, cuerpo, estado, clave, vendedor_id, datos)
    values ('interno', 'Mis avisos', r.user_id, p_evento, p_titulo, p_cuerpo, 'enviada', 'int:' || r.user_id || ':' || p_evento || ':' || p_clave, p_vendedor, jsonb_build_object('generico', true))
    on conflict do nothing;
    insert into public.tienda_notificaciones (tipo, destinatario, user_id, evento, titulo, cuerpo, estado, clave, vendedor_id, datos)
    values ('push', 'Teléfono', r.user_id, p_evento, p_titulo, p_cuerpo, 'pendiente', 'push:' || r.user_id || ':' || p_evento || ':' || p_clave, p_vendedor,
            jsonb_build_object('destino', detalle -> 'destino'))
    on conflict do nothing;
    if p_evento <> 'nuevo_pedido' and r.email ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
      insert into public.tienda_notificaciones (tipo, destinatario, evento, titulo, cuerpo, estado, clave, vendedor_id, datos)
      values ('equipo', r.email, p_evento, p_titulo, p_cuerpo, 'pendiente', 'eq:' || r.email || ':' || p_evento || ':' || p_clave, p_vendedor, datos_correo)
      on conflict do nothing;
    end if;
  end loop;
  if p_colaborador and p_vendedor is not null then
    select user_id into colab from public.tienda_vendedores where id = p_vendedor and acceso_estado = 'activo';
    if colab is not null then
      insert into public.tienda_notificaciones (tipo, destinatario, user_id, evento, titulo, cuerpo, estado, clave, vendedor_id, datos)
      values ('interno', 'Mis avisos', colab, p_evento, p_titulo, p_cuerpo, 'enviada', 'int:' || colab || ':' || p_evento || ':' || p_clave, p_vendedor, jsonb_build_object('generico', true))
      on conflict do nothing;
    end if;
  end if;
end; $$;
revoke all on function public.tienda_aviso_emitir(text, text, text, text, uuid, boolean, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Cola de push y correos de superadmin (solo la función de servidor, con la service role)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.tienda_push_por_enviar(p_limite integer default 50)
returns table (id uuid, titulo text, cuerpo text, datos jsonb, tokens text[]) language sql security definer set search_path = '' as $$
  with reclamadas as (
    update public.tienda_notificaciones n set estado = 'enviando', updated_at = now()
     where n.id in (select c.id from public.tienda_notificaciones c
                     where c.tipo = 'push' and c.intentos < 5
                       and (c.estado = 'pendiente' or (c.estado = 'enviando' and c.updated_at < now() - interval '10 minutes'))
                     order by c.created_at limit greatest(1, least(coalesce(p_limite, 50), 200)) for update skip locked)
    returning n.id, n.titulo, n.cuerpo, n.datos, n.user_id)
  select r.id, r.titulo, r.cuerpo, r.datos,
         coalesce((select array_agg(t.token) from public.push_tokens t where t.user_id = r.user_id and t.activo), '{}')
    from reclamadas r;
$$;
create or replace function public.tienda_push_resultado(p_id uuid, p_enviados integer, p_error text default null, p_muertos text[] default '{}')
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.tienda_notificaciones
     set estado = case when p_enviados > 0 then 'enviada' when p_error is null then 'omitida' else 'fallida' end,
         intentos = intentos + 1, enviada_at = case when p_enviados > 0 then now() else enviada_at end,
         ultimo_error = case when p_enviados > 0 then null when p_error is null then 'Sin teléfono vinculado a la cuenta' else left(p_error, 500) end,
         updated_at = now()
   where id = p_id and estado <> 'enviada';
  if coalesce(array_length(p_muertos, 1), 0) > 0 then update public.push_tokens set activo = false where token = any(p_muertos); end if;
end $$;
create or replace function public.tienda_superadmin_correos()
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct e), '{}') from (
    select lower(btrim(coalesce(au.email, ur.email))) as e
      from public.user_roles ur left join auth.users au on au.id = ur.user_id
     where ur.is_super_admin and not ur.is_revoked) s
   where e ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$';
$$;
revoke all on function public.tienda_push_por_enviar(integer) from public, anon, authenticated;
revoke all on function public.tienda_push_resultado(uuid, integer, text, text[]) from public, anon, authenticated;
revoke all on function public.tienda_superadmin_correos() from public, anon, authenticated;
grant execute on function public.tienda_push_por_enviar(integer) to service_role;
grant execute on function public.tienda_push_resultado(uuid, integer, text, text[]) to service_role;
grant execute on function public.tienda_superadmin_correos() to service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- Nuevos avisos en las acciones del colaborador
-- ---------------------------------------------------------------------------------------------------------------------

-- Invitación aceptada (cuenta activa) o bloqueada.
create or replace function public.tienda_colab_aceptar(p_invitacion uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare i record; v record; uid uuid := auth.uid(); conflicto text;
begin
  if uid is null then raise exception 'Inicia sesión para aceptar la invitación.' using errcode = '42501'; end if;
  select * into i from public.tienda_colab_invitaciones where id = p_invitacion for update;
  if not found or i.user_id <> uid then raise exception 'Esta invitación no corresponde a tu cuenta.' using errcode = '42501'; end if;
  if i.estado = 'usada' then raise exception 'Esta invitación ya se utilizó.' using errcode = '22023'; end if;
  if i.estado <> 'pendiente' then raise exception 'Esta invitación ya no es válida (%).', i.estado using errcode = '22023'; end if;
  if i.expira_at < now() then
    update public.tienda_colab_invitaciones set estado = 'expirada' where id = p_invitacion;
    raise exception 'La invitación caducó. Pide a MCP930 una nueva.' using errcode = '22023';
  end if;
  select * into v from public.tienda_vendedores where id = i.vendedor_id for update;
  if not v.activo then raise exception 'El colaborador está desactivado.' using errcode = '42501'; end if;
  -- Casos ambiguos: no se inventan reglas; se bloquea y queda para el propietario.
  if v.user_id is not null and v.user_id <> uid then conflicto := 'la ficha ya está vinculada a otra cuenta';
  elsif exists (select 1 from public.tienda_vendedores where user_id = uid and id <> v.id) then conflicto := 'la cuenta ya está vinculada a otra ficha de colaborador';
  elsif exists (select 1 from public.user_roles where user_id = uid and is_revoked) then conflicto := 'la cuenta está revocada en MCP930';
  elsif exists (select 1 from public.user_roles where user_id = uid and is_super_admin) then conflicto := 'la cuenta es de superadministradora';
  elsif exists (select 1 from public.admin_role_assignments where user_id = uid and role_id <> public.tienda_rol_colaborador()) then conflicto := 'la cuenta ya tiene un rol administrativo';
  elsif exists (select 1 from public.admin_user_permission_overrides where user_id = uid and allowed) then conflicto := 'la cuenta tiene permisos administrativos individuales';
  end if;
  if conflicto is not null then
    update public.tienda_colab_invitaciones set estado = 'bloqueada', motivo = conflicto where id = p_invitacion;
    -- 2026-12-13: la ficha refleja el bloqueo (antes seguía en «invitado» y se veía «Invitación pendiente»).
    update public.tienda_vendedores set acceso_estado = 'bloqueado' where id = v.id and acceso_estado = 'invitado';
    perform public.tienda_auditar('colaborador.vinculacion_bloqueada', 'tienda_vendedores', v.id::text, jsonb_build_object('invitacion', p_invitacion, 'motivo', conflicto));
    perform public.tienda_aviso_emitir('colaborador_activado', 'Invitación bloqueada · ' || v.nombre_comercial,
      'La cuenta ' || i.email || ' intentó aceptar la invitación, pero quedó bloqueada: ' || conflicto || '. Revisa el caso en la ficha del colaborador.',
      'activado:' || v.id || ':' || p_invitacion, v.id, false);
    return jsonb_build_object('bloqueada', true, 'mensaje', 'No se pudo vincular la cuenta: ' || conflicto || '. MCP930 revisará el caso y te avisará.');
  end if;
  insert into public.user_roles (user_id, email, nombre, is_super_admin, permissions, is_revoked)
  values (uid, i.email, v.nombre_comercial, false, array['read_only'], false) on conflict (user_id) do nothing;
  update public.tienda_vendedores set user_id = uid, acceso_estado = 'activo' where id = v.id;
  insert into public.admin_role_assignments (user_id, role_id, assigned_by) values (uid, public.tienda_rol_colaborador(), i.created_by)
  on conflict (user_id) do nothing;
  update public.tienda_colab_invitaciones set estado = 'usada', usada_at = now() where id = p_invitacion;
  perform public.tienda_auditar('colaborador.vinculado', 'tienda_vendedores', v.id::text, jsonb_build_object('invitacion', p_invitacion, 'usuario', uid));
  perform public.tienda_aviso_colaborador(v.id, 'acuerdo_modificado', 'Bienvenida a Mi Tienda Solidaria',
    'Tu cuenta quedó vinculada a ' || v.nombre_comercial || '. Ya puedes gestionar tus artículos, pedidos y aportes.', 'bienvenida:' || v.id);
  perform public.tienda_aviso_emitir('colaborador_activado', 'Colaborador activo · ' || v.nombre_comercial,
    v.nombre_comercial || ' aceptó la invitación con ' || i.email || '. Su cuenta ya está activa en Mi Tienda Solidaria.',
    'activado:' || v.id || ':' || p_invitacion, v.id, false);
  return jsonb_build_object('vendedor', v.id);
end; $function$;

-- Artículo: alta y cambios directos (precio, descuento, fechas, existencias) avisan como «articulo_modificado».
-- Los cambios de contenido de un artículo aprobado siguen yendo a revisión («articulo_pendiente»), como antes.
create or replace function public.tienda_portal_articulo_guardar(p_id uuid, p_datos jsonb, p_variantes jsonb, p_imagenes jsonb)
 returns uuid
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v uuid := public.tienda_portal_exigir(); a public.tienda_articulos; k text; nuevo boolean := p_id is null; vend record;
  contenido jsonb := '{}'::jsonb; cambia boolean := false; x jsonb; ids uuid[] := '{}'; n int := 0; cfg record; sku text; vid uuid;
  antes public.tienda_articulos; var_antes jsonb; var_despues jsonb; cambios text[] := '{}'; mon text;
begin
  for k in select jsonb_object_keys(coalesce(p_datos, '{}'::jsonb)) loop
    if k in ('itbis_pct', 'aporte_pct') then raise exception 'El ITBIS y el aporte solidario los fija MCP930.' using errcode = '42501'; end if;
    if k not in ('nombre', 'descripcion', 'categoria_id', 'precio', 'descuento_pct', 'descuento_desde', 'descuento_hasta') then raise exception 'Campo no admitido: %.', k using errcode = '22023'; end if;
  end loop;
  if p_datos ? 'categoria_id' and not exists (select 1 from public.tienda_categorias where id = (p_datos ->> 'categoria_id')::uuid and activa) then
    raise exception 'Elige una categoría activa.' using errcode = '22023';
  end if;
  if p_imagenes is not null and jsonb_array_length(p_imagenes) > 10 then raise exception 'Máximo 10 imágenes por artículo.' using errcode = '22023'; end if;
  select * into vend from public.tienda_vendedores where id = v;
  mon := coalesce(vend.moneda, (select c.moneda from public.tienda_config c limit 1), 'DOP');
  if nuevo then
    select * into cfg from public.tienda_config limit 1;
    sku := 'C' || substr(vend.codigo, 2) || '-' || to_char(now(), 'YYMMDDHH24MISS') || lpad((floor(random() * 100))::text, 2, '0');
    insert into public.tienda_articulos (sku, nombre, descripcion, categoria_id, precio, descuento_pct, descuento_desde, descuento_hasta, itbis_pct, aporte_pct, usa_variantes, estado, vendedor_id, created_by, creado_por_colaborador)
    values (sku, btrim(p_datos ->> 'nombre'), btrim(p_datos ->> 'descripcion'), (p_datos ->> 'categoria_id')::uuid, (p_datos ->> 'precio')::numeric,
            coalesce((p_datos ->> 'descuento_pct')::numeric, 0), nullif(p_datos ->> 'descuento_desde', '')::date, nullif(p_datos ->> 'descuento_hasta', '')::date, coalesce(cfg.itbis_pct_default, 18), case when vend.aporte_modo = 'general' then vend.aporte_pct end,
            coalesce(jsonb_array_length(p_variantes), 0) > 1 or exists (select 1 from jsonb_array_elements(coalesce(p_variantes, '[]')) e where coalesce(e ->> 'talla', '') <> '' or coalesce(e ->> 'color', '') <> ''),
            'borrador', v, auth.uid(), true)
    returning * into a;
  else
    select * into a from public.tienda_articulos where id = p_id and vendedor_id = v for update;
    if not found then raise exception 'El artículo no existe o no es tuyo.' using errcode = '42501'; end if;
    if a.estado = 'desactivado' then raise exception 'MCP930 desactivó este artículo: contacta con el equipo.' using errcode = '42501'; end if;
    antes := a;
    select coalesce(jsonb_agg(jsonb_build_object('t', talla, 'c', color, 'n', cantidad) order by talla, color), '[]'::jsonb) into var_antes from public.tienda_variantes where articulo_id = a.id;
    -- Precio y descuento: directos.
    update public.tienda_articulos set precio = coalesce((p_datos ->> 'precio')::numeric, precio), descuento_pct = coalesce((p_datos ->> 'descuento_pct')::numeric, descuento_pct),
           descuento_desde = case when p_datos ? 'descuento_desde' then nullif(p_datos ->> 'descuento_desde', '')::date else descuento_desde end,
           descuento_hasta = case when p_datos ? 'descuento_hasta' then nullif(p_datos ->> 'descuento_hasta', '')::date else descuento_hasta end,
           usa_variantes = case when p_variantes is null then usa_variantes else coalesce(jsonb_array_length(p_variantes), 0) > 1 or exists (select 1 from jsonb_array_elements(p_variantes) e where coalesce(e ->> 'talla', '') <> '' or coalesce(e ->> 'color', '') <> '') end
     where id = a.id returning * into a;
    -- Contenido: directo si nunca se aprobó; en revisión si ya está aprobado (sin tocar la versión publicada).
    foreach k in array array['nombre', 'descripcion', 'categoria_id'] loop
      if p_datos ? k and (p_datos ->> k) is distinct from (to_jsonb(a) ->> k) then contenido := contenido || jsonb_build_object(k, btrim(p_datos ->> k)); cambia := true; end if;
    end loop;
    if p_imagenes is not null and p_imagenes is distinct from coalesce((select jsonb_agg(jsonb_build_object('url', i.url, 'orden', i.orden, 'principal', i.principal) order by i.orden) from public.tienda_imagenes i where i.articulo_id = a.id), '[]'::jsonb) then
      contenido := contenido || jsonb_build_object('imagenes', p_imagenes); cambia := true;
    end if;
    if cambia and a.aprobado_at is null then
      update public.tienda_articulos set nombre = coalesce(contenido ->> 'nombre', nombre), descripcion = coalesce(contenido ->> 'descripcion', descripcion),
             categoria_id = coalesce((contenido ->> 'categoria_id')::uuid, categoria_id), revision_estado = case when revision_estado = 'rechazada' then 'ninguna' else revision_estado end
       where id = a.id returning * into a;
    elsif cambia then
      update public.tienda_articulos set contenido_pendiente = coalesce(contenido_pendiente, '{}'::jsonb) || contenido, revision_estado = 'pendiente', enviado_revision_at = now(), revision_motivo = null
       where id = a.id returning * into a;
      perform public.tienda_aviso_emitir('articulo_pendiente', 'Cambios para revisar · ' || a.nombre, vend.nombre_comercial || ' modificó el contenido de un artículo publicado. La versión aprobada sigue publicada.',
        'art-pend:' || a.id || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint, v, false);
    end if;
  end if;
  -- Imágenes (alta o artículo nunca aprobado): se aplican directamente.
  if p_imagenes is not null and (nuevo or a.aprobado_at is null) then
    for x in select * from jsonb_array_elements(p_imagenes) loop
      if not public.tienda_portal_imagen_valida(v, a.id, x ->> 'url') then raise exception 'Imagen no válida: súbela desde Mi Tienda Solidaria.' using errcode = '42501'; end if;
    end loop;
    delete from public.tienda_imagenes where articulo_id = a.id and url not in (select e ->> 'url' from jsonb_array_elements(p_imagenes) e);
    for x in select * from jsonb_array_elements(p_imagenes) loop
      update public.tienda_imagenes set orden = (x ->> 'orden')::int, principal = coalesce((x ->> 'principal')::boolean, false) where articulo_id = a.id and url = x ->> 'url';
      if not found then insert into public.tienda_imagenes (articulo_id, url, orden, principal) values (a.id, x ->> 'url', (x ->> 'orden')::int, coalesce((x ->> 'principal')::boolean, false)); end if;
    end loop;
  elsif p_imagenes is not null then
    for x in select * from jsonb_array_elements(p_imagenes) loop
      if not public.tienda_portal_imagen_valida(v, a.id, x ->> 'url') then raise exception 'Imagen no válida: súbela desde Mi Tienda Solidaria.' using errcode = '42501'; end if;
    end loop;
  end if;
  -- Variantes (tallas, colores, existencias): directas. Nunca por debajo de lo reservado; las que tienen reservas no se quitan.
  if p_variantes is not null then
    for x in select * from jsonb_array_elements(p_variantes) loop
      if coalesce((x ->> 'cantidad')::int, -1) < 0 then raise exception 'Las existencias deben ser números enteros de 0 o más.' using errcode = '22023'; end if;
      if x ? 'id' and (x ->> 'id') is not null then
        update public.tienda_variantes set talla = coalesce(x ->> 'talla', ''), color = coalesce(x ->> 'color', ''), cantidad = (x ->> 'cantidad')::int
         where id = (x ->> 'id')::uuid and articulo_id = a.id;
        if not found then raise exception 'Variante no válida.' using errcode = '22023'; end if;
        ids := ids || (x ->> 'id')::uuid;
      else
        insert into public.tienda_variantes (articulo_id, talla, color, cantidad) values (a.id, coalesce(x ->> 'talla', ''), coalesce(x ->> 'color', ''), (x ->> 'cantidad')::int)
        returning id into vid;
        ids := ids || vid;
      end if;
      n := n + 1;
    end loop;
    if exists (select 1 from public.tienda_variantes where articulo_id = a.id and not (id = any(ids)) and reservada > 0) then
      raise exception 'Una talla o color con unidades reservadas no se puede quitar.' using errcode = '22023';
    end if;
    delete from public.tienda_variantes where articulo_id = a.id and not (id = any(ids));
  end if;
  perform public.tienda_auditar(case when nuevo then 'portal.articulo_creado' else 'portal.articulo_modificado' end, 'tienda_articulos', a.id::text,
    jsonb_build_object('datos', p_datos, 'en_revision', cambia and a.aprobado_at is not null));
  -- 2026-12-17: aviso a MCP930 de toda alta y de todo cambio directo.
  if nuevo then
    perform public.tienda_aviso_emitir('articulo_modificado', 'Artículo nuevo · ' || a.nombre,
      vend.nombre_comercial || ' creó un artículo a ' || public.tienda_fmt_dinero(a.precio, mon) || ' (sin ITBIS). Queda en borrador hasta que lo envíe a publicación.',
      'art-mod:' || a.id || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint, v, false);
  else
    if a.precio is distinct from antes.precio then
      cambios := cambios || ('precio ' || public.tienda_fmt_dinero(antes.precio, mon) || ' → ' || public.tienda_fmt_dinero(a.precio, mon));
    end if;
    if a.descuento_pct is distinct from antes.descuento_pct then
      cambios := cambios || ('descuento ' || public.tienda_pct_texto(antes.descuento_pct) || ' % → ' || public.tienda_pct_texto(a.descuento_pct) || ' %');
    end if;
    if a.descuento_desde is distinct from antes.descuento_desde or a.descuento_hasta is distinct from antes.descuento_hasta then
      cambios := cambios || 'fechas del descuento'::text;
    end if;
    if p_variantes is not null then
      select coalesce(jsonb_agg(jsonb_build_object('t', talla, 'c', color, 'n', cantidad) order by talla, color), '[]'::jsonb) into var_despues from public.tienda_variantes where articulo_id = a.id;
      if var_despues is distinct from var_antes then cambios := cambios || 'existencias'::text; end if;
    end if;
    if cardinality(cambios) > 0 then
      perform public.tienda_aviso_emitir('articulo_modificado', 'Artículo modificado · ' || a.nombre,
        vend.nombre_comercial || ' cambió: ' || array_to_string(cambios, '; ') || '.',
        'art-mod:' || a.id || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint, v, false);
    end if;
  end if;
  return a.id;
end; $function$;

-- Mostrar u ocultar un artículo aprobado.
create or replace function public.tienda_portal_articulo_visible(p_id uuid, p_visible boolean)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v uuid := public.tienda_portal_exigir(); a record;
begin
  select * into a from public.tienda_articulos where id = p_id and vendedor_id = v for update;
  if not found then raise exception 'El artículo no existe o no es tuyo.' using errcode = '42501'; end if;
  if a.estado = 'desactivado' then raise exception 'MCP930 desactivó este artículo: no puedes reactivarlo.' using errcode = '42501'; end if;
  if a.aprobado_at is null then raise exception 'El artículo todavía no está aprobado.' using errcode = '22023'; end if;
  perform set_config('tienda.estado_autorizado', 'on', true);
  update public.tienda_articulos set estado = case when p_visible then 'publicado' else 'borrador' end where id = p_id;
  perform set_config('tienda.estado_autorizado', '', true);
  perform public.tienda_auditar(case when p_visible then 'portal.articulo_reactivado' else 'portal.articulo_retirado' end, 'tienda_articulos', p_id::text, '{}'::jsonb);
  if (a.estado = 'publicado') is distinct from p_visible then
    perform public.tienda_aviso_emitir('articulo_modificado',
      case when p_visible then 'Artículo visible de nuevo · ' else 'Artículo retirado de la tienda · ' end || a.nombre,
      (select nombre_comercial from public.tienda_vendedores where id = v) ||
        case when p_visible then ' volvió a mostrar el artículo en la Tienda Solidaria.' else ' ocultó el artículo: ya no se ve en la Tienda Solidaria.' end,
      'art-mod:' || p_id || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint, v, false);
  end if;
end; $function$;

-- Promociones del colaborador.
create or replace function public.tienda_promocion_texto(p_categoria uuid, p_pct numeric, p_desde date, p_hasta date)
returns text language sql stable set search_path = '' as $$
  select public.tienda_pct_texto(p_pct) || ' % de descuento en '
    || coalesce('la categoría «' || (select c.nombre from public.tienda_categorias c where c.id = p_categoria) || '»', 'todos sus artículos')
    || case when p_desde is not null and p_hasta is not null then ', del ' || to_char(p_desde, 'DD/MM/YYYY') || ' al ' || to_char(p_hasta, 'DD/MM/YYYY')
            when p_desde is not null then ', desde el ' || to_char(p_desde, 'DD/MM/YYYY')
            when p_hasta is not null then ', hasta el ' || to_char(p_hasta, 'DD/MM/YYYY')
            else ', sin fecha de fin' end || '.';
$$;

create or replace function public.tienda_portal_promocion_guardar(p_id uuid, p_categoria uuid, p_pct numeric, p_desde date, p_hasta date)
 returns uuid
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v uuid := public.tienda_portal_exigir(); antes public.tienda_promociones_colaborador; r public.tienda_promociones_colaborador; vend text;
begin
  if p_pct is null or p_pct <= 0 or p_pct > 100 or round(p_pct, 2) <> p_pct then
    raise exception 'El descuento debe ser mayor que 0 %% y hasta 100 %%, con hasta 2 decimales.' using errcode = '22023';
  end if;
  if p_desde is not null and p_hasta is not null and p_hasta < p_desde then
    raise exception 'La fecha de fin no puede ser anterior a la de inicio.' using errcode = '22023';
  end if;
  if p_categoria is not null and not exists (select 1 from public.tienda_categorias where id = p_categoria and activa) then
    raise exception 'Elige una categoría activa.' using errcode = '22023';
  end if;
  if p_id is null then
    if exists (select 1 from public.tienda_promociones_colaborador where vendedor_id = v and categoria_id is not distinct from p_categoria) then
      raise exception 'Ya tienes una promoción para ese alcance: cámbiala en lugar de crear otra.' using errcode = '23505';
    end if;
    insert into public.tienda_promociones_colaborador (vendedor_id, categoria_id, descuento_pct, descuento_desde, descuento_hasta)
      values (v, p_categoria, p_pct, p_desde, p_hasta) returning * into r;
  else
    select * into antes from public.tienda_promociones_colaborador where id = p_id and vendedor_id = v for update;
    if not found then raise exception 'La promoción no existe o no es tuya.' using errcode = '42501'; end if;
    if p_categoria is distinct from antes.categoria_id and exists (select 1 from public.tienda_promociones_colaborador where vendedor_id = v and categoria_id is not distinct from p_categoria and id <> p_id) then
      raise exception 'Ya tienes una promoción para ese alcance.' using errcode = '23505';
    end if;
    update public.tienda_promociones_colaborador set categoria_id = p_categoria, descuento_pct = p_pct, descuento_desde = p_desde, descuento_hasta = p_hasta, updated_at = now()
     where id = p_id returning * into r;
  end if;
  perform public.tienda_auditar(case when p_id is null then 'promocion_colaborador.creada' else 'promocion_colaborador.modificada' end,
    'tienda_promociones_colaborador', r.id::text, jsonb_build_object('vendedor', v, 'antes', case when p_id is null then null else to_jsonb(antes) end, 'despues', to_jsonb(r)));
  select nombre_comercial into vend from public.tienda_vendedores where id = v;
  perform public.tienda_aviso_emitir('promocion_modificada', case when p_id is null then 'Promoción nueva · ' else 'Promoción modificada · ' end || vend,
    vend || ' ' || case when p_id is null then 'creó' else 'modificó' end || ' una promoción: ' || public.tienda_promocion_texto(r.categoria_id, r.descuento_pct, r.descuento_desde, r.descuento_hasta)
      || case when p_id is not null then ' Antes: ' || public.tienda_promocion_texto(antes.categoria_id, antes.descuento_pct, antes.descuento_desde, antes.descuento_hasta) else '' end,
    'promo:' || r.id || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint, v, false);
  return r.id;
end; $function$;

create or replace function public.tienda_portal_promocion_quitar(p_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v uuid := public.tienda_portal_exigir(); r public.tienda_promociones_colaborador; vend text;
begin
  delete from public.tienda_promociones_colaborador where id = p_id and vendedor_id = v returning * into r;
  if r.id is null then raise exception 'La promoción no existe o no es tuya.' using errcode = '42501'; end if;
  perform public.tienda_auditar('promocion_colaborador.quitada', 'tienda_promociones_colaborador', r.id::text, jsonb_build_object('vendedor', v, 'antes', to_jsonb(r)));
  select nombre_comercial into vend from public.tienda_vendedores where id = v;
  perform public.tienda_aviso_emitir('promocion_modificada', 'Promoción quitada · ' || vend,
    vend || ' quitó su promoción: ' || public.tienda_promocion_texto(r.categoria_id, r.descuento_pct, r.descuento_desde, r.descuento_hasta),
    'promo:' || r.id || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint, v, false);
end; $function$;

-- Aporte recibido: cuando MCP930 valida el cobro (doble validación) de una liquidación.
create or replace function public.tienda_eventos_cobro()
returns trigger language plpgsql security definer set search_path = '' as $$
declare l record; vend text;
begin
  if not (new.estado = 'validada' and old.estado is distinct from 'validada') then return null; end if;
  select numero, vendedor_id into l from public.tienda_liquidaciones_vendedor where id = new.liquidacion_id;
  select nombre_comercial into vend from public.tienda_vendedores where id = l.vendedor_id;
  perform public.tienda_aviso_emitir('aporte_registrado', 'Aporte recibido · ' || l.numero,
    coalesce(vend, 'Colaborador') || ' · cobro de ' || public.tienda_fmt_dinero(new.importe_bruto, new.moneda) || ' validado'
      || coalesce(' (ref. ' || nullif(btrim(new.referencia_bancaria), '') || ')', '') || '.',
    'cobro:' || new.id, l.vendedor_id, false);
  return null;
end $$;
drop trigger if exists tienda_eventos_cobro on public.tienda_conciliaciones;
create trigger tienda_eventos_cobro after update of estado on public.tienda_conciliaciones
  for each row execute function public.tienda_eventos_cobro();
