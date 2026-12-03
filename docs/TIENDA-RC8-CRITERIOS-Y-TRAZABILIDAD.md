# Tienda Solidaria · RC8 · Criterios y trazabilidad

Cada requisito de la directiva RC8 con su implementación y las pruebas que lo verifican. Resultados en
`TIENDA-RC8-INFORME-FINAL.md`. Abreviaturas: **SA** = `supabase/tests/store_audit*.py` (PostgreSQL), **E2E** = Playwright contra
Supabase local real, **PW** = Playwright con red simulada, **MOV** = pruebas móviles (node + jest), **REC** =
`supabase/scripts/recuperacion_rc8_docker.sh`, **EST** = `supabase/scripts/campana_estabilidad_rc8.sh`.

## 1. Requisitos

| Req. | Criterio | Implementación | Pruebas |
|---|---|---|---|
| RC8-01 | Moneda DOP o EUR configurable | `tienda_config_moneda_unica`; selector en Configuración (web) | SA RC8-M01; PW «configuración: moneda única» |
| RC8-01 | Registros nuevos en la moneda activa; sin mezcla | `moneda` en liquidaciones y créditos; disparadores `tienda_liq_moneda`, `tienda_partida_moneda`, `tienda_ajuste_moneda` | SA RC6-M18 (reescrita), RC7-C04 (reescrita), RC8-M01; EST «cobros en otra moneda» |
| RC8-01 | Sin conversiones ni conciliación multimoneda | `tienda_conciliacion_registrar` (rechaza otra moneda o tipo de cambio) | SA RC6-M18, RC7-C04; PW «cobro en moneda única»; E2E rc6 pasos 15-16 |
| RC8-01 | Historia sin convertir | relleno de `moneda` desde los pedidos; ningún importe cambia | REC a) huella e «moneda rellenada» |
| RC8-01 | Cambio bloqueado con operaciones pendientes | `tienda_config_moneda_guardia` + `tienda_moneda_pendientes()` | SA RC8-M01 (cada tipo de pendiente bloquea; sin pendientes se permite) |
| RC8-01 | Sin borrados destructivos | migración solo añade; columnas de cambio conservadas | REC a) huella; revisión de la migración |
| RC8-02 | Solo el sistema central | claves financieras en roles y excepciones; RPC `admin_fin_*` y plantillas retiradas | SA RC7-P02/P03/P04 (reescritas), RC7-T01 (reescrita), RC7-S01; E2E rc7 pasos 1-3; RBAC 107 |
| RC8-02 | Sin superadministradoras obligatorias ni concesión automática | `admin_permiso_financiero_vigente` (no superadministradoras) | SA RC7-L01 (promoción a SA pierde «settle»); REC a) GOB-1; EST «superadministradoras con claves» |
| RC8-02 | Sin autoasignación; nadie aprueba lo suyo | guardas `admin_guardia_fin_*` (todas las vías) | SA RC7-P03 (incluye RLS y API directa); E2E rc7 negativos; EST «concedidas a sí mismo» |
| RC8-02 | Auditoría de asignaciones y revocaciones | historial inmutable de RC7 (sin cambios) | SA RC7-P04 (historial inmutable); REC a) historial; REC c) guardas restauradas |
| RC8-02 | Preparador ≠ validador | sin cambios (base de datos) | SA 14, M12, C31; E2E rc6/rc7; MOV «valida quien no la preparó» |
| RC8-02 | Migración sin inventar derechos | conversión de autorizaciones vigentes en excepciones | REC a) «derechos efectivos idénticos» (no SA) y GOB-1 |
| RC8-03 | Administración móvil completa | `tienda.tsx` + `tienda-gestion.tsx` + `lib/tienda-gestion.ts` | MOV (node 36, jest 13); tsc; lint; comprobación de firmas RPC contra la base RC8 |
| RC8-03 | Permisos y exportaciones solo web | sin pestañas ni botones en la app | MOV (revisión); paridad §RC8 |
| RC8-04 | Informes avanzados | sin cambios de fórmula; saldo simplificado en pantalla | SA reporte/dashboard; casos financieros 20; dashboard 9; E2E rc6 informe y exportación |
| RC8-05 | Avisos avanzados, sin correos reales | `plantillas.ts` (moneda y ajustes) | Deno 9 (incluye EUR); E2E rc7 avisos; EST «avisos aceptados por Brevo = 0» |
| RC8-06 | Esperado / recibido / ajustes / pendiente | `tienda_liquidacion_saldo` | SA 14, M12; casos financieros; E2E rc6 informe final |
| RC8-06 | Cobros parciales | sin cambios | SA RC7-C*; UAT pasos 10-11 |
| RC8-06 | Ajustes manuales justificados, autorizados y auditados | `tienda_regularizacion_proponer/resolver` (+ `credito_aplicado`) | SA 14, M12, C31; PW «propuesta credito_aplicado»; E2E rc6 pasos 15-16 |
| RC8-06 | Sin FIFO | `tienda_liquidacion_preparar` sin compensación | SA 14 (bruto = neto); E2E rc6 pasos 12-13 |
| RC8-06 | Créditos sin pérdida; exceso nunca es aporte | consumo del más antiguo; exceso tratado | SA C31 (concurrencia: un solo consumo); EST «créditos por encima de su importe»; REC a) créditos en la huella |
| RC8-06 | Sin cierre con pendiente | `tienda_liquidacion_confirmar` | SA 14, M12; EST «cerradas con pendiente o exceso» |
| Regresión | Nada roto en MCP930 | — | `validar_todo --modo todo` (todas las suites); RBAC 107; E2E 27 |
| Recuperación | Actualización, fallo atómico, respaldo, rollback | `generar_rollback_rc8.py`, `tienda_rc8.down.sql` | REC (31 comprobaciones) + `validar_todo` «rollback-rc8» |
| Estabilidad | 20 recorridos y 5 arranques en frío | — | EST |

