# Tienda Solidaria · RC7 · Salvedades, trazabilidad DEC-1…DEC-7, pruebas y riesgos

Claves de evidencia: **DB** = `supabase/tests/store_audit_rc7.py` (pruebas RC7-*), **R6** = `store_audit_rc6.py` adaptada, **E2E7** =
`tests/tienda-real-rc7.spec.js` (Supabase Docker real), **E2E6** = `tests/tienda-real-rc6.spec.js` adaptada, **PW** = Playwright con red
simulada (`tests/tienda-admin.spec.js`), **DENO** = `send-store-notifications/*.test.ts`, **MOV** = `mobile/tests/permisos-financieros.test.ts`,
**REC** = `recuperacion_rc7_docker.sh` (§38), **CF** = casos financieros.

## 1. Salvedades S-01…S-16 (de `TIENDA-RC6-ACEPTACION-FINAL.md` §3)

| ID | Salvedad RC6 | Decisión | Estado RC7 | Evidencia | Riesgo residual |
|---|---|---|---|---|---|
| S-01 | Vía excepcional del superadministrador frente a P17 | DEC-1 | **RESUELTA**: eliminada; sin autorización financiera, rechazo siempre | DB RC7-P01, R6 M20, E2E6 permisos, PW DEC-1 | Ninguno técnico |
| S-02 | Autoasignación de permisos y roles sin historial | DEC-1 | **RESUELTA**: autorización de dos personas, claves bloqueadas en roles/excepciones/plantillas, historial inmutable | DB RC7-P02…P04, E2E7 pasos 1-3 | **Gobernanza**: aprobación recíproca entre dos superadministradoras o creación de una cuenta superadministradora para aprobar → solo se **señala** (alertas). Ver G-1…G-3 |
| S-03 | Autoaprobación (prepara y confirma la misma persona) | DEC-2 | **RESUELTA** en backend (restricciones de dos personas, también con `service_role`) | DB RC7-L01, E2E7 pasos 7-9, E2E6 paso 10 | Ninguno técnico; requiere ≥ 2 personas de tesorería |
| S-04 | Permisos aún no asignados | DEC-5 | **PARCIAL**: plantillas y procedimiento listos; designar personas es acción del propietario | DB RC7-T01, E2E7 paso 1 | Bloqueo operativo hasta la designación |
| S-05 | URL firmada de 60 s descargable | JUS-1 | **ACEPTADA por el propietario (2026-12-03)**: sin cambios; lectura auditada y solo con autorización financiera | R6 M19 | Bajo |
| S-07 | Justificantes imborrables (conservación) | — (Q7/B8) | **PENDIENTE**: sin borrado irreversible; mecanismo futuro documentado (informe final §25) | R6 M19, DB RC7-S01 | Medio hasta la política |
| S-08 | Reparto proporcional en reembolsos parciales sin dictamen | — (DR-10, Q3) | **PENDIENTE profesional** (fórmula sin cambios) | CF 20/20 | Medio hasta el dictamen |
| S-09 | «Marcar ejecutado» es una declaración | DEC-3/§14, REE-1 | **MITIGADA y ACEPTADA (REE-1: sin doble validación)**: estados «declarado ejecutado (sin/con evidencia)», nunca «verificado»; doble validación de reembolsos **no** aprobada (propuesta en el informe) | DB orden_admin/reporte, E2E6 permisos, PW | Medio (sin verificación bancaria) |
| S-10 | Crédito a favor sin plazo máximo | — (Q4) | **PENDIENTE profesional**; los saldos se ven en informes | R6 M12 | Bajo |
| S-12 | Confirmación con recibido ≠ neto | DEC-3 | **RESUELTA**: no se cierra con pendiente ni con exceso sin tratar; regularización autorizada y auditada | DB RC7-C01…C04, R6 M18, E2E7 pasos 13-17 | Ninguno técnico |
| S-13 | Tipo de cambio manual sin contraste | DEC-2/3 (parcial) | **MITIGADA**: cada cobro lo valida otra persona; sin tasas automáticas (prohibidas) | DB RC7-C04 | Bajo |
| S-14 | Comisiones sin decidir quién las asume | — (Q6) | **PENDIENTE profesional**: se registran aparte, no se descuentan | DB RC7-C04 | Bajo |
| S-11 | Exportaciones con datos personales | — (minimización §24) | **MITIGADA**: exportaciones sin teléfono del comprador; exportar exige autorización financiera; política Q7 pendiente | DB `tienda_reporte`, E2E7 paso 19 | Bajo-medio |
| S-15 | Informes no fiscales | — | **SIN CAMBIOS** (leyenda en pantalla, PDF y correos) | — | Bajo |
| S-16 | Vendedores sin aviso automático | DEC-4 | **RESUELTA**: bandeja de salida transaccional, avisos por vendedor, seguimiento, reintento/reenvío autorizados, WhatsApp manual | DB RC7-N01…N03, DENO 8/8, PW Avisos, E2E7 pasos 4-5 | Entrega real no probada (sin envíos reales); responsable de Brevo sin designar (DR-43) |

