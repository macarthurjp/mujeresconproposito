# Tienda Solidaria · Continuidad entre sesiones

> **Única fuente vigente: §1 (RC8.1).** Todo lo que aparece en §3 es **HISTÓRICO**: puede citar instancias, puertos, rutas de sandbox,
> Staging, versiones o reglas ya sustituidas. **No lo ejecutes como instrucción vigente.**

## 0. RETOMAR AQUÍ (actualizado el 2026-12-11)

> **AUTORIZACIONES EJECUTADAS (2026-12-11, noche):**
> - **AUT-01:** commit `562b937` (41 archivos) con push a `development` (`feature/tienda-solidaria`); local = remoto. Sin `origin`, merge ni force.
>   `brand/logo/mcp-logo.svg` y `EVIDENCIA-DEMO-MCP930-2026-12-04/` quedan fuera.
> - **AUT-02:** OTA testflight grupo `674f0517-d768-4db1-adc2-2e6e4785a5c2` (iOS `01a266bd-2731-79b2-aab4-5ae873966b41`), runtime 1.1.0,
>   commit 562b937. Reversión: `eas update:republish --group ef53f6f7-a91f-4733-b44d-15f25be9c962 --branch testflight` (la anterior).
> - **AUT-03:** **RC8 migrada a `20261223100000` (33 migraciones).** Respaldo previo con restauración probada:
>   `~/MCP930-respaldos-tienda/20261211-2113-rc8-antes-migraciones/` (LEEME.md, SHA256SUMS). Integridad idéntica antes y después;
>   tienda 113/113 y RBAC 107/107 sobre copias. **E2E reales BLOQUEADOS:** Docker sin pools de red para una instancia aislada; no se
>   ejecutaron sobre RC8 (modifican `tienda_config` y crean datos).
> - Aceptación: `docs/TIENDA-ACEPTACION-PROPIETARIO.md`. APK: `~/MCP930-respaldos-tienda/20261211-cierre-tecnico/evidencias/android/app-debug-20261211.apk`.
> - **Desarrollo DETENIDO.** Siguiente etapa: aceptación del propietario y preparación del lanzamiento.

> **CIERRE TÉCNICO DEFINITIVO (2026-12-11) — fuente vigente: `docs/TIENDA-CIERRE-TECNICO-2026-12-11.md`.** Prevalece sobre los bloques de abajo.
> - **Desarrollo cerrado:** sin funcionalidades pendientes ni defectos técnicos abiertos. Commit `562b937` en `development` (AUT-01).
> - **`608da5c`:** integrado de forma selectiva (código; sin evidencias ni merge; la rama de auditoría queda como referencia). Excluido el
>   color de «Unirme» en la tarjeta de Reuniones; restaurados el `aria-label` y el texto alternativo de las tarjetas web que la auditoría quitaba.
> - **DEF-01** (Jest «solo consulta», guion U+2011), **DEF-02** (`textoBusqueda` en todas las búsquedas web y app, con pruebas de regresión)
>   y **DEF-03** (`20261218100000` registrada solo en Demo, tras verificar en una copia que ya estaba aplicada): corregidos.
> - **Android:** compilación debug local de hoy y validación en emulador (comprador, administración, portal, sesión, texto grande, conexión).
>   Corregidos Android-01 («Atrás» tras «Volver a la tienda», también iOS), 02 (ficha de orden bajo la barra de estado), 03 (texto grande en
>   el portal) y 04 (mensaje técnico sin conexión, también iOS). Falta un dispositivo físico y las compilaciones de producción.
> - **Pruebas:** tsc y eslint 0 · node 61/61 · Jest 27/27 · web 99/99 · Deno 17/17 · harness 92/92 (emulada) y 113/113 (copia de RC8 + 7
>   migraciones, 0 omitidas) · RBAC 107/107.
> - **RC8:** procedimiento de las 7 migraciones (`docs/TIENDA-RC8-PROCEDIMIENTO-MIGRACIONES-20261217-23.md`) **aplicado con AUT-03**: RC8 en `20261223100000`.
> - **TestFlight:** la OTA `ef53f6f7` lleva lo anterior al 6-dic. Lo de hoy es solo JS: OTA `674f0517` publicada en `testflight` (AUT-02). No hace falta una compilación iOS nueva.
> - **Demo y web operativas:** `https://mcs-macbook-pro.tail3b2c0f.ts.net:8443/{tienda,tienda-admin,mi-tienda}.html` (tailnet). La URL de
>   TestFlight no cambió. Correo limitado a una dirección `.invalid`.
> - **Pendiente (no desarrollo):** aceptación del propietario (checklist del documento de cierre), DR-10, Brevo, Turnstile de producción, cron de
>   reservas, contraste de migraciones con producción, compilaciones de producción 1.1.0. **Producción NO-GO.**


> **TESTFLIGHT INTERNO 1.1.0 (8) — SUBIDO a App Store Connect el 2026-12-05 (app existente `org.mcp930.app`, ASC 6835226346).**
> - IPA local `~/MCP930-respaldos-tienda/20261205-testflight-preparacion/ipa/MCP930-1.1.0-testflight.ipa` (SHA-256 `44f891f5…401b`),
>   compilado en local (`eas build --profile testflight --local`) desde `ef9f115`; firma iPhone Distribution (equipo NNM7Q86Q6F, credenciales EAS).
> - Canal `testflight`, runtime 1.1.0: las OTA de producción (runtime 1.0.0) no le aplican. *(Sustituido: desde el 5-dic se publican OTA en el canal testflight, siempre con autorización del propietario.)*
> - Backend: SOLO la demostración `~/mcp930-demo` vía Tailscale Serve privado `https://mcs-macbook-pro.tail3b2c0f.ts.net` (tailnet only,
>   Funnel desactivado) → 127.0.0.1:59321. `src/lib/entorno.ts` impide cualquier recurso a producción en la compilación de pruebas;
>   el hook `eas-build-pre-install` bloquea compilaciones testflight sin backend HTTPS de demostración.
> - Demo: 40 URLs de imágenes cambiadas de `http://127.0.0.1:59321` al host Tailscale (respaldo y `REVERTIR.sql` en
>   `~/MCP930-respaldos-tienda/20261205-testflight-preparacion/demo-antes-tailscale/`). RC8 intacta (20261216100000).
> - Web: enlace de la tienda en «Donar» oculto salvo `tienda_config.activa = true` (`7c8d000`); la tienda NO está en la web pública.
> - Para probar: el Mac encendido con la demo y Tailscale; el iPhone con Tailscale conectado. Sin el Mac, la app muestra errores de conexión.
> - **Migraciones pendientes para la base validada (aplicadas SOLO a la demo y a clones):** `20261217100000_tienda_aviso_pedido_importe`
>   (M4, total del aviso «Nuevo pedido») y `20261218100000_tienda_aviso_porcentaje` (avisos de aporte «18 %» en vez de «18. %»; prueba M5-02,
>   falla sin la migración y pasa con ella) `20261219100000_tienda_permisos_etiquetas` (etiquetas «colaboradores»; prueba M6-01) y `20261220100000_tienda_cola_avisos_colaborador` (la colaboradora puede procesar la cola de avisos; prueba M6-02) y `20261221100000_tienda_reembolso_colaborador` (REE-2/REE-3: el colaborador registra el reembolso y el aporte ya pagado se descuenta solo de la siguiente liquidación; pruebas M7-01/M7-02). Van juntas y en orden tras `20261216100000`; y `20261222100000_tienda_reporte_ajustes_completo` (el informe «Ajustes por colaborador» incluye los créditos nacidos de un exceso cobrado; «Sin colaborador»; prueba en RC7-C02) y `20261223100000_tienda_avisos_reembolso_descarte` (avisos de reembolso con el importe real en vez de 0.00; aviso y correo de liquidación descartada; prueba M8-01; requiere la plantilla `send-store-notifications/plantillas.ts` del mismo commit).

