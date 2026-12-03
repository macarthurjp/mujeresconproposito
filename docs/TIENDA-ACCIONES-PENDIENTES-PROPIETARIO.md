# Acciones pendientes del propietario (actualizado 2026-12-03, RC6 · DR-40…DR-51)

Solo lo que necesita una persona, una decisión externa o una autorización. Las decisiones DR-01…DR-39 ya están tomadas.
**Nunca compartas secretos por chat.**

| Grupo | # | Acción | Motivo | Cómo | Desbloquea |
|---|---|---|---|---|---|
| **A · Bloqueante web** | A1 | Validación contable (DR-10) | Requisito de lanzamiento web | Enviar a tu contable `TIENDA-INFORME-VALIDACION-CONTABLE-RC6.md` (con su cuestionario residual §6), dossier, matriz de fórmulas, casos y procedimientos; devolver firmados P-01…P-17, el anexo R-01…R-16 y las 7 preguntas RC6 | W1 |
| A · Bloqueante web | A5 | Asignar los permisos financieros EXPLÍCITOS y designar responsables (RC6, DR-49) | Sin ellos solo actúa el superadmin, con motivo auditado en cada acción | En la web (Roles): `store_finance.refund`, `prepare`, `settle`, `receipts`, `adjust`, `export` y `store_vendors.view/manage` a las personas designadas; preparar y confirmar idealmente por personas distintas; guía `TIENDA-RC6-GUIA-ADMINISTRACION.md` | W1 |
| A · Bloqueante web | A7 | Dar de alta los vendedores reales y asignar el vendedor a cada artículo | Un artículo sin vendedor no se publica (DR-44) | Pestaña Vendedores; aviso «artículos sin vendedor» → «Revisar y asignar» | W1 |
| A · Bloqueante web | A2 | Designar la persona responsable de la revisión diaria de Brevo | DR-30 (sin webhook) | Entregarle `TIENDA-BREVO-PROCEDIMIENTO-OPERATIVO.md` y acceso a los registros de Brevo | W1/W3 |
| A · Bloqueante web | A3 | Aceptar los controles de compatibilidad C-1 y C-2 | Apps publicadas (`TIENDA-COMPATIBILIDAD-LANZAMIENTO-WEB.md`) | Confirmar por escrito: sin OTA desde `main` entre W2 y M2; permisos de tienda solo desde la web | W2 |
| **B · Móvil (posterior)** | B1 | Clic humano de Turnstile en la app | M1 | Escribir «listo para el clic iOS» | M1 |
| B · Móvil | B2 | Conectar un iPhone físico (desbloqueado, Modo desarrollador) | M1 | Avisar; se usará `staging_dispositivo.sh` (temporal, solo API) | M1 |
| B · Móvil | B3 | Liberar ≥ 25 GB de disco | Android BLOCKED (~12 GB) | `TIENDA-ALMACENAMIENTO-CIERRE.md` §4 | M3 |
| **C · Administrativa** | C1 | Revocar la clave Brevo «MCP930 Staging» | DR-39: ya no hace falta | `TIENDA-BREVO-PROCEDIMIENTO-OPERATIVO.md` §8; avisar «Brevo Staging revocada» para que la verifique y la retire de los archivos locales | Higiene de credenciales |
| **D · Autorización producción** | D1 | Autorizar el respaldo de producción y su verificación | Respaldo NOT TESTED | Confirmación escrita; se sigue `TIENDA-PLAN-RESPALDO-PRODUCCION.md` | W2 |
| D · Autorización | D2 | Autorizar el lanzamiento web (W2) | Producción NO-GO | Tras A1-A3 y D1; `TIENDA-CHECKLIST-LANZAMIENTO.md` | W2 |
| D · Autorización | D3 | Autorizar publicaciones móviles (M2, M4) | DR-38 | Tras M1/M3 | M2, M4 |

## Aceptación final RC6 (2026-12-03)
Las decisiones DEC-1…DEC-7 (vía excepcional del superadministrador frente a P17, separación de funciones, confirmación con
diferencia, aviso a vendedores, personas por rol, lanzamiento con liquidaciones en espera, integración web en `main`), los bloqueos
B1-B8 y las siete preguntas contables están en `TIENDA-RC6-ACEPTACION-FINAL.md`. Procedimientos y matriz de permisos:
`TIENDA-RC6-GUIA-OPERATIVA-PROPIETARIO.md`. Guion UAT para firmar: `TIENDA-RC6-UAT.md`.

