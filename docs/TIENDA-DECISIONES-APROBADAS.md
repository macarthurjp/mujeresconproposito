# Tienda Solidaria · Decisiones aprobadas (Fase 3)

Sustituye a `TIENDA-DECISIONES-PENDIENTES.md`. Aprobadas por Jean Pierre; no se vuelven a consultar.

| ID | Decisión | Implementación |
|---|---|---|
| DR-06 | Reserva de 72 h, configurable y prorrogable | `tienda_config.reserva_horas` (def. 72), trigger de inserción, `tienda_prorrogar_reserva`, `tienda_expirar_reservas` (migración `20261203100000`) |
| DR-07 | Administración completa de artículos en la app, con imágenes y variantes | `mobile/src/app/admin/tienda-articulo.tsx` + `lib/tienda-articulos*.ts` |
| DR-08 | WhatsApp por enlace `wa.me`, sin API | Web y app; mensaje exacto; solo si hay número válido |
| DR-09 | Exportar reportes solo en web; en la app solo se ven | Sin exportación en la app (intencional) |
| DR-10 | Redondeo por línea a 2 decimales. **Validación contable PENDIENTE** | Ver `TIENDA-VALIDACION-FINANCIERA.md`. Sin factura fiscal, NCF ni e-factura |
| DR-11 | Configuración general solo en web | Sin pantalla de parámetros en la app (intencional) |
| DR-12 | Docker/Supabase local primero, staging después | Ver `TIENDA-SUPABASE-LOCAL.md` y `TIENDA-STAGING-Y-RECUPERACION.md` |
| DR-13 | Estrategia de baseline A: baseline estructural nuevo + migraciones posteriores a su fecha de corte; historial intacto; nunca `migration repair` | `TIENDA-BASELINE-INVENTARIO.md` §5 (la ejecución espera el volcado estructural) |
| DR-14 | Acceso a producción solo estructural y de lectura; sin datos personales/financieros | `supabase/scripts/volcado_estructural.sh` + `revisar_volcado.py` |
| DR-15 | Branch/commit/push solo a `feature/tienda-solidaria` en repositorio **privado**; nunca main, merge, PR ni force push | Push BLOQUEADO mientras el repo siga público (verificado en 4A-R) |
| DR-16 | Continuar en el computador del propietario | `TIENDA-ACCIONES-PENDIENTES-PROPIETARIO.md` |

## Registro de ejecución (sin decisiones nuevas)
- 2026-12-02: **DR-14 ejercida**: volcado estructural de solo lectura de producción, fuera del repo, revisado (APTO). Nada modificado en producción.
- 2026-12-02: **DR-13**: estrategia A validada en local con el volcado real (ver `TIENDA-RECONCILIACION-BASELINE.md`); versionar el baseline queda pendiente de que el repo sea privado.
- **DR-15**: push sigue BLOQUEADO (el repositorio continúa **público**, verificado 2026-12-02). Commits solo locales.

## Decisiones adicionales (Fase 4A-FINAL, 2026-12-02)
| ID | Decisión | Ejecución |
|---|---|---|
| DR-17 | Liberación segura de espacio (cachés, temporales, imágenes Docker verificadas). Excluye datos de proyectos, respaldos, volúmenes y archivos personales | Hecha: `TIENDA-LIMPIEZA-ALMACENAMIENTO.md` |
| DR-18 | Hacer privado el repo solo si se demuestra que no afecta sitio, Pages, automatizaciones ni costes | **No ejecutada**: Pages sirve mcp930.org desde `main` y el plan no es verificable (`TIENDA-AUDITORIA-GITHUB.md`). Push sigue bloqueado |
| DR-19 | Conservar `user_roles_role_backup_20260904` intacta; no bloquea la tienda | Respetada: ninguna consulta, cambio ni copia |
| DR-20 | Leer solo metadatos del bucket `mcp930-images` | Hecha: público, sin límite de tamaño ni tipos MIME |

