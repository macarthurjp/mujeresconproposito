# Tienda Solidaria · Aceptación del propietario (checklist único)

> Entorno: **Demo** (datos sintéticos) en el Mac, accesible solo por Tailscale. No hay producción. No sale ningún correo real.
> Cuentas: `~/mcp930-demo/CUENTAS-DEMO.txt` (superadministración `demo-super@test.local`; colaboradoras `demo-colab-costura@test.local` y
> `demo-colab-manos@test.local`; la contraseña común está en ese archivo).

## 0. Antes de empezar
- [ ] El Mac encendido, con Docker Desktop abierto y Tailscale conectado.
- [ ] El iPhone y el Android con Tailscale conectado a la misma cuenta.
- [ ] Si algo no responde, seguir «Recuperar los servicios de demostración» (abajo).

### Recuperar los servicios de demostración (tras reiniciar el Mac o en una sesión nueva)
Qué sobrevive: cerrar VS Code **no** detiene nada. Reiniciar el Mac detiene el servidor web y el Edge Runtime. Los demás contenedores de
Demo vuelven solos al abrir Docker Desktop (`unless-stopped`); al abrirlo también arrancan contenedores de otros proyectos, y no hay que tocarlos.

1. Abrir **Docker Desktop** y esperar a que esté listo. Abrir **Tailscale** y conectarse.
2. Supabase Demo, solo si `docker ps | grep supabase_db_mcp930-demo` no muestra nada (nunca `supabase start` a secas: expondría los puertos fuera de 127.0.0.1):
   ```bash
   cd ~/Developer/MCP930
   PATH=$PWD/supabase/scripts/docker-loopback:$PATH supabase start --workdir ~/mcp930-demo -x studio,imgproxy,vector,logflare,postgres-meta,supavisor
   ```
3. Edge Runtime (funciones de órdenes y avisos; su política de reinicio es `no`): `docker start supabase_edge_runtime_mcp930-demo`
4. Web de pruebas, solo si `lsof -iTCP:4190 -sTCP:LISTEN` no muestra nada:
   ```bash
   cd ~/mcp930-demo/web && DEMO_URL=https://mcs-macbook-pro.tail3b2c0f.ts.net \
     DEMO_KEY="$(grep '^ANON_KEY=' ../demo.env | cut -d= -f2-)" nohup node servidor-web-demo.js > servidor-web-demo.log 2>&1 &
   ```
5. Tailscale Serve: `/Applications/Tailscale.app/Contents/MacOS/Tailscale serve status` debe mostrar `:443 → 127.0.0.1:59321` y
   `:8443 → 127.0.0.1:4190` (tailnet only). La configuración persiste; si faltara:
   `… Tailscale serve --bg --https=443 http://127.0.0.1:59321` y `… Tailscale serve --bg --https=8443 http://127.0.0.1:4190` (nunca Funnel).
6. Comprobar (todo debe dar 200):
   ```bash
   H=https://mcs-macbook-pro.tail3b2c0f.ts.net; K="$(grep '^ANON_KEY=' ~/mcp930-demo/demo.env | cut -d= -f2-)"
   curl -s -o /dev/null -w "web %{http_code}\n" $H:8443/tienda.html
   curl -s -o /dev/null -w "auth %{http_code}\n" $H/auth/v1/health -H "apikey: $K"
   curl -s -o /dev/null -w "storage %{http_code}\n" $H/storage/v1/bucket -H "apikey: $K" -H "Authorization: Bearer $K"
   curl -s -o /dev/null -w "funciones %{http_code}\n" -X OPTIONS $H/functions/v1/submit-store-order
   ```
RC8 (`mcp930-mcp930-rc8`, 58321) no hace falta para la aceptación.

**URLs (solo dentro de Tailscale)**
- Tienda: https://mcs-macbook-pro.tail3b2c0f.ts.net:8443/tienda.html
- Administración: https://mcs-macbook-pro.tail3b2c0f.ts.net:8443/tienda-admin.html
- Portal del colaborador: https://mcs-macbook-pro.tail3b2c0f.ts.net:8443/mi-tienda.html

