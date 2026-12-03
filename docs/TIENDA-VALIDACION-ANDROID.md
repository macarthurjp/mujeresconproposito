# Tienda Solidaria · Validación nativa Android (DR-26)

**Resultado: BLOCKED (espacio en disco).** No se compiló ni se probó la app Android en esta fase. No hubo compilación remota (EAS),
publicación ni cambios de firma. Ningún emulador fue creado ni borrado.

## 1. Diagnóstico
| Elemento | Estado |
|---|---|
| Android Studio / JBR (Java) | Presente: `/Applications/Android Studio.app/Contents/jbr/Contents/Home` |
| SDK | `~/Library/Android/sdk` con build-tools, NDK, cmake, emulator, platform-tools, system-images |
| Emuladores existentes | `MCP930_Small` (3,5 GB), `MCP930_Large` (2,3 GB), `Pixel_8` (7,4 GB) — sin tocar |
| Proyecto nativo | `mobile/android` (generado, ignorado por git; quedan `app/build` de una compilación anterior) |
| Caché de Gradle | **No existe** (`~/.gradle` ausente) → la primera compilación descarga Gradle y todas las dependencias |
| Disco libre | 6,6 GB tras liberar las cachés de la compilación iOS (había bajado a 1,7 GB durante la prueba iOS) |

## 2. Por qué se bloqueó
Una compilación Debug desde cero necesita ≈ 4-6 GB (distribución de Gradle, dependencias Maven, compilación C++ de React Native/Hermes,
intermedios), más el crecimiento de datos del emulador. Con Staging Docker (Postgres) en marcha, quedarse sin disco puede **corromper la base
de Staging**. Se priorizó la integridad de Staging (DR-25). Umbral seguro: **≥ 15 GB libres**.

## 3. Instrucciones exactas (cuando haya ≥ 15 GB libres)
```
# 1) Staging y web local (igual que iOS)
supabase start --workdir ~/mcp930-tienda-staging-local -x studio,imgproxy,vector,logflare
supabase functions serve --workdir ~/mcp930-tienda-staging-local --env-file ~/mcp930-tienda-staging-local/.env.funciones.e2e
python3 -m http.server 8090 --bind 127.0.0.1                     # raíz del repo

# 2) Emulador existente y túneles locales (el emulador no ve 127.0.0.1 del Mac sin adb reverse)
~/Library/Android/sdk/emulator/emulator -avd MCP930_Small &
adb wait-for-device
adb reverse tcp:55321 tcp:55321 && adb reverse tcp:8081 tcp:8081 && adb reverse tcp:8090 tcp:8090

# 3) Compilar e instalar Debug (local, gratuito)
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
cd mobile && CI=1 npx expo run:android --no-bundler --variant debug

# 4) Metro apuntando a Staging
K=$(supabase status -o env --workdir ~/mcp930-tienda-staging-local | sed -n 's/^ANON_KEY="\(.*\)"$/\1/p')
EXPO_PUBLIC_SITE_URL=http://127.0.0.1:8090 EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:55321 EXPO_PUBLIC_SUPABASE_ANON_KEY="$K" npx expo start --port 8081

# 5) Prueba automatizada (mismo flujo que iOS; en Android no aparece el diálogo «Open»)
maestro --device emulator-5554 test tests/maestro/02-compra.yaml
```
Criterio de aceptación: «¡Orden recibida!» y la orden en Staging con el total correcto (igual que en `TIENDA-VALIDACION-IOS.md` §4).
Al terminar: `adb reverse --remove-all`.

## 4. Riesgo residual
El código de la tienda es el mismo en iOS y Android (React Native, sin módulos nativos propios de la tienda). Diferencias posibles a vigilar:
teclado numérico y botón «Atrás» del sistema, WebView de verificación (Chrome WebView), compartir PDF (`expo-sharing`), selector de imágenes.
Hasta probarlo: **NOT TESTED** en Android nativo.

## Cierre RC4 (2026-12-03)
**BLOCKED**: ~12 GB libres tras la limpieza selectiva (DR-31), por debajo del mínimo de 15 GB + 10 GB de margen. Ver
`TIENDA-ALMACENAMIENTO-CIERRE.md` §3-4. El procedimiento de este documento sigue vigente cuando haya espacio.
