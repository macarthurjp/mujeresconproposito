-- Tienda Solidaria · aporte solidario acordado con el colaborador (2026-12, decisión del propietario).
-- Dos modalidades por colaborador (antes «vendedor»; el nombre técnico de tablas y columnas no cambia):
--   · 'por_articulo' (por defecto y la de todos los registros existentes): el porcentaje se define en cada artículo, como hasta ahora.
--   · 'general': un porcentaje fijo del acuerdo se aplica a TODOS sus artículos; el campo del artículo queda fijado por el acuerdo.
-- La fórmula del pedido NO cambia: cada línea sigue tomando el aporte_pct del artículo en el momento de la compra y lo congela.
-- Por eso los pedidos ya existentes conservan su porcentaje; un cambio del acuerdo solo afecta a pedidos nuevos.
alter table public.tienda_vendedores add column if not exists aporte_modo text not null default 'por_articulo';
alter table public.tienda_vendedores add column if not exists aporte_pct numeric(5,2);
alter table public.tienda_vendedores drop constraint if exists tienda_vendedores_aporte_modo_check;
alter table public.tienda_vendedores add constraint tienda_vendedores_aporte_modo_check check (aporte_modo in ('general', 'por_articulo'));
alter table public.tienda_vendedores drop constraint if exists tienda_vendedores_aporte_pct_check;
alter table public.tienda_vendedores add constraint tienda_vendedores_aporte_pct_check check (aporte_pct is null or (aporte_pct > 0 and aporte_pct <= 100));
alter table public.tienda_vendedores drop constraint if exists tienda_vendedores_aporte_general_check;
alter table public.tienda_vendedores add constraint tienda_vendedores_aporte_general_check check (aporte_modo <> 'general' or aporte_pct is not null);

-- Artículo de un colaborador con aporte general: su porcentaje es siempre el del acuerdo (no se puede fijar otro).
create or replace function public.tienda_articulo_aporte_acuerdo()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v record;
begin
  if new.vendedor_id is not null then
    select aporte_modo, aporte_pct into v from public.tienda_vendedores where id = new.vendedor_id;
    if found and v.aporte_modo = 'general' then new.aporte_pct := v.aporte_pct; end if;
  end if;
  return new;
end; $$;
drop trigger if exists tienda_articulos_aporte_acuerdo on public.tienda_articulos;
-- Nombre elegido para ejecutarse antes que los disparadores de validación (orden alfabético de los BEFORE).
create trigger tienda_articulos_aporte_acuerdo before insert or update on public.tienda_articulos
  for each row execute function public.tienda_articulo_aporte_acuerdo();

-- Al fijar o cambiar el acuerdo general, sus artículos pasan a ese porcentaje (solo para pedidos nuevos).
create or replace function public.tienda_vendedor_aporte_propagar()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.aporte_modo = 'general' then
    update public.tienda_articulos set aporte_pct = new.aporte_pct where vendedor_id = new.id and aporte_pct is distinct from new.aporte_pct;
  end if;
  return null;
end; $$;
drop trigger if exists tienda_vendedores_aporte_propagar on public.tienda_vendedores;
create trigger tienda_vendedores_aporte_propagar after insert or update of aporte_modo, aporte_pct on public.tienda_vendedores
  for each row execute function public.tienda_vendedor_aporte_propagar();
revoke all on function public.tienda_articulo_aporte_acuerdo() from public, anon, authenticated;
revoke all on function public.tienda_vendedor_aporte_propagar() from public, anon, authenticated;

-- Opciones de colaboradores para el editor de artículos: incluyen la modalidad de aporte (sin datos personales).
create or replace function public.tienda_vendedores_opciones()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.has_admin_module_permission('store_articles', 'view') or public.has_admin_module_permission('store_vendors', 'view')
          or public.has_admin_module_permission('store_vendors', 'manage')) then
    raise exception 'No tienes permiso para consultar colaboradores.' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'codigo', v.codigo, 'nombre', v.nombre_comercial, 'activo', v.activo,
                                                       'aporte_modo', v.aporte_modo, 'aporte_pct', v.aporte_pct)
                                    order by v.activo desc, v.nombre_comercial) from public.tienda_vendedores v), '[]'::jsonb);
end; $$;

