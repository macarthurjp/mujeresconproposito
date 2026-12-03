# Tienda Solidaria · RC8 · Arquitectura y modelo simplificado

RC8 es la **simplificación definitiva** autorizada por el propietario (GOB-1, REE-1, JUS-1 y DR-ANT siguen vigentes). Todo es
local: ninguna migración remota, ningún despliegue, ninguna OTA ni publicación. Tras RC8 el alcance queda **congelado**
(no habrá RC9). Producción sigue en **NO-GO**.

Una sola migración incremental: `supabase/migrations/20261207100000_tienda_rc8_simplificacion.sql`. No modifica migraciones
anteriores, no borra columnas ni registros financieros y las tablas retiradas de la operativa se conservan como historia.

## 1. RC8-01 · Moneda única

| Elemento | Regla |
|---|---|
| Moneda operativa | `tienda_config.moneda` ∈ {DOP, EUR} (restricción `tienda_config_moneda_unica`); el símbolo se fija solo (RD$ / €). |
| Registros nuevos | Pedidos, liquidaciones, cobros, créditos y ajustes usan la moneda activa. `moneda` en liquidaciones y créditos (`tienda_liquidaciones_vendedor`, `tienda_ajustes_vendedor`). |
| Sin mezcla | Disparadores `tienda_liq_moneda`, `tienda_partida_moneda` y `tienda_ajuste_moneda`: una liquidación solo incluye operaciones de su moneda y un crédito solo se aplica en su moneda. Los cobros se registran en la moneda de la liquidación con tipo de cambio 1 (se rechaza cualquier otra moneda o tipo de cambio). |
| Sin conversiones | `tienda_conciliacion_registrar` ya no acepta tipo de cambio ni convención; `equivalente_dop` = importe (columna conservada por compatibilidad, sin conversión). |
| Cambio de moneda | Bloqueado mientras exista cualquier operación financiera pendiente (`tienda_moneda_pendientes()`: operaciones sin pagar, aportes pagados sin liquidar, liquidaciones abiertas —incluidos sus cobros—, regularizaciones propuestas, créditos con saldo y reembolsos sin ejecutar). Guarda `tienda_config_moneda_guardia`. |
| Historia | Nada se convierte: cada liquidación histórica toma la moneda de sus pedidos y conserva sus importes; los cobros multimoneda de RC6/RC7 quedan tal cual. |
| Consulta | `tienda_monedas_resumen()` → `{activa, historicas, pendientes, cambio_permitido}`; la web muestra el motivo del bloqueo y avisa si hay historia en otra moneda. |

## 2. RC8-02 · Permisos financieros en el sistema granular central

**Análisis previo del sistema central** (sin cambios en su estructura): roles (`admin_roles` + `admin_role_permissions`),
asignaciones (`admin_role_assignments`), excepciones por persona (`admin_user_permission_overrides`), modo solo lectura y
superadministración (`user_roles`). RC7 había añadido un circuito paralelo (solicitudes y autorizaciones de dos personas,
`admin_permisos_financieros` y `admin_permiso_solicitudes`) y seis plantillas de perfil. RC8 retira ese circuito y las plantillas
y devuelve las seis claves financieras (`store_orders.confirm_payment`, `store_finance.refund|prepare|settle|receipts|export`)
al sistema central.

| Regla | Implementación |
|---|---|
| Solo el sistema central | Las claves financieras se asignan por rol o por excepción individual, como cualquier otra clave. Las RPC `admin_fin_*`, `admin_rol_desde_plantilla` y `admin_rol_diferencias` se eliminan. |
| Sin superadministradoras obligatorias | No se exige un número mínimo de superadministradoras ni roles nuevos. |
| Superadministración ≠ dinero | `admin_permiso_financiero_vigente` solo es verdadera para cuentas activas **no** superadministradoras; ninguna concesión automática. |
| Sin autoasignación | Guardas en todas las vías (RPC, API directa, clientes antiguos): `admin_guardia_fin_rol_permiso`, `admin_guardia_fin_asignacion` y `admin_guardia_fin_excepcion` impiden concederse claves financieras a uno mismo (por rol propio, asignación o excepción) y concederlas a superadministradoras. |
| Separación administración / dinero | Solo la superadministración gestiona roles, asignaciones y excepciones (`admin_assign_role`, `admin_guardar_*`, RLS), y nunca tiene claves financieras: quien concede no opera dinero y no caben concesiones recíprocas. |
| Nadie aprueba lo suyo | Al no existir solicitudes, nadie aprueba su propia autorización; las operaciones financieras mantienen la separación preparador ≠ validador (§4). |
| Auditoría | El historial inmutable de RC7 (`admin_permisos_historial`, sin UPDATE/DELETE/TRUNCATE) registra asignaciones, revocaciones, roles y excepciones. |
| Consulta | `admin_permisos_financieros_resumen()`: quién tiene cada clave y por qué vía (solo lectura, web). |

**Migración de datos.** Las autorizaciones vigentes de RC7 de cuentas activas no superadministradoras se convierten en
excepciones individuales con el mismo derecho, sin ampliarlo. Después se cierran con el motivo «Convertida en permiso granular
central (RC8-02)». Las solicitudes pendientes se cancelan con su motivo. Las plantillas sin asignar se eliminan; las asignadas
pasan a ser roles normales. Las autorizaciones de superadministradoras no se convierten (GOB-1): si una superadministradora debe
operar dinero, necesita una cuenta propia sin superadministración. Todo queda en el historial con origen `migracion_rc8`.

