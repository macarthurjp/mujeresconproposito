-- Tienda Solidaria · imágenes en Supabase LOCAL (hallazgo F-4F-1, prueba web real 2026-12-02).
-- La restricción original solo admitía URLs https://. Supabase local sirve Storage en http://127.0.0.1:54321, por lo que en
-- local no se podía guardar ninguna imagen de artículo (la subida funcionaba, el INSERT fallaba). Producción y Staging usan
-- https://<ref>.supabase.co y no cambian. Se admite además http:// SOLO para loopback (127.0.0.1 / localhost); cualquier
-- otro http:// sigue rechazado. Incremental: la migración original no se modifica.
-- Rollback: supabase/rollbacks/20261204100000_tienda_imagenes_url_local.down.sql
alter table public.tienda_imagenes drop constraint if exists tienda_imagenes_url_check;
alter table public.tienda_imagenes add constraint tienda_imagenes_url_check check (
  (url ~ '^https://' or url ~ '^http://(127\.0\.0\.1|localhost)(:[0-9]{1,5})?/')
  and char_length(url) <= 600
);
