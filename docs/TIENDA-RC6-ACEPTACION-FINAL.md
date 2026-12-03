# Tienda Solidaria · RC6 · Aceptación final y preparación del lanzamiento web

Fecha: 2026-12-03 · Roles: Release Manager, auditoría QA, seguridad y sistemas financieros · **Sin funcionalidad nueva.**
Documentos hermanos: `TIENDA-RC6-GUIA-OPERATIVA-PROPIETARIO.md` (procedimientos y matriz de permisos), `TIENDA-RC6-UAT.md` (guion
de aceptación manual), `TIENDA-PLAN-DESPLIEGUE-PENDIENTE.md` §RC6 (plan de producción, sin ejecutar).

## 1. Línea base verificada (§1)

| Elemento | Estado real verificado |
|---|---|
| RC6 funcional | `558d9359467fbc3756d7e630c29d500b045b0858` (sin cambios no documentales posteriores) |
| Documentación RC6 | `318b22f` (solo `docs/`) + este paquete de aceptación (solo `docs/`) |
| Repositorio / rama | `macarthurjp/mcp930-development` (PRIVADO, Actions desactivado) · `feature/tienda-solidaria` |
| Pruebas | 828 (`validar_todo --modo todo` 20/20 pasos) · estabilidad 20/20 recorridos, 400/400 · recuperación 17/17 |
| Respaldo final | `~/MCP930-respaldos-tienda/20261203-133304-rc6/` (bundle + volcados + `SHA256SUMS`, verificado) |
| RC5 | `2608169` y su respaldo conservados; resultados RC5 separados (ver §5.5) |
| Producción | **NO-GO** · sin cambios · `main` sin cambios por esta fase |

RC6 queda **congelada** (§2): ninguna modificación funcional, ninguna RC7. Las 828 pruebas **no se repiten** en esta fase: no
hay cambios de código desde `558d935` que lo justifiquen.

## 2. Las siete preguntas contables (DR-10) (§3)

Texto **literal** de `TIENDA-INFORME-VALIDACION-CONTABLE-RC6.md` §6. `TIENDA-CUESTIONARIO-CONTABLE.md` (17 preguntas + anexo
R-01…R-16, para firmar) remite a esa misma lista como «cuestionario residual RC6»; `TIENDA-DOSSIER-CONTABLE.md` remite al informe
RC6; `TIENDA-MATRIZ-FORMULAS.md` contiene las fórmulas a las que se refieren las preguntas 2-5. **No se responde en nombre del
propietario ni del profesional contable**: la columna «respuesta operativa recomendada» es solo una medida prudente de operación
mientras no haya dictamen; no es una respuesta fiscal.

