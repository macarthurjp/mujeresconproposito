-- Correcciones tras la revisión del propietario. Aditiva, local-first; conserva RC8.1 y los flujos existentes.

-- La ficha no debe poder leer datos bancarios solo por tener acceso a colaboradores.
revoke select on public.tienda_vendedores from authenticated;
grant select (id,codigo,nombre_comercial,nombre_legal,identificacion_fiscal,pais,contacto_nombre,contacto_email,contacto_telefono,
  telefono_publico,instrucciones_pago,moneda,acuerdo_referencia,acuerdo_fecha,acuerdo_notas,aporte_modo,aporte_pct,
  frecuencia_liquidacion,condiciones_liquidacion,activo,created_at,created_by,updated_at,updated_by,user_id,acceso_estado,
  logo_url,descripcion_comercial,direccion,redes,perfil_pendiente,perfil_pendiente_at,perfil_revision_motivo)
  on public.tienda_vendedores to authenticated;

-- Los campos de contacto son necesarios para una invitación. La función deja intactos los registros históricos incompletos;
-- solo impide vaciar un valor existente y valida cualquier valor nuevo. manage-users verifica ambos antes de invitar.
create or replace function public.tienda_contacto_obligatorio()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.contacto_email is not null and (tg_op='INSERT' or new.contacto_email is distinct from old.contacto_email) and new.contacto_email !~* '^[^\s@"(),:;<>\[\]\\]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,}$' then
    raise exception 'Introduce un correo de contacto válido.' using errcode = '22023';
  end if;
  if new.contacto_telefono is not null and (tg_op='INSERT' or new.contacto_telefono is distinct from old.contacto_telefono) and new.contacto_telefono !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'El teléfono de contacto debe estar normalizado en formato internacional.' using errcode = '22023';
  end if;
  if old.id is not null then
    if old.contacto_email is not null and new.contacto_email is null then raise exception 'El correo de contacto no se puede eliminar.' using errcode = '22023'; end if;
    if old.contacto_telefono is not null and new.contacto_telefono is null then raise exception 'El teléfono de contacto no se puede eliminar.' using errcode = '22023'; end if;
  end if;
  return new;
end; $$;
drop trigger if exists tienda_contacto_obligatorio on public.tienda_vendedores;
create trigger tienda_contacto_obligatorio before insert or update of contacto_email, contacto_telefono on public.tienda_vendedores
for each row execute function public.tienda_contacto_obligatorio();

-- Ficha completa, datos sensibles solo con permiso financiero vigente, acceso y permisos centrales efectivos.
create or replace function public.tienda_vendedor_admin_detalle(p_vendedor uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v public.tienda_vendedores%rowtype; fin boolean; vinculo jsonb;
begin
  if not (public.has_admin_module_permission('store_vendors','view') or public.has_admin_module_permission('store_vendors','manage')) then
    raise exception 'No tienes permiso para consultar colaboradores.' using errcode = '42501';
  end if;
  select * into v from public.tienda_vendedores where id=p_vendedor;
  if not found then raise exception 'El colaborador no existe.' using errcode='P0002'; end if;
  fin := public.has_admin_module_permission('store_finance','view');
  select case when v.user_id is null then null else jsonb_build_object(
    'user_id',v.user_id,'email',u.email,'nombre',ur.nombre,'estado',case when coalesce(ur.is_revoked,false) then 'revocada' when u.deleted_at is not null then 'eliminada' else 'activa' end,
    'rol',ar.name,'permisos',coalesce((select jsonb_agg(c.permission_key order by c.permission_key) from public.admin_permission_catalog c
      where public.tienda_usuario_permiso(v.user_id,c.permission_key)),'[]'::jsonb)) end into vinculo
    from public.tienda_vendedores x left join auth.users u on u.id=x.user_id left join public.user_roles ur on ur.user_id=x.user_id
    left join public.admin_role_assignments aa on aa.user_id=x.user_id left join public.admin_roles ar on ar.id=aa.role_id where x.id=p_vendedor;
  return jsonb_build_object('perfil', (to_jsonb(v)-'datos_bancarios') || case when fin then jsonb_build_object('datos_bancarios',v.datos_bancarios) else '{}'::jsonb end,
    'puede_ver_banco',fin,'cuenta',vinculo,'acceso',public.tienda_colab_acceso_admin(p_vendedor));
end; $$;
revoke all on function public.tienda_vendedor_admin_detalle(uuid) from public,anon;
grant execute on function public.tienda_vendedor_admin_detalle(uuid) to authenticated;

create or replace function public.tienda_vendedor_admin_historial(p_vendedor uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare fin boolean;
begin
  if not (public.has_admin_module_permission('store_vendors','view') or public.has_admin_module_permission('store_vendors','manage')) then
    raise exception 'No tienes permiso para consultar colaboradores.' using errcode='42501';
  end if;
  fin := public.has_admin_module_permission('store_finance','view');
  return coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'fecha',a.at,'accion',a.accion,'usuario',coalesce(r.nombre,u.email,'Sistema'),
      'detalle',case when fin then a.detalle else jsonb_set(jsonb_set(a.detalle,'{antes}',coalesce(a.detalle->'antes','{}'::jsonb)-'datos_bancarios'-'perfil_pendiente',false),
        '{despues}',coalesce(a.detalle->'despues','{}'::jsonb)-'datos_bancarios'-'perfil_pendiente',false) end)
      order by a.at desc) from public.tienda_auditoria a left join public.user_roles r on r.user_id=a.user_id left join auth.users u on u.id=a.user_id
      where a.entidad='tienda_vendedores' and a.entidad_id=p_vendedor::text and a.accion in ('vendedor.creado','vendedor.modificado','portal.perfil_modificado','perfil.aprobado','perfil.rechazado')),'[]'::jsonb);