> **M5 · ACEPTACIÓN VISUAL DEFINITIVA DEL REDISEÑO MÓVIL (propietario, 2026-12-05): 31/31 criterios aprobados (100 %), ninguna pantalla rechazada, ninguna observación. Diseño CONGELADO: no rediseñar ni reinterpretar las decisiones visuales aprobadas.**
> - **Alcance aprobado:** inicio y marca, navegación Liquid Glass, animaciones, colores y tipografía, login, perfil y configuración,
>   notificaciones, eventos y reuniones, devocionales, galería, destacados, publicaciones, Apóyanos (donar + tienda), catálogo, detalle,
>   variantes, carrito, checkout, confirmación, portal del colaborador, administración, aportes y liquidaciones, formularios y selectores.
> - **Auditoría técnica independiente M5 (Claude, 2026-12-05), sin commit:**
>   - corregidos: retroceso «atascado» en el teléfono de la app (`formatearMientras`, defecto previo de 8481de2; prueba M5 en
>     `mobile/tests/tienda-form.test.ts`) y etiqueta de `Row` truncada en mensajes de acceso (`mobile/src/components/form.tsx`);
>   - *(Revisado el 2026-12-11: la web no tiene el defecto; `tienda-ui.js` no reformatea al borrar.)*;
>   - migración `20261217100000_tienda_aviso_pedido_importe` auditada: M4-01 falla sin ella y pasa con ella; **no aplicada a la base
>     validada RC8** (última: `20261216100000`), solo a la demostración y a clones desechables;
>   - pruebas: tsc OK · lint 0 errores (16 avisos, ninguno defecto real) · Jest 21/21 · node 51/51 · harness tienda 107/107 en clon del
>     esquema real (incluye 21 financieras) · RBAC central 107/107 en clon.
> - **Liquid Glass:** nativo (`expo-glass-effect`) solo en iOS con el API disponible (verificado en tiempo de ejecución en Expo Go,
>   **no** certificado en compilación nativa); desenfoque del sistema en iOS anterior; superficie opaca en Android y con «Reducir
>   transparencia».
> - **Pendiente:** commit/push del rediseño (autorización del propietario), validación nativa iOS y Android, DR-10. **Producción NO-GO.**

> **TIENDA SOLIDARIA WEB — CERRADA TÉCNICAMENTE EN LOCAL (2026-12-04). Aceptación técnica definitiva del propietario: GO técnico web local. Desarrollo web CONGELADO.**
> - **SHA funcional definitivo:** `8481de208a1a14c0f190a5c49108b9a4645413ef`
>   - repositorio privado `macarthurjp/mcp930-development`, rama `feature/tienda-solidaria`;
>   - push sin forzar; local = remoto;
>   - el repositorio público y mcp930.org no se tocaron.
> - **SHA documental:** commit siguiente, que solo actualiza este documento.
> - **Migraciones** (cadena obligatoria, en este orden y siempre juntas):
>   1. `20261209100000_tienda_vendedor_pais`
>   2. `20261210100000_tienda_colaborador_aporte`
>   3. `20261211100000_tienda_mi_tienda_colaboradores`
>   4. `20261212100000_tienda_revision_propietario`
>   5. `20261213100000_tienda_contacto_alta_obligatorio`
>   6. `20261214100000_tienda_vendedor_guardar_contactos_insert`
>   7. `20261215100000_tienda_endurecimiento_anon`
>   8. `20261216100000_tienda_orden_permisos`
>
>   Cada una depende de la anterior; la base es RC8.1 (`20261208100000`). La 8 depende además de rc6, rc7 y rc81.
>   **Antes de cualquier publicación:** contrastar con el historial REAL de migraciones de producción y la cadena completa desde la versión desplegada (no asumir que solo faltan estas 8). Nunca aplicar migraciones remotas sin autorización.
> - **Auditoría:**
>   - harness 105/105 en el esquema real;
>   - **67 casos E2E reales únicos** (47 + 20) más 4 de humo central;
>   - **25/25 permisos granulares** cubiertos;
>   - **0 defectos abiertos**;
>   - integridad financiera y de stock: 0 incidencias.
>
>   Informe: `~/MCP930-respaldos-tienda/2026-12-04-auditoria-integral/informe-integral-2026-12-04.md`.
> - **AUD-04:** 56 entradas históricas locales con valores en claro.
>   - Verificadas como 100 % sintéticas, sin autores, fichas ni valores reales.
>   - No existen en producción y no se transferirán.
>   - Protegidas por RLS (`store_finance.view`) y por el historial enmascarado.
>   - Las entradas nuevas usan el enmascarado de 20261215.
> - **Respaldo definitivo:** `/Users/mcarthurjeanpierre/MCP930-respaldos-tienda/20261204-191545-cierre-web-definitivo/`
>   - bundle Git verificado y clonado;
>   - volcado de RC8 restaurado con conteos idénticos;
>   - migraciones, informe, matriz RBAC e inventario;
>   - `MANIFEST.md` y `SHA256SUMS`.
> - Evidencias fuera de Git: `EVIDENCIA-DEMO-MCP930-2026-12-04/` y `~/MCP930-respaldos-tienda/2026-12-04-auditoria-integral/`.
> - **Pendiente:**
>   - entrega externa real de los correos nuevos (sin certificar);
>   - DR-10 abierto;
>   - validación móvil iOS y Android (el código móvil va en el commit, pero NO está validado de forma nativa).
>
>   **Producción NO-GO.**
> - **Próxima fase:** demostración y validación móvil.

