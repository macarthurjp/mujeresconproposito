# Tienda Solidaria · RC7 · Guion de aceptación manual (UAT)

Para el propietario y los responsables de la tienda; el responsable técnico prepara el entorno. Sustituye al guion RC6
(`TIENDA-RC6-UAT.md`, que se conserva como histórico). Se ejecuta **solo** en Docker local desechable; **ningún dato real** (correos
`@test.local`), **ningún correo real** (lista de Staging en un dominio `.invalid`) y sin tocar producción ni MatMax. Este guion no
se firma en nombre del propietario: la tabla final la rellena él.

Equivalente automatizado: `tests/tienda-real-rc7.spec.js` (mismos pasos). Los importes salen de un cálculo independiente.

## 0. Preparación (responsable técnico)
1. Instancia RC7: `WORK=$HOME/mcp930-rc7 bash supabase/scripts/staging_local.sh iniciar` (API 57321; solo 127.0.0.1).
2. Funciones Edge (una sola instancia): `supabase functions serve --workdir $HOME/mcp930-rc7 --env-file $HOME/mcp930-rc7/.env.funciones.e2e`
   (Turnstile de prueba; `EMAIL_ALLOWLIST=@envio-bloqueado.invalid`: ningún correo sale).
3. Web: `./node_modules/.bin/http-server -a 127.0.0.1 -p 4173 -c-1`; en la consola del navegador, `localStorage.setItem("mcp930.localSupabase",
   JSON.stringify({url:"http://127.0.0.1:57321", anonKey:"<clave anon LOCAL>"}))` (la clave local no se copia en documentos).
4. Cuentas ficticias (Auth local) con fila en `user_roles`: `uat-sa1@test.local` y `uat-sa2@test.local` (superadministración),
   `uat-tienda`, `uat-pedidos`, `uat-tp`, `uat-tv`, `uat-aud` (`@test.local`, sin superadministración).
5. Al terminar: `staging_local.sh detener` (conserva volúmenes).

## 1. Datos

| Vendedor | Nombre | Correo de contacto | Artículo | Precio (sin ITBIS) | ITBIS | Aporte |
|---|---|---|---|---|---|---|
| A | Taller A (UAT) | `taller-a@test.local` | A · Mantel bordado | 25 000,00 | 18 % | 20 % |
| B | Taller B (UAT) | (sin correo) | B · Libro | 850,00 | 0 % | 30 % |

Pedido: 2 × A + 1 × B. Esperado: operación A total **59 000,00** (aporte **10 000,00**); operación B **850,00** (aporte **255,00**);
pedido **59 850,00**.

## 2. Pasos

