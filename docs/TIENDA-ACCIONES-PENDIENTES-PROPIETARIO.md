# Acciones pendientes del propietario (actualizado 2026-12-03, cierre técnico · RC4 `910f324`)

El trabajo técnico autónomo está cerrado. Solo queda lo que necesita una persona, una decisión o una autorización.
**Nunca compartas secretos por chat**: guárdalos en archivos locales (permiso 600) y avísame.

Ya resuelto: preservación en GitHub privado, Staging Docker, compra nativa iOS en simulador, dossier contable, rollback, Turnstile real
en web (2026-12-03), Brevo real en Staging (7/7 entregados), procedimiento operativo de Brevo (DR-30).

| Prioridad | Acción | Motivo | Instrucciones exactas | Tiempo | Qué desbloquea |
|---|---|---|---|---|---|
| 1 | Validación contable | DR-10 bloquea producción | Enviar `TIENDA-DOSSIER-CONTABLE.md`, `TIENDA-MATRIZ-FORMULAS.md`, `TIENDA-CASOS-FINANCIEROS.md` y `TIENDA-CUESTIONARIO-CONTABLE.md` a tu contable; devolverme P-01…P-17 firmadas | 30 min + plazo del contable | Producción |
| 2 | Liberar ≥ 25 GB de disco | Android BLOCKED (~12 GB libres) | Ajustes → General → Almacenamiento; candidatos en `TIENDA-ALMACENAMIENTO-CIERRE.md` §4 (p. ej. AVD `Pixel_8` 7,4 GB si no es de otro proyecto). Yo no borro emuladores, simuladores ni volúmenes | 15 min | Android emulador |
| 3 | Clic humano de Turnstile en la app nativa | Único flujo Turnstile real sin probar | Escríbeme «listo para el clic iOS»: preparo Staging + simulador y tú marcas la casilla | 10 min | Turnstile GO completo |
| 4 | Conectar un iPhone físico (desbloqueado, Modo desarrollador activo) | Simulador ≠ teléfono | Cable + «Confiar» + Ajustes → Privacidad → Modo desarrollador; avísame | 15 min | Veredicto iPhone físico |
| 5 | Revocar o limitar la clave Brevo «MCP930 Staging» | Ya no hace falta y comparte cuota con producción | Brevo → SMTP & API → API keys → borrar o desactivar «MCP930 Staging» | 2 min | Higiene de credenciales |
| 6 | Designar la persona que revisará Brevo a diario | DR-30 (sin webhook) | Entregarle `TIENDA-BREVO-PROCEDIMIENTO-OPERATIVO.md` y acceso de solo lectura a los registros de Brevo | 20 min | Lanzamiento |
| 7 | Decidir el historial de migraciones en caso de rollback | `TIENDA-PLAN-ROLLBACK.md` §2.4 | Conservar o borrar las 7 versiones de `schema_migrations` si se revierte | 5 min | Plan de rollback cerrado |
| 8 | Elegir estrategia de lanzamiento (A web primero / B coordinado) | `TIENDA-PLAN-DESPLIEGUE-PENDIENTE.md` | Recomendación técnica: A | 5 min | Plan de despliegue |
| 9 | Autorizar respaldo de producción y despliegue | Producción NO-GO | Tras 1, 5 y 6: confirmación escrita y `TIENDA-CHECKLIST-LANZAMIENTO.md` | — | Producción |
| 10 | (Independiente) `user_roles_role_backup_20260904` | Deuda técnica (DR-19) | Respaldar fuera y eliminar, o revocar acceso. No es parte de la tienda | 10 min | Limpieza de producción |
| 11 | (Opcional) Cortafuegos de macOS | Staging publica puertos en `0.0.0.0` | Ajustes → Red → Cortafuegos, o mantener Staging detenido cuando no se use | 2 min | Red local |
