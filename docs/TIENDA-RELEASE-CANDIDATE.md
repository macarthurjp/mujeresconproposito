# Tienda Solidaria · Release Candidates

## RC3 (vigente) · 2026-12-03
| Campo | Valor |
|---|---|
| Commit (SHA completo) | **`42bea4948a464cb881f34327bf0cdd4700ec6caa`** |
| Diferencia con RC2 | `git diff --stat 0383fe4 42bea49 -- . ':!docs'`: 4 archivos, sin migraciones |
| Cambios funcionales (Edge, se despliegan) | `send-store-notifications/index.ts` (`0de599095b5699fb`): F-BRV-1 correo de administración, F-BRV-2 estado de bloqueados; `_shared/site.ts` (`47f17ebb3968d95e`): F-BRV-3 enlaces |
| Evidencia | Brevo real en Staging: 7/7 entregados y contenido confirmado por la propietaria — `TIENDA-BREVO-VALIDACION.md` |
| Estado | Candidata técnica. **Producción NO-GO** |

## RC2 (histórico) · 2026-12-03
| Campo | Valor |
|---|---|
| Commit (SHA completo) | **`0383fe4bf3a9a2f8d21d710b45fbcaedc9f22144`** |
| Diferencia con RC1 | `git diff --stat 744a712 0383fe4 -- . ':!docs'`: 5 archivos |
| Cambios funcionales (se despliegan) | `assets/js/tienda.js` (`9971a379b22b1237`), `app-verify.html` (`cc55fd1d8cfc8b31`): en `localhost` usan el widget «MCP930 Staging»; `app-verify` en `127.0.0.1` usa la clave oficial de prueba (Maestro). **En mcp930.org, www y github.io la sitekey de producción no cambia** (comprobado en 6 orígenes) |
| Herramientas (no se despliegan) | `staging_turnstile_humano.sh`, `staging_web_local.py`, guarda de `validar_todo.py` (F-FIN-5) |
| Sin cambios | Migraciones, rollbacks, Edge Functions, app móvil (`mobile/`) |
| Evidencia | Turnstile real humano en web (**MCP-2026-000596** y, con el script reproducible, **000740** PASS); Playwright 54/54 + E2E real 5/5; unit 7/7 (89); real-local 4/4 (214); Maestro iOS (**MCP-2026-000719**) — ver `TIENDA-TURNSTILE-PRUEBA-HUMANA.md` |
| Estado | Candidata técnica. **Producción NO-GO** (mismos bloqueos que RC1) |

## RC1 (histórico)

| Campo | Valor |
|---|---|
| Versión | **RC1** |
| Commit (SHA completo) | **`744a71276a53b6c913174e2aebba100d5dc9121d`** |
| Rama / repositorio | `feature/tienda-solidaria` en `macarthurjp/mcp930-development` (privado). El repo público no se tocó |
| Base | `origin/main` `ada5e2ee9dfa` (+16 commits de la tienda) |
| Fecha | 2026-12-02 |
| Estado | **Candidata técnica aceptada en Staging. Producción NO-GO** (ver bloqueos) |

Los commits posteriores a RC1 en la rama son **solo documentación** (manifiesto, auditoría, informes). Comprobar con
`git diff --stat 744a712 HEAD -- . ':!docs'` → vacío.

## Contenido a desplegar (cuando se autorice)
| Tipo | Elemento | SHA-256 (16 primeros) |
|---|---|---|
| Migración 1 | `20261202100000_tienda_solidaria_core.sql` | `b844ad14e6b0bda8` |
| Migración 2 | `20261202110000_tienda_solidaria_orders.sql` | `0ce1330291c1bd78` |
| Migración 3 | `20261202120000_tienda_solidaria_finance.sql` | `bed5fd991ac94a4f` |
| Migración 4 | `20261202130000_tienda_fallback_action.sql` | `fe16f0367ca46bd4` |
| Migración 5 | `20261203100000_tienda_reservas.sql` | `101286179c92988d` |
| Migración 6 | `20261204100000_tienda_imagenes_url_local.sql` | `4bd29cbddfd32d7f` |
| Migración 7 | `20261204110000_tienda_reservas_permisos_columnas.sql` | `ed4378c2a2b91339` |
| Rollback | `rollbacks/20261204100000…down.sql` / `20261204110000…down.sql` | `99158ea3dc48b3d9` / `32d41b09cb752b95` |
| Rollback completo | `rollbacks/tienda_solidaria_completa.down.sql` | `434a82e7c123d306` |
| Cron | `scripts/tienda_programar_expiracion.sql` (una vez) | — |
| Edge | `submit-store-order/index.ts` | `10e75f5c5b230c80` |
| Edge | `send-store-notifications/index.ts` | `4db2ed81714507e2` |
| Edge | `form-fallback-token/index.ts` | `3caf56ac774dc8bf` |
| Edge compartido | `_shared/turnstile.ts` / `_shared/email.ts` | `c757a5a5d1d86dee` / `7bda9f7223f91ca3` |
| Web | `tienda.html`, `tienda-admin.html`, `orden.html` | `c623c8fa933ac35c`, `993fedd5b8000d5b`, `844906657dc0736e` |
| Web JS | `assets/js/tienda.js`, `tienda-core.js`, `tienda-admin.js` | `4cc0c6da9d7fcd1a`, `1f7049ce9b846e94`, `7786a46523ec8846` |
| Web | `app-verify.html` | `76c48695bab21dff` |
| App | `mobile/src/app/tienda/*`, `admin/tienda*.tsx`, `lib/tienda*.ts` (sin cambios nativos → OTA posible) | ver commit |

**No se despliega**: el baseline (`preparar_baseline.py`), `seed_referencia.sql`, scripts de prueba, `.env.funciones*`.
En producción **no** definir `TURNSTILE_TEST_HOSTNAMES` ni `EMAIL_ALLOWLIST`.

## Evidencia sobre RC1
| Verificación | Resultado |
|---|---|
| `validar_todo --modo todo` (19 pasos) | **19 PASS / 0 FAIL / 0 BLOCKED, 720 pruebas** |
| Web real E2E contra Staging | **5/5** (incl. concurrencia 8→3 e idempotencia) |
| iOS nativo (simulador) contra Staging | Compilación OK, compra real **MCP-2026-000360** |
| Casos financieros (sistema vs independiente) | **20/20**, panel **9/9** |
| Rollback completo (sintético) | Esquema idéntico a la base sin tienda (0 diferencias) |
| Contrato Brevo / guardas Turnstile | Deno 8/8 + suites existentes |

## Bloqueos para producción
DR-10 (validación contable externa), Android nativo (disco), iPhone físico, Turnstile real, Brevo real, autorización del propietario.
