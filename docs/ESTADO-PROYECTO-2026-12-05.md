# MCP930 · Estado del proyecto al cierre de sesión — 5 de diciembre de 2026

Documento de continuidad. Producción **NO-GO**. DR-10 abierto. No contiene credenciales.

## Ramas, commits y remotes

| Rama | HEAD | Dónde |
|---|---|---|
| `feature/tienda-solidaria` (desarrollo) | ver `git log -1` (último trabajo funcional `795c7b3`) | local + `development` |
| `audit/professional-2026-12-05` (auditoría, NO fusionar) | `608da5c` | local + `development` |
| `main` | sin cambios | — |

- Remote privado autorizado: `development` → `github.com/macarthurjp/mcp930-development` (privado).
- Remote `origin` → repositorio **público**: no hacer push nunca con este trabajo.
- Sin merge, sin PR, sin force push.
- El checkout de auditoría `/private/tmp/MCP930-audit-20261205` es temporal; todo su trabajo está en la rama `audit/professional-2026-12-05` y en el respaldo de cierre (ver abajo). Puede desaparecer al reiniciar el Mac sin pérdida.

## Respaldo de cierre

`~/MCP930-respaldos-tienda/20261205-1841-cierre-sesion/` (permisos 700, solo local, nunca a GitHub). Instrucciones en `RESTAURAR.md` dentro de esa carpeta; integridad en `SHA256SUMS.txt`.

## Estado completado

- Tienda Solidaria: desarrollo web y móvil (catálogo, carrito, checkout, portal de colaboradoras, administración, avisos, aportes, PDF de pedidos).
- Rediseño móvil M5: aceptación visual 31/31, diseño congelado; ajustes posteriores pedidos por el propietario aplicados (web y app alineadas).
- iOS 1.1.0 Build 8 en TestFlight interno (canal `testflight`, runtime 1.1.0, aislado de producción). Última OTA al canal `testflight`: `6faf3f09-e8c3-46c3-ab4b-01e53b772ac8`.
- Tailscale privado HTTPS (solo tailnet, Funnel desactivado).
- Supabase Demo (puerto 59321): 25 artículos publicados, 9 cuentas sintéticas, 23 órdenes, 0 liquidaciones. Migraciones Demo hasta 20261218 (aplicada solo en Demo).
- Pruebas: 94/94 web focalizadas, 27/27 Jest, 52/52 Node (auditoría); compilación iOS satisfactoria; lint y `tsc` PASS.
- Auditoría: correcciones web de accesibilidad y rendimiento; corrección de imágenes del catálogo Demo (respaldo previo incluido).
- Último cambio: botón de acceso de colaboradoras en la cabecera de la tienda web (`795c7b3`), igual que en la app.

## Avance 2026-12-06

- Tras el reinicio, Docker no arrancó solo: se abrió Docker Desktop y los contenedores volvieron (datos intactos: 25 / 9 / 23).
  **`supabase_edge_runtime_mcp930-demo` tiene política de reinicio `no`**: hay que arrancarlo a mano (`docker start supabase_edge_runtime_mcp930-demo`);
  sin él no se pueden enviar pedidos (`submit-store-order`) ni avisos de la tienda.
- Recorrido autenticado de la web (demo privada por Tailscale) con las 7 cuentas de personal y las 2 colaboradoras, en escritorio (1280) y móvil (390):
  todas las pestañas cargan, sin errores de JavaScript ni respuestas HTTP de error; cada rol ve solo sus pestañas; una colaboradora que abre la
  administración se redirige a su portal. Solo navegación (sin acciones que cambien datos).
- Defectos encontrados y corregidos (`7391899`): «nullnull» en Perfil del portal; códigos técnicos de permisos en Configuración; etiquetas
  «vendedores» en el catálogo de permisos (migración `20261219100000`, solo Demo); desbordamiento de 36 px de Configuración en móvil.
- Web: 98 pruebas PASS (78 omitidas: requieren backend real); harness de base de datos 88/88.

### Recorrido de acciones en la Demo (2026-12-06, tarde)