## RC7 (2026-12-03) — acciones del propietario
**Actualización (2026-12-03, tras el cierre de RC7):** G-1 y G-2 → decididas como GOB-1 (gobernanza simplificada con permisos granulares, para RC8); P-2 → DR-ANT (antecedentes no localizados, sin bloqueo); P-3 → REE-1 (sin doble validación de reembolsos); P-4 → JUS-1 (S-05 aceptada). Ver `TIENDA-DECISIONES-APROBADAS.md`. Siguen abiertas: P-1 (designar responsables) y P-5 (UAT).
| ID | Acción | Por qué | Cuándo |
|---|---|---|---|
| G-1 | Decidir la gobernanza de las autorizaciones financieras: mantener ≥ 2 superadministradoras activas (recomendado) o designar otra figura aprobadora | El procedimiento de dos personas es imposible con una sola superadministradora | Antes de A-6 |
| G-2 | Aceptar o no el riesgo residual de aprobación recíproca entre dos superadministradoras (hoy: alerta en el historial) | Bloquearlo exige una tercera persona o un rol aprobador independiente | Antes de A-6 |
| P-1 | Designar las personas de cada plantilla (mín. dos distintas en tesorería) | DEC-5 | Antes del lanzamiento |
| P-2 | Confirmar si DR-01…DR-05 existieron y su contenido | No hay registro en ninguna fuente | Cuando pueda |
| P-3 | Decidir si los reembolsos requieren doble validación (propuesta en el informe final §14; no implantada) | §14 del directivo RC7 | Opcional |
| P-4 | Aceptar la salvedad S-05 (URL firmada de 60 s) o pedir un cambio | No cubierta por DEC-1…DEC-7 | Antes del lanzamiento |
| P-5 | Ejecutar y firmar el UAT RC7 (`TIENDA-RC7-UAT.md`) | DEC-6 | Antes del lanzamiento |
Siguen vigentes: dictamen DR-10 (Q1-Q7), responsable de Brevo (DR-43) y revocación de la clave de Staging (C1), política de
conservación (Q7/B8), respaldo de producción y autorizaciones A-1…A-7.

## RC8 (2026-12-07) — lista final de acciones del propietario (alcance congelado)
G-1, G-2, P-2, P-3 y P-4 quedan resueltas (GOB-1 ejecutada en RC8, DR-ANT, REE-1, JUS-1). Pendientes:
| ID | Acción | Por qué |
|---|---|---|
| O-1 | Dictamen contable DR-10 (Q1-Q7 + las 3 preguntas RC8 de `TIENDA-RESUMEN-CONTABLE.md`) | Validación contable obligatoria antes del lanzamiento |
| O-2 | Designar a las personas responsables y asignarles los permisos granulares (web, por una superadministradora) | RC8-02 |
| O-3 | Garantizar **dos personas distintas** no superadministradoras para preparar y validar | Doble validación |
| O-4 | Alta real de los vendedores (datos, correo, instrucciones de pago) | Operación |
| O-5 | Ejecutar y firmar el UAT RC8 (`TIENDA-RC8-UAT.md`) | Aceptación |
| O-6 | Designar a la persona responsable de Brevo (DR-43) | Avisos reales |
| O-7 | Revocar la clave de Staging (C1) | Seguridad |
| O-8 | Aprobar la política de conservación (Q7/B8) | Datos personales |
| O-9 | Respaldo verificado de producción antes de cualquier migración | Recuperación |
| O-10 | Autorizar expresamente el despliegue (A-1…A-7) y decidir la moneda operativa inicial (DOP o EUR) | Producción sigue en NO-GO |

## Lista O-1…O-14 actualizada (2026-12-03, tras las decisiones DEC-Q3…DEC-Q7 y DEC-RC8-2)
Distingue **decisión aprobada** (el propietario ya decidió) de **acción ejecutada** (hecha y verificable). Ninguna acción figura como
ejecutada si no consta evidencia.

| ID | Acción | Decisión | Ejecución | Siguiente paso / responsable |
|---|---|---|---|---|
| O-1 | Dictamen contable DR-10 | Parcial: DEC-Q3…Q7 y DEC-RC8-2 aprobadas (gestión) | **Pendiente**: dossier preparado, **no enviado**; sin dictamen | Enviar el dossier ES/FR al profesional de RD y, si procede, de LU (propietario) |
| O-2 | Designar responsables y asignarles permisos granulares | Pendiente | Pendiente | Propietario + superadministradora (web) |
| O-3 | Dos personas distintas no superadministradoras para preparar y validar | Pendiente | Pendiente | Propietario |
| O-4 | Alta real de vendedores con acuerdo de colaboración | Contenido decidido (DEC-Q6, Q4, Q3, RC8-2) | Pendiente | Redactar y firmar el acuerdo (O-11) y dar de alta (propietario) |
| O-5 | Ejecutar y firmar el UAT RC8 | — | Pendiente | Propietario y responsables (`TIENDA-RC8-UAT.md`, pasos 10, 11 y 13 alineados con DEC-Q6/RC8-2) |
| O-6 | Responsable de Brevo (DR-43) | Pendiente | Pendiente | Propietario |
| O-7 | Revocar la clave de Staging (C1) | — | Pendiente | Propietario (panel de Brevo) |
| O-8 | Política de conservación (Q7/B8) | **Aprobada en principio** (DEC-Q7: plazos diferenciados, custodia privada, acceso restringido, auditoría) | Pendiente: **plazos por tipo de documento** sin fijar (profesional) | Completar la tabla Q7 del dossier y aprobar la política escrita |
| O-9 | Respaldo verificado de producción antes de migrar | — | Pendiente | Responsable técnico, con autorización |
| O-10 | Autorizar el despliegue y fijar la moneda inicial | **Moneda decidida: DOP** (DEC-Q5) | Despliegue **no autorizado** (NO-GO) | Autorización expresa A-1…A-7 tras O-1…O-9 |
| O-11 | Cláusulas del acuerdo con vendedores: comisiones a cargo del vendedor y aporte íntegro; créditos; reembolsos; ajustes | **Aprobada** (DEC-Q6) | Pendiente: redacción jurídica | Asesor del propietario (`TIENDA-PROCEDIMIENTOS-FINANCIEROS-EXTERNOS.md` §RC8) |
| O-12 | Revisión mensual de créditos y aviso manual a los 90 días | **Aprobada** (DEC-Q4) | Pendiente: designar responsable y calendario | Propietario (procedimiento P-CRE) |
| O-13 | Modelo de acuerdo escrito para ajustes «diferencia» | **Aprobada** (DEC-RC8-2) | Pendiente | Propietario + profesional (RC8-2) |
| O-14 | Circuito de revisión contable previa de reembolsos parciales | **Aprobada** (DEC-Q3) | Pendiente: designar revisor | Propietario (procedimiento P-REE) |

