# Equivalencia Staging Docker ↔ Supabase Cloud

| Elemento | Docker local | Cloud (producción) | Clasificación |
|---|---|---|---|
| PostgreSQL | 17.6.1.127 | 17.6.1.127 | Validado |
| Esquema | baseline del volcado real + migraciones | origen del baseline | Validado (instalación y actualización equivalentes) |
| Extensiones | pg_cron 1.6.4, pg_net 0.20.3, pgcrypto, uuid-ossp, vault | mismas versiones | Validado |
| Auth / JWT | gotrue v2.190.0, JWT de demo locales | misma versión, claves propias | Equivalencia parcial (claves y políticas de contraseña/SMTP distintas) |
| PostgREST | v14.5 | v14.5 | Validado |
| Storage | v1.60.10, http://127.0.0.1 | https, CDN | Equivalencia parcial (TLS/CDN; F-4F-1) |
| Edge Runtime | v1.76.2 vía `functions serve` | runtime gestionado | Equivalencia parcial (límites de CPU/memoria/tiempo distintos) |
| pg_cron | ejecución real registrada | mismo motor | Validado (programación); horario real pendiente en producción |
| Red / TLS / CORS | HTTP local; CORS probado con origen mcp930.org | HTTPS + dominio | Pendiente de comprobación en producción |
| Secretos | locales/prueba | propios del proyecto | No reproducible localmente |
| Correo | Brevo ficticio | Brevo real | No reproducible sin credenciales (bloqueado) |
| Turnstile | claves oficiales de prueba (siteverify real 3/3) | widget real | Equivalencia parcial; widget real pendiente |
| Límites del plan, capacidad, rendimiento | máquina local | cuotas del plan | No reproducible localmente |

Staging Docker **no** es una validación completa de Supabase Cloud. Comprobaciones futuras (solo con autorización, no destructivas):
lectura de versiones, `select` de permisos de columna de `tienda_ordenes`, extensiones y bucket tras desplegar; ver `TIENDA-PLAN-DESPLIEGUE-PENDIENTE.md`.

## Fase final (2026-12-02)
DR-25: Staging Docker es el entorno de preproducción definitivo. Nuevas equivalencias comprobadas: app iOS nativa contra Staging (orden real),
Edge de Staging → API real de Brevo (rechazo con clave ficticia, registro de error correcto), Turnstile real de Cloudflare con sitekey de prueba
desde la WebView nativa. Sigue sin equivalencia: secretos/claves reales, dominio HTTPS, cuotas del plan Cloud.

## Nota RC4 (2026-12-03)
Sin cambios de equivalencia: RC4 no altera migraciones. La regresión destructiva se ejecutó en una instancia Docker desechable con el
mismo `local_up` (baseline real + migraciones), equivalente a Staging en esquema. Diferencias conocidas sin cambios (respaldo y cron
gestionados de Supabase Cloud, red local en `0.0.0.0`).
