# Tienda Solidaria · Decisiones financieras del propietario (P01-P17) frente a RC5

**Fecha:** 2026-12-03 · **Código auditado:** RC5 `260816978aae1f0f436e3e668f5e43e2145cf03b` (sin cambios funcionales en esta fase).
**Naturaleza:** reglas de negocio **aprobadas por el propietario**. **No** son una validación fiscal ni contable profesional:
DR-10 sigue **PENDIENTE DE VALIDACIÓN CONTABLE EXTERNA**. Producción: **NO-GO**.

Evidencia ejecutada (instancia Docker local desechable `mcp930-regresion-rc4`, solo 127.0.0.1, datos sintéticos, una transacción
con ROLLBACK): `supabase/tests/store/casos_decisiones_rc5.py` **39/39** comprobaciones + `casos_financieros.py` **20/20** casos y
**9/9** indicadores (detalle en `TIENDA-CASOS-FINANCIEROS.md` §«Validación P01-P17»). Ninguna decisión se declara compatible solo por
documentación o por el nombre de una función: cada estado cita el código leído y, cuando es comprobable, la prueba ejecutada.

## 1. Numeración: P01-P17 (propietario) ≠ P-01…P-17 (cuestionario original)
Son dos listas distintas. El cuestionario original (`TIENDA-CUESTIONARIO-CONTABLE.md`, P-01…P-17) **se conserva sin cambios**.
Correspondencia:

| Decisión propietario | Pregunta original | Relación |
|---|---|---|
| P14 | P-01 | El propietario fija el redondeo por línea. El **método** (mitad lejos de cero, P-02) no lo decidió el propietario: sigue para el profesional |
| P13 | P-03 | Coincide con el comportamiento actual |
| P07 | P-04 | Coincide |
| P12 | P-05 | El propietario añade el reembolso **parcial proporcional** y la compensación en una liquidación futura: **difiere** del sistema |
| P10 | P-08 | El propietario fija «pagado **y entregado**»; el sistema permite liquidar al confirmar el pago: **difiere** |
| P06 | P-10, P-12 | Tasa por artículo y responsabilidad fiscal del vendedor |
| P15 | P-11 | Coincide con los textos actuales |
| P09 | P-13 | Obligatoriedad decidida; clasificación y documento del aporte: pendiente profesional |
| P16 | P-16 | DOP confirmado; añade la recepción en EUR (no existe en el sistema) |
| P01-P05, P08, P11, P17 | — | Nuevas: no estaban en el cuestionario |
| — | P-02, P-06, P-07, P-09, P-14, P-15, P-17 | **Sin decisión del propietario**: siguen abiertas para el profesional o el propietario |

**DR-40…DR-43:** la directiva las menciona (DR-42 = congelación de RC5), pero **no constan en el repositorio** (la última registrada es
DR-39). Se han respetado tal como se citan: RC5 congelada, sin cambios funcionales. El propietario debe aportar su texto para registrarlas
(acción O-1 en `TIENDA-ACCIONES-PENDIENTES-PROPIETARIO.md`).

## 2. Matriz de las 17 decisiones y compatibilidad con RC5
Columnas: **Decisión** = aprobada por el propietario · **Implementación verificada** = qué hace RC5 (código + prueba) · **Estado** ·
**¿Modificar RC5?** (solo con aprobación expresa; aquí no se modifica nada) · **Clasificación** del hallazgo:
**BW** = bloqueante para el lanzamiento web · **NM** = necesario antes del lanzamiento móvil · **PE** = gestionable con procedimiento externo ·
**MF** = mejora futura no bloqueante · — = sin hallazgo.

