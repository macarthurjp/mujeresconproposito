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
