# Tienda Solidaria · Informe final de la Fase 3
Fecha: 2026-12-02 · Sin commit, push, despliegue, migración remota ni acceso a producción.

## Veredicto (tres niveles)
| Nivel | Veredicto |
|---|---|
| Cierre funcional local | **GO con reservas**: todo implementado y probado en emulación local; sin prueba en dispositivo ni Supabase real |
| Preparación para staging | **GO condicionado** a: baseline real del esquema (F-3F-1), Docker local en la máquina del propietario, secretos de prueba |
| Producción | **NO-GO** (sin cambios) |

## Pruebas (cifras reales medidas hoy)
| Suite | Fase 2 | Fase 3 | Fallidas | Bloqueadas |
|---|---|---|---|---|
| BD tienda (`store_audit*.py`, bloques) | 41 | 51 | 0 | 0 |
| RBAC (`rbac_audit.py`, mcp_full) | no ejecutada | 107 | 0 | 0 |
| Web Playwright (site + tienda + admin) | 48 | 52 | 0 | 0 |
| App node (lógica) | no registrado | 24 | 0 | 0 |
| App jest-expo (componente) | — | 8 | 0 | 0 |
| Edge Functions Deno (simulado) | — | 6 | 0 | 0 |
| `tsc --noEmit` | OK | OK | 0 | 0 |
| `expo lint` | no registrado | 0 errores, 1 advertencia (`ActivityIndicator` sin uso, preexistente) | 0 | 0 |
| `expo export` android | no registrado | OK | 0 | 0 |
| Docker `supabase start` | — | — | — | **1 (registros 403)** |
| Simulador/dispositivo iOS/Android | — | NOT TESTED | — | — |

## Las 37 secciones
1. **Resumen:** Fase 3 ejecutada de forma autónoma; lotes 3A–3J cerrados salvo lo BLOCKED/NOT TESTED listado.
2. **Decisiones:** DR-06…DR-12 aplicadas (`TIENDA-DECISIONES-APROBADAS.md`).
3. **Restricciones respetadas:** sin commit/push/deploy/remoto/producción/secretos/correos reales.
4. **Alcance:** BD, Edge, web, app, docs.
5. **3A Reservas:** 72 h por defecto calculadas en servidor; configurable (solo órdenes nuevas); prórroga con permiso e historial; expiración atómica, idempotente, `skip locked`, solo `service_role`.
6. **Reglas de estado:** pagada nunca expira; expirada no se paga/cancela/prorroga/entrega; comprador crea nueva orden.
7. **Cron:** no creado por migración; script manual `tienda_programar_expiracion.sql`.
8. **Migración nueva:** `20261203100000_tienda_reservas.sql` (incremental; las históricas intactas).
9. **Concurrencia:** pago vs expiración y cancelación vs expiración, varias rondas, sin doble liberación (P3-9/10).
10. **3B Admin de artículos en app:** editor completo con imágenes y variantes; guardado con descarte de subidas huérfanas.
11. **Límite 3B:** cámara no implementada (`cameraPermission:false`); solo galería; sin prueba en dispositivo.
12. **3C WhatsApp:** `wa.me`, número normalizado, mensaje exacto, sin número válido no hay enlace (PASS web).
13. **3D Reportes/config:** exportación y configuración solo web (DR-09/11); la app muestra reportes. Excel con `write-excel-file` 4.1.1 local, licencia incluida (sustituye a SheetJS).
14. **3E Financiero:** verificación técnica PASS; **validación contable PENDIENTE** (DR-10).
15. **Fiscal:** sin factura fiscal, NCF ni e-factura.
16. **3F Docker:** BLOCKED en el entorno; emulación con PostgreSQL nativo + shim.
17. **Hallazgo F-3F-1:** instalación limpia desde migraciones falla; baseline del repo desactualizado; migraciones < 20261114120000 sin validar.
18. **3G RBAC:** 107/107 en emulación; ajustes solo al arnés, ninguna aserción relajada.
19. **Permisos tienda:** 16 permisos, RLS, SECURITY DEFINER con `search_path` fijo, grants verificados.
20. **3H Edge:** `deno check` OK en 3 funciones; 6/6 pruebas simuladas (sin red).
21. **Brevo:** simulado/PARTIAL; correos reales no probados.
22. **Turnstile:** simulado; token de respaldo de un solo uso verificado; real NOT TESTED.
23. **app-verify.html:** acción `store-order` presente; WebView NOT TESTED.
24. **3I Integral web+app:** suites en la tabla; flujo real extremo a extremo en staging pendiente.
25. **3J Regresión MCP930:** `site.spec.js` incluido en las 52 pruebas web, sin fallos.
26. **Paridad web/móvil:** matriz definitiva en `TIENDA-PARIDAD-WEB-MOVIL.md`.
27. **Trazabilidad:** `TIENDA-TRAZABILIDAD.md` actualizada.
28. **Staging (Fase 4):** procedimiento y orden de publicación en `TIENDA-STAGING-Y-RECUPERACION.md`; no ejecutado.
29. **Recuperación:** respaldos en `/home/claude/backups/` con SHA256; sin operaciones destructivas.
30. **Seguridad:** ninguna restricción reducida para que pasen pruebas.
31. **Errores corregidos:** ver `TIENDA-AUDITORIA-FASE3.md` (p. ej. orden expirada mostraba «Confirmar pago», corregido).
32. **Riesgos abiertos:** contable, baseline, Supabase real, dispositivos, Brevo/Turnstile reales.
33. **No probado:** simulador/dispositivo, Docker, Edge Runtime real, Storage real, correos reales.
34. **Archivos clave:** migración 20261203100000, `store_audit_phase3.py`, `build_full.sh`, `shim_supabase.sql`, `baseline_fixes.sql`, `submit-store-order/index.test.ts`, `mobile/src/app/admin/tienda-articulo.tsx`.
35. **Qué necesito del propietario:** volcado de esquema de producción (solo lectura), Docker local, contable, dispositivo de prueba.
36. **Siguiente paso:** Fase 4 staging local con Docker y baseline real.
37. **Estado del repositorio:** todo sin commit; producción intacta.
