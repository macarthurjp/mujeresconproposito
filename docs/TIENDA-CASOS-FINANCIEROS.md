# Tienda Solidaria · Casos financieros calculados por el sistema (DOP)

**Estado: PENDIENTE DE VALIDACIÓN CONTABLE EXTERNA (DR-10).** Datos 100 % sintéticos. Ningún importe fue escrito a mano:
cada fila es la salida real de las funciones de la base de datos, comparada con un cálculo independiente.

| Elemento | Valor |
|---|---|
| Entorno | Staging Docker local `mcp930-tienda-staging-local` (API 55321, DB 55322), código RC1; re-ejecutado sobre RC4 `910f324` y sobre RC5 `2608169` en la instancia desechable (20/20, fórmulas y migraciones sin cambios) |
| Script | `supabase/tests/store/casos_financieros.py` (reproducible; todo en UNA transacción con ROLLBACK, no deja datos) |
| Funciones ejercitadas | `tienda_crear_orden`, `tienda_confirmar_pago`, `tienda_cancelar_orden`, `tienda_reembolsar_orden`, `tienda_liquidar`, `tienda_entregar_orden`, `tienda_expirar_reservas`, `tienda_dashboard`, `tienda_reporte` |
| Cálculo independiente | Python `Decimal`, redondeo por línea a 2 decimales, mitad lejos de cero (equivale a `round(numeric)` de PostgreSQL con importes positivos) |
| Fecha | 2026-12-02 |
| Comando | `DB_URL=postgresql://postgres:postgres@127.0.0.1:55322/postgres python3 supabase/tests/store/casos_financieros.py --salida <archivo>` |

## Artículos sintéticos usados
Precio sin ITBIS (regla aprobada). Descuento, ITBIS y aporte en %.

| Art. | Precio | Desc. % | ITBIS % | Aporte % | | Art. | Precio | Desc. % | ITBIS % | Aporte % |
|---|---:|---:|---:|---:|---|---|---:|---:|---:|---:|
| A1 | 1000.00 | 0 | 18 | 20 | | A7 | 0.05 | 0 | 18 | 10 |
| A2 | 1000.00 | 10 | 18 | 20 | | A8 (3 variantes) | 0.35 | 0 | 18 | 10 |
| A3 | 333.33 | 0 | 18 | 15 | | A9 | 750.00 | 100 | 18 | 20 |
| A4 | 850.00 | 0 | 0 | 20 | | A10 | 99999.99 | 0 | 18 | 20 |
| A5 | 500.00 | 0 | 18 | 100 | | A11 | 199.99 | 15 | 18 | 12.5 |
| A6 | 1250.00 | 5 | 18 | 1 | | A12 | 2400.00 | 25 | 16 | 30 |

## Resultados (salida del sistema, importes en DOP)
Columnas «Subtotal … Aporte» = valores guardados en la orden. «Tipo de aporte» = clasificación del reporte exportable.
En órdenes canceladas/expiradas/reembolsadas el aporte queda guardado en la fila como histórico, pero **no cuenta** (tipo «sin aporte», importe 0 en el reporte).