Copia previa de la Demo: `~/MCP930-respaldos-tienda/20261206-1801-demo-antes-acciones/` (RESTAURAR.md dentro).
Ciclo completo por la web privada, sin errores de JavaScript ni HTTP (salvo el 401 corregido):
colaboradora crea «Vela aromática DEMO-ACC» con foto y pide publicación → Catálogo aprueba con aporte 15 % → comprador
(móvil) pide 2 velas + 1 gorra: MCP-2026-000024, RD$ 1,982.40, aporte RD$ 291.00 → Pedidos: en proceso, pago confirmado,
entregada (existencias descontadas, reservas liberadas) → colaboradora: avisos, detalle y PDF → Tesorería prepara
LIQ-V0001-000007 → quien la preparó NO puede validarla (doble validación OK) → otra persona valida → cobro con
justificante → validación del cobro por otra persona → liquidación cerrada.
Defectos corregidos (`1226df7`, OTA testflight `ab20625d`): «Ver pedido» desde un aviso no abría el pedido (web y app);
la colaboradora no podía procesar la cola de avisos (migración `20261220100000`, solo Demo); PDF de 6 MB y contacto
repetido; «Parcialmente conciliada» con todo cobrado → «Cobrada · lista para cerrar».
La Demo queda con estos datos de prueba (26 artículos publicados, 24 órdenes, LIQ-V0001-000007 cerrada).

### Segunda ronda de acciones (2026-12-06, tarde)

Copia previa: `~/MCP930-respaldos-tienda/20261206-1825-demo-antes-ronda2/`. Validado sin defectos funcionales: rechazo de
artículo con motivo → corrección y reenvío; prórroga de reserva (+48 h); cancelación de operación (existencias devueltas);
reembolso parcial por líneas con reposición (RD$ 2,124, aporte ajustado RD$ 450); cobro rechazado por la segunda persona;
invitación de colaboradora → contraseña → aceptación → portal (Librería Fe y Vida, V0003, ahora activa); revocación de
invitación (Café Cosecha; el servidor rechaza una invitación revocada); correo de contacto editado (sale en el PDF) y restaurado.
Corregido (`93e162f`, OTA testflight `b6274ea4`): «Volver» en vez de «Cancelar» junto a «Cancelar operación/orden»; doble
punto en la vigencia de la invitación.
Notas de la Demo (no son defectos del producto): la plantilla de invitación en español (`supabase/templates/invite.html`) no
está cargada en la Demo (llega «You've been invited»); el enlace de la invitación redirige a 127.0.0.1 (lista de redirección
de la Demo). **Riesgo (RESUELTO el 2026-12-06, ver más abajo):** la Demo publicaba API 59321, base de datos 59322 y buzón 59324 en todas las interfaces
(alcanzables desde la wifi y la tailnet; la base usa la contraseña por defecto). RC8 solo escucha en 127.0.0.1. Corregirlo
exige reiniciar la Demo: pendiente de autorización.
Observación para decidir: el PDF de una orden con reembolso parcial sigue mostrando el total original, sin los reembolsos.

### Regla de reembolsos del propietario (2026-12-06, noche)

«El refund debe de manejarlo el colaborador e informar a MCP; el aporte ya pagado no se devuelve, se deduce del futuro aporte.»
Implementado (decisiones REE-2 y REE-3 en `TIENDA-DECISIONES-APROBADAS.md`; migración `20261221100000`, solo Demo, copia previa
`~/MCP930-respaldos-tienda/20261206-1854-demo-antes-reembolso-colaborador/`). Probado en la Demo por la web: Costura Esperanza
registra el reembolso de 1 vela de MCP-2026-000024 (RD$ 531, aporte RD$ 67.50 ya pagado → crédito); MCP930 recibe el aviso;
Tesorería prepara LIQ-V0001-000008: aporte RD$ 220 − crédito RD$ 67.50 = neto RD$ 152.50 (pendiente de validación por otra persona).
Harness 91/91, web 98 PASS, app 55/55 + `tsc` + lint.

