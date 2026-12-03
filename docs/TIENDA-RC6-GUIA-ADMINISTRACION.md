# Tienda Solidaria · Guía breve de administración (vendedores, operaciones y liquidaciones)

Para el equipo de la tienda y tesorería. Todo se hace en **tienda-admin.html** (web). La app móvil sirve para consultar pedidos y
marcar pagos y entregas, pero los reembolsos, las liquidaciones y los informes se hacen en la web.

## 1. Antes de empezar
- Pide a la persona que gestiona los permisos que te asigne el rol adecuado. Para tesorería hacen falta: «Registrar reembolsos»,
  «Preparar liquidaciones», «Confirmar liquidaciones y registrar conciliaciones», «Consultar justificantes», «Consultar ajustes y saldos
  de vendedores» y «Exportar reportes»; para dar de alta vendedores, «Administrar vendedores».
- Si eres superadministradora y no tienes esos permisos, el sistema te pedirá un **motivo** (mínimo 15 caracteres) cada vez. Queda
  registrado. Úsalo solo en casos excepcionales.

## 2. Vendedores
1. Pestaña **Vendedores** → **Nuevo vendedor**. El código (V0001…) se asigna solo.
2. Lo que ve el comprador: nombre comercial, teléfono para compradores e instrucciones de pago. No pongas ahí datos privados.
3. Un vendedor no se borra: se **desactiva** con un motivo. Sus artículos dejan de venderse; su historial se conserva.

## 3. Artículos
Cada artículo necesita un **vendedor** para poder publicarse. Si ves el aviso «artículos sin vendedor», usa **Revisar y asignar**.

## 4. Pedidos con varios vendedores
Un pedido puede incluir artículos de varios vendedores. Cada vendedor es una **operación** independiente (referencia
`MCP-2026-000123-V0001`): cada una se paga, se entrega y se cancela por separado desde **Órdenes → Ver detalle**.
El comprador recibe en su orden, por vendedor, el importe y las instrucciones de pago. **Nunca** ve el aporte.

## 5. Aporte y liquidación
- El aporte solo es **exigible** cuando la operación está **pagada y entregada**. Antes no se puede liquidar.
- **Aportes y reportes** → «Preparar liquidación por vendedor» → elige el vendedor → marca las operaciones → **Preparar**.
  Si el vendedor tiene créditos a su favor (por reembolsos de aportes ya liquidados), se descuentan solos, del más antiguo al más reciente.
- En la liquidación preparada: **Registrar conciliación** con lo que se recibió. Si llegó en euros (o dólares), indica el importe,
  la comisión y el **tipo de cambio** (pesos por 1 euro). El aporte en pesos no cambia por el tipo de cambio.
- **Adjuntar justificante** (PDF, JPG, PNG o WebP, hasta 10 MB). Es privado y no se puede borrar.
- **Confirmar**. Sin conciliación y justificante (si el neto es mayor que 0) no se puede confirmar. Una vez confirmada, no se modifica.
- ¿Te equivocaste antes de confirmar? **Anular** la conciliación o **Descartar** la liquidación (con motivo).

## 6. Reembolsos
**Órdenes → Ver detalle → Reembolsar** en la operación del vendedor:
- Por **líneas**: unidades o importe por artículo; o **Total** de lo pendiente.
- Indica qué pasa con el inventario: sin devolución, devuelto y repuesto, o devuelto defectuoso.
- Si el aporte de esa operación **ya se liquidó**, el sistema crea un crédito a favor del vendedor que se compensa en su siguiente
  liquidación. Cuando el vendedor devuelva el dinero al comprador: **Marcar ejecutado** y adjunta el justificante.

## 7. Informes
**Aportes y reportes** → «Informe»: pedidos, operaciones, líneas, artículos, vendedores (saldos), reembolsos, ajustes, liquidaciones y
conciliaciones. **Exportar Excel** o **PDF** (cada exportación queda registrada). Estos informes **no son documentos fiscales**.
