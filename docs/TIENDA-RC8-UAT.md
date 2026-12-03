# Tienda Solidaria · RC8 · Guion de aceptación manual (UAT)

Para el propietario y los responsables de la tienda; el responsable técnico prepara el entorno. Sustituye al guion RC7
(`TIENDA-RC7-UAT.md`, que se conserva como histórico). Se ejecuta **solo** en Docker local desechable. **Ningún dato real**
(correos `@test.local`), **ningún correo real** (lista de Staging en un dominio `.invalid`), sin tocar producción ni MatMax. Este
guion no se firma en nombre del propietario: la tabla final la rellena él.

Equivalentes automatizados: `tests/tienda-real-rc7.spec.js` (permisos centrales), `tests/tienda-real-rc6.spec.js` (crédito
aplicado y cobro con comisión) y `tests/tienda-real.spec.js`. Los importes salen de un cálculo independiente.

## 0. Preparación (responsable técnico)
1. Instancia RC8: `WORK=$HOME/mcp930-rc8 bash supabase/scripts/staging_local.sh iniciar` (API 58321; solo 127.0.0.1).
2. Funciones Edge (una sola instancia): `supabase functions serve --workdir $HOME/mcp930-rc8 --env-file $HOME/mcp930-rc8/.env.funciones.e2e`
   (Turnstile de prueba; `EMAIL_ALLOWLIST=@envio-bloqueado.invalid`: ningún correo sale).
3. Web: `./node_modules/.bin/http-server -a 127.0.0.1 -p 4173 -c-1`; en la consola del navegador, `localStorage.setItem("mcp930.localSupabase",
   JSON.stringify({url:"http://127.0.0.1:58321", anonKey:"<clave anon LOCAL>"}))` (la clave local no se copia en documentos).
4. Cuentas ficticias (Auth local) con fila en `user_roles`: `uat-sa1@test.local` y `uat-sa2@test.local` (superadministración;
   la segunda solo es necesaria para estos escenarios de prueba, R4 y S1-S10, y no es un requisito general de MCP930), `uat-tienda`, `uat-pedidos`, `uat-tp`, `uat-tv`, `uat-aud`
   (`@test.local`, sin superadministración). Preparación completa: `TIENDA-LANZAMIENTO-A5-PREPARACION-UAT.md`.
5. Configuración de la tienda: moneda **DOP**, tienda activa.
6. Al terminar: `staging_local.sh detener` (conserva volúmenes).

## 1. Datos

| Vendedor | Nombre | Correo de contacto | Artículo | Precio (sin ITBIS) | ITBIS | Aporte |
|---|---|---|---|---|---|---|
| A | Taller A (UAT) | `taller-a@test.local` | A · Mantel bordado | 25 000,00 | 18 % | 20 % |
| B | Taller B (UAT) | (sin correo) | B · Libro | 850,00 | 0 % | 30 % |

Pedido 1: 2 × A + 1 × B. Esperado: operación A total **59 000,00** (aporte **10 000,00**); operación B **850,00** (aporte
**255,00**); pedido **59 850,00**. Pedido 2: 1 × A → total **29 500,00**, aporte **5 000,00**.

## 2. Pasos

