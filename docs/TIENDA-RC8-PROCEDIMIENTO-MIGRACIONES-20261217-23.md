# RC8 · Procedimiento para aplicar las 7 migraciones pendientes (20261217 → 20261223)

> **Estado (2026-12-11): PREPARADO Y VALIDADO EN UNA COPIA AISLADA. NO APLICADO A RC8.** Requiere la autorización específica del propietario.
> RC8 (`supabase_db_mcp930-mcp930-rc8`, BD 127.0.0.1:58322) sigue en `20261216100000` (26 migraciones registradas).

## 1. Inventario y orden (obligatorio, en este orden y todas juntas)

| # | Versión | Qué cambia | Objetos | Prueba que la cubre |
|---|---|---|---|---|
| 1 | `20261217100000_tienda_aviso_pedido_importe` | Aviso «Nuevo pedido» con el importe y la moneda persistidos | 2 funciones; disparador `tienda_eventos_operacion_nueva` pasa a *constraint trigger* diferido | M4-01 |
| 2 | `20261218100000_tienda_aviso_porcentaje` | Porcentaje «18 %» (nunca «18. %») en avisos de aporte | `tienda_pct_texto` (nueva), `tienda_acuerdo_guardar`, `tienda_articulo_aporte_fijar` | M5-02 |
| 3 | `20261219100000_tienda_permisos_etiquetas` | Etiquetas visibles «colaboradores» (3 filas de `admin_permission_catalog`) | Solo `UPDATE` de `label`; las claves no cambian | M6-01 |
| 4 | `20261220100000_tienda_cola_avisos_colaborador` | La colaboradora con acceso activo puede pedir el procesamiento de la cola | `tienda_puede_procesar_notificaciones` | M6-02 |
| 5 | `20261221100000_tienda_reembolso_colaborador` | REE-2/REE-3: reembolso registrado por la colaboradora; el aporte ya pagado se descuenta de la siguiente liquidación | `tienda_portal_pedidos`, `tienda_reembolsar_nucleo` (nueva), `tienda_reembolsar`, `tienda_portal_reembolsar` (nueva), `tienda_liquidacion_preparar` | M7-01, M7-02 |
| 6 | `20261222100000_tienda_reporte_ajustes_completo` | Informe «Ajustes por colaborador» con créditos por exceso cobrado y «Sin colaborador» | `tienda_reporte` | RC7-C02 |
| 7 | `20261223100000_tienda_avisos_reembolso_descarte` | Avisos de reembolso con el importe real; aviso de liquidación descartada | 5 funciones; disparador `tienda_eventos_reembolso` pasa a *constraint trigger* diferido | M8-01 |

**Dependencias**
- Todas dependen de `20261216100000` (última de RC8) y de la cadena RC6/RC7/RC8.1 ya aplicada.
- La 5 usa `tienda_pct_texto` (la 2). La 7 reutiliza el modelo de avisos de la 1.
- La 7 necesita la plantilla `supabase/functions/send-store-notifications/plantillas.ts` del mismo commit, y la 4 la cola de `cola-vendedores.ts`. RC8 no sirve funciones Edge, así que eso solo cuenta al desplegar Demo o producción.
- **No hay cambios de estructura de tablas ni de datos de negocio.** El único dato que se toca son 3 etiquetas de permisos (un texto visible).

## 2. Respaldo previo (obligatorio)

```bash
TS=$(date +%Y%m%d-%H%M); R=~/MCP930-respaldos-tienda/$TS-rc8-antes-migraciones; mkdir -p "$R" && chmod 700 "$R"
docker exec supabase_db_mcp930-mcp930-rc8 pg_dump -U postgres -d postgres -Fc > "$R/rc8.dump"
docker exec supabase_db_mcp930-mcp930-rc8 psql -U postgres -Atc "select version from supabase_migrations.schema_migrations order by 1" > "$R/migraciones-antes.txt"
docker exec supabase_db_mcp930-mcp930-rc8 pg_dump -U postgres -d postgres --schema-only > "$R/esquema-antes.sql"
( cd "$R" && shasum -a 256 * > SHA256SUMS.txt )
```

Comprobaciones de integridad previas (se guardan para compararlas después):

```sql
select (select count(*) from tienda_ordenes), (select count(*) from tienda_articulos), (select count(*) from tienda_vendedores),
       (select count(*) from auth.users), (select count(*) from user_roles), (select count(*) from admin_permission_catalog),
       (select md5(string_agg(md5(row(o.*)::text), '' order by id)) from tienda_ordenes o);
```