> **Cierre técnico web (Claude, 2026-12-04 noche): GO técnico web local. Sin defectos abiertos. Esperando autorización EXPRESA del propietario para commit, push y respaldo final.**
> - OBS-1/2/3 corregidas en `supabase/migrations/20261216100000_tienda_orden_permisos.sql`:
>   - la autorización se comprueba antes del objeto;
>   - «no existe» y «sin autorización» devuelven el mismo 403;
>   - sin error 500;
>   - `tienda_reembolso_estado` pasa a ser solo interna.
> - Cadena de migraciones obligatoria y completa: 20261209 → 20261216 (8 migraciones). No publicar nunca una sola.
> - Pruebas de esta fase: suite de cierre 20/20, humo central 4/4 (`tests/mcp930-humo-central.spec.js`), harness focalizado 55/55 en el esquema real.
> - Casos E2E reales únicos de la tienda: 67 (47 + 20).
> - Inventario del commit: `~/MCP930-respaldos-tienda/2026-12-04-auditoria-integral/claude-cierre/inventario-commit.txt` (91 archivos). Excluir `EVIDENCIA-DEMO-MCP930-2026-12-04/`.
> - AUD-04: 56 entradas históricas locales y sintéticas con valores en claro. No existen en hosted ni en producción. No se modifican.

> **Auditoría E2E integral — CIERRE DE BRECHAS (Claude, 2026-12-04 tarde). Veredicto: GO técnico web local CONDICIONADO. SIN COMMIT: pendiente de aceptación del propietario.**
> - Informe consolidado: `~/MCP930-respaldos-tienda/2026-12-04-auditoria-integral/informe-integral-2026-12-04.md`. Evidencias en `…/claude-cierre/`.
> - Corrección de cifras: el harness tenía **74 FAIL**, no 53 («6/80» ya excluía las 21 omitidas). Clasificados uno a uno (Anexo A del informe):
>   - 71 de fixture o harness;
>   - 1 parcialmente obsoleto;
>   - 2 defectos reales.
> - Harness: **105/105 en el esquema real** (clon desechable; 3.188 comprobaciones) y 84/84 en el emulado, con 21 omitidas por diseño.
> - E2E reales: 65/65 en la ejecución final más 19/19 de `tests/tienda-real-cierre.spec.js` (66 casos distintos). Interfaz simulada 62/62. Deno 16/16.
> - Defectos corregidos en `supabase/migrations/20261215100000_tienda_endurecimiento_anon.sql` (aplicada en RC8 local):
>   - **AUD-01 P0:** historial del acuerdo legible sin sesión; condición NULL.
>   - **AUD-05 P1:** una cuenta revocada se reactivaba al aceptar una invitación.
>   - **AUD-02 P2:** 41 funciones ejecutables por anon.
>   - **AUD-04 P2:** auditoría del perfil con datos personales y bancarios.
>   - **AUD-06 P2:** datos bancarios propuestos visibles sin permiso financiero. También cambia `assets/js/tienda-admin.js` (listado sin `perfil_pendiente`).
>   - **AUD-03 P3:** porcentaje NULL aceptado por `tienda_articulo_aporte_fijar`.
> - Esta migración debe desplegarse SIEMPRE junto con 20261209–20261214.
> - Abiertas (P3 preexistentes, decisión del propietario): OBS-1, OBS-2 y OBS-3 (§6.2 del informe).
> - Respaldo previo: `rc8-before-claude-cierre.dump`, SHA-256 `78756def…7757`, con restauración verificada.
> - **Espacio libre: 10 GiB (umbral).** Liberar espacio antes de la fase móvil.
> - Producción NO-GO · DR-10 abierto · validación móvil pendiente.
> **Rediseño UX/UI de la tienda (2026-12-04) — SIN COMMIT, pendiente de revisión visual del propietario.**
> - Alcance: web, iOS y Android (código compartido).
>   - Sistema de diseño.
>   - Selectores de país, moneda, talla y color.
>   - Teléfonos E.164 con libphonenumber-js 1.13.18.
>   - Correos validados.
>   - Aporte solidario siempre en «%».
>   - Pantalla de aportes reorganizada: Resumen, Aportes, Liquidaciones, Créditos e Informes, con detalle por secciones.
> - Migración local mínima `20261209100000_tienda_vendedor_pais.sql`: el país pasa a ser opcional y sin valor por defecto; los datos se conservan.
> - Pruebas:
>   - web: 83/83 simuladas y 8/8 en `tienda-real-ux.spec.js`;
>   - app: node 44/44, Jest 13/13, tsc y lint sin errores.
>   - Pendiente: adaptar a la interfaz nueva las suites reales antiguas (`tienda-real*.spec.js`, `uat-rc81.spec.js`) antes de otra campaña.
> - Revisión del propietario (misma tarde), aplicada sin commit:
>   - «Vendedor» → «Colaborador» en todos los textos visibles de la web, la app y los correos (tablas y columnas no cambian).
>   - Filtros sin cortes, detalle de orden más ancho, avisos ordenados y etiquetas de estado nuevas.
>   - Aporte acordado por colaborador, modo «general» o «por artículo». Migración local `20261210100000_tienda_colaborador_aporte.sql`.
>     El acuerdo general fija el porcentaje de sus artículos; los pedidos ya hechos conservan el suyo.
> - Pruebas tras la revisión:
>   - web: 83/83 simuladas y 9/9 reales;
>   - app: 44/44 unitarias y 13/13 de componentes;
>   - funciones del servidor: 16/16.
> - Respaldo: `~/MCP930-respaldos-tienda/20261204-095809-ux-rediseno/`.
> - Demostración local: http://127.0.0.1:4173/demo.html y comparación en `/comparacion.html`.
>   Servidas desde el directorio temporal de la sesión; se regeneran si se pierde.
>
> **Continuidad DR-UX01…08 (2026-12-04, local, sin commit).**
> - La base MCP930 local (`127.0.0.1:58321`, contenedor `supabase_db_mcp930-mcp930-rc8`) tiene aplicadas las migraciones hasta `20261211100000`. No se usó el destino hosted enlazado en `supabase/config.toml`.
> - La primera E2E detectó que Edge Runtime montaba `~/mcp930-rc8/supabase/functions`, una copia sin Git con el control antiguo Super Admin. Se preservó el archivo anterior en `/private/tmp/mcp930-rc8-manage-users-index.ts.pre-drux08` y se sincronizó solo `manage-users/index.ts` desde esta rama local. SHA-256 en ambos archivos: `3ecb22346e6d374a29f6b3c21601354420ac053d1e4cfcd283d913a3ef7aa9c7`.
> - Validación final real local: `tienda-real-mi-tienda.spec.js` + `tienda-real-ux.spec.js`: **20/20**; usuarios, pedidos y colaboradores de prueba sintéticos. Móvil: `npx tsc --noEmit` correcto; `npm test` **50/50**; Jest **20/20**; ESLint focalizado y `git diff --check` correctos.
> - Se añadió en móvil «Descargar informe propio (CSV)», con neutralización de fórmulas, y se ajustó el selector de períodos para que sus cuatro opciones quepan en móvil. Capturas finales: `/private/tmp/mcp930-mi-tienda-dashboard.png` (1440 px) y `/private/tmp/mcp930-mi-tienda-mobile.png` (390 px); ambas sin desbordamiento horizontal.
> - Pendiente: revisión visual directa del propietario. El host del navegador compartido no estaba disponible y no se generó build nativo: había aproximadamente 13 GiB libres, por debajo del umbral local documentado de 25 GiB. La captura «antes» no está en el respaldo existente. Producción continúa **NO-GO**.

