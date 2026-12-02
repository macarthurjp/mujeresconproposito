# Staging · configuración preparada (no creado)

Identidad prevista: proyecto `mcp930-tienda-staging` en la misma organización (si es gratuita), región `eu-west-1`.
**Destino prohibido:** `jkunywiyiyidhyodsbfh` (producción). Ningún script debe aceptar esa referencia.

Orden de inicialización (validado en Supabase local real, ver `TIENDA-CIERRE-DEFINITIVO-FASE4A.md`):
1. Proyecto nuevo; extensiones `pg_cron` y `pg_net` (las demás vienen de serie).
2. `00000000000000_baseline.sql` = `preparar_baseline.py … --storage … --extensiones …` (corte `20261130100000`).
3. `00000000000001_referencia.sql` = `supabase/seed_referencia.sql` (sin datos personales ni financieros; bucket `mcp930-images` público).
4. Migraciones posteriores al corte (las 7 de la tienda). Historial: el de Staging empieza en el baseline; el del repo no se toca.
5. Usuarios sintéticos (admin, manager, solo lectura, sin permisos) con dominio de prueba.
6. Funciones: `form-fallback-token`, `submit-store-order`, `send-store-notifications` (+ `_shared`).
7. Secretos de Staging propios: `TURNSTILE_SECRET` (widget de Staging), `BREVO_API_KEY` (clave de prueba), `EMAIL_FROM`, `CONTACT_EMAIL`,
   **`EMAIL_ALLOWLIST`** (obligatoria en Staging). Nunca `TURNSTILE_TEST_HOSTNAMES` (no tendría efecto en `*.supabase.co`).
8. Cron: `scripts/tienda_programar_expiracion.sql`.

Se recomienda trabajar desde una copia aislada (como `local_up.sh`) y no ejecutar `supabase link` en el directorio principal (sigue
enlazado a producción para lecturas autorizadas).
