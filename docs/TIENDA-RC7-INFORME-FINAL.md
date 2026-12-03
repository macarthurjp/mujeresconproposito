# Tienda Solidaria · RC7 · Informe final

Fecha: 2026-12-03 · Repositorio privado `macarthurjp/mcp930-development`, rama `feature/tienda-solidaria`.
**SHA funcional RC7: `3bef61c3a91285dc4616b2ef859bc8831bf51264`** · Referencia RC6 preservada: `558d9359467fbc3756d7e630c29d500b045b0858`
(etiqueta local `tienda-rc6`) · RC5: `2608169` (etiqueta `tienda-rc5`). Documentos hermanos: `TIENDA-RC7-ARQUITECTURA-Y-MODELO.md`,
`TIENDA-RC7-CRITERIOS-Y-TRAZABILIDAD.md`, `TIENDA-RC7-GUIA-OPERATIVA.md`, `TIENDA-RC7-UAT.md`, `TIENDA-RC7-INVENTARIO-INTEGRACION.md`.

## 1. Resumen ejecutivo
RC7 implementa DEC-1…DEC-7 en local, con migraciones incrementales y sin tocar producción. Las acciones con dinero ya no dependen
del rol ni de la superadministración: exigen una autorización aprobada por otra persona. Quien prepara una liquidación no la valida
ni la cierra. Las liquidaciones admiten cobros parciales y solo se cierran cubiertas. Los vendedores reciben avisos de sus propias
operaciones. Hay seis plantillas de perfil. La tienda sigue inactiva. Regresión completa 21/21 pasos (888 pruebas), E2E real
27/27, estabilidad 20/20 recorridos (540/540) con 5 arranques en frío, recuperación 23/23. **Candidata web técnicamente aceptable;
lanzamiento no autorizado; producción NO-GO.**

## 2. Estado inicial y final
| | Inicial | Final |
|---|---|---|
| SHA | `2075ef6` (docs sobre RC6 `558d935`), local = remoto | Funcional `3bef61c` + documental (ver §30), local = remoto |
| Pruebas | 828 (20/20 pasos) | 888 (21/21 pasos) + E2E real 27 + estabilidad 540 + recuperación 23 |
| Migraciones de la tienda | 11 | 14 (+3 incrementales; ninguna histórica modificada) |
| Instancias | Desechable RC6 (`mcp930-regresion-rc4b`, parada) | + desechable RC7 independiente `~/mcp930-rc7` (5732x, solo 127.0.0.1) |

## 3. Decisiones implementadas
DEC-1…DEC-7: ver trazabilidad completa en `TIENDA-RC7-CRITERIOS-Y-TRAZABILIDAD.md` §2. DEC-6 sin cambio funcional (ya forzado;
verificado). DEC-7 solo preparación documental (inventario). DR-49 queda modificada por DEC-1; P17 queda reforzada por DEC-2.

## 4. Arquitectura modificada
Control 100 % en PostgreSQL: autorizaciones financieras con dos personas, historial inmutable, ciclo de aprobación con
restricciones de dos personas, cobros y regularizaciones, bandeja de salida transaccional de avisos. Edge: módulo
`send-store-notifications/cola-vendedores.ts`. Web: `tienda-admin.js` (ciclo de liquidación, pestaña «Avisos», WhatsApp manual) y
`roles-admin.js` (plantillas, autorizaciones financieras, historial). Móvil: lógica pura `permisos-financieros.ts`. Detalle:
`TIENDA-RC7-ARQUITECTURA-Y-MODELO.md`.

## 5. Migraciones
`20261206100000_tienda_rc7_permisos.sql`, `20261206110000_tienda_rc7_liquidaciones.sql`, `20261206120000_tienda_rc7_notificaciones.sql`.
Verificadas: instalación limpia (instancia RC7), actualización desde RC6 con datos (§38), fallo controlado y reaplicación,
baseline real de producción (escenario B 18/18), base emulada. Rollback generado `supabase/rollbacks/tienda_rc7.down.sql`.

