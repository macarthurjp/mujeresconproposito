# Informe de validación (todo) 2026-12-02T11:49:29+0100

| Paso | Entorno | Resultado | Superadas | Duración | Motivo |
|---|---|---|---|---|---|
| Lógica móvil (node --test) | unitaria | PASS | 24 | 0.5s |  |
| Componentes móviles (jest-expo) | componente | PASS | 8 | 1.8s |  |
| TypeScript móvil | estática | PASS | - | 7.1s |  |
| Lint móvil (0 errores) | estática | PASS | - | 1.2s |  |
| Edge Functions con servicios simulados (Deno) | simulada | PASS | 6 | 0.8s |  |
| Autopruebas del script de volcado estructural | sintética | PASS | 11 | 0.3s |  |
| Autopruebas de local_up.sh (guardas, con CLI simulada) | sintética | PASS | 7 | 1.0s |  |
| Autopruebas de comparar_esquemas y migraciones_aplicadas (esquemas sintéticos) | sintética (PostgreSQL nativo) | PASS | 12 | 2.5s |  |
| Base de datos de la tienda (store_audit) | emulada (PostgreSQL nativo) | PASS | 53 | 7.0s |  |
| RBAC (rbac_audit) sobre base emulada | emulada (PostgreSQL nativo) | PASS | 107 | 6.8s |  |
| Web Playwright (red simulada) | e2e con red simulada | PASS | 54 | 57.4s |  |
| Suite real local: Auth, PostgREST, Storage, Edge, cron | Supabase local real | BLOCKED | 0 | 0s | requiere Supabase local real |

BLOCKED y NOT_TESTED no cuentan como superadas.

---
# Informe de avance autónomo 4A-R
Fase 4A **NO completada**. Staging **NO-GO**. Producción **NO-GO**.
- Hecho: herramientas de volcado/local/reconciliación probadas con datos sintéticos; orquestador; Edge Deno (6); corrección de imágenes huérfanas; docs.
- Preparado, sin validar en real: Supabase local, suite real, volcado.
- Bloqueado: Docker registries (403), producción (sin credenciales), push (repo público), dispositivos, Brevo/Turnstile, contabilidad.
- Acciones del propietario: `TIENDA-ACCIONES-PENDIENTES-PROPIETARIO.md`.
