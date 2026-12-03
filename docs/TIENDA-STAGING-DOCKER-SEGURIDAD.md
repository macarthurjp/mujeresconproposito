# Staging Docker · seguridad

- `local_up.sh`: `ENTORNO` solo DEV o STAGING_LOCAL; `PROJECT_ID` no puede contener la referencia de producción; aborta ante URLs
  `*.supabase.co`, pooler o variables con la referencia de producción; exige base y API en 127.0.0.1; no reutiliza copias. 16 autopruebas.
- `validar_todo.py` y la suite real abortan si el destino no es local; `tienda-real.spec.js` aborta si `SB_URL` no es loopback y bloquea
  cualquier petición a `*.supabase.co`.
- **Corrección 2026-12-03:** hasta DR-35 los puertos se publicaban en 0.0.0.0 (accesibles desde la red local). Ahora: arrancar con `staging_local.sh` (solo 127.0.0.1, verificado) y, para un dispositivo físico, `staging_dispositivo.sh` (temporal, solo API). Ver `TIENDA-STAGING-SEGURIDAD.md`.
- Turnstile: `TURNSTILE_TEST_HOSTNAMES` solo actúa con Supabase local; correo: `EMAIL_ALLOWLIST`.
- Sin datos reales: usuarios `@example.org`, imágenes PNG sintéticas.
