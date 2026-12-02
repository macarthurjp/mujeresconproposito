# Preparación de Staging · Fase 4B (NO ejecutar todavía)

Sustituye la sección B de `TIENDA-STAGING-Y-RECUPERACION.md`. Requiere autorización expresa; nada de esto se ha ejecutado.

## 1. Requisitos
- Proyecto Supabase **independiente** (nunca el de producción). Verificar el ref antes de cualquier comando.
- Coste: el plan gratuito permite pocos proyectos; un proyecto extra puede ser de pago → decisión del propietario.
- Cuentas de prueba: Brevo (remitente y destinatarios de prueba propios), Turnstile con claves de pruebas de Cloudflare.
- Un esquema base real (volcado estructural, ver `TIENDA-VOLCADO-ESTRUCTURAL.md`) para reconstruir antes de migrar.

## 2. Orden de publicación
1. Respaldo del staging vacío/previo (`supabase db dump`).
2. Baseline reconciliado → migraciones en orden hasta `20261203100000_tienda_reservas`; comprobar `schema_migrations` sin ejecuciones duplicadas.
3. Auth: URL del sitio y redirecciones de staging; usuarios de prueba (superadmin, gestor tienda, solo lectura).
4. Storage: bucket `mcp930-images` y sus políticas; probar `tienda/`.
5. Secretos de staging (`TURNSTILE_SECRET`, `BREVO_API_KEY`, secretos de cron en Vault).
6. Edge Functions: `form-fallback-token` → `submit-store-order` → `send-store-notifications`.
7. `app-verify.html` apuntando a staging (copia, no la de producción).
8. Cron: `tienda_programar_expiracion.sql` solo en staging, con autorización.
9. Web de staging y build de la app (EAS interno, sin tiendas).

## 3. Pruebas
Auditorías `store_audit.py` y `rbac_audit.py` contra staging; flujo completo de compra con correos a destinatarios de prueba; PDF; reportes y exportación Excel/PDF; expiración real por cron; regresión de los módulos MCP930; app en simulador y dispositivos.

## 4. Recuperación
Dump previo restaurable; en staging se puede recrear desde cero; no ejecutar `migration repair`.

## 5. Criterios GO/NO-GO
GO a staging cuando: volcado entregado y reconciliado, instalación limpia y actualización verdes en Supabase local **real**, RBAC real 107/107 o más, Storage y Edge Runtime validados, sin defectos críticos. GO a producción: staging verde + validación contable + prueba en dispositivos + respaldo y ventana acordados.

## 6. Preparación 4A-R (solo documentación; Staging NO creado)
**Configuración de ejemplo**: `supabase/local/.env.staging.example` (BREVO_API_KEY, EMAIL_FROM, EMAIL_FROM_NAME, CONTACT_EMAIL, TURNSTILE_SECRET). Brevo: remitente verificado + dominio autenticado (SPF/DKIM). Turnstile: sitekey/secret de **pruebas** primero; el sitekey va en `app-verify.html` de staging.
**Activar cron** (solo staging, con autorización): ejecutar `supabase/scripts/tienda_programar_expiracion.sql` (idempotente, `*/15 * * * *`). **Desactivar**: `select cron.unschedule('tienda_expirar_reservas');` (confirmar el nombre real del job en el script).
**Checklist de seguridad**: sin claves en el repo; RLS activo en todas las tablas `tienda_*`; funciones SECURITY DEFINER con `search_path=''`; bucket `mcp930-images` solo carpeta `tienda/`; Edge `submit-store-order` verifica Turnstile; correos a destinatarios de prueba; usuarios de prueba, no reales; verificar que producción no aparece en ninguna variable.
**Inicialización**: proyecto nuevo → aplicar baseline+migraciones con el procedimiento de `TIENDA-SUPABASE-LOCAL.md` → semilla sintética → secrets → deploy de Edge → auditorías → checklist móvil (`TIENDA-CHECKLIST-MOVIL.md`).
**GO/NO-GO**: hoy **NO-GO** (sin volcado, sin Supabase real, sin dispositivos, validación contable pendiente).

## 7. Actualización 4A-R (2026-12-02)
**Orden de inicialización corregido** (sustituye el punto 2 del §2): baseline generado con `preparar_baseline.py` (no el volcado crudo:
abriría a anon funciones y tablas, F-4AR-2) → `seed_referencia.sql` → migraciones posteriores a `20261130100000`. Es exactamente lo que
`local_up.sh` hace en local; en Staging se aplica igual (sin `db push` del historial completo, que no reproduce producción).
Verificar después: permisos de `devocional_apply_pending` (solo service_role), 4 políticas de storage, bucket `mcp930-images`.
**GO/NO-GO**: sigue **NO-GO** — volcado y reconciliación estructural ya hechos; faltan Supabase local real, Staging, dispositivos y validación contable.

## 8. Actualización Fase 4A-FINAL (2026-12-02)
Orden validado en Supabase real (local): baseline con `--storage` y `--extensiones` → `seed_referencia.sql` → migraciones posteriores al corte.
En Staging, además: activar pg_cron y pg_net, configurar secretos de prueba (Turnstile/Brevo de prueba), desplegar las 3 funciones de la
tienda, ejecutar `tienda_programar_expiracion.sql`, y correr `validar_todo --modo real-local` contra Staging adaptando la guarda (hoy solo 127.0.0.1).
**Nivel 3: GO para solicitar la autorización de la Fase 4B** (no autoriza crear Staging). Producción: NO-GO.