## Fase 4A-CLOSE + 4B (2026-12-02)
| ID | Decisión | Ejecución |
|---|---|---|
| DR-21 | Repositorio privado independiente (sustituye hacer privado el público) | Hecho: `macarthurjp/mcp930-development`, Actions desactivado, solo la rama de la tienda |
| DR-22 | Cerrar la Fase 4A (flujo web real, actualización real, regresión) | Hecho (`TIENDA-CIERRE-DEFINITIVO-FASE4A.md`) |
| DR-23 | Staging solo si es gratuito | **No creado**: plan no verificable (`TIENDA-STAGING-COSTES.md`) |
| DR-24 | Brevo/Turnstile de prueba solo en Staging | Preparado (protecciones con pruebas); envío/widget reales bloqueados |

## Fase 4B-DOCKER (2026-12-02)
DR-23 **sustituida**: Staging en Supabase Cloud descartado; Staging Docker local `mcp930-tienda-staging-local` (sin coste). DR-24 se ejerce solo
desde Staging Docker (Turnstile con claves oficiales de prueba; Brevo bloqueado sin credenciales).

## Fase final · Aceptación técnica y RC1 (2026-12-02)
| DR | Decisión | Estado |
|---|---|---|
| DR-25 | Staging Docker local es el entorno de preproducción definitivo | Aplicado: `mcp930-tienda-staging-local` (API 55321) |
| DR-26 | Compilaciones y pruebas nativas locales gratuitas (simuladores/emuladores; sin EAS, publicación ni certificados) | iOS simulador: compra real OK (`TIENDA-VALIDACION-IOS.md`); Android: BLOCKED por disco (`TIENDA-VALIDACION-ANDROID.md`) |
| DR-27 | Avanzar Brevo y Turnstile al máximo sin credenciales reales | Contrato Brevo 8/8, API real alcanzada con clave ficticia (rechazada); Turnstile de prueba en app nativa OK (`TIENDA-INTEGRACIONES-ESTADO-FINAL.md`) |
| DR-28 | Dossier contable | Entregado (4 documentos, 20 casos del sistema). **DR-10 sigue PENDIENTE DE VALIDACIÓN CONTABLE EXTERNA** |
| DR-29 | Auditoría final, RC1, respaldo, rollback, checklist | Hecho (`TIENDA-RELEASE-CANDIDATE.md`, `TIENDA-AUDITORIA-FINAL.md`). Producción **NO-GO** |
| DR-30 | Brevo: revisión **manual** de registros en el lanzamiento; sin webhook ni conciliación automática; sin permisos ni dependencias nuevas | `TIENDA-BREVO-PROCEDIMIENTO-OPERATIVO.md`; panel: «aceptada por Brevo» + aviso (RC4) |
| DR-31 | Limpieza de almacenamiento selectiva y segura | Solo `android/app/build/intermediates` (1,1 GB); `TIENDA-ALMACENAMIENTO-CIERRE.md` |
| DR-32 | Validación móvil local, sin compilaciones remotas ni publicación | iOS simulador PASS (compilación reutilizada, sin cambios nativos); Android BLOCKED por disco |
| DR-33 | Regresión definitiva; commits/push solo al repo privado | 19/19 PASS, 722 (`TIENDA-REGRESION-DEFINITIVA.md`); RC4 |
| DR-34 | F-RC4-2: investigar y corregir con causa raíz demostrada antes del lanzamiento (no basta repetir) | `TIENDA-ESTABILIDAD-F-RC4-2.md`: 4 causas, reproducción determinista, corrección de producto (RC5) y de pruebas |
| DR-35 | Staging restringido a la máquina local por defecto; acceso temporal solo para dispositivos físicos | `staging_local.sh` (127.0.0.1 + verificación), `staging_dispositivo.sh` (reenvío temporal limitado); `TIENDA-STAGING-SEGURIDAD.md` |
| DR-36 | Preservar el historial de migraciones; correcciones incrementales; recuperación que conserve datos | Política en `TIENDA-PLAN-ROLLBACK.md`; ninguna migración histórica modificada |
| DR-37 | Conservar `user_roles_role_backup_20260904` sin consultar, modificar ni trasladar | Ningún script la referencia; evaluación aplazada |
| DR-38 | Orden: web → estabilización → iOS → Android (no es autorización de despliegue) | Fases W1-W3 / M1-M4 en `TIENDA-PLAN-DESPLIEGUE-PENDIENTE.md`; compatibilidad en `TIENDA-COMPATIBILIDAD-LANZAMIENTO-WEB.md` |
| DR-39 | Revocar la clave Brevo de Staging cuando ya no haga falta; nunca claves de producción | Ya no hace falta (las pruebas pendientes usan clave ficticia); revocación por la propietaria en el panel de Brevo (`TIENDA-BREVO-PROCEDIMIENTO-OPERATIVO.md` §8) |