end; $$;
revoke all on function public.tienda_vendedor_admin_historial(uuid) from public,anon;
grant execute on function public.tienda_vendedor_admin_historial(uuid) to authenticated;

create or replace function public.tienda_admin_vinculos_usuarios()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.has_admin_module_permission('store_vendors','view') or public.has_admin_module_permission('store_vendors','manage')) then
    raise exception 'No tienes permiso para consultar colaboradores.' using errcode='42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id',user_id,'vendedor_id',id,'nombre',nombre_comercial,'codigo',codigo))
    from public.tienda_vendedores where user_id is not null),'[]'::jsonb);
end; $$;
revoke all on function public.tienda_admin_vinculos_usuarios() from public,anon;
grant execute on function public.tienda_admin_vinculos_usuarios() to authenticated;

-- Conserva el feed/cola existentes. Los avisos de cambio de perfil son internos y deduplicados; no disparan correo.
create or replace function public.tienda_eventos_aviso()
returns table(evento text, etiqueta text, permiso text) language sql immutable as $$
  values ('nuevo_pedido','Nuevo pedido','store_orders.view'),('pago_confirmado','Pago confirmado o informado','store_orders.view'),
  ('pedido_entregado','Pedido entregado o informado','store_orders.view'),('cancelacion','Cancelación (o solicitud)','store_orders.view'),
  ('reembolso','Reembolso (o solicitud)','store_orders.view'),('stock_bajo','Stock bajo','store_articles.view'),
  ('articulo_pendiente','Artículo pendiente de aprobación','store_articles.review'),('articulo_aprobado','Artículo aprobado','store_articles.view'),
  ('articulo_rechazado','Artículo rechazado','store_articles.view'),('acuerdo_modificado','Modificación del acuerdo solidario','store_vendors.view'),
  ('aporte_pendiente','Aporte pendiente (exigible o informado)','store_finance.view'),('liquidacion_preparada','Liquidación preparada','store_finance.view'),
  ('liquidacion_pendiente_validacion','Liquidación pendiente de validación','store_finance.view'),('liquidacion_confirmada','Liquidación confirmada','store_finance.view'),
  ('perfil_actualizado','Perfil de colaborador actualizado','store_vendors.view')
$$;

