# Acciones pendientes del propietario (actualizado 2026-12-02, Fase final · RC1)

Resuelto: preservación en GitHub privado, cierre de la Fase 4A, Staging Docker (DR-25), compilación y compra nativa iOS en simulador,
dossier contable, rollback completo probado. **Nunca compartas secretos por chat**: guárdalos en archivos locales y avísame.

| Prioridad | Acción | Motivo | Instrucciones exactas | Tiempo estimado | Qué desbloquea |
|---|---|---|---|---|---|
| 1 | Entregar el dossier contable y obtener el cuestionario firmado | DR-10 bloquea producción | Enviar `TIENDA-DOSSIER-CONTABLE.md`, `TIENDA-MATRIZ-FORMULAS.md`, `TIENDA-CASOS-FINANCIEROS.md` y `TIENDA-CUESTIONARIO-CONTABLE.md` (imprimibles a PDF) a tu contable; devolverme las respuestas P-01…P-17 | 30 min tuyos + plazo del contable | Validación contable → producción |
| 2 | Liberar ≥ 15 GB de disco | Android nativo bloqueado; la compilación iOS dejó el disco en 1,7 GB | Ajustes del Sistema → General → Almacenamiento: revisar Papelera, Descargas, otros simuladores/emuladores que no uses (p. ej. `Pixel_8`, 7,4 GB, solo si no es de otro proyecto). Yo no borro volúmenes ni emuladores | 15 min | Prueba Android (`TIENDA-VALIDACION-ANDROID.md`) |
| 3 | ~~Turnstile de Staging~~ **Hecho 2026-12-03** (widget creado, compra web humana OK). Queda opcional: repetirla en la app nativa | — | Cloudflare → Turnstile → *Add widget* «MCP930 Staging», hostname `localhost`. Crear `~/mcp930-tienda-staging-local/.env.funciones.real` (permiso 600) con `TURNSTILE_SECRET=…` y anotar la sitekey ahí también. Avisarme | 10 min | Turnstile real |
| 4 | ~~Brevo de prueba~~ **Hecho 2026-12-03** (7/7 entregados). Pendiente antes de producción: webhook de rechazos de Brevo (O-BRV-1); al acabar las pruebas, revocar o limitar la clave «MCP930 Staging» | — | Brevo → SMTP & API → nueva clave «MCP930 Staging». En el mismo archivo: `BREVO_API_KEY=…`, `EMAIL_FROM=…` (remitente verificado) y `EMAIL_ALLOWLIST=` con 1-3 correos tuyos. Avisarme | 10 min | Correos reales de órdenes |
| 5 | Probar en tu iPhone | Simulador ≠ teléfono (cámara, push, rendimiento) | Con la app de desarrollo o TestFlight (cuando lo autorices): compra completa + administración, según `TIENDA-CHECKLIST-MOVIL.md` | 30 min | A3 del checklist |
| 6 | Decidir el historial de migraciones en caso de rollback | Plan de rollback §2.4 | Elegir: conservar o borrar las 7 versiones en `schema_migrations` si algún día se revierte | 5 min | Plan de rollback cerrado |
| 7 | Autorizar el despliegue | Producción NO-GO hasta entonces | Solo tras 1-5: confirmar por escrito y seguir `TIENDA-CHECKLIST-LANZAMIENTO.md` | — | Producción |
| 8 | (Independiente) `user_roles_role_backup_20260904` | Deuda técnica con correos antiguos | Decidir respaldarla fuera y eliminarla, o revocar acceso (DR-19). No es parte de la tienda | 10 min | Limpieza de producción |

Opcional: volúmenes Docker de instancias MCP930 de prueba detenidas (yo no los borro).
