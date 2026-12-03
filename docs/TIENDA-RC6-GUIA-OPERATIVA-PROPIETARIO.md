# Tienda Solidaria · RC6 · Guía operativa del propietario

> **Histórico para permisos financieros.** El modelo vigente es RC8-02 + RC8.1: permisos granulares centrales; ser superadministradora no concede ninguno; a una superadministradora solo se le conceden explícitamente y por otra persona; sin plantillas ni solicitudes. Ver `TIENDA-RC81-MATRIZ-PERMISOS-Y-SEGURIDAD.md`.

Para el propietario y los responsables de la tienda. Complementa la guía de pantallas `TIENDA-RC6-GUIA-ADMINISTRACION.md`
(dónde se pulsa cada cosa); aquí se explica **quién** hace cada tarea, **cuándo** y **qué hay que comprobar**. Todo se hace en la
web de administración (`tienda-admin.html`; permisos en `admin.html` → Roles). Esta guía no crea usuarios ni cambia permisos:
describe cómo hacerlo cuando el propietario lo autorice.

## 1. Principios
- Cada persona trabaja con **su propia cuenta** y con un rol que tenga solo lo que necesita.
- **Quien prepara una liquidación no la confirma** (control organizativo; el sistema lo registra pero no lo impide, ver S-03).
- El superadministrador **no** se asigna roles financieros a sí mismo. Usa la vía excepcional (motivo ≥ 15 caracteres) solo
  cuando no haya nadie más disponible, y lo explica en el motivo.
- Los informes de la tienda **no son documentos fiscales**. MCP930 no emite facturas ni comprobantes (P15).
- Mientras no haya dictamen contable (DR-10): ver las restricciones provisionales de §5 y §7.

## 2. Alta de vendedores y acuerdos
**Rol:** Vendedores. **Cuándo:** antes de publicar sus artículos.
1. Vendedores → Nuevo vendedor. El código (V0001…) es automático.
2. Datos visibles para el comprador: nombre comercial, teléfono para compradores e instrucciones de pago. **Nada privado aquí.**
3. Datos internos: contacto, correo, y el **acuerdo** (referencia del documento firmado, fecha, % de aporte acordado, frecuencia
   de liquidación, condiciones; quién asume las comisiones bancarias cuando se decida, Q6).
4. Guarda una copia del acuerdo firmado fuera del sistema, en la carpeta privada de MCP930.
5. Un vendedor nunca se borra: se **desactiva** con motivo. Sus artículos dejan de venderse y su historial se conserva.

**Comprobar:** el % de cada artículo coincide con el acuerdo; las instrucciones de pago son las del vendedor (no de MCP930).

## 3. Asociación de artículos
**Rol:** Catálogo. Cada artículo debe tener vendedor activo para publicarse. Si aparece «artículos sin vendedor», usar
**Revisar y asignar** (queda auditado). Revisar precio sin ITBIS, tasa de ITBIS (18 % o 0 %), % de aporte e imágenes (1-10, 2:3).

## 4. Pedidos: pago y entrega por vendedor
**Rol:** Operaciones-pedidos. Un pedido con artículos de dos vendedores tiene **dos operaciones** (`MCP-2026-000123-V0001`,
`…-V0002`), independientes.
1. **Aviso al vendedor (manual, obligatorio):** el sistema no avisa al vendedor (S-16). Al entrar un pedido, avisar a cada
   vendedor de su operación (referencia, artículos, contacto del comprador) el mismo día, dentro del plazo de reserva (72 h).
2. **Confirmar pago** de una operación solo cuando el **vendedor** confirme que cobró (el comprador paga directamente al vendedor).
3. **Confirmar entrega** solo cuando el vendedor confirme la entrega al comprador.
4. Si el comprador no paga: dejar que la reserva caduque o **cancelar** esa operación (no afecta a las demás).
5. La correspondencia con el comprador va a `CONTACT_EMAIL`; revisar a diario los envíos en Brevo (§9).

**Comprobar:** el aporte solo es exigible cuando la operación está **pagada y entregada** (el sistema impide liquidar antes).

## 5. Reembolsos
**Rol:** Tesorería-prepara (permiso `refund`).
- **Restricción provisional hasta el dictamen (Q3):** preferir el reembolso **Total** de la operación. Un reembolso parcial solo
  con motivo claro y anotado para revisarlo con el profesional.
- Elegir el tratamiento del inventario: sin devolución / devuelto y repuesto / devuelto defectuoso.
- Si el aporte ya se liquidó, el sistema crea un **crédito a favor del vendedor** que se descuenta solo en su siguiente
  liquidación (FIFO). Revisar los saldos cada mes (informe «vendedores»); escalar créditos de más de 90 días (Q4).
- **Marcar ejecutado** solo con el justificante de que el vendedor devolvió el dinero al comprador (el sistema no lo verifica,
  S-09). En caso de duda, confirmar con el comprador.

