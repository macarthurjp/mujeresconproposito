# Tienda Solidaria · Despliegue a producción OCULTO (prueba en vivo) — guion

Autorizado por la propietaria el 2026-12-13: tienda en producción **sin enlaces en menús**; acceso por enlace directo
(`https://mcp930.org/tienda.html`, `noindex`) y por la app **TestFlight** (contra producción). App Store / Google Play: sin tienda.
DR-10 (validación contable) sigue abierto: el lanzamiento público espera a cerrarlo. Cada paso irreversible requiere su OK.

## Verificación previa (hecha el 2026-12-13)
- Compatibilidad con la estructura real de producción (baseline 20261130100000): ninguna tabla, columna, función ni permiso de
  producción desaparece; 5 funciones de permisos redefinidas idénticas para las claves existentes; 15/15 operaciones de la
  web/app publicadas correctas.
- **Ensayo general con los datos reales** (respaldo `~/MCP930-respaldos-tienda/20261213-produccion-antes-tienda/`): 41 + 1
  migraciones aplicadas sin error; 29 tablas existentes con el mismo número de filas; matriz de permisos efectivos de las 7
  personas idéntica (161 celdas, 76 permitidas); 15/15 operaciones con cuentas reales.
- Producción tiene el disparador de eventos `ensure_rls` (activa RLS en tablas nuevas): todas las tablas de la tienda ya lo traen.

## Ventana
Fuera del mantenimiento de Supabase del **15-dic 15:15–16:15**. Duración estimada: 30–45 min.

## Pasos (en orden; cada uno con OK)
1. **Respaldo inmediato** de producción (`pg_dump -Fc` con `~/.mcp930-prod-db-url`, solo lectura) + SHA-256.
2. **Migraciones**: las 42 posteriores a `20261130100000` (hasta `20261231130000_tienda_visible_menu`), una por transacción,
   registrando cada versión en `supabase_migrations.schema_migrations`. Se detiene en el primer error (la transacción se deshace).
3. **Funciones Edge** (con `SUPABASE_ACCESS_TOKEN` de la cuenta de MCP930 solo en el comando, sin cambiar la sesión global):
   `submit-store-order`, `send-store-notifications`, `form-fallback-token`, `manage-users`. Antes: comprobar solo los
   NOMBRES de los secretos `BREVO_API_KEY`, `EMAIL_FROM`, `CONTACT_EMAIL`, `TURNSTILE_SECRET`; **no** definir
   `EMAIL_ALLOWLIST`, `TURNSTILE_TEST_HOSTNAMES` ni `SITE_URL`.
4. **Tarea programada** de expiración de reservas: `supabase/scripts/tienda_programar_expiracion.sql` (una vez; verificar `cron.job`).
5. **Configuración**: `tienda_config` → `activa = true`, `visible = false`; contacto y destinatarios de la tienda.
6. **Web**: fusionar `feature/tienda-solidaria` en `main` conservando las versiones de `main` de los archivos generados
   (`calendario.ics`, `i/*.html`) y publicar (`origin/main` → GitHub Pages). El repositorio `origin` es público.
7. **App TestFlight**: OTA al canal `testflight` con `EXPO_PUBLIC_APP_ENV=testflight` y
   `EXPO_PUBLIC_TESTFLIGHT_BACKEND=produccion` (usa el proyecto alojado y mcp930.org). **Nunca** OTA al canal de producción.
8. **Comprobaciones**: mcp930.org (inicio sin tarjeta de tienda, «Apóyanos», eventos, devocionales, inicio de sesión, panel y
   roles); tienda por enlace directo; orden de prueba y cancelación; invitación a un colaborador de prueba; correos en Brevo.

## Interrupción y recuperación
- Fallo en una migración: su transacción se deshace; no se sigue. Sin datos de la tienda todavía, se puede revertir con los
  rollbacks (`supabase/rollbacks/*.down.sql`, orden inverso) o restaurar el respaldo del paso 1.
- Problema después de publicar: `update public.tienda_config set activa = false` (tienda cerrada) y corrección hacia delante.
- Web: revertir el merge en `main`. TestFlight: republicar la OTA anterior del canal `testflight`.

## Lanzamiento público (más adelante, tras DR-10)
`visible = true`, quitar el `noindex` de `tienda.html` y publicar una versión de la app con la tienda.