create or replace function public.tienda_vendedor_perfil_evento()
returns trigger language plpgsql security definer set search_path = '' as $$
declare campos text[] := array[]::text[]; etiqueta text;
begin
  if new.logo_url is distinct from old.logo_url then campos:=array_append(campos,'logotipo'); end if;
  if new.nombre_comercial is distinct from old.nombre_comercial then campos:=array_append(campos,'nombre comercial'); end if;
  if new.descripcion_comercial is distinct from old.descripcion_comercial then campos:=array_append(campos,'descripción comercial'); end if;
  if new.direccion is distinct from old.direccion then campos:=array_append(campos,'dirección'); end if;
  if new.contacto_nombre is distinct from old.contacto_nombre then campos:=array_append(campos,'persona de contacto'); end if;
  if new.contacto_email is distinct from old.contacto_email then campos:=array_append(campos,'correo de contacto'); end if;
  if new.contacto_telefono is distinct from old.contacto_telefono then campos:=array_append(campos,'teléfono de contacto'); end if;
  if new.telefono_publico is distinct from old.telefono_publico then campos:=array_append(campos,'teléfono público'); end if;
  if new.redes is distinct from old.redes then campos:=array_append(campos,'redes sociales'); end if;
  if new.perfil_pendiente is distinct from old.perfil_pendiente then campos:=array_append(campos,'datos sensibles enviados a revisión'); end if;
  if cardinality(campos)>0 then
    etiqueta:=array_to_string(campos,', ');
    perform public.tienda_aviso_emitir('perfil_actualizado','Perfil actualizado · '||new.nombre_comercial,
      'Se actualizaron: '||etiqueta||'. Revisa la ficha del colaborador para ver los valores y solicitudes pendientes.',
      'perfil:'||new.id||':'||coalesce(new.updated_at::text,now()::text),new.id,false,false);
  end if;
  return new;
end; $$;
drop trigger if exists tienda_vendedor_perfil_evento on public.tienda_vendedores;
create trigger tienda_vendedor_perfil_evento after update on public.tienda_vendedores for each row execute function public.tienda_vendedor_perfil_evento();

create or replace function public.tienda_vendedor_auditar_perfil()
returns trigger language plpgsql security definer set search_path = '' as $$
declare campos text[] := array['logo_url','nombre_comercial','nombre_legal','descripcion_comercial','pais','direccion','contacto_nombre',
  'contacto_email','contacto_telefono','telefono_publico','redes','instrucciones_pago','datos_bancarios','aporte_modo','aporte_pct',
  'frecuencia_liquidacion','moneda','activo','acceso_estado','user_id','perfil_pendiente'];
  k text; antes jsonb := '{}'::jsonb; despues jsonb := '{}'::jsonb; sensibles text[] := array['nombre_legal','pais','instrucciones_pago','datos_bancarios'];
begin
  foreach k in array campos loop
    if to_jsonb(old)->k is distinct from to_jsonb(new)->k then
      antes := antes || jsonb_build_object(k,to_jsonb(old)->k);
      despues := despues || jsonb_build_object(k,to_jsonb(new)->k);
    end if;
  end loop;
  if antes <> '{}'::jsonb then
    perform public.tienda_auditar('vendedor.modificado','tienda_vendedores',new.id::text,
      jsonb_build_object('antes',antes,'despues',despues,'revision',old.perfil_pendiente is distinct from new.perfil_pendiente));
  end if;
  return new;
end; $$;
drop trigger if exists tienda_vendedor_auditar_perfil on public.tienda_vendedores;
create trigger tienda_vendedor_auditar_perfil after update on public.tienda_vendedores for each row execute function public.tienda_vendedor_auditar_perfil();