| Caso | Descripción | Líneas | Subtotal | Descuento | Venta neta | ITBIS | Total | Aporte | Estado/pago | Tipo de aporte (reporte) | Ajuste | Verificación |
|---|---|---|---:|---:|---:|---:|---:|---:|---|---|---:|---|
| C01 | Venta simple, sin descuento, ITBIS 18 %, aporte 20 % | 1×A1 | 1000.00 | 0.00 | 1000.00 | 180.00 | 1180.00 | 200.00 | recibida/pendiente | estimado | — | OK |
| C02 | Descuento 10 % sobre el precio | 1×A2 | 1000.00 | 100.00 | 900.00 | 162.00 | 1062.00 | 180.00 | recibida/pendiente | estimado | — | OK |
| C03 | Cantidad 3 con precio periódico (333,33) y aporte 15 % | 3×A3 | 999.99 | 0.00 | 999.99 | 180.00 | 1179.99 | 150.00 | recibida/pendiente | estimado | — | OK |
| C04 | Artículo exento (ITBIS 0 %) | 2×A4 | 1700.00 | 0.00 | 1700.00 | 0.00 | 1700.00 | 340.00 | recibida/pendiente | estimado | — | OK |
| C05 | Aporte del 100 % de la venta neta | 1×A5 | 500.00 | 0.00 | 500.00 | 90.00 | 590.00 | 500.00 | recibida/pendiente | estimado | — | OK |
| C06 | Aporte mínimo 1 % con descuento 5 % | 4×A6 | 5000.00 | 250.00 | 4750.00 | 855.00 | 5605.00 | 47.50 | recibida/pendiente | estimado | — | OK |
| C07 | Redondeo en la mitad: ITBIS 0,009 → 0,01 y aporte 0,005 → 0,01 | 1×A7 | 0.05 | 0.00 | 0.05 | 0.01 | 0.06 | 0.01 | recibida/pendiente | estimado | — | OK |
| C08 | Redondeo POR LÍNEA: 3 líneas de 0,35 (aporte 0,035 → 0,04 c/u = 0,12; por orden sería 0,11) | 1×A8 + 1×A8b + 1×A8c | 1.05 | 0.00 | 1.05 | 0.18 | 1.23 | 0.12 | recibida/pendiente | estimado | — | OK |
| C09 | Descuento 100 % (regalo): neta, ITBIS y aporte 0 | 1×A9 | 750.00 | 750.00 | 0.00 | 0.00 | 0.00 | 0.00 | recibida/pendiente | estimado | — | OK |
| C10 | Importe alto: 99 999,99 × 50 | 50×A10 | 4999999.50 | 0.00 | 4999999.50 | 899999.91 | 5899999.41 | 999999.90 | recibida/pendiente | estimado | — | OK |
| C11 | Descuento 15 %, aporte 12,5 %, cantidad 7 (redondeos intermedios) | 7×A11 | 1399.93 | 209.99 | 1189.94 | 214.19 | 1404.13 | 148.74 | recibida/pendiente | estimado | — | OK |
| C12 | Orden mixta: 3 artículos con porcentajes distintos (ITBIS 18 % y 16 %) | 1×A1 + 1×A4 + 2×A12 | 6650.00 | 1200.00 | 5450.00 | 756.00 | 6206.00 | 1450.00 | recibida/pendiente | estimado | — | OK |
| C13 | Misma variante enviada dos veces en el carrito: se suma en una línea | 1×A3 + 2×A3 | 999.99 | 0.00 | 999.99 | 180.00 | 1179.99 | 150.00 | recibida/pendiente | estimado | — | OK |
| C14 | Pago confirmado: aporte confirmado y pendiente de entregar | 2×A1 | 2000.00 | 0.00 | 2000.00 | 360.00 | 2360.00 | 400.00 | recibida/pagado | confirmado | — | OK |
| C15 | Pago confirmado y aporte liquidado (entregado) | 3×A2 | 3000.00 | 300.00 | 2700.00 | 486.00 | 3186.00 | 540.00 | recibida/pagado | entregado | — | OK |
| C16 | Orden cancelada con pago pendiente: sin aporte | 1×A1 | 1000.00 | 0.00 | 1000.00 | 180.00 | 1180.00 | 200.00 | cancelada/pendiente | sin aporte | — | OK |
| C17 | Reembolso ANTES de liquidar: aporte anulado, sin ajuste | 2×A6 | 2500.00 | 125.00 | 2375.00 | 427.50 | 2802.50 | 23.75 | cancelada/reembolsado | sin aporte | — | OK |
| C18 | Reembolso DESPUÉS de liquidar: ajuste negativo visible | 1×A12 | 2400.00 | 600.00 | 1800.00 | 288.00 | 2088.00 | 540.00 | cancelada/reembolsado | sin aporte | -540.00 | OK |
| C19 | Reserva vencida (expirada): no suma ventas ni aporte estimado | 2×A5 | 1000.00 | 0.00 | 1000.00 | 180.00 | 1180.00 | 1000.00 | expirada/pendiente | sin aporte | — | OK |
| C20 | Pagada y entregada al comprador (estado entregada) sin liquidar | 2×A11 | 399.98 | 60.00 | 339.98 | 61.20 | 401.18 | 42.50 | entregada/pagado | confirmado | — | OK |

Totales del panel (dashboard) calculados por el sistema frente al cálculo independiente:

| Indicador | Sistema (DOP) | Cálculo independiente (DOP) | Coincide |
|---|---:|---:|---|
| Ventas con pago pendiente | 5920107.81 | 5920107.81 | sí |
| Ventas pagadas | 5947.18 | 5947.18 | sí |
| Descuentos (sin canceladas/expiradas) | 2869.99 | 2869.99 | sí |
| ITBIS (sin canceladas/expiradas) | 903524.49 | 903524.49 | sí |
| Aporte estimado | 1003166.27 | 1003166.27 | sí |
| Aporte confirmado | 982.50 | 982.50 | sí |
| Aporte pendiente de entregar | 442.50 | 442.50 | sí |
| Aporte entregado | 1080.00 | 1080.00 | sí |
| Ajustes por reembolso | -540.00 | -540.00 | sí |

