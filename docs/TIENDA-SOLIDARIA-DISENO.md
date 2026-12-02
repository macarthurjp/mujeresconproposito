# Tienda Solidaria — Diseño técnico (Fase 1)

Estado: borrador para aprobación. No se ha escrito código ni migraciones todavía.

## 1. Hallazgos de la arquitectura actual

| Área | Cómo funciona hoy | Decisión para la tienda |
|---|---|---|
| Web | HTML/CSS/JS estático en GitHub Pages, sin build. `admin.html` con pestañas controladas por `assets/js/admin-permissions.js` (`TAB_RULES`). | Nueva página pública `tienda.html` y nuevas pestañas en `admin.html`. Sin build ni dependencias nuevas. |
| App | Expo SDK 58 + Expo Router (`mobile/src/app`), iOS y Android con el mismo código. Ya incluye `expo-print` y `expo-sharing`. | Rutas nuevas bajo `mobile/src/app/tienda/` y `mobile/src/app/admin/tienda-*.tsx`. |
| Backend | Supabase: Postgres + RLS, Auth, Storage (`mcp930-images`), Edge Functions (Deno). | Todo el módulo vive en Supabase. Sin servicios externos nuevos. |
| Permisos | `admin_permission_catalog` (módulo.acción), `admin_roles`, `admin_role_permissions`, overrides por usuario. `has_admin_module_permission(módulo, acción)` valida en BD. Los usuarios «solo lectura» tienen bloqueadas todas las acciones distintas de `view`. | Se añaden módulos al catálogo y se usa la misma función en RLS y RPC. No hay roles nuevos. |
| Donar | Modal con PayPal en `index.html` (`openDonateFromMenu`); `mobile/src/app/aportar.tsx`; tabla `cuentas_aporte`. | Se mantiene intacto y se añade un acceso «Tienda Solidaria» en ambos. |
| Formularios públicos | Edge Function con Turnstile, hostname permitido, inserción con service role y llamada a funciones de correo (`submit-contact`, `submit-join`). | Mismo patrón para `submit-store-order`. |
| Correo | Brevo vía `_shared/email.ts`; destinatarios en `notification_recipients` con respaldo a `CONTACT_EMAIL`. | Se amplía `notification_recipients` con `form = 'store'`. |
| PDF | `jsPDF` + `autotable` cargados por CDN en el dashboard web; `expo-print` en la app. | PDF generado en cliente. Los correos llevan un enlace seguro (el requerimiento lo permite). Sin librería de PDF en servidor. |
| Imágenes | `uploadImageToSupabaseBucket(file, bucket, carpeta)` en `assets/js/supabase.js`; carpetas dentro de `mcp930-images`. | Carpeta `tienda/`. Hay que añadir una política de Storage para esa carpeta con permiso `store_articles.edit`. |
| Pruebas | Playwright (`tests/site.spec.js`), auditorías Python (`supabase/tests/rbac_audit.py`), pruebas Deno en `_shared`. | Se amplían los tres. |

## 2. Modelo de datos

Dinero siempre en `numeric(12,2)`; porcentajes en `numeric(5,2)` con `check`.