| # | Decisión (resumen) | Implementación verificada en RC5 | Evidencia (archivos · pruebas) | Estado | Riesgo | Acción recomendada | ¿Modificar RC5? | Clas. |
|---|---|---|---|---|---|---|---|---|
| P01 | Organización sin fines de lucro | No es una regla de software | — | NO APLICA | — | Documentar en el dossier; validar efectos fiscales (R-02) | No | — |
| P02 | Constituida en Luxemburgo; sin asumir forma jurídica | Nada en el sistema asume forma jurídica; el PDF solo dice «MCP930» y contacto | `tienda-core.js` l.154, `tienda-pure.ts` l.49 | NO APLICA | — | Aportar estatutos al profesional (R-03) | No | — |
| P03 | Los artículos pertenecen a vendedores externos | **No existe entidad vendedor**: el artículo solo tiene categoría; ninguna columna de vendedor/proveedor en ninguna tabla `tienda_*` | `20261202100000_…core.sql` l.72-86; prueba **E01** (`[]`) | **NO COMPATIBLE** | Alto: no se puede saber de quién es cada venta dentro del sistema | Decisión del propietario: **DR-44 (propuesta)** | Solo si se aprueba DR-44 opción B (RC6) | **BW** salvo procedimiento V (§4) |
| P04 | El vendedor cobra el total y después entrega el aporte | El sistema no procesa pagos; «confirmar pago» es manual; el aporte se registra al liquidar. No calcula el **resto del vendedor** ni a quién se le reclama | `tienda_confirmar_pago` (`20261203100000` l.121); `tienda_liquidar` (`…finance.sql` l.39); cálculo externo **V-1** | **PARCIAL** | Medio: falta la cuenta por vendedor | Procedimiento V (libro por vendedor); fórmula F24 externa | No (salvo DR-44 B) | PE |
| P05 | Mercado inicial República Dominicana | DOP, ITBIS, teléfono con prefijo internacional | `tienda_config.moneda`; prueba **E03** | COMPATIBLE | — | Expansión: nueva decisión (monedas, impuestos) | No | MF (expansión) |
| P06 | El vendedor es responsable fiscal; MCP930 calcula con la tasa de ITBIS de cada producto | `itbis_pct` por artículo, 0-100, copiado a la línea; el cálculo es correcto. Sin vendedor no hay informe de ITBIS **por vendedor** | `core.sql` l.80; `orders.sql` l.243-252; casos D02, D04, D06, C04, C12 | **PARCIAL** (cálculo COMPATIBLE) | Medio: el vendedor necesita su ITBIS separado | Procedimiento V (ITBIS por vendedor desde las líneas) + R-06 | No | PE |
| P07 | Aporte sobre el precio después del descuento y antes del ITBIS | `l_apo := round(l_net * aporte_pct / 100, 2)`, `l_net = l_sub − l_des` | `orders.sql` l.243-252; D01-D08, C01-C20 | COMPATIBLE | — | — | No | — |
| P08 | Porcentaje obligatorio, configurable por artículo, acordado previamente | `aporte_pct > 0 and ≤ 100` obligatorio, por artículo; histórico congelado en la línea. El **acuerdo** no se registra en el sistema | `core.sql` l.81, l.219 (auditoría de cambios); prueba «rechaza aporte en 0» | COMPATIBLE (acuerdo: procedimiento) | Bajo | Archivar el acuerdo firmado (procedimiento A) | No | PE |
| P09 | Aporte obligatorio por acuerdo; financia actividades; clasificación pendiente | Obligatoriedad: `aporte_pct > 0`. Clasificación: fuera del software | `core.sql` l.81 | NO APLICA (software) | Fiscal: desconocido | Profesional: R-01 | No | — (pendiente profesional) |
| P10 | Exigible solo con pedido **pagado y entregado** | `tienda_aportes_pendientes` y `tienda_liquidar` exigen solo `pagado` y no cancelada. **Una orden pagada y NO entregada se liquida** (D01 en estado «recibida»). El panel no tiene estado «exigible»: «pendiente de entregar» = pagado y no liquidado | `…finance.sql` l.21-37, l.39-75; pruebas **P10-a**, **P10-b**, **DASH** | **PARCIAL** | Medio: aporte registrado antes de ser exigible | Procedimiento E (liquidar solo órdenes «Entregada»); **DR-45 (propuesta)** para un control en el sistema | Opcional (DR-45) | PE (web) · MF |
| P11 | Frecuencia de liquidación flexible, por vendedor | Liquidación manual en cualquier momento con 1-500 órdenes elegidas; sin vendedor no se puede liquidar **por vendedor** ni partir una orden multivendedor | `tienda_liquidar`; E01 | **PARCIAL** | Alto si hay órdenes multivendedor | DR-44 + procedimiento V | Solo con DR-44 B | PE/BW (ver DR-44) |
| P12 | Reembolsos totales o parciales recalculan proporcionalmente; si ya se liquidó, ajuste a favor del vendedor para una liquidación futura; historial conservado | **Total**: correcto (sin ajuste si no estaba liquidada; ajuste = −aporte liquidado, vinculado; sin duplicados; historial conservado). **Parcial**: **no existe** (`tienda_reembolsar_orden(uuid,text,boolean)` solo orden completa). **Compensación**: el ajuste **no** se descuenta en la siguiente liquidación (D05 400,00 con ajuste −62,81 pendiente) | `orders.sql` l.398-427; pruebas **P12-a/b/c**, **X01-X03**, **X07**, **E04** | **NO COMPATIBLE** (parcial) · COMPATIBLE (total) | Medio-alto: un reembolso parcial no puede registrarse | Procedimientos R (parcial) y C (compensación); **DR-46 (propuesta)** | Solo con DR-46 (RC6) | PE (web) · MF |
| P13 | Precios sin ITBIS; primero descuento, después impuesto | `precios_sin_itbis` obligatorio (`check`); `l_itb` sobre `l_net` | `core.sql` l.51; `orders.sql` l.243-252; D02, D06 | COMPATIBLE | — | — | No | — |
| P14 | Redondeo por línea a 2 decimales y suma posterior | Cada concepto `round(…, 2)` por línea; totales = suma de líneas redondeadas. La misma variante repetida se agrupa en **una** línea antes de redondear (F7) | `orders.sql` l.243-265; C07, C08, D06, D07 | COMPATIBLE | Bajo: método «mitad lejos de cero» sin decisión (P-02) | Profesional: P-02/R-07 | No | — |
| P15 | Cada vendedor emite sus comprobantes; MCP930 solo confirma pedidos, sin validez fiscal ni de pago | Web: «no es una factura fiscal ni un comprobante de pago» (pantalla y PDF); app: PDF y carrito igual; exportación admin con la misma nota. El PDF usa la marca MCP930 (no identifica al vendedor) | `tienda.js` l.203, l.285; `tienda-core.js` l.154; `tienda-pure.ts` l.49; `carrito.tsx` l.156; `tienda-admin.js` l.81 | COMPATIBLE | Bajo: el comprador no sabe qué vendedor le facturará | Procedimiento F (el vendedor emite y archiva su comprobante) | No | PE |
| P16 | Ventas y aportes en DOP; si MCP930 recibe EUR: tipo de cambio efectivo, comisiones, importe recibido | Moneda única DOP. **Sin** campos de EUR, tipo de cambio, comisiones ni importe recibido; la liquidación solo guarda fecha, importe DOP y una referencia de texto | `tienda_config.moneda`; pruebas **E02** (`[]`), **E03**; cálculo externo **C-1** | **PARCIAL** (DOP COMPATIBLE; EUR no soportado) | Medio: conciliación fuera del sistema | Procedimiento M (registro de conciliación). **No** se implementa multidivisa sin aprobación | No | PE |
| P17 | Solo usuario con permiso financiero expreso confirma una liquidación, tras verificar justificante e importe | `tienda_liquidar` exige `store_finance.settle` (42501 sin él: X10, X11; anónimo: X12); escritura directa denegada incluso a super admin (X13-X18); auditoría no falsificable (X20); sin función para modificar ni anular (E04). **Pero**: los super administradores tienen el permiso implícitamente; el justificante no se adjunta ni se compara el importe recibido (solo referencia de texto) | `…finance.sql` l.10-16, l.39-75; `orders.sql` l.127-156; `has_admin_module_permission`; X04-X20, E05 | **PARCIAL** (permiso COMPATIBLE; verificación del justificante: procedimiento) | Medio | Procedimiento L (doble verificación y archivo del justificante); asignar `settle` solo a personas designadas | No | PE |