## 2. Pruebas modificadas (motivo: cambio de requisito, no para ocultar fallos)

| Prueba | Antes (RC7) | Ahora (RC8) | Motivo |
|---|---|---|---|
| `permisos_financieros_prueba.py` `sql_conceder` | autorización financiera RC7 | excepción del sistema central | RC8-02 |
| `store_audit.py` `setup()` | volvía a crear las plantillas | ya no | plantillas retiradas |
| SA 14 | FIFO al preparar | bruto = neto; crédito aplicado por ajuste propuesto y aprobado | RC8-06 |
| SA RC6-M12 | compensación automática; descarte | crédito manual; «Solo se descartan»; saldo vía `tienda_liquidaciones_admin` | RC8-06 |
| SA RC6-M18 | cobro EUR con tipo de cambio | cobro en moneda única | RC8-01 |
| SA RC6-C31 §6 | concurrencia de FIFO | dos aprobaciones concurrentes de `credito_aplicado` sobre el mismo crédito → 1 éxito | RC8-06 |
| SA RC7-P02/P03/P04 | circuito de solicitudes; historial | concesión central; autoasignación y SA rechazadas; RLS; historial inmutable | RC8-02 |
| SA RC7-T01 | seis plantillas | plantillas retiradas | RC8-02 |
| SA RC7-C04 | conciliación multimoneda | moneda única EUR | RC8-01 |
| SA RC7-L01 | — | promoción a SA pierde «settle» y vuelve al degradar | GOB-1 |
| SA RC7-S01 | lista de funciones RC7 | lista RC8 (14 públicas) | RPC retiradas/nuevas |
| PW `tienda-admin.spec.js` | cobro EUR | 3 pruebas RC8 (moneda única, crédito aplicado, selector de moneda) | RC8-01/06 |
| E2E `real-comun.js` | autorizaciones RC7 | excepciones; roles con todas las claves | RC8-02 |
| E2E `tienda-real.spec.js` | ADMIN superadministradora | ADMIN sin SA con rol de claves `store_*`; etiqueta «Importe recibido» | GOB-1 / RC8-01 |
| E2E `tienda-real-rc6.spec.js` | FIFO, EUR, referencia SEPA | crédito aplicado por UI, cobro DOP con comisión, `TRF-A2-`, «Esperado» | RC8-01/06 |
| E2E `tienda-real-rc7.spec.js` pasos 1-3 | solicitudes y aprobaciones | roles centrales, negativos y resumen | RC8-02 |

## 3. Pruebas nuevas
SA RC8-M01 · Deno «RC8-01 EUR» (`cola-vendedores.test.ts`) · MOV `tests/tienda-gestion.test.ts` (node) y
`__tests__/tienda-gestion.test.tsx` (jest, 5) · PW 3 pruebas RC8 · REC (31) · EST (comprobaciones RC8 de integridad) ·
`validar_todo` paso «rollback-rc8».

## 4. Pruebas omitidas o retiradas
Ninguna prueba se ha marcado como omitida para que pase. Se **retiran** solo las que verificaban funciones eliminadas por decisión
del propietario y se sustituyen por su equivalente RC8 (tabla §2): circuito de solicitudes (P02-P04), plantillas (T01), FIFO
(14, M12, C31), multimoneda (M18, C04). Las pruebas que requieren lo que RC8 no autoriza siguen fuera del alcance, igual que en
RC7: envíos reales de Brevo, dispositivos físicos iOS/Android y Supabase Cloud.