Bloqueos de apertura vigentes: dictamen de **Q1, Q2, H-1, H-2** (cada pedido / cobro de aportes), política Q7 antes del primer
justificante real, O-2/O-3, O-5, O-9 y O-10. Producción: **NO-GO**.

### Actualización RC8.1 (2026-12-03)
| ID | Decisión (política) | Ejecución |
|---|---|---|
| O-2 | **Aprobada** (DEC-O2/O3): responsabilidades financieras flexibles por permisos granulares, sin autoaprobación | **Pendiente**: ninguna persona designada; ningún permiso asignado |
| O-3 | **Aprobada** (DEC-O2/O3): dos personas distintas para preparar y validar, sean o no superadministradoras | **Pendiente**: sin designar |
| O-10 | Moneda DOP y **cuenta receptora en República Dominicana** (DEC-CTA) aprobadas | Despliegue no autorizado; datos de la cuenta no comunicados al profesional |
| O-15 | **Aprobada** (2026-12-03): cuentas personales e intransferibles; sin cuentas compartidas ni secundarias; identidad verificada antes de conceder permisos financieros; revisión mensual (incluido quién concedió); revocación ante incumplimientos | **Pendiente**: ninguna identidad verificada ni revisión mensual realizada (procedimiento P-PER) |
| O-16 | **Aprobada** (2026-12-03): aceptación técnica local de RC8.1, commit y push sin forzar al repositorio privado | **EJECUTADA y verificada**: commit `b0040195df678d596239405c12c2677fde3f593c` subido sin forzar a `feature/tienda-solidaria` (privado); local = remoto; historial de RC8 conservado |

### Fase A (2026-12-03) · Materiales preparados por acción (solo documentación; ninguna acción ejecutada por ello)
O-2/O-3/O-15 → `TIENDA-LANZAMIENTO-A3-RESPONSABLES-FINANCIEROS.md` · O-4/O-11 → `TIENDA-LANZAMIENTO-A1-ACUERDO-VENDEDOR.md` y
`TIENDA-LANZAMIENTO-A2-INCORPORACION-VENDEDORES.md` · O-5 → `TIENDA-LANZAMIENTO-A5-PREPARACION-UAT.md` · O-12/O-13/O-14/O-8 →
`TIENDA-LANZAMIENTO-A4-GUIA-FINANCIERA.md` (plantillas C, N, J, R, K). Lista personal del propietario: `TIENDA-LANZAMIENTO-FASE-A.md` §2.

### Estado tras la Fase C (2026-12-03) — decisión frente a ejecución
| ID | Decisión | Ejecución |
|---|---|---|
| O-2 / O-3 | **Aprobada y definitiva**: dos superadministradoras con responsabilidades flexibles; cada una concede a la otra sus permisos explícitos | **Pendiente** (ningún permiso real asignado) |
| O-6 | **Aprobada**: supervisión compartida de Brevo y avisos, sin compartir claves | **Pendiente** |
| O-7 | **Aprobada**: revocar solo la clave Brevo Staging | **EJECUTADA y verificada**: la propietaria la eliminó en el panel; HTTP 401 «API Key is not enabled» (2026-12-03 21:41:52 UTC; antes 200); referencias locales retiradas de los 2 archivos de Staging |
| O-12 | **Aprobada**: revisión mensual compartida, aviso a los 90 días, sin caducidad | **Pendiente** |
| O-14 | **Aprobada**: reembolsos parciales solo con revisión previa de un contable externo; **hoy no se autorizan** | Regla **vigente** (restricción administrativa) |
| O-15 | Aprobada (sin cambios) | **Pendiente** |
| O-5 | **Aceptado** por el propietario (2026-12-03 22:54 CET) | **EJECUTADA dentro del alcance web local**: UAT de RC8.1 aceptado formalmente (declaración expresa en `TIENDA-UAT-LOCAL-RC81-INFORME.md` §7 bis). Siguen pendientes la validación móvil, los controles humanos y DR-10 |