Resumen: **COMPATIBLE 6** (P05, P07, P08, P13, P14, P15) · **PARCIAL 7** (P04, P06, P10, P11, P16, P17, y P12 en su parte total) ·
**NO COMPATIBLE 2** (P03; P12 reembolso parcial y compensación) · **NO APLICA 3** (P01, P02, P09). P12 cuenta en ambas columnas por
sus dos partes. **NO VERIFICADO: ninguna.**

## 3. Registro de incompatibilidades y riesgos
| ID | Hallazgo | Decisión | Evidencia | Clasificación | Tratamiento |
|---|---|---|---|---|---|
| I-01 | Sin modelo de vendedor: no hay venta, ITBIS, aporte ni liquidación **por vendedor**; una orden con artículos de varios vendedores solo puede liquidarse entera | P03, P04, P06, P11 | E01; `tienda_liquidar` | **BW** si al lanzar hay más de un vendedor sin procedimiento; **PE** si se aprueba DR-44 A | DR-44 (propietario) |
| I-02 | Liquidación permitida con la orden pagada y no entregada | P10 | P10-b, DASH | PE (procedimiento E) · MF (DR-45) | Procedimiento E |
| I-03 | Reembolso parcial inexistente | P12 | X07, E04 | PE (procedimiento R) · MF (DR-46) | Procedimiento R |
| I-04 | El ajuste a favor del vendedor no se compensa automáticamente en la liquidación siguiente | P12 | P12-c | PE (procedimiento C) | Procedimiento C |
| I-05 | Sin registro de EUR, tipo de cambio, comisiones ni importe recibido | P16 | E02 | PE (procedimiento M) | Procedimiento M |
| I-06 | Justificante no adjunto; importe recibido no comparado; super admin con `settle` implícito | P17 | X10-X20; `has_admin_module_permission` | PE (procedimiento L) | Procedimiento L |
| I-07 | Ambigüedad de términos: «Aporte **entregado**» (liquidado a MCP930) frente a orden «**Entregada**» (al comprador); el panel no tiene «exigible» | P10 | DASH; `tienda-admin.js`, `admin/tienda.tsx` l.219 | PE (glosario en el procedimiento) · MF | Glosario §5 de `TIENDA-PROCEDIMIENTOS-FINANCIEROS-EXTERNOS.md` |
| I-08 | La exportación es por orden: sin venta neta, sin líneas, sin tasa de ITBIS, sin vendedor, sin liquidación ni ajustes | P06, P12 | `tienda_reporte` (`20261203100000` l.271); `tienda-admin.js` l.481 | PE (venta neta = subtotal − descuento) · MF | R-14 al profesional |
| I-09 | La app móvil permite liquidar y reembolsar con los mismos permisos y las mismas funciones: hereda I-02…I-06 | P10, P12, P17 | `mobile/src/app/admin/tienda.tsx` l.182-184, l.229-234 | **NM** (los procedimientos deben aplicarse también en la app antes de M2) | Procedimientos E/R/C/L |
| I-10 | DR-40…DR-43 no registradas en el repositorio | — | `TIENDA-DECISIONES-APROBADAS.md` | PE (documental) | Acción O-1 |
| I-11 | Clasificación del aporte, actividad económica, obligaciones en Luxemburgo/RD, ITBIS: sin validación profesional | P01, P02, P06, P09 | — | **BW** (DR-10 ya era bloqueante, A1) | Cuestionario residual R-01…R-16 |