## 6. Liquidaciones por vendedor
**Preparar** — Tesorería-prepara (`prepare`): Aportes y reportes → Preparar liquidación → vendedor → operaciones → Preparar.
**Conciliar y confirmar** — Tesorería-confirma (`settle`), **otra persona**:
1. Registrar conciliación con lo realmente recibido: moneda, importe, comisión y, si es EUR/USD, el **tipo de cambio efectivo**
   del justificante bancario (Q5). La comisión siempre en su campo (Q6).
2. **Revisar el archivo antes de subirlo**: los justificantes no se pueden borrar (S-07). Tachar datos que no hagan falta.
3. Adjuntar el justificante (PDF/JPG/PNG/WebP, ≤ 10 MB).
4. Antes de **Confirmar**, mirar la **diferencia** entre lo recibido y el aporte neto. Si no es 0: anular la conciliación y
   corregir, o escribir el motivo en las notas y avisar al propietario (S-12, DEC-3). Confirmada, no se modifica.
5. ¿Error antes de confirmar? Anular la conciliación o Descartar la liquidación (con motivo).

**Restricción provisional (DEC-6, si el propietario la elige):** no confirmar liquidaciones hasta el dictamen sobre Q1.

## 7. Conciliación DOP/EUR
El aporte se fija en **DOP** y no cambia con el tipo de cambio. La conciliación guarda lo recibido, la comisión, el tipo y el
equivalente en DOP (`importe × tipo`, a 2 decimales) y muestra la diferencia de cambio aparte. No contabilizar la diferencia de
cambio hasta el dictamen (Q5). Ejemplo: 1,60 EUR × 62,50 = 100,00 DOP frente a un neto de 100,00 → diferencia 0,00.

## 8. Permisos: matriz recomendada por rol
Se crean en `admin.html` → Roles (DR-40: solo desde la web). Claves según `assets/js/roles-admin.js`.

| Permiso | Catálogo | Vendedores | Operaciones-pedidos | Tesorería-prepara | Tesorería-confirma | Consulta/Auditoría | Superadmin |
|---|---|---|---|---|---|---|---|
| `store_articles.view` | ✓ | ✓ | ✓ | | | ✓ | (todo) |
| `store_articles.create` / `edit` / `publish` | ✓ | | | | | | |
| `store_articles.delete` | responsable del catálogo | | | | | | |
| `store_vendors.view` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | |
| `store_vendors.manage` | | ✓ | | | | | |
| `store_orders.view` | | | ✓ | ✓ | ✓ | ✓ | |
| `store_orders.status` / `confirm_payment` / `deliver` / `cancel` | | | ✓ | | | | |
| `store_finance.view` / `contributions` / `adjust` | | | | ✓ | ✓ | ✓ | |
| `store_finance.refund` | | | | ✓ | | | excepcional |
| `store_finance.prepare` | | | | ✓ | | | excepcional |
| `store_finance.settle` | | | | | ✓ | | excepcional |
| `store_finance.receipts` | | | | ✓ | ✓ | ✓ | |
| `store_finance.export` | | | | | ✓ | ✓ | |
| `store_settings.recipients` / `params` | | | | | | | ✓ (solo superadmin) |

Reglas: mínimo **dos personas** distintas en tesorería (prepara ≠ confirma); nadie acumula Tesorería-prepara y Tesorería-confirma;
el superadministrador **sin** roles financieros (vía excepcional auditada); cada mes, captura de las asignaciones de roles
(el sistema no guarda su historial, S-02).

## 9. Revisión manual de Brevo
Según `TIENDA-BREVO-PROCEDIMIENTO-OPERATIVO.md`: revisión **diaria** de los envíos (aceptado / entregado / rebotado), contacto
manual si un correo no llega, reintento desde el detalle de la orden. Requiere **designar un responsable** (DR-43, pendiente) y
**revocar la clave «MCP930 Staging»** en el panel de Brevo (C1, pendiente). Ninguna clave se escribe en documentos ni mensajes.

## 10. Revisión mensual (control)
1. Auditoría: acciones `acceso_excepcional` (¿motivo válido?) y liquidaciones con `misma_persona_que_preparo`.
2. Liquidaciones confirmadas con diferencia ≠ 0.
3. Saldos a favor de vendedores y su antigüedad.
4. Asignaciones de roles financieros frente a la lista aprobada.
5. Exportaciones realizadas (quién, cuándo) frente a la política de conservación (Q7).

## 11. Checklist operativo
- [ ] Dictamen DR-10 (Q1, Q2) archivado; restricciones provisionales Q3-Q7 aceptadas
- [ ] Decisiones DEC-1-DEC-7 por escrito (`TIENDA-RC6-ACEPTACION-FINAL.md` §9)
- [ ] Roles creados y asignados (§8) con al menos dos personas de tesorería
- [ ] Vendedores dados de alta con acuerdo archivado; artículos asignados y revisados
- [ ] Responsable de Brevo designado; clave de Staging revocada
- [ ] Política de conservación y exportaciones comunicada
- [ ] UAT ejecutado y firmado
- [ ] Revisión mensual en el calendario
