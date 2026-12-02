# Tienda Solidaria · Auditoría fase 2 (hallazgos)

## Defectos reales encontrados y corregidos
| # | Hallazgo | Corrección | Prueba |
|---|---|---|---|
| 1 | Freno por teléfono se eludía cambiando el formato (`809-555…` vs `(809) 555…`) | Compara solo dígitos | P2-7 |
| 2 | Envío de correos duplicado con invocaciones concurrentes | Reclamo atómico `enviando` + `skip locked`, reclamo vencido a 10 min | P2-10 |
| 3 | Enlace del correo admin apuntaba a página inexistente | `tienda-admin.html` | revisión |
| 4 | Rol con solo «eliminar» no podía desactivar artículo publicado | Permitido `publicado→desactivado` con `delete` | 2b |
| 5 | Funciones trigger ejecutables por `anon` | `revoke … from public, anon, authenticated` | P2-8 |
| 6 | SheetJS cargado de CDN sin integridad | Librería local fijada (write-excel-file 4.1.1, MIT, activa 2026) | spec admin (descarga .xlsx real) |

## Inventario (P2-1…P2-4, tests 1–41)
Reserva al ordenar, consolidación al pagar, liberación al cancelar, reposición opcional en reembolso, `reservada<=cantidad`, sin sobreventa, doble confirmar/cancelar idempotente, carrera pago vs. cancelación con 3 hilos (un solo ganador), edición bajo reserva (no baja de lo reservado), desactivar con órdenes pendientes (no afecta las existentes). **PASS en BD local.**

## Finanzas
ITBIS sobre precio neto, redondeo por línea, igual en SQL/JS/TS (test unitarios + P2-5: 6896.81 = dashboard = reporte = líneas). Orden liquidada una sola vez (`orden_id` único); reembolso de orden liquidada crea ajuste negativo; historial inmutable. Órdenes canceladas no generan aporte (P2-6). **Fórmulas aprobadas sin cambios.** Pendiente: confirmación contable del redondeo.

## Seguridad
RLS en todas las tablas `tienda_*`; funciones SECURITY DEFINER con `search_path=''`; permisos de ejecución revisados por rol (anon solo catálogo, config y orden por token); sin escalada (cada RPC valida `has_admin_module_permission`); ocultar UI no es la única barrera; exportar exige `store_finance.export` en servidor; token público de 64 hex + número (token parcial/ajeno no devuelve nada); inyección SQL probada (P2-9); XSS: sin `innerHTML` con datos en `tienda*.js`, HTML de PDF móvil escapado; Turnstile + idempotencia + freno por teléfono; storage con perfil de imagen y validación de tipo. **BLOQUEADO:** `rbac_audit.py` requiere BD completa con todas las migraciones (Docker); procedimiento en el doc de staging.

## Correos y PDF
Un fallo de correo no pierde ni duplica la orden (cola + reclamo atómico + reintentos). Comprador sin correo puede comprar y descargar PDF. PDF y correo indican «no es factura fiscal ni comprobante de pago»; el carrito móvil muestra el aviso; el aporte solo aparece en vistas internas. **No probado con Brevo real.**

## Experiencia del comprador
Cubierto por tests: validación, doble clic, reintento con misma clave, token fuera de URL, enlace inválido, tienda cerrada, agotado, móvil sin desbordamiento. **Parcial / no probado:** pérdida de conexión real, cambio de precio con carrito abierto (el servidor recalcula y rechaza importes del cliente), agotado a mitad de proceso (el servidor responde error de stock; mensaje a verificar en navegador real), falla de Turnstile real.

## UX/UI
Paleta de marca conservada (vino #a64b43). Se añadieron aviso de «no es pago», filtros por fecha, búsqueda en órdenes, botón WhatsApp. Sin auditoría visual en dispositivos reales.
