# Tienda Solidaria · RC8 · Informe final de la simplificación definitiva

Fecha: 2026-12-07 (ejecución local). Rama privada `feature/tienda-solidaria` de `macarthurjp/mcp930-development`. Producción:
**NO-GO**. Alcance **congelado** tras RC8 (no habrá RC9).

## 1. Resumen ejecutivo
RC8 deja la Tienda Solidaria en su forma definitiva y más sencilla, sin perder controles:
- **Una sola moneda** (DOP o EUR), sin conversiones.
- **Permisos financieros** gestionados con el sistema de roles de siempre: sin plantillas, sin solicitudes y sin exigir varias
  superadministradoras.
- **La app** cubre toda la administración salvo permisos y exportaciones.
- **Liquidaciones**: esperado − recibido − ajustes autorizados = pendiente, sin compensaciones automáticas.

Se conservan:
- la doble validación entre dos personas;
- los cobros parciales;
- los informes y avisos avanzados;
- el historial inmutable de permisos.

Resultados:
- Regresión completa: **22/22 pasos, 906 pruebas superadas, 0 fallos**.
- Recuperación: **31/31**.
- Estabilidad: **20/20 recorridos, 540/540 pruebas, 5 arranques en frío**.

Se encontraron y corrigieron 5 defectos de RC8 antes del cierre (§6), dos de ellos importantes: la migración no se podía aplicar
sobre una base con liquidaciones, y un crédito podía perderse si el vendedor además pagaba.

## 2. Resultados RC8-01…06

| Req. | Resultado | Verificación |
|---|---|---|
| RC8-01 Moneda única | **Cumplido.** DOP o EUR en la configuración; cobros sin moneda ni tipo de cambio; mezcla imposible; cambio bloqueado con 6 tipos de pendiente; historia sin convertir | RC8-M01, RC6-M18, RC7-C04, PW, E2E; REC a) |
| RC8-02 Permisos centrales | **Cumplido.** Ver §3 | RC7-P02/P03/P04, T01, L01, S01; E2E rc7; RBAC 107 × 3; REC a) |
| RC8-03 Móvil completo | **Cumplido en código** (sin dispositivo, sin compilación, por decisión) | node 36, jest 13, tsc, lint; firmas RPC contra la base |
| RC8-04 Informes | **Conservados**; solo el saldo y la moneda en pantalla | casos financieros 20/20; E2E rc6 informe y exportación |
| RC8-05 Avisos | **Conservados**; correos de liquidación con moneda y ajustes; ningún envío real | Deno 35; suite real 33; EST avisos «enviada» = 0 |
| RC8-06 Compensación | **Cumplido.** Sin FIFO; créditos por ajuste manual de dos personas; exceso tratado; sin cierre con pendiente | SA 14, M12, C31, RC8-M02; E2E rc6 |

## 3. Funcionalidad conservada y complejidad retirada
Matriz completa en `TIENDA-RC8-ARQUITECTURA-Y-MODELO.md` §7.
- **Retirado de la operativa:**
  - tipos de cambio y conciliación multimoneda;
  - compensación automática FIFO;
  - circuito de solicitudes y autorizaciones financieras de RC7 (7 RPC eliminadas: `admin_fin_*` ×5, `admin_rol_desde_plantilla`, `admin_rol_diferencias`; tablas conservadas como historia);
  - 6 plantillas de perfil;
  - la exigencia de 2-3 superadministradoras.
- **Nada se borra:** ningún dato financiero ni columna histórica.

## 4. Arquitectura, permisos y migraciones
- **Migración única** `20261207100000_tienda_rc8_simplificacion.sql`: incremental y atómica. Despliegue futuro: 15 migraciones de
  la tienda.
- **Permisos financieros.** Las claves financieras se asignan por rol o por excepción individual. Las guardas `admin_guardia_fin_*`
  impiden concedérselas a uno mismo por cualquier vía. Nunca tienen efecto en una superadministradora.
- **Separación de funciones.** Solo la superadministración gestiona permisos, así que quien concede no opera dinero y no caben
  concesiones recíprocas. La autoridad inicial queda establecida de forma segura con la superadministración existente: no hizo
  falta ninguna decisión del propietario.
- **Migración de datos RC7.** Las autorizaciones vigentes de cuentas no superadministradoras pasan a ser excepciones con el mismo
  derecho (REC a: 53 pares persona·clave idénticos). Las de superadministradoras no se convierten (GOB-1). Las solicitudes
  pendientes se cancelan con motivo. Las plantillas sin asignar se eliminan. Todo queda en el historial.
