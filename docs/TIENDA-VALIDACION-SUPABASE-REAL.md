# Validación en Supabase LOCAL real — Fase 4A-FINAL (2026-12-02)

Entorno: Supabase CLI 2.118.0, Docker 29.9.3, **mismas versiones de servicio que producción** (postgres 17.6.1.127, gotrue v2.190.0,
postgrest v14.5, storage-api v1.60.10), edge-runtime v1.76.2, pg_cron 1.6.4, pg_net 0.20.3. Solo 127.0.0.1. Sin secretos reales:
Turnstile con la clave pública de pruebas que siempre rechaza, Brevo ficticio (no envía correos).

## Instalación limpia (escenario A) — `local_up.sh`
`supabase start --workdir ~/mcp930-local-validacion-2` aplicó por sí mismo: `00000000000000_baseline` (estructura real + extensiones +
políticas de storage) → `00000000000001_referencia` → las 5 migraciones de la tienda. Sin errores.

## Escenario B (actualización) — `tests/store/escenario_actualizacion.py`
Esquema de producción sin la tienda + datos sintéticos (30 miembros, eventos, destinatarios, fallbacks, objetos de storage, roles) →
5 migraciones: 18/18. Todas las filas previas idénticas (huella md5); catálogo de permisos: 23 previos intactos + 16 de la tienda;
restricciones validadas; esquema final idéntico a la instalación limpia. (PostgreSQL nativo + shim: el escenario A sí es real.)

## Resultados medidos en Supabase real
| Suite | Resultado |
|---|---|
| Suite real (`real_local_suite.py`): PostgREST, RLS, RPC, escalada, Storage, Edge Runtime, pg_cron, F-4AR-2 por API, anti-abuso | **30/30** (dos ejecuciones seguidas) |
| RBAC (`rbac_audit.py`) | **107/107** (tres ejecuciones seguidas, re-ejecutable) |
| Tienda (`store_audit.py`: órdenes, finanzas, fases 2-4A, reservas) | **53/53** |
| Orquestador `validar_todo --modo todo` (incluye lo anterior con la suite en 29) | 18 PASS, 0 FAIL, 0 BLOCKED, **673** superadas |

Evidencia de cron: tarea `tienda-expirar-reservas` única tras 3 ejecuciones del script; ejecución real `succeeded` en `cron.job_run_details`.
Evidencia de F-4AR-2: anon y authenticated reciben 401/403/404 al llamar `devocional_apply_pending`, `devocional_publish_due`,
`tienda_expirar_reservas`; ACL de `devocional_apply_pending` = solo service_role (igual que producción).

## No probado (honesto)
- Flujo completo por la **interfaz web/app** contra Supabase local: el sitio usa la URL de producción y la app requiere build nativa.
  Cubierto por partes: base de datos real (store_audit), API real (suite) e interfaz con red simulada (Playwright 54).
- Edge con Turnstile/Brevo reales; envío real de correos; dispositivos físicos; simulador (no se ejecutó la app).
- Límite de 10 imágenes, formatos y tamaños: los aplica la aplicación (el bucket de producción no tiene límites); probados en
  Playwright/jest, no contra Storage real.

Repetir: `BASELINE=~/MCP930-volcado/baseline-20261130100000.sql CORTE=20261130100000 WORK=~/mcp930-local-validacion-3 bash supabase/scripts/local_up.sh`
(WORK nuevo cada vez; detener con `supabase stop --workdir <WORK>`).
