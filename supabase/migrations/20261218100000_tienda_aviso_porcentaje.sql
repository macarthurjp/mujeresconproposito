-- Cambio incremental (2026-12-05, revisión del propietario en TestFlight): los avisos de aporte solidario mostraban «18. %».
-- Causa raíz: to_char(18, 'FM990.99') devuelve «18.» (FM quita los ceros finales pero conserva el punto decimal).
-- Corrección: función auxiliar tienda_pct_texto() (sin punto final: 18 → «18», 18.5 → «18.5», 12.25 → «12.25») y las dos
-- funciones que lo usan (tienda_acuerdo_guardar, tienda_articulo_aporte_fijar) redefinidas desde su versión vigente cambiando
-- SOLO ese formato de texto. Sin cambios de cálculos, permisos, estados ni importes. Depende de 20261215100000.

create or replace function public.tienda_pct_texto(p numeric)
returns text language sql immutable set search_path = '' as $$
  select rtrim(to_char(p, 'FM990.99'), '.')
$$;
revoke all on function public.tienda_pct_texto(numeric) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.tienda_acuerdo_guardar(p_vendedor uuid, p_modo text, p_pct numeric, p_motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v record; nuevo numeric(5,2);
begin
  if not public.has_admin_module_permission('store_agreements', 'manage') then raise exception 'No tienes permiso para modificar acuerdos solidarios.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 10 then raise exception 'Indica la justificación (mínimo 10 caracteres).' using errcode = '22023'; end if;
  if p_modo not in ('general', 'por_articulo') then raise exception 'Modalidad no válida.' using errcode = '22023'; end if;
  nuevo := case when p_modo = 'general' then p_pct else null end;
  if p_modo = 'general' and not (nuevo > 0 and nuevo <= 100) then raise exception 'El porcentaje debe ser mayor que 0 %% y no superar el 100 %%.' using errcode = '22023'; end if;
  select * into v from public.tienda_vendedores where id = p_vendedor for update;
  if not found then raise exception 'El colaborador no existe.'; end if;
  if v.aporte_modo = p_modo and v.aporte_pct is not distinct from nuevo then return; end if;
  perform set_config('tienda.aporte_autorizado', 'on', true);
  update public.tienda_vendedores set aporte_modo = p_modo, aporte_pct = nuevo, updated_at = now(), updated_by = auth.uid() where id = p_vendedor;
  perform set_config('tienda.aporte_autorizado', '', true);
  perform public.tienda_auditar('acuerdo.modificado', 'tienda_vendedores', p_vendedor::text,
    jsonb_build_object('antes', jsonb_build_object('modo', v.aporte_modo, 'pct', v.aporte_pct), 'despues', jsonb_build_object('modo', p_modo, 'pct', nuevo), 'motivo', btrim(p_motivo)));
  perform public.tienda_aviso_emitir('acuerdo_modificado', 'Acuerdo solidario modificado · ' || v.nombre_comercial,
    case when p_modo = 'general' then 'Aporte solidario general: ' || public.tienda_pct_texto(nuevo) || ' %. ' else 'Aporte solidario por artículo. ' end
    || 'Se aplica a pedidos nuevos; los anteriores conservan su porcentaje. Motivo: ' || btrim(p_motivo), 'acuerdo:' || p_vendedor || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint, p_vendedor, true);
  perform public.tienda_aviso_correo_colaborador(p_vendedor, 'acuerdo_modificado', 'Tu acuerdo solidario con MCP930 cambió',
    case when p_modo = 'general' then 'Nuevo aporte solidario general: ' || public.tienda_pct_texto(nuevo) || ' %.' else 'Tu aporte solidario pasa a definirse por artículo.' end
    || ' Se aplica a pedidos nuevos. Motivo: ' || btrim(p_motivo), 'acuerdo:' || p_vendedor || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint);
end; $function$;

CREATE OR REPLACE FUNCTION public.tienda_articulo_aporte_fijar(p_articulo uuid, p_pct numeric, p_motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare a record; modo text;
begin
  if not public.has_admin_module_permission('store_agreements', 'manage') then raise exception 'No tienes permiso para modificar acuerdos solidarios.' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_motivo, ''))) < 10 then raise exception 'Indica la justificación (mínimo 10 caracteres).' using errcode = '22023'; end if;
  if p_pct is null or not (p_pct > 0 and p_pct <= 100) then raise exception 'El porcentaje debe ser mayor que 0 %% y no superar el 100 %%.' using errcode = '22023'; end if;
  select * into a from public.tienda_articulos where id = p_articulo for update;
  if not found then raise exception 'El artículo no existe.'; end if;
  select aporte_modo into modo from public.tienda_vendedores where id = a.vendedor_id;
  if modo = 'general' then raise exception 'Este artículo sigue el acuerdo general de su colaborador: cámbialo en el acuerdo.' using errcode = '22023'; end if;
  if a.aporte_pct is not distinct from p_pct then return; end if;
  perform set_config('tienda.aporte_autorizado', 'on', true);
  update public.tienda_articulos set aporte_pct = p_pct where id = p_articulo;
  perform set_config('tienda.aporte_autorizado', '', true);
  perform public.tienda_auditar('acuerdo.articulo', 'tienda_articulos', p_articulo::text,
    jsonb_build_object('antes', a.aporte_pct, 'despues', p_pct, 'motivo', btrim(p_motivo), 'articulo', a.nombre));
  if a.vendedor_id is not null then
    perform public.tienda_aviso_emitir('acuerdo_modificado', 'Aporte solidario de «' || a.nombre || '»: ' || public.tienda_pct_texto(p_pct) || ' %',
      'Antes: ' || coalesce(public.tienda_pct_texto(a.aporte_pct) || ' %', 'sin fijar') || '. Se aplica a pedidos nuevos. Motivo: ' || btrim(p_motivo),
      'aporte-art:' || p_articulo || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint, a.vendedor_id, true);
  end if;
end; $function$;
