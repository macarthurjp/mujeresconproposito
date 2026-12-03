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

## Actualización RC6 (2026-12-03) — PREPARADO, NO EJECUTADO
Candidata: RC6 funcional `558d9359467fbc3756d7e630c29d500b045b0858`. Sustituye las listas de W2 pasos 3-6 anteriores. Ninguna
acción de esta sección se ha ejecutado; cada una requiere la autorización indicada. Aceptación y bloqueos:
`TIENDA-RC6-ACEPTACION-FINAL.md` (B1-B8).

### 1. Migraciones incrementales (orden exacto; producción tiene 41, la última `20261130100000`)
| # | Migración | Contenido |
|---|---|---|
| 1 | `20261202100000_tienda_solidaria_core.sql` | Catálogo, variantes, configuración |
| 2 | `20261202110000_tienda_solidaria_orders.sql` | Órdenes y líneas |
| 3 | `20261202120000_tienda_solidaria_finance.sql` | Finanzas RC5 (aportes, dashboard, reporte) |
| 4 | `20261202130000_tienda_fallback_action.sql` | Acción `store-order` del formulario de respaldo |
| 5 | `20261203100000_tienda_reservas.sql` | Reservas 72 h, expiración |
| 6 | `20261204100000_tienda_imagenes_url_local.sql` | Imágenes |
| 7 | `20261204110000_tienda_reservas_permisos_columnas.sql` | Permisos por columna |
| 8 | `20261205100000_tienda_rc6_vendedores.sql` | Vendedores, permisos `store_vendors` |
| 9 | `20261205110000_tienda_rc6_operaciones.sql` | Operación por vendedor, estados derivados, conversión «legado» |
| 10 | `20261205120000_tienda_rc6_finanzas.sql` | Reembolsos, ajustes, liquidaciones, conciliaciones, justificantes, bucket privado `tienda-justificantes`, permisos financieros explícitos |
| 11 | `20261205130000_tienda_rc6_reporte_volatil.sql` | `tienda_reporte` VOLATILE (exportación auditada) |

Antes de aplicar: `supabase migration list` contra producción (lectura) y comprobar que **solo** faltan estas 11 y en este orden.
`supabase db push` (cada migración es atómica, probado en §35 b). Nunca `migration repair` ni migraciones históricas modificadas.
Rollback de esquema generado: `supabase/rollbacks/tienda_rc6.down.sql` (se **niega** si hay datos propios de RC6; la vía es
restaurar el respaldo previo).

### 2. Edge Functions
- Nuevas/cambiadas de la tienda: `submit-store-order`, `send-store-notifications`, `form-fallback-token` (acepta `store-order`).
- `_shared` cambia (`email.ts`, `site.ts`, `turnstile.ts`): **todas** las funciones que lo importan deben redesplegarse con el mismo
  código o quedarán con la versión anterior: `email-unsubscribe`, `get-today-birthdays`, `manage-users`, `notify-meeting-start`,
  `send-admin-notification`, `send-birthday-emails`, `send-birthday-push`, `send-birthday-reminders`, `send-broadcast`,
  `send-contact-email`, `send-content-push`, `send-devotional-review-notification`, `send-devotional-updates`, `send-welcome-email`,
  `submit-contact`, `submit-join`. Mantener sus `verify_jwt` de `supabase/config.toml`.
- Secretos (solo nombres, nunca valores en documentos): `BREVO_API_KEY`, `EMAIL_FROM`, `CONTACT_EMAIL`, `TURNSTILE_SECRET`;
  **ausentes** en producción: `TURNSTILE_TEST_HOSTNAMES`, `EMAIL_ALLOWLIST`, `SITE_URL`.

### 3. Web (GitHub Pages desde `main` del repo público; requiere autorización DEC-7)
Tienda: `tienda.html`, `tienda-admin.html`, `orden.html`, `assets/js/tienda.js`, `tienda-core.js`, `tienda-admin.js`,
`assets/css/tienda.css`, `tienda-admin.css`, `assets/vendor/write-excel-file-4.1.1.min.js` (+ `LICENSE`).
Compartidos (cambios pequeños, revisar el diff en la ventana de despliegue): `admin.html` + `assets/js/roles-admin.js` (módulos
`store_*`), `assets/js/supabase.js` (perfil de imagen `tienda`), `app-verify.html` (acción `store-order`), `index.html` (enlace a la
tienda), `assets/css/app-parity.css`. Comprobar que `main` no haya cambiado esos archivos desde la base común (hoy no: `main` solo
tiene 2 commits «Sync share pages» sin cambios en ellos). Integración por rama + revisión; nunca force push.

### 4. Configuración, almacenamiento, permisos, cron, dependencias
- `tienda_config.activa = false` hasta la apertura (W3); destinatarios = `CONTACT_EMAIL`; parámetros (moneda DOP, ITBIS, reserva 72 h).
- Buckets: `tienda-justificantes` lo crea la migración 10 (privado, 10 MB, pdf/jpeg/png/webp, sin políticas de borrado);
  `mcp930-images` (público) existente, sin cambios.
- Permisos: crear roles y asignaciones **después** de las migraciones y **solo desde la web** (C-1, DR-40), según
  `TIENDA-RC6-GUIA-OPERATIVA-PROPIETARIO.md` §8.
- Cron: `supabase/scripts/tienda_programar_expiracion.sql` (pg_cron, cada 15 min), manual, una vez, con autorización.
- Dependencias: sin paquetes nuevos en el servidor; web con `write-excel-file` local y jsPDF por CDN (ya usado).

### 5. Compatibilidad con la app publicada y protección OTA
- La app publicada no usa tablas ni funciones de la tienda; las migraciones solo añaden objetos y la conversión «legado» no
  afecta a módulos existentes (comprobar inicio de sesión, eventos, devocionales, avisos y destinatarios tras desplegar).
