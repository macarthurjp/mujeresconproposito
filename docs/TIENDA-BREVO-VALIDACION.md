# Tienda Solidaria · Validación real de Brevo en Staging (2026-12-03)

Staging Docker `mcp930-tienda-staging-local`; candidata **RC3 `42bea4948a464cb881f34327bf0cdd4700ec6caa`**. Producción sin cambios.

## 1. Configuración (solo Staging)
| Elemento | Valor |
|---|---|
| Clave | API de Brevo «MCP930 Staging» (permiso de correo transaccional), solo en `~/mcp930-tienda-staging-local/.env.funciones.real` (600, fuera del repo; nunca en el chat ni en Git) |
| Remitente | `Mujeres con Propósito (Staging) <no-reply@mcp930.org>` (dominio autenticado en Brevo, el mismo de producción) |
| `EMAIL_ALLOWLIST` | 3 direcciones de la propietaria (activa: cualquier otra dirección se bloquea) |
| Administración | `CONTACT_EMAIL` = 1.ª dirección autorizada; comprador = la última |
| Enlaces | `SITE_URL=http://localhost:8090` (solo aceptado con Supabase local) |
| Turnstile | clave oficial de prueba (ya validado con el widget real: `TIENDA-TURNSTILE-PRUEBA-HUMANA.md`) |
| Entorno Edge | `.env.funciones.brevo-real` (600), generado a partir de `.env.funciones.e2e` + `.env.funciones.real` |
| Cuota | No consultable: la clave no tiene permiso `account`. Plan gratuito: 300 correos/día compartidos con producción; la prueba envió 7 entregados |

## 2. Escenarios
| # | Escenario | Resultado |
|---|---|---|
| C | Compra con Brevo fallando (clave inválida) | Orden **000741** registrada (`recibida`); envío `fallida` «Key not found» |
| A | Compra con variantes, descuento e ITBIS, correo del comprador | Orden **000742**; administración + comprador |
| — | Reintento de A ya enviada | `sent: 0`; sin duplicados |
| — | Repetición de A con la misma clave de idempotencia | `duplicada: true`, misma orden, sin correos nuevos |
| — | Reintento de C con la clave válida | Recuperada: 2 envíos |
| D | Orden sin correo | Orden **000743**; solo administración; sin fila de comprador |
| E/E2 | Correo fuera de `EMAIL_ALLOWLIST` | Órdenes **000744/000745**; comprador bloqueado (sin llamada a Brevo); administración enviada |
| — | Recepción (eventos Brevo + confirmación de la propietaria) | **7/7 `delivered`**: 5 administración (000741-745), 2 comprador (000741-742); 0 a direcciones no autorizadas; sin duplicados |

Contenido de la orden 000742, confirmado por la propietaria en ambos correos:
| Artículo | Variante | Cant. | Precio | Descuento | ITBIS | Total |
|---|---|---|---|---|---|---|
| Camiseta | M · Blanco | 2 | 1 000,00 | 200,00 (10 %) | 324,00 | 2 124,00 |
| Taza | — | 1 | 500,00 | — | 90,00 | 590,00 |

Comprador: subtotal 2 500,00 · descuentos −200,00 · ITBIS 414,00 · **total 2 714,00** · reserva hasta 06/12 · **sin aporte**.
Administración: total 2 714,00 · **aporte 610,00**. Enlace del comprador: `http://localhost:8090/orden.html?n=…&t=…` → la web local
responde y el token del correo devuelve la orden (sin el aporte).

## 3. Defectos encontrados y corregidos (RC3)
| ID | Severidad | Defecto | Corrección |
|---|---|---|---|
| F-BRV-1 | **Alta** | El correo de **administración** nunca se creaba con el respaldo `CONTACT_EMAIL`: alta con `on_conflict` sobre un índice por expresión (`lower(destinatario)`) → error 42P10 silencioso | Alta sin `on_conflict`, deduplicada; 409 = ya existe; otros errores al registro |
| F-BRV-2 | Media | Destinatarios bloqueados por `EMAIL_ALLOWLIST` quedaban como `enviada` | `fallida` con el motivo (solo afecta a Staging) |
| F-BRV-3 | Media | Enlaces de los correos fijos a `https://mcp930.org`: en Staging enviaban número y token de órdenes de prueba a la web de producción | `_shared/site.ts`: `SITE_URL` solo con Supabase local; producción siempre mcp930.org (+2 pruebas Deno) |

## 4. Observaciones (sin cambio de código)
| ID | Observación | Recomendación |
|---|---|---|
| O-BRV-1 | Brevo acepta la petición (201) y puede rechazar el envío **después** (p. ej. remitente no válido): el sistema registra `enviada` | Antes de producción: webhook de Brevo (`error`, `hard_bounce`, `blocked`) que marque `fallida`, o revisión periódica de los registros de Brevo |
| O-BRV-2 | La clave de Staging no permite leer la cuota | Opcional: permiso `account` de solo lectura |
| O-BRV-3 | Incidencia de configuración: el remitente se guardó con el valor de ejemplo → 7 envíos rechazados por Brevo, ninguno entregado | Corregido en el archivo local; la tabla de §1 fija el remitente válido |

## 5. Regresión
`validar_todo --modo unit` 7/7 (91, incl. `site.test.ts`); E2E web real 5/5 (3 ejecuciones: 1 fallo puntual por tiempo de espera tras
reiniciar Edge, 2 pasadas consecutivas); real-local: casos financieros y suite real PASS; `store_audit`/`rbac_audit` BLOCKED a propósito
(no vacían Staging; esta versión no cambia la base de datos).

## 6. Evidencias
`~/MCP930-respaldos-tienda/20261203-081821-brevo/`: datos de Staging antes y después (`*.dump`), copia de las funciones previas y
`SHA256SUMS`. Las direcciones solo aparecen enmascaradas en este documento; la clave nunca se mostró.

## 7. Veredicto
**Brevo: GO CON SALVEDADES** (envío real, contenido, enlaces, reintentos, errores e idempotencia verificados en Staging). Salvedades:
O-BRV-1 (rechazos asíncronos no detectados) y despliegue en producción pendiente. Producción **NO-GO**.