## Reglas de negocio financieras del propietario P01-P17 (2026-12-03)
Aprobadas por el propietario como **reglas de negocio**; **no** son validación fiscal profesional (DR-10 sigue PENDIENTE). Texto,
compatibilidad con RC5 y evidencia: `TIENDA-DECISIONES-FINANCIERAS-P01-P17.md`. RC5 no se modifica (congelada).

**DR-40…DR-43:** registradas en la directiva RC6 (ver más abajo, «Fase RC6»). La acción O-1 queda cerrada.

### Propuestas de la validación contable RC5 (históricas: DR-44…DR-46 fueron APROBADAS con otro alcance en la directiva RC6)
| ID | Tema | Recomendación |
|---|---|---|
| DR-44 (propuesta) | Identificación del vendedor y liquidación por vendedor (P03, P04, P06, P11) | A: convención de SKU + libro externo; un solo vendedor o multivendedor liquidado al completo |
| DR-45 (propuesta) | Impedir en el sistema liquidar órdenes no entregadas (P10) | A: procedimiento E |
| DR-46 (propuesta) | Reembolso parcial y compensación de ajustes (P12) | A: procedimientos R y C |

## Fase RC6 (2026-12-03) — decisiones registradas y autorizadas por el propietario
El propietario autoriza expresamente DR-44 a DR-51 y las modificaciones funcionales necesarias. Se mantienen DR-01…DR-39 y P01-P17.
**No se modifican las fórmulas financieras aprobadas.** DR-10 y la clasificación fiscal siguen PENDIENTES. Producción: **NO-GO**.

| ID | Decisión | Implementación / evidencia |
|---|---|---|
| DR-40 | Los permisos de la tienda se gestionan solo desde la web | `roles-admin.js` (módulos `store_*`, incluidos `store_vendors` y los nuevos de `store_finance`); el móvil no administra permisos |
| DR-41 | Sin exposición OTA prematura | Ninguna publicación OTA, App Store ni Google Play en RC6 |
| DR-42 | RC5 congelada salvo cambios autorizados | RC6 = migraciones incrementales `20261205*`; ninguna migración de RC5 modificada |
| DR-43 | Responsable de la revisión manual de Brevo: aplazado | Sin cambios; envíos reales prohibidos (clave ficticia en todas las pruebas) |
| DR-44 | Módulo de vendedores en la base de datos | `20261205100000_tienda_rc6_vendedores.sql`: alta, edición, activación/desactivación con motivo; nunca borrado; sin portal de vendedor |
| DR-45 | Impedir técnicamente liquidar operaciones no pagadas y entregadas | `tienda_liquidacion_preparar` / `tienda_liquidables` solo admiten operaciones pagadas y entregadas del mismo vendedor (RC6-M09; E2E real pasos 9-10) |
| DR-46 | Reembolsos parciales y compensación de ajustes en liquidaciones futuras | `tienda_reembolsar` (líneas, unidades o importe; fracción acumulada) y `tienda_reembolsar_total`; crédito a favor del vendedor compensado FIFO, nunca entre vendedores |
| DR-47 | Carrito único con seguimiento independiente por vendedor | `tienda_orden_vendedores` (operación por vendedor, referencia `PEDIDO-Vnnnn`); estado del pedido derivado |
| DR-48 | Justificantes manuales DOP/EUR, tipos de cambio y comisiones | `tienda_conciliaciones` + bucket privado `tienda-justificantes` (URL firmada 60 s, lectura auditada) |
| DR-49 | Autorización financiera explícita; intervención del superadministrador auditada | `tienda_exigir_finanzas`/`tienda_permiso_explicito`: sin permiso explícito, motivo ≥ 15 caracteres y `acceso_excepcional` en la auditoría |
| DR-50 | Informes y exportaciones ampliados | `tienda_reporte(p_tipo)`: 9 informes; Excel/PDF desde la web, con protección contra fórmulas; cada exportación auditada |
| DR-51 | Preservar RC5; fase correctiva limitada | Pedidos RC5 convertidos en operaciones «legado» sin cambiar importes; rollback generado de RC6 → RC5 (`supabase/rollbacks/tienda_rc6.down.sql`) |

