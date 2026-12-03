# Tienda Solidaria · Auditoría final (RC1 `744a71276a53b6c913174e2aebba100d5dc9121d`)

## 1. Regresión integral
`validar_todo.py --modo todo` sobre Staging Docker + PostgreSQL 17 temporal: **19 PASS, 0 FAIL, 0 BLOCKED, 720 pruebas** (antes 697; +20 casos
financieros, +3 contrato Brevo).

Primera ejecución: 15 PASS / 4 FAIL. Analizados uno a uno, **ninguno era defecto del código**:
| Paso | Causa | Corrección del entorno | Re-ejecución |
|---|---|---|---|
| tools-baseline | Clúster temporal creado sin rol `postgres`; conexión como usuario del sistema | rol `postgres` + `PGUSER=postgres` | 11/11 |
| rbac-emul / rbac-base | Rol `postgres` ausente al iniciar | Idem | 107/107 y 107/107 |
| real-suite | Edge servido con el entorno E2E (secreto `1x…AA` que **siempre aprueba**): la prueba «sin verificación → 403» recibió 400 | Servir con `.env.funciones` (`2x…AA`) para la suite; `.env.funciones.e2e` solo para E2E/móvil | 33/33 |
Lección documentada (`TIENDA-STAGING-DOCKER.md`): suite real con el entorno por defecto; E2E y móvil con el entorno E2E; nunca dos `functions serve` a la vez.

## 2. Seguridad
| Control | Resultado |
|---|---|
| Secretos en el código nuevo | Escaneo de líneas añadidas: 0 secretos (solo direcciones sintéticas `@example.org` y `real@gmail.com` de pruebas, nunca enviadas) |
| Claves usadas | Claves demo locales de Supabase, claves **oficiales de prueba** de Cloudflare, clave **ficticia** de Brevo |
| Producción | 0 accesos en esta fase (0 peticiones a `*.supabase.co` en los registros de Metro y web local) |
| Guardas Debug de la app | Solo Supabase/sitio `127.0.0.1/localhost` (verificado) |
| `app-verify.html` | Clave de prueba solo con `location.hostname` local; producción sin cambios |
| Permisos por columna (`token_publico`, `idempotency_key` ocultos) | Confirmado de nuevo: el script de casos tuvo que resolver ids como `postgres` |
| RBAC | 107/107 en 3 entornos |
| Concurrencia / sobreventa / idempotencia | E2E real 5/5 |
| `git diff --check` | OK |

## 3. Dependencias (`npm audit`)
| Proyecto | Total | Solo producción | Crítico/alto | Evaluación |
|---|---|---|---|---|
| Web (raíz) | 1 moderada, 1 alta (`follow-redirects`) | **0** | Alta solo en `http-server` → `http-proxy` → `follow-redirects` (devDependency de pruebas locales) | No llega al sitio publicado (HTML/JS estático) |
| Móvil | 19 (1 crítica, 17 moderadas, 1 baja) | 6 (1 crítica `cross-spawn`, 4 moderadas, 1 baja) | `cross-spawn`: inyección de comandos **solo en Windows** al lanzar `.bat`; viene de herramientas Node (Expo CLI, `expo-updates` en compilación, eslint) | No se incluye en el bundle de la app. **Preexistente** en `main` (la rama solo añade devDependencies). Excepción aceptada; actualizar con la próxima subida de Expo |
Sin cambios de dependencias en esta fase.

## 4. Base de datos
| Comprobación | Resultado |
|---|---|
| Orden de migraciones (7, posteriores al corte 20261130100000) | Aplican en orden sobre el baseline real (build_full, Supabase real, upgrade 18/18) |
| Rollbacks individuales en orden inverso | 2/2 |
| Rollback completo | Esquema idéntico a la base sin tienda (13 categorías, 0 diferencias); guarda con datos; cron desprogramado; re-aplicación 7/7 |
| Fórmulas | Sin cambios (DR-10); 20/20 casos coinciden con el cálculo independiente |
| Tabla `user_roles_role_backup_20260904` | No consultada ni modificada (DR-19) |

