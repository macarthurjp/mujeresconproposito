# Acciones pendientes del propietario (actualizado 2026-12-03, RC5 · DR-34…DR-39)

Solo lo que necesita una persona, una decisión externa o una autorización. Las decisiones DR-01…DR-39 ya están tomadas.
**Nunca compartas secretos por chat.**

| Grupo | # | Acción | Motivo | Cómo | Desbloquea |
|---|---|---|---|---|---|
| **A · Bloqueante web** | A1 | Validación contable (DR-10) | Requisito de lanzamiento web | Enviar dossier, matriz, casos y cuestionario a tu contable; devolver P-01…P-17 firmadas | W1 |
| A · Bloqueante web | A2 | Designar la persona responsable de la revisión diaria de Brevo | DR-30 (sin webhook) | Entregarle `TIENDA-BREVO-PROCEDIMIENTO-OPERATIVO.md` y acceso a los registros de Brevo | W1/W3 |
| A · Bloqueante web | A3 | Aceptar los controles de compatibilidad C-1 y C-2 | Apps publicadas (`TIENDA-COMPATIBILIDAD-LANZAMIENTO-WEB.md`) | Confirmar por escrito: sin OTA desde `main` entre W2 y M2; permisos de tienda solo desde la web | W2 |
| **B · Móvil (posterior)** | B1 | Clic humano de Turnstile en la app | M1 | Escribir «listo para el clic iOS» | M1 |
| B · Móvil | B2 | Conectar un iPhone físico (desbloqueado, Modo desarrollador) | M1 | Avisar; se usará `staging_dispositivo.sh` (temporal, solo API) | M1 |
| B · Móvil | B3 | Liberar ≥ 25 GB de disco | Android BLOCKED (~12 GB) | `TIENDA-ALMACENAMIENTO-CIERRE.md` §4 | M3 |
| **C · Administrativa** | C1 | Revocar la clave Brevo «MCP930 Staging» | DR-39: ya no hace falta | `TIENDA-BREVO-PROCEDIMIENTO-OPERATIVO.md` §8; avisar «Brevo Staging revocada» para que la verifique y la retire de los archivos locales | Higiene de credenciales |
| **D · Autorización producción** | D1 | Autorizar el respaldo de producción y su verificación | Respaldo NOT TESTED | Confirmación escrita; se sigue `TIENDA-PLAN-RESPALDO-PRODUCCION.md` | W2 |
| D · Autorización | D2 | Autorizar el lanzamiento web (W2) | Producción NO-GO | Tras A1-A3 y D1; `TIENDA-CHECKLIST-LANZAMIENTO.md` | W2 |
| D · Autorización | D3 | Autorizar publicaciones móviles (M2, M4) | DR-38 | Tras M1/M3 | M2, M4 |
