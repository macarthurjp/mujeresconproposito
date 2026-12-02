# Staging · seguridad (preparada)

- Verificar antes de cada comando remoto: referencia ≠ `jkunywiyiyidhyodsbfh`, URL `https://<ref-staging>.supabase.co`, organización.
- No usar el directorio principal enlazado a producción; copia aislada como en `local_up.sh`.
- Correo: `EMAIL_ALLOWLIST` (direcciones o `@dominio`) filtra destinatarios en `_shared/email.ts`; si ninguno está autorizado no se envía
  (5 pruebas Deno). Sin la variable (producción) no cambia nada.
- Turnstile: `TURNSTILE_TEST_HOSTNAMES` solo tiene efecto en Supabase local (URL interna kong/127.0.0.1); en `*.supabase.co` se ignora
  (9 pruebas Deno, incluida «variable configurada por error en producción → rechazado»).
- Sin service role de producción, sin usuarios ni datos reales, sin cron de producción.
