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
