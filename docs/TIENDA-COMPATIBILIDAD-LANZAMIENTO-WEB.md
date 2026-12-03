# Tienda Solidaria · Compatibilidad del backend candidato con las aplicaciones publicadas (DR-38, 2026-12-03)

Pregunta: si se despliega el backend de la tienda (7 migraciones, Edge Functions, permisos) para el **lanzamiento web**, ¿siguen
funcionando la app iOS/Android y la web **actualmente publicadas**?

## 1. Qué se considera «publicado»
| Elemento | Referencia | Limitación |
|---|---|---|
| Web | `origin/main` `ada5e2ee9dfa` (GitHub Pages) | — |
| App (JS) | `main` local `774850e` = último PR (#37) + OTA `ee1adc01` (memoria del proyecto); `mobile/` de `origin/main` es idéntico | No se dispone del binario de la tienda de aplicaciones; se usa el **código fuente** de esa versión |
| Backend candidato | RC5 `2608169` = 7 migraciones de RC1 (sin cambios) + Edge Functions de RC4 (sin cambios en RC5) | — |

`main` no contiene **ninguna** referencia a la tienda (`git grep -i tienda origin/main -- mobile/src assets/js *.html` → 0):
las apps y la web publicadas no pueden descubrirla ni activarla.

## 2. Cambios del backend sobre objetos compartidos
| Objeto existente | Cambio | Tipo |
|---|---|---|
| `admin_permission_catalog` | +16 filas `store_*` | Aditivo |
| `notification_recipients` | `form` admite además `store`; política nueva solo para `form='store'` | Aditivo |
| `form_verification_fallbacks` | `action` admite además `store-order` | Aditivo |
| `storage.objects` | 2 políticas nuevas limitadas a `mcp930-images/tienda/` | Aditivo |
| Edge `_shared/email.ts` | `EMAIL_ALLOWLIST` (sin la variable, comportamiento idéntico) | Inerte en producción |
| Edge `_shared/turnstile.ts` | nueva función `humanoValido` (no cambia las existentes) | Aditivo |
| Edge `form-fallback-token` | acepta además la acción `store-order` | Aditivo |
| Funciones SQL existentes | ninguna redefinida (las migraciones solo crean `tienda_*`) | — |
| `tienda_config.activa` | **`false` por defecto**: la tienda queda cerrada hasta que una persona la active | — |

## 3. Matriz
| Componente | Versión anterior | Backend candidato | Resultado | Evidencia (tipo) |
|---|---|---|---|---|
| Autenticación y sesión | main (web y app) | RC5 | Compatible | Contratos reales 51/51 (tablas y RPC usadas por `main`) sobre baseline real + migraciones · rbac_audit 107 en Supabase real (**validación real**) |
| Eventos y reuniones | main | RC5 | Compatible | Contratos reales; tablas sin cambios (**real + estático**) |
| Devocionales | main | RC5 | Compatible | Contratos reales; sin cambios de esquema (**real**) |
| Galería | main | RC5 | Compatible | Políticas nuevas de Storage solo para `tienda/` (**estático**) |
| Contenidos y publicaciones | main | RC5 | Compatible | Contratos reales (**real**) |
| Notificaciones / avisos | main | RC5 | Compatible | Sin cambios en tablas ni funciones de avisos (**estático**) |
| Donar | main | RC5 | Compatible | `main` no enlaza a la tienda (**estático**) |
| Destinatarios de correo (web y app) | main | RC5 | Compatible | Ambas filtran por grupo conocido (`contact`/`join`): las filas `store` no se muestran ni se modifican (**estático**) |
| Editor de roles **web** | main | RC5 | Se sustituye en el mismo despliegue web | El editor de `main` no conoce `store_*` y al guardar un rol las quitaría; la web nueva sí los conoce (**estático**) |
| Editor de roles **app** | main | RC5 | **Compatible con salvedad C-1** | Los interruptores conservan las claves desconocidas; los **preajustes** («todo», «solo ver», «ninguno») rehacen la lista con el catálogo antiguo y **quitarían** los permisos `store_*` del rol (**estático**) |
| Excepciones por persona (app) | main | RC5 | Compatible | El borrador parte de todas las claves existentes (**estático**) |
| Edge compartidas (contacto, únete, correos) | main | RC5 | Compatible | Deno 25/25; sin `EMAIL_ALLOWLIST` no cambia nada (**real, simulado**) |
| Esquema (actualización sobre producción) | baseline 20261130100000 | RC5 | Compatible | Escenario B 18/18 sobre la estructura real (**real**) |

## 4. Riesgos y controles
| ID | Riesgo | Severidad | Control (sin código nuevo) |
|---|---|---|---|
| C-1 | Preajuste de permisos en la app publicada quita `store_*` de un rol | Media (falla cerrado: menos acceso, sin pérdida de datos) | Hasta la versión de app con la tienda (M2): asignar permisos de tienda **solo desde la web** y no usar preajustes en la app con roles que tengan permisos de tienda. Comprobación tras cada cambio de roles: web → Roles. Se resuelve con M2 (la app nueva ya conoce `store_*`) |
| C-2 | Tras fusionar la rama en `main` para publicar la web, una **actualización OTA** desde `main` llevaría la tienda a las apps antes de M1/M2 (la tienda no requiere módulos nativos nuevos) | Alta si ocurre | **No publicar OTA desde `main`** entre W2 y M2 salvo autorización expresa; o publicar OTA solo desde una rama sin la tienda. Incluido en el checklist |
| C-3 | Editor de roles web antiguo en caché del navegador durante el despliegue | Baja | Desplegar web y backend en la misma ventana; tras desplegar, recargar sin caché antes de editar roles |

**Conclusión:** el backend candidato es **compatible** con las apps y la web publicadas (cambios aditivos, tienda cerrada por
defecto, sin referencias en `main`). No se necesita una versión móvil obligatoria. El lanzamiento web independiente queda
**condicionado a los controles C-1 y C-2** (procedimiento, no código).
