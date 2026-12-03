# Tienda Solidaria · Informe del UAT local de RC8.1 (Fase C) y acta pendiente de firma

Fecha de ejecución: 2026-12-03.

| Elemento | Valor |
|---|---|
| Versión probada | RC8.1, SHA funcional `b0040195df678d596239405c12c2677fde3f593c`, intacto (0 diferencias de código) |
| Entorno | Docker local aislado `~/mcp930-rc8` (solo 127.0.0.1), instalación limpia antes del UAT |
| Datos | 100 % sintéticos |
| Avisos | Simulados: `EMAIL_ALLOWLIST` en un dominio `.invalid`; **0 envíos reales** |
| Estado | **UAT web local ACEPTADO formalmente por el propietario** el 2026-12-03 22:54 CET (declaración expresa, §7 bis). Pendientes: validación móvil, controles humanos y DR-10 |
| DR-10 | Abierto |
| Producción | **NO-GO** |

## 1. Resumen
- Se ejecutaron todos los escenarios ejecutables del guion `TIENDA-RC8-UAT.md` (pasos 1-22, R1-R12, S1-S10) y los escenarios
  administrativos de A5. **No hay ningún defecto de producto.**
- Resultado global: **34/34 pruebas de navegador real**, 101/101 de auditoría de la base, 20/20 casos financieros y 13/13
  comprobaciones de integridad.
- Hubo **un fallo** en la primera ejecución, causado por el script del UAT (no por el producto). Se corrigió y la repetición pasó.
- Los pasos móviles M1-M5 quedan en **SKIP**: requieren un dispositivo y una compilación, no autorizados.
- Los controles humanos (verificación de identidad, regla de comisiones P-COB, contenido de los acuerdos escritos) quedan señalados
  para el propietario.

## 2. Tipos de prueba
| Tipo | Qué | Resultado |
|---|---|---|
| **Navegador real local** (Playwright, Chromium) contra Supabase local real: Auth, PostgREST, Storage, Edge y base de datos | `tienda-real` (5), `tienda-real-rc6` (15), `tienda-real-rc7` (7), `uat-rc81` (7, nueva) | **34/34 PASS** (`uat-rc81` en la 2.ª ejecución; ver incidencia UAT-I1) |
| Automatizada sobre la base real | `store_audit` (incluye RC81-01…16) | **101/101 PASS** |
| Automatizada con cálculo independiente | `casos_financieros` (+ panel) | **20/20 + 9/9 PASS** |
| Integridad tras el UAT | Comprobaciones de la campaña, adaptadas a RC8.1 (P3 UAT-I2) | **17/17 a 0**, antes y después de repetir el UAT |
| Controles de las comprobaciones de integridad | `integridad_rc81_controles.py` (2 positivos y 4 negativos, en transacción revertida) | **6/6 PASS** |
| App (sin dispositivo) | node / jest | 37/37 · 13/13 PASS (evidencia parcial de E9) |
| Simulaciones | Turnstile de prueba; Brevo nunca contactado (lista de Staging) | — |
| Requieren intervención humana | Identidad real (S9), regla P-COB al registrar cobros, contenido de los acuerdos escritos, M1-M5 | Pendientes del propietario |
| Validación contable / jurídica | DR-10 y revisión del acuerdo A1 | **Pendientes** |

## 3. Inventario de escenarios y resultados
Usuarios sintéticos: los de A5 §2, con sufijo por ejecución. Las suites existentes usan sus propias cuentas equivalentes, por
ejemplo `tp-rc7-*`, `tv-rc7-*`. Precondición común: instalación limpia de RC8.1, tienda activa y en DOP solo en local.