- **Impacto en otros módulos.**
  - Pantalla de roles (`admin.html`, `roles-admin.js`): las claves financieras se pueden elegir en roles y excepciones; el panel
    RC7 pasa a ser un resumen.
  - Edge: solo `plantillas.ts`.
  - Eventos, devocionales, push, galería, comunidad y autenticación: sin cambios; RBAC 107/107 en las tres bases.
  - Las versiones publicadas de la app conservan las claves `store_*` al guardar roles.

## 5. Resultados de las pruebas

| Suite | Resultado |
|---|---|
| `validar_todo --modo todo` (instalación limpia RC8 desde baseline + 15 migraciones) | **22 PASS / 0 FAIL / 0 BLOCKED · 906 pruebas** |
| store_audit (Supabase real / baseline real) | 85/85 · 85/85 (incluye RC8-M01 y RC8-M02) |
| store_audit (emulada) | 80/80 + 5 **omitidas** (sin esquema central de roles; se ejecutan en real y baseline) |
| RBAC (emulada / baseline / real) | 107/107 × 3 |
| Escenario B (actualización sobre baseline real) | 18/18 |
| Actualización RC5→RC6 | 41/41 |
| Casos financieros (cálculo independiente) | 20/20 |
| Suite real (Auth, PostgREST, Storage, Edge, cron) | 33/33 |
| Playwright red simulada | 80/80 |
| Deno (Edge con servicios simulados) | 35/35 |
| Móvil: node / jest / tsc / lint | 36/36 · 13/13 · OK · 0 errores (1 aviso antiguo en `ui.tsx`) |
| Rollback RC8→RC7 versionado = generado | 1/1 |
| E2E real (tienda-real, rc6, rc7) | 27/27 en cada recorrido de la campaña (§8) |
| Recuperación RC8 (§7) | 31/31 |

Pruebas modificadas, nuevas y retiradas, con su motivo: `TIENDA-RC8-CRITERIOS-Y-TRAZABILIDAD.md` §2-§4. Ninguna se modificó para
ocultar un fallo.

## 6. Defectos encontrados y corregidos (todos antes del commit)

| # | Defecto | Gravedad | Corrección | Prueba |
|---|---|---|---|---|
| D1 | La migración RC8 fallaba sobre una base RC7 **con** liquidaciones: rellenar la moneda dejaba avisos diferidos pendientes y no se podía reactivar el disparador | Alta (bloqueaba la actualización real) | Se desactiva también `tienda_notif_liquidacion` durante el relleno (sin avisos espurios) | REC a), b) |
| D2 | Si se aplicaba un crédito y el vendedor pagaba además el total, el exceso no se detectaba; la liquidación podía cerrarse y el crédito consumido se perdía | Alta (pérdida de créditos) | exceso = recibido + ajustes − esperado | RC8-M02 (nueva) |
| D3 | Una liquidación cubierta solo con un crédito aplicado no podía cerrarse (pedía justificante bancario) | Media | `tienda_liquidacion_confirmar` acepta un `credito_aplicado` aprobado | SA 14, E2E rc6 |
| D4 | Cuatro mensajes de error decían «DOP» aunque la moneda fuera EUR | Baja | Muestran la moneda de la liquidación | RC8-M02 |
| D5 | La conversión de autorizaciones fallaba con las guardas de RC7 aún activas (ensayo) | Media | Guardas retiradas antes de la conversión | REC a) |

## 7. Recuperación y rollback (`recuperacion_rc8_docker.sh`, 31/31)
- **a) Actualización RC7→RC8 sobre un respaldo RC7 con datos sintéticos:**
  - pedidos, operaciones, reembolsos, créditos, liquidaciones, cobros, justificantes, auditoría y avisos intactos;
  - ninguna liquidación cambia de estado;
  - moneda rellenada en las 7 liquidaciones (DOP);
  - derechos financieros efectivos de las cuentas no superadministradoras idénticos (53 pares);
  - las superadministradoras pierden sus 12 pares (GOB-1);
  - historial conservado (9 138 filas previas).
- **b)** Fallo inyectado: atómico. Después, reaplicación limpia.
- **c)** Respaldo y restauración de la base RC8 en uso, con las guardas.
- **d) Rollback:**
  - **negado** con datos de RC8;
  - aplicado sin ellos, con un esquema **idéntico** al de RC7 (0 diferencias estructurales);
  - las 6 plantillas restauradas y el historial conservado.
- **e)** Auditoría de RC7 (commit `3bef61c`) sobre la base devuelta: 83/83.

