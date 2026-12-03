# Tienda Solidaria · Plan de rollback

**No ejecutado en producción.** Probado solo sobre datos sintéticos (PostgreSQL 17 local + shim, baseline real de producción).
Decide el propietario. Requisito previo siempre: respaldo según `TIENDA-PLAN-RESPALDO-PRODUCCION.md`.

## 1. Niveles (del menos al más invasivo)
| Nivel | Cuándo | Acción | Efecto en datos | Reversible |
|---|---|---|---|---|
| R0 · Cerrar la tienda | Cualquier problema funcional | Web «Parámetros» → tienda **inactiva** (`tienda_config.activa = false`) | Ninguno; no se aceptan órdenes nuevas | Sí, al instante |
| R1 · Ocultar la entrada | Problema en una plataforma | Web: retirar el enlace; app: OTA que oculte la tarjeta «Tienda Solidaria» | Ninguno | Sí |
| R2 · Retirar Edge Functions | Fallo en `submit-store-order`/`send-store-notifications` | Volver a desplegar la versión anterior o borrar esas funciones | Ninguno | Sí |
| R3 · Revertir las 2 últimas migraciones | Fallo ligado a imágenes locales o permisos de columnas | `supabase/rollbacks/20261204110000…down.sql`, luego `20261204100000…down.sql` | Ninguno | Sí (re-aplicar) |
| R4 · Rollback completo | La tienda debe desaparecer | `supabase/rollbacks/tienda_solidaria_completa.down.sql` | **Borra** artículos, órdenes, liquidaciones y auditoría de la tienda | Solo desde el respaldo |

## 2. Rollback completo (R4) — procedimiento
1. R0 (cerrar la tienda) y esperar a que no haya órdenes en curso.
2. Respaldo completo + exportación de órdenes y liquidaciones (Excel/PDF desde «Aportes y reportes») para contabilidad.
3. En el editor SQL del panel de Supabase (la CLI devuelve 403 en este proyecto):
   ```
   set tienda.rollback_con_datos = 'si';     -- solo si hay órdenes y el respaldo está verificado
   -- pegar el contenido de supabase/rollbacks/tienda_solidaria_completa.down.sql
   ```
4. Historial de migraciones: decidir con el propietario si se eliminan las 7 versiones de `supabase_migrations.schema_migrations`
   (sin `migration repair` desde la CLI, DR-13). Si se conservan, una futura re-instalación usa nuevas versiones.
5. Storage: las imágenes de `mcp930-images/tienda/` **no** se borran (decisión aparte).
6. Desplegar web/app sin la tienda (R1) y retirar las Edge Functions (R2).

## 3. Qué hace el script R4 (verificado)
- Guarda: aborta si existen órdenes y la sesión no lo confirma explícitamente.
- Desprograma solo la tarea `tienda-expirar-reservas` de pg_cron (si existe); ninguna otra tarea.
- Restaura las restricciones originales de `notification_recipients.form` (`contact`, `join`) y `form_verification_fallbacks.action`
  (`join`, `contact`), borrando antes las filas `store`/`store-order`.
- Borra las 2 políticas de Storage y la de destinatarios de la tienda, los 16 permisos `store_*` (con sus asignaciones, en cascada),
  todas las tablas y funciones `tienda_*` y la secuencia `tienda_orden_seq`.
- No toca otras tablas, roles ni datos de la app.

## 4. Evidencia de la prueba (2026-12-02)
| # | Prueba | Resultado |
|---|---|---|
| 1 | Base con baseline + 7 migraciones + datos sintéticos (artículo, variante, orden de 2 124,00, destinatario `store`, rol con permiso `store_orders.view`) | OK |
| 2 | R4 **sin** confirmación con una orden existente | Aborta; la orden sigue intacta |
| 3 | R4 con `tienda.rollback_con_datos = 'si'` | OK |
| 4 | Objetos `tienda*` / funciones / permisos `store_*` tras R4 | 0 / 0 / 0; el rol no tienda se conserva (sin el permiso) |
| 5 | `comparar_esquemas.py` contra una base con **solo** el baseline (sin tienda) | **Idéntico**: tablas 37, columnas 258, funciones 49, triggers 19, índices 62, restricciones 69, RLS 48, Storage 4, permisos 609+149, extensiones 5 — 0 diferencias |
| 6 | Re-aplicar las 7 migraciones tras R4 | 7/7 OK |
| 7 | R3: rollbacks individuales en orden inverso | 2/2 OK |
| 8 | Segundo R4 sobre base vacía (idempotencia del procedimiento) | OK, esquema idéntico de nuevo |
| 9 | Re-aplicar 7 migraciones + programar la tarea cron `tienda-expirar-reservas` + R4 | Tarea 1 → 0; esquema idéntico (13 categorías, 0 diferencias) |