| ID | Requisito validado (pasos) | Usuario sintético | Resultado esperado | Resultado obtenido | Estado | Evidencia |
|---|---|---|---|---|---|---|
| E1 | Permisos centrales y separación entre administración y dinero (1-2, 6, R1-R4, R10-R11) | SA1, SA2, TP, TV, consulta | Permisos concedidos por otra persona; la superadministradora sin concesión no opera; nadie se concede nada; revocación inmediata | Como se esperaba | **PASS** | rc7 «pasos 1-3», «6-9», «negativos»; rc6 «permisos» ×2; RC81-01/04/05/06/09/10 |
| E2 | Vendedores, catálogo (imagen en Storage, variantes, stock, ITBIS y aportes por artículo) y pedido multivendedor con PDF (3-5) | TIE / administradora | Dos operaciones con importes exactos; avisos de A «fallida» (lista de Staging) y de B «omitida» | Como se esperaba | **PASS** | rc6 «paso 1», «2-3», «4-6»; tienda-real «administración», «comprador»; rc7 «4-5» |
| E3 | Pago, entrega, liquidación y cobro parcial; aporte exigible solo pagado y entregado (7-12) | PED, TP, TV | Esperado 10 000,00; cobro 9 500,00; pendiente 500,00; cierre rechazado | Como se esperaba | **PASS** (técnico) | rc7 «6-9», «10-14»; rc6 «7-9» (no exigible sin entrega) |
| E4 | Ajuste por diferencia con evidencia y doble validación; cierre por la segunda persona (13-14, R5-R8) | TP, TV | Propone TP y aprueba TV; validar o cerrar lo propio, rechazado | Como se esperaba | **PASS** | rc7 «15-17»; RC81-07 |
| E5 | Reembolso tras liquidar → crédito legítimo; crédito aplicado por dos personas; reembolso parcial **sintético** (15-19) | TP, TV | Crédito nacido del aporte reembolsado; aplicado sin pérdida; cierre | Como se esperaba | **PASS** | rc6 «11», «12-13», «15-16»; RC8-M02 |
| E6 | Moneda única DOP y cambio bloqueado con operaciones pendientes (20, R9, R12) | SA1 | La interfaz informa del bloqueo; el servidor lo rechaza; sigue en DOP | Como se esperaba | **PASS** | uat-rc81 «UAT-20/R12»; RC8-M01 |
| E7 | Informes, exportaciones Excel/PDF (sin teléfonos en la del auditor) y auditoría (21-22) | consulta / auditor | Datos correctos y trazables | Como se esperaba | **PASS** | rc6 «17», «18», «19»; rc7 «18-20» |
| E8 | Superadministradoras con permisos explícitos (S1-S10) | SA1, SA2, TP, TV | Solo OTRAS superadministradoras; sin motivo no se guarda; concesión con motivo; valida lo ajeno, no lo propio; sin autoconcesión; retirada efectiva; historial con autor | Como se esperaba | **PASS** | uat-rc81 «S1/S8/S2/S9», «S3/S4/S5/S6», «S7/S10» |
| E9 | App de administración (M1-M5) | — | Mismas reglas que la web | No ejecutable sin dispositivo ni compilación | **SKIP** | Lógica y componentes: 37 + 13 PASS |
| UAT-CANC | Cancelación de una operación sin pagar y recuperación de existencias | PED | Existencias reservadas liberadas; la otra operación no cambia | Como se esperaba | **PASS** | uat-rc81 «UAT-CANC» |
| UAT-AVISOS | Aviso fallido → reintento autorizado; sin envío real ni duplicados | PED | Intentos incrementados; 0 enviados; claves únicas | Como se esperaba | **PASS** | uat-rc81 «UAT-AVISOS»; integridad |
| UAT-CONC | Concurrencia en operaciones críticas | — | Sin sobreventa; aprobación única; sin autoasignación por carrera | Como se esperaba | **PASS** | tienda-real «concurrencia» (8 → 3); RC81-15; RC7-C05 |
| UAT-PRIV | Justificantes privados | consulta | Sin acceso sin permiso; enlaces de 60 s | Como se esperaba | **PASS** | rc6 «permisos: usuario de consulta» y «15-16» |

**Totales:** 13 escenarios. **12 PASS · 0 FAIL · 0 BLOCKED · 1 SKIP (E9).**

## 4. Incidencias