| # | Quién | Acción | Resultado esperado |
|---|---|---|---|
| 1 | uat-sa1 | `admin.html` → Roles: crear «Tienda», «Pedidos», «Tesorería preparación», «Tesorería validación» y «Auditoría» con sus claves. Las financieras llevan la nota «Financiero»: Pedidos + «Confirmar pagos»; Preparación + «Preparar», «Reembolsos», «Justificantes»; Validación + «Validar/confirmar», «Justificantes»; Auditoría + «Exportar». Asignar a uat-tienda, uat-pedidos, uat-tp, uat-tv y uat-aud | Roles guardados y asignados; **no** hay plantillas ni solicitudes |
| 2 | uat-sa1 | Roles → «Permisos financieros · Tienda Solidaria» | Resumen de solo lectura: quién tiene cada clave y por qué vía (rol o excepción); uat-sa1 **no** aparece (superadministración) |
| 3 | uat-tienda | Tienda → Vendedores: alta de A (con correo) y B (sin correo); artículos A y B publicados | Códigos V000n; artículos publicados |
| 4 | (anónimo) | Tienda pública: pedido 1 | Pedido con dos operaciones; importes del §1; el comprador no ve aportes |
| 5 | uat-pedidos | Tienda → Avisos | Aviso de A «Pedido nuevo» **fallida** por la lista de Staging (no se envió); aviso de B **omitida · contacto manual** |
| 6 | uat-sa1 | Tienda → Órdenes → detalle | **Sin** «Confirmar pago» ni «Reembolsar»: ser Super Admin no concede permisos financieros (RC8.1) |
| 7 | uat-pedidos | Confirmar pago y entrega de la operación A | Pagada y entregada; aviso «Pago registrado» para A |
| 8 | uat-tp | Finanzas → preparar la liquidación de A | «Pendiente de validación» · esperado **10 000,00** (sin compensación automática); uat-tp ve «La preparaste tú» y no tiene «Validar» ni «Cerrar» |
| 9 | uat-tv | Validar la liquidación | «Validada»; aviso «Liquidación validada» para A |
| 10 | uat-tp | Registrar cobro: importe recibido **9 500,00** (lo acreditado según el extracto), comisión bancaria **vacía** y, en observaciones, «comisión bancaria 25,00 a cargo del vendedor» (DEC-Q6, procedimiento P-COB); referencia ficticia; adjuntar justificante | Cobro «Pendiente de validación». El formulario **no** pide moneda ni tipo de cambio |
| 11 | uat-tv | Validar el cobro (comprobando el importe contra el extracto) | «Parcialmente conciliada» · recibido 9 500,00 · **pendiente 500,00** |
| 12 | uat-tv | Intentar «Cerrar liquidación» | Rechazado: saldo pendiente de 500,00 |
| 13 | uat-tp | Proponer ajuste «diferencia» 500,00 con justificación ≥ 15 caracteres y, como evidencia, el **acuerdo escrito del vendedor** (DEC-RC8-2) | «Pendiente de aprobación»; uat-tp solo puede retirarlo |
| 14 | uat-tv | Aprobar el ajuste y cerrar la liquidación | Pendiente 0,00 → «Conciliada y cerrada»; preparó uat-tp, validó y cerró uat-tv |
| 15 | uat-tp | Órdenes → operación A del pedido 1 → «Reembolso total», con los artículos de vuelta al inventario | Reembolso registrado (declarado, REE-1); como el aporte ya estaba liquidado, nace un **crédito a favor de A de 10 000,00** |
| 16 | (anónimo) / uat-pedidos | Pedido 2; confirmar pago y entrega | Operación pagada y entregada |
| 17 | uat-tp / uat-tv | Preparar (uat-tp) y validar (uat-tv) la liquidación del pedido 2 | Esperado **5 000,00**; el crédito **no** se descuenta solo |
| 18 | uat-tp | Proponer ajuste «Aplicar crédito a favor del vendedor» 5 000,00 con justificación | Propuesto; máximo admitido = min(pendiente, crédito disponible) |
| 19 | uat-tv | Aprobar el ajuste y cerrar | Pendiente 0,00; cierre **sin** justificante bancario (cubierta por crédito); crédito restante de A **5 000,00** |
| 20 | uat-sa1 | Tienda → Configuración → moneda EUR | **Bloqueado** con el motivo (crédito con saldo y otras operaciones pendientes) |
| 21 | uat-aud | Finanzas → informes «liquidaciones», «vendedores» y «pedidos» → Exportar Excel | Liquidaciones con «Preparó/Validó/Cerró» y moneda; saldos por vendedor con el crédito restante; pedidos **sin** teléfonos |
| 22 | uat-sa1 | Roles → historial | Creación de roles, asignaciones y claves financieras con su autor |

### Pasos móviles (opcionales; requieren el dispositivo del propietario con una compilación de desarrollo local, sin OTA)

| # | Quién | Acción | Resultado esperado |
|---|---|---|---|
| M1 | uat-tv | App → Administración → Tienda | Pestañas Órdenes, Finanzas, Artículos y Avisos según permisos; Vendedores y Categorías solo con sus claves |
| M2 | uat-tp | Finanzas: preparar una liquidación y registrar un cobro con foto como justificante | Igual que en la web; quien preparó no ve «Validar» |
| M3 | uat-tv | Validar el cobro y cerrar | Igual que en la web |
| M4 | uat-pedidos | Detalle de una operación → «WhatsApp al vendedor» | Abre WhatsApp con un mensaje sin importes ni datos del comprador |
| M5 | cualquiera | Buscar «Exportar» o «Roles» en la app | No existen (solo web) |

## 3. Restricciones (deben FALLAR)