**Estado:**
- RC8.1 congelada (`b0040195`, código funcional sin cambios).
- Fase A cerrada.
- Fase C (web local) cerrada.
- **Fase M1 cerrada administrativamente**, con la validación móvil incompleta y **no aceptada**
  (`TIENDA-M1-VALIDACION-MOVIL-INFORME.md`).
- Fase B pendiente.
- DR-10 abierto.
- Producción **NO-GO**.

**Entorno tras M1 (2026-12-04):** Docker Desktop recuperado por el propietario (Troubleshoot → Restart).
- Docker 29.9.3: 174 contenedores, 139 volúmenes y 22 imágenes.
- MatMax: sus 6 contenedores (`matmax-b2-disposable-closure`) en marcha y sanos, sin tocarlos.
- La instancia local `mcp930-rc8` está en marcha, solo en 127.0.0.1.
- Disco: unos 24 GB libres.

**Simuladores:** todos apagados, ninguno eliminado.

| Simulador | UDID |
|---|---|
| CatchOnTime | `5B16F0B2-6854-4741-B076-017CF4A39E80` |
| MatMax isolated QA 2026-11-11 | `5717B97B-9558-4D72-850E-B9C79FF54D17` |
| MCP930 QA | `D6FE5F7A-DBAC-4D88-A527-824422B45F77` |
| MCP930 M1 | `6F08634C-FEBC-462D-9958-23C28B38DCFB` |

Expo Go se **conserva** en CatchOnTime mientras no haya pruebas de su estado anterior (M1-I2).

**Reglas para futuras compilaciones o validaciones móviles:** ver el informe de M1, §11.

**Siguiente trabajo posible (cada uno requiere autorización):**
- repetir M1 respetando esas reglas;
- Fase B (enviar el dossier DR-10);
- controles humanos O-2, O-3 y O-15.

## 1. Estado vigente — RC8.1, candidata técnica definitiva (2026-12-03)

| Elemento | Valor |
|---|---|
| Versión | **RC8.1**, aceptada técnicamente en local (O-16 ejecutada y verificada). Alcance **congelado**: sin RC9 ni nuevas funcionalidades |
| **SHA funcional** (código validado; no cambia con commits de documentación) | `b0040195df678d596239405c12c2677fde3f593c` |
| **HEAD documental** (avanza con cada commit solo de documentación; confirmar con `git log -1`) | `65020a733d2f1a04848e4f81d1728bd803be0cc6`: Fase A comprometida (`docs(store): finalize Phase A administrative launch preparation`). El commit siguiente, solo de documentación, registra este estado; confirmar el HEAD real con `git log -1` |
| Repositorio | `macarthurjp/mcp930-development` (**privado**), remoto `development`, rama `feature/tienda-solidaria`. Nunca el repositorio público, `main`, PR ni push forzado |
| Estado | DR-10 **ABIERTO** · Producción **NO-GO** |

**Documentos vigentes:**
- *Informe:* `TIENDA-RC81-INFORME-FINAL.md`.
- *Modelo y arquitectura:* `TIENDA-RC8-ARQUITECTURA-Y-MODELO.md` (con su anexo RC8.1).
- *Permisos y seguridad:* `TIENDA-RC81-MATRIZ-PERMISOS-Y-SEGURIDAD.md`.
- *Decisiones:* `TIENDA-DECISIONES-APROBADAS.md` (las vigentes, abajo).
- *Contabilidad:* `TIENDA-DOSSIER-CONTABLE-DEFINITIVO-ES.md` / `-FR.md`, `TIENDA-RESUMEN-CONTABLE.md`, `TIENDA-MATRIZ-FORMULAS.md`.
- *Compatibilidad:* `TIENDA-CIERRE-DOCUMENTAL-DR10.md`.
- *Acciones:* `TIENDA-ACCIONES-PENDIENTES-PROPIETARIO.md` (O-1…O-16).
- *Despliegue y rollback:* `TIENDA-PLAN-DESPLIEGUE-PENDIENTE.md` §RC8, `TIENDA-PLAN-ROLLBACK.md` §RC8 y `supabase/rollbacks/tienda_rc81.down.sql`.
- *Preparación del lanzamiento (Fase A):* `TIENDA-LANZAMIENTO-FASE-A.md`, índice de A1-A5:
  - A1 acuerdo con vendedores;
  - A2 incorporación de vendedores;
  - A3 responsables financieros;
  - A4 guía financiera operativa, que es la **guía vigente** y consolida P-MON…P-PER;
  - A5 preparación del UAT; el guion es `TIENDA-RC8-UAT.md` (pasos 1-22, M1-M5, R1-R12, S1-S10).

**Decisiones vigentes:**
- GOB-1 (ajustada por DEC-SA), REE-1, JUS-1, DR-ANT;
- RC8-01…06;
- DEC-Q3…Q7, DEC-RC8-2;
- DEC-CTA (cuenta en República Dominicana, DOP), DEC-O2/O3, DEC-SA, O-15, O-16.

**Modelo en una línea:**
- vendedores externos y propietarios de sus artículos;
- el comprador paga al vendedor;
- el vendedor entrega el aporte (sobre la venta neta, antes del ITBIS) en DOP a la cuenta de MCP930 en República Dominicana;
- esperado − recibido − ajustes autorizados = pendiente;
- dos personas en cada paso financiero;
- permisos granulares centrales; la superadministración no concede dinero.

**Migraciones:** 16 de la tienda, de `20261202100000` a `20261208100000`. Las versiones RC6-RC8.1 tienen fecha futura: en el
despliegue, aplicarlas en orden antes de cualquier migración nueva (informe RC8.1 §15).

**Pruebas de la versión vigente:**
- `validar_todo --modo todo` 23/23 (942);
- store_audit 101/101;
- seguridad 16/16;
- estabilidad 20/20 (540);
- recuperación RC8.1 20/20;
- 418/418 pares de permisos preservados.

