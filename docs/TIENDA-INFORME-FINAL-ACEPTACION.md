# Tienda Solidaria · Informe final de aceptación técnica (FASE FINAL, DR-25…DR-29)

**RC1 `744a71276a53b6c913174e2aebba100d5dc9121d`** · 2026-12-02 · Producción: **NO-GO**.

> **Actualización 2026-12-03 · RC2 `0383fe4bf3a9a2f8d21d710b45fbcaedc9f22144`.** Turnstile real «MCP930 Staging»: compra web humana con «Success!» →
> orden **MCP-2026-000596** (590,00; 1 orden; reserva e inventario correctos). Token falso rechazado por Cloudflare con la clave real.
> Navegador automatizado rechazado por Cloudflare (esperado; no se elude). Regresión: unit 7/7, real-local 4/4, Playwright 54/54,
> E2E real 5/5, Maestro iOS OK. **Incidencia F-FIN-5**: la regresión real-local vació los datos sintéticos de Staging (órdenes 000596 y
> 000360 incluidas, evidencia registrada antes); corregido con una guarda. Veredicto 10 → ver tabla. Repetida con el procedimiento reproducible: orden **MCP-2026-000740**, `verificar` PASS, datos respaldados.
> Detalle: `TIENDA-TURNSTILE-PRUEBA-HUMANA.md`.

> **Actualización 2026-12-03 · RC3 `42bea4948a464cb881f34327bf0cdd4700ec6caa` · Brevo real.** En Staging con clave de prueba, remitente verificado y `EMAIL_ALLOWLIST`:
> 7/7 correos entregados (5 administración, 2 comprador), contenido de la orden 000742 confirmado por la propietaria, reintentos sin
> duplicados, fallo de Brevo con la orden conservada y recuperación, orden sin correo y destinatario no autorizado bloqueado.
> Corregidos F-BRV-1 (alta: el correo de administración nunca se creaba), F-BRV-2 y F-BRV-3. Detalle: `TIENDA-BREVO-VALIDACION.md`.

> **Actualización 2026-12-03 · RC4 `910f324b6e0dd2a74d6ff7a400ba25bdecdff648` · cierre técnico definitivo.** Regresión integral 19/19 PASS (722) en instancia desechable;
> rollback re-probado; F-RC4-1 (409) corregido; DR-30 (texto «aceptada por Brevo» + procedimiento operativo); `cross-spawn` crítico
> resuelto; iOS simulador compra **000786**. Android sigue BLOCKED por disco. Veredictos actualizados en `TIENDA-INFORME-CIERRE-TECNICO.md`.

> **Actualización 2026-12-03 · RC5 `260816978aae1f0f436e3e668f5e43e2145cf03b` · estabilización web (DR-34…39).** F-RC4-2 cerrado con causa raíz
> (aviso antes de recargar + clic descartado), reproducción determinista y campaña 20/20; Staging solo en 127.0.0.1; compatibilidad
> con apps publicadas verificada (controles C-1/C-2); regresión 19/19 (723). Veredictos vigentes: `TIENDA-INFORME-CIERRE-TECNICO.md` §5.