## 5. Hallazgos de esta fase
| ID | Severidad | Hallazgo | Estado |
|---|---|---|---|
| F-FIN-1 | Media | La app nativa en desarrollo no podía completar la verificación humana sin llamar al respaldo de **producción** (`form-fallback-token` de mcp930.org) | Corregido: sitekey de prueba en `localhost` + `EXPO_PUBLIC_SITE_URL` local |
| F-FIN-2 | Media | Solo 2 de las 7 migraciones tenían rollback; el rollback manual documentado no quitaba permisos, restricciones ni la tarea cron | Corregido: `tienda_solidaria_completa.down.sql`, probado |
| F-FIN-3 | Baja | La suite real depende del secreto Turnstile del entorno (falso FAIL con el entorno E2E) | Documentado (procedimiento) |
| F-FIN-4 | Operativa | Compilar iOS con Staging en marcha llevó el disco a 1,7 GB (riesgo para Postgres) | Mitigado: cachés de la sesión borradas; umbral documentado |
| F-FIN-5 | Media | `store_audit`/`rbac_audit` en modo real-local **vacían** tablas de la tienda y `auth.users`; ejecutados contra Staging borraron datos sintéticos (órdenes 000596, 000360) | Corregido en RC2: bloqueados contra Staging salvo `STAGING_REINICIO_AUTORIZADO=1` tras respaldo; respaldo de datos tomado |
| F-FIN-6 | Baja | Sitekey real en `app-verify.html` para todo origen local habría bloqueado Maestro (Cloudflare rechaza la automatización) | Corregido antes del commit: `127.0.0.1` → clave de prueba; `localhost` → widget real |
| F-BRV-1…3 | Alta / Media / Media | Correo de administración nunca creado; bloqueados como enviados; enlaces a producción desde Staging | Corregidos en RC3 (`TIENDA-BREVO-VALIDACION.md`) |
| O-1…O-7 | Contables | Ver `TIENDA-DOSSIER-CONTABLE.md` §6 | Para el profesional contable |

## 6. Respaldos de esta fase
`~/MCP930-respaldos-tienda/<fecha>-final/`: bundle git verificado, `SHA256SUMS`, registros de regresión, prueba de rollback y capturas iOS.

## Cierre técnico RC4 (2026-12-03)
| ID | Severidad | Hallazgo | Estado |
|---|---|---|---|
| F-RC4-1 | Baja | Cualquier 409 al registrar la notificación de administración se trataba como «ya existe» (también 23503) | Corregido (solo 23505) |
| F-RC4-2 | Baja | E2E real intermitente en la primera ejecución tras cambiar de entorno; causa no determinada | Abierto, documentado |
| F-RC4-3 | Baja | Maestro dependía de la posición de la Taza en el catálogo | Corregido (buscador) |
| SEC-1 | Crítica (dev, Windows) | `cross-spawn` GHSA-ghv9-86vm-4v8m | Corregido (7.1.2); `npm audit`: 0 críticas/altas |
| SEC-2 | Info | Staging publica puertos en `0.0.0.0` | Documentado; opcional cortafuegos |

Revisión de seguridad dirigida (Staging, RC4): 27 funciones SECURITY DEFINER con `search_path` fijo; `anon` solo ejecuta
`tienda_catalogo`, `tienda_orden_publica`, `tienda_publica_config` y no tiene privilegios de tabla; RLS 13/13 (22 políticas);
`token_publico`/`idempotency_key` ocultas a `authenticated`; iOS ATS sin cargas arbitrarias; texto claro en Android solo en debug.

## Estabilización RC5 (2026-12-03, DR-34…DR-39)
| ID | Severidad | Hallazgo | Estado |
|---|---|---|---|
| F-RC4-2 a | Baja (producto) | Aviso de éxito antes de recargar; clic durante la recarga descartado sin respuesta | **Corregido** (RC5) + prueba de regresión |
| F-RC4-2 b | Baja (prueba) | Sincronización con un aviso que podía ser el anterior | Corregido |
| F-RC4-2 c | Baja (prueba/entorno) | Miniaturas acumuladas + ralentización puntual de Docker | Corregido (limpieza por ejecución) |
| F-RC4-2 d | Baja (prueba) | Teléfonos de concurrencia repetidos → límite anti-abuso | Corregido |
| SEC-2 | Media (local) | Staging publicado en 0.0.0.0 | **Corregido** (DR-35, verificado en Staging) |
| C-1 | Media (falla cerrado) | Preajustes de permisos de la app publicada quitan `store_*` | Control de proceso hasta M2 |
| C-2 | Alta si ocurre | OTA desde `main` tras la fusión publicaría la tienda en las apps | Control de proceso (sin OTA hasta M2) |
| DOC-1 | Baja | `TIENDA-STAGING-DOCKER-SEGURIDAD.md` afirmaba «solo 127.0.0.1» sin serlo | Corregido |
