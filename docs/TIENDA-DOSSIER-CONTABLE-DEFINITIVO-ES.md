# MCP930 · Tienda Solidaria
# Dossier contable consolidado para validación profesional (DR-10)

**Versión:** 1.0 · 2026-12-03 · Idioma: español (versión francesa equivalente: `TIENDA-DOSSIER-CONTABLE-DEFINITIVO-FR.md`).
**Sistema descrito:** versión candidata RC8, commit funcional `10a0186` (congelada; no se ha modificado para este dossier).
**Estado:** validación contable y fiscal **PENDIENTE**. La tienda **no está en funcionamiento** (producción: NO-GO).

> **Aviso importante.** Este dossier describe cómo calcula el sistema y qué ha decidido el propietario como **decisiones de
> gestión**. Ninguna de ellas es un dictamen contable o fiscal. El sistema no es un programa de contabilidad: no genera asientos,
> facturas fiscales, NCF ni e-factura. Se solicita al profesional que confirme, corrija o complete cada punto en los espacios
> previstos y firme el §9.

---

## 1. Contexto

### 1.1 La organización
- **MCP930 (Mujeres con Propósito)** es una organización **sin fines de lucro registrada en Luxemburgo**. El sistema no asume ninguna
  forma jurídica concreta; los documentos que genera solo indican «MCP930» y un contacto.
- La **Tienda Solidaria** operará **inicialmente en República Dominicana**: precios en **pesos dominicanos (DOP)**, ITBIS por
  artículo y compradores y vendedores en ese país.
- La doble localización (entidad en Luxemburgo, operación en República Dominicana) es la razón de que el dossier se presente en
  español y en francés y de que se pida la intervención de profesionales de **ambas jurisdicciones** cuando proceda (§9).

### 1.2 Modelo económico (cómo circula el dinero)
1. Los **vendedores son externos** a MCP930 y **conservan la propiedad** de sus artículos. MCP930 no compra, no almacena por cuenta
   propia ni revende.
2. El **comprador paga directamente al vendedor** el precio total (con ITBIS). MCP930 **no cobra** el precio ni actúa como
   intermediario de pago. La tienda solo registra el pedido; una persona autorizada marca después el pago como confirmado.
3. Cada **vendedor es el responsable fiscal** de su venta y emite, en su caso, sus propios comprobantes. Los documentos de la
   tienda indican expresamente que **no son factura fiscal ni comprobante de pago**.
4. Por acuerdo previo con MCP930, el vendedor entrega después a MCP930 un **aporte solidario contractual**: un porcentaje
   (obligatorio, mayor que 0, fijado por artículo) de la **venta neta** (después del descuento y antes del ITBIS). El aporte
   **financia las actividades** de MCP930. Su **clasificación** (donación, comisión, cuota u otra) es la cuestión Q1.
5. El vendedor entrega el aporte en la **cuenta bancaria de MCP930 en República Dominicana, en DOP** (decisión del propietario).
6. El aporte es **exigible** cuando la operación del vendedor está **pagada y entregada**. MCP930 lo reclama mediante una
   **liquidación por vendedor** y lo concilia con los cobros recibidos.

### 1.3 Flujo operativo resumido
`pedido (reserva) → pago confirmado → entrega → liquidación preparada (persona A) → validada (persona B) → cobro(s) registrados (con
justificante) → cobro validado (persona distinta de quien lo registró) → [ajustes autorizados, si proceden] → liquidación cerrada`

Controles: dos personas distintas en cada paso financiero; historial de auditoría inmutable; justificantes privados.

## 2. Fórmulas vigentes (sin cambios desde la primera versión)

Importes con 2 decimales; porcentajes por artículo, copiados al pedido (un cambio posterior del artículo no altera los pedidos ya
hechos). **Redondeo:** a 2 decimales, «mitad lejos de cero» (con importes positivos, mitad hacia arriba: 12,345 → 12,35), **por
línea**; los totales son la suma de las líneas ya redondeadas.

