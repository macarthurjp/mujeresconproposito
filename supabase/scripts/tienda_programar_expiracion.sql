-- Tienda Solidaria · programación de la expiración de reservas (pg_cron).
-- NO es una migración y NO se ejecuta automáticamente. Ejecutar a mano, una sola vez por entorno,
-- primero en el Supabase LOCAL y luego en staging/producción SOLO con autorización expresa.
-- Requisito: extensión pg_cron habilitada (Dashboard → Database → Extensions).
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'tienda-expirar-reservas';
select cron.schedule('tienda-expirar-reservas', '*/15 * * * *', $$select public.tienda_expirar_reservas();$$);
-- Verificar:  select jobname, schedule, active from cron.job;
-- Pausar:     select cron.unschedule('tienda-expirar-reservas');