Defectos hallados y corregidos en RC6 (sin cambiar fórmulas): ver `TIENDA-RC6-INFORME-FINAL.md` §Defectos.

## Fase RC7 (2026-12-03) · DEC-1…DEC-7 aprobadas expresamente por el propietario
Prevalecen sobre cualquier comportamiento anterior incompatible. Las decisiones anteriores se conservan sin reescribirlas: DEC-1
**modifica** la excepción del superadministrador de DR-49; DEC-2 **añade** un control obligatorio a P17.

| ID | Decisión | Implementación |
|---|---|---|
| DEC-1 | Permisos financieros explícitos; sin autoasignación unilateral; auditar asignaciones y revocaciones | `20261206100000_tienda_rc7_permisos.sql`: autorizaciones de dos personas, historial inmutable, sin vía excepcional (`TIENDA-RC7-ARQUITECTURA-Y-MODELO.md` §1) |
| DEC-2 | Doble validación: quien prepara no confirma, sea cual sea su rol | `20261206110000_tienda_rc7_liquidaciones.sql`: ciclo preparada → validada → (parcial) → confirmada; restricciones de dos personas |
| DEC-3 | Conciliación parcial; cierre solo tras pago completo o regularización autorizada y auditada | Cobros con validación, saldo pendiente, exceso no apropiado, regularizaciones aprobadas por otra persona |
| DEC-4 | Avisos automáticos por correo a vendedores, seguimiento, reenvío autorizado y WhatsApp manual | `20261206120000_tienda_rc7_notificaciones.sql` + `send-store-notifications/cola-vendedores.ts`; pestaña «Avisos» |
| DEC-5 | Seis perfiles como plantillas personalizables; responsables designados antes del lanzamiento | Plantillas inmutables + `admin_rol_desde_plantilla`; designación de personas: acción del propietario |
| DEC-6 | Tienda inactiva para operaciones reales hasta resolver lo contable, completar el UAT y los requisitos | `tienda_config.activa = false`; ninguna migración la activa; activación solo con autorización expresa |
| DEC-7 | Desarrollo en el repositorio privado; integrar solo archivos autorizados tras correcciones, UAT, validación contable, respaldo y autorización | `TIENDA-RC7-INVENTARIO-INTEGRACION.md` (solo preparación) |

DR-01…DR-05: **no documentadas** en ninguna fuente del proyecto (ver `TIENDA-RC7-INFORME-FINAL.md` §15). No se reconstruyen.

## Decisiones del propietario tras el cierre de RC7 (2026-12-03)
Registradas sin modificar RC7 (`3bef61c`). Se aplicarán en la fase de simplificación definitiva **RC8** cuando se autorice.

