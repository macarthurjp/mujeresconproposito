# Tienda Solidaria · Procedimiento operativo de correos (Brevo) — DR-30

Para la persona que administra la Tienda Solidaria. Aprobado por DR-30: **revisión manual** de los registros de Brevo durante el
lanzamiento inicial. No hay webhook ni conciliación automática (riesgo conocido O-BRV-1, aceptado y gestionado con este procedimiento).

## 1. Qué significa cada estado
El sistema guarda un estado por cada correo de una orden (uno para administración y uno para el comprador, si dejó correo).
**Ninguno de estos estados confirma que la persona recibió el correo.**

| Estado en el panel | Qué significa realmente | ¿Llegó el correo? |
|---|---|---|
| pendiente / enviando | El sistema aún no ha terminado de entregarlo a Brevo | No |
| **aceptada por Brevo** (interno: `enviada`) | Brevo aceptó la **solicitud**. Brevo aún puede rechazarla después (p. ej. remitente no válido) | **No confirmado**: mirar Brevo |
| fallida (con motivo) | Brevo rechazó la solicitud, o el destinatario estaba bloqueado | No |

| Estado en **Brevo** (Transactional → Logs) | Significado |
|---|---|
| Sent / Requests | Brevo recibió la solicitud |
| **Delivered** | El servidor del destinatario aceptó el correo: **entrega confirmada** |
| Opened / Clicked | Además lo abrió (orientativo: algunos correos lo registran solos) |
| Error / **Blocked** | Brevo no lo envió (remitente, contacto bloqueado, cuota…) |
| Soft bounce | Rechazo temporal; Brevo reintenta |
| Hard bounce | Dirección inexistente o rechazada de forma definitiva |
| Deferred | Retrasado por el servidor del destinatario |
| Sin evento final tras 1 h | **Pendiente de confirmación**: revisar al día siguiente |

## 2. Revisión diaria (las primeras semanas)
1. **Panel de la tienda** → Órdenes del día. Abrir cada orden → bloque **Notificaciones**. Anotar las que estén `fallida`.
2. **Brevo** → https://app.brevo.com → *Transactional* → *Logs* (o *Email* → *Logs*). Filtro: hoy.
3. **Localizar cada correo**: buscar por el **asunto**, que contiene el número de orden:
   - administración: «Nueva orden MCP-2026-000123 · Tienda Solidaria»
   - comprador: «Recibimos tu orden MCP-2026-000123 · Mujeres con Propósito»
4. **Comprobar el destinatario**: el que muestra Brevo debe coincidir con el del panel (bloque Notificaciones).
5. **Confirmar el estado real**: debe existir **Delivered**. Si solo hay *Sent/Requests* tras 1 h → pendiente de confirmación.
6. Si aparece **Error, Blocked o Hard bounce** → seguir §3 aunque el panel diga «aceptada por Brevo».

## 3. Cuando un correo no se entregó
| Causa (motivo en Brevo o en el panel) | Qué hacer |
|---|---|
| Remitente no válido / dominio no autenticado | Es configuración: avisar al responsable técnico. **No** reintentar hasta que esté corregido (con autorización) |
| Clave de API rechazada (`Key not found`, `not authorized`) | Configuración: avisar al responsable técnico |
| Cuota diaria agotada | Esperar al día siguiente y reintentar (la cuota gratuita la comparten todos los correos de MCP930) |
| Hard bounce (dirección errónea) | No reintentar. **Contactar al comprador por teléfono/WhatsApp** (están en la orden) y confirmar su correo |
| Soft bounce / Deferred | Esperar; Brevo reintenta solo. Revisar al día siguiente |
| Blocked (contacto bloqueado en Brevo) | Avisar al responsable técnico; contactar al comprador por teléfono |

## 4. Reintento controlado (sin duplicados)
- Solo con el botón **«Reintentar envío»** de la orden (requiere el permiso «store_orders.status»).
- El botón **solo reenvía los correos en `fallida`**. Los «aceptada por Brevo» **no** se reenvían: así no hay duplicados.
- Si Brevo rechazó **después** un correo que el panel muestra como «aceptada por Brevo», el botón no lo reenviará:
  avisar al responsable técnico (puede marcarlo como fallido) o contactar al comprador directamente.
- Tras reintentar, comprobar en Brevo que aparece **un solo** correo nuevo con ese número de orden y que llega a *Delivered*.
- No reintentar más de 2 veces la misma orden en un día; si sigue fallando, es configuración (§3).

## 5. Cuándo contactar manualmente al comprador
- Hard bounce, Blocked o error que no se resuelve en 24 h.
- El comprador dice que no recibió el correo y en Brevo no hay *Delivered*.
- Siempre que el pago o la entrega dependan de información que el comprador no tiene.
El correo es una cortesía: **la orden es válida aunque el correo falle** (queda registrada y reservada).

## 6. Registro de incidencias
Anotar en una hoja compartida (una fila por incidencia):
`fecha · número de orden · tipo (administración/comprador) · estado en el panel · evento en Brevo · causa · acción · resultado · quién`.
Sin copiar contraseñas, claves ni datos innecesarios del comprador (solo el número de orden).

## 7. Responsable técnico
Revisa la configuración (`EMAIL_FROM`, clave, dominio autenticado, cuota) cuando §3 lo indique. Cualquier cambio en producción
requiere autorización de la propietaria.