Decisiones del propietario aplicadas a continuación (2026-12-06):
- **O-14 revisada:** reembolsos parciales del colaborador permitidos solo por unidades completas (el servidor rechaza importes libres).
- **Puertos de la Demo cerrados (riesgo resuelto):** copia previa `~/MCP930-respaldos-tienda/20261206-1928-demo-antes-puertos-loopback/`
  (BD + Storage). La Demo se paró conservando los volúmenes y se arrancó con el envoltorio DR-35 (`supabase/scripts/docker-loopback`):
  59321, 59322 y 59324 escuchan solo en 127.0.0.1; desde la wifi (192.168.86.189) y la tailnet (100.102.59.15) están cerrados.
  Datos idénticos antes y después (26 artículos, 11 usuarios, 26 órdenes, 8 liquidaciones, migración 20261221). Tailscale, la web
  4190, el inicio de sesión y las funciones siguen funcionando.
- **PDF con reembolsos:** total del pedido, cada reembolso y total final (web y app, portal y administración); comprobado con los PDF
  reales de MCP-2026-000024 (1,982.40 − 531.00 = 1,451.40) y MCP-2026-000026 (3,009.00 − 2,124.00 = 885.00; aporte interno 187.50).

Pasada de acciones en la app iOS (simulador, Demo, 2026-12-06; commit `5a2a115`, OTA testflight `a3178db5`):
compra MCP-2026-000027 (RD$ 3,897; colaboradores V0001 y V0003) → demo-pedidos confirma el pago y marca entregada →
demo-colab-costura registra en la app el reembolso de 1 taza (RD$ 649; aporte reducido RD$ 110; existencias repuestas) →
demo-tesoreria-valida valida LIQ-V0001-000008 (preparada por Elena; desglose «Aporte RD$ 220 − crédito descontado RD$ 67.50»),
registra el cobro RD$ 152.50 (TRF-IOS-008) y adjunta el justificante → demo-super-finanzas valida el cobro (no lo registró) y cierra
la liquidación (estado `confirmada`) → la colaboradora la ve «Liquidada» con el crédito descontado. Comprobado en la BD en cada paso.
Correcciones: (1) los diálogos del detalle de orden de la administración no aparecían en iOS (Modal raíz detrás de la hoja): nunca
se podía confirmar un pago desde la app; (2) «Validar cobro» pide confirmación; (3) números de liquidación/pedido sin cortes a mitad;
(4) «Registrar cobro» oculto cuando la liquidación está cubierta; pendiente 0 ya no en rojo. Nota: tesorería «prepara» no tiene
permiso para validar cobros (correcto por diseño); validar exige `settle` y ser otra persona que quien registró el cobro.

Acciones financieras menores en la Demo (web + app iOS, 2026-12-06; copia previa `~/MCP930-respaldos-tienda/20261206-2210-demo-antes-finanzas-menores/`):
- LIQ-V0003-000002: Elena anula cobros propios sin validar (TRF-DEMO-LIB, TRF-FM-01); Fernando valida TRF-FM-02 (con confirmación);
  Elena NO puede anular un cobro validado (ni en pantalla ni en el servidor); el superadministrador de finanzas sí → la liquidación
  vuelve a «Validada · pendiente de cobro». Nuevo cobro 400 validado; ajuste por diferencia 48.65: aprobar sin evidencia rechazado por
  el servidor; rechazado por Fernando; propuesto y retirado por Elena; propuesto con evidencia y aprobado → cerrada (`confirmada`).
- LIQ-V0004-000006: validada, cobro de 600 sobre 562.80 → exceso 37.20 que impide cerrar; ajuste «exceso a crédito» con evidencia,
  aprobado → cerrada; crédito de Café Cosecha 312.00 → 349.20 (se descontará solo en su próxima liquidación).
- LIQ-V0001-000001: devuelta por Fernando, reenviada por Elena (sigue sin poder validarla ella), descartada por Elena.
- LIQ-V0002-000004: ajuste propuesto en la web y rechazado desde la app iOS.
- Informes: los 10 tipos exportados a Excel y PDF (20 exportaciones auditadas); recuentos cuadrados con la BD; importes numéricos,
  sin «vendedor», sin teléfonos, sin null/NaN.