## 3. Aplicación (una transacción por migración; se detiene en el primer error)

```bash
cd ~/Developer/MCP930
for f in supabase/migrations/2026121[7-9]*.sql supabase/migrations/2026122[0-3]*.sql; do
  v=$(basename "$f" | cut -c1-14); n=$(basename "$f" .sql | cut -c16-)
  docker exec -i supabase_db_mcp930-mcp930-rc8 psql -U postgres -d postgres -v ON_ERROR_STOP=1 --single-transaction -q -f /dev/stdin < "$f" || { echo "FALLÓ $v"; break; }
  docker exec supabase_db_mcp930-mcp930-rc8 psql -U postgres -d postgres -qAtc \
    "insert into supabase_migrations.schema_migrations(version,name) values ('$v','$n')"
  echo "OK $v"
done
```

No usar `supabase db push` ni `supabase link` (podrían apuntar a un proyecto remoto).

## 4. Comprobaciones posteriores

1. `select count(*), max(version) from supabase_migrations.schema_migrations` → **33 | 20261223100000**.
2. La consulta de integridad del §2 devuelve **exactamente** los mismos valores (incluido el md5 de las órdenes).
3. `select count(*) from admin_permission_catalog c where c::text ilike '%vendedor%'` → **0**.
4. Diferencia de esquema (`pg_dump --schema-only` antes/después): solo las funciones y los 2 disparadores de la tabla del §1.
5. Pruebas SQL (escriben datos): **nunca sobre RC8**. Se ejecutan sobre una copia desechable de RC8 ya migrada (§6).

## 5. Recuperación

- Si falla una migración, su transacción se deshace sola y el bucle se detiene: las anteriores quedan aplicadas y registradas. Se puede corregir y reanudar desde la que falló (todas son `create or replace` o `drop … if exists` + `create`, así que se pueden reaplicar).
- Volver al estado anterior por completo: restaurar `rc8.dump` del §2 (como `supabase_admin`, base vacía con propietario `postgres`) y comprobar que `migraciones-antes.txt` y la consulta de integridad coinciden.

## 6. Validación realizada (2026-12-11), copia aislada, sin tocar RC8

- Volcado de solo lectura de RC8 (`pg_dump -Fc`, 2.6 MB, SHA-256 `9f4e0b9f…cc88`), restaurado como base desechable `tmp_rc8_copia`, con propietario `postgres` como en RC8, en el servidor **Demo** (mismo PostgreSQL 17.6).
- Restauración: 19 avisos, todos de `pg_cron`, que solo puede existir en la base `postgres` del servidor. Es una limitación de la copia, no de RC8.
- Las 7 migraciones se aplicaron en orden: **7/7 sin errores**.
- Integridad: 154 órdenes, 200 artículos, 285 colaboradores, 994 usuarios, 994 roles, 49 permisos y md5 de órdenes `5fe0eae3…458a`, **idénticos** antes y después (y a RC8).
- Migraciones registradas: 33, última `20261223100000`. Etiquetas con «vendedor»: 0.
- Diferencia de esquema: solo las funciones y los disparadores previstos.
- Harness de la tienda sobre la copia migrada: **113/113 PASS, 0 omitidas**. Incluye las 21 pruebas financieras y RBAC que necesitan el esquema central real.
- RBAC central (`build_full.sh` en otra base desechable): **107/107 PASS**.
- Las bases desechables (`tmp_rc8_copia`, `tmp_cierre_harness`, `tmp_cierre_rbac`) se eliminaron al terminar. RC8 sigue en `20261216100000`.

## 7. Riesgos

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Aplicar fuera de orden o solo algunas | Funciones que llaman a otras inexistentes (p. ej. `tienda_pct_texto`) | Bucle del §3 en orden; nunca a mano |
| Disparadores diferidos (1 y 7) | Los avisos se generan al final de la transacción, no a mitad | Es lo buscado (importe ya persistido); cubierto por M4-01 y M8-01 |
| Funciones Edge desfasadas en el entorno desplegado | Avisos de la 7 sin la plantilla nueva | Desplegar `send-store-notifications` del mismo commit junto con las migraciones (no aplica a RC8) |
| Producción | — | **Fuera de alcance.** Producción no tiene la tienda (PGRST205) y sigue NO-GO; antes de publicar hay que contrastar la cadena completa con el historial real de producción |
