# Paridad web / móvil · Tienda Solidaria (matriz definitiva, Fase 3)

| Función | Web | App | Nota |
|---|---|---|---|
| Catálogo, detalle, carrito, crear orden, PDF, seguimiento | Sí | Sí | misma Edge Function |
| Reserva 72 h visible (plazo restante) | Sí | Sí | |
| Admin: órdenes, filtros, estados | Sí | Sí | |
| Admin: prorrogar reserva | Sí | Sí | permiso `store_orders.status` |
| Admin: WhatsApp (wa.me) | Sí | Sí | DR-08 |
| Admin: artículos (crear/editar, imágenes, variantes) | Sí | Sí | DR-07; galería sí, **cámara no** |
| Reportes / aportes (ver) | Sí | Sí | |
| Exportar Excel/PDF de reportes | Sí | **No (intencional)** | DR-09 |
| Configuración general y destinatarios | Sí | **No (intencional)** | DR-11 |

Pruebas móviles: lógica y guardado (node), componente del editor (jest), `tsc` y `lint` sin errores. **No** hay prueba en dispositivo.

## Actualización Fase 4A-FINAL (2026-12-02)
Sin cambios funcionales. Móvil: TypeScript, lint, 24 pruebas de lógica y 8 de componentes PASS. No se ejecutó en simulador ni dispositivo
(NOT TESTED); la app en desarrollo exige Supabase local (127.0.0.1), ya disponible con `local_up.sh` para la siguiente sesión.

## Fase 4A-CLOSE (2026-12-02)
Web: flujo completo real (UI → Supabase local real) 4/4. Móvil: TypeScript, lint, 24 + 8 pruebas PASS; sin simulador ni dispositivo
(NOT TESTED). La lista de órdenes de la app usa las mismas columnas: el arreglo F-4F-2 (permisos de columna) también la desbloquea.

## Fase final (2026-12-02) · Matriz Web / iOS / Android contra Staging Docker
| Función | Web (E2E real) | iOS (simulador, nativo) | Android |
|---|---|---|---|
| Catálogo y detalle desde Staging | PASS | PASS | NOT TESTED (disco) |
| Carrito y datos del comprador | PASS | PASS | NOT TESTED |
| Verificación humana (Turnstile de prueba) | PASS (widget simulado) | PASS (widget real de Cloudflare, sitekey de prueba) | NOT TESTED |
| Crear orden (Edge real) y número | PASS | PASS (MCP-2026-000360, 1 770,00 correcto) | NOT TESTED |
| PDF del comprador | PASS | Botón visible; descarga no automatizada | NOT TESTED |
| Admin: pago, estados, entrega | PASS | No automatizado (mismas RPC; cubierto por BD) | NOT TESTED |
| Admin: artículos con imágenes | PASS (Storage real) | No automatizado | NOT TESTED |
| Reportes / exportar Excel-PDF | PASS | Ver: no automatizado; exportar: No (DR-09) | NOT TESTED |
| Concurrencia / idempotencia | PASS (8 órdenes / 3 unidades → 3) | — (servidor común) | — |
Flujo automatizado: `mobile/tests/maestro/02-compra.yaml`.

## Matriz de cierre RC4 (2026-12-03)
| Flujo | Web | iOS simulador | iPhone físico | Android emulador | Android físico | Evidencia |
|---|---|---|---|---|---|---|
| Catálogo y búsqueda | PASS | PASS | BLOCKED | BLOCKED | NOT TESTED | Playwright 54/54; Maestro 02-compra (buscador) |
| Carrito y formulario | PASS | PASS | BLOCKED | BLOCKED | NOT TESTED | E2E real 5/5; Maestro |
| Turnstile de prueba | PASS | PASS | BLOCKED | BLOCKED | NOT TESTED | E2E; orden 000786 |
| Turnstile real (humano) | PASS (000596, 000740) | NOT TESTED | BLOCKED | BLOCKED | NOT TESTED | `TIENDA-TURNSTILE-PRUEBA-HUMANA.md` |
| Envío de orden e idempotencia | PASS | PASS | BLOCKED | BLOCKED | NOT TESTED | store-real 54; 000786 |
| Notificaciones creadas (admin + comprador) | PASS | PASS | BLOCKED | BLOCKED | NOT TESTED | Brevo 7/7; 000786 |
| Administración de órdenes | PASS | PASS (RC1) | BLOCKED | BLOCKED | NOT TESTED | E2E real; `TIENDA-VALIDACION-IOS.md` |
| Estados de notificación en el panel | PASS | NOT APPLICABLE | NOT APPLICABLE | NOT APPLICABLE | NOT APPLICABLE | La app no muestra estados de notificación |
| Exportaciones / configuración | PASS | NOT APPLICABLE | NOT APPLICABLE | NOT APPLICABLE | NOT APPLICABLE | DR-09, DR-11 |

