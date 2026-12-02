# Informe de validación (todo) 2026-12-02T20:59:45+0100

| Paso | Entorno | Resultado | Superadas | Duración | Motivo |
|---|---|---|---|---|---|
| Lógica móvil (node --test) | unitaria | PASS | 24 | 0.3s |  |
| Componentes móviles (jest-expo) | componente | PASS | 8 | 3.1s |  |
| TypeScript móvil | estática | PASS | - | 3.3s |  |
| Lint móvil (0 errores) | estática | PASS | - | 1.3s |  |
| Edge Functions con servicios simulados (Deno) | simulada | PASS | 6 | 0.8s |  |
| Autopruebas del script de volcado estructural | sintética | PASS | 18 | 2.9s |  |
| Autopruebas de local_up.sh (guardas, con CLI simulada) | sintética | PASS | 13 | 3.1s |  |
| Autopruebas de comparar_esquemas y migraciones_aplicadas (esquemas sintéticos) | sintética (PostgreSQL nativo) | PASS | 12 | 1.8s |  |
| Autopruebas de preparar_baseline (privilegios por defecto F-4AR-2, storage, guardas) | sintética (PostgreSQL nativo) | PASS | 10 | 0.7s |  |
| Base de datos de la tienda (store_audit) | emulada (PostgreSQL nativo) | PASS | 53 | 4.1s |  |
| RBAC (rbac_audit) sobre base emulada | emulada (PostgreSQL nativo) | PASS | 107 | 3.8s |  |
| Tienda (store_audit) sobre el baseline REAL de producción | PostgreSQL nativo + estructura real de producción | PASS | 53 | 4.7s |  |
| RBAC (rbac_audit) sobre el baseline REAL de producción | PostgreSQL nativo + estructura real de producción | PASS | 107 | 3.5s |  |
| Web Playwright (red simulada) | e2e con red simulada | PASS | 54 | 44.9s |  |
| Suite real local: Auth, PostgREST, Storage, Edge, cron | Supabase local real | BLOCKED | 0 | 0s | requiere Supabase local real |

BLOCKED y NOT_TESTED no cuentan como superadas.

---
# Informe de avance autónomo 4A-R (2026-12-02, en el computador del propietario)
Fase 4A **NO completada** (falta Supabase local real). Staging **NO-GO**. Producción **NO-GO**.

**Completado (con evidencia real)**
- Volcado estructural de producción (DR-14, lectura, fuera del repo, APTO) y reconciliación real del baseline (DR-13): `TIENDA-RECONCILIACION-BASELINE.md`.
- Estrategia A: baseline real + `seed_referencia.sql` + 5 migraciones de la tienda instalan limpio; store 53/53 y RBAC 107/107 sobre la estructura de producción.
- 6 defectos reales corregidos, cada uno con prueba: F-4AR-1b (psql borraba el volcado), F-4AR-2 (privilegios a anon al cargar el baseline),
  F-4AR-3 (falso positivo de datos borraba el volcado), F-4AR-4 (faltaban datos de referencia y políticas de storage), F-4AR-5 (diseño de
  `local_up.sh`), y portabilidad (reload.sh, dependencias web en /tmp, columna identity en rbac_audit, conteo de node ≥ 23).
- Respaldo: `~/MCP930-respaldos-tienda/` (bundle verificado + SHA256).

**Preparado, sin validar en real**: Supabase local con la copia aislada (`local_up.sh`, 13 pruebas simuladas); suite real (Auth, PostgREST, Storage, Edge, cron).

**Bloqueado**: Supabase local real (≈1 GB de disco libre), push (repo público), Staging, dispositivos, Brevo/Turnstile reales, validación contable.

**Comparación con las 250 pruebas anteriores**: aquellas eran emuladas/sintéticas. Ahora 465 superadas, de las cuales 160 sobre la
estructura real de producción (nuevo modo `baseline`); la suite de Supabase real sigue en 0 (BLOCKED) y no se cuenta.

Requisito para `validar_todo` en macOS: un PostgreSQL local accesible por `psql -d postgres` (p. ej. `brew services start postgresql@17`, o
`PGHOST/PGPORT` hacia un clúster temporal). Sin él, los pasos de base de datos quedan BLOCKED, no PASS.
