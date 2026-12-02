# Turnstile (DR-24) — estado

| Modalidad | Estado |
|---|---|
| Clave pública de pruebas que **siempre rechaza** (`2x…AA`) | Usada en la suite real local: token inválido → 403 |
| Clave pública de pruebas que **siempre acepta** (`1x…AA`) + `TURNSTILE_TEST_HOSTNAMES=example.com` (solo local) | Usada en el flujo web real local. **No** es validación del servicio real |
| Comprobación de hostname/acción reales | Activa: el servidor rechazó `example.com` hasta configurar la lista local (correcto) |
| Token de respaldo de un solo uso y límite anti-abuso (5/IP/h → 429) | PASS en Supabase local real |
| Widget real independiente (Cloudflare) | **BLOQUEADO**: requiere cuenta Cloudflare del propietario y Staging |
