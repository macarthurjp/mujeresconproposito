# Tienda Solidaria · RC7 · Arquitectura, seguridad financiera y modelo de conciliación

Para el equipo técnico y quien audite el sistema. Describe lo que cambia en RC7 (DEC-1…DEC-7) sobre RC6. Todo control vive en la
base de datos (PostgreSQL/Supabase); la web y la app solo presentan. Migraciones incrementales:

| # | Migración | Contenido |
|---|---|---|
| 12 | `20261206100000_tienda_rc7_permisos.sql` | DEC-1 autorizaciones financieras de dos personas, historial inmutable de permisos, DEC-5 plantillas |
| 13 | `20261206110000_tienda_rc7_liquidaciones.sql` | DEC-2 ciclo de aprobación, DEC-3 cobros parciales y regularizaciones, reembolsos (estado de ejecución), informes y panel |
| 14 | `20261206120000_tienda_rc7_notificaciones.sql` | DEC-4 bandeja de salida transaccional de avisos a vendedores, reintento y reenvío |

## 1. DEC-1 · Seguridad financiera

**Claves financieras (6):** `store_orders.confirm_payment`, `store_finance.refund`, `store_finance.prepare`, `store_finance.settle`,
`store_finance.receipts`, `store_finance.export`.

- Solo se obtienen con una **autorización financiera vigente** (`admin_permisos_financieros`), nacida de una **solicitud aprobada**
  (`admin_permiso_solicitudes`). Ni el superadministrador, ni un rol, ni una plantilla, ni una excepción individual, ni un grupo
  heredado las conceden. `has_admin_module_permission`, `admin_user_has_permission` (Edge) y `tienda_permiso_explicito` aplican la
  misma regla: RLS, RPC, Storage, Edge Functions, web y móvil quedan cubiertos por la misma función.
- **Dos personas:** solicita un superadministrador; aprueba **otro** superadministrador que no es ni quien solicita ni quien recibe
  (restricción `admin_solicitud_dos_personas` también frente a `service_role`). El intento de autoaprobación no lanza error: se
  registra como `intento.autoaprobacion` (resultado «rechazado») y se informa a quien lo intentó.
- **Revocación inmediata** (una persona basta: reducir privilegios es seguro). Las comprobaciones se hacen en cada llamada contra las
  tablas: una sesión ya iniciada pierde el acceso en su siguiente operación. Revocar el acceso de la cuenta (`user_roles.is_revoked`)
  revoca también sus autorizaciones; restaurar el acceso NO las devuelve.
- **Sin vía excepcional:** `tienda_exigir_financiero(accion, excepcion)` conserva su firma (clientes antiguos), ignora el motivo y
  rechaza. DEC-1 sustituye la excepción de DR-49 (DR-49 se conserva en el historial de decisiones).
- **Bloqueos de autoasignación:** las claves financieras no pueden insertarse en `admin_role_permissions` ni en
  `admin_user_permission_overrides` (disparadores, cualquier origen); las tablas de autorización no tienen privilegios de escritura
  para `authenticated`; las plantillas son inmutables; la superadministración y los grupos heredados no conceden claves financieras.
- **Riesgo residual de gobernanza (no técnico):** dos superadministradores pueden aprobarse mutuamente, y un superadministrador
  puede crear otra cuenta de superadministrador. Se **señalan** (`alerta.aprobacion` con `aprobacion_reciproca` y
  `aprobador_superadmin_reciente` < 30 días) y quedan en el historial; impedirlos exige una decisión de gobernanza (ver informe final
  §33, alternativas G-1…G-3). No hay mecanismo oculto de emergencia.

