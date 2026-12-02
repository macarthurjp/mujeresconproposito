# Tienda Solidaria · Informe final de entrega (local)

Fecha: 2026-12-02 · Estado: **terminado en local, sin commit, sin push, sin migraciones remotas, sin despliegue.**

## 1. Resumen ejecutivo
El módulo está construido de punta a punta dentro de «Donar»: base de datos con permisos y reglas financieras, funciones de servidor (pedido y correos), tienda web, administración web y tienda + administración en la app (iOS y Android comparten código). Todo lo que se puede probar en local pasa. Lo que **no** se ha podido probar es lo que depende de tu Supabase real y de Brevo/Turnstile reales.

**Recomendación: NO-GO para producción hoy; GO condicionado** a completar la lista de la sección 9 (aplicar migraciones en un entorno de pruebas remoto, desplegar funciones, enviar un correo real y una orden real de extremo a extremo).

Avance (justificado): **código y pruebas locales ≈ 90 %; listo para producción ≈ 60 %.** El 30 % restante es validación en remoto, configuración de secretos/correos y prueba en dispositivos reales de la app.

## 2. Arquitectura
- **Supabase (Postgres + RLS)**: todas las reglas viven en la base de datos (precios, stock, permisos, liquidación). Las pantallas solo adaptan lo que se ve.
- **Público (anónimo)**: solo RPC (`tienda_publica_config`, `tienda_catalogo`, `tienda_orden_publica`). No puede leer tablas.
- **Pedido**: Edge Function `submit-store-order` (Turnstile + validación) → RPC `tienda_crear_orden` (solo service_role) → correos con `send-store-notifications` (un fallo de correo no impide la orden).
- **Web**: HTML/CSS/JS estático (`tienda.html`, `orden.html`, `tienda-admin.html`).
- **App**: Expo Router (`mobile/src/app/tienda/*`, `admin/tienda.tsx`), PDF con expo-print + expo-sharing.
- Decisiones confirmadas: precios **sin ITBIS** (se suma encima); backend + web primero, app después.

## 3. Modelo de datos (migraciones 20261202100000 → 20261202130000)
`tienda_config`, `tienda_categorias`, `tienda_articulos`, `tienda_variantes` (cantidad, reservada), `tienda_imagenes` (máx. 10), `tienda_auditoria`, `tienda_ordenes`, `tienda_orden_lineas` (foto histórica de precios), `tienda_liquidaciones`, `tienda_liquidacion_ordenes` (una orden, una sola liquidación), `tienda_ajustes`, `tienda_notificaciones`. Inventario: disponible = cantidad − reservada; se reserva al pedir, se consolida al pagar, se libera al cancelar.

## 4. Matriz de permisos (16, en el sistema de roles existente)
| Módulo | Acciones |
|---|---|
| store_articles | view, create, edit, delete, publish |
| store_orders | view, status, confirm_payment, cancel, deliver |
| store_finance | view, contributions, settle, export |
| store_settings | recipients, params |
Reembolsar exige `cancel` **y** `confirm_payment`. Los roles de solo lectura no pueden ejecutar acciones distintas de `view`. Super Admin puede asignarlos desde la web y desde la app.

## 5. Funcionalidades completadas
- Artículos: alta/edición, variantes, hasta 10 imágenes (principal, orden), borrador/publicado/agotado/desactivado, aporte obligatorio > 0 %.
- Tienda pública web y app: catálogo, búsqueda, categorías, tallas/colores, carrito persistente, pedido con verificación anti-bots, clave de idempotencia (un reintento nunca duplica), confirmación y PDF.
- Órdenes: en proceso, confirmar pago, completar, entregar, cancelar (motivo), reembolsar (nota, reponer inventario), notificaciones con reintento.
- Finanzas: panel (ventas pagadas/pendientes, descuentos, ITBIS, aporte estimado/confirmado/por entregar/entregado/ajustes), reporte con filtros, exportación Excel/PDF (web) con permiso `export`, entrega de aportes con historial.
- Configuración: parámetros, categorías, destinatarios de avisos (formulario `store`).
- App: tienda, carrito, pedido, PDF, y administración de órdenes, aportes y publicación de artículos; acceso desde «Donar» y desde el panel.

