# Volcado estructural de referencia (tarea del propietario) — Fase 4A-03

**Estado: BLOCKED hasta que el propietario entregue un volcado autorizado.** Claude no accede a producción.

## Qué se necesita
Solo la **estructura** del esquema `public` (tablas, tipos, funciones, triggers, índices, políticas RLS, grants) y, opcionalmente, las políticas del esquema `storage`. Sin filas, sin usuarios, sin contraseñas, sin tokens, sin archivos.

## Pasos (en tu computadora)
1. Instala/actualiza Supabase CLI e inicia sesión: `supabase login`.
2. Desde la carpeta del proyecto ejecuta: `bash supabase/scripts/volcado_estructural.sh`
   - Pide la cadena de conexión **sin eco** (no se guarda y **no debes pegarla en el chat**). Úsala solo localmente. Si prefieres, usa `supabase link` y quita `--db-url`.
   - Solo lanza `supabase db dump` (lectura) con `--schema public` (sin datos), roles sin contraseñas y políticas de storage.
3. El script ejecuta `revisar_volcado.py`, que **bloquea** si encuentra: filas (`INSERT`/`COPY`), JWT, claves secretas, contraseñas/hash SCRAM, URL con credenciales, cabeceras `Authorization`, claves Brevo/Resend. Y **avisa** (revisión humana) de correos, `cron.schedule`, `vault.create_secret` y claves publicables.
4. Revisión manual obligatoria antes de entregar: abrir `public.sql` y buscar valores sensibles en **funciones, comentarios (`COMMENT ON`), valores por defecto y comandos de cron**; sustituir cada valor real por `<REDACTADO>`.
5. Entrega solo `public.sql` y `storage-policies.sql` (por el canal de archivos). **No** entregues `roles.sql` si contiene algo más que nombres; **no** lo subas a Git.

## Qué hará Claude al recibirlo
Reconstruir en local desechable, comparar contra (B) migraciones, (C) esquema emulado y (D) esquema tras la tienda; generar la matriz de diferencias del lote 4A-04 y proponer baseline + migraciones correctivas.

## Actualización 4A-R (script endurecido)
`volcado_estructural.sh` ahora: rechaza salida dentro del repo (exit 2), verifica el ref esperado (3), borra archivos si detecta filas de datos (4) y conserva los archivos si el revisor bloquea (5). `revisar_volcado.py` distingue claves secretas `sb_secret_` (bloqueo) de publicables y cron/vault (informativos). 11 pruebas sintéticas pasan; **no se ha ejecutado contra producción**. Limitación: en el sandbox no hay Docker utilizable (registros 403), por lo que `pg_dump` vía contenedor no se probó; en el computador del propietario Docker sí funcionará.

## Actualización 4A-R (2026-12-02): EJECUTADO
Estado: **hecho** (solo estructura, lectura). Ejecutado en el computador del propietario con la sesión de Supabase CLI ya autenticada
(`supabase db dump --linked`, identidad del proyecto verificada); no se manejaron contraseñas. Resultado en `~/MCP930-volcado/`
(fuera del repo, 600), `MANIFEST.txt`, revisión APTO. Detalle y comparación: `TIENDA-RECONCILIACION-BASELINE.md`.
Defectos corregidos en las herramientas al usarlas con el volcado real: F-4AR-1b (psql fallido borraba el volcado) y F-4AR-3
(`insert into` dentro de funciones tomado por datos: habría borrado el volcado válido). `selftest_volcado.py`: 18/18.
Para repetirlo con cadena de conexión: `OUT=~/MCP930-volcado-AAAAMMDD EXPECTED_REF=jkunywiyiyidhyodsbfh bash supabase/scripts/volcado_estructural.sh`
(pooler en modo sesión; psql de Homebrew se detecta solo).
