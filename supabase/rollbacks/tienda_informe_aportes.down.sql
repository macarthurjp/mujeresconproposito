-- Rollback de 20261231110000_tienda_informe_aportes.
drop function if exists public.tienda_informe_aportes(date, date, uuid);
