# Tienda Solidaria · Almacenamiento en el cierre técnico (2026-12-03, DR-31)

Criterio DR-31: solo se borra lo que es **propio de MCP930, regenerable y sin datos**. Nada de MatMax, volúmenes, respaldos,
simuladores, emuladores ni limpiezas globales (`docker system/volume/image prune`, `pkill` amplio).

## 1. Inventario (08:50 CET)
| Elemento | Tamaño | Propietario | Decisión |
|---|---|---|---|
| Disco libre | **7,3 GB** de 460 GB | — | Insuficiente para Android (objetivo 25-30 GB, mínimo 15 + 10 de margen) |
| `Docker.raw` | 25 GB | Compartido (MatMax 6 contenedores activos + MCP930) | **Protegido**: no se compacta ni se podan volúmenes |
| Imágenes Docker | 17 GB (2,5 GB reclamables) | Supabase (MCP930 Staging las necesita) / `postgres:<none>` sin propietario demostrado | **Protegido** |
| Volúmenes Docker | 6,0 GB (133) | Varios proyectos | **Protegido** (prohibido) |
| Simuladores iOS | 28 GB | MCP930 QA, CatchOnTime, MatMax… | **Protegido** (prohibido eliminar simuladores) |
| AVD Android | 13 GB (`MCP930_Large`, `MCP930_Small`, `Pixel_8` 7,4 GB) | MCP930 / desconocido | **Protegido** (decisión de la propietaria) |
| Android SDK | 13 GB | Compartido | Protegido |
| Caché Playwright / npm | 3,5 / 2,2 GB | Compartido | Protegido (las suites las necesitan) |
| `mobile/android/app/build/intermediates` | **1 128 MB** | MCP930, regenerable con `gradle` | **Eliminado** |
| `mobile/android/app/build/outputs` (APK debug 18-11) | pequeño | MCP930 | Conservado (evidencia) |
| Respaldos `~/MCP930-respaldos-tienda` | — | MCP930 | Conservados y verificados (SHA-256 + `git bundle verify`) |

## 2. Resultado
| Momento | Libre |
|---|---|
| Inicio | 7,3 GB |
| Tras la limpieza selectiva | ~12 GB (APFS oscila 12-14 GB por instantáneas/purgable) |
| Cierre (Staging detenido) | ver informe de cierre |

`supabase stop --project-id mcp930-devocional-isolated` (instancia de pruebas MCP930 detenida) se hizo para liberar una **red** Docker,
no espacio: sus 3 volúmenes siguen ahí.

## 3. Por qué Android sigue BLOCKED
Una compilación nativa Android (Gradle + NDK + emulador en marcha) necesita ~10-12 GB de trabajo más el margen exigido de 10 GB.
Con ~12 GB libres no se cumple el mínimo de 15 GB ni el margen; no se compiló para no arriesgar el disco de los demás proyectos.

## 4. Lo que puede liberar la propietaria (decisión suya)
| Candidato | Aprox. | Nota |
|---|---|---|
| AVD `Pixel_8` | 7,4 GB | Solo si no es de otro proyecto |
| Simuladores de otros proyectos sin uso | variable | Xcode → Devices and Simulators |
| Papelera / Descargas | variable | — |
| Volúmenes de instancias MCP930 de prueba detenidas (`mcp930-devocional-isolated`, `mcp930-regresion-rc4`) | < 1 GB | Solo cuando ya no hagan falta |
