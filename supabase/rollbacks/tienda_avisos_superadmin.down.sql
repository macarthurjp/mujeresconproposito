-- Rollback de 20261231200000_tienda_avisos_superadmin: vuelve a las definiciones vigentes en producción el 2026-12-17.
-- Se borran las filas push de la cola; la columna push_tokens.user_id se conserva vacía.
drop trigger if exists tienda_eventos_cobro on public.tienda_conciliaciones;
drop function if exists public.tienda_eventos_cobro();
drop function if exists public.tienda_push_por_enviar(integer);
drop function if exists public.tienda_push_resultado(uuid, integer, text, text[]);
drop function if exists public.tienda_superadmin_correos();
drop function if exists public.tienda_aviso_detalle(text, text, uuid);
drop function if exists public.push_vincular_cuenta(text);
drop function if exists public.push_desvincular_cuenta(text);
delete from public.tienda_notificaciones where tipo = 'push';
alter table public.tienda_notificaciones drop constraint if exists tienda_notificaciones_tipo_check;
alter table public.tienda_notificaciones add constraint tienda_notificaciones_tipo_check check (tipo in ('administracion', 'comprador', 'vendedor', 'interno', 'equipo'));
update public.push_tokens set user_id = null;
CREATE OR REPLACE FUNCTION public.tienda_aviso_destino(p_clave text, p_evento text, p_vendedor uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  elsif tipo in ('art-pend', 'art-rev', 'aporte-art') then
    select jsonb_build_object('tipo', 'articulo', 'id', a.id) into d from public.tienda_articulos a where a.id = rid;
  elsif tipo = 'stock' then
    select jsonb_build_object('tipo', 'articulo', 'id', v.articulo_id) into d from public.tienda_variantes v where v.id = rid;
  elsif tipo in ('acuerdo', 'perfil', 'bienvenida') then
    select jsonb_build_object('tipo', 'vendedor', 'id', v.id) into d from public.tienda_vendedores v where v.id = rid;
  end if;
  if d is null and p_vendedor is not null then d := jsonb_build_object('tipo', 'vendedor', 'id', p_vendedor); end if;
  return d;
end $function$
;

CREATE OR REPLACE FUNCTION public.tienda_aviso_emitir(p_evento text, p_titulo text, p_cuerpo text, p_clave text, p_vendedor uuid DEFAULT NULL::uuid, p_colaborador boolean DEFAULT true, p_correo boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r record; perm text; colab uuid; correo text;
begin
  select e.permiso into perm from public.tienda_eventos_aviso() e where e.evento = p_evento;
  if perm is null then raise exception 'Evento de aviso desconocido: %', p_evento; end if;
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
      values ('equipo', correo, p_evento, p_titulo, p_cuerpo, 'pendiente', 'eq:' || correo || ':' || p_evento || ':' || p_clave, p_vendedor,
              jsonb_build_object('generico', true, 'titulo', p_titulo, 'cuerpo', p_cuerpo))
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
end; $function$
;

CREATE OR REPLACE FUNCTION public.tienda_colab_aceptar(p_invitacion uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  return jsonb_build_object('vendedor', v.id);
end; $function$
;

CREATE OR REPLACE FUNCTION public.tienda_eventos_aviso()
 RETURNS TABLE(evento text, etiqueta text, permiso text)
 LANGUAGE sql
 IMMUTABLE
AS $function$
  values ('nuevo_pedido','Nuevo pedido','store_orders.view'),('pago_confirmado','Pago confirmado o informado','store_orders.view'),
  ('pedido_entregado','Pedido entregado o informado','store_orders.view'),('cancelacion','Cancelación (o solicitud)','store_orders.view'),
  ('reembolso','Reembolso (o solicitud)','store_orders.view'),('stock_bajo','Stock bajo','store_articles.view'),
  ('articulo_pendiente','Artículo pendiente de aprobación','store_articles.review'),('articulo_aprobado','Artículo aprobado','store_articles.view'),
  ('articulo_rechazado','Artículo rechazado','store_articles.view'),('acuerdo_modificado','Modificación del acuerdo solidario','store_vendors.view'),
  ('aporte_pendiente','Aporte pendiente (exigible o informado)','store_finance.view'),('liquidacion_preparada','Liquidación preparada','store_finance.view'),
  ('liquidacion_pendiente_validacion','Liquidación pendiente de validación','store_finance.view'),('liquidacion_confirmada','Liquidación confirmada','store_finance.view'),
  ('liquidacion_descartada','Liquidación descartada','store_finance.view'),
  ('perfil_actualizado','Perfil de colaborador actualizado','store_vendors.view')
$function$
;

CREATE OR REPLACE FUNCTION public.tienda_portal_articulo_guardar(p_id uuid, p_datos jsonb, p_variantes jsonb, p_imagenes jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v uuid := public.tienda_portal_exigir(); a public.tienda_articulos; k text; nuevo boolean := p_id is null; vend record;
  contenido jsonb := '{}'::jsonb; cambia boolean := false; x jsonb; ids uuid[] := '{}'; n int := 0; cfg record; sku text; vid uuid;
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
  return a.id;
end; $function$
;

CREATE OR REPLACE FUNCTION public.tienda_portal_articulo_visible(p_id uuid, p_visible boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end; $function$
;

CREATE OR REPLACE FUNCTION public.tienda_portal_promocion_guardar(p_id uuid, p_categoria uuid, p_pct numeric, p_desde date, p_hasta date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v uuid := public.tienda_portal_exigir(); antes public.tienda_promociones_colaborador; r public.tienda_promociones_colaborador;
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
  return r.id;
end; $function$
;

CREATE OR REPLACE FUNCTION public.tienda_portal_promocion_quitar(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v uuid := public.tienda_portal_exigir(); r public.tienda_promociones_colaborador;
begin
  delete from public.tienda_promociones_colaborador where id = p_id and vendedor_id = v returning * into r;
  if r.id is null then raise exception 'La promoción no existe o no es tuya.' using errcode = '42501'; end if;
  perform public.tienda_auditar('promocion_colaborador.quitada', 'tienda_promociones_colaborador', r.id::text, jsonb_build_object('vendedor', v, 'antes', to_jsonb(r)));
end; $function$
;
drop function if exists public.tienda_promocion_texto(uuid, numeric, date, date);
