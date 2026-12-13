-- Promociones del colaborador (petición de la propietaria, 2026-12-13).
--   · El colaborador define desde su portal un % con fechas opcionales para TODOS sus artículos o solo para los suyos de
--     una categoría. Solo afecta a sus artículos. Una promoción por alcance (todas / cada categoría).
--   · Regla común: se aplica EL MAYOR entre descuento del artículo, promoción del colaborador y promoción de la categoría;
--     nunca se suman. A igualdad: artículo, luego colaborador, luego categoría.
--   · Escritura solo por funciones del portal (tienda_portal_promocion_guardar/quitar), con auditoría. Lectura: el propio
--     colaborador y quien consulta artículos en la administración.
--   · tienda_catalogo y tienda_crear_orden ya usan tienda_descuento_info/tienda_descuento_vigente: sin más cambios.
-- Reversión: supabase/rollbacks/tienda_promocion_colaborador.down.sql

create table if not exists public.tienda_promociones_colaborador (
  id uuid primary key default gen_random_uuid(),
  vendedor_id uuid not null references public.tienda_vendedores(id) on delete cascade,
  categoria_id uuid references public.tienda_categorias(id) on delete cascade,   -- null = todos sus artículos
  descuento_pct numeric(5,2) not null check (descuento_pct > 0 and descuento_pct <= 100),
  descuento_desde date,
  descuento_hasta date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tienda_promociones_colaborador_fechas check (descuento_desde is null or descuento_hasta is null or descuento_hasta >= descuento_desde)
);
create unique index if not exists tienda_promociones_colaborador_alcance
  on public.tienda_promociones_colaborador (vendedor_id, coalesce(categoria_id, '00000000-0000-0000-0000-000000000000'::uuid));
alter table public.tienda_promociones_colaborador enable row level security;
revoke all on public.tienda_promociones_colaborador from anon, authenticated;
grant select on public.tienda_promociones_colaborador to authenticated;
drop policy if exists "store vendor promos read" on public.tienda_promociones_colaborador;
create policy "store vendor promos read" on public.tienda_promociones_colaborador for select to authenticated
  using (vendedor_id = public.tienda_mi_vendedor() or public.has_admin_module_permission('store_articles', 'view'));

create or replace function public.tienda_promocion_vigente(p public.tienda_promociones_colaborador)
returns numeric language sql stable set search_path = '' as $$
  select case
    when p.descuento_desde is not null and p.descuento_desde > public.tienda_hoy() then 0
    when p.descuento_hasta is not null and p.descuento_hasta < public.tienda_hoy() then 0
    else p.descuento_pct end
$$;

-- Descuento que se aplica hoy: el mayor entre artículo, promoción del colaborador y promoción de la categoría.
create or replace function public.tienda_descuento_info(a public.tienda_articulos)
returns jsonb language sql stable set search_path = '' as $$
  with x as (
    select case
             when coalesce(a.descuento_pct, 0) <= 0 then 0
             when a.descuento_desde is not null and a.descuento_desde > public.tienda_hoy() then 0
             when a.descuento_hasta is not null and a.descuento_hasta < public.tienda_hoy() then 0
             else a.descuento_pct end as art,
           coalesce((select public.tienda_categoria_descuento_vigente(c) from public.tienda_categorias c where c.id = a.categoria_id), 0) as cat,
           (select c.descuento_hasta from public.tienda_categorias c where c.id = a.categoria_id) as cat_hasta,
           p.pct as col, p.hasta as col_hasta
      from (select 1) uno
      left join lateral (
        select public.tienda_promocion_vigente(pc) as pct, pc.descuento_hasta as hasta
          from public.tienda_promociones_colaborador pc
         where pc.vendedor_id = a.vendedor_id and (pc.categoria_id is null or pc.categoria_id = a.categoria_id)
           and public.tienda_promocion_vigente(pc) > 0
         order by public.tienda_promocion_vigente(pc) desc, pc.categoria_id nulls last
         limit 1) p on true
  )
  select case
    when art > 0 and art >= coalesce(col, 0) and art >= cat then jsonb_build_object('pct', art, 'hasta', a.descuento_hasta, 'origen', 'articulo')
    when coalesce(col, 0) > 0 and col >= cat then jsonb_build_object('pct', col, 'hasta', col_hasta, 'origen', 'colaborador')
    when cat > 0 then jsonb_build_object('pct', cat, 'hasta', cat_hasta, 'origen', 'categoria')
    else jsonb_build_object('pct', 0, 'hasta', null, 'origen', null) end
  from x
$$;

-- Portal: promociones propias (con nombre de categoría y nº de artículos afectados).
create or replace function public.tienda_portal_promociones()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v uuid := public.tienda_portal_exigir();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'categoria_id', p.categoria_id, 'categoria', c.nombre, 'descuento_pct', p.descuento_pct,
      'descuento_desde', p.descuento_desde, 'descuento_hasta', p.descuento_hasta, 'vigente', public.tienda_promocion_vigente(p),
      'articulos', (select count(*) from public.tienda_articulos a where a.vendedor_id = v and a.estado <> 'desactivado' and (p.categoria_id is null or a.categoria_id = p.categoria_id)))
      order by p.categoria_id nulls first, c.nombre)
    from public.tienda_promociones_colaborador p left join public.tienda_categorias c on c.id = p.categoria_id
   where p.vendedor_id = v), '[]'::jsonb);
end; $$;
grant execute on function public.tienda_portal_promociones() to authenticated;

-- Crear o cambiar una promoción propia. p_id null = nueva (una por alcance).
create or replace function public.tienda_portal_promocion_guardar(p_id uuid, p_categoria uuid, p_pct numeric, p_desde date, p_hasta date)
returns uuid language plpgsql security definer set search_path = '' as $$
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
end; $$;
revoke all on function public.tienda_portal_promocion_guardar(uuid, uuid, numeric, date, date) from public, anon;
grant execute on function public.tienda_portal_promocion_guardar(uuid, uuid, numeric, date, date) to authenticated;

create or replace function public.tienda_portal_promocion_quitar(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v uuid := public.tienda_portal_exigir(); r public.tienda_promociones_colaborador;
begin
  delete from public.tienda_promociones_colaborador where id = p_id and vendedor_id = v returning * into r;
  if r.id is null then raise exception 'La promoción no existe o no es tuya.' using errcode = '42501'; end if;
  perform public.tienda_auditar('promocion_colaborador.quitada', 'tienda_promociones_colaborador', r.id::text, jsonb_build_object('vendedor', v, 'antes', to_jsonb(r)));
end; $$;
revoke all on function public.tienda_portal_promocion_quitar(uuid) from public, anon;
grant execute on function public.tienda_portal_promocion_quitar(uuid) to authenticated;