Registro completo: `~/MCP930-respaldos-tienda/<fecha>-final/rollback-prueba.txt`.

## 5. Límites
- Probado en PostgreSQL nativo con el shim de Supabase y el baseline real (estructura de producción). No probado en Supabase real con
  datos reales; los datos de producción nunca se usaron.
- El tiempo de ejecución con datos reales es despreciable para el volumen esperado (cientos de órdenes).

## Re-prueba RC4 (2026-12-03)
En instancia desechable con 27 órdenes sintéticas: la guarda bloquea sin autorización; con `tienda.rollback_con_datos='si'` deja 0
tablas/funciones/permisos/cron de la tienda y restaura las restricciones; re-aplicación de migraciones OK y suites real-local 4/4 (214).
Hash del rollback completo sin cambios (`434a82e7c123d306`).

## Política de recuperación (DR-36, 2026-12-03)
1. **Historial de migraciones íntegro**: no se editan migraciones ya aplicadas, no se borran versiones de `schema_migrations` ni se usa
   `migration repair` para ocultar errores.
2. **Primero hacia delante**: un error se corrige con una **migración correctiva incremental** nueva, probada antes en una instancia
   desechable (baseline real + migraciones).
3. **Datos reales preservados**: órdenes, pagos, aportes y auditoría nunca se borran para «volver atrás».
4. **Rollback destructivo** (`tienda_solidaria_completa.down.sql`) solo con: autorización específica y por escrito, respaldo de
   producción verificado (restaurado en prueba) y confirmación de que no hay datos de tienda que conservar (la guarda lo bloquea si
   hay datos salvo `tienda.rollback_con_datos='si'`). Aun así, las versiones quedan en el historial.
5. Para retirar la tienda **sin** perder datos basta con `tienda_config.activa = false` (la web y la app muestran «tienda cerrada»).
Esta fase no cambia migraciones: la evidencia de rollback vigente es la de RC4 (`910f324`, instancia desechable, 2026-12-03).

## RC6 — estrategia de recuperación (§35, 2026-12-03)
Se distinguen tres vías. **Nunca** hay un rollback destructivo automático sobre datos financieros reales: las operaciones creadas
bajo RC6 se conservan siempre.

| Vía | Cuándo | Cómo | Pierde datos |
|---|---|---|---|
| 1. Corrección incremental (preferente, DR-36) | Defecto en RC6 con datos ya creados | Nueva migración incremental (ejemplo real: `20261205130000_tienda_rc6_reporte_volatil.sql`) + código corregido | No |
| 2. Rollback de código | Defecto solo de interfaz | Volver a servir la web/app anterior; la base RC6 sigue siendo compatible con los pedidos RC5 | No |
| 3. Recuperación de base de datos | Fallo grave con la base inconsistente | Restaurar el **respaldo previo a RC6** (`pg_dump -Fc`) y reaplicar después las migraciones corregidas | Lo creado después del respaldo: exige reconstrucción manual y auditada desde la auditoría y los justificantes |
| (Esquema RC6 → RC5) | Solo si RC6 se aplicó y **no** hay ningún dato propio de RC6 | `supabase/rollbacks/tienda_rc6.down.sql` (generado por `generar_rollback_rc6.py`); se niega a ejecutarse si existe cualquier operación, reembolso, ajuste, liquidación, conciliación o justificante de RC6 | No (lo comprueba antes) |

