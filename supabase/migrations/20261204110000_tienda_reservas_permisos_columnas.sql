-- Tienda Solidaria · permisos de columna de las reservas (hallazgo F-4F-2, prueba web real 2026-12-02). Severidad ALTA.
-- tienda_ordenes usa permisos POR COLUMNA para authenticated (token_publico e idempotency_key quedan ocultos a propósito).
-- La migración 20261203100000_tienda_reservas añadió reserva_vence_at y expirada_at sin concederles SELECT: en Supabase real
-- la lista de órdenes de la administración fallaba con «permission denied for table tienda_ordenes» y quedaba vacía.
-- (Las pruebas con red simulada no lo veían y la base emulada se consulta como superusuario.) Las filas siguen protegidas por RLS.
-- Rollback: supabase/rollbacks/20261204110000_tienda_reservas_permisos_columnas.down.sql
grant select (reserva_vence_at, expirada_at) on public.tienda_ordenes to authenticated;
