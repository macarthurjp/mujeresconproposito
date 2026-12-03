# Tienda Solidaria · Validación nativa iOS (DR-26)

**Resultado: GO CON SALVEDADES** en el simulador (compilación nativa local gratuita y compra real contra Staging Docker).
No probado en un iPhone físico ni en TestFlight. Nada se publicó, no hubo compilación remota (EAS) ni cambios de certificados.

## 1. Entorno
| Elemento | Valor |
|---|---|
| Mac | macOS 27.2.1, Xcode 27.2, CocoaPods 1.17.0, Node v24.13.1 |
| Simulador | «MCP930 QA» (`D6FE5F7A-…-824422B45F77`), iOS 27.0, ya existente (no se creó ni borró ningún simulador) |
| App | Expo SDK 58 / RN 0.88.1, `org.mcp930.app`, versión 1.0.0, configuración **Debug** |
| Backend | Staging Docker `mcp930-tienda-staging-local`: `EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:55321` + clave anon local (demo) |
| Sitio de verificación | `EXPO_PUBLIC_SITE_URL=http://127.0.0.1:8090` (copia local de la web servida solo en 127.0.0.1) |
| Código | rama `feature/tienda-solidaria`, RC1 (ver `TIENDA-RELEASE-CANDIDATE.md`) |

## 2. Compilación
| Dato | Valor |
|---|---|
| Comando | `CI=1 npx expo run:ios --device <UDID> --no-bundler --configuration Debug` (en `mobile/`) |
| Pasos | `pod install` (descarga de pods) + `xcodebuild` + instalación en el simulador |
| Resultado | **Build Succeeded, 0 errores, 1 aviso** (aviso de Xcode, no del código de la tienda) |
| Duración | 562 s (≈ 9,4 min, incluye descarga de pods) |
| Artefacto | `MujeresconProposito.app` (172 MB, Debug-iphonesimulator) |
| SHA-256 del binario | `2583730f8c4e4cf7253074cde7137b839818d7487d4f1a48d9c73a9637508f88` |
| Disco | 11 GB libres antes → 4,1 GB tras compilar (DerivedData 3,1 GB, Pods 1,5 GB, caché CocoaPods 1,1 GB). Tras la prueba se borraron **solo** esas cachés creadas en esta sesión (regenerables) para proteger la base de Staging; la app sigue instalada en el simulador |

## 3. Guardas comprobadas
- En Debug la app **se niega** a usar Supabase que no sea `127.0.0.1/localhost` (`mobile/src/lib/supabase.ts`) y a usar un sitio no local
  (`mobile/src/constants/theme.ts`). Sin variables, muestra «Supabase local no está configurado» (observado en el primer arranque).
- `app-verify.html`: en `localhost` usa la clave de prueba **oficial** de Cloudflare (`1x00000000000000000000AA`, siempre pasa).
  En `mcp930.org` sigue usando la clave real. Así el respaldo `form-fallback-token` de **producción** nunca se llama desde pruebas locales.
- Registro de Metro y del servidor web local: **0** peticiones a `*.supabase.co`. Las Edge Functions atendidas son las de Staging.

## 4. Prueba funcional automatizada (Maestro 2.x, flujo `02-compra.yaml`)
| # | Paso | Resultado |
|---|---|---|
| 1 | Arranque en frío, pantalla de Inicio | OK |
| 2 | Más → Donar → «Tienda Solidaria» | OK |
| 3 | Catálogo desde Staging (2 artículos, precios con descuento y «+ ITBIS») | OK |
| 4 | Detalle «Taza», RD$ 500.00 + ITBIS 18 %, «5 disponibles» | OK |
| 5 | Agregar al carrito → «Ver carrito» | OK |
| 6 | Datos: nombre, apellido, teléfono, correo `@example.org`, aceptación de privacidad | OK |
| 7 | Verificación humana (WebView → Turnstile de prueba) y «Enviar mi orden» | OK |
| 8 | «¡Orden recibida!» con número **MCP-2026-000360** y botón de PDF | OK |
| 9 | En la base de Staging: 3 × 500,00 + 18 % = **1 770,00**, `recibida/pendiente`, reserva con vencimiento, 3 unidades reservadas | OK |
| 10 | Notificación al comprador: Edge intentó Brevo con clave **ficticia** → «Key not found», guardada como `fallida` (no se envió correo) | OK (esperado) |

Capturas (fuera del repo): `ios-01-inicio`, `ios-10-catalogo`, `ios-11-articulo`, `ios-12-carrito`, `ios-13-formulario`,
`ios-14-orden-recibida` (copiadas a `~/MCP930-respaldos-tienda/<fecha>-final/capturas-ios/`).

## 5. Salvedades
1. Simulador, no iPhone físico (cámara/galería para subir fotos de artículos, notificaciones push y rendimiento real no probados).
2. Configuración Debug; la Release (producción) no se compiló (requeriría firma y no aporta a Staging).
3. Las imágenes de los artículos de Staging apuntan a URL sintéticas (`https://x.test/…`) de la suite real: los recuadros se ven vacíos.
   No es un defecto de la app (en la web E2E se subieron imágenes reales a Storage y se mostraron).
4. Administración de la tienda desde la app (confirmar pago, estados, artículos) no se automatizó en iOS en esta fase; está cubierta por la
   web real E2E y por las auditorías de base de datos (mismas funciones RPC).

## 6. Reproducir
```
supabase start --workdir ~/mcp930-tienda-staging-local -x studio,imgproxy,vector,logflare
supabase functions serve --workdir ~/mcp930-tienda-staging-local --env-file ~/mcp930-tienda-staging-local/.env.funciones.e2e
python3 -m http.server 8090 --bind 127.0.0.1            # en la raíz del repo
cd mobile && CI=1 npx expo run:ios --device "MCP930 QA" --no-bundler --configuration Debug
K=$(supabase status -o env --workdir ~/mcp930-tienda-staging-local | sed -n 's/^ANON_KEY="\(.*\)"$/\1/p')
EXPO_PUBLIC_SITE_URL=http://127.0.0.1:8090 EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:55321 EXPO_PUBLIC_SUPABASE_ANON_KEY="$K" npx expo start --port 8081
JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" maestro --device <UDID> test mobile/tests/maestro/02-compra.yaml
```
Requisito: ≥ 12 GB libres antes de compilar.

## Cierre RC4 (2026-12-03)
- **Compilación reutilizada**: de RC1 a RC4 no cambió nada de `mobile/` salvo el lockfile de una herramienta de desarrollo
  (`cross-spawn`), que no entra en el binario; el JS se sirve desde Metro con el código actual.
- Maestro `02-compra` contra Staging RC4 `910f324b6e0dd2a74d6ff7a400ba25bdecdff648`: **MCP-2026-000786** (590,00), notificaciones de administración y comprador creadas,
  0 peticiones a `*.supabase.co`.
- Cambio de prueba (F-RC4-3): el flujo busca «Taza» con el buscador (el catálogo de Staging acumula artículos sintéticos).
- iPhone físico: **BLOCKED** (no conectado/desbloqueado). Turnstile real nativo: **NOT TESTED** (requiere clic humano).
