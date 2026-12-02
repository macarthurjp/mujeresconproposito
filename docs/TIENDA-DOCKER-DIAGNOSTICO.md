# Diagnóstico Docker / Supabase local · Fase 4A-01

Fecha: 2026-12-02. **Causa exacta del bloqueo: política de salida de red del entorno de ejecución (proxy de agente), no Docker ni Supabase CLI.**

## Evidencia
| Comprobación | Resultado |
|---|---|
| Arquitectura / recursos | x86_64, 2 CPU, 8 GB RAM, 28 GB libres |
| Docker | 29.9.3; Compose v5.7.1; buildx 0.39 |
| Daemon | Estaba caído por un `docker.pid` obsoleto (PID inexistente); tras retirar el pid de **este** sandbox arranca bien (overlayfs, cgroupfs, 0 imágenes, 0 contenedores) |
| Supabase CLI | 3.5.0 (npm); acepta la `config.toml` del repo y empieza a resolver imágenes |
| Imágenes que exige el CLI 3.5.0 | `public.ecr.aws/supabase/{postgres:17.12.0.006, gotrue:v2.199.0, postgrest:v16.6, kong:2.8.1, realtime:v2.181.0, logflare:1.50.15, vector:0.58.0-alpine, mailpit:v1.31.3}` y otras |
| Imágenes locales | Ninguna |
| Acceso a registros | `CONNECT public.ecr.aws:443`, `registry-1.docker.io:443`, `ghcr.io:443` → **HTTP 403 «agent proxy: no rule or network setting allows this host»** |
| Hosts permitidos | npm, PyPI, crates.io, jsr (solo npm/pypi/crates responden), GitHub por git; **no** registros de contenedores ni proxy.golang.org |

## Vías alternativas evaluadas
- Construir GoTrue/PostgREST/Storage/Edge Runtime desde fuente: Go (proxy.golang.org) y las descargas de releases de GitHub están bloqueados; PostgREST es Haskell, Edge Runtime es Rust con árbol de dependencias de GitHub. No es viable ni "oficial" sin red.
- Saltarse el proxy (rutas directas, cambiar `NO_PROXY`): **no se hizo**, sería evadir un control de seguridad.
- Imágenes de origen desconocido: no se usaron.
Resultado: **BLOCKED por entorno**. Hallazgo menor: el CLI usa PostgreSQL **17**; las pruebas nativas corren en **16**.

## Procedimiento reproducible para la computadora del propietario
Requisitos: Docker Desktop (o Engine) en marcha, ≥ 8 GB RAM libres, ≥ 10 GB de disco, Node ≥ 20, Supabase CLI ≥ 2.x/3.x (`npm i -g supabase` o `brew install supabase/tap/supabase`), conexión a `public.ecr.aws`.
```bash
cd mujeresconproposito
docker info | grep "Server Version"        # el daemon responde
supabase --version
supabase start                              # descarga ~10 imágenes; usa claves LOCALES
supabase status -o env                      # API_URL, ANON_KEY, SERVICE_ROLE_KEY, DB_URL (locales)
```
Resultado esperado: servicios `db`, `auth`, `rest`, `storage`, `realtime`, `edge-runtime`, `kong`, `studio`, `inbucket/mailpit` «healthy»; API en `http://127.0.0.1:54321`, DB en `127.0.0.1:54322`.
Antes de migrar confirma que el host es `127.0.0.1`. **No ejecutes `supabase link` ni `supabase db push`.** Para reconstruir: aplicar el baseline real (volcado) y luego las migraciones en orden (`supabase db reset` solo funcionará cuando exista el baseline; ver `TIENDA-BASELINE-INVENTARIO.md`). Después: `PSQL="psql postgresql://postgres:postgres@127.0.0.1:54322/postgres" python3 supabase/tests/rbac_audit.py` (el script usa `PSQL`) y `store_audit.py`. Funciones: `supabase functions serve --env-file supabase/.env.local` con `TURNSTILE_SECRET` de prueba de Cloudflare y `BREVO_API_KEY=dummy`.
Parar sin borrar datos: `supabase stop` (sin `--no-backup`); no uses `supabase db reset` en una instancia con datos que quieras conservar.