| ID | Decisión | Efecto |
|---|---|---|
| GOB-1 | **Gobernanza simplificada con el sistema de permisos granulares existente de MCP930.** No crear roles nuevos obligatorios ni exigir dos o tres superadministradoras activas. Los permisos financieros específicos se asignan a las personas autorizadas. Se mantiene: impedir la autoasignación de permisos financieros; auditar asignaciones y revocaciones; impedir que una persona apruebe su propia autorización financiera; doble validación obligatoria de liquidaciones entre dos personas distintas, independientemente de su rol; ningún permiso financiero automático por ser superadministradora. | Sustituye a G-1/G-2 (`TIENDA-ACCIONES-PENDIENTES-PROPIETARIO.md`). RC7 sigue exigiendo hoy solicitud + aprobación por otra superadministradora; el diseño simplificado se define y prueba en RC8. |
| REE-1 | Reembolsos: «Marcar ejecutado» se mantiene como **declaración con justificante** de una sola persona (sin doble validación). | Propuesta de doble validación de reembolsos **descartada**. Salvedad S-09 aceptada con revisión mensual. |
| JUS-1 | Se **acepta** la URL firmada de 60 s para consultar justificantes (lectura auditada y solo con autorización financiera). | Salvedad S-05 aceptada. |
| DR-ANT | DR-01…DR-05: **antecedentes no localizados**. No se afirma que nunca existieran ni se inventa su contenido; la primera decisión formal localizada y documentada es **DR-06**. Los requisitos funcionales y técnicos actualmente aprobados son la fuente de referencia oficial. No se dedica más tiempo a reconstruirlas salvo que aparezca un requisito funcional relevante no cubierto. | No bloquea el cierre de RC7 ni el lanzamiento. |

## Fase RC8 (2026-12-07) · simplificación definitiva autorizada por el propietario
Directiva «MCP930 — RC8: Simplificación definitiva de la Tienda Solidaria» (autorización expresa de ejecución autónoma en local).
- **RC8-01** Moneda única DOP o EUR, sin conversiones; historia sin convertir; cambio bloqueado con operaciones pendientes.
- **RC8-02** Permisos financieros solo con el sistema granular central (ejecuta GOB-1): sin plantillas ni circuito paralelo, sin
  superadministradoras obligatorias, sin concesión automática a superadministradoras, sin autoasignación, auditoría completa,
  preparador ≠ validador. **No hubo que consultar la autoridad inicial**: la superadministración (ya existente) asigna los permisos y
  nunca puede tenerlos, así que se puede establecer sin riesgo.
- **RC8-03** Administración móvil completa salvo permisos y exportaciones (solo web). Sin OTA, publicación ni compilación.
- **RC8-04 / RC8-05** Informes y avisos avanzados conservados; solo se adapta lo afectado por la moneda y la simplificación.
- **RC8-06** Compensación simplificada: esperado, recibido, ajustes autorizados, pendiente; sin FIFO; créditos por ajuste manual de
  dos personas; exceso nunca es aporte.
- Siguen vigentes GOB-1, REE-1, JUS-1 y DR-ANT. **Alcance congelado tras RC8 (no habrá RC9). Producción: NO-GO.**

## Decisiones operativas del propietario sobre DR-10 (2026-12-03) — APROBADAS por el propietario
**Son decisiones de gestión del propietario, no dictámenes profesionales.** DR-10 sigue ABIERTO: los aspectos contables y
fiscales de cada decisión quedan sujetos al dictamen (`TIENDA-DOSSIER-CONTABLE-DEFINITIVO-ES.md` / `-FR.md`). RC8 no cambia
(commit funcional `10a0186`). Compatibilidad con RC8: `TIENDA-CIERRE-DOCUMENTAL-DR10.md`.

