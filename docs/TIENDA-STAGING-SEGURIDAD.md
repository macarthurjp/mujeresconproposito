# Staging · seguridad (preparada)

- Verificar antes de cada comando remoto: referencia ≠ `jkunywiyiyidhyodsbfh`, URL `https://<ref-staging>.supabase.co`, organización.
- No usar el directorio principal enlazado a producción; copia aislada como en `local_up.sh`.
- Correo: `EMAIL_ALLOWLIST` (direcciones o `@dominio`) filtra destinatarios en `_shared/email.ts`; si ninguno está autorizado no se envía
  (5 pruebas Deno). Sin la variable (producción) no cambia nada.
- Turnstile: `TURNSTILE_TEST_HOSTNAMES` solo tiene efecto en Supabase local (URL interna kong/127.0.0.1); en `*.supabase.co` se ignora
  (9 pruebas Deno, incluida «variable configurada por error en producción → rechazado»).
- Sin service role de producción, sin usuarios ni datos reales, sin cron de producción.

## Staging Docker: acceso solo local (DR-35, 2026-12-03)
**Causa**: Supabase CLI 2.118 publica los puertos como `-p PUERTO_HOST:PUERTO_CONTENEDOR` (sin IP → `0.0.0.0` y `::`) y no tiene
opción de dirección de escucha. Docker Desktop ignora la opción de red `host_binding_ipv4` (probado). No se cambia la configuración
global de Docker ni el cortafuegos.
**Solución**: `bash supabase/scripts/staging_local.sh iniciar|verificar|detener`. Arranca con el envoltorio
`supabase/scripts/docker-loopback/docker` **solo en el PATH de ese proceso** (reescribe `-p H:C` → `-p 127.0.0.1:H:C` en
`docker run/create`; un número suelto, como el `-p 5432` interno de Postgres, no se toca). Después **verifica** la configuración de
Docker y lo que realmente escucha el Mac (`lsof`); si algo queda fuera de 127.0.0.1, detiene Staging y falla.
**Usar siempre este script** para arrancar Staging (no `supabase start` directo, que vuelve a publicar en todas las interfaces).

| Servicio | Dirección anterior | Dirección final | Puerto (Staging / desechable) | Validación |
|---|---|---|---|---|
| API (Kong: Auth, PostgREST, Storage, Edge) | 0.0.0.0 + :: | 127.0.0.1 | 55321 / 56321 | `lsof`; E2E 5/5; desde la IP LAN del Mac: rechazada |
| PostgreSQL | 0.0.0.0 + :: | 127.0.0.1 | 55322 / 56322 | `pg_isready` local OK; LAN rechazada |
| Studio | 0.0.0.0 + :: | 127.0.0.1 | 55323 / 56323 | local 307; LAN rechazada |
| Correo de pruebas (Mailpit) | 0.0.0.0 + :: | 127.0.0.1 | 55324 / 56324 | `lsof` |
| Analítica (Logflare) | 0.0.0.0 + :: | 127.0.0.1 | 55327 / 56327 | `lsof` |
| Edge Runtime | sin publicar | sin publicar | — (vía Kong) | `docker inspect`: `{}` |
| Auth, PostgREST, Storage, Realtime, pg-meta, Vector | sin publicar (internos) | sin publicar | — | comunicación interna OK (E2E) |
| Web local (`staging_web_local.py`) | 127.0.0.1 | 127.0.0.1 | 8090 | ya era local |
| Metro (Expo, solo pruebas móviles) | todas las interfaces | sin cambio | 8081 | Solo se arranca durante pruebas móviles; detenerlo al terminar |
Validado en la instancia desechable y en Staging (ver informe de la fase). Compatible con Playwright y simulador (usan 127.0.0.1).

### Modo temporal para un dispositivo físico (preparado, no activado)
```
DISPOSITIVO_IP=<IP del teléfono> bash supabase/scripts/staging_dispositivo.sh abrir 60   # minutos (máx. 480)
bash supabase/scripts/staging_dispositivo.sh estado
bash supabase/scripts/staging_dispositivo.sh cerrar
```
- Reenvío TCP propio (`reenvio_lan.py`, solo biblioteca estándar) en la IP de la interfaz `INTERFAZ` (por defecto `en0`), **nunca**
  `0.0.0.0`; solo la **API** y, si está en marcha, la web local. **PostgreSQL, Studio, correo y analítica no se abren.**
- Con `DISPOSITIVO_IP` solo acepta conexiones de ese teléfono; caduca solo; `cerrar` detiene únicamente sus propios procesos.
- La app usa la clave anónima; Auth, RLS y permisos siguen igual. Datos sintéticos. Sin túneles públicos ni DNS.
- Probado en la instancia desechable contra la IP del propio Mac: restringido → conexión cortada; abierto → API 200, DB/Studio/correo
  rechazados; cerrado → rechazada y `staging_local.sh verificar` OK.