| ID | Texto exacto | Motivo | Decisión relacionada | Respuesta operativa recomendada (provisional, no fiscal) | Impacto en RC6 | ¿Decisión del propietario? | ¿Validación profesional? | ¿Bloquea el lanzamiento web? |
|---|---|---|---|---|---|---|---|---|
| Q1 | Clasificación del aporte (donación, comisión, cuota u otra) y documento que debe emitir MCP930 al recibirlo (DR-10, P09). | De la clasificación dependen el tratamiento fiscal en Luxemburgo y el documento que MCP930 entrega al vendedor; el software no emite ninguno. | DR-10, P09, P15, I-11 | No emitir ningún documento al vendedor ni calificar el aporte en comunicaciones; registrar la recepción solo como «aporte recibido» con su justificante. | Ninguno si la respuesta no exige un documento emitido por el sistema; si lo exige, es funcionalidad nueva (RC7). | Sí (qué documento entregar, una vez conocido el dictamen) | **Sí** | **Sí** para confirmar liquidaciones (cobro de aportes). Ver §8 (B1). |
| Q2 | Método de redondeo (mitad lejos de cero) y redondeo por línea: ¿aceptable? (P-02, P14). | Afecta a todos los importes de todas las órdenes desde la primera venta; cambiarlo después crea incoherencias con el histórico. | DR-10, P14, P07, P13 | Ninguna alternativa: debe confirmarse antes de la primera orden real. | Si se rechaza: cambio de fórmulas = RC7 + nueva validación completa. | No (es técnico-contable) | **Sí** | **Sí** (afecta a cada orden). |
| Q3 | Reembolso parcial: ¿es correcto el reparto proporcional de ITBIS y aporte por fracción acumulada? | El reembolso parcial reparte ITBIS y aporte en proporción a lo devuelto; hay que confirmar que es el tratamiento correcto. | DR-46, P12 | Mientras no haya dictamen: preferir reembolsos **totales** de la operación; si hay que hacer uno parcial, anotar el motivo y revisarlo con el profesional. | Si se rechaza el método: RC7 (fórmula de reparto). | Sí (aceptar la restricción provisional) | **Sí** | No, con la restricción provisional (S-08). |
| Q4 | Crédito a favor del vendedor: ¿tratamiento contable de la compensación en liquidaciones futuras y su plazo máximo? | Los créditos por reembolsos de aportes ya liquidados se compensan solos (FIFO) sin plazo máximo. | DR-46, P12, CA-09 | Revisar cada mes los saldos a favor (informe «vendedores»); si un crédito no se compensa en 90 días, escalarlo al propietario. | Si se fija un plazo con efecto automático: RC7. Si es solo control manual: ninguno. | Sí (plazo de revisión y qué hacer con los créditos antiguos) | **Sí** | No. |
| Q5 | Recepción en EUR: tipo de cambio a usar para el registro (efectivo, de referencia u oficial) y tratamiento de la diferencia de cambio. | El sistema registra el tipo de cambio manual y calcula la diferencia frente al aporte en DOP, que no cambia. | DR-48, P16, CA-11 | Registrar el tipo **efectivo** que muestre el justificante bancario (es lo que exige P16) y conservar el justificante; no asentar la diferencia de cambio hasta el dictamen. | Ninguno (el registro ya separa importe, comisión, tipo y diferencia). | No | **Sí** | No. |
| Q6 | Comisiones bancarias: ¿quién las asume y cómo se registran? | La conciliación registra la comisión por separado, pero no decide quién la paga. | DR-48, P16, R-13 | Registrar siempre la comisión en su campo; no descontarla ni reclamarla al vendedor hasta que el propietario y el profesional decidan. | Ninguno (se registra por separado). | **Sí** (política con los vendedores; puede ir en el acuerdo) | **Sí** (registro contable) | No. |
| Q7 | Conservación: plazo y formato de custodia de justificantes y exportaciones. | Los justificantes son **imborrables** en el sistema y las exportaciones contienen datos personales de compradores. | DR-48, DR-50, R-15, P-17 | Guardar las exportaciones solo en una ubicación privada de MCP930, sin reenviarlas; no subir justificantes con datos innecesarios. | Ninguno salvo que se exija borrar o anonimizar en el sistema (RC7). | **Sí** (política de conservación y protección de datos) | **Sí** (y asesoría de protección de datos si procede) | No para el software; **sí** antes de subir el primer justificante real (S-07, S-11). |

**DR-10 sigue ABIERTO.** No se declara cerrado sin el dictamen profesional firmado.

## 3. Salvedades RC6 (§4)

Escalas: gravedad Alta/Media/Baja; probabilidad Alta/Media/Baja. Ninguna salvedad se **autoacepta**: la columna «decisión» indica
quién debe aceptarla. Evidencias de código: `supabase/migrations/20261205120000_tienda_rc6_finanzas.sql` (F),
`20261116120000_central_admin_roles.sql` (R), `send-store-notifications/index.ts` (N).

### 3.1 Seguridad y permisos