(S-06 no existe en la numeración RC6.)

## 2. Trazabilidad DEC-1…DEC-7

| DEC | Requisito (§) | Implementación | Pruebas |
|---|---|---|---|
| DEC-1 | §5 sin bypass; §6 sin autoasignación; §7 historial; §30 (12 pruebas) | Migración 12; `roles-admin.js`; `tienda-admin.js`; `mobile/src/lib/permisos-financieros.ts` | DB RC7-P01…P04 (176 comprobaciones), E2E7 pasos 1-3 y negativos, PW DEC-1, MOV 3/3 |
| DEC-2 | §8-§9 doble validación y ciclo; §31 (9 pruebas) | Migración 13 §1-§5 | DB RC7-L01, L02, C05 (concurrencia), E2E7 6-17, E2E6 10/15-16 |
| DEC-3 | §10-§13 conciliación parcial, casos A-E, DOP/EUR, ajustes; §32 | Migración 13 §2-§7 | DB RC7-C01…C05, R6 M18, E2E7 10-17, CF 20/20 |
| DEC-4 | §15-§19 avisos, contenido, gestión, idempotencia, WhatsApp; §33 | Migración 14; `cola-vendedores.ts`; `plantillas.ts`; pestaña «Avisos» | DB RC7-N01…N03, DENO, PW Avisos (2), E2E7 4-5 y 20 |
| DEC-5 | §20-§21 seis plantillas y personalización; §34 | Migración 12 §9; `roles-admin.js` | DB RC7-T01, E2E7 paso 1 |
| DEC-6 | §26 tienda inactiva; §34 | Sin cambio funcional (ya forzado); verificación | DB RC7-A01, E2E7 negativos, REC (activación sin cambios) |
| DEC-7 | §46 inventario de integración | `TIENDA-RC7-INVENTARIO-INTEGRACION.md` | Revisión documental |

## 3. Pruebas de §30-§34 (correspondencia)

| § | Prueba exigida | Dónde |
|---|---|---|
| 30.1-30.2 | SA sin permiso rechazado / con permiso válido opera | RC7-P01, RC7-P02 |
| 30.3-30.6 | Asignación directa, plantilla, grupos, autoaprobación | RC7-P03, RC7-P02, E2E7 1-3 |
| 30.7-30.8 | Asignación y revocación auditadas | RC7-P02, E2E7 1-3 |
| 30.9 | Sesión existente pierde lo revocado | RC7-P02, E2E7 negativos |
| 30.10 | App antigua (RPC heredadas) | RC7-P03 |
| 30.11 | API directa | RC7-P01, P03 |
| 30.12 | Historial inalterable | RC7-P04 |
| 31.1-31.5 | Preparador no confirma; SA no confirma lo suyo; ambos permisos; otra persona sí; no autorizado | RC7-L01, E2E7 |
| 31.6 | Modificación material → nueva revisión | RC7-L02 |
| 31.7 | Confirmaciones concurrentes | RC7-C05 |
| 31.8-31.9 | Confirmada inmutable; auditoría de ambos | RC7-L01, E2E7 18 |
| 32 | Completo, parcial, varios pagos, superior, diferencia, cambio, comisiones, ajuste (autorizado, no autorizado, duplicado), compensación, cierre con saldo, DOP/EUR, concurrentes, referencias duplicadas, reversión | RC7-C01…C05, R6 M12/M18 |
| 33 | Un vendedor, multivendedor, separación, privacidad, eventos, reintentos, reenvío (autorizado/no), duplicado, destinatario inválido, error de Brevo, pedido conservado, sin datos ajenos ni tokens | RC7-N01…N03, DENO, PW, E2E7 4-5 |
| 34 | Plantillas, personalización, historial, móvil, restricciones, tienda inactiva, checkout directo, sin cambios en producción, preservación privada, sin publicaciones | RC7-T01, RC7-A01, MOV, REC, informe final §10/§31 |