iPhone físico: dispositivos listados pero no disponibles (desconectados/bloqueados). Android: sin espacio en disco (DR-31).

## RC5 (2026-12-03)
Sin cambios en la matriz: RC5 solo cambia la web de administración (orden aviso/recarga); la app no muestra ese aviso. Las pruebas
móviles pendientes no bloquean el lanzamiento web (DR-38).

## RC6 (2026-12-03) · alcance móvil decidido
| Función | Web | App |
|---|---|---|
| Vendedor en catálogo/detalle; carrito agrupado; operaciones al confirmar | Sí | Sí |
| Acciones por operación (pago, estado, entrega, cancelación) | Sí | Sí |
| Selector de vendedor en el artículo | Sí | Sí |
| Reembolsos, liquidaciones, conciliación, justificantes | Sí | No (enlace a la web) |
| Alta/edición de vendedores, permisos (DR-40), configuración, exportaciones | Sí | No |
La app no puede saltarse estas reglas: el backend las exige igual para cualquier cliente.

## RC7 (2026-12-03)
- La app usa `canAdmin` con la misma regla que el servidor: el superadministrador **no** obtiene las claves financieras (lógica pura
  en `mobile/src/lib/permisos-financieros.ts`, pruebas en `mobile/tests/permisos-financieros.test.ts`).
- La pantalla de roles de la app ya no muestra los módulos de la tienda (DR-40: solo la web). Las versiones publicadas antiguas
  siguen llamando a `admin_save_role_permissions` / `admin_save_user_overrides`, que en RC7 **conservan** las claves `store_*` y nunca
  aceptan claves financieras ni modifican plantillas.
- Sin compilación nativa, sin OTA, sin publicación (DR-41). Pendiente por separado: validación en iOS/Android/dispositivo.

## RC8 (2026-12-07) · administración móvil completa (RC8-03)
| Función | Web | App (código en la rama privada; sin OTA ni compilación) |
|---|---|---|
| Artículos, imágenes, variantes, inventario | Sí | Sí (pantalla de artículo, ya existente) |
| Categorías | Sí | Sí (pestaña Categorías; requiere `store_settings.params`) |
| Vendedores (alta, edición, activación) | Sí | Sí (pestaña Vendedores) |
| Pedidos, pagos, entregas, cancelaciones | Sí | Sí (pestaña Órdenes) |
| Reembolso total y declaración de ejecución | Sí | Sí (con foto como justificante) |
| Reembolso parcial por líneas | Sí | No: solo web (lo indica la app) |
| Liquidaciones: preparar, validar, devolver, reenviar, cobros, ajustes, cerrar, descartar | Sí | Sí (pestaña Finanzas; preparación de todas las operaciones del vendedor; elegir operaciones concretas, en la web) |
| Justificantes | Sí (PDF/imagen) | Sí (imagen de la galería) |
| Informes | Sí | Consulta (panel, aportes exigibles, saldos por vendedor) |
| Avisos (lista, reintento, reenvío con motivo) | Sí | Sí (pestaña Avisos) |
| WhatsApp manual al vendedor | Sí | Sí |
| Exportaciones Excel/PDF | Sí | **No (solo web, por decisión)** |
| Administración de permisos | Sí | **No (solo web, por decisión)** |

Las mismas RPC y reglas que la web (comprobación automática de nombres y parámetros contra la base RC8). Las versiones antiguas
publicadas de la app conservan las claves `store_*` de los roles al guardar (`admin_save_role_permissions` solo borra las no
`store_*`). Pendiente por separado: validación en dispositivo iOS/Android (requiere compilación, no autorizada).
