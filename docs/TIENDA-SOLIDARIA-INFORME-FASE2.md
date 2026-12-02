# Tienda Solidaria · Informe final de la fase 2 (auditoría y estabilización)
Fecha: 2026-12-02 · Sin commit, push, despliegue ni operaciones remotas.

1. **Resumen ejecutivo.** Auditoría real de BD, permisos, inventario, finanzas, web y app. Se hallaron y corrigieron 6 defectos reales. Todas las pruebas locales pasan (95). La validación contra servicios reales (Supabase remoto, Turnstile, Brevo, simulador) no se pudo hacer. **Veredicto: NO-GO a producción.**
2. **Estado preservado.** Respaldo en `/tmp/backup/tienda-estado-inicial-fase2.tgz`; sin commits; cambios locales previos intactos.
3. **Metodología.** Pruebas SQL contra Postgres 16 local, Playwright con red simulada, pruebas unitarias de la app, revisión de código/grants/RLS.
4. **Trazabilidad.** `TIENDA-TRAZABILIDAD.md` (PASS/PARTIAL/NOT TESTED/BLOCKED).
5. **Inventario.** Reserva, consolidación, liberación, reposición, doble acción, carrera con 3 hilos: PASS. Vencimiento de reservas: propuesta (72 h, extensión admin, liberación automática segura), **no activada**.
6. **Finanzas.** Fórmulas aprobadas sin cambios; coherencia BD = reportes = líneas; liquidación única; reembolso con ajuste negativo. Pendiente de confirmación contable: redondeo por línea.
7. **Seguridad y permisos.** RLS, grants, search_path, tokens, SQL injection, XSS revisados (ver AUDITORIA). `rbac_audit.py`: BLOQUEADO (necesita BD completa en Docker), procedimiento documentado.
8. **Experiencia del comprador.** Cubierta en simulado; casos de conexión real, precio cambiado y agotado a mitad quedan parciales. El comprador ve que la orden no es un pago.
9. **WhatsApp.** Botón en detalle de orden (web y app), solo con WhatsApp confirmado; wa.me con teléfono normalizado y el mensaje exacto; envío manual, sin API.
10. **Paridad web/móvil.** `TIENDA-PARIDAD-WEB-MOVIL.md`. Falta en app: admin de artículos/imágenes (propuesta técnica, 2–3 días), exportes y parámetros.
11. **UX/UI.** Paleta conservada; filtros por fecha, búsqueda, avisos. Sin revisión en dispositivos reales.
12. **Correos y PDF.** Cola con reclamo atómico (sin duplicados), reintentos, enlace admin corregido, leyendas «no es factura ni comprobante de pago». Brevo real no probado.
13. **Dependencias.** SheetJS desde CDN sustituido por write-excel-file 4.1.1 (MIT, mantenida) local en `assets/vendor/`; exportación Excel verificada con descarga real.
14. **Staging.** No existe; procedimiento local Docker y remoto con comandos exactos en `TIENDA-STAGING-Y-RECUPERACION.md`. Nada ejecutado.
15. **Validaciones móviles.** `tsc` OK, lint 0 errores (1 advertencia previa), 6 pruebas unitarias OK, `expo export` Android OK. Simuladores no disponibles; sin TestFlight/Play.
16. **Regresión.** `site.spec` 26/26 (incluye auth, verificación); cambios en `form-fallback-token` y `app-verify` solo aceptan la acción `store-order`. Función Edge real: no probada.
17. **Migraciones nuevas o corregidas.** Editadas en sitio `…100000` (core) y `…110000` (orders) porque nunca se aplicaron; `…130000` (acción de respaldo) ya existía. Si algún entorno las aplicó, convertir en migraciones correctivas.
18. **Pruebas.** BD 41/41, web pública 9/9, admin 13/13, sitio 26/26, app 6/6 = **95** vs. **78** iniciales (31+8+13+26).
19. **Progreso.** ~85 % del trabajo local (código, pruebas, documentación). ~60 % de preparación para producción: falta toda la validación real (staging, Turnstile, Brevo, RBAC completo, simuladores), decisiones de negocio y admin móvil de artículos.
20. **Decisión GO/NO-GO.** **NO-GO.** Existen bloqueos de validación real. Necesito tu autorización/acción para: (a) aprobar decisiones pendientes; (b) levantar Docker/Supabase local o un proyecto staging; (c) claves de prueba de Turnstile/Brevo; (d) commit/push cuando quieras.

Documentos: DECISIONES-PENDIENTES, PARIDAD-WEB-MOVIL, STAGING-Y-RECUPERACION, AUDITORIA-FASE2, TRAZABILIDAD, CONTINUIDAD (todos en `docs/`).
