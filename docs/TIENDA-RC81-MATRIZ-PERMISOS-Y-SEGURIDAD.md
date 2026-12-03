# Tienda Solidaria · RC8.1 · Matriz de autorización financiera y análisis de seguridad

RC8.1 es una corrección limitada sobre RC8 (`10a0186`). Una sola migración incremental:
`supabase/migrations/20261208100000_tienda_rc81_superadmin_financiero.sql`. Solo cambian funciones; las tablas, los disparadores, las
fórmulas, la moneda y los procedimientos aprobados no cambian.

**Política aprobada por el propietario.** Las superadministradoras pueden operar dinero **solo** con un permiso financiero granular
**explícito**, concedido por **otra persona**.
- Ser superadministradora no concede nada.
- No se permite la autoasignación ni la autoaprobación.
- No hay excepciones a la doble validación.

## 1. Matriz de autorización: antes (RC8) y después (RC8.1)

Claves financieras: `store_orders.confirm_payment`, `store_finance.refund`, `store_finance.prepare`, `store_finance.settle`,
`store_finance.receipts`, `store_finance.export`.

| Situación | RC8 | RC8.1 |
|---|---|---|
| Cuenta normal con la clave en su rol o en una excepción | Puede | Puede (sin cambios) |
| Cuenta normal sin la clave | No | No |
| Superadministradora sin concesión explícita | No | **No** (ninguna concesión implícita) |
| Superadministradora con excepción financiera concedida por OTRA superadministradora | No (bloqueado: «no son superadministradoras») | **Puede**, solo esa clave |
| Superadministradora con un rol asignado antes de su ascenso que contiene la clave | No (ignorado) | Puede (concesión explícita hecha por otra persona) |
| Concederse una clave a sí misma (excepción, rol propio, asignación propia, reasignar filas ajenas, API directa, RPC heredada) | No | **No** |
| Conceder una clave a otra superadministradora | No | **Sí** (excepción individual desde la web, con motivo; queda en el historial) |
| Cambiar los permisos **no** financieros de una superadministradora | No («protegidos») | No (sin cambios) |
| Asignar un rol a una superadministradora (`admin_assign_role`) | No («rol protegido») | No (sin cambios) |
| Validar o cerrar lo que una misma preparó; validar su propio cobro; aprobar su propio ajuste | No | **No** (también siendo superadministradora con ambas claves) |
| Quién puede conceder o retirar permisos | Solo superadministradoras | Solo superadministradoras (sin cambios) |
| Cuenta con acceso revocado | Sin ninguna operación | Sin ninguna operación (sin cambios) |
| Rol de solo lectura | Solo justificantes y exportación, si se conceden | Igual |

**Consecuencias prácticas:**
- Con **una sola superadministradora**, nadie puede concederle permisos financieros: no hay «otra persona».
- La doble validación exige siempre **dos personas distintas** con las claves adecuadas, sean o no superadministradoras.

## 2. Rutas que pueden modificar permisos (todas evaluadas)

