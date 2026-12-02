# Tienda Solidaria · Auditoría Fase 3

Fecha: 2026-12-02. Entorno: PostgreSQL 16 local (emulación), Deno 2.9.6, Playwright, jest-expo. Sin red, sin producción.

## RBAC (lote 3G)
`supabase/tests/rbac_audit.py` contra `mcp_full` (todas las migraciones desde 20261114120000 + tienda): **107/107 PASS**.
Ajustes al arnés (no a la seguridad): `eventos.id` bigint en el baseline local; el rol «Revisión App Store» se asigna tras sembrar la cuenta (la migración lo hace en el momento de migrar); el shim concede privilegios de tabla sobre `storage.objects` como lo hace Supabase (RLS sigue mandando). Ninguna aserción de seguridad se relajó.
Permisos de la tienda (16), RLS en todas las tablas `tienda_*`, SECURITY DEFINER con `search_path` fijo, grants de las RPC nuevas: cubiertos por `store_audit.py` (2, 2b, 15, 19, P2-8, P3-3, P3-4: la expiración solo la ejecuta `service_role`; la prórroga exige `store_orders.status`).
**No cubierto:** políticas reales de Storage sobre Supabase (emulado), Auth real.

## Edge Functions (lote 3H)
- `deno check` de `submit-store-order`, `send-store-notifications`, `form-fallback-token`: OK.
- `submit-store-order/index.test.ts` (Deno, **6/6 PASS**, `--allow-env` sin `--allow-net`, Turnstile y PostgREST simulados): orden válida, importes del cliente descartados, Turnstile/acción/host incorrectos → 403, validación de entrada → 400, errores de negocio en español sin filtrar detalles internos, idempotencia sin reenvío, token de respaldo de un solo uso (reutilizado, falsificado o de otra acción → 403).
- `send-store-notifications` con Brevo simulado: **PARTIAL** (solo comprobación de tipos y pruebas de BD de la cola P2-10/12/13). No hay prueba de ejecución del Edge Runtime real.
- `app-verify.html` acepta la acción `store-order`; probado por lectura, **NOT TESTED** en WebView real.

## Limitaciones conocidas
- Captura con cámara en la app no implementada (`cameraPermission:false` en app.json); solo galería.
- Nada probado en simulador/dispositivo iOS/Android.
- Dependencia de Excel: `write-excel-file` 4.1.1 local (sha256 `d57b5973…c8e`), con su licencia en `assets/vendor/`.