| ID | Pregunta | Decisión del propietario | Pendiente de validación profesional |
|---|---|---|---|
| DEC-Q5 | Q5 moneda | **DOP** (peso dominicano). Sin conversiones internas ni operativa multimoneda. | Registro en la contabilidad de MCP930 (Luxemburgo) de los aportes recibidos en DOP |
| DEC-Q6 | Q6 comisiones | Las comisiones bancarias las asume **íntegramente el vendedor**; MCP930 debe recibir la **totalidad** del aporte acordado. Se incorpora al acuerdo de colaboración con los vendedores. | Registro contable de cualquier comisión cargada a MCP930; redacción contractual (RC8-1) |
| DEC-Q4 | Q4 créditos | Revisión administrativa **mensual**; notificación **manual** al responsable cuando un crédito alcance **90 días** sin aplicarse; **sin caducidad automática**; se mantienen la aplicación manual y la doble validación. | Tratamiento contable de la compensación y de los créditos al cierre (RC8-3) |
| DEC-Q3 | Q3 reembolsos | **Priorizar reembolsos totales.** Reembolsos parciales solo **excepcionales**, con justificación documentada y **revisión contable previa**. | Método de reparto proporcional de ITBIS y aporte |
| DEC-Q7 | Q7 conservación | Cumplir las obligaciones legales; **plazos diferenciados por tipo de documento**; custodia privada, acceso restringido y auditoría. | **Plazos definitivos** (y asesoría de protección de datos si procede) |
| DEC-RC8-2 | RC8-2 ajustes | Todo ajuste financiero exige **acuerdo escrito con el vendedor acompañado de evidencia documental**; se mantienen la doble validación y la trazabilidad. | Suficiencia del soporte documental |

Siguen **sin decisión** y solo para el profesional: Q1 (clasificación del aporte y documento), Q2 (redondeo), RC8-1, RC8-3 y las
cuestiones históricas H-1 (base del ITBIS), H-2 (base del aporte) y H-3 (momento de reconocimiento).

## RC8.1 (2026-12-03) — decisiones adicionales APROBADAS por el propietario (políticas; no implican acciones ejecutadas)
| ID | Decisión | Estado |
|---|---|---|
| DEC-CTA | **Recepción de aportes:** cuenta bancaria en **República Dominicana**, moneda operativa **DOP** | Política aprobada. Cuenta concreta: no registrada en el sistema ni en la documentación (se comunica por canal privado) |
| DEC-O2/O3 | **Responsabilidades financieras flexibles** mediante permisos granulares, sin posibilidad de aprobar operaciones propias | Política aprobada. **No** implica que los responsables estén designados ni que tengan permisos asignados (O-2 y O-3 siguen pendientes de ejecución) |
| DEC-SA | **Superadministradoras:** pueden operar dinero solo con autorización granular **explícita** concedida por otra persona; sin autoasignación, autoaprobación ni excepciones a la doble validación | Política aprobada e **implementada en RC8.1** (local; no desplegada). Sustituye a la parte de GOB-1/RC8-02 que impedía todo permiso financiero a superadministradoras; el resto de GOB-1 se mantiene |

Detalle técnico: `TIENDA-RC81-MATRIZ-PERMISOS-Y-SEGURIDAD.md`; informe: `TIENDA-RC81-INFORME-FINAL.md`. Pendiente de decisión: límite
de las cuentas secundarias (§4.1 de la matriz).

### O-15 (2026-12-03) — cuentas personales: decisión APROBADA por el propietario
Reglas obligatorias (controles **organizativos**; sin sistemas adicionales de identificación ni ampliación funcional de RC8.1):
1. Una única cuenta **personal e intransferible** por persona.
2. Prohibidas las cuentas **compartidas**.
3. Prohibidas las cuentas **secundarias** para operaciones financieras.
4. Prohibido usar cuentas alternativas para eludir la **doble validación**.
5. **Verificación de identidad** de la persona antes de concederle permisos financieros.
6. **Revisión mensual** de las cuentas con permisos financieros, incluido quién concedió cada permiso.
7. **Revocación** de los permisos ante incumplimientos confirmados.