Defectos corregidos: (1) el informe «Ajustes por colaborador» y la pantalla «Créditos y ajustes» omitían los créditos nacidos de un
exceso (JOIN con pedido) y su total se quedaba corto → migración `20261222100000` (solo Demo y clones; harness 91/91 con prueba nueva en
RC7-C02); (2) fichero exportado «…-vendedores-…» → «…-colaboradores-…»; «Sin vendedor» → «Sin colaborador»; (3) la web ofrecía
«Cerrar liquidación» con saldo pendiente, «Aprobar» sin evidencia y «Validar cobro» sin justificante (el servidor lo rechazaba) → ya no;
(4) «Validar cobro» en la web pide confirmación; (5) «Registrar cobro» oculto sin pendiente (web y app); (6) app: rechazar ajustes y
rechazar cobros sin justificante, estados de ajuste con etiqueta. Pruebas: web 99 PASS (prueba nueva), app 56/56, harness 91/91.

iPhone SE, accesibilidad y avisos (simulador «MCP930 SE» + web a 375 px, 2026-12-06; copia previa `~/MCP930-respaldos-tienda/20261206-2340-demo-antes-avisos/`):
- iPhone SE: título «Tienda Solidaria» tapado por los botones de la barra → ancho máximo y letra ajustada; tarjetas de «Mi tienda» con
  palabras partidas («Aviso/s nuev/os») → anchos iguales medidos; número de pedido partido → una línea; acceso: tecla «Siguiente»
  del correo pasa a la contraseña (el teclado la tapaba) y sin corrector en el correo. El subtítulo del menú web cabe a 375 px (resuelto).
- Texto dinámico máximo (AX5): el texto de lectura crece sin límite; se acotan botones de la barra (1,2×), botones y barra de compra
  (1,35×), títulos y cifras (1,6×); las tarjetas de «Mi tienda» se apilan. Antes la barra de compra tapaba la ficha y el precio salía
  cifra a cifra.
- Avisos: (1) todos los avisos de reembolso decían «Total 0.00 DOP» (y el correo al colaborador «reembolso de RD$ 0.00») porque se
  generaban antes de calcular el importe → migración `20261223100000` (lectura del reembolso terminado al confirmar); comprobado con un
  reembolso real en la Demo (649.00 / aporte 110.00) y en la app; (2) liquidación descartada: nuevo aviso en la app y, si ya se había
  pedido el aporte, correo «Liquidación anulada»; (3) «tirar para actualizar» en Notificaciones no recargaba los avisos de la tienda.
  Los avisos de la tienda no usan push (correo + bandeja de la app): «Ver pedido» abre el detalle correcto.
- CSV del colaborador (web y app): unidades e importe reembolsados por línea, sección «Reembolsos» con su efecto en el aporte; en la
  app, estados con su texto y «Crédito descontado» en liquidaciones.
Pruebas: harness 92/92 (M8-01 nueva), app 57/57, web 99 PASS, plantillas de correo 10/10.

## Estado pendiente

> **Actualizado el 2026-12-11 (cierre técnico): ver `docs/TIENDA-CIERRE-TECNICO-2026-12-11.md`.** Sustituye las líneas anteriores sobre Android y migraciones.

- **Desarrollo: cerrado.** Sin funcionalidades pendientes ni defectos técnicos abiertos (DEF-01, DEF-02, DEF-03 y Android-01 a 04 corregidos, commit `562b937`).
- Android: **compilado (debug local) y validado en emulador** (comprador, administración, portal, sesión, texto grande, conexión). Falta un dispositivo físico y las compilaciones de producción.
- iOS: validado en simulador. Falta la aceptación en un iPhone real con TestFlight (OTA `674f0517` publicada).
- Migraciones `20261217100000` a `20261223100000` (7): **aplicadas a RC8** el 2026-12-11 (AUT-03). RC8 en `20261223100000`. E2E reales bloqueados (Docker sin red para una instancia aislada).
- Commit `562b937` en `development`; OTA testflight `674f0517`. Aceptación: `docs/TIENDA-ACEPTACION-PROPIETARIO.md`.
- Validación contable DR-10.
- Aceptación final del propietario y autorización de publicación.
- Imágenes aprobadas para 3 artículos Demo (juego de pulseras, taza de viaje, polo).

La auditoría integral **no está completada ni certificada**.

## Entornos y accesos