- `tienda_config` (fila única): activa, moneda (DOP), ITBIS predeterminado, contacto, mensaje de confirmación, regla de ITBIS.
- `tienda_categorias`: nombre, orden, activa.
- `tienda_articulos`: nombre, descripción, `sku` único, categoría, precio, descuento %, ITBIS %, aporte % (`> 0` y `<= 100`), cantidad general, estado (`borrador|publicado|agotado|desactivado`), `deleted_at`. No se borra físicamente nada con órdenes.
- `tienda_variantes`: artículo, talla, color, cantidad, reservada; única por (artículo, talla, color); `check (cantidad >= 0 and reservada >= 0 and reservada <= cantidad)`.
- `tienda_imagenes`: artículo, url, orden, principal; tope de 10 por artículo reforzado por trigger.
- `tienda_ordenes`: número (`MCP-AAAA-######`), `token_publico` aleatorio de 32 bytes (acceso al PDF; el número nunca es la credencial), `idempotency_key` única, datos del comprador, `whatsapp`, observaciones, aceptación de privacidad con fecha, estado de orden, estado de pago, fecha y usuario de confirmación de pago, referencia, totales congelados.
- `tienda_orden_lineas`: copia histórica de nombre, SKU, talla, color, precio, descuento, ITBIS, aporte y todos los importes calculados.
- `tienda_notificaciones`: orden, destinatario, tipo, estado, intentos, error. Impide duplicados con una clave única por (orden, tipo, destinatario).
- `tienda_liquidaciones` y `tienda_liquidacion_ordenes`: la orden es `unique`, así que una venta no puede liquidarse dos veces. Los reembolsos posteriores generan filas en `tienda_ajustes`; no se edita el historial.
- `tienda_auditoria`: acción, usuario, entidad, antes/después, para pagos, cancelaciones, liquidaciones y cambios de configuración.

## 3. Lógica crítica (en base de datos, no en el cliente)

- `tienda_crear_orden(...)`, solo ejecutable por `service_role`, llamada por la Edge Function `submit-store-order`. Dentro de una sola transacción: bloquea las variantes con `select … for update`, relee precios, calcula todo, valida stock, reserva inventario y devuelve número y token. Es idempotente por `idempotency_key`, así que un doble clic o un reintento devuelve la misma orden.
- Fórmulas del requerimiento: subtotal, descuento, venta neta, ITBIS (sobre la venta neta), total y aporte (sobre la venta neta). Redondeo a 2 decimales por línea.
- Pago: `tienda_confirmar_pago` descuenta el stock reservado de forma definitiva. `tienda_cancelar_orden` libera la reserva si no está pagada y rechaza las pagadas hasta que se gestione el reembolso.
- Reglas de estado: no se puede pasar a «Completada» ni «Entregada» sin pago confirmado.
- Aportes: estimado = órdenes no pagadas; confirmado = pagadas y no reembolsadas; pendiente = confirmado sin liquidar; entregado = incluido en una liquidación.

## 4. Matriz de permisos (catálogo nuevo)

| Módulo | Acciones |
|---|---|
| `store_articles` | view, create, edit, delete, publish |
| `store_orders` | view, status, confirm_payment, cancel, deliver |
| `store_finance` | view, contributions, settle, export |
| `store_settings` | recipients, params |

La RLS y cada RPC usan `has_admin_module_permission`. Como el sistema actual ya bloquea escrituras a los usuarios «solo lectura», una llamada directa a la API con ese rol falla en la base de datos.

## 5. Superficies

- **Público (web y app):** catálogo, búsqueda por nombre, filtro por categoría, detalle con variantes, carrito, formulario de datos, aviso de que la orden no es un pago, confirmación y descarga del PDF. Acceso sin cuenta.
- **Admin (web y app):** artículos e inventario, órdenes y pagos, dashboard y reportes, aportes y liquidaciones, configuración.
- **Edge Functions nuevas:** `submit-store-order` (Turnstile, límites de frecuencia, idempotencia), `send-store-notifications` (administración y comprador, con reintento).
- **Informes:** PDF con jsPDF/autotable; Excel con una librería ligera por CDN en web. En la app se comparte el archivo exportado.

## 6. Riesgos y puntos abiertos

1. **ITBIS:** el requerimiento pide validar con el responsable si los precios se registran sin ITBIS incluido. La implementación financiera no se consolida hasta confirmarlo.
2. **Sin entorno Supabase local:** no hay Docker en funcionamiento garantizado. Las migraciones y la RLS se probarán contra un Postgres local propio. Nada se ejecuta en remoto sin autorización.
3. **Tamaño:** web, app y backend en una sola entrega es grande. Se propone avanzar por fases con revisión al cierre de cada una.
4. **Commit/push, migraciones remotas, despliegue de funciones y secretos:** requieren autorización explícita, según el requerimiento.