Resultado: **20 casos, 0 discrepancias.**

## Cómo leer los casos clave
- **C07/C08 (redondeo):** el sistema redondea **cada línea** y suma las líneas ya redondeadas. En C08 el aporte es 0,12 (3 × 0,04);
  redondeando sobre el total de la orden sería 0,11. Diferencia máxima teórica: 0,005 DOP por línea. Pregunta P-01 del cuestionario.
- **C09:** un descuento del 100 % produce una orden de total 0 (permitida). Pregunta P-09.
- **C15/C18 (liquidación):** «Aporte entregado» (1 080,00) incluye C18 aunque luego se reembolsó; el reembolso aparece como **ajuste −540,00**.
  Lo realmente entregado neto es 1 080,00 − 540,00 = 540,00. La liquidación original nunca se reescribe. Pregunta P-05.
- **C16/C17/C19:** cancelada, reembolsada antes de liquidar y expirada: no suman ventas, descuentos, ITBIS ni aporte.
- **C20:** «entregada» al comprador no significa aporte entregado a la comunidad: su aporte sigue «confirmado» (pendiente de liquidar).

## Límites
- Prueba del cálculo y de la clasificación, no una opinión contable o fiscal.
- No hay facturación fiscal (NCF / e-CF): los PDF indican que no son factura.
- Los filtros de fecha del panel usan la **fecha de creación** de la orden (no la del pago) y el total de ajustes **no** se filtra por fecha (P-06, P-07).

## Validación P01-P17 sobre RC5 (2026-12-03)
| Elemento | Valor |
|---|---|
| Código | RC5 `260816978aae1f0f436e3e668f5e43e2145cf03b` (sin cambios funcionales) |
| Entorno | Instancia Docker **desechable** `mcp930-regresion-rc4` (baseline real + 7 migraciones), publicada solo en 127.0.0.1 (`staging_local.sh`); Staging no se usó |
| Datos | Sintéticos; cada script en UNA transacción con ROLLBACK (comprobado después: 0 órdenes sintéticas en la base) |
| Scripts | `casos_financieros.py` (C01-C20, sin cambios) y **nuevo** `casos_decisiones_rc5.py` (solo pruebas) |
| Resultado | C01-C20: **20/20** y panel **9/9**, idénticos a la tabla anterior · decisiones: **39/39**, 0 discrepancias |
| Comando | `DB_URL=postgresql://postgres:postgres@127.0.0.1:56322/postgres python3 supabase/tests/store/casos_decisiones_rc5.py --salida <archivo>` |
| Primera ejecución | 38/39: el fallo (D07) era del **modelo independiente**, que no agrupaba la misma variante repetida (F7); corregido el modelo, no el sistema |

**Alcance de las pruebas (por qué no se repiten las 723):** no hay cambio funcional desde RC5 (mismo SHA de código; migraciones, Edge,
web y app idénticas). La regresión integral de RC5 (19/19, 723) sigue vigente. Se ejecutan solo las pruebas que aportan evidencia nueva
para P01-P17: cálculo (20 + 8 órdenes), exigibilidad, reembolsos, liquidaciones, permisos por RPC y por escritura directa, y estructura.

Artículos: B1 1000,00 / 0 % / ITBIS 18 % / aporte 20 % · B2 500,00 / 10 % / **exento** / 15 % · B3 0,15 / 10 % / 18 % / 10 % (límites) ·
B4 249,99 / 33 % / **16 %** / 12,5 % · B5 0,25 / 0 % / 18 % / 10 %.
Usuarios: super admin; «solo ver finanzas» (`store_finance.view`); «órdenes» (ver, confirmar pago, estado, entregar; sin finanzas); anónimo.

