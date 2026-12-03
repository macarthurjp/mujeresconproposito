# Tienda Solidaria · Procedimientos administrativos externos recomendados (RC5)

**Fecha:** 2026-12-03 · **Para:** administración de MCP930 y persona con permiso `store_finance.settle`.
Cubren las diferencias entre las decisiones del propietario (P01-P17) y RC5 **sin cambiar el código** (RC5 congelada).
Son **recomendaciones** pendientes de adopción por el propietario y de revisión por el profesional contable (DR-10). No sustituyen
asesoramiento fiscal. Todo registro externo debe guardarse en un lugar con acceso restringido y copia de seguridad.

## Resumen
| Proc. | Cubre | Decisión | Hallazgo | Obligatorio antes de |
|---|---|---|---|---|
| A | Acuerdo de aporte con cada vendedor | P08, P09 | — | Publicar el primer artículo del vendedor |
| V | Identificación y libro por vendedor | P03, P04, P06, P11 | I-01 | Lanzamiento web (si DR-44 = A) |
| E | Liquidar solo órdenes entregadas | P10 | I-02, I-07 | Primera liquidación |
| R | Reembolso parcial | P12 | I-03 | Primer reembolso parcial |
| C | Compensación de ajustes a favor del vendedor | P12 | I-04 | Primera liquidación tras un ajuste |
| M | Conciliación de fondos recibidos en EUR | P16 | I-05 | Primera recepción en EUR |
| L | Verificación del justificante y confirmación de la liquidación | P17 | I-06 | Primera liquidación |
| F | Comprobantes fiscales del vendedor | P06, P15 | — | Primera venta |

## A · Acuerdo de aporte
1. Antes de publicar un artículo, archivar el acuerdo de colaboración firmado con el vendedor: porcentaje(s) de aporte, frecuencia de
   liquidación (P11), forma de pago del aporte, moneda, responsabilidad fiscal del vendedor (P06) y obligación de emitir sus comprobantes (P15).
2. Quien crea el artículo comprueba que `aporte_pct` coincide con el acuerdo. Cada cambio de porcentaje queda auditado
   (`articulo.modificado`) y **no** altera órdenes ya creadas.

## V · Libro por vendedor (DR-44 opción A)
1. Código de vendedor (`V01`, `V02`…) en una lista interna (no en el sistema). SKU obligatorio con prefijo: `V01-TAZA-ROJA`.
2. Para cada orden **pagada**, abrir el detalle y anotar por línea: vendedor (prefijo del SKU), venta neta, ITBIS, total y aporte
   (todos visibles en la línea; nunca recalcularlos a mano).
3. Por vendedor y periodo: Σ total cobrado, Σ ITBIS (lo declara el vendedor), Σ aporte devengado, Σ ajustes, aporte exigible (E),
   aporte recibido (M/L), saldo.
4. **Orden con varios vendedores:** registrarla en el sistema como liquidada **solo cuando todos** sus vendedores hayan entregado su
   parte; mientras tanto, el libro externo controla los cobros parciales. Recomendación: mientras se use la opción A, evitar mezclar
   vendedores en el lanzamiento (p. ej., un solo vendedor) o asumir este control manual.

## E · Exigibilidad (P10)
Estados (glosario §5): estimado → devengado (pagado) → **exigible (pagado y Entregada)** → pendiente de liquidar → liquidado → ajustado.
1. Antes de «Registrar entrega», cruzar cada orden de la lista de aportes pendientes con «Órdenes» y seleccionar **solo** las que
   están en estado **Entregada**. La lista de pendientes del sistema incluye órdenes pagadas **no** entregadas (prueba P10-b).
2. Si por error se liquida una orden no entregada: no se puede anular (por diseño); registrarlo en el libro externo y tratarlo como
   anticipo hasta su entrega; si después se reembolsa, el sistema genera el ajuste.

