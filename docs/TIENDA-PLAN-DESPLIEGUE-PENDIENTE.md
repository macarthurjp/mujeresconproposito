# Plan de despliegue a producción — PREPARADO, NO EJECUTADO (requiere autorización expresa)

**Importante:** producción ya tiene su historial (41 migraciones). En producción NO se aplica el baseline: solo las 7 migraciones de la tienda.
1. **Respaldo** previo: volcado completo según el procedimiento de Supabase y bundle del código; anotar hora.
2. **Migraciones** (en orden): 20261202100000 core → 20261202110000 orders → 20261202120000 finance → 20261202130000 fallback_action →
   20261203100000 reservas → 20261204100000 imágenes (loopback, inocua en producción) → 20261204110000 permisos de columna.
   Rollbacks: `supabase/rollbacks/*.down.sql` (en orden inverso) o rollback completo `tienda_solidaria_completa.down.sql`
   (probado; ver `TIENDA-PLAN-ROLLBACK.md`). Respaldo previo: `TIENDA-PLAN-RESPALDO-PRODUCCION.md`.
3. **Storage**: bucket `mcp930-images` existente (público); políticas de la tienda incluidas en la migración core.
4. **Edge Functions**: `form-fallback-token`, `submit-store-order`, `send-store-notifications` (+ `_shared`). Secretos: los de producción ya
   existentes; **no** definir `TURNSTILE_TEST_HOSTNAMES` ni `EMAIL_ALLOWLIST` en producción.
5. **Cron**: `scripts/tienda_programar_expiracion.sql` una vez; verificar `cron.job`.
6. **Verificación posterior** (lectura): permisos de columna (P4A-3), `tienda_publica_config`, tarea cron única, una orden de prueba
   autorizada y su cancelación, y que mcp930.org sigue respondiendo.
7. **Web**: publicar `tienda.html`, `tienda-admin.html`, `orden.html` y assets (vía `main` del repo público, con autorización).
8. **Móvil**: OTA o build nueva según los cambios nativos (ninguno previsto); tiendas solo con autorización.
9. **GO/NO-GO**: GO solo con validación contable (DR-10), pruebas en dispositivos, Turnstile/Brevo reales verificados y autorización.

10. **Versión a desplegar**: la RC1 de `TIENDA-RELEASE-CANDIDATE.md` (commit completo). Checklist: `TIENDA-CHECKLIST-LANZAMIENTO.md`.
11. **Web**: `app-verify.html` usa la clave de prueba de Cloudflare solo en `localhost`; en mcp930.org no cambia nada.

## Actualización RC4 (2026-12-03)
Desplegar RC4 `910f324b6e0dd2a74d6ff7a400ba25bdecdff648` (mismas 7 migraciones que RC1). Estrategias de lanzamiento (decisión de la propietaria):
- **A · Web primero**: migraciones + Edge + web; la app sigue sin la tienda hasta la siguiente versión de tienda. Menor riesgo, permite
  ensayar el procedimiento de Brevo con pocas órdenes.
- **B · Coordinado**: web + nueva versión de la app (revisión de Apple/Google) el mismo día. Requiere Android e iPhone físico probados.
Recomendación técnica: **A**. Ninguna se ejecuta sin autorización escrita y DR-10 resuelto.

## Estrategia oficial: web primero (DR-38, 2026-12-03) — sustituye a la elección A/B
Ninguna fase se ejecuta sin autorización escrita. Candidata: la vigente en `TIENDA-RELEASE-CANDIDATE.md`.

| Fase | Contenido | Entrada | Salida |
|---|---|---|---|
| **W1** Preparación y aceptación web | F-RC4-2 cerrado, Staging aislado, compatibilidad con apps publicadas, DR-10 contable, respaldo de producción **verificado**, responsable de Brevo designado | Candidata técnica | Acta de aceptación web |
| **W2** Lanzamiento web autorizado | Secuencia de producción (abajo) | Autorización expresa | Web con la tienda (inicialmente **cerrada**) |
| **W3** Estabilización operativa | Activar la tienda; revisión diaria de Brevo; seguimiento de órdenes, reservas e inventario | W2 sin incidencias | Operación estable (2-4 semanas) |
| **M1** Aceptación iOS | Turnstile real nativo, iPhone físico | W3 | Acta iOS |
| **M2** Publicación iOS | TestFlight / App Store | Autorización | App con la tienda |
| **M3** Aceptación Android | Compilación, emulador y dispositivo (requiere disco) | W3 | Acta Android |
| **M4** Publicación Android | Google Play | Autorización | — |

Controles obligatorios durante W2-M2 (`TIENDA-COMPATIBILIDAD-LANZAMIENTO-WEB.md`):
- **C-2: no publicar actualizaciones OTA desde `main`** una vez fusionada la tienda (llevarían la tienda a las apps antes de M1/M2).
- **C-1**: permisos de tienda solo desde la web; no usar preajustes de permisos en la app publicada con roles que los tengan.

### Secuencia futura de producción (W2) — solo documentación
1. **Preflight**: candidata exacta (`git diff --stat <SHA> HEAD -- . ':!docs' ':!mobile/tests'` vacío); proyecto de producción
   correcto; sin `TURNSTILE_TEST_HOSTNAMES`, `EMAIL_ALLOWLIST` ni `SITE_URL`; secretos `BREVO_API_KEY`, `EMAIL_FROM`, `CONTACT_EMAIL`,
   `TURNSTILE_SECRET` presentes (solo nombres).
2. **Respaldo recuperable** (`TIENDA-PLAN-RESPALDO-PRODUCCION.md`) y **verificación de recuperación** en una instancia desechable.
3. **Migraciones incrementales**: las 7 de la tienda, en orden, con `supabase db push` revisando antes la lista exacta; nunca
   `migration repair`.
4. **Edge Functions**: `submit-store-order`, `send-store-notifications` y `form-fallback-token` (cambia: acepta `store-order`);
   las demás funciones que importan `_shared/email.ts`/`turnstile.ts` se redespliegan con el mismo código (cambios inertes en producción).
5. **Configuración**: `tienda_config` (activa = **false** hasta W3), destinatarios de la tienda, parámetros.
6. **Web**: publicar en GitHub Pages en la misma ventana (C-3).
7. **Compatibilidad**: comprobar con la app publicada inicio de sesión, eventos, devocionales y editor de destinatarios.
8. **Pruebas posteriores**: orden de prueba controlada con la tienda activada brevemente por la propietaria, revisión en Brevo
   (procedimiento operativo), cancelación de la orden de prueba (libera inventario).
9. **Monitoreo**: registros de Edge (`submit-store-order`, `send-store-notifications`), órdenes, reservas, correos en Brevo.
10. **Criterios de interrupción**: error en migraciones; 5xx en las funciones de la tienda; fallo de inicio de sesión o de módulos
    existentes; importes distintos a los casos financieros; correos rechazados por configuración.
11. **Recuperación preservando datos** (DR-36): desactivar la tienda (`activa=false`) y corregir hacia delante con una migración
    incremental; rollback destructivo solo con autorización específica.