No se encontró **ningún** error de cálculo: las 28 órdenes sintéticas (20 + 8) coinciden al céntimo con el cálculo independiente.

## 4. Decisiones nuevas propuestas (solo las indispensables; **no aprobadas**, no crean RC6)
La numeración supone DR-40…DR-43 ya usadas fuera del repositorio; se ajustará cuando se registren.

| ID | Pregunta al propietario | Opciones | Recomendación |
|---|---|---|---|
| **DR-44 (propuesta)** | ¿Cómo se identifica al vendedor de cada artículo para el lanzamiento web? | **A.** Sin cambio de código: convención obligatoria de SKU con prefijo de vendedor (p. ej. `V01-…`) + libro externo por vendedor (procedimiento V); y o bien **un solo vendedor** en el lanzamiento, o la regla de que una orden con varios vendedores se liquida solo cuando **todos** han entregado su aporte. **B.** Modelo de vendedor en el sistema (tabla, vínculo artículo-vendedor, liquidación por vendedor y por línea) en una fase y un RC nuevos | **A** para la web (RC5 congelada); B como mejora futura si hay varios vendedores habituales |
| **DR-45 (propuesta)** | ¿Debe el sistema impedir liquidar órdenes no entregadas (P10)? | **A.** Procedimiento E (revisión humana). **B.** Cambio en `tienda_liquidar`/`tienda_aportes_pendientes` (exigir `entregada`) en un RC nuevo | A ahora; B junto con DR-44 B |
| **DR-46 (propuesta)** | ¿Cómo se tratan reembolsos parciales y la compensación de ajustes (P12)? | **A.** Procedimiento R + C fuera del sistema (con nota en la orden). **B.** Función de reembolso parcial por línea/unidad y liquidación neta de ajustes en un RC nuevo | A ahora, tras confirmar con el profesional el método proporcional (R-09) |

Sin respuesta a DR-44 el lanzamiento web con **varios** vendedores queda bloqueado por I-01; con un solo vendedor o con DR-44 A,
I-01 pasa a procedimiento externo.

## Compatibilidad en RC6 (2026-12-03)
Todas las reglas que en RC5 **diferían** del sistema (P03, P04, P06, P10, P11, P12, P16, P17) son **COMPATIBLES** en RC6, varias
forzadas en el backend (P10, P17). P09 (clasificación) y el método de redondeo de P14 siguen para el profesional. Detalle y evidencia:
`TIENDA-INFORME-VALIDACION-CONTABLE-RC6.md` §2.
