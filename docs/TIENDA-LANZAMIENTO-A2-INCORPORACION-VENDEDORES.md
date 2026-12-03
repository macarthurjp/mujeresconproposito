# A2 · Incorporación de vendedores: ficha y checklist

Plantilla vacía, **sin datos reales**. Una ficha por vendedor; la ficha rellena es un documento con datos personales: guardarla en una
ubicación privada de MCP930 (custodia P-CUS, `TIENDA-LANZAMIENTO-A4-GUIA-FINANCIERA.md` §8), nunca en el repositorio.

## 1. Ficha de incorporación

| # | Dato | Valor | Campo del sistema (Tienda → Vendedores) | Visible al comprador |
|---|---|---|---|---|
| 1 | Nombre comercial | | `nombre_comercial` | Sí |
| 2 | Nombre o razón social | | `nombre_legal` | No |
| 3 | Identificación fiscal (RNC/cédula) | | `identificacion_fiscal` | No |
| 4 | Persona de contacto | | `contacto_nombre` | No |
| 5 | Correo para avisos de la tienda (o «sin correo: contacto por WhatsApp») | | `contacto_email` | No |
| 6 | Teléfono de contacto (WhatsApp) | | `contacto_telefono` | No |
| 7 | Teléfono para compradores | | `telefono_publico` | Sí |
| 8 | Instrucciones de pago para compradores (máx. 1 000 caracteres) | | `instrucciones_pago` | Sí |
| 9 | País / moneda | República Dominicana / DOP | `pais` / `moneda` | — |
| 10 | Referencia y fecha del acuerdo firmado (A1) | | `acuerdo_referencia` / `acuerdo_fecha` | No |
| 11 | Frecuencia de liquidación: a demanda / semanal / quincenal / mensual / trimestral / otra | | `frecuencia_liquidacion` | No |
| 12 | Condiciones de liquidación (texto libre) | | `condiciones_liquidacion` | No |
| 13 | Notas del acuerdo (sin datos innecesarios) | | `acuerdo_notas` | No |
| 14 | Código asignado por el sistema | V000_ | `codigo` (automático) | — |

**Artículos iniciales** (uno por fila; el porcentaje de aporte debe coincidir con el anexo 1 del acuerdo):

| Artículo | SKU | Categoría | Precio sin ITBIS (RD$) | % ITBIS | % descuento | % aporte | Variantes (talla/color) y unidades | Fotos (1-10) |
|---|---|---|---|---|---|---|---|---|
| | | | | | | | | |

| Control | Nombre | Fecha | Firma |
|---|---|---|---|
| Ficha preparada por | | | |
| Datos dados de alta en el sistema por (permiso `store_vendors.manage`) | | | |
| Revisada por (otra persona) | | | |

## 2. Checklist de requisitos (todos antes de publicar el primer artículo)

| # | Requisito | Hecho |
|---|---|---|
| 1 | Acuerdo A1 **validado jurídicamente** (O-11) y firmado por ambas partes; copia en custodia privada | ☐ |
| 2 | Identidad y datos fiscales del vendedor comprobados con documento | ☐ |
| 3 | El vendedor conoce y acepta: comisiones bancarias a su cargo; aporte íntegro en DOP en la cuenta de MCP930 en República Dominicana | ☐ |
| 4 | Instrucciones de pago para compradores revisadas (sin datos innecesarios) | ☐ |
| 5 | Correo para avisos confirmado (o acordado el contacto por WhatsApp) | ☐ |
| 6 | Frecuencia de liquidación acordada y anotada | ☐ |
| 7 | Tabla de artículos con porcentajes de aporte e ITBIS acordados (anexo 1) | ☐ |
| 8 | El vendedor conoce el uso permitido de los datos del comprador (cláusula 10) | ☐ |
| 9 | Ficha dada de alta en el sistema y **revisada por otra persona** | ☐ |
| 10 | Artículos creados con su porcentaje; revisados por otra persona antes de publicar | ☐ |
| 11 | Prueba de un pedido sintético en el entorno local (UAT, no en producción) | ☐ |

## 3. Pasos en el sistema (cuando haya autorización de lanzamiento)
1. Tienda → Vendedores → «Nuevo vendedor», con los datos de la ficha (filas 1-13). El código se asigna solo.
2. Tienda → Artículos: crear cada artículo con su vendedor, precio sin ITBIS, ITBIS, descuento, aporte, variantes, inventario y fotos.
3. Otra persona revisa y publica.
4. Los vendedores **no se borran**: si termina la colaboración, se **desactivan** con motivo y el historial se conserva.