**Respaldos (no borrar):**
- `~/MCP930-respaldos-tienda/20261203-195745-rc8/` (RC8, 61/61);
- `~/MCP930-respaldos-tienda/20261203-215846-rc81/` (RC8.1, 66/66; `comprometido/` con la rama en `4a15965`).
- `~/MCP930-respaldos-tienda/20261203-221857-fase-a/` (estado documental definitivo tras la Fase A: copia completa de la rama y SHA256SUMS).

**Limitaciones:**
- cuentas secundarias (control organizativo O-15);
- sin prueba en dispositivo; sin envíos reales;
- intentos rechazados solo en los registros del servidor;
- DR-10 abierto.

**Fase A:** completada documentalmente (A1-A6), aceptada por el propietario y preservada en `65020a7` (push sin forzar; local = remoto). Ninguna acción administrativa está ejecutada por ello (ver `TIENDA-LANZAMIENTO-FASE-A.md` §2). No iniciar la fase siguiente sin autorización.

**Estado de las fases (2026-12-03 22:54 CET):**

| Elemento | Estado |
|---|---|
| RC8.1 | **Versión funcional definitiva y CONGELADA** (`b0040195`). Sin RC9 |
| Fase A (preparación administrativa) | **CERRADA** (`65020a7`, `c93b72a`) |
| Fase C (UAT web local) | **ACEPTADA** por el propietario (O-5, declaración expresa en `TIENDA-UAT-LOCAL-RC81-INFORME.md` §7 bis). Queda **cerrada** al completar el commit, el push y el respaldo definitivo (SHA y ruta en la línea siguiente) |
| Fase C: registro del cierre | Commit de cierre `11f5602e8faeee5134194301599ec638dab1c082` (15 archivos, push sin forzar; local = remoto). Este registro va en el commit siguiente, solo de documentación: es el **HEAD final sincronizado** de la Fase C. Respaldo definitivo: `~/MCP930-respaldos-tienda/20261203-225507-fase-c-definitivo/` (corresponde a ese HEAD final). **Fase C web local: ACEPTADA, SINCRONIZADA Y RESPALDADA — CERRADA** |
| O-5 | **Ejecutada dentro del alcance web local**: 12 PASS · 0 FAIL · 0 BLOCKED · 1 SKIP; base 101/101; integridad 17/17; controles 6/6; navegador 7/7; 0 correos reales |
| O-7 | **Ejecutada y verificada** (HTTP 401, 2026-12-03 21:41:52 UTC; referencias locales retiradas) |
| Fase B (validación contable y jurídica, DR-10) | **PENDIENTE** de validación profesional |
| Validación móvil en dispositivo | **PENDIENTE** (SKIP en el UAT) |
| Controles administrativos humanos | **PENDIENTES**: identidades (O-15), concesión real de permisos (O-2/O-3), regla P-COB, acuerdos escritos de los ajustes por diferencia |
| Fase M1 (validación móvil) | **CERRADA ADMINISTRATIVAMENTE, validación móvil incompleta y NO aceptada.** Pruebas automatizadas: PASS. Compilaciones nativas y UAT en simulador y emulador: BLOCKED por disco. Dispositivos físicos: pendientes (`TIENDA-M1-VALIDACION-MOVIL-INFORME.md`). Incidente M1-I1 (disco lleno, Docker caído) **resuelto** el 2026-12-04: Docker y MatMax recuperados |
| Fase D | **NO autorizada** |
| Producción | **NO-GO** |

Respaldos de la Fase C:
- `~/MCP930-respaldos-tienda/20261203-223510-uat-local/` (antes y después del UAT);
- `20261203-224612-cierre-fase-c/` (evidencias del cierre);
- **definitivo:** `~/MCP930-respaldos-tienda/20261203-225507-fase-c-definitivo/` (repositorio en el HEAD final, base local, evidencias,
  procedimiento de restauración, manifiesto y SHA-256).

**Siguiente trabajo (exclusivamente):**
- preparación administrativa (Fase A);
- validación contable (enviar el dossier);
- UAT;
- requisitos de lanzamiento.

Sin RC9, sin cambios de código, sin producción.

## 2. Instrucciones operativas vigentes (entorno local, solo cuando haga falta)
- **Instancia:** `WORK=$HOME/mcp930-rc8 bash supabase/scripts/staging_local.sh iniciar|detener`. API 58321, BD 58322, solo
  127.0.0.1; los volúmenes se conservan.
- **Edge (una sola instancia):** `supabase functions serve --workdir ~/mcp930-rc8 --env-file ~/mcp930-rc8/.env.funciones.e2e`
  (o `.env.funciones.regresion` para la suite real). Ambas tienen `EMAIL_ALLOWLIST=@envio-bloqueado.invalid`.
- **Regresión:** `SUPABASE_WORKDIR=~/mcp930-rc8 python3 supabase/scripts/validar_todo.py --modo todo`. Requiere:
  - PostgreSQL nativo en 55440;
  - `BASELINE=~/MCP930-volcado/baseline-20261130100000.sql` y `CORTE=20261130100000`.
  Las suites destructivas, nunca contra datos que conservar.
- **Recuperación:** `PREVIO=<volcado RC8 con datos> bash supabase/scripts/recuperacion_rc81_docker.sh`.
  **Estabilidad:** `OUT_EST=<carpeta> WORK=~/mcp930-rc8 bash supabase/scripts/campana_estabilidad_rc8.sh 20 4`.
- **Prohibido:**
  - producción, migraciones remotas, despliegues, OTA o publicación, correos reales;
  - tocar MatMax (`matmax-b2-disposable-closure`, solo contar nombres);
  - `docker system/volume prune`, `docker volume rm`, `compose down -v`;
  - consultar `user_roles_role_backup_20260904`.

## 3. HISTÓRICO (no usar como instrucciones vigentes)
Se conserva íntegro para trazabilidad, en su orden original (los avisos de estado, del más reciente al más antiguo; las secciones, en orden cronológico).