## 6. Tablas y funciones
Tablas nuevas: `admin_permiso_solicitudes`, `admin_permisos_financieros`, `admin_permisos_historial`, `tienda_regularizaciones`.
Columnas nuevas en `admin_roles`, `tienda_liquidaciones_vendedor`, `tienda_conciliaciones`, `tienda_ajustes_vendedor`,
`tienda_justificantes`, `tienda_notificaciones`. RPC públicas nuevas (19): `admin_fin_solicitar/resolver/cancelar/revocar/estado`,
`admin_guardar_permisos_rol`, `admin_guardar_excepciones`, `admin_rol_desde_plantilla`, `admin_rol_diferencias`,
`tienda_liquidacion_validar/devolver/reenviar`, `tienda_cobro_validar`, `tienda_regularizacion_proponer/resolver`,
`tienda_liquidaciones_admin`, `tienda_notificacion_reintentar/reenviar`, `tienda_reembolso_estado`. Funciones internas no invocables
por clientes (comprobado RC7-S01). 23 funciones existentes redefinidas (lista en el rollback generado).

## 7. Seguridad financiera
Sin bypass por rol: superadministrador sin autorización rechazado en RPC, RLS y Storage (RC7-P01, E2E). Sin vía excepcional (0
registros `acceso_excepcional`). Auditoría §29: SECURITY DEFINER con `search_path` fijo (todas), sin acceso anónimo a RPC nuevas,
RLS en las 4 tablas nuevas sin privilegios de escritura para clientes, IDOR (sin permiso, sin datos), inyección (parámetros tipados;
prueba controlada), sesiones revocadas, privacidad de avisos y ausencia de secretos (escaneo del diff).

## 8. Historial de permisos
Inmutable (UPDATE/DELETE/TRUNCATE bloqueados también con `service_role`), con actor, autorizador, afectado, permisos antes/después,
motivo, origen y resultado; registra intentos de autoaprobación y alertas (recíproca / superadministración reciente). RC7-P02…P04.

## 9. Doble validación
Preparar → validar (otra persona) → cobros/regularizaciones → cerrar (otra persona que quien preparó). Devolución, reenvío,
invalidación por modificación material (reembolso), inmutabilidad, concurrencia (cierres simultáneos: 1 éxito, 1 auditoría, 1 aviso).
RC7-L01/L02/C05, E2E pasos 6-17.

## 10. Conciliación parcial
Casos A-E con 10 000 DOP: A cierre directo; B pendiente 500 y cierre rechazado; C segundo pago y cierre; D exceso 500 identificado,
no apropiado, cerrado solo tras devolución o crédito autorizados; E regularización de 500 con evidencia y aprobación de otra persona.
DOP/EUR por cobro, comisiones separadas, referencias duplicadas rechazadas, reversión auditada. RC7-C01…C05.

## 11. Notificaciones
Bandeja de salida transaccional; 9 tipos de evento; destinatario = correo del vendedor; sin correo → omitida y WhatsApp manual;
reintento solo de fallidos; reenvío con motivo y auditoría; «enviada» = aceptada por Brevo. Ningún correo real (verificado: 0 avisos
«enviada» tras 20 recorridos). RC7-N01…N03, Deno, Playwright, E2E pasos 4-5.

## 12. Perfiles
Seis plantillas inmutables con permisos financieros sugeridos; roles personalizables con diferencias e historial. RC7-T01, E2E paso 1.
Designación de personas: pendiente del propietario.

## 13. Compatibilidad móvil
`canAdmin` sin claves financieras para el superadministrador; pantalla de roles sin módulos de la tienda; RPC heredadas protegidas
(no tocan claves de la tienda, no aceptan financieras, no modifican plantillas). tsc/lint/node 31/jest 8 en verde. Sin compilación
nativa, OTA ni publicación. Pendiente por separado: iOS, Android, dispositivo físico.

## 14. Estado S-01…S-16
Ver matriz completa (`TIENDA-RC7-CRITERIOS-Y-TRAZABILIDAD.md` §1). Resueltas: S-01, S-02 (técnicamente; riesgo de gobernanza
residual), S-03, S-12, S-16. Mitigadas: S-09, S-11, S-13. Parcial: S-04 (designación). Pendientes no cubiertas por DEC: S-05
(aceptación del propietario), S-07 y S-11 (política Q7), S-08, S-10, S-14 (dictamen). Sin cambios: S-15.
**Propuesta (no implantada, requiere autorización específica):** doble validación de reembolsos (registrar ≠ declarar ejecutado).