| ID | Decisión | Comprobación | Resultado real del sistema | Verificación |
|---|---|---|---|---|
| D01 | P07 P13 P14 | Importes 1×B1 (Decimal independiente) | sub 1000.00 · desc 0.00 · neta 1000.00 · ITBIS 180.00 · total 1180.00 · aporte 200.00 · DOP | OK |
| D02 | P07 P13 P14 | Importes 2×B2 (Decimal independiente) | sub 1000.00 · desc 100.00 · neta 900.00 · ITBIS 0.00 · total 900.00 · aporte 135.00 · DOP | OK |
| D03 | P07 P13 P14 | Importes 1×B1 (Decimal independiente) | sub 1000.00 · desc 0.00 · neta 1000.00 · ITBIS 180.00 · total 1180.00 · aporte 200.00 · DOP | OK |
| D04 | P07 P13 P14 | Importes 3×B4 (Decimal independiente) | sub 749.97 · desc 247.49 · neta 502.48 · ITBIS 80.40 · total 582.88 · aporte 62.81 · DOP | OK |
| D05 | P07 P13 P14 | Importes 2×B1 (Decimal independiente) | sub 2000.00 · desc 0.00 · neta 2000.00 · ITBIS 360.00 · total 2360.00 · aporte 400.00 · DOP | OK |
| D06 | P07 P13 P14 | Importes 1×B3 + 1×B2 + 1×B1 + 1×B4 (Decimal independiente) | sub 1750.14 · desc 132.52 · neta 1617.62 · ITBIS 206.82 · total 1824.44 · aporte 288.45 · DOP | OK |
| D07 | P07 P13 P14 | Importes 1×B5 + 1×B5 (Decimal independiente) | sub 0.50 · desc 0.00 · neta 0.50 · ITBIS 0.09 · total 0.59 · aporte 0.05 · DOP | OK |
| D08 | P07 P13 P14 | Importes 1×B1 (Decimal independiente) | sub 1000.00 · desc 0.00 · neta 1000.00 · ITBIS 180.00 · total 1180.00 · aporte 200.00 · DOP | OK |
| D07b | P14 | Misma variante dos veces → una línea; aporte 10 % de 0,50 = 0,05 (dos líneas de 0,25 darían 0,06) | líneas 1 · aporte 0.05 | OK |
| P10-a | P10 | Orden pagada y NO entregada (D01) figura como aporte pendiente de entregar | pendientes listadas: 7 (D01-D07) · D01 al liquidar: recibida/pagado | OK |
| P10-b | P10 | BRECHA: la liquidación de D01 sin entrega es ACEPTADA por el sistema | LIQ-D01-sin-entregar importe 200.00 | OK |
| P12-a | P12 | Reembolso total ANTES de liquidar (D03): sin ajuste; queda cancelada/reembolsado | cancelada/reembolsado · ajuste — | OK |
| X01 | P12 | Liquidar una orden reembolsada → rechazado | P0001 Alguna venta no es liquidable: debe estar pagada, no reembolsada y no incluida en otra liquidación. | OK |
| X02 | P12 | Reembolso total DESPUÉS de liquidar de una orden entregada (D04 estaba «entregada») | SIN ERROR → cancelada/reembolsado | OK |
| P12-b | P12 | Ajuste = −aporte liquidado, vinculado a la liquidación; la liquidación original NO se reescribe | ajuste -62.81 (LIQ-D04) · LIQ-D04 62.81 | OK |
| X03 | P12 | Segundo reembolso de la misma orden → rechazado (sin ajuste duplicado) | P0001 Solo se reembolsan órdenes pagadas. · ajustes D04: 1 | OK |
| P12-c | P12 | BRECHA: la liquidación siguiente (D05) NO descuenta el ajuste a favor del vendedor | LIQ-D05 400.00 = aporte D05 400.00 (ajuste pendiente -62.81 no aplicado) | OK |
| X07 | P12 | Reembolso PARCIAL → no existe (la firma solo admite orden completa) | 42883 function public.tienda_reembolsar_orden(uuid, numeric) does not exist | OK |
| X04 | P17 | liquidar dos veces la misma orden (D02) → rechazado | P0001 Alguna venta no es liquidable: debe estar pagada, no reembolsada y no incluida en otra liq | OK |
| X05 | P17 | liquidar con fecha futura (D06) → rechazado | P0001 La fecha de entrega no es válida. | OK |
| X06 | P10 | liquidar orden con pago pendiente (D08) → rechazado | P0001 Alguna venta no es liquidable: debe estar pagada, no reembolsada y no incluida en otra liq | OK |
| X10 | P17 | liquidar sin store_finance.settle (rol solo ver finanzas) → denegado | 42501 No tienes permiso para esta acción. | OK |
| X11 | P17 | liquidar con permisos de órdenes pero sin finanzas → denegado | 42501 No tienes permiso para esta acción. | OK |
| X12 | P17 | liquidar como anónimo → denegado | 42501 permission denied for function tienda_liquidar | OK |
| X13 | P17 | INSERT directo en tienda_liquidaciones (rol finanzas) → denegado | 42501 permission denied for table tienda_liquidaciones | OK |
| X14 | P17 | UPDATE directo del importe liquidado (super admin) → denegado | 42501 permission denied for table tienda_liquidaciones | OK |
| X15 | P17 | DELETE directo de una liquidación (super admin) = anular → denegado | 42501 permission denied for table tienda_liquidaciones | OK |
| X16 | P17 | DELETE directo de un ajuste (super admin) → denegado | 42501 permission denied for table tienda_ajustes | OK |
| X17 | P17 | INSERT directo de un ajuste (super admin) → denegado | 42501 permission denied for table tienda_ajustes | OK |
| X18 | P17 | UPDATE directo del aporte de una orden (super admin) → denegado | 42501 permission denied for table tienda_ordenes | OK |
| X19 | P17 | reembolsar sin permiso cancel (rol órdenes) → denegado | 42501 No tienes permiso para esta acción. | OK |
| X20 | P17 | auditoría: escribir tienda_auditar directamente (super admin) → denegado | 42501 permission denied for function tienda_auditar | OK |
| AUD | P12 P17 | Auditoría: liquidaciones, reembolsos, pagos y entregas registrados (usuario + detalle) | {"aportes.liquidados": 4, "orden.entregada": 3, "orden.pago_confirmado": 8, "orden.reembolsada": 2} | OK |
| DASH | P10 P12 | Panel: entregado incluye D01 (no entregada); ajustes = −aporte D04; no existe estado «exigible» | entregado 797.81 · pendiente 288.50 · ajustes -62.81 · claves ['ajustes_por_reembolso', 'confirmado', 'entregado', 'estimado', 'pendiente_entrega'] | OK |
| E01 | P03 P04 P11 | Esquema: ninguna columna de vendedor/proveedor en tablas de la tienda | [] | OK |
| E02 | P16 | Esquema: sin EUR, tipo de cambio, comisiones, justificante ni importe recibido | [] | OK |
| E03 | P16 | Moneda única configurada | config DOP · columnas ['tienda_config.moneda', 'tienda_ordenes.moneda'] | OK |
| E04 | P12 P17 | Funciones de aportes/liquidación/reembolso existentes (no hay modificar/anular/parcial/por vendedor) | tienda_aportes_pendientes(); tienda_liquidar(p_ordenes uuid[], p_fecha date, p_referencia text); tienda_reembolsar_orden(p_orden uuid, p_nota text, p_reponer_inventario boolean) | OK |
| E05 | P17 | Permisos de tabla anon/authenticated sobre liquidaciones/ajustes (solo SELECT) | ["tienda_ajustes:authenticated:SELECT", "tienda_liquidacion_ordenes:authenticated:SELECT", "tienda_liquidaciones:authenticated:SELECT"] | OK |

