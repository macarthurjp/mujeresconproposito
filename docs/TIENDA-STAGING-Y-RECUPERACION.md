# Tienda Solidaria · Validación en staging y recuperación

> **Actualización Fase 3:** la tienda ahora tiene 5 migraciones (`20261202100000`…`20261202130000` + `20261203100000_tienda_reservas`). Orden de publicación en Fase 4: (1) baseline real del esquema (ver F-3F-1 en `TIENDA-SUPABASE-LOCAL.md`), (2) migraciones, (3) `form-fallback-token`, (4) `submit-store-order` y `send-store-notifications`, (5) `app-verify.html` (web), (6) build de la app. El cron de expiración se programa a mano con `supabase/scripts/tienda_programar_expiracion.sql`. Las pruebas de BD son ahora 51 (41 + 10 de fase 3). Requiere autorización explícita; nada de esto se ejecutó.


**Estado:** NO ejecutado. No existe proyecto de staging. Producción (`jkunywiyiyidhyodsbfh`) NO debe usarse para pruebas.
Plan acordado: simular localmente con Docker + Supabase CLI.

## A. Staging local (Docker) — comandos
```bash
# 0. Requisitos: Docker en marcha, Supabase CLI instalado
cd mujeresconproposito
supabase start                      # levanta Postgres/Auth/Storage/Studio locales (puertos 54321/54322)
supabase status                     # anota API URL, anon key y service_role local (son claves LOCALES)
supabase db reset                   # aplica TODAS las migraciones en orden + seed; recrea la BD desde cero
```
**Comprobaciones tras el reset**
```bash
export PSQL="psql postgresql://postgres:postgres@127.0.0.1:54322/postgres"
$PSQL -c "select count(*) from public.tienda_articulos;"           # tablas existen
$PSQL -c "select count(*) from public.admin_permission_catalog where modulo like 'store_%';"   # 16 permisos
cd supabase && PSQL="$PSQL" python3 tests/store_audit.py             # 51 pruebas de BD
python3 tests/rbac_audit.py                                          # auditoría RBAC (usa su propia BD con TODAS las migraciones)
```
**Funciones y secretos (solo locales)**
```bash
cat > supabase/.env.local <<'EOT'
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA   # clave de prueba de Cloudflare (siempre aprueba)
BREVO_API_KEY=dummy-no-envia
SITE_URL=http://127.0.0.1:8080
EOT
supabase functions serve --env-file supabase/.env.local
```
Los correos NO se envían de verdad con la clave dummy: validar el flujo con la tabla `tienda_notificaciones` (estados `pendiente/enviando/enviado/error`). Para ver correos reales, usar Inbucket local (`http://127.0.0.1:54324`) cambiando el destino SMTP, nunca la clave real.

**Prueba completa de orden:** servir la web (`python3 -m http.server 8080`), apuntar `assets/js/supabase.js` a la API local (solo en una copia), crear artículo → publicar → comprar → confirmar pago → liquidar → reporte; luego repetir cancelación y reembolso.
**Concurrencia:** `store_audit_phase2.py` (P2-4) ya la ejecuta con 3 hilos; repetir contra la BD de Docker.

## B. Staging remoto (cuando exista proyecto) — requiere tu autorización explícita
1. Confirmar que el ref NO es `jkunywiyiyidhyodsbfh` (`supabase projects list`).
2. Backup: `supabase db dump -f backup-pre.sql` (+ `--data-only`).
3. `supabase link --project-ref <STAGING_REF>` · `supabase db push --dry-run` · revisar · `supabase db push`.
4. `supabase functions deploy submit-store-order send-store-notifications form-fallback-token`.
5. `supabase secrets set TURNSTILE_SECRET_KEY=… BREVO_API_KEY=…` (claves de staging/pruebas).
6. Ejecutar sección A (comprobaciones) contra staging; probar Brevo con un correo propio.
7. Registrar resultados en `TIENDA-TRAZABILIDAD.md`.

## C. Recuperación
- Las migraciones de la tienda **nunca se han aplicado** a ninguna BD; si staging falla: `supabase db reset` (local) o restaurar el dump de la sección B.2.
- Rollback manual de la tienda (solo staging/local): `drop table public.tienda_* cascade;` + `drop function public.tienda_*;` + borrar permisos `store_%` del catálogo. No ejecutar en producción sin respaldo.
- Orden con error de correo: no se pierde; queda en `tienda_notificaciones` con `intentos<5` y se reintenta (reclamos `enviando` >10 min se recuperan).
- Producción: antes de cualquier despliegue, dump completo y ventana acordada; despliegue de migraciones en orden `20261202100000 → 110000 → 120000 → 130000 → 20261203100000`.

## Actualización 4A-R
Recuperación del trabajo: paquete `tienda-fase4a-r.bundle` + parche + SHA256 (ver informe). Restaurar: `git clone tienda-fase4a-r.bundle mcp -b feature/tienda-solidaria`. Producción no se toca; staging se recrea desde cero si falla.

## Actualización 4A-R (2026-12-02)
Respaldos del trabajo: `~/MCP930-respaldos-tienda/<fecha>/` (git bundle verificado + árbol + `SHA256SUMS.txt`), fuera del repo y persistente
en el Mac. Recuperación: `git clone <bundle> mcp -b feature/tienda-solidaria`. El volcado estructural de producción está en `~/MCP930-volcado/`
(no se versiona). Orden de reconstrucción de bases: ver `TIENDA-STAGING-FASE4B.md` §7.

## Actualización Fase 4A-FINAL (2026-12-02)
Respaldos verificados (SHA256 OK): `~/MCP930-respaldos-tienda/20261202-203940/`, `.../20261202-210035-final/` y el bundle de cierre de esta fase.
Volcado: `~/MCP930-volcado/` (hashes del MANIFEST coinciden). Inventario Docker inicial: `~/MCP930-respaldos-tienda/inventario-20261202-210519.txt`.

## Fase 4A-CLOSE + 4B (2026-12-02)
Recuperación principal: GitHub privado (`TIENDA-PRESERVACION-GITHUB-PRIVADO.md`). Respaldo local: bundle en `~/MCP930-respaldos-tienda/`.
Staging no creado; procedimiento en `TIENDA-STAGING-CONFIGURACION.md`.
