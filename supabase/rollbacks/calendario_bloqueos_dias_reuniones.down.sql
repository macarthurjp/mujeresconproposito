-- Deshace 20261231230000_calendario_bloqueos_dias_reuniones.
-- Ojo: los bloqueos de días sueltos pasarían a bloquear todo el rango entre el primer y el último día,
-- y los de una sola reunión pasarían a bloquear todas. Revisa o pausa esos bloqueos antes.
drop trigger if exists calendario_bloqueos_normalizar on public.calendario_bloqueos;
drop function if exists public.calendario_bloqueos_normalizar();
alter table public.calendario_bloqueos
  drop constraint if exists calendario_bloqueos_dias_check,
  drop constraint if exists calendario_bloqueos_eventos_check,
  drop column if exists dias,
  drop column if exists eventos;
notify pgrst, 'reload schema';
