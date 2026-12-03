# Tienda Solidaria · RC6 · Guion de aceptación manual (UAT) en Docker local

Para el propietario (o quien designe), con apoyo del responsable técnico en la preparación. Se ejecuta **solo** en la instancia
desechable local (`~/mcp930-regresion-rc4b`, 127.0.0.1). **Ningún dato real**: nombres, teléfonos y correos son ficticios
(`@test.local`). No se envía ningún correo real (Brevo con clave ficticia) y no se toca producción ni MatMax.

Los importes esperados son los del E2E real RC6 (`tests/tienda-real-rc6.spec.js`), calculados de forma independiente; si un
importe no coincide al céntimo, el paso **falla**.

## 0. Preparación (responsable técnico)
1. Arrancar: `WORK=$HOME/mcp930-regresion-rc4b bash supabase/scripts/staging_local.sh iniciar` (API 56321, Studio 56323).
2. Funciones Edge con el entorno E2E (Turnstile de prueba que siempre acepta, Brevo ficticio, lista de correo restringida), y
   **solo una** instancia de `functions serve` a la vez:
   `supabase functions serve --workdir $HOME/mcp930-regresion-rc4b --env-file $HOME/mcp930-regresion-rc4b/.env.funciones.e2e`
3. Web: `./node_modules/.bin/http-server -a 127.0.0.1 -p 4173 -c-1` desde la raíz del repo, en el commit `558d935` o posterior
   solo documental.
4. En el navegador, en `http://127.0.0.1:4173`, consola: `localStorage.setItem("mcp930.localSupabase", JSON.stringify({url:
   "http://127.0.0.1:56321", anonKey: "<clave anon LOCAL de supabase status>"}))`. La web se niega a usar una URL que no sea local.
   La clave local no se copia en documentos.
5. Si el widget Turnstile de Staging no carga en `127.0.0.1`, usar `http://localhost:4173` (repetir el paso 4 en ese origen).
6. Usuarios ficticios en Studio local (Authentication → Add user), contraseña de prueba solo local:
   `uat-sa@test.local` (superadministrador: fila en `user_roles` con `is_super_admin = true`, por el editor SQL de Studio),
   `uat-cat@test.local`, `uat-ven@test.local`, `uat-ops@test.local`, `uat-tp@test.local`, `uat-tc@test.local`, `uat-aud@test.local`
   (fila en `user_roles` sin superadmin).
7. Al terminar: `staging_local.sh detener` (sin borrar volúmenes).

**Registro:** para cada paso anotar PASA / FALLA, hora, usuario y captura. Una FALLA se registra; no se corrige el código (RC6
congelada) y se informa al responsable.

## 1. Datos ficticios

| Vendedor | Nombre comercial | Teléfono comprador | Instrucciones de pago | Acuerdo |
|---|---|---|---|---|
| A | Taller A (UAT) | +1 809 555 0101 | «Transferencia a cuenta ficticia A» | ACU-UAT-A, % según artículo, mensual |
| B | Taller B (UAT) | +1 809 555 0102 | «Transferencia a cuenta ficticia B» | ACU-UAT-B, % según artículo, mensual |

| Artículo | Vendedor | Precio (sin ITBIS) | Descuento | ITBIS | Aporte | Stock |
|---|---|---|---|---|---|---|
| A1 Blusa UAT | A | 1.000,00 | 10 % | 18 % | 15 % | 10 |
| A2 Bolso UAT | A | 500,00 | 0 % | 18 % | 10 % | 10 |
| B1 Libro UAT | B | 850,00 | 0 % | 0 % | 30 % | 10 |

Comprador ficticio: «Compradora UAT», +1 809 555 0199, `uat-compra@test.local`. Imagen: cualquier PNG sintético.

## 2. Roles de prueba (según la matriz de la guía operativa §8)
Con `uat-sa` en `admin.html` → Roles: crear los roles Catálogo, Vendedores, Operaciones-pedidos, Tesorería-prepara,
Tesorería-confirma y Consulta/Auditoría con los permisos de la matriz, y asignarlos a `uat-cat`, `uat-ven`, `uat-ops`, `uat-tp`,
`uat-tc` y `uat-aud`. **Esperado:** se guardan sin error; `uat-sa` no recibe ningún rol financiero.

## 3. Pasos