### Verificación en Supabase Docker desechable — `supabase/scripts/recuperacion_rc6_docker.sh` → 17/17 PASS
Trabaja solo en bases temporales propias (`rc6_rec_*`) del servidor desechable (127.0.0.1:56322).
- **Actualización RC5 → RC6** desde el respaldo previo: 4 migraciones; pedidos, totales y aportes idénticos (2 | 5.310,00 | 900,00);
  una operación «legado» por pedido; total del pedido = suma de sus operaciones.
- **Fallo controlado**: la primera migración RC6 con un error inyectado al final se aborta entera (ningún objeto a medias), los datos
  RC5 siguen intactos y la **reaplicación** posterior es limpia.
- **Respaldo y restauración** de la base RC6 en uso (después de la campaña E2E): 165 operaciones, 27 reembolsos, 27 ajustes,
  100 liquidaciones (28.700,00 confirmados), 100 conciliaciones, 125 justificantes y 1.521 registros de auditoría, idénticos tras restaurar.
- **Rollback con datos RC6**: se NIEGA y no toca nada. **Sin datos RC6** (solo legado): devuelve el esquema a RC5 y conserva los datos.
- **Restauración de código**: la auditoría de la tienda del commit RC5 (`2608169`) pasa **54/54** contra la base devuelta a RC5.

Defecto hallado al probarlo en Supabase real (no aparecía en PostgreSQL emulado): Storage bloquea `delete from storage.buckets`
(`storage.protect_delete`). El rollback activa `storage.allow_delete_query` solo en su transacción y solo para el bucket vacío.

Respaldo previo a RC6 de la instancia desechable y respaldo de la base RC6 en uso: `~/mcp930-regresion-rc4b/informe/rc6/`
(fuera del repositorio; datos sintéticos).

## RC7 (2026-12-03)
- **Rollback de esquema RC7 → RC6:** `supabase/rollbacks/tienda_rc7.down.sql`, GENERADO por `supabase/scripts/generar_rollback_rc7.py`
  (funciones restauradas con su definición literal anterior; `--comprobar` en la regresión). **Se niega** si existe cualquier dato
  propio de RC7 (autorizaciones, solicitudes, regularizaciones, liquidaciones validadas/devueltas/parciales, cobros validados o
  rechazados, avisos a vendedores, roles desde plantillas). En ese caso no hay rollback destructivo: se corrige hacia delante con una
  migración incremental o se restaura el respaldo previo a RC7.
- **El historial de permisos se conserva** incluso al aplicar el rollback (es auditoría).
- **Límite:** las claves financieras que RC7 retiró de los roles no se reponen solas (constan en el historial); tras un rollback se
  reasignan a mano con autorización del propietario.
- **Verificación (§38):** `PREVIO=<respaldo RC6 con datos> bash supabase/scripts/recuperacion_rc7_docker.sh` — 23/23 (actualización
  con datos, fallo controlado y reaplicación, respaldo y restauración de la base RC7 en uso, rollback negado/aplicado, auditoría de
  RC6 66/66 sobre el esquema devuelto).

## RC8 (2026-12-07)
- **Rollback de esquema RC8 → RC7:** `supabase/rollbacks/tienda_rc8.down.sql`, GENERADO por `supabase/scripts/generar_rollback_rc8.py`
  (11 funciones sustituidas y 11 funciones de RC7 eliminadas restauradas con su texto literal; guardas y plantillas de RC7
  restauradas; `--comprobar` en la regresión, paso «rollback-rc8»).
- **Se niega** si existe cualquier dato que RC7 no puede representar: ajustes «crédito aplicado», claves financieras en roles o
  excepciones, o moneda distinta de DOP. En ese caso no hay rollback destructivo: se corrige hacia delante o se restaura el
  respaldo previo a RC8.
- **Límites:** las autorizaciones de RC7 convertidas por RC8 quedan revocadas (constan en el historial) y las solicitudes canceladas
  no se reabren. El historial de permisos se conserva.
- **Verificación:** `PREVIO=<respaldo RC7 con datos> LIMPIA=<instalación limpia RC7> bash supabase/scripts/recuperacion_rc8_docker.sh`
  (resultados en `TIENDA-RC8-INFORME-FINAL.md` §7).