| # | Concepto | Fórmula |
|---|---|---|
| F1 | Subtotal de línea | redondeo(precio sin ITBIS × cantidad) |
| F2 | Descuento de línea | redondeo(subtotal × % descuento) |
| F3 | **Venta neta** (base) | subtotal − descuento |
| F4 | **ITBIS** de línea | redondeo(venta neta × % ITBIS del artículo) |
| F5 | Total de línea (lo que paga el comprador) | venta neta + ITBIS |
| F6 | **Aporte** de línea | redondeo(venta neta × % aporte) — base: venta neta **antes** de ITBIS |
| F9 | Totales del pedido | suma de las líneas redondeadas |
| R1 | Reembolso por unidades | importe = total de la línea × unidades devueltas / unidades (el último reembolso toma el resto exacto) |
| R2 | Reparto de un reembolso acumulado R | neta = redondeo(neta línea × R / total línea); ITBIS = R − neta; aporte reembolsado = redondeo(aporte línea × neta reembolsada / neta línea) |
| L1 | Esperado de una liquidación | Σ aporte exigible de las operaciones incluidas (pagadas, entregadas, no liquidadas) |
| L2 | Recibido | Σ «importe recibido» de los cobros **validados** |
| L3 | Ajustes autorizados | Σ ajustes aprobados de tipo «diferencia» y «crédito aplicado» |
| L4 | **Pendiente** | máx(esperado − recibido − ajustes, 0) |
| L5 | **Exceso** | máx(recibido + ajustes − esperado, 0); **nunca es aporte**: se devuelve o queda como crédito del vendedor |
| L6 | Cierre | solo con pendiente 0 y exceso tratado, por una persona distinta de quien preparó |

## 3. Ejemplos numéricos en DOP

Tasa de ITBIS general configurada por defecto: 18 %. Las tasas y porcentajes de los ejemplos son ilustrativos.

**E1 · Una línea, sin descuento.** Mantel: 25 000,00 × 2; ITBIS 18 %; aporte 20 %.
Subtotal 50 000,00 → descuento 0,00 → **venta neta 50 000,00** → ITBIS 9 000,00 → **total 59 000,00** → **aporte 10 000,00**.
El comprador paga 59 000,00 **al vendedor**. El vendedor entrega después **10 000,00** a MCP930.

**E2 · Descuento y redondeo, dos líneas del mismo vendedor.**

| Línea | Subtotal | Descuento | Venta neta | ITBIS | Total | Aporte |
|---|---|---|---|---|---|---|
| Cartera 1 499,99 × 3; desc. 7,5 %; ITBIS 18 %; aporte 15 % | 4 499,97 | 337,50 (337,49775) | 4 162,47 | 749,24 (749,2446) | 4 911,71 | 624,37 (624,3705) |
| Libro 850,00 × 1; desc. 0 %; ITBIS 0 % (configurado en el artículo); aporte 30 % | 850,00 | 0,00 | 850,00 | 0,00 | 850,00 | 255,00 |
| **Pedido** | **5 349,97** | **337,50** | **5 012,47** | **749,24** | **5 761,71** | **879,37** |

**E3 · Redondeo por línea frente a redondeo sobre el total (cuestión Q2).** Tres artículos distintos, cada uno con venta neta
94,99 e ITBIS 18 %. Por línea: 17,0982 → 17,10 × 3 = **51,30**. Sobre el total: 284,97 × 18 % = 51,2946 → **51,29**. Diferencia:
0,01 DOP. El sistema aplica **por línea**.

**E4 · Reembolso parcial (cuestión Q3).** Sobre la operación de E1 (neta 50 000,00; ITBIS 9 000,00; total 59 000,00; aporte 10 000,00).
- *Por unidades* (1 de 2): importe 29 500,00 → neta 25 000,00 · ITBIS 4 500,00 · aporte reembolsado 5 000,00 → aporte vigente 5 000,00.
- *Por importe* (10 000,00): neta = 50 000 × 10 000 / 59 000 = 8 474,576… → **8 474,58** · ITBIS = 10 000,00 − 8 474,58 = **1 525,42** ·
  aporte reembolsado = 10 000 × 8 474,58 / 50 000 = 1 694,916 → **1 694,92** → aporte vigente **8 305,08**.

**E5 · Liquidación con cobro parcial.** Esperado 10 000,00 (E1, pagada y entregada). Primer cobro acreditado 9 500,00 → pendiente
**500,00** → no se puede cerrar. Segundo cobro 500,00 → pendiente 0,00 → cierre por una persona distinta de quien preparó.