| # | Usuario | Acción | Resultado esperado |
|---|---|---|---|
| 1 | uat-ven | Vendedores → crear A y B con los datos de §1 | Códigos V000n asignados; ambos activos |
| 2 | uat-cat | Crear A1, A2, B1 con su vendedor, tasas, stock e imagen; publicarlos | Publicados; intentar publicar un artículo **sin vendedor** → rechazado |
| 3 | (anónimo) | `tienda.html`: añadir A1×2, A2×1, B1×2; completar datos ficticios; enviar | Orden creada con **dos operaciones** (`…-V000A`, `…-V000B`); total **4.414,00**; operación A **2.714,00**, B **1.700,00**; por vendedor, su teléfono e instrucciones; **ningún aporte visible** |
| 4 | uat-ops | Órdenes → detalle: confirmar **pago** solo de la operación A | A pagada, B pendiente; inventario A1 10→8 (B1 sigue reservado 2) |
| 5 | uat-ops | Confirmar **entrega** de A | A entregada; el estado del pedido se deriva de sus operaciones (no figura como entregado ni completado mientras B siga pendiente; pago del pedido «parcial») |
| 6 | uat-tp | Preparar liquidación de A con su operación | Aporte bruto **320,00**, neto **320,00**. Intentar incluir B (no pagada) → no aparece / rechazado |
| 7 | uat-tc | Registrar conciliación DOP 320,00 + justificante PDF; Confirmar | Confirmada; diferencia 0,00; auditoría con `uat-tc` |
| 8 | uat-tp | Reembolso **parcial**: 1 unidad de A1 del pedido, «devuelto y repuesto» | Reembolso **1.062,00**; aporte afectado **135,00** → crédito a favor de A (ya liquidado); stock A1 8→9 |
| 9 | uat-tp | Marcar el reembolso ejecutado con justificante | Ejecutado; justificante privado registrado |
| 10 | (anónimo) | Nuevo pedido: A2×2 + A1×1 (solo A) | Operación A total **2.242,00**, aporte **235,00** |
| 11 | uat-ops | Pagar y entregar esa operación | Entregada |
| 12 | uat-tp | Preparar 2.ª liquidación de A | Bruto **235,00**, ajuste FIFO **−135,00**, neto **100,00** |
| 13 | uat-tc | Conciliación **EUR**: bruto 1,60, comisión 0,05, tipo 62,5; justificante; Confirmar | Equivalente **100,00** DOP; neto recibido equivalente **96,88**; comisión **3,13** DOP; aporte DOP sin cambios (100,00); confirmada |
| 14 | uat-ops / uat-tp / uat-tc | Pagar y entregar B; preparar (tp) y confirmar (tc) con DOP 510,00 + justificante | Liquidación B **510,00** confirmada |
| 15 | uat-aud | Informe «vendedores» | A: ventas pagadas **3.894,00**, reembolsos **1.062,00**, liquidado neto **420,00**, recibido **420,00**, saldo pendiente **0**, a favor **0**. B: **1.700,00 / 0 / 510,00 / 510,00 / 0 / 0** |
| 16 | uat-aud | Abrir un justificante | Se abre (URL temporal); la consulta queda auditada |
| 17 | uat-aud | Exportar Excel y PDF de pedidos, operaciones, líneas, reembolsos, ajustes, liquidaciones y conciliaciones | Archivos generados; Excel sin fórmulas; leyenda «no es documento fiscal»; cada exportación auditada |
| 18 | uat-sa | Auditoría | Aparecen alta de vendedores, asignación, pagos, entregas, reembolso, liquidaciones, conciliaciones, justificantes, exportaciones |

## 4. Restricciones de permisos (deben FALLAR la acción)

| # | Usuario | Intento | Esperado |
|---|---|---|---|
| R1 | uat-ops | Preparar liquidación, reembolsar, exportar | Opción no disponible o error de permiso |
| R2 | uat-tp | Confirmar liquidación / registrar conciliación | Rechazado (sin `settle`) |
| R3 | uat-tc | Preparar liquidación / reembolsar | Rechazado (sin `prepare`/`refund`) |
| R4 | uat-cat | Ver aportes, liquidaciones o justificantes | Sin acceso |
| R5 | uat-aud | Confirmar pago, preparar, confirmar | Rechazado (solo consulta) |
| R6 | uat-sa | Confirmar una liquidación con motivo de **menos de 15** caracteres | Rechazado; el diálogo sigue abierto |
| R7 | uat-sa | Repetir con motivo válido (≥ 15) | Aceptado y marcado `acceso_excepcional` en la auditoría |
| R8 | uat-tc | Intentar confirmar una liquidación con neto > 0 sin conciliación o sin justificante | Rechazado |
| R9 | uat-tc | Modificar una liquidación confirmada | No es posible |
| R10 | (anónimo) | Abrir la ruta de un justificante sin sesión | Denegado (bucket privado) |

Observaciones a anotar aunque **pasen** (salvedades conocidas, no son fallos): la misma persona puede preparar y confirmar si
tuviera ambos permisos (S-03); se puede confirmar con diferencia ≠ 0 (S-12); el vendedor no recibe aviso automático (S-16).

## 5. Criterios de aceptación del UAT
- Todos los pasos 1-18 y R1-R10 **PASAN**, con importes exactos al céntimo.
- Ningún dato visible para el comprador muestra el aporte.
- La auditoría registra todas las acciones sensibles con su usuario.
- Las salvedades observadas coinciden con las documentadas (`TIENDA-RC6-ACEPTACION-FINAL.md` §3) y no aparece ninguna nueva.
- El propietario firma el resultado (fecha, nombre, PASA/FALLA). Un UAT aceptado **no** autoriza la producción.

| Resultado | Fecha | Responsable | Firma |
|---|---|---|---|
| | | | |