## 8. Clave de Brevo de Staging (DR-39)
Estado 2026-12-03: **ya no es necesaria**. Las pruebas pendientes (Turnstile nativo, iPhone físico, Android) usan la clave ficticia;
la validación real (7/7) ya terminó y no se repite. La revocación la hace la propietaria en el panel (Brevo no ofrece API para
borrar claves y la clave de Staging solo tiene permiso transaccional):
1. https://app.brevo.com → menú de la cuenta → **SMTP & API** → pestaña **API keys**.
2. Identificar la clave **«MCP930 Staging»** (creada el 2026-12-03). **No tocar ninguna otra**: la de producción tiene otro nombre
   y otra fecha, y está configurada solo en los secretos de Supabase producción.
3. Si hay cualquier duda sobre cuál es, **no borrar** y avisar al responsable técnico.
4. Borrar (o desactivar) solo «MCP930 Staging». Avisar al responsable técnico: «Brevo Staging revocada».
5. El responsable técnico verifica la revocación **sin enviar correos** (consulta de solo lectura de eventos con la clave local →
   debe responder «Key not found»/401) y solo entonces retira `BREVO_API_KEY` de `~/mcp930-tienda-staging-local/.env.funciones.real`
   y de `.env.funciones.brevo-real` (sin tocar otros secretos). Quitarla de un archivo **no** equivale a revocarla.

## O-6 · Supervisión compartida de Brevo y de los avisos (decisión del propietario, 2026-12-03)
Responsabilidad **compartida entre las dos superadministradoras**. Ejecución pendiente: aún no hay envíos reales.
- **Cuentas:** cada responsable entra en el panel de Brevo con su **propio usuario**. Las claves API **no se comparten** entre ellas ni
  se copian en correos, chats o documentos; solo viven en los secretos del servidor.
- **Envíos y errores:** revisión según §2-§3 (Tienda → Avisos y registros de Brevo); anotar las incidencias en §6.
- **Reintentos:** solo los autorizados (§4: «Reintentar» de un aviso fallido o «Reenviar» con motivo); nunca envíos manuales
  duplicados.
- **Límite gratuito:** revisar en el panel de Brevo el consumo frente al límite del plan gratuito. Si se acerca al límite, avisar a la
  otra responsable y al propietario; **no** contratar ni ampliar el plan sin autorización expresa (prohibido generar costes).
- **Credenciales:** cualquier sospecha de exposición se trata como incidente. Revoca la clave quien tenga acceso al panel y se crea una
  nueva **solo con autorización** del propietario.

## O-7 · Revocación de la clave Brevo Staging — estado y procedimiento exacto (2026-12-03)
**Estado: NO ejecutada.** Brevo no ofrece una API para revocar claves y no hay acceso autorizado a su panel desde el entorno técnico.
**Verificación previa hecha (sin revelar la clave):**
1. **Clave identificada sin ambigüedad.** Es la única clave real de Brevo en los entornos locales de MCP930: huella SHA-256
   `51b82bb0…`, 89 caracteres, presente solo en `~/mcp930-tienda-staging-local/.env.funciones.real` y `.env.funciones.brevo-real`.
   - El resto de archivos `.env*` locales usan un marcador ficticio de 20 caracteres (huella `5e5da1b0…`).
   - `.env.funciones.brevo-fallo` contiene una clave deliberadamente inválida, de 32 caracteres, de la prueba de fallo.
2. **No es la de producción ni la de otro servicio.** La de producción vive solo en los secretos de Supabase producción, con otro
   nombre, y no se ha consultado. Ningún archivo de MatMax se ha leído.
3. **Ya no es necesaria.** Las pruebas reales de correo están documentadas (`TIENDA-BREVO-VALIDACION.md`, 7/7) y el UAT usa avisos
   simulados (`EMAIL_ALLOWLIST` en un dominio `.invalid`).
4. **Estado actual: ACTIVA.** Comprobación de solo lectura, sin envío: HTTP 200 el 2026-12-03 a las 21:25:39 UTC.

**Procedimiento manual para el propietario (5 minutos):** pasos 1-4 del §8 (panel de Brevo → SMTP & API → API keys → borrar
**solo** «MCP930 Staging»). Después, avisar al responsable técnico.

**Verificación posterior (responsable técnico, sin enviar correos):**
1. Repetir la consulta de solo lectura de eventos con la clave local: debe responder 401 («Key not found»).
2. Solo entonces, retirar `BREVO_API_KEY` de esos dos archivos locales de Staging, sin tocar otros secretos.
3. Registrar O-7 como **ejecutada**, con la fecha y el código HTTP.

### O-7 · EJECUTADA y verificada (2026-12-03)
1. **Revocación (propietario):** la propietaria confirma: «He eliminado exclusivamente la clave Brevo MCP930 Staging».
2. **Verificación técnica de solo lectura, sin envío de correos:** consulta de eventos con la clave local de huella `51b82bb0…`
   (89 caracteres) → **HTTP 401 · «unauthorized · API Key is not enabled»**, el 2026-12-03 a las 21:41:52 UTC. Antes respondía 200
   (21:25:39 UTC). La respuesta de Brevo no distingue entre una clave borrada y una desactivada, pero la clave **ya no es válida**.
3. **Referencias locales retiradas:** se eliminó solo la línea `BREVO_API_KEY` de `~/mcp930-tienda-staging-local/.env.funciones.real`
   (4→3 líneas) y de `.env.funciones.brevo-real` (9→8). Las demás variables y los permisos 600 se conservan.
   - Ningún archivo local de MCP930 conserva esa clave: quedan solo el marcador ficticio y la clave inválida de la prueba de fallo.
4. **Sin efectos colaterales:** no se ha creado ninguna clave, ni se han tocado remitentes, la configuración de producción u otros
   servicios. Las notificaciones de los entornos locales siguen simuladas (`EMAIL_ALLOWLIST` en un dominio `.invalid`).