## R · Reembolso parcial (P12)
El sistema solo reembolsa la **orden completa**. Para una devolución parcial:
1. **No** usar «Reembolsar» (anularía toda la venta). El vendedor devuelve el importe parcial al comprador.
2. Calcular el ajuste proporcional sobre la **base neta reembolsada** (fórmula F26; ejemplo R-1: 1 de 3 unidades de B4 → −20,94 DOP)
   y anotarlo en el libro del vendedor con: orden, línea, unidades, base neta reembolsada, ajuste, justificante del reembolso.
3. Registrar la referencia del reembolso parcial en el libro externo junto al número de orden (RC5 no tiene notas internas editables en la orden).
4. Si el aporte de esa orden **aún no** se liquidó: liquidar el aporte del sistema y descontar el ajuste en la entrega real (C).
   Si **ya** se liquidó: ajuste a favor del vendedor para la próxima liquidación (C).
5. Varios reembolsos parciales: acumular las bases netas reembolsadas; nunca superar la venta neta de la línea.

## C · Compensación de ajustes (P12)
El sistema registra el ajuste (−aporte) en un reembolso total de una orden ya liquidada, pero la siguiente liquidación **no** lo resta
(prueba P12-c). En la siguiente liquidación del mismo vendedor:
importe a recibir = Σ aportes liquidados en el sistema − Σ ajustes pendientes del vendedor (sistema + parciales de R). Registrar en la
referencia de la liquidación los ajustes aplicados (p. ej. `TRF-123 · compensa AJ D04 −62,81`) y marcarlos como aplicados en el libro.
Un ajuste solo se aplica una vez.

## M · Conciliación en EUR (P16)
El sistema registra solo DOP. Por cada recepción en EUR, una fila del registro de conciliación:
| Campo | Ejemplo sintético (C-1) |
|---|---|
| Liquidación(es) del sistema y vendedor | LIQ-…, V01 |
| Importe del aporte en DOP (sistema) | 12 500,00 |
| Fecha de envío / de recepción | — |
| EUR enviados | 185,00 |
| Comisión del banco emisor / receptor (EUR) | 3,50 / 1,20 |
| EUR recibidos (extracto) | 180,30 |
| Tipo de cambio efectivo bruto = DOP / EUR enviados | 67,5676 |
| Tipo de cambio efectivo neto = DOP / EUR recibidos | 69,3289 |
| Tipo de referencia (banco central u otro, a definir por el profesional) y diferencia de cambio | — |
| Justificante (extracto, aviso de transferencia) y referencia bancaria | — |
| Diferencias y explicación | — |
Ningún importe en EUR se introduce en el sistema. La fórmula y el tipo de referencia para la diferencia de cambio los define el profesional (R-11, R-12).

## L · Confirmación de la liquidación (P17)
1. Asignar `store_finance.settle` solo a personas designadas por escrito. Los **super administradores** también pueden liquidar:
   limitar su número y no usarlos para liquidar salvo necesidad.
2. Antes de «Registrar entrega»: tener el justificante (extracto o aviso bancario), comprobar que el importe **recibido** cubre el total
   mostrado menos los ajustes de C (y, en EUR, conciliar con M). La fecha de entrega no puede ser futura (el sistema lo impide).
3. Referencia obligatoria por práctica: referencia bancaria + identificador del justificante archivado.
4. Revisión por una segunda persona (cuatro ojos) del libro y del registro de conciliación; la auditoría del sistema
   (`aportes.liquidados`) conserva quién y cuándo.
5. Una liquidación no se modifica ni se anula (por diseño, ni siquiera con acceso directo): cualquier corrección es un ajuste documentado.

## F · Comprobantes fiscales
El vendedor emite al comprador su factura o comprobante fiscal cuando corresponda (P15) y conserva copia; MCP930 solo entrega la
confirmación de orden («no es factura fiscal ni comprobante de pago»). Archivar, por orden, la referencia del comprobante del vendedor.

