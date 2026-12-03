# Tienda Solidaria · F-RC4-2: causa raíz, corrección y estabilidad (DR-34, 2026-12-03)

Escenario: E2E web real `tests/tienda-real.spec.js` (5 pruebas en serie) contra Supabase local real.
Entorno: **instancia desechable** `mcp930-regresion-rc4` (baseline real + 7 migraciones); Staging no se usó ni se vació.
Sin correos reales (clave Brevo ficticia), Turnstile con la clave de prueba oficial (simulada en el navegador), sin MatMax.

## 1. Evidencia original (RC4)
2 fallos de 9 ejecuciones (2026-12-03, Staging/desechable), ambos en la **primera ejecución tras reiniciar Edge**: prueba 4
«administración: confirmar pago…» agotó los 30 s; la 5 no llegó a ejecutarse. El detalle se perdió (filtro de salida). Ninguna
orden duplicada ni efecto secundario: el pago sí se había confirmado.

## 2. Reproducción y causas (no era «un timeout»)
| # | Causa | Categoría | Evidencia | ¿Afecta al producto? |
|---|---|---|---|---|
| **a** | Tras una acción sobre una orden (y en artículos, reintento de avisos y liquidación), el aviso «Orden actualizada» salía **antes** de recargar la lista; mientras la recarga seguía, la protección de doble clic de `run()` **descartaba en silencio** cualquier clic (p. ej. «Ver detalle»): no se abría nada | **A + B** (producto, carrera interfaz/recarga) · E | Ciclo 6 de 6 en frío reproduce el síntoma exacto («waiting for Marcar en proceso»), captura: orden «Pagado» y sin diálogo. **Determinista**: prueba simulada con recarga retrasada 1,5 s → **5/5 fallan** en RC4; E2E real con `E2E_RETRASO_LISTA_MS=2500` → **3/3 fallan** en RC4 | **Sí** (baja): un clic de la administradora justo tras el aviso no hacía nada |
| **b** | La prueba se sincronizaba con el **texto del aviso**, que puede seguir visible de la acción anterior, y con la base (que cambia antes de que la lista se recargue) | **E** (sincronización Playwright) | Campaña 1 (con la corrección a): ciclos 18 y 20 fallan en «Marcar entregada» (3.ª acción) | No |
| **c** | Cada ejecución dejaba un artículo con imagen; la lista de administración carga todas las miniaturas (Chromium: 6 conexiones por host). Una ralentización puntual de Docker (Kong sin actividad 08:46:50-08:47:00, primeras respuestas de Storage 3-7 s, *checkpoint* de Postgres) encoló la subida de la imagen 13,8 s y agotó los 30 s de la prueba 2 | **G** (datos no aislados) + **D/H** (infraestructura local) | Campaña 1, ciclo 13: traza con 18 miniaturas a 18-24 s; registros de Storage y Kong; en reposo 20 miniaturas concurrentes ≤ 0,25 s | No (producción usa CDN/HTTP2) |
| **d** | Los teléfonos de la prueba de concurrencia se derivaban de `RUN` cambiando letras por «1»: casi siempre `+1 809 70i 1111`. Tras 5 órdenes/hora el **límite anti-abuso real** (correcto) las rechazaba | **G** + **F** | Campaña 2, ciclo 19: 1 orden en vez de 3; consulta: los 8 teléfonos con 5 órdenes en la última hora | No: el producto se comportó como debe |

Causa raíz de los fallos originales de RC4: **a** (el síntoma y el paso coinciden exactamente y se reproduce de forma determinista).
b, c y d son defectos de la prueba descubiertos durante la campaña; se corrigen igual (DR-34: no repetir hasta que pase).

## 3. Correcciones
| Causa | Corrección | Archivo |
|---|---|---|
| a | El aviso de éxito se muestra **después** de recargar (4 acciones) | `assets/js/tienda-admin.js` (RC5) |
| a | Prueba de regresión con recarga retrasada | `tests/tienda-admin.spec.js` |
| b | Tras cada acción se espera a que la **tarjeta de la orden muestre el nuevo estado** (Pagado / En proceso / Completada / Entregada) | `tests/tienda-real.spec.js` |
| c | `afterAll` borra solo las imágenes (Storage + filas) de los artículos de **su** ejecución; artículos y órdenes se conservan | `tests/tienda-real.spec.js` |
| d | Teléfonos de concurrencia únicos por ejecución y comprador (dígitos de `Date.now()`) | `tests/tienda-real.spec.js` |
| — | Inyección de fallos opcional `E2E_RETRASO_LISTA_MS` (desactivada por defecto) | `tests/tienda-real.spec.js` |

Sin aumentar tiempos de espera, sin pausas fijas, sin reintentos, sin quitar aserciones ni relajar seguridad.

## 4. Todas las ejecuciones (ninguna omitida)
| Serie | Código | Ejecuciones | Frío | Pasan | Fallan | Fallos |
|---|---|---|---|---|---|---|
| Histórico RC4 | RC4 | 9 | — | 7 | 2 | a |
| Reproducción previa | RC4 | 6 | 6 | 5 | 1 | a |
| Determinista simulada | RC4 / corregido | 5 / 5 | — | 0 / 5 | 5 / 0 | a |
| Inyección 2,5 s (E2E real) | RC4 / corregido | 3 / 3 | — | 0 / 3 | 3 / 0 | a |
| Campaña 1 (solo corrección a) | corregido parcial | 20 | 6 | 17 | 3 | b, b, c |
| Verificación limpieza | parcial | 1 | 1 | 1 | 0 | — |
| Campaña 2 (a + b + c) | corregido parcial | 20 | 6 | 19 | 1 | d |
| **Campaña 3 (a + b + c + d)** | **RC5 + pruebas finales** | **20** | **6** | **20** | **0** | — |
| Staging aislado (DR-35) | RC5 | 1 | 1 | 1 | 0 | — |
E2E reales en total: **83** (+10 simuladas). Integridad tras 270 órdenes sintéticas: 0 claves de idempotencia duplicadas, 0 sobreventa
(`reservada ≤ cantidad`), 0 totales distintos de la suma de líneas; 0 respuestas 5xx en Kong; imágenes sin crecer (5).

## 5. Estado
**F-RC4-2: CERRADO** con causa raíz demostrada (a), corrección en producto (RC5) y en pruebas (b, c, d), reproducción determinista
antes/después y campaña final 20/20 con 6 arranques en frío. Riesgo residual: ralentizaciones puntuales del Docker local pueden
alargar las pruebas (c mitigada al no acumular datos); 20 pasadas no demuestran ausencia absoluta de fallos.
Evidencia: `~/MCP930-respaldos-tienda/20261203-101810-rc5/estabilidad/` (registros por ejecución, trazas de los fallos).
