# Tienda Solidaria · RC7 · Guía operativa y de tesorería

> **Histórico para permisos financieros.** El modelo vigente es RC8-02 + RC8.1: permisos granulares centrales; ser superadministradora no concede ninguno; a una superadministradora solo se le conceden explícitamente y por otra persona; sin plantillas ni solicitudes. Ver `TIENDA-RC81-MATRIZ-PERMISOS-Y-SEGURIDAD.md`.

Para el propietario, los responsables de la tienda y tesorería. Sustituye a `TIENDA-RC6-GUIA-OPERATIVA-PROPIETARIO.md` (se conserva
como histórico). Todo se hace en la web: `admin.html` (Roles y autorizaciones) y `tienda-admin.html` (tienda).

## 1. Reglas que el sistema hace cumplir
- **Las acciones con dinero** (confirmar pagos, reembolsos, preparar y validar liquidaciones, ver justificantes, exportar informes
  financieros) solo las hace quien tiene una **autorización financiera** aprobada por **otra persona**. Ser superadministradora no
  basta y ya no existe la «intervención excepcional con motivo».
- **Quien prepara una liquidación no la valida ni la cierra.** Quien registra un cobro no lo valida. Quien propone una
  regularización no la aprueba. Da igual el rol que tenga.
- **Una liquidación se cierra solo cuando está cubierta:** sin saldo pendiente y sin exceso sin tratar.
- **La tienda está inactiva** hasta que el propietario autorice su apertura (DEC-6).

## 2. Perfiles (plantillas) y responsables
| Plantilla | Para | Autorizaciones financieras que suele necesitar |
|---|---|---|
| 1 Superadministración general | Administración del sitio y configuración | Ninguna |
| 2 Responsable de tienda | Vendedores, artículos, publicación | Ninguna |
| 3 Responsable de pedidos | Pedidos, entregas, atención | Confirmar pagos |
| 4 Tesorería: preparación | Preparar liquidaciones, registrar cobros, proponer regularizaciones | Preparar, Reembolsos, Justificantes |
| 5 Tesorería: validación | Validar y cerrar lo que prepara otra persona | Validar/confirmar, Justificantes, Exportar |
| 6 Auditor / Consultor | Consultar e historial | Justificantes y Exportar (opcional) |

Cómo asignar: Roles → abrir la plantilla → «Crear rol a partir de la plantilla» → ajustar → asignar a la persona. Las plantillas no
se modifican. Una persona puede tener funciones compatibles, pero **tesorería necesita al menos dos personas** (4 y 5 distintas).
Designar a las personas concretas antes del lanzamiento es una acción del propietario (DEC-5).

## 3. Autorizaciones financieras (dos personas)
1. Superadministradora A: Roles → Autorizaciones financieras → correo de la persona, permisos y motivo → «Solicitar».
2. Superadministradora **B** (distinta de A y de la beneficiaria): «Aprobar» o «Rechazar» con motivo.
3. Revocar: cualquier superadministradora (o la propia persona), con motivo. Efecto inmediato, también con la sesión abierta.
4. Revisar cada mes el historial: alertas de **aprobación recíproca** (dos personas que se aprueban mutuamente) y de **aprobadora
   recién nombrada superadministradora**. Requiere al menos **dos superadministradoras activas** (ver decisión de gobernanza G-1).

## 4. Pedidos y avisos a vendedores
- Cada vendedor recibe por correo **solo** los avisos de sus operaciones: pedido nuevo (todavía sin pagar), pago registrado,
  cancelación, reserva vencida, prórroga, reembolso y, de su liquidación, validada, aporte recibido, ajuste y cierre.
- Sin correo del vendedor, el aviso queda «omitido»: avisarle por **WhatsApp** (botón «WhatsApp al vendedor», mensaje sin importes).
- Pestaña **Avisos**: «Aceptada por Brevo» no confirma la entrega (revisar los registros de Brevo, DR-30). «Reintentar» solo para
  fallidos; «Reenviar» crea un aviso nuevo con motivo. Responsable de la revisión diaria: pendiente de designar (DR-43).

## 5. Reembolsos
Como en RC6 (por líneas, unidades, importe o total). Con un cobro o regularización en curso en la liquidación de esa operación no se
admite; si la liquidación aún no tiene cobros, el reembolso la **devuelve para corrección** (hay que descartarla y prepararla de
nuevo). «Marcar ejecutado» es una **declaración** del vendedor: adjunta el justificante; el sistema no verifica transferencias.
Hasta el dictamen (Q3), preferir reembolsos totales.

## 6. Liquidación de aportes (tesorería)
1. **Preparar** (Tesorería-preparación): vendedor → operaciones pagadas y entregadas → «Preparar». Queda «Pendiente de validación».
2. **Validar** (Tesorería-validación, otra persona): revisar operaciones e importes → «Validar» o «Devolver para corrección» con motivo.
3. **Cobros**: por cada pago recibido, «Registrar cobro» (fecha, importe, moneda, tipo de cambio **efectivo** si no es DOP, comisión
   aparte, referencia) y **adjuntar justificante**. Revisar el archivo antes: no se puede borrar. La otra persona lo **valida**.
4. **Diferencias**: si falta dinero y no va a llegar, «Proponer regularización — diferencia» con justificación y evidencia (acuerdo,
   correo…); la aprueba otra persona. Si llegó **de más**: el exceso no es aporte; regularizar como «exceso devuelto al vendedor»
   (con el justificante de la devolución) o «crédito a favor del vendedor» (se descuenta en su próxima liquidación).
5. **Cerrar** (otra persona que quien preparó): solo cuando aparece «lista para cerrar». Cerrada no se modifica.
6. Los saldos, comisiones y diferencias de cambio se ven en la fila de la liquidación y en los informes. El tratamiento contable de
   comisiones y diferencias de cambio sigue pendiente del profesional (DR-10, Q5-Q6).

## 7. Informes y exportaciones
Informes de pedidos, operaciones, líneas, artículos, vendedores, reembolsos, ajustes, liquidaciones (con preparó/validó/cerró),
cobros y regularizaciones. Exportar requiere autorización financiera; las exportaciones **no incluyen teléfonos** de compradores.
Guardarlas solo en ubicaciones privadas de MCP930 (política de conservación pendiente: Q7/B8). No son documentos fiscales.

## 8. Revisión mensual
1. Historial de permisos: alertas, autoaprobaciones intentadas, autorizaciones vigentes frente a la lista aprobada.
2. Liquidaciones abiertas, devueltas y con exceso sin tratar; regularizaciones aprobadas y su evidencia.
3. Avisos fallidos u omitidos y contacto manual pendiente.
4. Créditos a favor de vendedores y su antigüedad (Q4).