## 1. Resumen en 50 puntos
1. Rama `feature/tienda-solidaria`, punto de partida `5c4bb34` = remoto privado, árbol limpio.
2. Entre la candidata anterior (`67580b9`) y ese punto solo había documentación y pruebas: sin cambios funcionales.
3. Staging Docker `mcp930-tienda-staging-local` reanudado sin recrear; volúmenes conservados (DR-25).
4. Puertos 55321/55322/55324 verificados libres antes de arrancar; MatMax (6 servicios) intacto.
5. Edge de Staging servida con entorno por defecto (suite real) o entorno E2E (web/móvil), nunca a la vez.
6. Compilación iOS **local y gratuita**: `expo run:ios` Debug para el simulador «MCP930 QA» (DR-26).
7. Resultado: Build Succeeded, 0 errores, 562 s, artefacto de 172 MB, SHA-256 `2583730f…8f88`.
8. Ningún simulador creado ni borrado; sin EAS, TestFlight, App Store ni certificados.
9. La app Debug rechaza cualquier Supabase o sitio no local (guarda comprobada).
10. Hallazgo F-FIN-1: la verificación humana en desarrollo habría llamado al respaldo de producción → corregido.
11. `app-verify.html` usa la sitekey oficial de prueba de Cloudflare solo en `localhost`; mcp930.org sin cambios.
12. Flujo Maestro nativo: Inicio → Más → Donar → Tienda → artículo → carrito → datos → verificación → orden.
13. Orden real desde iOS **MCP-2026-000360**: 3 × 500,00 + 18 % = 1 770,00, reserva y 3 unidades reservadas.
14. 0 peticiones a `*.supabase.co` durante la prueba móvil.
15. La notificación de la orden llegó a la API real de Brevo con clave ficticia: rechazada y registrada como `fallida` (sin envío).
16. Android: diagnóstico completo (SDK, JBR, 3 emuladores existentes), pero **BLOCKED** por disco.
17. La compilación iOS llevó el disco de 11 GB a 1,7 GB; se borraron solo las cachés creadas en la sesión (vuelta a 6,6 GB).
18. Android necesita ≥ 15 GB; instrucciones exactas en `TIENDA-VALIDACION-ANDROID.md`.
19. Matriz Web/iOS/Android actualizada en `TIENDA-PARIDAD-WEB-MOVIL.md`.
20. Brevo: 3 pruebas nuevas del contrato de la API (payload, cabeceras, filtro, error) → `email.test.ts` 8/8 (DR-27).
21. Turnstile: servidor con claves oficiales (3/3, fase anterior), web E2E y app nativa con widget real + sitekey de prueba.
22. Brevo y Turnstile **reales** siguen bloqueados por credenciales del propietario (instrucciones sin compartir secretos).
23. Dossier contable entregado: dossier, matriz de fórmulas, casos y cuestionario (DR-28).
24. Fórmulas leídas del SQL real con número de línea (F1-F23); ninguna modificada.
25. `casos_financieros.py`: 20 casos DOP ejecutados por las RPC reales en una transacción con ROLLBACK.
26. 20/20 casos y 9/9 indicadores del panel coinciden con un cálculo independiente en Decimal.
27. Casos límite: redondeo en la mitad, redondeo por línea, exento, 100 % de aporte y de descuento, 5,9 M DOP, reembolso tras liquidar.
28. Siete observaciones contables (O-1…O-7) convertidas en 17 preguntas para el profesional.
29. DR-10 sigue **PENDIENTE DE VALIDACIÓN CONTABLE EXTERNA**.
30. PDF/hoja del dossier no generados para no añadir dependencias; los Markdown se imprimen a PDF.
31. Hallazgo F-FIN-2: solo 2 de 7 migraciones tenían rollback → rollback completo nuevo con guarda de datos.
32. El rollback completo desprograma solo la tarea cron de la tienda y restaura las restricciones originales.
33. Probado sobre datos sintéticos: el esquema queda **idéntico** a la base sin tienda (13 categorías, 0 diferencias).
34. Re-aplicar las 7 migraciones tras el rollback: 7/7; rollbacks individuales: 2/2.
35. Regresión integral: **19 PASS / 0 FAIL / 0 BLOCKED, 720 pruebas**.
36. Los 4 FAIL de la primera ejecución eran de entorno (rol `postgres`, secreto E2E); analizados y documentados.
37. Web real E2E contra Staging: 5/5, incluida la concurrencia 8 órdenes → 3 unidades.
38. `npm audit`: web 0 vulnerabilidades de producción; móvil `cross-spawn` (solo Windows, herramientas, preexistente) aceptado como excepción.
39. Escaneo de secretos de las líneas nuevas: limpio; `git diff --check` OK.
40. Tabla `user_roles_role_backup_20260904`: ni leída ni modificada (DR-19).
41. Plan de respaldo de producción (B1-B7) para que lo ejecute el propietario.
42. Plan de rollback por niveles R0-R4 con evidencia.
43. Checklist de lanzamiento A-E con estado actual.
44. Manifiesto RC1 con SHA completo y hashes de migraciones, Edge, web y rollbacks.
45. Auditoría final con hallazgos F-FIN-1…4.
46. Documentos actualizados: decisiones, continuidad, trazabilidad, paridad, Staging, equivalencia, despliegue, acciones del propietario.
47. Código en el repo privado `mcp930-development`; el repo público, Pages, DNS y producción no se tocaron.
48. Ningún correo ni WhatsApp real enviado; ningún servicio contratado ni recurso facturable activado.
49. Ningún volumen Docker, respaldo, simulador ni emulador borrado.
50. Producción **NO-GO** hasta: validación contable, Android, iPhone físico, Turnstile/Brevo reales y autorización.