**E6 · Comisión bancaria (decisión DEC-Q6).** El vendedor transfiere 10 000,00 y el banco de MCP930 cobra 150,00 al recibirla:
se **acreditan 9 850,00**. Registro conforme a DEC-Q6: «importe recibido» = **9 850,00** (lo efectivamente acreditado) → pendiente
**150,00**, que el vendedor debe completar. *Registro incorrecto:* 10 000,00 con 150,00 en el campo «comisión»: el sistema daría
pendiente 0 y MCP930 habría asumido la comisión (ver §7, L-1).

**E7 · Crédito a favor del vendedor (cuestiones Q4 y RC8-3).** Tras cerrar la liquidación de E1, la operación se reembolsa
totalmente: el aporte ya entregado (10 000,00) se convierte en **crédito a favor del vendedor 10 000,00**. En una liquidación
posterior (1 × mantel: total 29 500,00, aporte 5 000,00) se propone y aprueba, por dos personas distintas, un ajuste «crédito
aplicado» de 5 000,00 → pendiente 0,00 → cierre. Queda un **crédito de 5 000,00**, que entra en la revisión mensual y, a los 90 días,
en la notificación manual (DEC-Q4).

**E8 · Exceso.** Esperado 5 000,00; crédito aplicado 3 000,00; el vendedor transfiere además 5 000,00. Recibido + ajustes − esperado
= **3 000,00 de exceso**: no es aporte; debe devolverse al vendedor o quedar como nuevo crédito antes de cerrar.

## 4. Decisiones del propietario (gestión, no dictamen)

| ID | Decisión | Qué debe validar el profesional |
|---|---|---|
| DEC-Q5 | Moneda única **DOP**; sin conversiones ni multimoneda | Cómo registrar en la contabilidad de MCP930 (Luxemburgo) los aportes recibidos en DOP |
| DEC-Q6 | Las comisiones bancarias las asume **el vendedor**; MCP930 debe recibir el aporte **íntegro**; cláusula en el acuerdo con los vendedores | Registro de cualquier comisión cargada a MCP930; adecuación de la cláusula |
| DEC-Q4 | Revisión **mensual** de créditos; notificación **manual** a los **90 días**; **sin caducidad**; aplicación manual con doble validación | Tratamiento de los créditos y de su compensación |
| DEC-Q3 | Priorizar reembolsos **totales**; parciales solo excepcionales, con justificación documentada y **revisión previa de un profesional contable externo**; mientras no lo haya, **no se autorizan** (O-14) | Método de reparto de E4 |
| DEC-Q7 | Obligaciones legales; plazos **diferenciados** por tipo de documento; custodia privada, acceso restringido y auditoría | **Plazos** concretos por tipo de documento |
| DEC-RC8-2 | Todo ajuste **por diferencia** exige **acuerdo escrito con el vendedor + evidencia documental**; doble validación y trazabilidad (los créditos derivados de reembolsos o excesos no son ajustes por diferencia) | Suficiencia del soporte |

## 5. Cuestiones para el profesional

Para cada cuestión: texto exacto, situación actual, decisión del propietario (si existe) y espacio para la respuesta. Marque la
jurisdicción a la que se refiere la respuesta (**RD** = República Dominicana, **LU** = Luxemburgo).

### Q1 · Clasificación del aporte y documento
**Texto:** «Clasificación del aporte (donación, comisión, cuota u otra) y documento que debe emitir MCP930 al recibirlo (DR-10, P09).»
**Situación actual:** aporte obligatorio por acuerdo; el sistema no emite ningún documento al vendedor; se registra como «aporte
recibido» con su justificante. **Decisión del propietario:** ninguna (depende del dictamen). **Bloquea el lanzamiento:** sí (cobro de aportes).
**Opciones:** donación · comisión · cuota · otra: ________ · Documento a emitir: ninguno / recibo / otro: ________

| Respuesta | Jurisdicción (RD/LU) | Observaciones | Recomendación |
|---|---|---|---|
| | | | |

### Q2 · Redondeo
**Texto:** «Método de redondeo (mitad lejos de cero) y redondeo por línea: ¿aceptable? (P-02, P14).»
**Situación actual:** §2 y E3. **Decisión del propietario:** el propietario fijó el redondeo por línea (P14); el **método** queda para
el profesional. **Bloquea:** sí (cada pedido).
**Opciones:** aceptable · no aceptable (indicar método): ________

| Respuesta | Jurisdicción | Observaciones | Recomendación |
|---|---|---|---|
| | | | |

