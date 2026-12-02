# Acciones pendientes del propietario (actualizado 2026-12-02, fin de 4A-R)

Ordenadas por prioridad y dependencia. Hechas en esta sesión: restaurar el bundle (hecho por ti), volcado estructural (DR-14) y
reconciliación del baseline en local (DR-13). Detalle: `TIENDA-RECONCILIACION-BASELINE.md`.

| # | Acción | Depende de | Desbloquea | Cómo |
|---|---|---|---|---|
| 1 | **Liberar ≥ 10 GB de disco** (hoy ≈1 GB libre) | — | 2 | Docker tiene ≈11 GB en imágenes sin uso: `docker image prune -a` (se vuelven a descargar si hacen falta; afecta también a otros proyectos). **No** borres volúmenes de Docker (datos de otros proyectos locales) ni `MatMaxBackups*`. |
| 2 | **Supabase local real** | 1 | 4, 7 | `BASELINE=~/MCP930-volcado/baseline-20261130100000.sql CORTE=20261130100000 bash supabase/scripts/local_up.sh` (crea `~/mcp930-local-validacion`, puertos 5432x; no toca el otro Supabase local en 5652x). Entrégame `~/mcp930-local-validacion/informe/`. |
| 3 | **Hacer privado el repositorio** y confirmar el destino del push | — | push de `feature/tienda-solidaria` (DR-15); versionar el baseline | GitHub → Settings → General → Danger Zone → Change visibility. Hoy es **público**: hay 4 commits locales sin subir (`b72fb97`, `32cd9d7` y siguientes). |
| 4 | Decidir sobre la tabla `user_roles_role_backup_20260904` de producción | — | limpieza de seguridad | Contiene correos y roles antiguos; no accesible por la API (RLS sin políticas). Propuesta: respaldarla y eliminarla. **No se ha tocado.** |
| 5 | Confirmar en el panel que el bucket `mcp930-images` es **público** | — | seed definitivo | Se dedujo del código (`getPublicUrl`); `seed_referencia.sql` lo crea así para instalaciones nuevas. |
| 6 | Validación contable del redondeo (DR-10) | — | GO producción | Con tu contador: `TIENDA-RESUMEN-CONTABLE.md`. |
| 7 | Crear Staging (proyecto aparte), Brevo y Turnstile de prueba | 2, 3 | 8 | `TIENDA-STAGING-FASE4B.md` (§7: baseline preparado + referencia + migraciones de la tienda). Posible coste: decisión tuya. |
| 8 | Pruebas en iPhone y Android | 7 | GO producción | `TIENDA-CHECKLIST-MOVIL.md` |
| 9 | Revisión final y decisión de producción | 1–8 | — | Hoy **NO-GO** |

Notas:
- Los volcados de producción viven en `~/MCP930-volcado/` (no se versionan). Si vuelves a volcar, usa una carpeta nueva y `preparar_baseline.py`.
- Respaldos del trabajo: `~/MCP930-respaldos-tienda/` (bundles verificados con SHA256). No los borres.