## 8. Estabilidad (`campana_estabilidad_rc8.sh`)
**20/20 recorridos consecutivos sin reintentos, 540/540 pruebas E2E reales (27 por recorrido: tienda-real, tienda-real-rc6,
tienda-real-rc7), 0 fallos.** 5 arranques en frío (recorridos 1, 5, 9, 13 y 17; 35-49 s), siempre solo en 127.0.0.1; duración por
recorrido 79-116 s. Datos acumulados: 140 pedidos, 100 liquidaciones cerradas, 100 cobros validados, 20 créditos aplicados, 780 avisos.
Integridad al final, todas a **0**:
- avisos aceptados por Brevo (ningún envío real);
- claves de aviso duplicadas;
- cierres no auditados exactamente una vez;
- cierres por quien preparó;
- cobros validados por quien los registró;
- pedidos con total ≠ suma de operaciones;
- operaciones en dos liquidaciones;
- cerradas con pendiente o exceso;
- créditos aplicados por encima de su importe;
- ajustes aprobados por quien los propuso;
- cobros en otra moneda o con tipo de cambio;
- superadministradoras con claves financieras;
- autoconcesiones en el historial.

Evidencia: `~/mcp930-rc8/informe/rc8/estabilidad/`.

## 9. Estado real de la administración móvil
- **Código completo** en la rama privada: 6 pestañas con los mismos permisos y reglas que la web. Detalle en
  `TIENDA-PARIDAD-WEB-MOVIL.md` §RC8.
- **Verificado:** con pruebas de lógica y de componentes, tipado y lint, y comparando cada nombre y parámetro de RPC con la base
  RC8.
- **No verificado:** en un dispositivo iOS/Android ni en una compilación nativa (no autorizado: sin OTA, publicación ni
  compilación). Los pasos M1-M5 del UAT lo cubren cuando el propietario lo autorice.
- **Limitaciones (por decisión):**
  - reembolsos parciales por línea, elección de operaciones concretas al preparar, exportaciones y permisos: solo en la web;
  - justificantes desde la galería (imagen), no PDF.

## 10. Riesgos residuales
1. **Sin validación contable** (DR-10). Se añaden 3 preguntas RC8 en `TIENDA-RESUMEN-CONTABLE.md`.
2. **Superadministradoras con autorizaciones RC7 pierden su derecho** al migrar (efecto buscado por GOB-1). Producción nunca tuvo
   RC7, así que el impacto actual es nulo.
3. **La app de la tienda no se ha probado en un dispositivo.**
4. **Los reembolsos son declarados**, no verificados (REE-1). La URL firmada de 60 s se mantiene (JUS-1).
5. **Requisito de personal:** la doble validación necesita **dos personas distintas** no superadministradoras con permisos
   financieros.
6. **Envíos reales:** Brevo sigue sin verificarse con envíos reales (prohibido en esta fase).

## 11. Versiones, respaldo y recuperación
- **Commit funcional:** `10a01868339fed3c71823643b0ae8193b2adf7be` (`10a0186`). **Commit de documentación:** el siguiente commit de la rama, que contiene este informe
  (`git log -1 --format=%H -- docs/TIENDA-RC8-INFORME-FINAL.md`). Base anterior: `702228e`.
- **Remoto:** `macarthurjp/mcp930-development` (privado), rama `feature/tienda-solidaria`, push sin forzar, local = remoto
  comprobado.
- **Respaldo:** `~/MCP930-respaldos-tienda/20261203-195745-rc8/`, con:
  - `git bundle` verificado de la rama;
  - volcado de la instancia RC8 tras la campaña;
  - volcados de recuperación y evidencias de regresión, recuperación y estabilidad;
  - `SHA256SUMS`.
- **Recuperación del código:** `git clone <bundle> -b feature/tienda-solidaria`.
- **Recuperación de la base:** `pg_restore` del volcado en una base nueva local (procedimiento de `recuperacion_rc8_docker.sh` c).

## 12. Acciones del propietario (lista final)
O-1…O-10 en `TIENDA-ACCIONES-PENDIENTES-PROPIETARIO.md` §RC8:
- DR-10;
- designación de responsables con permisos granulares;
- dos personas distintas para validar;
- alta real de vendedores;
- UAT firmado (`TIENDA-RC8-UAT.md`);
- responsable de Brevo;
- revocación de la clave de Staging;
- política de conservación;
- respaldo de producción;
- autorización de despliegue y moneda inicial.

## 13. Veredicto por componente

| Componente | Veredicto |
|---|---|
| Base de datos (RC8-01/02/06) | **Aceptado técnicamente** (local) |
| Web de administración y tienda pública | **Aceptado técnicamente** (local) |
| Edge Functions | **Aceptado técnicamente** (sin envíos reales) |
| Administración móvil | **Código aceptado**; validación en dispositivo pendiente |
| Informes y avisos | **Aceptado técnicamente** |
| Recuperación y rollback | **Aceptado** (31/31) |
| Contabilidad | **Pendiente** (DR-10) |
| Producción | **NO-GO** (O-1…O-10) |