## 3. RC8-06 · Compensación simplificada

**Modelo:** `pendiente = max(esperado − recibido − ajustes autorizados, 0)` (`tienda_liquidacion_saldo`).

| Término | Definición |
|---|---|
| esperado | aporte neto de la liquidación (fórmulas aprobadas sin cambios). |
| recibido | cobros **validados** por una segunda persona (importe recibido; la comisión bancaria va aparte y no reduce lo recibido). |
| ajustes autorizados | regularizaciones aprobadas de tipo `diferencia` (justificada, con evidencia) y `credito_aplicado` (crédito a favor del vendedor). |
| exceso | recibido + ajustes − esperado, si es positivo; **nunca** cuenta como aporte. Debe tratarse (`exceso_devolucion` o `exceso_credito`) antes de cerrar. |

- **Sin FIFO.** Preparar una liquidación ya no consume créditos automáticamente: `aporte_neto` = bruto.
- **Créditos sin pérdida.** Un crédito se aplica con un ajuste manual `credito_aplicado` (importe ≤ min(pendiente, crédito
  disponible), justificación obligatoria). Lo propone una persona y lo aprueba otra. Al aprobarlo se consumen los créditos, del
  más antiguo al más reciente, en `tienda_ajuste_aplicaciones`; el exceso pasa a ser un crédito nuevo.
- **Cobros parciales**: siguen admitidos (estado `conciliada_parcial`).
- **Cierre**: solo sin pendiente ni exceso sin tratar, por una persona distinta de quien preparó. Si la liquidación se cubre solo
  con un crédito aplicado, el cierre no exige justificante bancario.
- **Doble validación** intacta (liquidación, cobro, ajuste). Los reembolsos siguen siendo **declarados** (REE-1).

## 4. Separación de funciones (sin cambios respecto a RC7)
Quien prepara una liquidación no la valida ni la cierra. Quien registra un cobro no lo valida. Quien propone un ajuste no lo
aprueba (solo puede retirarlo). Lo aplica la base de datos, no la interfaz.

## 5. RC8-03 · Administración móvil
`mobile/src/app/admin/tienda.tsx` + `mobile/src/components/tienda-gestion.tsx` + lógica pura `mobile/src/lib/tienda-gestion.ts`.
Pestañas: **Órdenes**, **Finanzas**, **Artículos**, **Vendedores**, **Categorías** y **Avisos**, visibles según los permisos
efectivos. Las mismas RPC y reglas que la web. Solo en la web: **administración de permisos** y **exportaciones**. Sin OTA ni
compilación nativa: el código queda en la rama privada. Detalle en `TIENDA-PARIDAD-WEB-MOVIL.md` §RC8.

## 6. RC8-04 / RC8-05 · Informes y avisos
Los informes avanzados se conservan. Solo cambia la presentación del saldo (esperado / recibido / ajustes / pendiente) y la
moneda de cada liquidación. Los avisos avanzados se conservan. Los correos de liquidación muestran la moneda de la liquidación
y la línea «Ajustes autorizados». Sin envíos reales: en local, `EMAIL_ALLOWLIST=@envio-bloqueado.invalid`.

## 7. Conservado / simplificado / retirado

| Conservado | Simplificado | Retirado (de la operativa; datos conservados) |
|---|---|---|
| Pedidos, reservas, vendedores, operaciones por vendedor | Moneda: una sola activa (DOP o EUR) | Tipos de cambio, convenciones y diferencias de cambio en cobros nuevos |
| Doble validación (liquidación, cobro, ajuste) | Saldo: esperado − recibido − ajustes = pendiente | Compensación automática FIFO al preparar |
| Cobros parciales, justificantes privados (URL de 60 s, JUS-1) | Créditos: ajuste manual `credito_aplicado` | Circuito de solicitudes/autorizaciones financieras de RC7 (RPC eliminadas; tablas como historia) |
| Reembolsos declarados (REE-1) | Permisos financieros: roles y excepciones del sistema central | Seis plantillas de perfil |
| Historial de permisos inmutable | Formulario de cobro: importe recibido + comisión opcional | Exigencia de varias superadministradoras |
| Informes avanzados, exportaciones (web), avisos avanzados | | |

## 8. Impacto en otros módulos de MCP930
- **Roles y permisos** (`admin.html`, `roles-admin.js`): las claves financieras se pueden elegir en roles y excepciones, con la
  nota «Financiero». El panel de RC7 pasa a ser un resumen de solo lectura más el historial. El resto de módulos no cambia.
- **Sin cambios**: eventos, devocionales, avisos push, galería, comunidad, autenticación y RLS de otros módulos (regresión RBAC
  completa en el informe final).
- **Edge Functions**: solo `send-store-notifications/plantillas.ts` (moneda y ajustes en el correo de liquidación).

## RC8.1 (2026-12-03) · Cambio en §2
La fila «Superadministración ≠ dinero» queda sustituida: `admin_permiso_financiero_vigente` ya no excluye a las superadministradoras.
**Ninguna clave se concede por serlo**: solo cuentan las concedidas explícitamente por otra persona (a una superadministradora, por
excepción individual desde la web). Las guardas impiden la autoasignación y ya no impiden conceder a otra superadministradora.
Detalle: `TIENDA-RC81-MATRIZ-PERMISOS-Y-SEGURIDAD.md`.
