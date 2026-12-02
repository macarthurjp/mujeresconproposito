# Limpieza de almacenamiento (DR-17) — 2026-12-02

| Momento | Espacio libre (macOS) |
|---|---|
| Inicio de 4A-R | ≈2,0 GB (el sistema ocupó ≈2 GB adicionales durante la sesión, ajeno a ella) |
| Tras la limpieza selectiva | 13–14 GB |
| Tras Supabase local real (2 instancias de prueba) | 12–13 GB (vigilante: mínimo 12 GB, nunca < 4 GB) |
| Final | 13 GB |

## Eliminado (solo regenerable o re-descargable; verificado antes)
| Elemento | Tamaño | Verificación |
|---|---:|---|
| Imágenes Docker `supabase/postgres:15.8.1.085`, `storage-api:v1.80.2`, `storage-api:v1.94.2`, `gotrue:v2.198.0` | ≈5,8 GB | 0 contenedores (ni detenidos) las usaban; eliminadas una a una con `docker rmi`, sin `-f` |
| Caché de npm (`npm cache clean`) | 2,7 GB | Caché de descargas |
| `~/Library/Caches/com.microsoft.VSCode.ShipIt` | 1,5 GB | Actualizaciones ya descargadas |
| `~/Library/Caches/CocoaPods` | 1,0 GB | Se re-descarga al compilar |
| `~/Library/Caches/ReactNative`, `~/.expo/ios-simulator-app-cache` | ≈1,3 GB | Cachés de Metro/Expo |
| Clústeres PostgreSQL temporales propios (scratchpad) | ≈0,1 GB | Creados por la sesión, detenidos |

## Protegido (NO tocado)
| Elemento | Tamaño | Motivo |
|---|---:|---|
| Simuladores iOS (6: MCP930, MatMax, MBS, CatchOnTime) | 28 GB | Datos de prueba de proyectos; 2 en marcha |
| Volúmenes Docker (109 + 6 nuevos de prueba MCP930) | 5,3 GB | Bases locales de otros proyectos. Nunca se borran |
| Imágenes de MCP930 local (`postgres:17.6.1.127`, `gotrue:v2.190.0`, `postgrest:v14.5`, `storage-api:v1.60.10`, `postgres:17.11.0.002`) | — | Necesarias |
| Emuladores Android, `~/Library/Developer/Xcode/Archives` (3,6 GB) | — | Pruebas Android; simbolización de versiones publicadas |
| `MatMaxBackups*`, `~/MCP930-respaldos-tienda`, `~/MCP930-volcado`, `~/Downloads` | — | Respaldos y archivos personales |
| Cachés de apps abiertas (Chrome, ChatGPT, Codex), navegadores de Playwright | — | En uso / otros proyectos |

No se usó: `docker system prune`, `image prune -a`, `volume prune/rm`, `compose down -v`, ni borrado de archivos internos de Docker.
