# Tienda Solidaria · Turnstile real en Staging (prueba humana)

Widget **«MCP930 Staging»** (Cloudflare, modo *Managed*, sin pre-clearance), hostnames `localhost` y `127.0.0.1`.
Sitekey (pública): `0x4AAAAAAGds1Wwbw9-jhIXH`. Clave secreta: **solo** en `~/mcp930-tienda-staging-local/.env.funciones.real`
(permiso 600, fuera del repo; nunca en el chat ni en Git). El widget de producción «MCP930 - Unete y Contacto» no se tocó.

## 1. Qué clave usa cada origen
| Origen | Web `tienda.js` | App `app-verify.html` | Servidor (Edge) |
|---|---|---|---|
| `mcp930.org`, `www.mcp930.org`, `macarthurjp.github.io` | producción `0x4AAAAAAEh_…` | producción `0x4AAAAAAEh_…` | producción (sin cambios) |
| `localhost` | **Staging real** | **Staging real** (prueba humana) | `.env.funciones.turnstile-real` |
| `127.0.0.1` | Staging real (las pruebas automáticas simulan el widget) | clave **oficial de prueba** `1x…AA` (Maestro) | `.env.funciones.e2e` (`1x…AA`) |

Comprobado para 6 orígenes, incluido `evil-localhost.com` → producción. En Supabase alojado el servidor ignora
`TURNSTILE_TEST_HOSTNAMES` (código sin cambios).

## 2. Por qué la prueba es humana
Cloudflare rechaza los navegadores controlados por scripts (Playwright) **aunque una persona marque la casilla**
(«Verification failed»). Es el comportamiento correcto y **no se intenta eludir**. Las pruebas automáticas siguen usando las
claves oficiales de prueba; el widget real se valida con el navegador habitual de una persona.

## 3. Procedimiento reproducible
```bash
cd ~/Developer/MCP930
bash supabase/scripts/staging_turnstile_humano.sh iniciar     # Staging + Edge (clave REAL) + web local; abre tu navegador habitual
# En el navegador: el carrito ya trae 1 «Taza» → Procesar orden → Nombre «Prueba», Apellido «Turnstile»,
# Teléfono «+1 809 556 1234», correo VACÍO → privacidad → esperar «Success!» → Confirmar orden
bash supabase/scripts/staging_turnstile_humano.sh verificar   # 1 orden, importes F1-F6, reserva, idempotencia → PASS/FAIL
bash supabase/scripts/staging_turnstile_humano.sh detener     # para Edge/web y `supabase stop` (conserva volúmenes)
```
Guardas: solo la copia con `ENTORNO=STAGING_LOCAL`; aborta si alguna variable apunta a `*.supabase.co`, si hay puertos ocupados
por otro proceso o si ya hay otro `functions serve`; cuenta los contenedores MatMax antes y después (no los toca).
`/staging-inicio` (`supabase/scripts/staging_web_local.py`, solo `127.0.0.1`) guarda la conexión local y el carrito; **no**
rellena el formulario ni toca la verificación.

## 4. Resultado (2026-12-03)
| Comprobación | Resultado |
|---|---|
| Token falso con la clave secreta real | **403**; Cloudflare `invalid-input-response` |
| Navegador automatizado + clic humano | Rechazado por Cloudflare (esperado) |
| Navegador habitual de la propietaria | Widget **«Success!»** |
| Orden | **MCP-2026-000596**, `recibida`, pago `pendiente`, reserva 3 días |
| Importes | TAZA-001 · 1 × 500,00 · ITBIS 18 % 90,00 · total **590,00** · aporte 50 % 250,00 (fórmulas conformes) |
| Órdenes creadas en la ventana de la prueba | **1**; 1 sola orden por clave de idempotencia |
| Inventario | 5 unidades, 1 reservada = cantidad de las órdenes recibidas |
| Peticiones a `*.supabase.co` | 0 |

**Incidencia F-FIN-5**: la regresión «real-local» lanzada después contra Staging **vació** las tablas de la tienda y
`auth.users` (lo hacen `store_audit` y `rbac_audit` al preparar sus datos). Se perdieron datos **sintéticos**, entre ellos las
órdenes 000596 y 000360 (iOS); la evidencia de arriba se registró antes. No había copia de datos de Staging. Corrección:
`validar_todo.py` bloquea esos pasos contra Staging salvo `STAGING_REINICIO_AUTORIZADO=1` tras un respaldo, y se tomó un
respaldo de datos (`~/MCP930-respaldos-tienda/20261203-070549-turnstile/staging-datos-*.dump`).

## 5. Repetición con el procedimiento reproducible (2026-12-03, tras F-FIN-5)
`staging_turnstile_humano.sh iniciar` → compra humana en el navegador habitual → `verificar`: **PASS**.
Orden **MCP-2026-000740** (TAZA-001, 1 × 500,00, ITBIS 90,00, total 590,00, aporte 250,00, reserva 3 días): Edge con la clave secreta
REAL, exactamente 1 orden nueva, importes F1-F6 conformes, total = suma de líneas, reserva sin sobreventa, sin claves de idempotencia
duplicadas, 0 peticiones a `*.supabase.co`. Evidencia conservada en
`~/MCP930-respaldos-tienda/20261203-070549-turnstile/staging-datos-orden-000740-*.dump` (con SHA256SUMS).

## 6. Pendiente
Widget real **en la app nativa** con un humano (`localhost` en `EXPO_PUBLIC_SITE_URL`) y en un iPhone físico.