| # | Quién | Acción | Resultado esperado |
|---|---|---|---|
| 1 | uat-sa1 | `admin.html` → Roles: abrir «Plantilla · 2 Responsable de tienda» → crear rol a partir de ella; igual con plantillas 3, 4, 5 y 6; asignar a uat-tienda, uat-pedidos, uat-tp, uat-tv, uat-aud | Roles creados; la plantilla no admite cambios; las claves financieras aparecen con candado («Autorización financiera») |
| 2 | uat-sa1 | Roles → Autorizaciones financieras → solicitar: uat-pedidos «Confirmar pagos»; uat-tp «Preparar» y «Justificantes»; uat-tv «Validar/confirmar» y «Justificantes»; uat-aud «Exportar» | Solicitudes pendientes; uat-sa1 **no** ve «Aprobar» en sus propias solicitudes |
| 3 | uat-sa1 | Solicitar para sí «Validar/confirmar» e intentar aprobarla (API o botón ausente) | Imposible; el historial registra el intento (rechazado) |
| 4 | uat-sa2 | Aprobar las solicitudes de las personas del paso 2; rechazar la de uat-sa1 con motivo | Autorizaciones vigentes; historial con solicitante y autorizador |
| 5 | uat-tienda | Tienda → Vendedores: alta de A (con correo) y B (sin correo); artículos A y B publicados | Códigos V000n; artículos publicados |
| 6 | (anónimo) | Tienda pública: comprar 2 × A + 1 × B | Pedido con dos operaciones; importes del §1; el comprador no ve aportes |
| 7 | uat-pedidos | Tienda → Avisos | Aviso de A «Pedido nuevo» **fallida** por lista de Staging (no se envió); aviso de B **omitida · contacto manual** |
| 8 | uat-sa1 | Tienda → Órdenes → detalle | **Sin** «Confirmar pago» ni «Reembolsar» (sin autorización) |
| 9 | uat-pedidos | Confirmar pago y entrega de la operación A | Pagada y entregada; aviso «Pago registrado» para A |
| 10 | uat-tp | Aportes → preparar la liquidación de A | «Pendiente de validación»; uat-tp ve «La preparaste tú: debe validarla otra persona» y no tiene «Validar» ni «Cerrar» |
| 11 | uat-tv | Validar la liquidación | «Validada»; aviso «Liquidación validada» para A |
| 12 | uat-tp | Registrar cobro 9 500,00 DOP (referencia ficticia) y adjuntar justificante PNG/PDF | Cobro «Pendiente de validación» |
| 13 | uat-tv | Validar el cobro | «Parcialmente conciliada» · validado 9 500,00 · **pendiente 500,00** |
| 14 | uat-tv | Intentar «Cerrar liquidación» | Rechazado: «saldo pendiente de 500.00» |
| 15 | uat-tp | Proponer regularización «diferencia» 500,00 con justificación ≥ 15 caracteres y evidencia adjunta | «Pendiente de aprobación»; uat-tp no ve «Aprobar» |
| 16 | uat-tv | Aprobar la regularización | Pendiente 0,00 · «lista para cerrar»; aviso «Ajuste» |
| 17 | uat-tv | Cerrar la liquidación | «Conciliada y cerrada»; preparó uat-tp, validó y cerró uat-tv |
| 18 | uat-sa1 | Roles → Autorizaciones financieras → historial | Todas las solicitudes, aprobaciones, rechazos, intento de autoaprobación y concesiones |
| 19 | uat-aud | Aportes → informes «liquidaciones» y «pedidos» → Exportar Excel | Liquidaciones con «Preparó/Validó/Cerró»; pedidos **sin** teléfonos |
| 20 | uat-aud | Comparar con el §1 | Esperado 10 000,00 = validado 9 500,00 + regularizado 500,00; exceso 0 |

## 3. Restricciones (deben FALLAR)

| # | Quién | Intento | Esperado |
|---|---|---|---|
| R1 | uat-sa1 | Cualquier acción financiera sin autorización (pago, reembolso, liquidación, justificante, exportación) | Sin botón; por API: «No tienes el permiso explícito» |
| R2 | uat-tp | Validar o cerrar su propia liquidación (aunque se le conceda también «Validar») | «Doble validación (DEC-2)» |
| R3 | uat-tv | Validar un cobro que registró él mismo | «quien registró el cobro no puede validarlo» |
| R4 | uat-tp | Regularización mayor que el pendiente, segunda regularización en curso, sin justificación | Rechazadas |
| R5 | uat-tv | Aprobar una regularización sin evidencia | Rechazada |
| R6 | uat-sa1 | Añadir una clave financiera a un rol o a una excepción; modificar una plantilla | Rechazado |
| R7 | uat-sa2 | Revocar «Validar/confirmar» de uat-tv; uat-tv (sin cerrar sesión) intenta validar | Rechazado en la siguiente acción |
| R8 | uat-pedidos | Reenviar un aviso sin motivo | Rechazado (motivo obligatorio) |
| R9 | uat-tienda | (Con la tienda inactiva) comprar en la tienda pública | «La tienda no está disponible» |
| R10 | uat-aud | Preparar o validar | Sin botón; por API, rechazado |

Observaciones a anotar aunque pasen: dos superadministradoras podrían aprobarse mutuamente (queda señalado como alerta en el
historial); «aceptada por Brevo» no significa «entregada».

## 4. Criterios de aceptación
Pasos 1-20 y R1-R10 PASAN con importes exactos; ningún aviso contiene datos de otro vendedor; ninguna acción financiera sin
autorización vigente; la auditoría identifica a quien prepara y a quien valida. Aceptar el UAT **no** autoriza la producción ni la
apertura de la tienda (DEC-6).

| Resultado | Fecha | Responsable | Firma |
|---|---|---|---|
| | | | |