| ID | Clase | Descripción | Causa | Estado |
|---|---|---|---|---|
| UAT-I1 | P3 (herramienta de prueba, no producto) | La 1.ª ejecución de «S7/S10» agotó el tiempo, y los 3 escenarios siguientes no se ejecutaron por el orden en serie | El script desmarcaba casillas con localizadores dinámicos (`:checked`), que cambian al desmarcar | Corregido el script; **repetición 7/7 PASS**. Los 3 permisos sintéticos que quedaron se retiraron con motivo registrado |
| UAT-I2 | P3 (herramienta) | La comprobación de integridad «superadministradoras con claves financieras efectivas» usaba el criterio de RC8 | En RC8.1 una concesión explícita de otra persona es legítima | **Resuelta** (cierre de la Fase C). Sustituida por 5 comprobaciones RC8.1: permiso efectivo sin concesión explícita; autoasignación por excepción o rol; clave añadida al rol propio; superadministradora sin concesión de otra persona; liquidación validada por quien la preparó. Controles 6/6. Solo cambia `supabase/scripts/campana_estabilidad_rc8.sh` (herramienta de pruebas), no el código funcional |
| UAT-I3 | P3 (procedimiento, ya conocida I-1) | El campo «Comisión bancaria» existe en web y app; la regla P-COB (registrar lo acreditado) es organizativa | Diseño de RC8.1 | Control humano en el UAT del propietario (paso 10) |
| O-7 | Administrativa | Clave Brevo Staging sin revocar | Sin API de revocación ni acceso autorizado al panel | **Resuelta**: la propietaria la eliminó; verificación de solo lectura 401 (2026-12-03 21:41:52 UTC); referencias locales retiradas |

**Defectos de producto (P0/P1/P2): ninguno.**

## 5. Validación de seguridad e integridad financiera
- **Seguridad RC8.1:**
  - superadministradoras solo con concesión explícita de otra persona;
  - autoasignación directa e indirecta y autoaprobación rechazadas;
  - revocación efectiva en la siguiente operación;
  - justificantes privados;
  - historial con autor;
  - concurrencia (16/16 RC81, más las pruebas de navegador).
- **Integridad financiera** (13/13 a 0 tras el UAT):
  - sin cierres por quien preparó ni cobros validados por quien los registró;
  - sin liquidaciones cerradas con pendiente o exceso;
  - sin créditos aplicados de más ni ajustes aprobados por quien los propuso;
  - sin otra moneda ni tipo de cambio;
  - sin duplicados ni envíos reales.
- Importes contrastados con el cálculo independiente: rc6 «19», rc7 «18-20», casos 20/20.

## 6. Evidencias y respaldos
- **Respaldo del entorno antes de los datos sintéticos** y **después del UAT:**
  `~/MCP930-respaldos-tienda/20261203-223510-uat-local/`.
  - Contenido: `pre-uat.dump`, `post-uat.dump`, registros y el script del UAT.
  - Verificación: 12/12 sumas de control; restauración con recuentos idénticos (14 pedidos, 11 liquidaciones, 1 871 eventos de
    historial, 65 avisos).
- Registros en `~/mcp930-rc8/informe/uat/`.
- Respaldos anteriores intactos: RC8, RC8.1 y Fase A. Evidencias finales del cierre en un respaldo propio (ver `TIENDA-CONTINUIDAD.md`).
- Script nuevo `tests/uat-rc81.spec.js`: **sin commit** (pendiente de autorización).

## 6 bis. Validación final del cierre de la Fase C (2026-12-03)
Tras resolver UAT-I2 y verificar O-7, se repitieron:
- integridad: 17/17 a 0, antes y después;
- controles de integridad: 6/6;
- `store_audit`: 101/101;
- suite UAT de navegador: 7/7.

**0 avisos enviados de verdad.** Código funcional idéntico a `b0040195` (0 diferencias en migraciones, Edge, web y app). Sin
regresiones. La validación móvil en dispositivo sigue **pendiente (SKIP)**. Respaldo de las evidencias finales:
`~/MCP930-respaldos-tienda/` (ver la continuidad).

