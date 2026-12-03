# Tienda Solidaria · Estado final de integraciones (DR-27)

| Integración | Qué se probó | Resultado | Veredicto | Lo que falta (propietario) |
|---|---|---|---|---|
| **Turnstile (servidor)** | Edge `submit-store-order` contra `siteverify` real de Cloudflare con las 3 claves secretas oficiales de prueba (pasa / falla / token duplicado) | 3/3 (Fase 4B-DOCKER) | GO CON SALVEDADES | Widget real de Staging (sitekey/secret propios) para probar con un token real |
| **Turnstile (cliente web)** | E2E real con el widget simulado (5/5) **y** widget real «MCP930 Staging» con humano + clave secreta real (2026-12-03) | 5/5; MCP-2026-000596 | **GO** | — |
| **Turnstile (app nativa)** | iOS: WebView `app-verify.html` (`127.0.0.1`) → sitekey de prueba oficial → token → Edge de Staging → orden creada | 1/1 (000360) + RC2 (000719) | GO CON SALVEDADES | Widget real con humano en la app (`localhost`); Android pendiente (disco) |
| **Guardas Turnstile** | hostnames de prueba solo con `SUPABASE_URL` local; acción `store-order`; lista de hostnames | Deno `turnstile.test.ts` | GO | — |
| **Brevo (contrato)** | Petición exacta a `https://api.brevo.com/v3/smtp/email` con `fetch` simulado: método, cabeceras `api-key`/JSON, remitente, destinatarios filtrados por `EMAIL_ALLOWLIST`, HTML/texto, `replyTo`, cabeceras de baja; sin destinatarios → no hay llamada; error 401 → se propaga | Deno `email.test.ts` 8/8 (3 nuevas) | GO | — |
| **Brevo (red real)** | La Edge de Staging llamó a la API real de Brevo con una clave **ficticia** al crear la orden iOS | Brevo respondió «Key not found»; la notificación quedó `fallida` con el error y 1 intento; **no se envió ningún correo** | GO CON SALVEDADES | Clave de API de **prueba** y **lista de destinatarios de prueba autorizados** (se configurarán en `EMAIL_ALLOWLIST`) |
| **Brevo (envío real)** | Staging con clave de prueba, remitente `no-reply@mcp930.org`, `EMAIL_ALLOWLIST` (2026-12-03) | 7/7 entregados; contenido confirmado | **GO CON SALVEDADES** | Webhook de rechazos (O-BRV-1); ver `TIENDA-BREVO-VALIDACION.md` |
| **Reintento de notificaciones** | `tienda_reintentar_notificaciones` y registro de resultado | store_audit | GO | — |
| **Supabase Storage** | Subida real de imágenes desde la web (E2E) a Storage local | OK | GO | — |
| **WhatsApp** | Solo enlaces `wa.me` generados por la app/web (no hay API ni envío automático) | Pruebas unitarias | GO | — |
| **Push (Expo)** | La tienda no envía push. `EXPO_ACCESS_TOKEN` vacío en Staging | — | NOT TESTED (no aplica a la tienda) | — |

## Cómo se protegió la red real
- Claves: solo claves **oficiales de prueba** de Cloudflare y una clave **ficticia** de Brevo; ningún secreto real en archivos ni en el chat.
- `EMAIL_ALLOWLIST=@example.org` en Staging: aunque una orden tenga un correo real, no sale.
- Las pruebas locales nunca llaman a funciones de producción (`app-verify.html` usa la clave de prueba en `localhost`; la app en Debug
  solo acepta Supabase y sitio locales).

## Para completar Brevo y Turnstile reales (sin compartir secretos por chat)
1. Cloudflare → Turnstile → *Add widget* «MCP930 Staging», hostname `localhost` → guardar sitekey y secret en **un archivo local**
   `~/mcp930-tienda-staging-local/.env.funciones.real` (permiso 600), nunca en el repo.
2. Brevo → *SMTP & API* → crear una clave de prueba → mismo archivo (`BREVO_API_KEY=…`), y `EMAIL_ALLOWLIST=` con 1-3 direcciones propias.
3. Avisarme: ejecutaré las pruebas leyendo ese archivo con `--env-file`, sin mostrar su contenido.

## Cierre RC4 (2026-12-03)
- Brevo: **DR-30** — O-BRV-1 se gestiona con revisión manual (`TIENDA-BREVO-PROCEDIMIENTO-OPERATIVO.md`); el panel muestra
  «aceptada por Brevo» y advierte que no confirma la entrega. Sin webhook ni conciliación automática.
- F-RC4-1: el alta del correo de administración solo trata como duplicado el 409 con código 23505.
- Turnstile: web real PASS; nativo real pendiente de clic humano.
