# A4 · Guía financiera operativa de la Tienda Solidaria (con plantillas)

Guía **única y vigente** para el día a día financiero con RC8.1. Consolida los procedimientos P-MON, P-COB, P-CRE, P-REE, P-AJU, P-CUS
y P-PER (`TIENDA-PROCEDIMIENTOS-FINANCIEROS-EXTERNOS.md` §RC8, que queda como origen). Son **decisiones de gestión del propietario**,
no dictámenes: su tratamiento contable depende de DR-10. Permisos y personas: `TIENDA-LANZAMIENTO-A3-RESPONSABLES-FINANCIEROS.md`.

**Reglas que no cambian nunca**
- Moneda única **DOP**.
- Los aportes llegan a la cuenta de MCP930 en **República Dominicana**.
- Las comisiones bancarias las paga el **vendedor**.
- **Dos personas distintas** en cada paso financiero.
- Cada justificante se adjunta en el sistema, y cada documento externo se guarda en custodia privada.

## 1. Verificación de transferencias (antes de registrar un cobro)
1. Consultar el **extracto bancario** de la cuenta de MCP930 (no el comprobante que envía el vendedor).
2. Identificar la transferencia: fecha, ordenante (debe ser el vendedor o quien él indique por escrito), referencia e **importe
   acreditado**.
3. Si el importe acreditado es menor que el enviado (comisión cobrada a MCP930), anotar la diferencia: la completa el vendedor.

**Plantilla V · Verificación de transferencia**

| Campo | Valor |
|---|---|
| Liquidación (LIQ-…) / vendedor | |
| Fecha de acreditación (extracto) | |
| Ordenante | |
| Referencia bancaria | |
| Importe enviado según el vendedor (RD$) | |
| **Importe acreditado según el extracto (RD$)** | |
| Diferencia por comisión (RD$) | |
| Verificado por / fecha | |

## 2. Registro del cobro (importe realmente acreditado)
1. Finanzas → liquidación → «Registrar cobro», con el **importe acreditado**, la referencia y la fecha.
2. **No** usar el campo «Comisión bancaria» para absorber comisiones. Si hubo comisión, describirla en «Observaciones» (importe y
   concepto). Lo que falte queda **pendiente**.
3. Adjuntar el justificante (extracto o comprobante bancario).
4. **Otra persona** valida el cobro, comprobándolo contra el extracto.
5. Si falta un importe por comisión, pedir al vendedor que lo complete, y no cubrirlo con un ajuste salvo decisión escrita del
   propietario.

## 3. Liquidaciones y doble validación
1. **Preparar:** Finanzas → «Preparar liquidación» del vendedor (operaciones pagadas y entregadas). Esperado = aporte; no hay
   compensaciones automáticas.
2. **Validar:** otra persona comprueba las operaciones y el importe. Si no son correctos, la **devuelve** con motivo, y quien la
   preparó la corrige y la reenvía.
3. **Cobrar:** pasos de los §1-§2. Se admiten cobros parciales; la liquidación queda «parcialmente conciliada» hasta completarse.
4. **Créditos y ajustes:** si procede, se aplican según §4 o §6, siempre con dos personas.
5. **Cerrar:** otra persona distinta de quien preparó cierra la liquidación, con pendiente 0 y exceso tratado.
6. **Cambios:** si hay un reembolso u otro cambio material después de validar, la liquidación se invalida sola («devuelta») y se
   prepara de nuevo.

**Plantilla L · Control de liquidación**

| Liquidación | Vendedor | Preparó / fecha | Validó (otra persona) / fecha | Esperado | Cobros validados | Ajustes autorizados | Pendiente | Exceso tratado | Cerró (otra persona) / fecha |
|---|---|---|---|---|---|---|---|---|---|
| | | | | | | | | | |

## 4. Revisión mensual de créditos a favor del vendedor
**Responsables (O-12):** las dos superadministradoras, de forma **compartida**. Cada mes una prepara la revisión y la otra la
**verifica** (cumplimiento: todos los créditos con saldo están listados, los de 90 días o más están avisados y las decisiones están
anotadas). Las dos firman la plantilla C. Sin caducidad automática ni procesos programados.

1. Cada mes, exportar el informe **«vendedores»** (columna «a favor del vendedor») **y** el informe **«Ajustes por vendedor»** (fecha
   y saldo de cada crédito vinculado a una operación). Los créditos nacidos de un **exceso** solo aparecen en el saldo del primero: su
   fecha está en el ajuste aprobado de la liquidación de origen.
2. Anotar cada crédito con saldo y su antigüedad.
3. Los créditos **no caducan**. Son créditos legítimos, nacidos de un reembolso o de un pago de más, **no** ajustes por
   diferencia. Se aplican solo con un ajuste «crédito aplicado» que propone una persona y aprueba otra, con justificación y
   comunicación al vendedor. No requieren el acuerdo escrito del §6.

**Plantilla C · Revisión mensual de créditos**

