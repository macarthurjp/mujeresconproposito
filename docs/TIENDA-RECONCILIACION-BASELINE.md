# Reconciliación del baseline con producción (estrategia A, DR-13) — 4A-R, 2026-12-02

Estado: **reconciliación estructural REAL hecha en local** (PostgreSQL 17 nativo + shim). Falta repetirla en Supabase local real
(Docker) y decidir el versionado del baseline (el repositorio es público). Producción **no se ha modificado**.

## 1. Entrada (DR-14: solo estructura, solo lectura)
| Elemento | Valor |
|---|---|
| Proyecto | `jkunywiyiyidhyodsbfh` (MujeresConProposito), PostgreSQL 17.6.1.127; identidad verificada con `supabase projects list` |
| Método | `supabase db dump --linked --schema public` y `--schema storage` (pg_dump, transacción de solo lectura; sin datos) |
| Ubicación | `~/MCP930-volcado/` (permisos 600, **fuera del repo**); `MANIFEST.txt` con hashes |
| `public.sql` sha256 | `eba17b4c534d6593c8d2ea351bd5c81eafbcd7ea3e4d0296007b10bc5929f04c` |
| Revisión | `revisar_volcado.py`: APTO, 0 bloqueos, 0 avisos. Revisión manual: sin URLs, secretos ni correos personales |
| Migraciones aplicadas | 41 (`20260712185900` … `20261130100000`) = las 41 del repositorio hasta ese corte. Las 5 de la tienda NO están en producción |
| Corte del baseline | `20261130100000` |

## 2. Comparación repositorio (instantánea + migraciones hasta el corte) vs producción
`comparar_esquemas.py "psql -d repo_main" "psql -d prod_ref"` (prod_ref cargado con `preparar_baseline.py`):

| Categoría | Diferencia | Clasificación |
|---|---|---|
| Columnas | `contact_messages.id`: repo `uuid` · prod `bigint` (identity) | **Real**: la instantánea está desactualizada |
| Columnas | `eventos.id`: prod `bigint` **identity** (repo emulado: bigserial) | **Real**; confirma F-3F-1 ítem 3 (`rbac_audit.py` tenía razón: entero) |
| Columnas | ~19 diferencias de `NOT NULL`/`DEFAULT` (p. ej. en prod `unirse.telefono/pais_*/cristiana/comunidad/fecha_nacimiento` NOT NULL; `created_at`, `activa`, `orden` admiten NULL; `eventos.icono` NOT NULL sin default) | **Real** (cambios hechos fuera de migraciones) |
| Índices | 6 únicos solo en prod: `destacadas_unique_nombre_titulo(_foto)`, `eventos_unique_titulo_horario_link`, `galeria_unique_categoria_texto_foto`, `galeria_unique_foto`, `unirse_email_key` | **Real**: protección anti-duplicados ausente en el repo |
| Tablas | `user_roles_role_backup_20260904` (RLS activa, sin políticas) y la secuencia de `contact_messages` | **Real**; la tabla de respaldo contiene correos y roles antiguos → ver §5 |
| Funciones | `rls_auto_enable()` | Entorno (función gestionada por Supabase) |
| Restricción | `push_tokens_cumple_hora_chk` | **Cosmética** (mismo predicado, distinta agrupación de paréntesis) |
| Políticas RLS | 48 = 48 | Iguales |
| Storage | 4 políticas de `storage.objects` con los mismos nombres | Iguales (no estaban en el baseline de `public`; se añaden con `--storage`) |
| Permisos | tras F-4AR-2, solo difieren los de la tabla de respaldo | Iguales en lo demás |

Conclusión: **el repositorio NO reproduce producción** (instalación limpia ≠ producción). La estrategia A lo resuelve tomando la estructura real como punto de partida.

## 3. Estrategia A validada (instalación nueva)
`shim + baseline-20261130100000.sql + seed_referencia.sql + migraciones > 20261130100000` (las 5 de la tienda): **instala sin errores**.
Sobre esa base: `store_audit.py` **53/53**, `rbac_audit.py` **107/107**. Reproducible con un comando:
```
BASELINE=~/MCP930-volcado/baseline-20261130100000.sql CORTE=20261130100000 python3 supabase/scripts/validar_todo.py --modo baseline
```
Generación del baseline (fuera del repo):
```
python3 supabase/scripts/preparar_baseline.py ~/MCP930-volcado/public.sql ~/MCP930-volcado/baseline-20261130100000.sql \
  --corte 20261130100000 --storage ~/MCP930-volcado/storage-policies.sql
```