> **[HISTÓRICO] Estado 2026-12-03 (RC6), funcional `558d9359467fbc3756d7e630c29d500b045b0858` — HISTÓRICO.** Informe: `TIENDA-RC6-INFORME-FINAL.md`.
> - Vendedores, pedidos multivendedor, exigibilidad forzada, reembolsos parciales, créditos FIFO, liquidaciones por vendedor, conciliación
>   DOP/EUR y justificantes privados (DR-40…DR-51 en `TIENDA-DECISIONES-APROBADAS.md`). Fórmulas sin cambios. DR-10 PENDIENTE; producción NO-GO.
> - Documentos RC6: criterios y trazabilidad (`TIENDA-RC6-CRITERIOS-Y-TRAZABILIDAD.md`), seguridad (`TIENDA-RC6-SEGURIDAD.md`), contable
>   (`TIENDA-INFORME-VALIDACION-CONTABLE-RC6.md`), guía (`TIENDA-RC6-GUIA-ADMINISTRACION.md`), recuperación (`TIENDA-PLAN-ROLLBACK.md` §RC6).
> - Instancia desechable: `WORK=$HOME/mcp930-regresion-rc4b bash supabase/scripts/staging_local.sh iniciar|detener`. Edge:
>   `.env.funciones` para `--modo real-local` (Turnstile que RECHAZA: lo prueba la suite real) y `.env.funciones.e2e` para los E2E web reales
>   (Turnstile de prueba que acepta). Tras cambiar migraciones: copiarlas a `$WORK/supabase/migrations/` y `supabase migration up --local --workdir $WORK`.
> - E2E reales: `MCP_E2E_REAL=1 SB_URL=… SB_ANON=… SB_SERVICE=… npx playwright test tests/tienda-real.spec.js tests/tienda-real-rc6.spec.js --workers=1`
>   (claves de `supabase status --workdir $WORK -o env`, nunca impresas). Campaña: `supabase/scripts/campana_estabilidad_rc6.sh`.
>   Recuperación: `PREVIO=…/pre-rc6.dump bash supabase/scripts/recuperacion_rc6_docker.sh`.
> - Lección RC6: lo que la emulación no ve (PostgREST en solo lectura para STABLE, disparadores de Storage) solo aparece en la pila real.

> **[HISTÓRICO] Estado 2026-12-03 (validación contable P01-P17), RC5 `2608169` sin cambios — HISTÓRICO.** Informe: `TIENDA-INFORME-VALIDACION-CONTABLE-RC5.md`.
> - 17 reglas de negocio del propietario contrastadas con RC5 (`TIENDA-DECISIONES-FINANCIERAS-P01-P17.md`): cálculo y permisos correctos;
>   diferencias I-01…I-09 (vendedor, exigibilidad, reembolso parcial, EUR, justificante) → procedimientos externos y DR-44…46 **propuestas**.
> - Pruebas: `DB_URL=postgresql://postgres:postgres@127.0.0.1:56322/postgres python3 supabase/tests/store/casos_decisiones_rc5.py` (39/39) y
>   `casos_financieros.py` (20/20) sobre la instancia desechable (`WORK=$HOME/mcp930-regresion-rc4b bash supabase/scripts/staging_local.sh iniciar|detener`).
> - DR-40…DR-43 no están en el repositorio (pedir texto). DR-10 PENDIENTE; producción NO-GO; no crear RC6 sin aprobación.

> **[HISTÓRICO] Estado 2026-12-03 (estabilización), RC5 `260816978aae1f0f436e3e668f5e43e2145cf03b` — HISTÓRICO.**
> - **Arrancar Staging SIEMPRE con `bash supabase/scripts/staging_local.sh iniciar`** (solo 127.0.0.1, verificado; DR-35). `supabase start`
>   directo vuelve a publicar en 0.0.0.0. Dispositivo físico: `staging_dispositivo.sh abrir|cerrar` (temporal, solo API).
> - F-RC4-2 cerrado (`TIENDA-ESTABILIDAD-F-RC4-2.md`). Campañas: script de ciclos con Edge en frío; inyección `E2E_RETRASO_LISTA_MS`.
> - Lanzamiento: web primero (DR-38); controles C-1/C-2 en `TIENDA-COMPATIBILIDAD-LANZAMIENTO-WEB.md`.
> - Clave Brevo de Staging: pendiente de revocación por la propietaria (DR-39); tras su aviso, verificar con una consulta de solo lectura y retirarla de los archivos.

> **[HISTÓRICO] Estado anterior (cierre técnico), RC4 `910f324b6e0dd2a74d6ff7a400ba25bdecdff648` — HISTÓRICO.** Informe: `TIENDA-INFORME-CIERRE-TECNICO.md`.
> - **Suites destructivas (`store_audit`, `rbac_audit`, `--modo real-local/todo`) NUNCA contra Staging**: crear una instancia desechable
>   `PROJECT_ID=mcp930-regresion-rc4 PUERTOS_DESPLAZAMIENTO=2000 WORK=$HOME/mcp930-regresion-rc4b … bash supabase/scripts/local_up.sh`
>   y lanzar `validar_todo.py --modo todo` con `SUPABASE_WORKDIR` apuntando a ella (comando exacto en `TIENDA-REGRESION-DEFINITIVA.md`).
> - **Límite de redes de Docker**: si `local_up` falla con «all predefined address pools have been fully subnetted», detener (sin `-v`)
>   una instancia **MCP930** que no se use (`supabase stop --project-id …`); nunca MatMax.
> - PostgreSQL temporal en el scratchpad: `unix_socket_directories=''` y `PGHOST=127.0.0.1` (ruta de socket demasiado larga).
> - Maestro: `MAESTRO_DRIVER_STARTUP_TIMEOUT=240000`. La Taza sintética de Staging se repuso a 10 unidades.
> - Turnstile nativo con humano pendiente: Metro con `EXPO_PUBLIC_SITE_URL=http://localhost:8090` + Edge con `.env.funciones.turnstile-real`.

> **[HISTÓRICO] Estado 2026-12-03, RC3 `42bea49` (HISTÓRICO).** Brevo real validado en Staging (GO con salvedades; `TIENDA-BREVO-VALIDACION.md`).
> Edge con Brevo real: `--env-file ~/mcp930-tienda-staging-local/.env.funciones.brevo-real`. Tras cambiar funciones, sincronizar la copia
> de Staging (`rsync -a supabase/functions/ ~/mcp930-tienda-staging-local/supabase/functions/`) tras respaldarla.

> **[HISTÓRICO] Estado 2026-12-03, RC2 `0383fe4` (HISTÓRICO).** Turnstile real «MCP930 Staging» probado con humano en web (GO).
> Reanudar la prueba humana: `bash supabase/scripts/staging_turnstile_humano.sh iniciar|verificar|detener` (`TIENDA-TURNSTILE-PRUEBA-HUMANA.md`).
> **No ejecutar `validar_todo --modo real-local/todo` contra Staging** (vacía datos; ahora bloqueado salvo autorización tras respaldo).

> **[HISTÓRICO] Estado 2026-12-02, FASE FINAL.** RC1 en `TIENDA-RELEASE-CANDIDATE.md`. Informe: `TIENDA-INFORME-FINAL-ACEPTACION.md`.
> Staging Docker = preproducción definitiva (DR-25). iOS simulador: compra nativa real contra Staging (GO con salvedades). Android: BLOCKED
> (disco). Dossier contable entregado; DR-10 PENDIENTE DE VALIDACIÓN CONTABLE EXTERNA. Rollback completo probado. Producción **NO-GO**.
> Acciones del propietario: `TIENDA-ACCIONES-PENDIENTES-PROPIETARIO.md`.