- **C-1**: la gestión de permisos de la tienda solo desde la web. **C-2**: ninguna OTA ni compilación desde `main` ni desde la
  rama mientras la app publicada no incluya la tienda validada en dispositivo (DR-41). Los archivos `mobile/` de la rama **no**
  se integran en `main` en el despliegue web.

### 6. Respaldo y recuperación (procedimiento; respaldo remoto NO ejecutado)
1. Autorización expresa para un respaldo lógico de producción según `TIENDA-PLAN-RESPALDO-PRODUCCION.md`, con almacenamiento
   cifrado y sin compartir.
2. Verificar su restauración en la instancia desechable (equivalente a `recuperacion_rc6_docker.sh` §a-§c con `PREVIO=<respaldo>`).
3. Solo con 1 y 2 en verde: migraciones. Si una falla: se aborta sola (atómica); se analiza y se reaplica. Si RC6 ya tiene
   datos: no hay rollback destructivo; desactivar la tienda y corregir hacia delante.
4. Respaldo local de referencia: `~/MCP930-respaldos-tienda/20261203-133304-rc6/` (bundle + `SHA256SUMS`).

### 7. Comprobaciones posteriores (tienda aún inactiva salvo prueba controlada)
`migration list` = 52; las 3 funciones de la tienda responden; bucket privado (acceso anónimo denegado); `tienda_liquidar`
deshabilitada; funciones VOLATILE donde escriben (RC6-M24); módulos existentes funcionando; orden de prueba controlada solo
con autorización y cancelada después; revisión en Brevo; auditoría sin errores.

### 8. Autorizaciones necesarias (ninguna concedida)
A-1 respaldo remoto · A-2 migraciones en producción · A-3 despliegue de Edge + secretos · A-4 integración web en `main` y
publicación · A-5 cron · A-6 creación de roles y asignaciones · A-7 apertura de la tienda (`activa=true`). Producción: **NO-GO**.

## Actualización RC7 (2026-12-03) — PREPARADO, NO EJECUTADO
Sustituye a la candidata RC6. Inventario autorizable y exclusiones: `TIENDA-RC7-INVENTARIO-INTEGRACION.md` (DEC-7).
- **Migraciones:** las 11 de §RC6 y, a continuación, `20261206100000_tienda_rc7_permisos.sql`, `20261206110000_tienda_rc7_liquidaciones.sql`,
  `20261206120000_tienda_rc7_notificaciones.sql` (14 en total; producción tendría 55). Todas atómicas (fallo controlado probado §38).
- **Edge Functions — CORRECCIÓN de §RC6.2:** solo hay que desplegar `form-fallback-token`, `submit-store-order` y
  `send-store-notifications`. Las otras 16 funciones que importan `_shared` **no** necesitan redespliegue: cada función se empaqueta
  con su copia de `_shared`, y los cambios (`EMAIL_ALLOWLIST`, `humanoValido`, `site.ts`) no tienen efecto en producción o solo los
  usan las funciones de la tienda (auditoría §28 en `TIENDA-RC7-ARQUITECTURA-Y-MODELO.md` §8).
- **Después de las migraciones (A-6, solo desde la web):** crear roles a partir de las plantillas, asignarlos y tramitar las
  autorizaciones financieras con **dos superadministradoras distintas**. Si producción tiene una sola superadministradora activa, el
  procedimiento no puede completarse: decisión de gobernanza G-1 (informe final §33).
- **Aviso:** la migración RC7 retira cualquier clave financiera de roles y excepciones (DEC-1) y lo registra en el historial; en
  producción no existían (RC6 no está desplegada), pero se comprueba en la ventana.
- **Comprobaciones posteriores añadidas:** `select count(*) from admin_roles where es_plantilla` = 6; ninguna clave financiera en
  `admin_role_permissions`; `tienda_config.activa = false`; `send-store-notifications` responde a `{"pendientes": true}` con 401 sin sesión.
- Autorizaciones A-1…A-7 sin cambios (ninguna concedida). Producción: **NO-GO**.

## Actualización RC8 (2026-12-07) — PREPARADO, NO EJECUTADO
Sustituye a la candidata RC7. Alcance congelado tras RC8.
- **Migraciones:** las 14 de §RC7 y, a continuación, `20261207100000_tienda_rc8_simplificacion.sql` (**15 en total**; producción
  tendría 56). Atómica (fallo controlado probado: `recuperacion_rc8_docker.sh` b).
- **Edge Functions:** las mismas tres (`form-fallback-token`, `submit-store-order`, `send-store-notifications`; cambia
  `plantillas.ts`).
- **Web:** `tienda-admin.html` (`tienda-admin.js?v=20261207-1`) y `admin.html` (`roles-admin.js?v=20261207-rc8-1`).
- **Después de las migraciones (solo desde la web):** crear los roles necesarios con las claves financieras que correspondan y
  asignarlos a personas **no** superadministradoras; al menos **dos personas distintas** para preparar y validar. Basta **una**
  superadministradora (GOB-1); no hay plantillas ni solicitudes.
- **Sustituye el aviso de RC7:** la decisión G-1 ya no aplica (GOB-1).
- **Comprobaciones posteriores:** `select tienda_monedas_resumen()` → `activa` = moneda decidida; ninguna clave financiera efectiva
  en superadministradoras (consulta de `recuperacion_rc8_docker.sh` a); `select count(*) from admin_roles where es_plantilla` = 0;
  `tienda_config.activa = false` hasta la autorización de apertura.
- Autorizaciones A-1…A-7 sin cambios (ninguna concedida). Producción: **NO-GO**.