| ID | Descripción | Gravedad | Prob. | Impacto | Evidencia | Control compensatorio | Riesgo residual | ¿Corrección? | ¿Bloquea web? | ¿Diferible a móvil? |
|---|---|---|---|---|---|---|---|---|---|---|
| S-01 | **Vía excepcional del superadministrador.** Sin permiso explícito, un superadministrador puede preparar, reembolsar, conciliar, confirmar, anular y subir justificantes indicando un motivo de ≥ 15 caracteres; queda `acceso_excepcional` en `tienda_auditoria` y la liquidación guarda `excepcional_confirmacion`. **P17 dice literalmente** «solo un usuario con permiso financiero expreso confirma»; **DR-49** (aprobada) autoriza esta excepción auditada. Hay tensión literal entre ambas. | Alta | Baja | Un superadministrador confirma una liquidación sin autorización financiera | F: `tienda_exigir_financiero` (pasos 1-3), `tienda_liquidacion_confirmar` l. 620-642; E2E-R permisos | Motivo obligatorio, auditoría inmutable, revisión mensual de `acceso_excepcional` (guía §9) | Medio hasta que el propietario lo acepte | No, si el propietario confirma que DR-49 prevalece sobre P17; si no, desactivarla es RC7 | **Sí, hasta la decisión DEC-1** | No |
| S-02 | **Autoasignación de permisos.** Un superadministrador puede asignarse a sí mismo un rol con permisos financieros explícitos: entonces sus acciones ya no se marcan como excepcionales. Las tablas de asignación solo guardan el estado actual (sin historial): al retirarse el rol, no queda rastro del permiso. Las acciones siguen atribuidas a su usuario (`confirmada_por`, `user_id`). | Media | Baja | Se elude la señal `acceso_excepcional` | R: `admin_role_assignments` (`assigned_by`, `assigned_at`, sin historial) | Lista cerrada de personas con roles financieros (guía §8); captura mensual de asignaciones; contraste con la auditoría | Medio | Historial de roles = RC7 (recomendable, no urgente) | No, con el control mensual | No |
| S-03 | **Autoaprobación.** La misma persona puede preparar y confirmar una liquidación; solo se audita (`misma_persona_que_preparo`). | Media | Media | Ausencia de doble control en el cobro de aportes | F: `tienda_liquidacion_confirmar` | Roles separados (Tesorería-prepara / Tesorería-confirma); revisión mensual del campo de auditoría | Bajo con roles separados; medio si una sola persona lleva tesorería | Bloqueo técnico = RC7 (decisión DEC-2) | No | No |
| S-04 | **Permisos aún no asignados.** Nadie tiene todavía permisos financieros explícitos: sin asignarlos, todo uso financiero sería excepcional. | Media | Alta | Uso rutinario de la vía excepcional | `TIENDA-ACCIONES-PENDIENTES-PROPIETARIO.md` A5 | Asignación previa al lanzamiento (guía §8) | Nulo tras A5 | No (operativa) | **Sí** (paso previo obligatorio) | No |
| S-05 | **URL firmada de 60 s** para ver justificantes: quien la abre puede descargar el archivo y reenviarlo. | Baja | Baja | Fuga de un justificante | F: política de lectura del bucket; lectura auditada | Solo roles con `receipts`/`settle`; cada consulta queda auditada | Bajo | No | No | No |

### 3.2 Reembolsos

| ID | Descripción | Gravedad | Prob. | Impacto | Evidencia | Control compensatorio | Riesgo residual | ¿Corrección? | ¿Bloquea web? | ¿Diferible a móvil? |
|---|---|---|---|---|---|---|---|---|---|---|
| S-08 | Reparto proporcional de ITBIS y aporte en reembolsos parciales **sin validación profesional** (Q3). | Media | Media | Importe de aporte o ITBIS discutible en un reembolso parcial | `tienda_reembolsar`; R6-M11; E2E-R paso 11 | Preferir reembolsos totales hasta el dictamen; anotar motivo | Bajo con la restricción | Solo si el dictamen la rechaza (RC7) | No | No |
| S-09 | **«Marcar ejecutado» es una declaración**: el sistema no verifica que el vendedor devolvió el dinero al comprador; solo exige el justificante. | Media | Media | Reembolso marcado como hecho sin haberse hecho | `tienda_reembolso_ejecutado` + justificante | Justificante obligatorio; contacto con el comprador en caso de duda (guía §5) | Bajo | No | No | No |
| S-10 | Crédito a favor del vendedor sin plazo máximo (Q4). | Baja | Baja | Créditos antiguos sin compensar | CA-09; informe «vendedores» | Revisión mensual de saldos | Bajo | No | No | No |

### 3.3 Conciliación