## 1. Recorrido del comprador (web, iPhone y Android)
- [ ] Abrir la tienda (app: Más › Apóyanos › Visitar la tienda). Se ven 26 artículos con fotos.
- [ ] Buscar «agenda». Buscar también un número de orden copiado de la app (con guiones): debe encontrarlo.
- [ ] Abrir un artículo con tallas o colores, elegir la opción y añadir 2 unidades al carrito.
- [ ] Carrito: el subtotal, el ITBIS 18 % y el total son correctos.
- [ ] Formulario: nombre, apellido, teléfono con país y consentimiento. El teclado no tapa el campo.
- [ ] Enviar: aparece «Pedido recibido» con su número MCP-2026-…
- [ ] Descargar o compartir el PDF.
- [ ] «Volver a la tienda» y después «Atrás»: sale de la tienda, no vuelve al artículo comprado.

## 2. Recorrido de administración (web, iPhone y Android)
- [ ] Entrar como superadministración (app: Más › mantener pulsado el pie «Mujeres con Propósito 930 a.s.b.l.» › Administración).
- [ ] Tienda Solidaria › Órdenes: buscar la orden del §1 por su número.
- [ ] Abrir la ficha (en Android, el título queda debajo de la barra de estado), «Marcar en proceso», confirmar.
- [ ] Compartir el PDF de la orden. Cerrar la ficha (en Android también con «Atrás»).
- [ ] Artículos: buscar por nombre o código y revisar un artículo pendiente de aprobación (sin aprobar si no se quiere cambiar Demo).
- [ ] Cerrar sesión.

## 3. Recorrido de la colaboradora (web, iPhone y Android)
- [ ] Entrar como `demo-colab-costura@test.local` (app: tienda › icono de persona; web: mi-tienda.html).
- [ ] Panel: pendientes de pago, por entregar, ventas y aporte solidario (con texto grande, el importe pendiente baja de línea).
- [ ] Pedidos y ventas: ver la orden del §1 (solo su parte).
- [ ] Mis artículos: abrir uno, revisar el formulario y cancelar sin guardar.
- [ ] Cerrar sesión.

## 4. Comprobaciones por dispositivo
**iPhone físico (TestFlight 1.1.0 (8))**
- [ ] Recibir la actualización: abrir la app, cerrarla del todo y volver a abrirla (la OTA se descarga en el primer arranque y se aplica en el segundo). Al final de Más debe aparecer «Versión 1.1.0 · actualización 11 dic 2026, …» (la OTA `674f0517`); si aparece una fecha anterior, cerrar y abrir otra vez.
- [ ] Modo avión dentro de la tienda: «No pudimos conectar con el servidor. Revisa tu conexión.» y «Reintentar» funciona al quitarlo.
- [ ] Recorridos §1, §2 y §3.

**Android físico**
- APK: `~/MCP930-respaldos-tienda/20261211-cierre-tecnico/evidencias/android/app-debug-20261211.apk` (copia también en `mobile/android/app/build/outputs/apk/debug/app-debug.apk`).
- Es una compilación **debug**: carga el código desde Metro en el Mac, así que necesita cable USB (o `adb` por red) y Metro en marcha:
  1. Activar la depuración USB en el teléfono. `adb install -r <apk>`.
  2. `adb reverse tcp:8081 tcp:8081 && adb reverse tcp:59321 tcp:59321 && adb reverse tcp:4190 tcp:4190`.
  3. Desde `mobile/`: `EXPO_PUBLIC_APP_ENV=testflight EXPO_PUBLIC_SITE_URL=http://127.0.0.1:4190 EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:59321 EXPO_PUBLIC_SUPABASE_ANON_KEY=<ANON de ~/mcp930-demo/demo.env> npx expo start --port 8081`.
- Para instalar sin Mac haría falta una compilación *preview/release* con el código incluido (no autorizada todavía).
- [ ] Recorridos §1, §2 y §3, con el botón «Atrás» del sistema en cada pantalla.

## 5. Observaciones conocidas (no se corrigen en este ciclo)
- Android: los diálogos del sistema no se cierran con «Atrás» (hay que pulsar un botón) y usan el turquesa de Material, igual que el pulgar de los interruptores (tema nativo).
- Web/app: «3 pendientes de pago» en el portal abre la lista completa de pedidos, sin filtrar.
- No probado: TalkBack interactivo, y cortar la red justo durante el envío de un pedido en Android (el servidor ya impide duplicados con la misma clave).

## 6. Resultado
- [ ] Aceptado sin observaciones · [ ] Aceptado con observaciones (anotarlas) · [ ] No aceptado.
