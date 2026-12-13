alter table public.tienda_imagenes drop constraint if exists tienda_imagenes_url_check;
alter table public.tienda_imagenes add constraint tienda_imagenes_url_check check (url ~ '^https://' and char_length(url) <= 600);
