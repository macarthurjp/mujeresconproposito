# Tienda Solidaria · RC6 · Auditoría de seguridad (§29)

Fecha: 2026-12-03. Alcance: migraciones `20261205100000`…`20261205130000`, Edge Functions de la tienda, administración web,
app móvil (solo lectura de lo financiero). Entornos: PostgreSQL local de pruebas y Supabase Docker desechable (127.0.0.1).
Ningún entorno remoto consultado. Producción: **NO-GO**.

## 1. Resultado
| Control | Resultado | Evidencia |
|---|---|---|
| RLS activado en **todas** las tablas `tienda*` (incluidas las 11 nuevas de RC6) | PASS | consulta `pg_class.relrowsecurity` (0 tablas sin RLS) |
| `anon` sin permisos sobre tablas `tienda*` | PASS | `information_schema.role_table_grants` (0 filas) |
| `anon` solo ejecuta `tienda_catalogo`, `tienda_orden_publica`, `tienda_publica_config` | PASS | `has_function_privilege` |
| `authenticated` sin INSERT/UPDATE/DELETE directo en tablas de RC6: toda escritura pasa por funciones con permisos | PASS | `role_table_grants` (0 filas); RC6-M09 (escritura directa rechazada) |
| Toda función `SECURITY DEFINER` fija `search_path = ''` | PASS | `pg_proc.proconfig` (0 sin fijar) |
| Ninguna función no volátil escribe (PostgREST las ejecuta en solo lectura) | PASS tras corrección | RC6-M24; defecto D-RC6-1 |
| Exigibilidad (DR-45): no se liquida lo no pagado/entregado, de otro vendedor o ya incluido; ni por API ni por escritura directa | PASS | RC6-M09; E2E real pasos 9-10 (3 intentos por API rechazados) |
| Autorización financiera explícita (DR-49); superadministrador solo con motivo ≥ 15 caracteres, auditado como `acceso_excepcional` | PASS | RC6-M20; E2E real «superadministrador» (sin motivo, motivo corto y motivo válido) |
| Preparar ≠ confirmar (`store_finance.prepare` / `store_finance.settle`) | PASS | RC6-M20 |
| Justificantes: bucket **privado**; solo INSERT y SELECT para `authenticated`; sin UPDATE/DELETE; ruta `{conciliaciones\|reembolsos}/{padre}/{uuid}.{ext}` verificada contra el registro; tipos PDF/JPG/PNG/WebP; ≤ 10 MB | PASS | RC6-M19 (emulado y real); E2E real: URL pública no sirve el archivo, consulta con URL firmada de 60 s y auditada (`justificante.consultado`) |
| Usuario de consulta: no reembolsa, no prepara, no da de alta vendedores, no exporta, no lee ni sube justificantes | PASS | E2E real «permisos: usuario de consulta» (5 RPC + subida + lectura) |
| El comprador nunca ve el aporte ni datos privados del vendedor (web, PDF, correo, respuesta de Edge, `tienda_orden_publica`) | PASS | RC6-M01; `plantillas.test.ts`; E2E real paso 12 (respuesta sin «aporte»); `tienda.spec.js` |
| Anónimo: sin acceso a liquidaciones ni a datos fiscales/contacto de vendedores | PASS | E2E real (0 filas) |
| Exportación Excel protegida contra inyección de fórmulas; importes como números | PASS | `celdaSegura`; `tienda-admin.spec.js` (§24); E2E real: ningún `<f>` en 7 informes |
| Auditoría de vendedores sin datos personales | PASS | RC6-M21 |
| Vendedores nunca se borran físicamente | PASS | trigger `tienda_no_borrar`; E2E real (DELETE con sesión no borra) |
| Datos de prueba sintéticos; correo no enviado (clave Brevo ficticia); Turnstile de prueba | PASS | `.env.funciones.e2e`; dominios `example.org` |

## 2. Permisos nuevos (catálogo)
`store_vendors.view`, `store_vendors.manage`, `store_finance.refund`, `store_finance.prepare`, `store_finance.settle` (etiqueta
actualizada), `store_finance.receipts`, `store_finance.adjust`. Semántica de `store_finance.adjust`: **solo consulta** de ajustes y saldos
de vendedores (las compensaciones son automáticas al preparar una liquidación; no hay ajuste manual en RC6).
Justificantes: subir exige `settle` (conciliación) o `refund` (reembolso); consultar exige `receipts` o `settle`.

**Acción del propietario (antes de usar RC6):** asignar EXPLÍCITAMENTE a los roles de tesorería `store_finance.refund`, `prepare`,
`settle`, `receipts`, `adjust` y `store_vendors.view/manage`. Sin ellos, solo el superadministrador puede actuar y cada acción le exige
un motivo auditado (DR-49).

## 3. Defectos de seguridad o robustez hallados en RC6
| ID | Defecto | Corrección | Prueba |
|---|---|---|---|
| D-RC6-1 | `tienda_reporte` (STABLE) audita la exportación → vía PostgREST, «read-only transaction»: la exportación desde la web fallaba siempre (no había fuga; había pérdida de función y la auditoría de exportación no se registraba) | Migración incremental `20261205130000` (`volatile`), sin cambiar lógica | RC6-M24; E2E real paso 17 |
| D-RC6-2 | M19 comprobaba el bucket con `authenticated` (no puede leer `storage.buckets` en Supabase real) y el borrado directo (Storage lo bloquea con su propio disparador) | Comprobación como `service` y ausencia de políticas DELETE/UPDATE/ALL | RC6-M19 en ambas pilas |

## 4. Riesgos residuales
- Las URL firmadas (60 s) pueden reenviarse dentro de ese plazo: riesgo bajo y aceptado (mismo modelo que Supabase Storage).
- Los justificantes no se pueden borrar ni desde la interfaz (por diseño); su retirada exigiría un procedimiento manual con service role.
- DR-10 (clasificación fiscal) pendiente: los informes no son documentos fiscales.

## RC8.1 (2026-12-03) · Autorización financiera de superadministradoras
Ser superadministradora no concede permisos financieros. Una superadministradora solo opera dinero con un permiso explícito
concedido por otra persona. Guardas de autoasignación en todas las vías y cierre de una carrera (TOCTOU) entre «añadir clave al
rol» y «asignarse el rol». La doble validación no cambia. Matriz, rutas evaluadas y límites (cuentas secundarias):
`TIENDA-RC81-MATRIZ-PERMISOS-Y-SEGURIDAD.md`.
**O-15 (aprobada 2026-12-03):** cuentas personales e intransferibles, sin cuentas compartidas ni secundarias, identidad verificada antes
de conceder permisos financieros, revisión mensual y revocación ante incumplimientos. Control organizativo (procedimiento P-PER);
ejecución administrativa pendiente.
