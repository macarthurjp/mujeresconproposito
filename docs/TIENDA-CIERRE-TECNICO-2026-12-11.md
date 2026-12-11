# Tienda Solidaria · Cierre técnico definitivo (2026-12-11)

> Rama `feature/tienda-solidaria`: commit `562b937` con push a `development` (AUT-01). OTA testflight `674f0517` (AUT-02).
> RC8 migrada a `20261223100000` (AUT-03, ver §8). Producción sin modificar y **NO-GO**. DR-10 abierto.

## 1. Qué se cambió en el código

| Origen | Cambio | Tipo |
|---|---|---|
| Auditoría `608da5c` (integración selectiva, sin evidencias ni merge de la rama) | Accesibilidad web (landmarks `main`, `meta description`, `viewport` sin `maximum-scale`, contraste `--soft` y #873a33, ids y nombres en los campos de búsqueda, banner `role="region"`); limpieza móvil (`ui.tsx`, dependencia de `useCallback` en `tienda-gestion.tsx`) | Web + JS |
| Excluido de `608da5c` | Color del botón «Unirme» de la tarjeta de Reuniones (#a64b43 ya cumple AA, 5.66:1; la tarjeta de producción no se toca) | — |
| Corregido de `608da5c` | La auditoría quitaba el `aria-label` y el texto alternativo de las tarjetas del catálogo web: el lector anunciaba «-10 %» antes del nombre (8 pruebas lo detectaron). Se restauran esas dos líneas | Web |
| DEF-01 | Prueba Jest «solo consulta»: espera el número tal como se muestra (`LIQ‑0001` con guion no separable U+2011) y comprueba que no aparece partido | Prueba |
| DEF-02 | `textoBusqueda` (web `tienda-core.js`, app `tienda-pure.ts`): NFKC, guiones Unicode → «-», quita invisibles, espacios especiales → espacio. Se usa en todas las búsquedas de órdenes, artículos, colaboradores y categorías (web admin, portal, app pública, admin y selectores) | Web + JS |
| Android-01 | Tras «Volver a la tienda» (confirmación, carrito vacío y artículo no disponible), «Atrás» volvía al artículo comprado (se apilaba otro catálogo). Ahora vuelve al catálogo existente (`POP_TO index`) o lo abre si no está. También afecta a iOS | JS |
| Android-02 | La ficha de una orden en Administración › Tienda quedaba bajo la barra de estado (modal propio). Ahora usa `SheetModal` como el resto de hojas | JS |
| Android-03 | Con texto grande, «Pendiente (todas las fechas)» y el importe se tocaban en el portal. Ahora el importe pasa a la línea siguiente si no cabe | JS |
| Android-04 | Sin conexión, la app mostraba «fetch failed: java.net.ConnectException …» (en iOS «Network request failed»). Ahora: «No pudimos conectar con el servidor. Revisa tu conexión.» (`errores-red.ts`, también en los errores al guardar artículos) | JS |
| DEF-03 | `20261218100000` registrada en `schema_migrations` de **Demo** tras verificar en una copia desechable que su esquema ya estaba aplicado (definiciones y permisos idénticos). Demo: 33 migraciones, igual que el repositorio | Solo Demo |

**Todo el código móvil cambiado es JavaScript:** ni `package.json`, ni `app.json`, ni plugins, ni código nativo. Basta una OTA al canal `testflight` (runtime 1.1.0); no hace falta una compilación iOS nueva.

## 2. Pruebas (2026-12-11)

| Suite | Resultado | Nota |
|---|---|---|
| TypeScript (`tsc --noEmit`) | PASS (0 errores) | |
| ESLint app (`eslint src --quiet`) | PASS (0 errores) | La web no tiene linter configurado: N/A |
| Node (`npm test`) | PASS 61/61 | +3 DEF-02, +1 errores de red |
| Jest | PASS 27/27 | DEF-01 corregido |
| Web Playwright (simulada, 7 specs) | PASS 99/99 | +2 DEF-02; las 2 nuevas fallan con el código anterior |
| Deno (funciones de la tienda) | PASS 17/17 | Copia de Demo idéntica al repositorio |
| SQL harness, base emulada desechable | PASS 92/92 | 21 omitidas por diseño (necesitan el esquema central real) |
| SQL harness, copia desechable de RC8 + 7 migraciones | PASS 113/113, 0 omitidas | Incluye financieras y RLS |
| RBAC central (`build_full.sh`, base desechable) | PASS 107/107 | |
| Integridad de datos en la copia de RC8 | PASS | Conteos y md5 de órdenes idénticos antes y después |
| E2E reales (`tienda-real-*.spec.js`) | NOT RUN | Escriben con la clave de servicio en RC8, que no se puede modificar. Lo afectado lo cubren la suite simulada y el E2E Android en Demo |
| Producción (solo lectura) | PASS | Sin tablas de la tienda (PGRST205) |
| Exportación OTA iOS (perfil testflight) | PASS | Backend Tailscale; la única referencia a producción es la constante del bloqueo (`entorno.ts`) |

## 3. Android (compilación local, 2026-12-11)

- **Compilación:** `expo prebuild -p android --clean` + `./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a`. BUILD SUCCESSFUL en 10 min 16 s (801 tareas). Gradle 9.4.1, JBR de Android Studio, SDK 36/37, NDK 27.1, nueva arquitectura y Hermes. APK debug de 97 MB, desde el código de hoy (no se usa nada de noviembre).
- **Compatibilidad:** `expo-widgets` no añade nada al manifiesto Android (solo iOS). Liquid Glass usa superficie opaca en Android. `expo-updates` está presente: una compilación debug carga JS desde Metro.
- **Disco:** de 25 GB libres a 14 GB (Gradle 4.8 GB, `mobile/android` 1.4 GB, compilaciones de módulos en `node_modules/*/android/build` ≈ 2 GB). Hoy hay 15 GB libres. No se borró nada; se puede regenerar todo.
- **Dispositivo:** emulador `MCP930_Large` (Android 17, 1344×2992) con Metro y Demo (`adb reverse` 8081/4190/59321; las imágenes llegan por Tailscale).
- **Flujos validados con Maestro (evidencias en el respaldo):**
  - **Comprador:** Más › Apóyanos › tienda, búsqueda, detalle, «Atrás», carrito, formulario con teclado (no tapa el campo), teléfono con país, consentimiento, Turnstile, orden creada en Demo (MCP-2026-000028, total 1,628.40 DOP correcto), PDF compartido por la hoja de Android.
  - **Administración:** acceso oculto, login, Tienda Solidaria, búsqueda por número, ficha, «Marcar en proceso» (persistido en Demo), «Atrás» cierra la hoja, artículos y revisión.
  - **Portal:** cierre de sesión, login de colaboradora, panel, pedidos y ventas, mis artículos, editor (hoja con márgenes seguros) y «Atrás».
  - **Sesión:** sin «Recordarme», al reiniciar la app se vuelve a pedir el acceso (correcto). Un enlace profundo a `/admin/tienda` sin sesión lleva al login.
  - **Texto grande (escala 1.3):** catálogo, detalle y portal correctos tras Android-03.
  - **Conexión:** sin backend, mensaje comprensible y «Reintentar» recupera el catálogo. Con la sesión en curso, el catálogo sigue en caché.
  - **Estabilidad:** 0 cierres, 0 ANR y 0 errores JS en la sesión.
- **Observaciones menores (sin cambio, no bloquean):**
  - Los diálogos del sistema (`Alert`) no se cierran con «Atrás» y usan el turquesa de Material. Es el comportamiento estándar de React Native; cambiarlo afecta a más de 60 diálogos o al tema nativo (requiere compilación).
  - El interruptor muestra el pulgar en turquesa: tema nativo.
  - «3 pendientes de pago» abre la lista completa de pedidos, no filtrada. Ocurre igual en iOS.
- **No probado en Android:** envío de una orden con la conexión cortada a mitad. Sin root no se puede cortar una conexión abierta, y no se detuvo Demo porque el propietario puede estar usándolo. Lo cubren el reintento con la misma clave (Deno, SQL y web E2E) y el `idem` del carrito. Tampoco se probó TalkBack de forma interactiva (las etiquetas de accesibilidad se verificaron en el árbol de la interfaz) ni un dispositivo físico Android.
- **Datos de Demo creados:** órdenes MCP-2026-000028 a 000033 (sintéticas). La 28 queda «en proceso» como evidencia; de la 29 a la 33 se cancelaron como administración, con motivo, para liberar las reservas (Demo no tiene cron de caducidad).

## 4. Entorno de pruebas (operativo)

| Servicio | Estado / URL |
|---|---|
| Demo Supabase | 127.0.0.1:59321 (API), 59322 (BD), solo loopback |
| Edge Runtime de Demo | En marcha (`docker start supabase_edge_runtime_mcp930-demo`; política de reinicio `no`) |
| Tienda web | `https://mcs-macbook-pro.tail3b2c0f.ts.net:8443/tienda.html` |
| Administración web | `https://mcs-macbook-pro.tail3b2c0f.ts.net:8443/tienda-admin.html` |
| Portal del colaborador web | `https://mcs-macbook-pro.tail3b2c0f.ts.net:8443/mi-tienda.html` |
| Backend de TestFlight (sin cambios) | `https://mcs-macbook-pro.tail3b2c0f.ts.net` |
| Correo | `EMAIL_ALLOWLIST` de Demo = una sola dirección `.invalid`: no sale ningún correo real |

Solo dentro del tailnet. El servidor web Demo (`~/mcp930-demo/web/servidor-web-demo.js`, 127.0.0.1:4190) sirve el repositorio y sustituye la URL y la clave de producción por las de Demo (verificado: 0 referencias a producción en las páginas servidas).

## 5. TestFlight

- **Ya en la OTA `ef53f6f7` (= `d2b3c3c`):** todos los arreglos posteriores a la compilación 8 hasta el 6-dic (acciones iOS, finanzas menores, iPhone SE, texto grande, avisos).
- **Necesitan una OTA nueva (publicada con AUT-02: grupo `674f0517`):** la parte móvil de `608da5c`, DEF-01 (prueba), DEF-02 y Android-01 a 04. Todo JavaScript.
- **Comando usado** (desde `mobile/`, con las variables testflight de la memoria del proyecto):
  ```bash
  EAS_BUILD_PROFILE=testflight node scripts/verificar-entorno-testflight.js && \
  eas update --channel testflight --platform ios --environment preview --non-interactive --message "Cierre técnico 2026-12-11"
  ```
- No hace falta una compilación iOS nueva (sin cambios nativos). Para la App Store sí harán falta compilaciones de producción 1.1.0 nuevas, al publicar (la última de producción es la 7, versión 1.0.0).

## 6. Aceptación del propietario (checklist breve)

**Web (Mac o iPhone con Tailscale)**
- [ ] La tienda abre, busca (pegar un número de orden copiado de la app también funciona), añade al carrito y envía una orden de prueba.
- [ ] Administración: buscar la orden, cambiar su estado y descargar el PDF.
- [ ] Portal: entrar como colaboradora, ver pedidos y editar un artículo sin guardar.

**iPhone físico (TestFlight 1.1.0 (8), tras publicar la OTA nueva)**
- [ ] Al abrir dos veces, se carga la actualización (la versión en Más cambia).
- [ ] Compra completa: catálogo → detalle → carrito → formulario → confirmación → PDF → «Volver a la tienda» → «Atrás» sale de la tienda (no vuelve al artículo).
- [ ] Administración: ficha de la orden, una acción y su aviso.
- [ ] Portal: panel, pedidos, artículos y aportes.
- [ ] Modo avión: mensaje «No pudimos conectar con el servidor» y «Reintentar» al volver la red.

## 7. Pendiente (no es desarrollo)

- Aceptación del propietario (`TIENDA-ACEPTACION-PROPIETARIO.md`). E2E reales en una instancia aislada cuando Docker tenga red disponible.
- **DR-10** abierto. **Producción NO-GO.**
- Lanzamiento: Brevo (entrega real de correos sin certificar), Turnstile con claves de producción, cron de caducidad de reservas (`tienda_programar_expiracion.sql`), contraste de la cadena completa de migraciones con producción, compilaciones de producción 1.1.0 (iOS y Android) y, en Android, prueba en un dispositivo físico.
- Pendiente del propietario en Demo: imágenes aprobadas para 3 artículos (juego de pulseras, taza de viaje, polo).

## 8. Resultado de las autorizaciones (2026-12-11)

| Autorización | Resultado |
|---|---|
| AUT-01 commit y push | `562b937`, 41 archivos, local = `development/feature/tienda-solidaria`. Índice verificado, sin secretos; logo y evidencias fuera |
| AUT-02 OTA testflight | Grupo `674f0517-d768-4db1-adc2-2e6e4785a5c2`, iOS `01a266bd-2731-79b2-aab4-5ae873966b41`, runtime 1.1.0, commit 562b937, backend Demo por Tailscale. Desde la compilación 8 solo cambian JS e imágenes (`eas.json` y el script de comprobación son solo de compilación). Reversión: `eas update:republish --group ef53f6f7-a91f-4733-b44d-15f25be9c962 --branch testflight` |
| AUT-03 RC8 | Identidad verificada (58321/58322, `mcp930-mcp930-rc8`). Respaldo y restauración probados. 7/7 aplicadas → 33 migraciones, última `20261223100000`. Integridad idéntica. Tienda 113/113 y RBAC 107/107 en copias. Respaldo: `~/MCP930-respaldos-tienda/20261211-2113-rc8-antes-migraciones/` |
| E2E reales | **BLOCKED**: Docker no puede crear otra red («all predefined address pools have been fully subnetted»). Liberarla exige tocar redes de otros proyectos o reconfigurar y reiniciar Docker (no autorizado). No se ejecutaron sobre RC8. Quedó la carpeta `~/mcp930-rc8-e2e` (configuración con puertos 5232x, sin contenedores ni volúmenes) |

Checklist de aceptación: `docs/TIENDA-ACEPTACION-PROPIETARIO.md`.
