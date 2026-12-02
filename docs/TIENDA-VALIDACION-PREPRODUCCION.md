# Validación preproducción en Staging Docker (versión candidata `67580b9`)

| Bloque | Resultado | Entorno |
|---|---|---|
| Instalación de la candidata (7 migraciones) | OK | Staging Docker |
| RBAC (incl. 16 permisos de tienda, roles MCP930) | 107/107 | Staging Docker |
| Tienda BD (órdenes, finanzas, reservas, reembolsos, ajustes, liquidaciones, concurrencia en BD) | 54/54 | Staging Docker |
| Suite real (PostgREST, RLS, RPC, escalada, Storage, Edge, cron real, F-4AR-2, anti-abuso, URLs) | 33/33 | Staging Docker |
| Flujo web completo (UI) + concurrencia real (8 órdenes / 3 unidades → 3 creadas, reservada 3) + idempotencia | 5/5 | Staging Docker |
| Código de la app (RN web) contra Staging: catálogo, imágenes, detalle con variantes | OK (0 peticiones remotas) | Staging Docker (no nativo) |
| Turnstile claves oficiales contra siteverify real (aceptar / inválido / reutilizado) | 3/3 | Cloudflare (pruebas) |
| Regresión integral `validar_todo --modo todo` | 18 PASS, 0 FAIL, 0 BLOCKED, **697** | todos |
| Brevo real, widget Turnstile real, simulador/dispositivo | BLOQUEADO | — |
