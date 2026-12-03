# Tienda Solidaria · Checklist de lanzamiento

Marcar en orden. **Un solo «No» en las secciones A-C = NO-GO.** Producción hoy: **NO-GO** (faltan A1, A3, A4, A5 y la autorización).

## A. Requisitos previos (bloqueantes)
| # | Requisito | Estado 2026-12-02 | Evidencia |
|---|---|---|---|
| A1 | Cuestionario contable firmado (DR-10) | ☐ Pendiente | `TIENDA-CUESTIONARIO-CONTABLE.md` |
| A2 | Regresión integral verde sobre el RC | ☑ | `TIENDA-AUDITORIA-FINAL.md` |
| A3 | Prueba en iPhone físico (compra + administración) | ☐ Pendiente (simulador ☑) | `TIENDA-VALIDACION-IOS.md` |
| A4 | Prueba Android (emulador o teléfono) | ☐ Bloqueada por disco | `TIENDA-VALIDACION-ANDROID.md` |
| A5 | Turnstile real (widget de Staging) y Brevo real (clave de prueba + destinatarios autorizados) | ☐ Pendiente | `TIENDA-INTEGRACIONES-ESTADO-FINAL.md` |
| A6 | Rollback probado | ☑ (sintético) | `TIENDA-PLAN-ROLLBACK.md` |
| A7 | Autorización escrita del propietario para desplegar | ☐ | — |

## B. Día del despliegue — antes
| # | Paso | ☐ |
|---|---|---|
| B1 | Respaldo B1-B7 hecho y verificado (hash, restauración local) | ☐ |
| B2 | Anotar commit RC (`TIENDA-RELEASE-CANDIDATE.md`) y comprobar `git rev-parse` igual | ☐ |
| B3 | Ventana de bajo uso; tienda en estado **inactivo** tras migrar | ☐ |

## C. Despliegue (`TIENDA-PLAN-DESPLIEGUE-PENDIENTE.md`)
| # | Paso | ☐ |
|---|---|---|
| C1 | 7 migraciones en orden (editor SQL del panel), sin baseline | ☐ |
| C2 | Edge Functions `form-fallback-token`, `submit-store-order`, `send-store-notifications`; **sin** `TURNSTILE_TEST_HOSTNAMES` ni `EMAIL_ALLOWLIST` | ☐ |
| C3 | Cron `tienda-expirar-reservas` una vez; `select jobname from cron.job` muestra una sola | ☐ |
| C4 | Destinatarios de la tienda configurados (web → Destinatarios → tienda) | ☐ |
| C5 | Roles: asignar permisos `store_*` solo a las personas autorizadas | ☐ |

## D. Verificación posterior (lectura y una orden de prueba autorizada)
| # | Comprobación | ☐ |
|---|---|---|
| D1 | `tienda_publica_config` responde; tienda aún inactiva | ☐ |
| D2 | Activar; orden de prueba del propietario desde la web → correo recibido | ☐ |
| D3 | Orden de prueba desde la app (iPhone) → número y PDF | ☐ |
| D4 | Confirmar pago, cambiar estados y cancelar/reembolsar la orden de prueba; el panel cuadra | ☐ |
| D5 | mcp930.org, la app y los formularios existentes (Únete, Contacto) siguen funcionando | ☐ |
| D6 | Registros de Edge sin errores durante 24 h | ☐ |

## E. Si algo falla
R0 (cerrar la tienda) de inmediato y seguir `TIENDA-PLAN-ROLLBACK.md`.

## Añadidos RC4 (2026-12-03)
- [ ] Desplegar exactamente RC4 `910f324` (comprobar `git diff --stat 910f324 HEAD -- . ':!docs' ':!mobile/tests'` vacío).
- [ ] Producción **sin** `TURNSTILE_TEST_HOSTNAMES`, `EMAIL_ALLOWLIST` ni `SITE_URL`.
- [ ] Compilación de tienda de la app **sin** `EXPO_PUBLIC_SUPABASE_URL/ANON_KEY/SITE_URL` locales.
- [ ] Persona responsable formada en `TIENDA-BREVO-PROCEDIMIENTO-OPERATIVO.md` (revisión diaria de Brevo).
- [ ] Clave de Brevo «MCP930 Staging» revocada o limitada.

## Añadidos RC5 / DR-34…DR-39 (2026-12-03)
- [ ] Desplegar exactamente la candidata vigente (RC5; ver `TIENDA-RELEASE-CANDIDATE.md`), no RC4.
- [ ] **C-2**: confirmado que **no** se publicará ninguna OTA desde `main` entre W2 y M2.
- [ ] **C-1**: las personas que gestionan roles saben que los permisos de tienda se asignan solo desde la web.
- [ ] `tienda_config.activa = false` al desplegar; se activa en W3 por la propietaria.
- [ ] Respaldo de producción hecho **y restaurado en prueba** (DR-36); plan de recuperación hacia delante leído.
- [ ] `user_roles_role_backup_20260904` intacta (DR-37): ningún paso la toca.
- [ ] Clave Brevo «MCP930 Staging» revocada y verificada (DR-39).
- [ ] Staging arrancado solo con `staging_local.sh` (127.0.0.1).