## 15. DR-01…DR-05
**No documentadas.** Búsqueda en todos los documentos, el historial completo de Git (todas las ramas y mensajes) y los respaldos:
la numeración empieza en DR-06 desde el primer registro (Fase 3). Requisitos tempranos posiblemente relacionados (sin numerar):
precios sin ITBIS (el ITBIS se suma), web primero y app después, la orden no es factura ni comprobante, administración con roles
existentes. No se reconstruyen como aprobadas; se pide confirmación al propietario (acción P-2).

## 16. Las siete preguntas contables (literal, `TIENDA-INFORME-VALIDACION-CONTABLE-RC6.md` §6)
1. Clasificación del aporte (donación, comisión, cuota u otra) y documento que debe emitir MCP930 al recibirlo (DR-10, P09).
2. Método de redondeo (mitad lejos de cero) y redondeo por línea: ¿aceptable? (P-02, P14).
3. Reembolso parcial: ¿es correcto el reparto proporcional de ITBIS y aporte por fracción acumulada?
4. Crédito a favor del vendedor: ¿tratamiento contable de la compensación en liquidaciones futuras y su plazo máximo?
5. Recepción en EUR: tipo de cambio a usar para el registro (efectivo, de referencia u oficial) y tratamiento de la diferencia de cambio.
6. Comisiones bancarias: ¿quién las asume y cómo se registran?
7. Conservación: plazo y formato de custodia de justificantes y exportaciones.

Bloqueantes: Q1 (cobro de aportes) y Q2 (cada pedido). Con restricción provisional: Q3 (preferir reembolsos totales), Q4 (revisión
mensual de créditos), Q5 (tipo efectivo del justificante), Q6 (comisión registrada aparte, no descontada). Política necesaria: Q7
(conservación y anonimización; los justificantes siguen sin borrado irreversible). Impacto en RC7: ninguna fórmula cambió (casos
20/20); RC7 añade cobros parciales, regularizaciones y crédito por exceso, cuyo **registro contable** también depende del dictamen.
**DR-10 sigue ABIERTO.**

## 17. Pruebas ejecutadas
| Conjunto | Resultado |
|---|---|
| `validar_todo --modo todo` | **21/21 pasos, 888 pruebas** (0 FAIL, 0 BLOCKED) |
| store_audit (Supabase real / baseline real) | 83/83 · 83/83 (incluye las 17 pruebas RC7) |
| store_audit (emulada) | 80/80 + 3 **omitidas** (sin esquema central de roles; ejecutadas en real) |
| RBAC (emulada / baseline / real) | 107/107 × 3 |
| Casos financieros · panel | 20/20 · 9/9 |
| Escenarios de actualización | B 18/18 · RC5→RC6 41/41 · rollback RC7 versionado 1/1 |
| Playwright red simulada | 78/78 |
| Deno · móvil | 34/34 · node 31/31, jest 8/8, tsc, lint 0 errores |
| Suite real local | 33/33 |
| E2E real (Supabase Docker) | RC7 7/7 (20 pasos + negativos) · RC6 adaptado + RC5 20/20 |
| Recuperación §38 | 23/23 |
| Estabilidad §37 | 20/20 recorridos · 540/540 · 5 arranques en frío · integridad 8/8 en 0 |
Pruebas únicas frente a repeticiones: 888 únicas en la regresión + 27 E2E únicas; la estabilidad repite las 27 E2E 20 veces.
Omitidas: 3 (solo en emulación). Bloqueadas: 0. Fallidas al cierre: 0.

## 18. Defectos encontrados
1. `tienda_estado_aporte` y el panel solo consideraban «en liquidación» el estado `preparada` (lo habría introducido RC7 con los
   nuevos estados). 2. Rollback: orden de borrado frente a la política RLS. 3. Rollback: GRANT de una firma antigua de
   `tienda_dashboard`. 4. Plantillas borradas por la preparación de pruebas (FK `created_by`). 5. Aislamiento de RBAC frente a
   superadministradoras sintéticas de otras suites. 6. Ayudantes E2E: sesión compartida entre pestañas del mismo contexto; carrera
   al contar botones antes del pintado. 7. Escenario RC5→RC6 aplicaba también RC7. 8. Edge servido con el entorno equivocado para la
   suite real. 9. Referencia bancaria obligatoria (añadido no pedido que rompía contratos RC6).

