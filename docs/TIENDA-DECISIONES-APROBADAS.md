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

**DR-40…DR-43:** citadas por el propietario (DR-42 = congelación de RC5) pero **sin registrar** en este repositorio; se respetan tal como
se citaron. Pendiente: su texto (acción O-1).

### Propuestas pendientes de decisión (no aprobadas)
| ID | Tema | Recomendación |
|---|---|---|
| DR-44 (propuesta) | Identificación del vendedor y liquidación por vendedor (P03, P04, P06, P11) | A: convención de SKU + libro externo; un solo vendedor o multivendedor liquidado al completo |
| DR-45 (propuesta) | Impedir en el sistema liquidar órdenes no entregadas (P10) | A: procedimiento E |
| DR-46 (propuesta) | Reembolso parcial y compensación de ajustes (P12) | A: procedimientos R y C |