| # | Quién | Intento | Esperado |
|---|---|---|---|
| R1 | uat-sa1 | Cualquier acción financiera (pago, reembolso, liquidación, justificante, exportación) | Sin botón; por API: «No tienes el permiso explícito» |
| R2 | uat-sa1 | Asignarse un rol con claves financieras, darse una excepción financiera, o añadir una clave a un rol que tiene asignado | Rechazado («concederte» / «asignarte» / «tienes asignado»); por API también |
| R3 | uat-tp | Por API: añadirse una excepción financiera, editar un rol o asignarse un rol | Rechazado: solo la superadministración gestiona permisos, y la superadministración no opera dinero (no hay concesiones recíprocas) |
| R4 | uat-sa2 | Cambiar un permiso **no** financiero de uat-sa1 (p. ej. «Eventos · eliminar») | Rechazado: los permisos no financieros de una superadministradora siguen protegidos (RC8.1) |
| R5 | uat-tp | Validar o cerrar su propia liquidación (aunque se le conceda también «Validar») | «Doble validación» |
| R6 | uat-tv | Validar un cobro que registró él mismo | «quien registró el cobro no puede validarlo» |
| R7 | uat-tp | Ajuste mayor que el pendiente; crédito aplicado mayor que el crédito disponible; sin justificación | Rechazados |
| R8 | uat-tv | Aprobar un ajuste «diferencia» sin evidencia | Rechazado |
| R9 | uat-tp | Registrar un cobro en otra moneda o con tipo de cambio (por API) | Rechazado (moneda única) |
| R10 | uat-sa1 | Quitar «Validar/confirmar» a uat-tv; uat-tv (sin cerrar sesión) intenta validar | Rechazado en la siguiente acción |
| R11 | uat-aud | Preparar o validar | Sin botón; por API, rechazado |
| R12 | uat-sa1 | Cambiar la moneda con operaciones pendientes | Bloqueado (paso 20) |

Observación a anotar aunque pase: «aceptada por Brevo» no significa «entregada».

## 4. Criterios de aceptación
Pasos 1-22 y R1-R12 PASAN con importes exactos; ningún aviso contiene datos de otro vendedor; ninguna superadministradora opera
dinero; quien prepara nunca valida ni cierra; los créditos no se pierden (paso 19: queda 5 000,00); no hay conversiones de moneda.
Aceptar el UAT **no** autoriza la producción ni la apertura de la tienda.

| Resultado | Fecha | Responsable | Firma |
|---|---|---|---|
| | | | |

## RC8.1 · Pasos adicionales: superadministradoras con permisos financieros explícitos
Preparación: dos superadministradoras, `uat-sa1` y `uat-sa2` (con una sola no se puede probar: nadie se concede permisos a sí misma).

| # | Quién | Acción | Resultado esperado |
|---|---|---|---|
| S1 | uat-sa1 | Roles → «Permisos financieros» | Aparece la sección de **otras** superadministradoras (uat-sa2), con las seis claves sin marcar; uat-sa1 **no** se ve a sí misma |
| S2 | uat-sa1 | Marcar para uat-sa2 «Validar/confirmar» y «Justificantes», escribir el motivo y guardar | Guardado; el resumen muestra a uat-sa2 con vía «excepción», concedido por uat-sa1; el historial lo registra |
| S3 | uat-sa2 | Validar una liquidación preparada por uat-tp | Permitido |
| S4 | uat-sa2 | Preparar una liquidación | **Rechazado**: no tiene «Preparar» |
| S5 | uat-sa2 | Darse a sí misma «Preparar» (por la web no aparece; por API) | Rechazado («concederte») |
| S6 | uat-sa1 | Conceder a uat-sa2 también «Preparar»; uat-sa2 prepara una liquidación e intenta validarla ella misma | Preparación permitida; **validación propia rechazada** («Doble validación»); la valida otra persona (uat-tv) |
| S7 | uat-sa1 | Retirar todos los permisos financieros de uat-sa2 (todas las casillas desmarcadas, con motivo) | Siguiente operación de uat-sa2 rechazada; historial con la retirada y su motivo |
| S8 | uat-sa1 | Sin guardar motivo | La web no guarda y pide el motivo |
| S9 | uat-sa1 | Antes de S2: comprobar la identidad de uat-sa2 y anotar en el motivo cómo se verificó (O-15) | El motivo del historial lo refleja, sin datos del documento |
| S10 | propietario | Revisión mensual (O-15): exportar el resumen de permisos financieros y el historial | Cada cuenta con permisos es de una persona distinta y verificada; se ve quién concedió cada permiso |