| ID | Descripción | Gravedad | Prob. | Impacto | Evidencia | Control compensatorio | Riesgo residual | ¿Corrección? | ¿Bloquea web? | ¿Diferible a móvil? |
|---|---|---|---|---|---|---|---|---|---|---|
| S-12 | **Confirmación con recibido ≠ neto.** La confirmación exige conciliación con justificante, pero **no** bloquea si lo recibido (en DOP equivalente) difiere del aporte neto: solo audita la diferencia. | Media | Media | Se confirma una liquidación cobrada de menos | F: `tienda_liquidacion_confirmar` (solo audita `diferencia`) | La persona que confirma comprueba la diferencia en pantalla; si no es 0, anular la conciliación o anotar el motivo; revisión mensual | Medio hasta la decisión DEC-3 | Bloqueo o tolerancia = RC7 (DEC-3) | No, con el control manual | No |
| S-13 | Tipo de cambio **manual** sin contraste con una fuente de referencia (Q5). | Media | Media | Error de tecleo en el tipo de cambio | `tienda_conciliacion_registrar` | Justificante obligatorio con el tipo efectivo; revisión del confirmador (doble control S-03) | Bajo con doble control | No | No | No |
| S-14 | Tratamiento de comisiones bancarias sin decidir (Q6). | Baja | Alta | Registro contable inconsistente | Campo separado `comision` | Registrar siempre la comisión aparte | Bajo | No | No | No |

### 3.4 Informes, exportaciones y justificantes

| ID | Descripción | Gravedad | Prob. | Impacto | Evidencia | Control compensatorio | Riesgo residual | ¿Corrección? | ¿Bloquea web? | ¿Diferible a móvil? |
|---|---|---|---|---|---|---|---|---|---|---|
| S-07 | **Justificantes imborrables** (sin políticas UPDATE/DELETE): un archivo subido por error (o con datos personales de más) no puede retirarse desde la aplicación. | Media | Baja | Conservación indebida de datos personales | Bucket `tienda-justificantes` sin políticas de borrado | Revisar el archivo antes de subirlo (guía §6); retirada excepcional solo por el responsable técnico, con autorización y registro | Bajo-medio | Política Q7; un procedimiento de retirada auditado sería RC7 | No (sí la política antes del primer justificante real) | No |
| S-11 | **Exportaciones con datos personales** (nombre y teléfono del comprador) fuera del sistema. | Media | Media | Pérdida de control sobre datos personales | `tienda_reporte`; cada exportación auditada | Solo rol con `export`; almacenamiento privado; no reenviar | Medio hasta la política Q7 | No | No (sí la política) | No |
| S-15 | Los informes **no son documentos fiscales** (lo dicen en pantalla, PDF y correo). | Baja | Baja | Uso indebido como comprobante | P15; plantillas | Leyenda visible | Bajo | No | No | No |
| S-16 | **Los vendedores no reciben notificación automática** (el campo `contacto_email` no se usa): solo reciben correo el comprador y `CONTACT_EMAIL`. | Media | Alta | El vendedor no se entera de un pedido a tiempo y la reserva caduca | N; CA-16 | Aviso manual del equipo (guía §4) dentro del plazo de reserva | Bajo con procedimiento | Notificación automática = RC7 (decisión DEC-4) | No, con el procedimiento | No |

### 3.5 Conformidad de la intervención del superadministrador con DR-49 y P17

- **DR-49** («autorización financiera explícita; intervención del superadministrador auditada»): **conforme**. Comprobado en
  código: permiso explícito → acción normal; superadministrador sin permiso → motivo ≥ 15 caracteres + `acceso_excepcional`;
  resto → error 42501. Cubre preparar, descartar, reembolsar (líneas, total, ejecutado, justificante), conciliar, anular, confirmar
  y justificantes de liquidación.
- **P17** («solo un permiso financiero expreso confirma, con justificante»): **conforme en el uso normal y con excepción documentada**.
  El justificante es obligatorio también por la vía excepcional, pero la confirmación excepcional **no** tiene permiso expreso.
  Como DR-49 es posterior y concreta, el equipo interpreta que la amplía. **Esa interpretación debe confirmarla el propietario
  (decisión DEC-1).** No se autoacepta.
- **Límite comprobado**: la señal excepcional puede eludirse con la autoasignación (S-02). La atribución por usuario no se pierde.

## 4. Brevo: verificación documental (§10)