| Ruta | Quién | Control en RC8.1 | Prueba |
|---|---|---|---|
| `admin_guardar_excepciones` (web) | Superadministradora | Nunca a una misma. A otra superadministradora, solo claves financieras. A una cuenta normal, exige rol asignado. | RC81-04, 06, 10, 13 |
| `admin_guardar_permisos_rol` (web) | Superadministradora | Guarda de base de datos: nadie añade una clave financiera a un rol que tiene asignado | RC81-05 |
| `admin_assign_role` / `admin_remove_role_assignment` | Superadministradora | Destino superadministradora rechazado (sin cambios); asignarse un rol financiero, rechazado por la guarda | RC7-P02, RC81-05/06 |
| `admin_save_role_permissions` / `admin_save_user_overrides` (app publicada) | Superadministradora | No tocan claves `store_*` | RC81-06, RC7-P03 |
| Escritura directa por API (PostgREST) en `admin_role_permissions`, `admin_role_assignments`, `admin_user_permission_overrides` | RLS: solo superadministradoras | Guardas en disparadores (INSERT y UPDATE), incluida la reasignación de filas ajenas | RC81-04/05/09 |
| `user_roles` (superadministración, revocación, grupos heredados) vía `manage-users` | Superadministradora (Edge, `service_role`) | Ningún cálculo financiero lee la superadministración ni los grupos heredados; la revocación anula toda operación | RC81-06/10/16 |
| Carrera «añadir clave al rol» + «asignarse el rol» (dos transacciones simultáneas) | Superadministradora | **Nuevo:** bloqueo de la fila del rol en ambas guardas (serialización) | RC81-15 |
| Funciones internas (`admin_permiso_financiero_vigente`, `admin_user_has_permission`, `tienda_liquidacion_saldo`) | — | Sin `EXECUTE` para clientes | RC81-09 |
| Escritura directa en tablas financieras | — | Sin privilegios de escritura; restricciones `tienda_liq_dos_personas` / `tienda_conc_dos_personas` | RC81-09, RC7-L01 |
| Parámetros manipulados (`p_user_id` propio, `p_excepcion`) | — | La identidad sale del JWT firmado; sin intervención excepcional | RC81-04/09 |
| Código de servidor con `service_role` (Edge, migraciones) | Solo servidor | Las guardas no aplican sin usuario (`auth.uid()` nulo): es la vía de mantenimiento del propietario. Ninguna Edge Function escribe permisos (revisado: `manage-users` solo escribe `user_roles`). | Revisión de código |

## 3. Defecto encontrado y corregido: carrera en las guardas de autoasignación

- **Qué pasaba en RC8.** Las guardas comprobaban «¿tiene el rol una clave financiera?» y «¿está el rol asignado a quien actúa?» en
  transacciones independientes. Se ejecutaron a la vez «añadir `settle` a un rol libre» y «asignarse ese rol». En una copia de RC8,
  la cuenta **terminó con la clave autoasignada**.
- **Impacto real.** En RC8 no tuvo efecto: solo las superadministradoras pueden escribir permisos, y sus claves financieras se
  ignoraban. En RC8.1, sin corrección, habría sido una autoasignación explotable.
- **Corrección.** Ambas guardas bloquean la fila del rol (`for update`) antes de comprobar. La segunda transacción espera, ve el
  cambio confirmado y se rechaza.
- **Evidencia:** prueba RC81-15, carreras 1 y 2.

## 4. Límites que el sistema no puede garantizar por sí solo

1. **Cuentas secundarias de una misma persona.** El sistema identifica cuentas, no personas. Una persona con dos cuentas podría
   preparar con una y validar con otra. Si las dos son superadministradoras, podría concederse permisos de una a otra.
   - *Medidas de detección incluidas:* el resumen de permisos financieros muestra la vía, quién concedió, si es
     superadministradora y la fecha de alta de la cuenta. El historial inmutable registra cada concesión con su autor.
   - *Medidas de prevención:* son organizativas (una cuenta personal por persona, identidad verificada, revisión periódica por el
     propietario).
   - **Decisión del propietario (O-15, aprobada 2026-12-03):** control **organizativo**. Una cuenta personal e intransferible por
     persona; sin cuentas compartidas ni secundarias para operaciones financieras ni para eludir la doble validación; identidad
     verificada antes de conceder permisos financieros; revisión mensual (incluido quién concedió); revocación ante incumplimientos
     confirmados. Sin sistemas adicionales de identificación. **Ejecución administrativa: pendiente.** El riesgo residual técnico
     subsiste: el sistema no distingue personas.
2. **Intentos rechazados.** Los intentos rechazados por la base de datos se deshacen con su transacción. No quedan en el historial
   de permisos, sino solo en los registros del servidor. Es el mecanismo existente; no se ha cambiado.
3. **Revocación durante una operación en curso.** Una operación que ya pasó la comprobación de permisos termina. La revocación se
   aplica a la siguiente operación (prueba RC81-10).
4. **Restaurar el acceso** de una cuenta revocada le devuelve sus permisos explícitos (comportamiento de RC8, sin cambios). Si no
   se desea, otra superadministradora debe retirarlos antes de restaurar el acceso.
