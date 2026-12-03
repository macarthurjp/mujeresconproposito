# A3 · Responsables financieros: matriz de designación y permisos

Plantilla **sin personas reales ni permisos asignados**. Usa solo los permisos granulares que ya existen en «Roles y permisos» (web).
No crea roles nuevos en el sistema: los perfiles del §2 son combinaciones sugeridas de permisos existentes.

Reglas aplicables:
- DEC-O2/O3: responsabilidades flexibles, sin aprobar lo propio.
- DEC-SA: a una superadministradora, solo permisos explícitos concedidos por otra persona.
- O-15: cuentas personales e identidad verificada.

Detalle técnico: `TIENDA-RC81-MATRIZ-PERMISOS-Y-SEGURIDAD.md`.

## 1. Permisos de la Tienda Solidaria (nombres tal como aparecen en la web)

| Permiso (clave) | En la web | ¿Financiero? | Comentario |
|---|---|---|---|
| `store_orders.confirm_payment` | Confirmar pagos | **Sí** | Marca como pagada la parte de un vendedor |
| `store_finance.refund` | Registrar reembolsos | **Sí** | Reembolso total (y parcial excepcional, solo en la web) |
| `store_finance.prepare` | Preparar liquidaciones | **Sí** | Prepara liquidaciones, registra cobros y propone ajustes |
| `store_finance.settle` | Confirmar liquidaciones y registrar conciliaciones | **Sí** | Valida y cierra lo que preparó **otra** persona |
| `store_finance.receipts` | Consultar justificantes | **Sí** | Abre justificantes privados (enlace de 60 s, auditado) |
| `store_finance.export` | Exportar reportes | **Sí** | Excel/PDF (solo web) |
| `store_finance.view` / `contributions` / `adjust` | Consultar reportes / aportes / ajustes | No | Consulta |
| `store_orders.view` / `status` / `cancel` / `deliver` | Consultar / estados / cancelar / entregas | No | Gestión de pedidos |
| `store_vendors.view` / `manage` | Consultar / gestionar vendedores | No | Alta y edición de vendedores |
| `store_articles.*` | Ver, crear, modificar, desactivar, publicar | No | Catálogo |
| `store_settings.params` / `recipients` | Parámetros / destinatarios | No | Configuración de la tienda (moneda DOP) |
| `roles_audit.view` | Consultar historial de permisos | No | Auditoría y revisión mensual |

## 2. Perfiles de función sugeridos (combinaciones de permisos existentes)

| Función | Permisos | Mínimo de personas |
|---|---|---|
| Pedidos | órdenes: consultar, estados, entregas, cancelar; **confirmar pagos** | 1 |
| Tesorería · preparación | finanzas: consultar, aportes, ajustes; **preparar**; **justificantes**; órdenes: consultar | 1 |
| Tesorería · validación | finanzas: consultar, aportes, ajustes; **confirmar liquidaciones**; **justificantes**; órdenes: consultar | 1, **distinta** de la de preparación |
| Reembolsos | **registrar reembolsos**; **justificantes**; órdenes: consultar | 1 (puede ser la de preparación) |
| Auditoría / consulta | finanzas: consultar, aportes, ajustes; **exportar**; **justificantes**; historial de permisos | 1 (opcional) |
| Catálogo y vendedores | artículos; vendedores; órdenes: consultar | 1 |

**Separación de responsabilidades (obligatoria):**
- Hacen falta al menos **dos personas distintas** con permisos financieros: una que prepara y otra que valida.
- Una persona puede tener «preparar» y «validar» a la vez solo si existe **otra** que valide lo suyo. El sistema impide de todos modos
  que valide, cierre o apruebe lo que ella misma preparó, registró o propuso.
- Quien concede los permisos (una superadministradora) no se los concede a sí misma. Si una superadministradora debe operar dinero,
  se los concede **otra** superadministradora.

## 3. Matriz de designación (una fila por persona y concesión)

| # | Persona (nombre) | Cuenta (correo personal) | ¿Superadministradora? | Función | Permisos financieros concedidos | Otros permisos | Vía (rol / excepción) | Concedido por | Fecha | Motivo registrado | Identidad verificada (cómo y por quién, sin datos del documento) | Separación comprobada (valida otra persona) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | | | ☐ | | | | | | | | | ☐ |
| 2 | | | ☐ | | | | | | | | | ☐ |
| 3 | | | ☐ | | | | | | | | | ☐ |

## 4. Procedimiento de concesión (resumen de P-PER)
1. El propietario designa a la persona y su función (fila del §3).
2. Quien va a conceder **verifica la identidad** (documento, presencial o por videollamada) y comprueba que la cuenta es **personal**:
   una por persona, sin cuentas compartidas ni secundarias (O-15).
3. Una superadministradora **distinta** de la persona:
   - para una cuenta normal, crea o elige un rol con esos permisos y lo asigna, o añade una excepción individual;
   - para otra superadministradora, usa la sección «Superadministradoras · permisos financieros explícitos».
   El motivo incluye la designación y cómo se verificó la identidad.
4. Comprobar en «Permisos financieros · Tienda Solidaria» que la persona aparece con la vía y el autor correctos.

## 5. Revocación

| Persona | Permisos retirados | Retirado por | Fecha | Motivo (fin de función / incumplimiento confirmado / otro) |
|---|---|---|---|---|
| | | | | |

- La retirada la hace **otra** superadministradora, con motivo, y tiene efecto en la **siguiente** operación.
- Retirar los permisos **antes** de cambiar el rol de la persona o de revocar o restaurar su acceso (restaurar el acceso devuelve sus
  permisos explícitos).

## 6. Revisión mensual (O-15)

| Mes | Revisado por | Cuentas con permisos financieros | Cada cuenta = una persona distinta verificada | Quién concedió cada permiso (coincide con §3) | Separación vigente | Incidencias / revocaciones | Archivo de la revisión |
|---|---|---|---|---|---|---|---|
| | | | ☐ | ☐ | ☐ | | |

Fuentes:
- resumen «Permisos financieros · Tienda Solidaria»: persona, permiso, vía, quién concedió, alta de la cuenta;
- historial de permisos del mes.

Exportar o capturar ambos y archivarlos en una ubicación privada.

## 7. Designación aprobada por el propietario (O-2/O-3, 2026-12-03)
**Decisión aprobada; ejecución pendiente.** Ningún permiso real está asignado y ninguna identidad está verificada.
- **Personas:** las **dos superadministradoras** de MCP930, con responsabilidades **flexibles**. Ambas pueden preparar operaciones
  y aprobar las de la otra.
- **Concesión:** cada una concede a la **otra**, desde la web, los permisos financieros explícitos que corresponda. Normalmente
  «Preparar», «Confirmar liquidaciones», «Justificantes» y, si procede, «Confirmar pagos», «Registrar reembolsos» y «Exportar». Lo
  hace con motivo y tras verificar su identidad (O-15). Nadie se concede nada a sí misma.
- **Separación:** el sistema impide validar, cerrar o aprobar lo propio. Lo que prepara una lo valida la otra.
- **Consecuencia operativa:** si una no está disponible, nada de lo que haya preparado la otra puede validarse hasta su regreso. Si
  hace falta continuidad, el propietario puede designar a una tercera persona con permisos granulares.
- **Responsabilidades compartidas entre ambas:**
  - revisión mensual de créditos y avisos a los 90 días (O-12, A4 §4-§5);
  - supervisión de Brevo y de los avisos (O-6);
  - revisión mensual de permisos (§6).
- **Reembolsos parciales:** no se autorizan mientras no haya un profesional contable externo (O-14).