Cálculos de **procedimiento externo** (Python Decimal; NO son salida del sistema, RC5 no los calcula):

| ID | Cálculo |
|---|---|
| V-1 Resto del vendedor (P04) | D06: total cobrado 1824.44 − aporte 288.45 = **1535.99** DOP (incluye ITBIS 206.82 que el vendedor declara, P06) |
| R-1 Reembolso parcial proporcional (P12, no soportado) | línea B4×3: neta 502.48, aporte 62.81; devolución 1 ud: base neta reembolsada 167.49 → ajuste proporcional −62.81 × 167.49/502.48 = **−20.94** (recalcular la línea con 2 uds daría aporte 41.87 → ajuste −20.94): el método exacto requiere decisión contable |
| C-1 Conciliación DOP→EUR (P16, sintético) | liquidación 12500.00 DOP; enviado 185.00 EUR; comisiones 3.50 + 1.20 EUR; recibido **180.30 EUR**; tipo efectivo bruto 67.5676 DOP/EUR; tipo efectivo neto 69.3289 DOP/EUR; comisiones 2.54 % |

Resultado: **39 comprobaciones, 0 discrepancias** frente a lo esperado del código RC5. «BRECHA» = el sistema se comporta como dice su código, pero **difiere** de la decisión del propietario (ver `TIENDA-DECISIONES-FINANCIERAS-P01-P17.md`).

## RC6 (2026-12-03)
`casos_financieros.py` sobre RC6: **20/20 casos, 0 discrepancias; dashboard 9/9** (emulado y Supabase local real). C15/C17/C18 adaptados a
DR-45/46 (solo se liquida lo entregado; crédito tras liquidar). Caso integral multivendedor con cálculo independiente en céntimos:
`tests/tienda-real-rc6.spec.js` paso 19 (pedido 4.414,00 = A 2.714,00 + B 1.700,00; aportes 320,00 / 510,00; reembolso 1.062,00 con
aporte 135,00; segunda liquidación de A 235,00 − 135,00 = 100,00; 1,60 EUR × 62,5 = 100,00 DOP).