**Ejecución administrativa: PENDIENTE.** Aún no hay personas designadas ni verificadas, ni se ha hecho ninguna revisión mensual. El
sistema aporta los medios de revisión (resumen de permisos financieros con vía, autor de la concesión y alta de la cuenta; historial
inmutable) y de revocación, pero no verifica identidades.

### O-16 (2026-12-03) — APROBADA por el propietario
Aceptación técnica local de RC8.1, commit y push sin forzar al repositorio privado, previa revisión de seguridad. RC8.1 es la
candidata técnica definitiva (alcance congelado: sin RC9, sin nuevas funcionalidades, sin cambios de fórmulas ni de migraciones
históricas, sin fusión con `main`, sin PR, sin despliegues). DR-10 abierto; producción NO-GO.

### Aclaración de DEC-RC8-2 y aceptación documental de la Fase A (2026-12-03) — propietario
- **Aclaración del propietario sobre DEC-RC8-2:** el acuerdo escrito obligatorio con el vendedor corresponde a los **ajustes por
  diferencia**, conforme a la decisión aprobada. Los créditos legítimos derivados de reembolsos o de pagos de más (crédito aplicado,
  exceso devuelto o convertido en crédito) no son ajustes por diferencia: requieren justificación, la evidencia que pida el sistema y
  la aprobación de dos personas distintas. Se mantienen los permisos granulares y la separación de responsabilidades.
- **Aceptación documental de la Fase A** y autorización de commit y push sin forzar al repositorio privado, previa revisión
  documental y de seguridad: **aprobada**. Ninguna acción administrativa de la Fase A se considera ejecutada por ello.
- Dos superadministradoras solo son necesarias para determinados escenarios del UAT; **no** son un requisito general de MCP930.

## Decisiones administrativas definitivas del propietario (2026-12-03, Fase C) — APROBADAS (políticas; su ejecución se indica aparte)
| ID | Decisión del propietario | Encaje con RC8.1 | Ejecución |
|---|---|---|---|
| O-2 / O-3 | Dos personas, **ambas superadministradoras**, con responsabilidades financieras **flexibles**: ambas pueden preparar operaciones y aprobar las **ajenas**. Solo permisos granulares existentes; sin autoasignación directa ni indirecta; sin autoaprobación; ningún privilegio financiero automático por ser superadministradora; cada concesión la hace **la otra persona**, justificada y auditada; doble validación cuando corresponda | Compatible: cada una concede a la otra una excepción financiera explícita desde la web (sección «Superadministradoras · permisos financieros explícitos»). El sistema impide validar, cerrar o aprobar lo propio. **Consecuencia operativa:** con dos personas, si una no está disponible, nada que haya preparado la otra puede validarse hasta su regreso | **Pendiente**: no se han asignado permisos a cuentas reales ni verificado identidades (O-15) |
| O-12 | «Responsabilidad compartida entre ambas superadministradoras para la revisión mensual de créditos y notificación a los 90 días, sin caducidad» | Compatible (revisión e informe manuales; sin caducidad automática ni procesos programados) | **Pendiente**: ninguna revisión realizada (no hay operaciones reales) |
| O-14 | «Los reembolsos parciales excepcionales requerirán revisión previa de un profesional contable externo. Mientras no dispongamos de él, no se autorizarán» — **REVISADA 2026-12-06** (ver «Decisión del propietario sobre reembolsos»): parciales por unidades completas permitidos | Restricción **administrativa** (sin cambio de código: el sistema permite técnicamente el reembolso parcial; las pruebas sintéticas siguen autorizadas). Se mantienen la prioridad de los reembolsos totales, la justificación y la evidencia | **Vigente** como regla: hoy **no se autoriza** ningún reembolso parcial real |
| O-6 | «Responsabilidad compartida entre ambas superadministradoras para la supervisión de Brevo y las notificaciones» | Compatible. Cada responsable usa su propio acceso al panel de Brevo; **no** se comparten claves API | **Pendiente**: sin designación operativa en Brevo ni supervisión real (no hay envíos reales) |
| O-7 | «Autorizo la revocación exclusiva de la clave Brevo Staging, previa verificación de dependencias, sin afectar otros servicios» | Clave identificada sin ambigüedad (huella `51b82bb0`, 89 caracteres, solo en dos archivos locales de Staging) | **EJECUTADA y verificada** (2026-12-03): la propietaria eliminó la clave en el panel; la consulta de solo lectura responde HTTP 401 a las 21:41:52 UTC; referencias locales retiradas (`TIENDA-BREVO-PROCEDIMIENTO-OPERATIVO.md` §O-7) |
| O-15 | Se mantiene la política aprobada (cuentas personales, identidad verificada, revisión mensual) | Sin cambios | **Pendiente**: identidades reales sin verificar |