## 5. Glosario (evita confundir «entregado»)
| Término del sistema | Significado | Término del procedimiento |
|---|---|---|
| Orden «Entregada» | Artículo entregado al comprador | Condición de exigibilidad (P10) |
| Aporte «estimado» | Orden con pago pendiente | Estimado |
| Aporte «confirmado» | Orden pagada (entregada o no) | Devengado |
| Aporte «pendiente de entregar» | Pagado y aún no liquidado (incluye no entregadas) | Pendiente de liquidar (si además está Entregada: exigible) |
| Aporte «entregado» | Incluido en una liquidación (recibido por MCP930) | Liquidado |
| «Ajustes por reembolso» | Negativos por reembolso total tras liquidar | Ajustado (pendiente de compensar, C) |

## RC6 · qué pasa a hacer el sistema y qué sigue fuera
| Procedimiento RC5 | En RC6 |
|---|---|
| E (no liquidar lo no entregado) | Forzado por el backend (DR-45) |
| R (reembolso parcial) | En el sistema (DR-46); la **devolución del dinero** la ejecuta el vendedor y se registra con «Marcar ejecutado» + justificante |
| C (compensación de ajustes) | Automática FIFO al preparar la liquidación del vendedor |
| M (recepción en EUR) | Conciliación en el sistema; el tipo de cambio se introduce a mano (no se consulta ningún servicio) |
| L (justificante) | Obligatorio y privado para confirmar con neto > 0 |
Siguen fuera del sistema: acuerdo firmado con cada vendedor, cobro al comprador, custodia de originales, emisión de comprobantes fiscales
(vendedor), revisión periódica de saldos a favor de vendedores. Guía de uso: `TIENDA-RC6-GUIA-ADMINISTRACION.md`.

## RC8 · Procedimientos que aplican las decisiones del propietario DEC-Q3…DEC-Q7 y DEC-RC8-2 (2026-12-03)
Sustituyen, para la operativa RC8, a los apartados R, C y M anteriores (se conservan como históricos). Son **decisiones de gestión
del propietario**, no dictámenes: su tratamiento contable queda sujeto a DR-10 (`TIENDA-DOSSIER-CONTABLE-DEFINITIVO-ES.md`).
Incompatibilidades y límites del sistema: `TIENDA-CIERRE-DOCUMENTAL-DR10.md`.

**P-MON · Moneda (DEC-Q5).** La tienda opera solo en **DOP**: `tienda_config.moneda = DOP` antes de abrir. No se registran
importes en otra moneda; si el vendedor paga desde otra moneda, se registra el importe **acreditado en DOP** según el extracto.

**P-COB · Registro de cobros (DEC-Q6).**
1. En «Importe recibido» se anota **lo efectivamente acreditado** en la cuenta de MCP930 según el extracto bancario (no lo que dice
   haber enviado el vendedor).
2. El campo «Comisión bancaria» **no se usa** para absorber comisiones. Si el banco cobró una comisión a MCP930, se describe en
   «Observaciones» (importe y concepto) y el importe que falte queda **pendiente**.
3. El vendedor completa la diferencia con otra transferencia. **No** se usa un ajuste «diferencia» para cubrir comisiones bancarias
   salvo decisión expresa y escrita del propietario para un caso concreto (DEC-RC8-2).
4. Quien valida el cobro comprueba el importe contra el extracto y que no se ha anotado ninguna comisión como recibida.

**P-CRE · Créditos a favor del vendedor (DEC-Q4).**
1. Cada mes, una persona con permiso financiero exporta el informe «vendedores» (columna «a favor del vendedor») **y** el informe
   «Ajustes por vendedor» (fecha y saldo de cada crédito vinculado a una operación). Los créditos nacidos de un **exceso** solo
   aparecen en el saldo del informe «vendedores»: su fecha se consulta en la regularización aprobada de la liquidación de origen.
2. Todo crédito con saldo y **90 días o más** se notifica **manualmente** al responsable designado (correo o mensaje, con copia
   archivada).
3. Los créditos no caducan. Se aplican solo con un ajuste «crédito aplicado» propuesto por una persona y aprobado por otra.
4. Archivar la revisión mensual (fecha, responsable, créditos revisados, notificaciones enviadas).