## 2. Resultados
| Área | Prueba | Resultado |
|---|---|---|
| Regresión | `validar_todo --modo todo` | 19/19 pasos, 720 pruebas |
| Base de datos | store_audit (emulada, baseline real, Supabase real) | 54 ×3 PASS |
| RBAC | rbac_audit (3 entornos) | 107 ×3 PASS |
| Supabase real | suite real (Auth, PostgREST, Storage, Edge, cron) | 33/33 |
| Actualización | escenario B sobre baseline real | PASS |
| Finanzas | casos del sistema vs independiente | 20/20 + 9/9 |
| Web | Playwright red simulada / E2E real Staging | PASS / 5/5 |
| iOS | compilación local + compra nativa | OK / MCP-2026-000360 |
| Android | compilación + compra | BLOCKED (disco) |
| Móvil estático | tsc, lint, node, jest | PASS |
| Edge | Deno (orden, Turnstile, Brevo) | PASS (Brevo 8/8) |
| Rollback | completo + individual + re-aplicación | Esquema idéntico; 2/2; 7/7 |
| Seguridad | secretos, guardas, npm audit | Limpio; 1 excepción documentada |

## 3. Veredictos independientes
| # | Ámbito | Veredicto |
|---|---|---|
| 1 | Staging Docker como preproducción | **GO** |
| 2 | Base de datos y migraciones | **GO** |
| 3 | Seguridad y permisos (RBAC, RLS, columnas) | **GO** |
| 4 | Edge Functions | **GO** |
| 5 | Web (comprador y administración) | **GO** |
| 6 | App iOS (simulador) | **GO CON SALVEDADES** |
| 7 | App iOS (iPhone físico) | **NOT TESTED** |
| 8 | App Android | **BLOCKED** |
| 9 | Paridad web/móvil | **GO CON SALVEDADES** |
| 10 | Turnstile | **GO CON SALVEDADES** (web: widget real con humano OK; falta app nativa con humano) |
| 11 | Brevo | **GO CON SALVEDADES** (envío real en Staging; O-BRV-1 rechazos asíncronos) |
| 12 | Cálculo financiero (técnico) | **GO** |
| 13 | Validación contable (DR-10) | **BLOCKED** |
| 14 | Concurrencia, inventario e idempotencia | **GO** |
| 15 | Rollback | **GO CON SALVEDADES** |
| 16 | Respaldo de producción | **NOT TESTED** |
| 17 | Documentación y trazabilidad | **GO** |
| 18 | Release Candidate RC5 (sustituye a RC4) | **GO CON SALVEDADES** |
| 19 | Producción | **NO-GO** |

Salvedades: (6) simulador y Debug; (9) Android sin probar; (10) widget real pendiente; (15) probado solo con datos sintéticos fuera de
Supabase Cloud; (18) candidata técnica, no de negocio. (16) lo ejecuta el propietario el día del despliegue.

## 4. Siguiente paso
`TIENDA-ACCIONES-PENDIENTES-PROPIETARIO.md`, prioridad 1: entregar el dossier contable.