| Mes | Vendedor | Origen (reembolso / exceso; liquidación) | Fecha de origen | Saldo (RD$) | Días | ≥ 90 días → notificado (§5) | Decisión (aplicar / devolver / esperar) | Revisado por |
|---|---|---|---|---|---|---|---|---|
| | | | | | | ☐ | | |

## 5. Notificación manual a los 90 días
Cuando un crédito alcance **90 días** sin aplicarse, una de las dos superadministradoras responsables lo comunica **manualmente**
al propietario (O-12) para decidir si se aplica, se devuelve o se espera, y se archiva el aviso (plantilla N).

**Plantilla N · Aviso de crédito con 90 días**
> Asunto: Crédito a favor del vendedor `[código]` con `[días]` días sin aplicar
> Crédito de RD$ `[importe]` a favor de `[vendedor]`, nacido el `[fecha]` por `[reembolso de la operación … / exceso en la
> liquidación …]`. Sigue sin aplicarse. Propuesta: `[aplicar en la próxima liquidación / devolver / esperar hasta …]`. Revisión
> mensual de `[mes]`, preparada por `[nombre]`.

## 6. Ajustes financieros
1. **Ajuste por diferencia** (DEC-RC8-2): exige un **acuerdo escrito con el vendedor** (firmado o aceptado por escrito) **y** la
   evidencia documental. Ambos se adjuntan.
2. Una persona propone el ajuste con una justificación de al menos 15 caracteres; **otra** lo aprueba tras comprobar que el adjunto
   es ese acuerdo. Si no lo es, lo rechaza con motivo.
3. **Créditos legítimos, distintos de las diferencias:**
   - *crédito aplicado* (§4): justificación y dos personas;
   - *exceso devuelto* o *exceso como crédito*: justificación, la evidencia del pago recibido que pide el sistema y dos personas.
   Ninguno requiere el acuerdo escrito del punto 1. Se comunican al vendedor.
4. No se usa un ajuste para cubrir comisiones bancarias (§2.5).

**Plantilla J · Acuerdo escrito de ajuste por diferencia**
> MCP930 y `[vendedor]` acuerdan dar por regularizada en la liquidación `[LIQ-…]` una diferencia de RD$ `[importe]` entre el aporte
> esperado y lo recibido, por el motivo siguiente: `[motivo]`. Evidencia adjunta:
> `[documento]`. Fecha: `[●]`. Firmas: MCP930 `[●]` · Vendedor `[●]`.

## 7. Reembolsos
1. **Por defecto, reembolso total** de la operación (web o app). El vendedor reembolsa al comprador, y MCP930 registra el reembolso y
   después declara su ejecución con referencia y justificante. La ejecución es declarada, no verificada por el sistema (REE-1).
2. **Reembolso parcial: solo excepcional**, solo desde la web y con **revisión previa por escrito de un profesional contable externo**
   (plantilla R). **Hoy no se autoriza ninguno** (O-14): MCP930 aún no dispone de ese profesional. El sistema lo permite técnicamente,
   así que la restricción es administrativa. Las pruebas sintéticas del UAT sí están autorizadas. El motivo registrado remite a la
   revisión.
3. Si el aporte de esa operación ya se había entregado, nace un **crédito a favor del vendedor** (§4).

**Plantilla R · Solicitud de reembolso parcial excepcional**

| Campo | Valor |
|---|---|
| Pedido / operación | |
| Motivo y acuerdo con el comprador y el vendedor | |
| Líneas, unidades o importe a reembolsar | |
| ¿Vuelven artículos al inventario? | |
| Revisión previa del profesional contable **externo**: nombre, fecha, conformidad (sin ella no se registra) | |
| Registrado en el sistema por / fecha | |

## 8. Conservación y custodia documental
- **Justificantes:** solo en el almacenamiento privado del sistema; acceso con permiso y enlaces de 60 s; no se pueden borrar desde la
  aplicación.
- **Exportaciones y documentos externos** (acuerdos, extractos, revisiones, avisos): solo en una ubicación privada de MCP930 con acceso
  restringido, sin reenvío. Anotar quién los guarda.
- **Plazos por tipo de documento:** pendientes del dictamen (dossier Q7). Hasta entonces **no se elimina nada**.

**Plantilla K · Registro de custodia**

| Documento | Tipo | Fecha | Ubicación privada | Responsable de custodia | Plazo (cuando se fije) |
|---|---|---|---|---|---|
| | | | | | |

## 9. Calendario
| Frecuencia | Tarea | Plantilla |
|---|---|---|
| Cada cobro | Verificar el extracto y registrar el importe acreditado | V |
| Cada liquidación | Preparar → validar → cobrar → cerrar (dos personas) | L |
| Mensual | Revisión de créditos y avisos a 90 días | C, N |
| Mensual | Revisión de cuentas y permisos financieros (O-15) | A3 §6 |
| Cuando ocurra | Ajuste por diferencia con acuerdo escrito / reembolso parcial excepcional | J, R |
| Siempre | Custodia de documentos | K |