> **[HISTÓRICO] Estado 2026-12-02, Fase 4B-DOCKER (histórico).** Staging Docker `mcp930-tienda-staging-local` (API 55321, candidata `67580b9`) operativo
> y detenido al terminar (datos conservados). Regresión 697/697. Ver `TIENDA-INFORME-FINAL-FASE4B-DOCKER.md` y `TIENDA-STAGING-DOCKER.md`.

> **[HISTÓRICO] Estado 2026-12-02, Fase 4A-CLOSE + 4B (HISTÓRICO).** Código preservado en `macarthurjp/mcp930-development` (privado; remoto `development`).
> Fase 4A GO (689/689; flujo web real 4/4; actualización real 20/20). Staging NO creado (plan no verificable). Ver `TIENDA-INFORME-FINAL-FASE4B.md`.
> Flujo web real: `MCP_E2E_REAL=1 SB_URL=… SB_ANON=… SB_SERVICE=… npx playwright test tests/tienda-real.spec.js` (Edge con `TURNSTILE_SECRET=1x…AA`
> y `TURNSTILE_TEST_HOSTNAMES=example.com`, solo local). Push SOLO a `development`.

> **[HISTÓRICO] Estado 2026-12-02, Fase 4A-FINAL (HISTÓRICO).** Cierre técnico local **GO**: Supabase LOCAL real validado (suite real 30/30,
> RBAC 107/107, tienda 53/53, actualización 18/18). Ver `TIENDA-INFORME-FINAL-FASE4A.md` y `TIENDA-VALIDACION-SUPABASE-REAL.md`.
> Preservación remota **NO-GO**: repo público (Pages + plan no verificable), commits solo locales. Staging/producción NO-GO.
> Un comando (Supabase local levantado con `local_up.sh` y PostgreSQL local para los modos nativos):
> `SUPABASE_WORKDIR=<WORK> BASELINE=~/MCP930-volcado/baseline-20261130100000.sql CORTE=20261130100000 python3 supabase/scripts/validar_todo.py --modo todo`

> **[HISTÓRICO] Estado 2026-12-02 (4A-R en el Mac del propietario) — HISTÓRICO.** Rama `feature/tienda-solidaria` (commits locales, repo **público** → sin push).
> Hecho: volcado estructural de producción (lectura, `~/MCP930-volcado/`, fuera del repo) y reconciliación real del baseline (estrategia A):
> instala limpio; store 53/53 y RBAC 107/107 sobre la estructura de producción. Ver `TIENDA-RECONCILIACION-BASELINE.md`.
> Validación completa (un comando, requiere PostgreSQL local, p. ej. Homebrew 17):
> `BASELINE=~/MCP930-volcado/baseline-20261130100000.sql CORTE=20261130100000 python3 supabase/scripts/validar_todo.py --modo todo`
> → 14 PASS, 0 FAIL, 1 BLOCKED (Supabase local real: falta disco), 465 pruebas superadas.
> Siguiente: `TIENDA-ACCIONES-PENDIENTES-PROPIETARIO.md` (liberar disco → `local_up.sh`). Las secciones de abajo son históricas (sandbox).

**Traslado: ver `TIENDA-TRASLADO-LOCAL.md`.** **Fase 4A (2026-12-02): BLOQUEADA** por egress a registros (ver `TIENDA-INFORME-FINAL-FASE4A.md`). Comandos: BD `PSQL="psql -d mcp_store" python3 tests/store_audit.py` → 53/53; revisor de volcado `python3 supabase/scripts/revisar_volcado.py archivo.sql`; respaldo adicional `/home/claude/backups/tienda-estado-inicial-fase4a.tgz`.

**Estado (2026-12-02, fin de Fase 3):** código local completo (BD + Edge + web + app). **Nada commiteado, desplegado ni aplicado a ninguna base remota.**
Respaldos del estado inicial: `/home/claude/backups/` (con `SHA256SUMS.txt`).

### [HISTÓRICO] Re-ejecutar pruebas
- BD tienda: `service postgresql start; cd supabase; bash tests/store/reload.sh; PSQL="psql -d mcp_store" python3 tests/store_audit.py` → 53/53
- RBAC: `bash tests/store/build_full.sh; PSQL="psql -d mcp_full" python3 tests/rbac_audit.py` → 107/107
- Web: `PDF_LIBS_DIR=/tmp/pdfdeps/node_modules npx playwright test` → 52/52 (requiere supabase-js UMD en `/tmp/sbjs`)
- Edge: `deno test --allow-env --no-lock supabase/functions/submit-store-order/index.test.ts` → 6/6 (deno vía `npm i deno`)
- App: `cd mobile; npx tsc --noEmit; npm test` (24) `; npm run test:components` (8) `; npm run lint; npx expo export --platform android`

### [HISTÓRICO] Pendiente (Fase 4, requiere al propietario)
1. Volcado de esquema de producción (solo lectura) → baseline real; ejecutar Docker local en su máquina.
2. Validación contable de DR-10.
3. Staging real (Turnstile/Brevo de prueba), simulador/dispositivo iOS/Android, cámara si se quiere.
4. Solo entonces: commit/push/despliegue con autorización.

Reglas vigentes: sin commit/push/deploy, producción nunca es entorno de pruebas, sin secretos reales, migraciones históricas intactas.

### [HISTÓRICO] Herramientas añadidas (preparatorias, sin Docker)
- `supabase/scripts/comparar_esquemas.py "psql -d A" "psql -d B" [--json f]`: compara estructura (tablas, columnas, funciones, triggers, índices, restricciones, RLS, grants, extensiones) en solo lectura. Probado entre `mcp_full` e `inv_b` (detecta p. ej. `eventos.id`) y consigo mismo (0 diferencias). Úsalo para la matriz del lote 4AR-06 cuando llegue el volcado.
- `supabase/scripts/local_up.sh` (SIN PROBAR: necesita Docker): `REF_SQL=baseline.sql FROM=<versión> bash supabase/scripts/local_up.sh`.
- `docs/PLAN-MIGRACION-ALOJAMIENTO.md`: plan, no ejecutado.

### [HISTÓRICO] Estado 4A-R (autónoma, sin computador)
Hecho sin Docker: herramientas de baseline/reconciliación y volcado probadas con datos sintéticos; `validar_todo.py`; suite real-local preparada; 6 pruebas Deno de Edge; corrección de imágenes huérfanas en admin web (+2 pruebas); checklist móvil; docs de staging. Bloqueado: Supabase local real, volcado de producción, push (repo público), dispositivos, Brevo/Turnstile reales, validación contable. Siguiente paso: `TIENDA-ACCIONES-PENDIENTES-PROPIETARIO.md`.