## 4. Pruebas sustituidas por cambio de requisito (trazabilidad, nada eliminado)

| Prueba anterior | Expectativa anterior | Nueva expectativa | Decisión |
|---|---|---|---|
| R6 M20 «super admin solo con motivo auditado» | Con motivo ≥ 15: confirma y audita `acceso_excepcional` | Rechazado; 0 `acceso_excepcional`; confirma otra persona autorizada | DEC-1 |
| E2E6 «superadministrador interviene con motivo» | Marca ejecutado con motivo | Rechazado (API e interfaz); declara FIN; texto «no verificado» | DEC-1 |
| PW «superadministrador… motivo excepcional» | Campo de motivo y `p_excepcion` | Sin botón ni campo; con autorización, `p_excepcion` nulo | DEC-1 |
| store_audit 21/22, 14 y R6 M12/M18/M19/C31 | La persona que prepara concilia y confirma; confirma con diferencia | Valida y cierra otra persona; cobros validados; exceso tratado con regularización | DEC-2, DEC-3 |
| R6 M12 «con liquidación preparada no se reembolsa» | Error «liquidación preparada» | Con cobros en curso: error; sin cobros: invalida la liquidación (RC7-L02) | DEC-2 §9 |
| R6 M18 «PREP no registra conciliaciones» | PREP: error de permiso | Quien prepara registra cobros (perfil 4); quien solo consulta, no | DEC-3/DEC-5 |
| Fase 3 P3-5 / Fase 4A P4A-2 | El SA confirma pagos | Confirma quien tiene la autorización de pagos | DEC-1 |
| PW «pestañas» | Artículos, Órdenes | + «Avisos» | DEC-4 |
| E2E RC5 (`tienda-real.spec.js`) | Superadmin con finanzas en el rol, confirma | Autorizaciones por procedimiento; valida y cierra otra persona | DEC-1/2 |
| Escenario B (`escenario_actualizacion.py`) | Catálogo +22; roles y permisos de rol idénticos | Catálogo +23 (`roles_audit.view`); filas PREVIAS de roles idénticas + 6 plantillas | DEC-1/DEC-5 |
| Escenario RC5→RC6 (`escenario_rc5_rc6.py`) | Aplicaba «todo lo posterior a RC5» | Solo las migraciones de RC6 (su objeto); RC6→RC7 se prueba en §38 | Alcance |
| RBAC «destinatarios de revisión» | Lista exacta de `@test.local` | Las superadministradoras sintéticas de otras suites cuentan como Super Admin legítimas | Aislamiento |

**Omitidas en un entorno (nunca cuentan como superadas):** RC7-P01, RC7-P03 y RC7-T01 en la base **emulada** (la capa que imita
Supabase no reproduce el esquema central de roles). Se ejecutan y superan sobre el **baseline real de producción** y sobre
**Supabase local real**.

## 5. Registro de riesgos

| ID | Riesgo | Probabilidad | Impacto | Mitigación | Dueño |
|---|---|---|---|---|---|
| RK-1 | Colusión de dos superadministradoras (aprobación recíproca) | Baja | Alto | Alertas en el historial, revisión mensual, decisión G-1…G-3 | Propietario |
| RK-2 | Una sola superadministradora en producción → procedimiento imposible | Media | Alto (bloquea tesorería) | Designar una segunda (G-1) antes de A-6 | Propietario |
| RK-3 | Dictamen contable cambia fórmulas (Q2/Q3) | Media | Alto | Tienda inactiva (DEC-6) hasta el dictamen | Propietario + contable |
| RK-4 | Entrega real de correos no probada | Media | Medio | Revisión diaria en Brevo (DR-30) y contacto manual; responsable DR-43 | Propietario |
| RK-5 | Justificantes con datos de más, imborrables | Baja | Medio | Revisar antes de subir; política Q7 | Tesorería |
| RK-6 | Reembolsos «declarados» sin verificación | Media | Medio | Evidencia obligatoria en procedimiento; propuesta de doble validación (no aprobada) | Propietario |
| RK-7 | Validación en dispositivo pendiente | Alta | Bajo para la web | Fase móvil posterior | Propietario |