| Punto | Estado |
|---|---|
| Revocación de la clave temporal «MCP930 Staging» (DR-39) | **PENDIENTE**: acción C1 del propietario en el panel de Brevo; no consta evidencia de revocación. No se consultó Brevo ni se usó ninguna credencial. |
| Procedimiento de revisión manual (DR-30) | **Existe**: `TIENDA-BREVO-PROCEDIMIENTO-OPERATIVO.md` §1-§8 (estados, revisión diaria, no entregado, reintento, contacto manual, incidencias, responsable técnico, clave de Staging). |
| Responsable designado (DR-43) | **No designado** (aplazado). El procedimiento de lanzamiento exige una persona para la revisión diaria → bloqueo B7. |
| Compatibilidad multivendedor RC6 | **Compatible**: `plantillas.ts` agrupa por vendedor (importe e instrucciones de pago por operación) y nunca muestra el aporte; pruebas Deno `plantillas.test.ts`; `submit-store-order` RC6. Sin envíos reales (clave ficticia). **Falta**: notificación al vendedor (S-16). |

## 5. Matriz de aceptación consolidada (§5)

Estados: **IMPL** implementada completamente · **PARCIAL** · **PEND** pendiente · **EXT** externa al software · **NV** no verificada.

### 5.1 Decisiones DR-01…DR-51

| ID | Resumen | Estado | Nota / evidencia |
|---|---|---|---|
| DR-01…DR-05 | — | **NV** | No existe registro documental en el repositorio: la tabla de `TIENDA-DECISIONES-APROBADAS.md` empieza en DR-06 (Fase 3). Se recomienda que el propietario confirme si existieron y su contenido. |
| DR-06 | Reserva 72 h configurable y prorrogable | IMPL | `20261203100000`; RC5/RC6 |
| DR-07 | Administración de artículos en la app | IMPL (código) | Validación en dispositivo pendiente (§6) |
| DR-08 | WhatsApp `wa.me` | IMPL | |
| DR-09 | Exportar solo en web | IMPL | |
| DR-10 | Redondeo por línea; validación contable | **PARCIAL / EXT** | Implementado; dictamen profesional pendiente (Q1-Q7) |
| DR-11 | Configuración solo en web | IMPL | |
| DR-12 | Local primero | IMPL | |
| DR-13 | Baseline A, nunca `migration repair` | PARCIAL | Estrategia definida; ejecución en producción pendiente (W2) |
| DR-14 | Producción solo estructural y de lectura | IMPL | Respetado |
| DR-15 / DR-21 | Push solo a la rama del repo privado | IMPL | Verificado en esta fase |
| DR-16 | Continuar en el equipo del propietario | IMPL | |
| DR-17 / DR-31 | Limpieza de almacenamiento segura | IMPL | |
| DR-18 | Hacer privado el repo público | No ejecutada (sustituida por DR-21) | |
| DR-19 / DR-37 | Tabla `user_roles_role_backup_20260904` intacta | IMPL | Ningún acceso |
| DR-20 | Metadatos del bucket `mcp930-images` | IMPL | |
| DR-22 | Cierre de la Fase 4A | IMPL | |
| DR-23 | Staging solo si es gratuito | IMPL (no creado) | |
| DR-24 / DR-27 | Brevo/Turnstile de prueba | PARCIAL | Envío real y widget de producción no probados (por diseño) |
| DR-25 / DR-35 | Staging Docker local | IMPL | |
| DR-26 / DR-32 | Validación nativa local | PARCIAL | iOS simulador PASS (RC4); Android BLOCKED; RC6 móvil sin validar en dispositivo |
| DR-28 | Dossier contable | IMPL (entregado) / EXT (dictamen) | |
| DR-29 | Auditoría, RC, respaldo, rollback | IMPL | Producción NO-GO |
| DR-30 | Revisión manual de Brevo | PARCIAL | Procedimiento hecho; responsable sin designar |
| DR-33 / DR-34 | Regresión y causa raíz F-RC4-2 | IMPL | |
| DR-36 / DR-42 / DR-51 | Migraciones incrementales; RC5 preservada | IMPL | Ninguna migración histórica modificada; rollback RC6→RC5 probado |
| DR-38 | Orden web → iOS → Android | IMPL (plan) | No es autorización |
| DR-39 | Revocar la clave Brevo de Staging | **PEND / EXT** | Acción C1 del propietario |
| DR-40 | Permisos de la tienda solo desde la web | IMPL | |
| DR-41 | Sin OTA prematura | IMPL | Ninguna OTA |
| DR-43 | Responsable de Brevo | **PEND** (aplazado) | |
| DR-44 | Módulo de vendedores | IMPL | CA-01/02 |
| DR-45 | Exigible solo pagado y entregado | IMPL | CA-06 |
| DR-46 | Reembolsos parciales y compensación | IMPL (técnica) / EXT (Q3, Q4) | |
| DR-47 | Carrito único, operación por vendedor | IMPL | |
| DR-48 | Justificantes, tipos de cambio y comisiones | IMPL (técnica) / EXT (Q5-Q7) | S-07, S-12, S-13 |
| DR-49 | Permiso explícito; excepción auditada | IMPL | Conformidad con P17 pendiente de DEC-1 (S-01) |
| DR-50 | Informes y exportaciones | IMPL | S-11 |

