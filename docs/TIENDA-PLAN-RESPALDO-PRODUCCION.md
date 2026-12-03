# Tienda Solidaria · Plan de respaldo de producción (antes del despliegue)

**Lo ejecuta el propietario** el día del despliegue. Yo no accedo a datos de producción (DR-14). Ningún paso modifica producción.

## 1. Qué respaldar y cómo
| # | Qué | Cómo | Dónde guardarlo |
|---|---|---|---|
| B1 | Copia de seguridad diaria de Supabase | Panel → Database → Backups: comprobar que existe una copia de **hoy** (plan de pago) o, en plan Free, hacer B2 | Supabase |
| B2 | Volcado completo (estructura + datos) | `supabase db dump --linked -f prod-esquema.sql` y `supabase db dump --linked --data-only -f prod-datos.sql` (desde el Mac del propietario) | Disco cifrado del propietario, **fuera del repo** |
| B3 | Roles y permisos | Incluido en B2 (`--role-only` opcional: `supabase db dump --linked --role-only -f prod-roles.sql`) | Igual |
| B4 | Edge Functions desplegadas | `supabase functions list` (anotar versiones) y conservar la rama `main` actual | Nota en el mismo sitio |
| B5 | Secretos | Solo **lista de nombres** (`supabase secrets list`); los valores ya están en el panel | — |
| B6 | Storage | No cambia con la tienda (se crea la carpeta `tienda/` al subir); no requiere copia | — |
| B7 | Código | Bundle git: `git bundle create mcp930-<fecha>.bundle --all`; repo privado `mcp930-development` | Disco del propietario |

## 2. Verificación del respaldo (obligatoria antes de seguir)
1. `shasum -a 256 prod-*.sql > SHA256SUMS.txt` y comprobar que los archivos no están vacíos.
2. Restaurar B2 en un Supabase **local** nuevo (`local_up.sh` con otro `WORK`) y comprobar que cargan sin errores. Nunca en producción.
3. Anotar fecha, hora, tamaño y hash en el checklist (`TIENDA-CHECKLIST-LANZAMIENTO.md`).

## 3. Cuidados
- B2 contiene **datos personales** (correos, teléfonos, cumpleaños). Guardarlo cifrado, no subirlo al repo ni a la nube sin cifrar,
  y borrarlo cuando ya no sea necesario según la política de privacidad.
- La tabla `user_roles_role_backup_20260904` forma parte del volcado; no se modifica (DR-19).

## 4. Respaldos ya existentes del proyecto (sin datos de producción)
`~/MCP930-respaldos-tienda/` (bundles git verificados + SHA256 por fase) y `~/MCP930-volcado/` (estructura de producción, 600).
No se borran.

## Estado en el cierre RC4 (2026-12-03)
**Respaldo de producción: NO VERIFICADO** (no se accede a producción). Los respaldos de Staging y los bundles de Git **no** son respaldos
de producción. El día del despliegue el propietario ejecuta este plan y verifica la restauración antes de aplicar migraciones.

## DR-36 / DR-37 (2026-12-03)
- El respaldo de producción debe permitir **recuperar hacia delante** conservando datos; se verifica restaurándolo en una instancia
  desechable antes de aplicar migraciones.
- `user_roles_role_backup_20260904`: **se conserva** (decisión de la propietaria, evaluación aplazada). No se consulta, no se copia,
  no se modifica y no aparece en scripts de despliegue ni de limpieza.