**P-REE · Reembolsos (DEC-Q3).**
1. Por defecto, **reembolso total** de la operación.
2. Un reembolso **parcial** es excepcional: antes de registrarlo, se documenta la justificación (motivo, unidades o importe,
   acuerdo con el comprador y el vendedor) y se obtiene la **revisión previa por escrito de un profesional contable externo** (O-14: sin él, no se autorizan); el motivo registrado en el
   sistema remite a ese documento.

**P-AJU · Ajustes financieros (DEC-RC8-2).** Todo ajuste «diferencia» exige un **acuerdo escrito con el vendedor** (firmado o
aceptado por escrito) **y** evidencia documental, ambos adjuntos como evidencia. Quien aprueba comprueba que el adjunto es ese
acuerdo; si no, rechaza con motivo. Los créditos legítimos derivados de reembolsos o de pagos de más (crédito aplicado, exceso
devuelto o como crédito) **no** son ajustes por diferencia: justificación, evidencia que pida el sistema y dos personas, sin acuerdo
escrito (aclaración del propietario, 2026-12-03).

**P-CUS · Custodia documental (DEC-Q7).** Justificantes solo en el almacenamiento privado del sistema (acceso por permiso, enlaces
de 60 s). Exportaciones solo en una ubicación privada de MCP930 con acceso restringido, sin reenvío, registrando quién las guarda.
Plazos por tipo de documento: **pendientes del dictamen** (dossier §5, Q7); hasta entonces no se elimina nada.

**Acuerdo de colaboración con los vendedores (añadir antes del alta real, acción O-4):** porcentaje(s) de aporte; moneda DOP;
**comisiones bancarias a cargo del vendedor y obligación de que MCP930 reciba el aporte íntegro** (DEC-Q6); créditos a favor sin
caducidad, aplicados por dos personas y comunicados al vendedor (DEC-Q4); reembolsos parciales solo excepcionales (DEC-Q3); ajustes por diferencia solo con acuerdo escrito
(DEC-RC8-2); responsabilidad fiscal del vendedor y emisión de sus comprobantes (P06, P15). La redacción jurídica corresponde al
asesor del propietario.

**P-PER · Asignación de permisos financieros (DEC-O2/O3, DEC-SA; RC8.1).**
1. Solo una superadministradora asigna permisos, desde la web (Roles y permisos), siempre a **otra** persona y con motivo.
2. Cuentas normales: rol con las claves que correspondan o excepción individual. Superadministradoras: solo por excepción individual
   en la sección «Superadministradoras · permisos financieros explícitos» (nunca para una misma).
3. Asignar solo las claves necesarias para la función; nunca preparar y validar a la vez sin otra persona disponible para validar.
4. **Cuentas (O-15, decisión aprobada por el propietario):**
   - una única cuenta personal e intransferible por persona;
   - prohibidas las cuentas compartidas y las secundarias para operaciones financieras;
   - prohibido usar cuentas alternativas para eludir la doble validación;
   - antes de conceder un permiso financiero, quien lo concede **verifica la identidad** de la persona (documento o verificación
     presencial o por videollamada) y anota en el motivo cómo se verificó (sin copiar datos del documento);
   - **revisión mensual** por el propietario: exportar el resumen de permisos financieros (persona, permiso, vía, quién lo concedió,
     alta de la cuenta) y el historial del mes; comprobar que cada cuenta es de una persona distinta y verificada y que nadie aparece
     con dos cuentas; archivar la revisión;
   - ante un incumplimiento **confirmado**: otra superadministradora retira los permisos financieros (con motivo) y, si procede,
     revoca el acceso de la cuenta; queda en el historial.
5. Al terminar una responsabilidad, retirar los permisos (con motivo) **antes** de cualquier cambio de rol o de revocar o restaurar
   el acceso.
6. Los aportes se reciben en la cuenta bancaria de MCP930 en **República Dominicana, en DOP** (DEC-CTA). Los datos de la cuenta
   no se registran en el sistema.

> **Consolidado (2026-12-03, Fase A):** la guía operativa vigente es `TIENDA-LANZAMIENTO-A4-GUIA-FINANCIERA.md` (con plantillas). Los
> procedimientos P-MON…P-PER de arriba se conservan como origen y referencia.
