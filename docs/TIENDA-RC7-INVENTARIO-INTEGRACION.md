# Tienda Solidaria · RC7 · Inventario para la integración futura (DEC-7)

Preparación documental y técnica, **sin ejecutar**: nada se integra en `main` del repositorio público ni se despliega hasta completar
correcciones, UAT, validación contable (DR-10), respaldo recuperable y autorización expresa del propietario. La rama privada NO se
traslada entera al repositorio público.

## 1. Archivos autorizables para publicación (cuando haya autorización)

**Web pública y administración (GitHub Pages desde `main`):**
`tienda.html`, `tienda-admin.html`, `orden.html`, `assets/js/tienda.js`, `assets/js/tienda-core.js`, `assets/js/tienda-admin.js`,
`assets/css/tienda.css`, `assets/css/tienda-admin.css`, `assets/vendor/write-excel-file-4.1.1.min.js`,
`assets/vendor/write-excel-file.LICENSE.txt`; compartidos con cambios pequeños (revisar el diff en la ventana de despliegue):
`admin.html`, `assets/js/roles-admin.js`, `assets/js/supabase.js`, `app-verify.html`, `index.html`, `assets/css/app-parity.css`.

**Backend (Supabase; no viven en Pages):**
- Migraciones, en este orden: las 11 de la tienda listadas en `TIENDA-PLAN-DESPLIEGUE-PENDIENTE.md` §RC6 y las 3 de RC7
  (`20261206100000_tienda_rc7_permisos`, `20261206110000_tienda_rc7_liquidaciones`, `20261206120000_tienda_rc7_notificaciones`).
- Edge Functions: `form-fallback-token`, `submit-store-order`, `send-store-notifications` (incluye `cola-vendedores.ts` y
  `plantillas.ts`) con su `_shared` (`email.ts`, `site.ts`, `turnstile.ts`, `http.ts`, `email-layout.ts`). Ninguna otra función.
- Configuración (sin valores en documentos): secretos `BREVO_API_KEY`, `EMAIL_FROM`, `CONTACT_EMAIL`, `TURNSTILE_SECRET`;
  **ausentes** en producción `TURNSTILE_TEST_HOSTNAMES`, `EMAIL_ALLOWLIST`, `SITE_URL`. `tienda_config.activa = false`.
- Script manual (una vez, con autorización): `supabase/scripts/tienda_programar_expiracion.sql`.
- Dependencias: ninguna nueva en el servidor.

## 2. Excluidos de la publicación
- **Documentación interna** (`docs/TIENDA-*.md`): financiera, auditorías, seguridad, decisiones, UAT, planes. Privada.
- **Pruebas** (`tests/`, `supabase/tests/`, `mobile/tests/`) y herramientas internas (`supabase/scripts/*` salvo el script de cron).
- **Rollbacks** (`supabase/rollbacks/`): los usa el operador desde la copia privada; no se publican.
- **Código móvil** (`mobile/`): fase posterior (iOS/Android), sin OTA ni publicación (DR-41).
- **Respaldos, volcados, evidencias, archivos de entorno** (`~/MCP930-respaldos-tienda`, `*.dump`, `.env*`, informes de pruebas).
- **Credenciales y datos personales**: nunca en el repositorio; justificantes reales nunca en el repositorio.

## 3. Comprobaciones antes de integrar (checklist)
1. `git diff --name-only <base> <candidata>` limitado a la lista del §1; nada de §2.
2. Escaneo de secretos del diff y `git diff --check`.
3. Revisión manual de los archivos compartidos (`admin.html`, `roles-admin.js`, `supabase.js`, `index.html`, `app-verify.html`).
4. Integración por rama + revisión; nunca *force push*. GitHub Actions del repositorio privado sigue desactivado.
5. Autorización escrita del propietario (A-4 del plan de despliegue).

## Actualización RC8 (2026-12-07)
- **Migraciones:** añadir `20261207100000_tienda_rc8_simplificacion.sql` tras las 3 de RC7 (15 de la tienda en total).
- **Web:** mismos archivos; cambian `assets/js/tienda-admin.js`, `tienda-admin.html`, `assets/js/roles-admin.js` y `admin.html`.
- **Edge:** `send-store-notifications/plantillas.ts`.
- **Excluidos** (además de §2): `supabase/rollbacks/tienda_rc8.down.sql`, `supabase/scripts/generar_rollback_rc8.py`,
  `recuperacion_rc8_docker.sh`, `campana_estabilidad_rc8.sh` (uso del operador desde la copia privada). El código móvil de RC8-03
  (`mobile/src/components/tienda-gestion.tsx`, `mobile/src/lib/tienda-gestion.ts`) sigue en la rama privada hasta una fase móvil autorizada.
