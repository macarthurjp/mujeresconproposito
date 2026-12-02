# Cierre definitivo de la Fase 4A (DR-22) — 2026-12-02

| Criterio | Evidencia | Estado |
|---|---|---|
| Instalación limpia (Supabase real) | `local_up.sh` con baseline + referencia + **7** migraciones de la tienda | PASS |
| Actualización (Supabase real) | instancia `SOLO_BASELINE=1` + datos sintéticos + migraciones: `escenario_actualizacion.py` con `DB_B_URL` **20/20**; después suite real 30/30 y RBAC 107/107 sobre la base actualizada | PASS |
| Flujo web real (UI → Supabase local real) | `tests/tienda-real.spec.js` **4/4** (3 ejecuciones seguidas): login real, artículo con imagen en Storage, publicación, catálogo, carrito, orden por Edge real con reserva, PDF, pago, en proceso → completada → entregada, exportaciones Excel/PDF reales, liquidación del aporte, auditoría | PASS |
| Auth / RBAC / PostgREST / Storage / Edge / cron | suite real 33/33, RBAC 107/107, tienda 54/54 sobre instalación limpia | PASS |
| Regresión | `validar_todo --modo todo`: **18 PASS, 0 FAIL, 0 BLOCKED, 689** | PASS |
| Defectos críticos abiertos | ninguno | — |

## Defectos encontrados al probar contra Supabase real (corregidos con prueba)
| ID | Severidad | Defecto | Corrección |
|---|---|---|---|
| F-4F-2 | **Alta** | La lista de órdenes de la administración fallaba en Supabase real («permission denied»): la migración de reservas añadió `reserva_vence_at`/`expirada_at` sin permiso de columna | Migración `20261204110000` (grant de SOLO esas columnas); prueba P4A-3 (falla antes, pasa después) |
| F-4F-1 | Media | En Supabase local no se podía guardar ninguna imagen de artículo (la restricción exigía `https://`; local sirve `http://127.0.0.1`) | Migración `20261204100000` (http solo loopback); 3 pruebas en la suite real |
| F-4F-3 | Media | `reload.sh` solo cargaba migraciones `2026120[23]*`: ignoraba en silencio cualquier migración posterior | Carga todas desde la tienda |
| F-4F-4 | Baja | Con las claves de prueba de Turnstile (hostname `example.com`) el flujo local era imposible | Lista de hostnames de prueba **solo en Supabase local** (`TURNSTILE_TEST_HOSTNAMES`), ignorada en `*.supabase.co`; 9 pruebas Deno |
| Herramientas | Baja | `comparar_esquemas` contaba funciones de extensiones; RBAC dependía de bases vacías (conteos fijos) | Corregido |

## Reconciliaciones pedidas
- **Conteo:** 673 (antes) → **689** medido en una ejecución: +1 anti-abuso, +3 URLs de imagen (suite real 29→33), +1 P4A-3 en cada auditoría
  de tienda (×3 entornos: 53→54), +9 Deno (Turnstile) = 673+4+3+9 = 689. No es 674 porque se añadieron pruebas en esta fase.
- **Docker «4 imágenes eliminadas» vs «0 eliminadas»:** las 4 imágenes (postgres 15.8, storage-api v1.80.2 y v1.94.2, gotrue v2.198) se
  borraron en la limpieza del 2 dic **antes** de crear el inventario inicial de la Fase 4A-FINAL (`inventario-20261202-210519.txt`); la
  comparación «0 eliminadas» es respecto a ese inventario. Ninguna pertenecía a un contenedor (ni detenido). No se repitió ninguna limpieza.