### Q3 · Reembolso parcial
**Texto:** «Reembolso parcial: ¿es correcto el reparto proporcional de ITBIS y aporte por fracción acumulada?»
**Situación actual:** fórmulas R1-R2, ejemplo E4. **Decisión del propietario:** DEC-Q3. **Bloquea:** no (con DEC-Q3).
**Opciones:** correcto · incorrecto (indicar método): ________

| Respuesta | Jurisdicción | Observaciones | Recomendación |
|---|---|---|---|
| | | | |

### Q4 · Créditos a favor del vendedor
**Texto:** «Crédito a favor del vendedor: ¿tratamiento contable de la compensación en liquidaciones futuras y su plazo máximo?»
**Situación actual:** E7; aplicación solo manual con doble validación; sin caducidad. **Decisión del propietario:** DEC-Q4. **Bloquea:** no.

| Respuesta | Jurisdicción | Observaciones | Recomendación |
|---|---|---|---|
| | | | |

### Q5 · Moneda y registro
**Texto:** «Recepción en EUR: tipo de cambio a usar para el registro (efectivo, de referencia u oficial) y tratamiento de la diferencia
de cambio.»
**Situación actual:** desde RC8 el sistema opera en una sola moneda y no registra tipos de cambio. **Decisión del propietario:**
DEC-Q5 (DOP). **Se pide:** cómo registrar en la contabilidad de MCP930 (entidad luxemburguesa) los aportes recibidos en DOP, y el
tratamiento de cualquier conversión que haga el banco fuera del sistema. **Cuenta receptora (decisión del propietario, RC8.1):** cuenta bancaria **en República Dominicana**, en **DOP**
(moneda operativa). Datos bancarios concretos: se facilitarán al profesional por canal privado (no figuran en este documento). **Bloquea:** no.

| Respuesta | Jurisdicción | Observaciones | Recomendación |
|---|---|---|---|
| | | | |

### Q6 · Comisiones bancarias
**Texto:** «Comisiones bancarias: ¿quién las asume y cómo se registran?»
**Situación actual:** E6. **Decisión del propietario:** DEC-Q6 (las asume el vendedor). **Se pide:** registro contable de cualquier
comisión cargada a MCP930 y observaciones sobre la cláusula contractual. **Bloquea:** no.

| Respuesta | Jurisdicción | Observaciones | Recomendación |
|---|---|---|---|
| | | | |

### Q7 · Conservación
**Texto:** «Conservación: plazo y formato de custodia de justificantes y exportaciones.»
**Situación actual:** justificantes privados, no borrables desde la aplicación, acceso por permiso y enlaces de 60 s; exportaciones
auditadas con datos personales (nombre y teléfono del comprador). **Decisión del propietario:** DEC-Q7. **Se pide:** plazo por tipo
de documento. **Bloquea:** antes del primer justificante real.

| Tipo de documento | Plazo (RD) | Plazo (LU) | Formato / observaciones |
|---|---|---|---|
| Justificantes de cobro de aportes | | | |
| Justificantes de reembolsos | | | |
| Evidencias de ajustes (acuerdos escritos) | | | |
| Exportaciones con datos personales | | | |
| Historial de auditoría | | | |

### RC8-1 · Comisión como gasto o como menor aporte
**Texto:** «¿es correcto tratar la comisión bancaria como gasto separado y no como menor aporte?»
**Situación actual:** el sistema no reduce lo recibido por la comisión que se anote; con DEC-Q6, el aporte debe llegar íntegro (E6).

| Respuesta | Jurisdicción | Observaciones | Recomendación |
|---|---|---|---|
| | | | |

### RC8-2 · Soporte de un ajuste «diferencia»
**Texto:** «¿Qué soporte documental basta para un ajuste "diferencia"?»
**Situación actual:** justificación escrita (mínimo 15 caracteres) y evidencia adjunta obligatorias; aprobación por una segunda
persona. **Decisión del propietario:** DEC-RC8-2 (acuerdo escrito + evidencia).

| Respuesta | Jurisdicción | Observaciones | Recomendación |
|---|---|---|---|
| | | | |

### RC8-3 · Créditos al cierre de un periodo
**Texto:** «¿Cómo se deben reflejar los créditos a favor del vendedor pendientes al cierre de un periodo?»
**Situación actual:** el informe «vendedores» muestra el saldo a favor de cada vendedor; el sistema no genera asientos.

| Respuesta | Jurisdicción | Observaciones | Recomendación |
|---|---|---|---|
| | | | |