## 7. Acta de aceptación del UAT local — VERSIÓN DEFINITIVA, PREPARADA PARA REVISIÓN Y FIRMA DEL PROPIETARIO
Propuesta del responsable técnico con el resultado observado. La aceptación es del propietario.

| Escenario | Resultado técnico observado | Decisión del propietario (Acepta / Acepta con observaciones / No acepta) | Observaciones |
|---|---|---|---|
| E1 | PASS | | |
| E2 | PASS | | |
| E3 | PASS (verificar en persona la regla P-COB del paso 10) | | |
| E4 | PASS (verificar en persona que la evidencia es un acuerdo escrito) | | |
| E5 | PASS (reembolsos parciales solo sintéticos; reales no autorizados, O-14) | | |
| E6 | PASS | | |
| E7 | PASS | | |
| E8 | PASS (la verificación real de identidad, S9, es humana) | | |
| E9 (opcional) | SKIP | | |

Criterio: E1-E8 aceptados, sin incidencias bloqueantes ni mayores abiertas.

**Alcance:** aceptar el UAT **no** autoriza producción ni la apertura comercial; DR-10 sigue abierto.

| Fecha | Versión | Entorno | Responsable técnico | Propietario | Firma |
|---|---|---|---|---|---|
| | `b0040195df678d596239405c12c2677fde3f593c` | Local (127.0.0.1) | | | |

## 8. Recomendación
**GO técnico para la aceptación operativa local**, condicionado a:
- la revisión y firma de esta acta;
- los controles humanos señalados (identidad, P-COB, acuerdos escritos);
- el paso móvil opcional cuando se autorice.

**No** se declara la tienda preparada para operaciones comerciales reales. **Producción: NO-GO** (DR-10, revisión jurídica de A1, O-2/O-3 y O-15 por ejecutar, O-7, respaldo de producción y autorización de despliegue).

## 7 bis. Aceptación formal del propietario (O-5)
**Fecha y hora de la aceptación:** 2026-12-03 22:54 CET.

**Declaración expresa del propietario**, que constituye la aceptación registrada en el proyecto. No hay firma manuscrita ni certificado
adicional:
> «Confirmo O-5: Acepto formalmente el UAT web local de RC8.1 y autorizo el cierre de la Fase C, commit y push sin forzar de los 15 archivos al repositorio privado, previa revisión de seguridad, y creación del respaldo definitivo. Se mantienen pendientes la validación móvil, los controles humanos y DR-10. Producción NO-GO».

**Alcance:** UAT **web local** de RC8.1 (SHA funcional `b0040195df678d596239405c12c2677fde3f593c`), entorno Docker local aislado,
datos sintéticos.

**Resultados aceptados:**
- 12 escenarios PASS · 0 FAIL · 0 BLOCKED · 1 SKIP (validación móvil en dispositivo);
- auditoría de la base 101/101;
- integridad 17/17 sin anomalías; controles positivos y negativos 6/6;
- última repetición del UAT de navegador 7/7;
- 0 correos reales;
- O-7 ejecutada y verificada (HTTP 401);
- incidencia P3 (UAT-I2) resuelta;
- RC8.1 funcionalmente intacta.

**Sigue pendiente (fuera de esta aceptación):**
1. Validación de la app móvil en dispositivo (E9, M1-M5).
2. Controles humanos:
   - verificación real de identidades (O-15, S9);
   - regla P-COB al registrar cobros;
   - comprobar que la evidencia de cada ajuste por diferencia es un acuerdo escrito;
   - designación y concesión efectiva de permisos (O-2/O-3).
3. DR-10, validación contable y jurídica (Fase B).

**La aceptación no autoriza producción ni la operación comercial. Producción: NO-GO.**

**Cierre de la Fase C (registro):**
- commit de cierre `11f5602e8faeee5134194301599ec638dab1c082`, push sin forzar a `feature/tienda-solidaria` (privado), local = remoto;
- respaldo definitivo `~/MCP930-respaldos-tienda/20261203-225507-fase-c-definitivo/`.
