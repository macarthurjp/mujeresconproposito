# Brevo (DR-24) — estado

- Integración preparada: `EMAIL_ALLOWLIST` impide enviar a destinatarios no autorizados (aunque la orden sintética traiga otro correo).
- En local: clave ficticia → el envío falla y **la orden se crea igualmente** (registrado en el log: «Fallo al enviar notificación…»).
- **BLOQUEADO** el envío real: requiere Staging, una clave de prueba de Brevo independiente y destinatarios de prueba autorizados por el propietario.
  No se enviaron correos reales. No se crearon campañas ni contactos.