### H-1 · Base del ITBIS (cuestión histórica)
**Texto:** «¿La base imponible del ITBIS es la venta neta tras descuento?»
**Situación actual:** F4 (ITBIS sobre la venta neta, tasa por artículo; precios publicados sin ITBIS). El vendedor es el responsable
fiscal.

| Respuesta | Jurisdicción | Observaciones | Recomendación |
|---|---|---|---|
| | | | |

### H-2 · Base del aporte (cuestión histórica)
**Texto:** «¿El aporte debe calcularse sobre la venta neta (como hoy) o sobre otra base?»
**Situación actual:** F6 (venta neta antes de ITBIS; decisión de negocio P07 del propietario).

| Respuesta | Jurisdicción | Observaciones | Recomendación |
|---|---|---|---|
| | | | |

### H-3 · Momento de reconocimiento (cuestión histórica)
**Texto:** «¿En qué momento se reconoce el aporte (pago confirmado) y cómo se trata un reembolso posterior a una liquidación (ajuste)?»
**Situación actual:** el sistema distingue aporte *estimado* (pedido sin pagar), *confirmado* (pagado), *exigible* (pagado y
entregado), *recibido* (cobro validado) y *liquidado* (liquidación cerrada). Un reembolso posterior genera un crédito a favor del
vendedor (E7); la liquidación cerrada no se reescribe.

| Respuesta | Jurisdicción | Observaciones | Recomendación |
|---|---|---|---|
| | | | |

## 6. Resumen de bloqueos

| Cuestión | ¿Bloquea la apertura? |
|---|---|
| Q1 | **Sí** para confirmar cobros de aportes |
| Q2, H-1, H-2 | **Sí**: afectan a cada pedido desde el primero |
| Q7 | Antes del primer justificante real |
| RC8-2 | Antes del primer ajuste real |
| RC8-3, H-3 | Antes del primer cierre contable de un periodo |
| Q3, Q4, Q5, Q6, RC8-1 | No (decisión del propietario aplicada mientras tanto) |

## 7. Limitaciones conocidas del sistema relevantes para el profesional
- **L-1 Comisiones.** El campo «comisión bancaria» del cobro es informativo y no reduce lo recibido. Para cumplir DEC-Q6 se
  registra como recibido **lo efectivamente acreditado** y no se usa ese campo para absorber comisiones (E6). Es una regla de
  operación: el sistema no la impone.
- **L-2 Créditos procedentes de un exceso.** Figuran en el saldo a favor del informe «vendedores», pero **no** en el listado
  detallado «ajustes por vendedor» (que solo lista créditos vinculados a una operación). La revisión mensual debe usar ambos.
- **L-3 Alertas.** No hay aviso automático a los 90 días: la notificación es manual (DEC-Q4).
- **L-4 Revisión previa de reembolsos parciales.** El sistema exige un motivo, pero no puede comprobar que hubo revisión contable
  previa (DEC-Q3): control de procedimiento.
- **L-5 Fin de conservación.** Los justificantes no se pueden borrar desde la aplicación; la eliminación al final del plazo legal
  requerirá un procedimiento técnico autorizado.
- **L-6** El sistema **no** es contabilidad: no genera asientos, ni facturas fiscales, NCF o e-factura; las exportaciones son
  informes de gestión.

## 8. Documentación de apoyo (a disposición del profesional)
Matriz de fórmulas con referencia al código (`TIENDA-MATRIZ-FORMULAS.md`), casos financieros verificados con cálculo independiente
(`TIENDA-CASOS-FINANCIEROS.md`, 20/20), reglas de negocio del propietario P01-P17 (`TIENDA-DECISIONES-FINANCIERAS-P01-P17.md`),
modelo RC8 (`TIENDA-RC8-ARQUITECTURA-Y-MODELO.md`).

## 9. Identificación y firma del profesional

| Campo | República Dominicana | Luxemburgo |
|---|---|---|
| Nombre y apellidos | | |
| Profesión / título | | |
| N.º de colegiación o registro profesional | | |
| Firma o despacho | | |
| Cuestiones respondidas (Q1-Q7, RC8-1…3, H-1…3) | | |
| Alcance y reservas del dictamen | | |
| Lugar y fecha | | |
| Firma y sello | | |

Observaciones generales:

&nbsp;

&nbsp;

*DR-10 se considerará cerrado solo con este documento firmado. Las decisiones del propietario del §4 no sustituyen este dictamen.*