### 5.2 Decisiones financieras P01-P17

| ID | Estado | Nota |
|---|---|---|
| P01, P02 | EXT | No aplican al software |
| P03, P04, P05, P06, P07, P08, P10, P11, P13, P15, P16 | IMPL | `TIENDA-INFORME-VALIDACION-CONTABLE-RC6.md` §2 |
| P09 | PARCIAL / EXT | Obligatoriedad implementada; clasificación pendiente (Q1) |
| P12 | IMPL (técnica) / EXT | Reparto proporcional pendiente de dictamen (Q3) |
| P14 | IMPL / EXT | Método de redondeo pendiente (Q2) |
| P17 | IMPL con excepción | Excepción del superadministrador (S-01, DEC-1) |

### 5.3 Incidencias I-01…I-11

I-01…I-10: **IMPL** (resueltas; I-09 resuelta por alcance: finanzas solo en web). I-11: **EXT / PEND** (dictamen profesional).

### 5.4 Criterios de aceptación RC6 (CA-01…CA-22)

CA-01…CA-22: **IMPL**, con evidencia en `TIENDA-RC6-CRITERIOS-Y-TRAZABILIDAD.md` y `TIENDA-RC6-INFORME-FINAL.md`. Matices:
CA-13 cumple la definición de DR-49 (S-01 pendiente de DEC-1); CA-16 cumple sin notificación al vendedor (S-16); CA-18 verificado
solo en código y pruebas (no en dispositivo). El **UAT manual del propietario** (`TIENDA-RC6-UAT.md`) está **NV** (no ejecutado).

### 5.5 Separación RC5 / RC6

Confirmada: `TIENDA-INFORME-VALIDACION-CONTABLE-RC5.md` está marcado como histórico; los resultados RC6 (828, E2E real RC6 15/15,
estabilidad 400/400, recuperación 17/17) se obtuvieron sobre `558d935`; los de RC5 (E2E real RC5 5/5 con el esquema RC6;
`casos_decisiones_rc5.py` 39/39 sobre la restauración RC5) se informan aparte y con su commit. Ningún resultado RC5 se usa como
evidencia de un criterio RC6.

## 6. Móvil (§9)

Se mantiene el lanzamiento **web primero**. Sin compilaciones nativas nuevas. Pendientes: validación iOS de RC6, Android
(bloqueado por disco en su momento), dispositivo físico, Turnstile nativo con clave de producción, almacenamiento seguro en
dispositivo, autorización de publicación (App Store / Google Play / OTA). Control C-2: **ninguna OTA desde `main`** mientras la
app publicada no sea compatible con la tienda (ver plan §RC6).

## 7. Checklists

### 7.1 Checklist operativo (antes de abrir la tienda)
1. Dictamen profesional sobre Q1 y Q2 recibido y archivado; Q3-Q7 respondidas o con su restricción provisional aceptada.
2. Decisiones DEC-1-DEC-4 tomadas por escrito (§9).
3. Roles creados y asignados según la matriz de `TIENDA-RC6-GUIA-OPERATIVA-PROPIETARIO.md` §8 (A5); captura de asignaciones archivada.
4. Vendedores dados de alta con acuerdo (referencia, fecha, % y condiciones) (A7); artículos asignados y revisados.
5. Responsable de la revisión de Brevo designado (DR-43) y clave de Staging revocada (C1).
6. Política de conservación y de exportaciones (Q7) comunicada al equipo.
7. UAT ejecutado y firmado (`TIENDA-RC6-UAT.md`).
8. Calendario de revisión mensual: auditoría `acceso_excepcional`, `misma_persona_que_preparo`, diferencias de conciliación,
   saldos a favor, asignaciones de roles.