create or replace function public.tienda_portal_perfil_guardar(p_datos jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v uuid := public.tienda_portal_exigir(); k text; directos jsonb := '{}'::jsonb; sensibles jsonb := '{}'::jsonb; r record; mail text; telefono text;
begin
  for k in select jsonb_object_keys(coalesce(p_datos,'{}'::jsonb)) loop
    if k in ('logo_url','nombre_comercial','descripcion_comercial','direccion','telefono_publico','contacto_telefono','contacto_email','contacto_nombre','redes') then directos:=directos||jsonb_build_object(k,p_datos->k);
    elsif k in ('nombre_legal','pais','instrucciones_pago','datos_bancarios') then sensibles:=sensibles||jsonb_build_object(k,p_datos->k);
    else raise exception 'Este dato no lo modifica el colaborador: %.',k using errcode='42501'; end if;
  end loop;
  select * into r from public.tienda_vendedores where id=v for update;
  if directos ? 'nombre_comercial' and char_length(btrim(directos->>'nombre_comercial'))<1 then raise exception 'El nombre comercial es obligatorio.' using errcode='22023'; end if;
  mail:=nullif(lower(btrim(coalesce(directos->>'contacto_email',r.contacto_email,''))),'');
  telefono:=nullif(btrim(coalesce(directos->>'contacto_telefono',r.contacto_telefono,'')),'');
  if mail is null or mail !~* '^[^\s@"(),:;<>\[\]\\]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,}$' then raise exception 'El correo de contacto comercial es obligatorio y debe ser válido.' using errcode='22023'; end if;
  if telefono is null or telefono !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'El teléfono de contacto es obligatorio y debe tener un prefijo internacional válido.' using errcode='22023'; end if;
  if directos ? 'logo_url' and nullif(directos->>'logo_url','') is not null and (directos->>'logo_url') !~ ('/storage/v1/object/public/mcp930-images/tienda/colaboradores/'||v::text||'/[A-Za-z0-9._-]+$') then raise exception 'Logotipo no válido: súbelo desde Mi Tienda Solidaria.' using errcode='42501'; end if;
  if sensibles ? 'pais' and nullif(sensibles->>'pais','') is not null and (sensibles->>'pais') !~ '^[A-Z]{2}$' then raise exception 'País no válido.' using errcode='22023'; end if;
  update public.tienda_vendedores set
    logo_url=case when directos?'logo_url' then nullif(directos->>'logo_url','') else logo_url end,
    nombre_comercial=case when directos?'nombre_comercial' then btrim(directos->>'nombre_comercial') else nombre_comercial end,
    descripcion_comercial=case when directos?'descripcion_comercial' then nullif(btrim(directos->>'descripcion_comercial'),'') else descripcion_comercial end,
    direccion=case when directos?'direccion' then nullif(btrim(directos->>'direccion'),'') else direccion end,
    telefono_publico=case when directos?'telefono_publico' then nullif(btrim(directos->>'telefono_publico'),'') else telefono_publico end,
    contacto_telefono=telefono, contacto_email=mail,
    contacto_nombre=case when directos?'contacto_nombre' then nullif(btrim(directos->>'contacto_nombre'),'') else contacto_nombre end,
    redes=case when directos?'redes' and jsonb_typeof(directos->'redes')='object' then directos->'redes' else redes end,
    perfil_pendiente=case when sensibles<>'{}'::jsonb then coalesce(perfil_pendiente,'{}'::jsonb)||sensibles else perfil_pendiente end,
    perfil_pendiente_at=case when sensibles<>'{}'::jsonb then now() else perfil_pendiente_at end,
    perfil_revision_motivo=case when sensibles<>'{}'::jsonb then null else perfil_revision_motivo end,
    updated_at=now(),updated_by=auth.uid() where id=v;
  perform public.tienda_auditar('portal.perfil_modificado','tienda_vendedores',v::text,
    jsonb_build_object('directos',(select jsonb_agg(x) from jsonb_object_keys(directos)x),'en_revision',(select jsonb_agg(x) from jsonb_object_keys(sensibles)x)));
  return jsonb_build_object('aplicados',(select coalesce(jsonb_agg(x),'[]') from jsonb_object_keys(directos)x),
    'en_revision',(select coalesce(jsonb_agg(x),'[]') from jsonb_object_keys(sensibles)x));
end; $$;
grant execute on function public.tienda_portal_perfil_guardar(jsonb) to authenticated;

create or replace function public.tienda_mis_avisos(p_limite integer default 50)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'evento',n.evento,'titulo',n.titulo,'cuerpo',n.cuerpo,'fecha',n.created_at,
    'leida',n.leida_at is not null,'prioridad',case when n.financiero then 'alta' else 'normal' end,'categoria','tienda',
    'vendedor_id',n.vendedor_id,'orden_id',n.orden_id,'liquidacion_id',n.liquidacion_id,'datos',coalesce(n.datos,'{}'::jsonb)) order by n.created_at desc),'[]'::jsonb)
  from (select * from public.tienda_notificaciones where tipo='interno' and user_id=auth.uid()
    order by created_at desc limit greatest(1,least(coalesce(p_limite,50),200))) n
$$;
grant execute on function public.tienda_mis_avisos(integer) to authenticated;

