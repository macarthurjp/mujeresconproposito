# Acciones pendientes del propietario (ordenadas por prioridad y dependencia)

| # | Acción | Depende de | Notas |
|---|---|---|---|
| 1 | Volver al computador con Docker Desktop y Supabase CLI | — | Desbloquea 2, 3, 4 |
| 2 | Restaurar el trabajo: `git clone tienda-fase4a-r.bundle mcp -b feature/tienda-solidaria` y verificar SHA256 | 1 | Hay respaldo local del sandbox solo temporal |
| 3 | Ejecutar `supabase/scripts/volcado_estructural.sh` contra producción (solo estructura, lectura) y entregar el resultado revisado | 1 | Ver `TIENDA-VOLCADO-ESTRUCTURAL.md`; nunca datos |
| 4 | `REF_SQL=... FROM=... bash supabase/scripts/local_up.sh` y `python3 supabase/scripts/validar_todo.py --modo todo` | 1,3 | Primeras pruebas reales (Auth/PostgREST/Storage/Edge) |
| 5 | Decidir y ejecutar la reconciliación del baseline (estrategia A, DR-13) | 3,4 | Sin `migration repair` |
| 6 | Hacer el repositorio privado y confirmar el destino de push de `feature/tienda-solidaria` | — | Hoy es público; también cubre la migración de Pages → Cloudflare Pages (después de la tienda) |
| 7 | Validación contable del redondeo (DR-10) con tu contador | — | `TIENDA-RESUMEN-CONTABLE.md` |
| 8 | Crear Staging (proyecto Supabase aparte), Brevo y Turnstile de prueba | 4,5 | `TIENDA-STAGING-FASE4B.md` |
| 9 | Pruebas en iPhone y Android | 8 | `TIENDA-CHECKLIST-MOVIL.md` |
| 10 | Revisión final y decisión de producción | 1–9 | Hoy NO-GO |