-- tienda_vendedor_guardar: admite aporte_modo y aporte_pct (auditados con antes/después). Resto idéntico.
create or replace function public.tienda_vendedor_guardar(p_id uuid, p_datos jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v public.tienda_vendedores%rowtype; antes jsonb; despues jsonb; cambios jsonb := '{}'::jsonb; k text;
  personales text[] := array['nombre_legal', 'contacto_nombre', 'contacto_email', 'contacto_telefono', 'identificacion_fiscal', 'telefono_publico', 'instrucciones_pago', 'acuerdo_notas'];
  campos text[] := array['nombre_comercial', 'nombre_legal', 'contacto_nombre', 'contacto_email', 'contacto_telefono', 'telefono_publico',
                         'instrucciones_pago', 'pais', 'moneda', 'identificacion_fiscal', 'acuerdo_referencia', 'acuerdo_fecha', 'acuerdo_notas',
                         'frecuencia_liquidacion', 'condiciones_liquidacion', 'aporte_modo', 'aporte_pct'];
  t text;
begin
  if not public.has_admin_module_permission('store_vendors', 'manage') then
    raise exception 'No tienes permiso para administrar vendedores.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_datos) <> 'object' then raise exception 'Datos del vendedor no válidos.' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_datos) loop
    if not (k = any(campos)) then raise exception 'Campo no admitido: %.', k using errcode = '22023'; end if;
  end loop;
  -- Texto vacío = sin dato.
  t := nullif(btrim(coalesce(p_datos ->> 'nombre_comercial', '')), '');
  if p_id is null then
    if t is null then raise exception 'El nombre comercial es obligatorio.' using errcode = '22023'; end if;
    -- Código estable y único: si alguno ya existe (alta manual o restauración), se salta.
    loop
      k := 'V' || lpad(nextval('public.tienda_vendedor_seq')::text, 4, '0');
      exit when not exists (select 1 from public.tienda_vendedores where codigo = k);
    end loop;
    insert into public.tienda_vendedores (codigo, nombre_comercial) values (k, t) returning * into v;
    antes := '{}'::jsonb;
  else
    select * into v from public.tienda_vendedores where id = p_id for update;
    if not found then raise exception 'El vendedor no existe.'; end if;
    antes := to_jsonb(v);
  end if;
  update public.tienda_vendedores set
    nombre_comercial = case when p_datos ? 'nombre_comercial' then coalesce(t, nombre_comercial) else nombre_comercial end,
    nombre_legal = case when p_datos ? 'nombre_legal' then nullif(btrim(p_datos ->> 'nombre_legal'), '') else nombre_legal end,
    contacto_nombre = case when p_datos ? 'contacto_nombre' then nullif(btrim(p_datos ->> 'contacto_nombre'), '') else contacto_nombre end,
    contacto_email = case when p_datos ? 'contacto_email' then nullif(lower(btrim(p_datos ->> 'contacto_email')), '') else contacto_email end,
    contacto_telefono = case when p_datos ? 'contacto_telefono' then nullif(btrim(p_datos ->> 'contacto_telefono'), '') else contacto_telefono end,
    telefono_publico = case when p_datos ? 'telefono_publico' then nullif(btrim(p_datos ->> 'telefono_publico'), '') else telefono_publico end,
    instrucciones_pago = case when p_datos ? 'instrucciones_pago' then nullif(btrim(p_datos ->> 'instrucciones_pago'), '') else instrucciones_pago end,
    pais = case when p_datos ? 'pais' then nullif(upper(btrim(p_datos ->> 'pais')), '') else pais end,
    moneda = case when p_datos ? 'moneda' then upper(btrim(p_datos ->> 'moneda')) else moneda end,
    identificacion_fiscal = case when p_datos ? 'identificacion_fiscal' then nullif(btrim(p_datos ->> 'identificacion_fiscal'), '') else identificacion_fiscal end,
    acuerdo_referencia = case when p_datos ? 'acuerdo_referencia' then nullif(btrim(p_datos ->> 'acuerdo_referencia'), '') else acuerdo_referencia end,
    acuerdo_fecha = case when p_datos ? 'acuerdo_fecha' then nullif(btrim(p_datos ->> 'acuerdo_fecha'), '')::date else acuerdo_fecha end,
    acuerdo_notas = case when p_datos ? 'acuerdo_notas' then nullif(btrim(p_datos ->> 'acuerdo_notas'), '') else acuerdo_notas end,
    frecuencia_liquidacion = case when p_datos ? 'frecuencia_liquidacion' then btrim(p_datos ->> 'frecuencia_liquidacion') else frecuencia_liquidacion end,
    condiciones_liquidacion = case when p_datos ? 'condiciones_liquidacion' then nullif(btrim(p_datos ->> 'condiciones_liquidacion'), '') else condiciones_liquidacion end,
    aporte_modo = case when p_datos ? 'aporte_modo' then btrim(p_datos ->> 'aporte_modo') else aporte_modo end,
    aporte_pct = case when p_datos ? 'aporte_pct' then nullif(btrim(p_datos ->> 'aporte_pct'), '')::numeric else aporte_pct end,
    updated_at = now(), updated_by = auth.uid()
  where id = v.id returning * into v;
  despues := to_jsonb(v);
  for k in select unnest(campos) loop
    if (antes -> k) is distinct from (despues -> k) then
      cambios := cambios || jsonb_build_object(k, case when k = any(personales) then to_jsonb('modificado'::text)
                                                     else jsonb_build_object('antes', antes -> k, 'despues', despues -> k) end);
    end if;
  end loop;
  perform public.tienda_auditar(case when p_id is null then 'vendedor.creado' else 'vendedor.modificado' end, 'tienda_vendedores', v.id::text,
    jsonb_build_object('codigo', v.codigo, 'cambios', cambios));
  return v.id;
end; $$;
revoke all on function public.tienda_vendedor_guardar(uuid, jsonb) from public, anon;
grant execute on function public.tienda_vendedor_guardar(uuid, jsonb) to authenticated;