## 4. Hallazgos de esta reconciliación (defectos corregidos, con prueba)
| ID | Defecto | Corrección | Prueba |
|---|---|---|---|
| F-4AR-2 | Cargado en Supabase (o en el shim), el volcado abre a `anon`/`authenticated` **todas** las funciones y tablas: Supabase concede privilegios por defecto y pg_dump nunca escribe «quitar a anon». Ej.: `devocional_apply_pending` (sin control propio, SECURITY DEFINER) quedaba ejecutable por cualquiera, cuando en producción solo `service_role`. | `preparar_baseline.py` revoca los privilegios por defecto antes de crear objetos; el propio volcado los restablece al final. | `selftest_baseline.py` (10, con control que reproduce el fallo) |
| F-4AR-3 | `revisar_volcado.py`/`volcado_estructural.sh` tomaban `insert into` dentro de funciones plpgsql por filas de datos: el volcado **válido** de producción (24 coincidencias) se habría borrado (código 4). | La búsqueda de datos ignora los cuerpos `$$…$$`/`$tag$…$tag$`; los secretos se siguen buscando dentro. | `selftest_volcado.py` (+4) |
| F-4AR-4 | El baseline es solo estructura: una instalación nueva quedaba sin catálogo de permisos, roles por defecto, filas únicas (`site_banner`, `site_confetti`), políticas de storage ni bucket → `rbac_audit` fallaba. | `supabase/seed_referencia.sql` (copiado literal de las migraciones; sin datos personales ni financieros) + `--storage`. Bucket `mcp930-images` público **derivado del código**: verificar. | `rbac_audit` 107/107 sobre el baseline |
| F-4AR-1b | `psql` fallido en el volcado borraba el volcado (set -e). | Ver commit `b72fb97`. | `selftest_volcado.py` |

Excluidos del seed a propósito: asignación del rol «Revisión App Store» a una cuenta concreta (dato personal) y `cuentas_aporte` (datos financieros).

## 5. Propuestas para producción (NO ejecutadas; requieren autorización)
1. **Tabla `user_roles_role_backup_20260904`**: respaldo de la migración de roles de sept. 2026 con correos. Hoy no es accesible por la API (RLS activa sin políticas), pero no tiene uso. Propuesta: respaldarla fuera y eliminarla, o al menos `revoke all ... from anon, authenticated`.
2. **Repositorio**: `supabase-schema.sql` es engañoso (no es producción). Propuesta: cuando el repo sea privado, versionar el baseline de `preparar_baseline.py` como nuevo punto de partida y marcar la instantánea como histórica.
3. Revisar si los `NOT NULL` y los 6 índices únicos de producción deben quedar reflejados en el historial (solo documentarlos; el baseline ya los incluye).

## 6. Límites
- Comparación hecha en PostgreSQL nativo + shim, no en Supabase real (Auth/Storage/PostgREST reales: pendiente, ver `TIENDA-SUPABASE-LOCAL.md`).
- `comparar_esquemas.py` compara definiciones por hash: diferencias cosméticas (paréntesis) aparecen como distintas.
- No se leyó ningún dato de producción; el bucket y su carácter público se dedujeron del código.

## 7. Actualización Fase 4A-FINAL (2026-12-02)
- **F-4AR-6**: el volcado de `public` no incluye extensiones; producción tiene `pg_cron 1.6.4` y `pg_net 0.20.3`. Sin ellas la instalación nueva
  no tenía tareas programadas. `volcado_estructural.sh` guarda ahora `extensiones.txt` y `preparar_baseline.py --extensiones` las crea.
  Generación actual: `preparar_baseline.py public.sql baseline-20261130100000.sql --corte 20261130100000 --storage storage-policies.sql --extensiones extensiones.txt`.
- Bucket `mcp930-images` confirmado en producción (DR-20): público, `file_size_limit` y `allowed_mime_types` nulos → coincide con `seed_referencia.sql`.
- Validado en **Supabase real** (no solo PostgreSQL nativo): ver `TIENDA-VALIDACION-SUPABASE-REAL.md`.
- Tabla `user_roles_role_backup_20260904`: **se conserva** (DR-19); la propuesta del §5.1 queda como deuda técnica independiente.

## 8. Fase 4A-CLOSE (2026-12-02)
`comparar_esquemas.py` excluye funciones de extensiones (Supabase las instala en `extensions`; el shim en `public`). Con ello, el esquema
final de la actualización en Supabase real es idéntico al de la instalación limpia. `pg_trgm` solo lo crea el shim (no se usa en producción).
