-- Periodos bloqueados: días sueltos y reuniones concretas.
--   dias    : fechas exactas bloqueadas (p. ej. 24, 25 y 31 dic, 1, 2 y 4 ene).
--             null = todos los días entre fecha_inicio y fecha_fin (periodos antiguos).
--   eventos : ids de las reuniones afectadas. null = todas las reuniones.
-- fecha_inicio/fecha_fin se calculan solos a partir de dias (primer y último día),
-- así los filtros por rango y el índice siguen sirviendo.

alter table public.calendario_bloqueos
  add column if not exists dias date[],
  add column if not exists eventos bigint[];

alter table public.calendario_bloqueos
  drop constraint if exists calendario_bloqueos_dias_check;
alter table public.calendario_bloqueos
  add constraint calendario_bloqueos_dias_check
  check (dias is null or cardinality(dias) between 1 and 366);

alter table public.calendario_bloqueos
  drop constraint if exists calendario_bloqueos_eventos_check;
alter table public.calendario_bloqueos
  add constraint calendario_bloqueos_eventos_check
  check (eventos is null or cardinality(eventos) between 1 and 200);

create or replace function public.calendario_bloqueos_normalizar()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.dias is not null then
    select array_agg(distinct d order by d) into new.dias from unnest(new.dias) as d where d is not null;
    if new.dias is null or cardinality(new.dias) = 0 then
      raise exception 'Elige al menos un día' using errcode = '23514', constraint = 'calendario_bloqueos_dias_check';
    end if;
    new.fecha_inicio := new.dias[1];
    new.fecha_fin := new.dias[cardinality(new.dias)];
  end if;
  if new.eventos is not null then
    select array_agg(distinct e order by e) into new.eventos from unnest(new.eventos) as e where e is not null;
    -- Sin reuniones elegidas = todas.
    if new.eventos is not null and cardinality(new.eventos) = 0 then new.eventos := null; end if;
  end if;
  return new;
end;
$$;

drop trigger if exists calendario_bloqueos_normalizar on public.calendario_bloqueos;
create trigger calendario_bloqueos_normalizar
  before insert or update on public.calendario_bloqueos
  for each row execute function public.calendario_bloqueos_normalizar();

notify pgrst, 'reload schema';