| Servicio | Puerto / URL | Arranque | ¿Sobrevive al cerrar VS Code? |
|---|---|---|---|
| Supabase Demo | `127.0.0.1:59321` | Docker (`unless-stopped`; edge runtime NO: arrancar a mano) | Sí |
| RC8 protegida (no tocar) | `127.0.0.1:58321` | Docker (`unless-stopped`) | Sí |
| Web demo privada (usada por TestFlight) | `127.0.0.1:4190` → `https://mcs-macbook-pro.tail3b2c0f.ts.net:8443` | `~/mcp930-demo/web/servidor-web-demo.js` (proceso independiente) | Sí (no sobrevive a un reinicio del Mac) |
| API demo para TestFlight | `https://mcs-macbook-pro.tail3b2c0f.ts.net` → 59321 | `tailscale serve` (persistente) | Sí |
| Web principal local (→ RC8) | `127.0.0.1:4180` | lanzada por Codex dentro de VS Code | **No** |
| Web de auditoría (→ Demo) | `127.0.0.1:4181` | lanzada por Codex dentro de VS Code | **No** |
| Metro / Expo | `127.0.0.1:8081` (`expo start --localhost`, checkout principal) | independiente | Sí (no hace falta para TestFlight) |

- **Demo solo en 127.0.0.1.** Si alguna vez hay que volver a crearla con `supabase start`, NUNCA directamente (vuelve a publicar en
  0.0.0.0): desde el repositorio,
  `PATH="$PWD/supabase/scripts/docker-loopback:$PATH" supabase start --workdir ~/mcp930-demo -x studio,imgproxy,vector,logflare,postgres-meta,supavisor > ~/mcp930-demo/informe/start-loopback.log 2>&1`
  y después las funciones: `nohup supabase functions serve --workdir ~/mcp930-demo --env-file ~/mcp930-demo/.env.funciones.demo > ~/mcp930-demo/informe/edge.log 2>&1 &`.
  Tras un reinicio normal del Mac basta con Docker Desktop (los contenedores conservan 127.0.0.1) y `docker start supabase_edge_runtime_mcp930-demo`.
- El Mac debe estar encendido, despierto y conectado a Tailscale para que el Build 8 funcione en el iPhone.
- Simulador autorizado: MCP930 M1 `6F08634C-FEBC-462D-9958-23C28B38DCFB` (también «MCP930 SE»).
- Cuentas de demostración: `~/mcp930-demo/CUENTAS-DEMO.txt` (no copiar sus credenciales a documentos ni chats).
- Configuración de la web demo: `~/mcp930-demo/demo.env`.

### Reiniciar servicios en la próxima sesión

```sh
# Docker Desktop abierto → los contenedores Demo y RC8 arrancan solos.
# Web demo privada (si no responde en 4190):
# DEMO_URL = host Tailscale (no 127.0.0.1); DEMO_KEY = ANON_KEY de demo.env (nunca SERVICE_ROLE_KEY).
cd ~/mcp930-demo/web && DEMO_URL=https://mcs-macbook-pro.tail3b2c0f.ts.net \
  DEMO_KEY="$(grep '^ANON_KEY=' ../demo.env | cut -d= -f2-)" nohup node servidor-web-demo.js >/tmp/web-demo.log 2>&1 &
# Tailscale: la app abierta y conectada; `tailscale serve status` debe mostrar 443→59321 y 8443→4190.
# Web de auditoría (4181, Demo) y web principal (4180, RC8): solo si se necesitan, desde el checkout correspondiente:
python3 -m http.server 4181 --bind 127.0.0.1       # checkout de auditoría
npx http-server -p 4180 -a 127.0.0.1 -c-1           # checkout principal
```

## Punto de reanudación

1. Comprobar `git status` limpio en `feature/tienda-solidaria` y que local = `development`.
2. Comprobar servicios (tabla anterior) y abrir TestFlight en el iPhone.
3. Recoger los comentarios del propietario sobre TestFlight y la web privada.
4. Continuar con los pendientes en este orden: validación autenticada de la administración web → portal de la colaboradora → iOS completo → DR-10 → (con espacio) Android.

**Pausa 2026-12-06 (noche):** el propietario prueba en local por TestFlight (Demo + Tailscale, sin servidor en la nube: lo rechazó). Copia de fin de día verificada (SHA256 OK): `~/MCP930-respaldos-tienda/20261207-fin-dia-pruebas-local/` (BD Demo, imágenes, bundle de código d2b3c3c). Siguiente paso: anomalías que reporte el propietario.