### [HISTÓRICO] Aceptación final RC6 (2026-12-03)
RC6 congelada en `558d935` (sin RC7). Paquete de aceptación (solo documentación): `TIENDA-RC6-ACEPTACION-FINAL.md`,
`TIENDA-RC6-GUIA-OPERATIVA-PROPIETARIO.md`, `TIENDA-RC6-UAT.md` y `TIENDA-PLAN-DESPLIEGUE-PENDIENTE.md` §RC6. Veredicto web:
candidata técnica aceptable para UAT, lanzamiento no autorizado (B1-B8). Producción NO-GO. DR-10 abierto.

### [HISTÓRICO] RC7 (2026-12-03)
Instancia desechable propia `~/mcp930-rc7` (API 57321, solo 127.0.0.1; iniciar/detener con `WORK=$HOME/mcp930-rc7 staging_local.sh`).
Edge con `.env.funciones` (suite real) o `.env.funciones.e2e` (E2E; `EMAIL_ALLOWLIST` en dominio `.invalid`: ningún envío).
E2E real: `MCP_E2E_REAL=1 … npx playwright test tests/tienda-real-rc7.spec.js tests/tienda-real-rc6.spec.js tests/tienda-real.spec.js --workers=1`.
Recuperación: `PREVIO=<respaldo RC6> bash supabase/scripts/recuperacion_rc7_docker.sh`. Estabilidad: `campana_estabilidad_rc7.sh`.
Documentos RC7: ARQUITECTURA-Y-MODELO, CRITERIOS-Y-TRAZABILIDAD, GUIA-OPERATIVA, UAT, INVENTARIO-INTEGRACION, INFORME-FINAL.

### [HISTÓRICO] RC8 (2026-12-07) · simplificación definitiva (alcance congelado)
- Instancia local: `~/mcp930-rc8` (API 58321, BD 58322; solo 127.0.0.1). Edge: `supabase functions serve --workdir ~/mcp930-rc8 --env-file ~/mcp930-rc8/.env.funciones.e2e`
  (o `.env.funciones.regresion` para la suite real; ambas con `EMAIL_ALLOWLIST=@envio-bloqueado.invalid`).
- Regresión: `SUPABASE_WORKDIR=~/mcp930-rc8 python3 supabase/scripts/validar_todo.py --modo todo` (requiere PostgreSQL nativo en 55440,
  `BASELINE` y `CORTE`).
- Recuperación: `supabase/scripts/recuperacion_rc8_docker.sh`; estabilidad: `supabase/scripts/campana_estabilidad_rc8.sh`.
- Documentos: `TIENDA-RC8-INFORME-FINAL.md`, `TIENDA-RC8-ARQUITECTURA-Y-MODELO.md`, `TIENDA-RC8-UAT.md`, `TIENDA-RC8-CRITERIOS-Y-TRAZABILIDAD.md`.
- No habrá RC9: los cambios futuros solo tras la aceptación del propietario y con su autorización expresa.

### [HISTÓRICO] Aceptación operativa y contable (2026-12-03) — solo documentación
- RC8 aceptada por el propietario como candidata técnica local definitiva; código congelado (`10a0186`).
- Decisiones del propietario DEC-Q3…DEC-Q7 y DEC-RC8-2 registradas (`TIENDA-DECISIONES-APROBADAS.md`), con procedimientos P-MON,
  P-COB, P-CRE, P-REE, P-AJU y P-CUS (`TIENDA-PROCEDIMIENTOS-FINANCIEROS-EXTERNOS.md` §RC8).
- Dossier para el profesional: `TIENDA-DOSSIER-CONTABLE-DEFINITIVO-ES.md` y `-FR.md`. Compatibilidad con RC8 e incompatibilidades:
  `TIENDA-CIERRE-DOCUMENTAL-DR10.md`. Acciones: O-1…O-14.
- Siguiente paso: enviar el dossier (propietario). DR-10 abierto; no hay RC9; producción NO-GO.

### [HISTÓRICO] RC8.1 (2026-12-03) · Autorización financiera de superadministradoras — local, SIN commit
- Migración `20261208100000_tienda_rc81_superadmin_financiero.sql`; pruebas `supabase/tests/store_audit_rc81.py` (RC81-01…16) y
  `tests/roles-financieros.spec.js`; rollback `supabase/rollbacks/tienda_rc81.down.sql` (generado por `generar_rollback_rc81.py`);
  recuperación `supabase/scripts/recuperacion_rc81_docker.sh` (PREVIO = respaldo RC8 con datos).
- Informe: `TIENDA-RC81-INFORME-FINAL.md`. Matriz y seguridad: `TIENDA-RC81-MATRIZ-PERMISOS-Y-SEGURIDAD.md`.
- Estado: congelada en local; commit y push **pendientes de autorización** (O-16). DR-10 abierto; producción NO-GO.
- O-15 aprobada (cuentas personales, identidad verificada, revisión mensual, revocación): control organizativo en P-PER; ejecución pendiente.

### [HISTÓRICO] Cierre RC8.1 previo a la Fase A
- **Código:** rama privada `feature/tienda-solidaria` de `macarthurjp/mcp930-development`. RC8.1 aceptada técnicamente en local (O-16).
  SHA en `TIENDA-RC81-INFORME-FINAL.md` §15 y en el commit de documentación posterior.
- **Arquitectura y modelo:** `TIENDA-RC8-ARQUITECTURA-Y-MODELO.md` (moneda única DOP, compensación simplificada, móvil completo) y
  `TIENDA-RC81-MATRIZ-PERMISOS-Y-SEGURIDAD.md` (permisos granulares; superadministradoras solo con concesión explícita de otra
  persona).
- **Migraciones:** 16 de la tienda, de `20261202100000` a `20261208100000` (ver la nota de fechas futuras en el informe RC8.1 §15).
- **Pruebas:** `validar_todo --modo todo` 23/23 (942); estabilidad 20/20 (540); recuperación RC8.1 20/20.
- **Respaldos:** `~/MCP930-respaldos-tienda/20261203-195745-rc8/` (RC8) y `20261203-215846-rc81/` (RC8.1), verificados. No borrar.
- **Decisiones vigentes:** GOB-1 (ajustada por DEC-SA), REE-1, JUS-1, DR-ANT, DEC-Q3…Q7, DEC-RC8-2, DEC-CTA, DEC-O2/O3, DEC-SA,
  O-15, O-16.
- **Limitaciones:** cuentas secundarias (control organizativo O-15); sin prueba en dispositivo; sin envíos reales; DR-10 abierto.
- **Siguiente trabajo (exclusivamente):** preparación administrativa, validación contable (enviar el dossier ES/FR), UAT y requisitos
  de lanzamiento. Sin RC9. Producción NO-GO.
- **SHA definitivo de RC8.1:** `b0040195df678d596239405c12c2677fde3f593c` (O-16 ejecutada y verificada); la documentación de la ejecución está en el commit siguiente.
