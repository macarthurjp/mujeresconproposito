-- Tienda Solidaria · red de seguridad de los avisos (pg_cron + pg_net), cada 5 minutos.
-- Envía los correos que hayan quedado en la cola «tienda_notificaciones» (por ejemplo, si la app se cerró justo después
-- de una acción). Solo procesa lo ya registrado: nunca crea avisos nuevos.
-- NO es una migración: ejecutar a mano, una vez por entorno, y en producción SOLO con autorización expresa.
-- Requisitos: pg_cron y pg_net habilitados; secreto «meeting_cron_secret» en el vault (ya existe en producción)
-- y la función send-store-notifications desplegada con soporte de x-cron-secret.
select cron.unschedule(jobid) from cron.job where jobname = 'tienda-avisos-pendientes';
select cron.schedule(
  'tienda-avisos-pendientes',
  '*/5 * * * *',
  $cron$
    select net.http_post(
      url := 'https://jkunywiyiyidhyodsbfh.supabase.co/functions/v1/send-store-notifications',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', 'sb_publishable_To7eDo0ZnOqm9AjlkJ7u6A_pNMFvRjX',
        'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'meeting_cron_secret' limit 1)
      ),
      body := '{"pendientes":true}'::jsonb,
      timeout_milliseconds := 30000
    );
  $cron$
);
-- Verificar:  select jobname, schedule, active from cron.job where jobname = 'tienda-avisos-pendientes';
--             select status_code, created from net._http_response order by created desc limit 5;
-- Pausar:     select cron.unschedule('tienda-avisos-pendientes');