### 1.1 Historial de permisos (`admin_permisos_historial`)
Persistente e inmutable (sin privilegios de escritura; disparadores que impiden UPDATE, DELETE y TRUNCATE incluso con
`service_role`). Registra: alta/baja de cuentas, superadministración concedida/retirada, grupos, acceso revocado/restaurado,
roles creados/modificados/eliminados, permisos añadidos/retirados de roles y plantillas, asignaciones y cambios de rol,
excepciones, solicitudes, aprobaciones, rechazos, cancelaciones, concesiones, revocaciones, intentos de autoaprobación y alertas.
Campos: actor (quien ejecuta/solicita), autorizador, afectado, rol, permisos antes/después, motivo, origen (`rpc:…`, `api_directa`,
`service_role`, `sistema`, `migracion_rc7`), resultado y detalle. Lectura: superadministración o `roles_audit.view`.

### 1.2 Clientes antiguos (DR-40/DR-41)
`admin_save_role_permissions` y `admin_save_user_overrides` (app publicada) ya no tocan claves `store_*` ni `roles_audit.*`: las
conservan tal cual. La web usa `admin_guardar_permisos_rol` / `admin_guardar_excepciones` (rechazan claves financieras).

## 2. DEC-5 · Plantillas de perfil
Seis roles `es_plantilla` inmutables: 1 Superadministración general (sin claves financieras), 2 Responsable de tienda,
3 Responsable de pedidos, 4 Tesorería: preparación, 5 Tesorería: validación, 6 Auditor/Consultor. Cada una lista sus
`permisos_financieros_sugeridos` (que se **solicitan** aparte). `admin_rol_desde_plantilla` crea un rol personalizable;
`admin_rol_diferencias` muestra lo añadido/retirado frente a la plantilla. Ninguna combinación elude DEC-1/2/3: la doble validación
se decide por la identidad de la persona, no por su rol.

## 3. DEC-2 · Doble validación y ciclo de la liquidación

```
preparada (pendiente de validación) ─validar (otra persona)→ validada ─cobros/regularizaciones validados→ conciliada_parcial
   │   ▲                                   │                                                          │
   │   └─reenviar (si nada cambió)─ devuelta ◀─ devolver (motivo) · modificación material (reembolso)   │
   └─descartar→ descartada                                                     cerrar (otra persona) ─┴→ confirmada
```
- Quien prepara (o reenvía) **nunca** valida ni cierra (`tienda_liq_exigir_otra_persona` + restricción `tienda_liq_dos_personas`).
  Quien registra un cobro no lo valida (`tienda_conc_dos_personas`); quien propone una regularización no la aprueba
  (`tienda_reg_dos_personas`). No hay excepción por importe.
- **Modificación material:** un reembolso sobre una operación incluida en una liquidación viva sin cobros la pasa a «devuelta»
  (auditoría `liquidacion.invalidada`); con cobros o regularizaciones en curso, el reembolso se rechaza. Una liquidación devuelta solo
  se reenvía si su aporte sigue vigente; si no, se descarta y se prepara otra.
- **Inmutabilidad:** importes y autoría fijos; transiciones permitidas explícitas; confirmada/descartada congeladas (también para
  `service_role`). Las correcciones posteriores son operaciones compensatorias (ajustes/créditos).
- **Concurrencia:** bloqueo de fila en cada transición; la segunda confirmación simultánea recibe «ya está cerrada» (un solo registro
  de auditoría y un solo aviso). Probado con sesiones paralelas (RC7-C05).
- Liquidaciones confirmadas antes de RC7: `doble_validacion = false` (registro histórico; no se inventan aprobaciones).

## 4. DEC-3 · Conciliación parcial

Cada **cobro** (`tienda_conciliaciones`, un registro por cobro) guarda fecha, liquidación (y vendedor), importe, moneda, referencia,
método, justificante, quien lo registró y su validación (`registrada` → `validada`/`rechazada`, o `anulada` con motivo).

| Concepto | Fórmula (DOP, aritmética `numeric` exacta) |
|---|---|
| Esperado | `aporte_neto` de la liquidación (no cambia por el tipo de cambio) |
| Validado | Σ `equivalente_dop` de cobros validados (= bruto × tipo efectivo, redondeo a 2 decimales) |
| En validación | Σ de cobros registrados pendientes |
| Regularizado | Σ regularizaciones «diferencia» aprobadas |
| Pendiente | máx(esperado − validado − regularizado, 0) |
| Exceso | máx(validado − esperado, 0) — **nunca** se apropia como aporte |
| Exceso pendiente | exceso − Σ regularizaciones de exceso aprobadas (devolución o crédito a favor del vendedor) |
| Comisiones / diferencias de cambio | Σ de los cobros validados, informativas (quién las soporta: DR-10, Q6) |