## Decisión del propietario sobre reembolsos (2026-12-06) — APROBADA por el propietario
Texto del propietario: «El refund debe de manejarlo el colaborador e informar a MCP. Que en vez no va a devolver el aporte ya
pagado pero deducirlo del futuro aporte.»

| ID | Decisión | Implementación (migración `20261221100000_tienda_reembolso_colaborador`, solo Demo) | Sustituye / afecta |
|---|---|---|---|
| REE-2 | El **colaborador** devuelve el dinero al comprador y **registra** el reembolso en su portal (unidades por artículo, si vuelven a sus existencias, motivo ≥ 10 caracteres, cómo devolvió el dinero y fecha). Queda registrado y ejecutado a la vez; MCP930 recibe el aviso interno «Reembolso registrado». | `tienda_portal_reembolsar` (solo sus operaciones con pago confirmado; núcleo común `tienda_reembolsar_nucleo`, no ejecutable directamente). Si el pedido está en una liquidación que MCP930 está cobrando, se rechaza y lo gestiona MCP930. El personal con permiso de reembolso conserva `tienda_reembolsar` para casos excepcionales. Web y app: «Registrar reembolso» sustituye a «Solicitar reembolso». | REE-1 (la declaración de ejecución la hace ahora el propio colaborador al registrarlo) |
| REE-3 | El aporte **ya pagado** de lo reembolsado **no se devuelve**: queda como crédito a favor del colaborador y se **descuenta automáticamente** del aporte de su próxima liquidación. El aporte aún no pagado simplemente se reduce. | `tienda_liquidacion_preparar` aplica los créditos (del más antiguo al más reciente, misma moneda, nunca entre colaboradores) y fija «crédito a favor descontado» y el neto. La compensación queda bajo doble validación: quien prepara no valida. Descartar una liquidación libera el crédito. | RC8-06 y DEC-Q4 en lo relativo a «aplicación manual con doble validación» de créditos (la revisión mensual y el aviso de 90 días siguen vigentes para créditos que no encuentren liquidación) |

Pruebas: harness 91/91 (nuevas M7-01 y M7-02; adaptadas 14, RC6-M12, RC6-C31 y RC8-M02 a la compensación automática).
**O-14 revisada por el propietario (2026-12-06):** se **permiten** reembolsos parciales registrados por el colaborador, **solo por
unidades completas** (reparto exacto de ITBIS y aporte por línea; el servidor rechaza importes libres en `tienda_portal_reembolsar`).
Un reembolso por importe libre (p. ej. descuento por defecto) solo lo registra MCP930. Sustituye la restricción anterior de O-14.
DR-10 debe revisar REE-3 y la O-14 revisada.

**PDF del pedido (2026-12-06):** con reembolsos muestra «Total del pedido», cada «Reembolsado · fecha» y el «Total final» (web y
app, portal y administración); el recibo del comprador no incluye motivo, referencia ni aporte. El PDF interno muestra «Aporte a la
comunidad (tras reembolsos)».
