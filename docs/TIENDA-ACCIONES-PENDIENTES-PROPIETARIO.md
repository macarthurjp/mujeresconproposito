# Acciones pendientes del propietario (actualizado 2026-12-02, Fase 4B-DOCKER)

Staging Cloud descartado: Staging Docker local operativo (no requiere acción).

Resuelto: preservación en GitHub privado (`mcp930-development`), cierre técnico de la Fase 4A.

| # | Acción | Desbloquea | Cómo |
|---|---|---|---|
| 2 | Cuenta Cloudflare: crear un widget Turnstile de **Staging** y darme sitekey/secret de ese widget | Turnstile real | Dashboard de Cloudflare → Turnstile → Add widget (hostname de pruebas). |
| 3 | Brevo: clave de API de prueba y **lista de destinatarios de prueba autorizados** | Brevo real | Se configurará en `EMAIL_ALLOWLIST`; no se enviará a nadie más. |
| 4 | Validación contable (DR-10) | Producción | `TIENDA-RESUMEN-CONTABLE.md`. |
| 5 | Pruebas en iPhone y Android | Producción | `TIENDA-CHECKLIST-MOVIL.md`. |
| 6 | (Independiente) `user_roles_role_backup_20260904` | Deuda técnica | DR-19. |

Opcional: 18 volúmenes Docker de instancias MCP930 de prueba (detenidas). Yo no borro volúmenes.