### 7.2 Checklist técnico del lanzamiento web
Ver `TIENDA-PLAN-DESPLIEGUE-PENDIENTE.md` §RC6 (11 migraciones en orden, 3 funciones Edge + `_shared`, archivos web,
configuración con la tienda **inactiva**, bucket, cron, respaldo previo verificado, controles C-1/C-2, comprobaciones
posteriores y criterios de interrupción). Todo requiere autorizaciones expresas que **no** existen todavía.

## 8. Bloqueos reales

| ID | Bloqueo | Responsable | Tipo |
|---|---|---|---|
| B1 | Dictamen profesional DR-10 (al menos Q1 y Q2) | Profesional contable + propietario | Externo |
| B2 | Decisión DEC-1 sobre la vía excepcional del superadministrador frente a P17 | Propietario | Decisión |
| B3 | Asignación de permisos financieros explícitos y alta de vendedores (A5, A7) | Propietario / administradores | Operativo |
| B4 | UAT ejecutado y aceptado | Propietario | Aceptación |
| B5 | Respaldo de producción y verificación de su restauración (no ejecutado, requiere autorización y acceso remoto) | Release Manager con autorización | Autorización |
| B6 | Autorización expresa de despliegue: migraciones, Edge, configuración y web (paso por `main` del repo público) | Propietario | Autorización |
| B7 | Responsable de Brevo (DR-43) y revocación de la clave de Staging (C1) | Propietario | Decisión / externo |
| B8 | Política de conservación y datos personales para justificantes y exportaciones (Q7, S-07, S-11) | Propietario + asesoría | Decisión / externo |

No son bloqueos de la web: validación móvil (§6), Q3-Q6 con su restricción provisional, S-02/S-03/S-12/S-16 con su control manual.

## 9. Decisiones adicionales imprescindibles

| ID | Decisión | Opciones | Consecuencia técnica |
|---|---|---|---|
| DEC-1 | ¿Se mantiene la intervención excepcional del superadministrador (DR-49) aunque P17 diga «solo permiso expreso»? | Mantener (P17 queda matizado por DR-49) / Desactivar | Mantener: ninguna. Desactivar: RC7 |
| DEC-2 | ¿Separación de funciones obligatoria (quien prepara no confirma)? | Control organizativo / bloqueo técnico | Organizativo: ninguna. Técnico: RC7 |
| DEC-3 | ¿Puede confirmarse una liquidación si lo recibido difiere del neto? | Permitir con motivo (actual + control manual) / tolerancia / bloquear | Actual: ninguna. Otras: RC7 |
| DEC-4 | ¿Cómo se avisa a los vendedores de los pedidos? | Aviso manual del equipo / notificación automática | Manual: ninguna. Automática: RC7 |
| DEC-5 | Personas concretas para cada rol financiero (mín. 2 en tesorería) | — | Asignación (A5) |
| DEC-6 | ¿Lanzar con liquidaciones en espera hasta el dictamen (catálogo y pedidos activos, sin confirmar cobros)? | Sí / No | Ninguna (operativa); reduce B1 a Q2 |
| DEC-7 | Estrategia de publicación web: integrar los archivos de la tienda en `main` del repo público (GitHub Pages) con la tienda inactiva | Autorizar / aplazar | Ver plan §RC6 |

## 10. Estado Git

Rama `feature/tienda-solidaria` en `macarthurjp/mcp930-development` (privado, Actions desactivado). SHA funcional RC6:
`558d9359467fbc3756d7e630c29d500b045b0858` (intacto). Esta fase solo añade documentación en `docs/`. `main` del repo público sin
cambios. Ningún despliegue, migración remota, OTA ni compilación.

## 11. Veredictos

- **Preparación web: CANDIDATA TÉCNICA ACEPTABLE PARA UAT — LANZAMIENTO NO AUTORIZADO.** El software RC6 cumple los criterios
  verificables (CA-01…CA-22), pero el lanzamiento depende de B1-B8.
- **Producción: NO-GO.** No se autoriza ningún cambio en producción.
- **DR-10: ABIERTO** (sin validación profesional).
