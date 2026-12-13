-- El alta administrativa inserta código/nombre antes de actualizar el resto del perfil.
-- Con la regla 20261213100000, correo y teléfono deben llegar desde el primer INSERT.
create or replace function public.tienda_vendedor_guardar(p_id uuid, p_datos jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v public.tienda_vendedores%rowtype; antes jsonb; despues jsonb; cambios jsonb := '{}'::jsonb; k text;
  personales text[] := array['nombre_legal', 'contacto_nombre', 'contacto_email', 'contacto_telefono', 'identificacion_fiscal', 'telefono_publico', 'instrucciones_pago', 'acuerdo_notas'];
  campos text[] := array['nombre_comercial', 'nombre_legal', 'contacto_nombre', 'contacto_email', 'contacto_telefono', 'telefono_publico',
                         'instrucciones_pago', 'pais', 'moneda', 'identificacion_fiscal', 'acuerdo_referencia', 'acuerdo_fecha', 'acuerdo_notas',
                         'frecuencia_liquidacion', 'condiciones_liquidacion', 'logo_url', 'descripcion_comercial', 'direccion', 'redes', 'datos_bancarios'];
  t text;
begin
  if not public.has_admin_module_permission('store_vendors', 'manage') then
    raise exception 'No tienes permiso para administrar vendedores.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_datos) <> 'object' then raise exception 'Datos del vendedor no válidos.' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_datos) loop
    if not (k = any(campos)) then raise exception 'Campo no admitido: %.', k using errcode = '22023'; end if;
  end loop;
  t := nullif(btrim(coalesce(p_datos ->> 'nombre_comercial', '')), '');
  if p_id is null then
    if t is null then raise exception 'El nombre comercial es obligatorio.' using errcode = '22023'; end if;
    loop
      k := 'V' || lpad(nextval('public.tienda_vendedor_seq')::text, 4, '0');
      exit when not exists (select 1 from public.tienda_vendedores where codigo = k);
    end loop;
    insert into public.tienda_vendedores (codigo, nombre_comercial, contacto_email, contacto_telefono)
    values (k, t, nullif(lower(btrim(p_datos ->> 'contacto_email')), ''), nullif(btrim(p_datos ->> 'contacto_telefono'), ''))
    returning * into v;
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
    logo_url = case when p_datos ? 'logo_url' then nullif(btrim(p_datos ->> 'logo_url'), '') else logo_url end,
    descripcion_comercial = case when p_datos ? 'descripcion_comercial' then nullif(btrim(p_datos ->> 'descripcion_comercial'), '') else descripcion_comercial end,
    direccion = case when p_datos ? 'direccion' then nullif(btrim(p_datos ->> 'direccion'), '') else direccion end,
    redes = case when p_datos ? 'redes' and jsonb_typeof(p_datos -> 'redes') = 'object' then p_datos -> 'redes' else redes end,
    datos_bancarios = case when p_datos ? 'datos_bancarios' then nullif(btrim(p_datos ->> 'datos_bancarios'), '') else datos_bancarios end,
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