## 19. Defectos corregidos
Todos los anteriores (1-3 en código/migración; 4-8 en pruebas/entorno; 9 retirado). Cada corrección se verificó repitiendo la
prueba afectada y, al final, la regresión completa, el E2E, la recuperación y la estabilidad.

## 20. Defectos pendientes
Ninguno crítico ni alto. Riesgos residuales en §35.

## 21. Regresión completa
21/21 pasos, 888 pruebas. Pruebas RC6 sustituidas por cambio de requisito: adaptadas con trazabilidad (ninguna eliminada) —
`TIENDA-RC7-CRITERIOS-Y-TRAZABILIDAD.md` §4.

## 22. Concurrencia
Cobros simultáneos con la misma referencia (4 → 1), validaciones simultáneas del mismo cobro (3 → 1), cierres simultáneos (4 → 1, una
auditoría, un aviso), reclamos simultáneos de la cola de avisos (3 → 1 envío). Se conservan las de RC6 (sobreventa, pagos,
reembolsos, liquidaciones, compensaciones, expiración).

## 23. Estabilidad
20 recorridos consecutivos (RC5 + RC6 + RC7 E2E reales), 27/27 cada uno, sin reintentos; arranques en frío 61, 43, 34, 34, 34 s;
duraciones 77-109 s. Integridad final: 0 avisos enviados, 0 claves duplicadas, 0 cierres sin exactamente una auditoría, 0 cierres por
quien preparó, 0 cobros autovalidados, 0 pedidos descuadrados, 0 operaciones en dos liquidaciones, 0 cierres con pendiente/exceso.

## 24. Recuperación
`recuperacion_rc7_docker.sh` 23/23: actualización RC6→RC7 con 138 pedidos y 100 liquidaciones (históricas sin aprobaciones
inventadas; 292 claves financieras retiradas de roles y registradas), fallo controlado atómico y reaplicación, respaldo/restauración
de la base RC7 en uso (con historial y su protección), rollback negado con datos RC7 y aplicado sin ellos (historial conservado),
auditoría RC6 66/66 sobre el esquema devuelto.

## 25. Impacto sobre funciones compartidas
`_shared` cambia en `email.ts` (lista blanca inerte en producción), `site.ts` (nuevo) y `turnstile.ts` (exportación nueva); solo lo
usan las funciones de la tienda. **Despliegue necesario: 3 funciones** (no 16). Funciones existentes probadas: suite real 33/33
(Auth, Edge, cron), Deno 34/34. Separación: el envío a vendedores vive en `send-store-notifications/cola-vendedores.ts`.
Conservación futura de justificantes (§25 del directivo): retirada controlada solo con política aprobada (Q7), por un rol específico,
con doble autorización, registro en el historial y sustitución por una marca de anonimización; no implantado.

## 26. Almacenamiento
11 GiB libres al inicio y al final (sin limpiezas; ningún `prune`). Instancia RC7 parada al cierre conservando volúmenes.

## 27. MatMax
6 contenedores intactos en todo momento (solo se contaron por nombre; nunca consultados, parados ni modificados).

## 28. Evidencias y respaldos
Respaldo inicial `~/MCP930-respaldos-tienda/20261203-140742-rc7-inicio/` (verificado); respaldo final `…-rc7/` (ver §31). Evidencias
`~/mcp930-rc7/informe/rc7/` (regresión, E2E, recuperación, estabilidad). Ningún volcado ni credencial en el repositorio.

## 29. SHA funcional RC7
`3bef61c3a91285dc4616b2ef859bc8831bf51264`.

## 30. SHA documental
Commit posterior solo de `docs/` (informado en el mensaje de entrega; local = remoto).

## 31. Push privado
Solo a `macarthurjp/mcp930-development` · `feature/tienda-solidaria` (privado, Actions desactivado). `main` y el repositorio público
sin cambios. Sin PR, merge ni *force push*.

## 32. UAT
`TIENDA-RC7-UAT.md` (20 pasos + 10 restricciones), ejecutable por el propietario; no firmado en su nombre.