## 6. Archivos
**Nuevos:** 4 migraciones; `supabase/functions/submit-store-order`, `send-store-notifications`; `tienda.html`, `orden.html`, `tienda-admin.html`; `assets/css/tienda*.css`; `assets/js/tienda*.js`; `mobile/src/app/tienda/*`, `mobile/src/app/admin/tienda.tsx`, `mobile/src/lib/tienda.ts`; `supabase/tests/store*`; `tests/tienda*.spec.js`; documentos en `docs/`.
**Modificados:** `admin.html`, `index.html`, `app-verify.html`, `assets/css/app-parity.css`, `assets/js/roles-admin.js`, `assets/js/supabase.js`, `supabase/config.toml`, `supabase/functions/form-fallback-token`, y en la app: `_layout.tsx` (raíz y admin), `admin/index.tsx`, `aportar.tsx`, `human-check.tsx`, `lib/admin.ts`, `lib/api.ts`.

## 7. Pruebas ejecutadas
| Suite | Resultado |
|---|---|
| Base de datos (Postgres 16 local, 31 pruebas, incl. concurrencia de 8 sesiones, reembolso tras liquidar, permisos, RLS) | 31/31 ✔ (repetida) |
| Web pública Playwright (8) | 8/8 ✔ |
| Web administración Playwright (13: permisos por pestaña, validaciones, pago, cancelar, exportar, móvil 375 px) | 13/13 ✔ |
| Regresión del sitio existente (`tests/site.spec.js`) | 26/26 ✔ |
| App: `tsc --noEmit` | sin errores |
| App: `expo lint` | 0 errores (1 aviso previo en `ui.tsx`, no tocado) |
| App: empaquetado Android (`expo export`) | ✔ |
| Funciones Edge: comprobación de tipos con tsc | ✔ |

## 8. Errores encontrados y corregidos
Pestaña inicial del admin web atascada en «Cargando…» (bloqueo de doble clic reentrante); regla de guardia de triggers para sesiones service_role; rol de liquidación sin `store_orders.view`; datos de prueba obsoletos; CSS `[hidden]` anulado; componente creado durante el render y efectos con setState en la app; tabla de verificación faltante en el entorno de pruebas.

## 9. Riesgos y pendientes (bloquean el GO)
1. **Las migraciones nunca se han ejecutado en tu Supabase real** (no hay Docker/CLI aquí). Probar primero en un proyecto/branch de pruebas.
2. **Funciones sin desplegar**; no se ha enviado ningún correo real con Brevo. Hacen falta `BREVO_API_KEY`, remitente y `CONTACT_EMAIL` o destinatarios en la tienda.
3. **Cambio en la verificación anti-bots**: la migración `20261202130000` amplía la restricción de `form_verification_fallbacks` y `form-fallback-token` + `app-verify.html` aceptan `store-order`. Requiere desplegar la función y publicar `app-verify.html` **antes** de lanzar la app.
4. La app no se ha probado en iPhone/Android reales ni en simulador (solo compilación, lint, tipos y empaquetado). Falta revisar PDF/compartir y la verificación WebView.
5. `rbac_audit.py` existente no se pudo correr con mi entorno local (necesita su propia base completa); conviene ejecutarlo contra la base de pruebas con todas las migraciones.
6. Decisiones fiscales: la orden **no es factura ni comprobante** (así se indica en PDF). Si se requiere NCF/factura electrónica, es otro alcance.
7. Excel web usa SheetJS desde CDN; se puede incluir en el repositorio si se prefiere no depender del CDN.

## 10. Limitaciones conocidas
- La app permite publicar/retirar/desactivar artículos, pero **crear o cambiar imágenes** se hace en la administración web.
- Exportación a Excel/PDF de reportes solo en la web.
- El comprador recibe un enlace seguro por correo (no el PDF adjunto); el PDF se genera en el dispositivo.
- Sin pasarela de pago: el pago se coordina manualmente y se confirma en administración.

## 11. Próximos pasos propuestos (requieren tu autorización)
1) Crear un entorno de pruebas en Supabase y aplicar las 4 migraciones allí. 2) Desplegar las 3 funciones y configurar secretos/destinatarios. 3) Prueba real: crear artículo → pedido web → correo → confirmar pago → entregar aportes. 4) Probar la app en un dispositivo (TestFlight / APK interno). 5) Revisar y entonces commit/push/despliegue a producción.