**Cierre** solo con pendiente 0, exceso pendiente 0, sin cobros por validar ni regularizaciones por aprobar, y con al menos un cobro
validado (o una regularización aprobada) con justificante si el esperado > 0. Casos A-E probados (RC7-C01…C03).

**Regularizaciones** (`tienda_regularizaciones`): `diferencia` (≤ pendiente), `exceso_devolucion` o `exceso_credito` (≤ exceso
pendiente; el crédito se compensa FIFO como los de RC6). Motivo ≥ 15 caracteres, justificante obligatorio para aprobar, una sola en
curso por liquidación, importe revalidado al aprobar, aprobación por otra persona con `settle`.

Las fórmulas de línea, reembolso (fracción acumulada) y compensación FIFO **no cambian** (casos financieros 20/20).

## 5. Reembolsos
Sin cambios de cálculo. Estado de ejecución presentado como declaración: `pendiente_ejecucion`, `declarado_ejecutado_sin_evidencia`,
`declarado_ejecutado_con_evidencia`. No existe «verificado» (requeriría integración bancaria o un procedimiento autorizado: propuesta
en el informe final, no implementada). Doble validación de reembolsos: **no** implantada (no aprobada; propuesta documentada).

## 6. DEC-4 · Avisos a vendedores
- **Bandeja de salida transaccional:** disparadores DIFERIDOS (al confirmar la transacción) insertan el aviso con una instantánea
  limitada a ese vendedor. Transacción revertida = sin aviso. Clave única por evento (sin duplicados); un fallo al registrar el aviso
  se audita y nunca impide el pedido.
- **Eventos:** pedido nuevo (pendiente de pago), pago registrado, cancelación, expiración, prórroga, reembolso, liquidación validada
  (no al prepararse: aún puede devolverse), aporte recibido (cobro validado), liquidación cerrada y ajuste aprobado.
- **Destinatario:** solo `tienda_vendedores.contacto_email`. Sin correo → «omitida» (contacto manual por WhatsApp, enlace `wa.me`
  sin importes).
- **Envío:** `send-store-notifications` reclama la cola de forma atómica (`for update skip locked`), envía con Brevo y registra
  «aceptada por Brevo» con su identificador (no «entregada»: DR-30). La web pide procesar la cola tras cada acción
  (`{"pendientes": true}`); nunca crea avisos. Reintento solo de fallidos; reenvío manual = fila nueva enlazada, con motivo y auditoría.
- **Privacidad:** sin correo del comprador, sin observaciones, sin datos de otros vendedores, sin enlaces con tokens, sin adjuntos.

## 7. DEC-6 · Tienda inactiva
`tienda_config.activa` (por defecto `false`) se comprueba en `tienda_crear_orden`; el checkout directo por la API también pasa por ella
y las tablas no admiten escrituras anónimas. Ninguna migración RC7 activa la tienda (probado: RC7-A01 y recuperación §38).

## 8. Funciones compartidas (§28)
`_shared` difiere de `main` en `email.ts` (lista blanca de Staging: inerte en producción, sin `EMAIL_ALLOWLIST`), `site.ts` (nuevo) y
`turnstile.ts` (`humanoValido`, nueva exportación). Solo las importan las funciones de la tienda. Cada Edge Function se empaqueta con
su copia de `_shared`: **solo hay que desplegar** `form-fallback-token`, `submit-store-order` y `send-store-notifications`. Las otras
16 funciones no necesitan redespliegue (corrige la estimación conservadora del plan RC6). RC7 aisló el envío a vendedores en
`send-store-notifications/cola-vendedores.ts` (sin tocar `_shared`).