## 33. Acciones del propietario
G-1 gobernanza (≥ 2 superadministradoras activas; alternativas: G-1a mantener dos/tres superadministradoras con aprobación
cruzada — recomendado; G-1b crear un rol «aprobador financiero» independiente sin funciones de tesorería (requiere RC8); G-1c exigir
que la aprobación la haga el propietario fuera del panel — desaconsejado: no deja historial en el sistema). G-2 aceptar o no el riesgo
de aprobación recíproca. P-1 designar responsables. P-2 DR-01…DR-05. P-3 doble validación de reembolsos (opcional). P-4 S-05. P-5 UAT.
Siguen: DR-43 (Brevo), C1, Q7/B8, respaldo de producción y A-1…A-7.

## 34. Acciones del contable
Dictamen Q1-Q7 (Q1 y Q2 bloqueantes), incluido el tratamiento contable de cobros parciales, regularizaciones de diferencias,
excesos devueltos o convertidos en crédito, comisiones y diferencias de cambio.

## 35. Riesgos residuales
RK-1 aprobación recíproca entre dos superadministradoras (alerta, no bloqueo); RK-2 una sola superadministradora en producción;
RK-3 dictamen que cambie fórmulas; RK-4 entrega real de correos no probada; RK-5 justificantes imborrables; RK-6 reembolsos
declarados sin verificación; RK-7 validación móvil pendiente (`TIENDA-RC7-CRITERIOS-Y-TRAZABILIDAD.md` §5).

## 36. Tiempo real invertido
Aproximadamente 4 h 15 min de trabajo autónomo (14:05-18:20 CET del 2026-12-03), incluidas la regresión completa (dos pases), los E2E
reales, la recuperación y la campaña de estabilidad (~30 min).

## Veredictos
| Ámbito | Veredicto |
|---|---|
| Backend | **GO** |
| Base de datos | **GO** |
| Seguridad | **GO CON SALVEDADES** (riesgo de gobernanza RK-1/RK-2; S-05) |
| Permisos | **GO CON SALVEDADES** (designación de personas y gobernanza pendientes) |
| Doble validación | **GO** |
| Conciliación | **GO CON SALVEDADES** (registro contable pendiente de DR-10) |
| Reembolsos | **GO CON SALVEDADES** (ejecución declarada, no verificada; Q3) |
| Notificaciones | **GO CON SALVEDADES** (entrega real no probada; responsable DR-43) |
| Perfiles | **GO** (designación: acción del propietario) |
| Informes | **GO CON SALVEDADES** (no fiscales; política Q7) |
| Web | **GO CON SALVEDADES** (candidata técnica; UAT pendiente) |
| iOS | **NOT TESTED** |
| Android | **NOT TESTED** |
| Preparación financiera | **BLOCKED** (DR-10 Q1/Q2) |
| Preparación UAT | **GO** (guion y entorno listos) |
| Preparación para lanzamiento web | **BLOCKED** (DR-10, UAT, designaciones, gobernanza G-1, respaldo de producción, autorizaciones) |
| Producción | **NO-GO** |

## Adenda — decisiones del propietario tras el cierre (2026-12-03)
Registradas en `TIENDA-DECISIONES-APROBADAS.md` sin modificar RC7 (`3bef61c`):
- **GOB-1** (sustituye G-1/G-2 y la recomendación de §33): gobernanza simplificada con los permisos granulares existentes, sin roles
  nuevos obligatorios ni varias superadministradoras; se conservan la prohibición de autoasignación y de autoaprobación, la auditoría
  de asignaciones y revocaciones, la doble validación de liquidaciones entre dos personas y la ausencia de permisos financieros
  automáticos para superadministradoras. Se implementará y probará en **RC8** (no iniciada; requiere autorización). Hasta entonces
  RC7 funciona con su modelo actual (solicitud + aprobación por otra superadministradora).
- **REE-1:** sin doble validación de reembolsos (S-09 aceptada con revisión mensual). **JUS-1:** S-05 aceptada.
- **DR-ANT:** DR-01…DR-05 se registran como antecedentes no localizados (no como inexistentes); la primera decisión documentada es
  DR-06; los requisitos aprobados actuales son la referencia oficial. No bloquea RC7 ni el lanzamiento.
Veredictos actualizados: Seguridad y Permisos siguen **GO CON SALVEDADES** (designación de responsables y simplificación RC8
pendientes); el bloqueo de gobernanza G-1 deja de figurar entre los bloqueos de lanzamiento y pasa a ser trabajo de RC8.
