# Traslado al entorno local del propietario (DR-16) · Fase 4A-R

Estado: el trabajo está en un commit **local** de la rama `feature/tienda-solidaria` (base `8349304`). **No se hizo push**: el repositorio `macarthurjp/mujeresconproposito` figura como **público** y DR-15 autoriza solo un repositorio **privado**; además no se pudo verificar (API bloqueada) la configuración de GitHub Pages ni los webhooks. Workflows revisados: `test.yml` solo corre en push/PR a `main`; `sync-share-pages.yml` solo por cron/dispatch en la rama por defecto → un push a la rama no los dispara, pero eso no basta para autorizar publicar el código en un repo público.

## Cómo traer el trabajo (sin push)
1. Descarga `tienda-fase4a.bundle` (adjunto) y su SHA256 `SHA256SUMS-bundle.txt`.
2. En tu computadora, dentro de tu clon de `mujeresconproposito` (rama `main` limpia):
```bash
git status                                   # no debe haber cambios que perder
shasum -a 256 -c SHA256SUMS-bundle.txt
git fetch /ruta/a/tienda-fase4a.bundle feature/tienda-solidaria:feature/tienda-solidaria
git checkout feature/tienda-solidaria
git rev-parse HEAD                           # debe ser el SHA indicado en el informe
```
3. Si tu repo remoto es privado y quieres respaldo remoto: `git push -u origin feature/tienda-solidaria` (sin force; nunca a `main`).
4. Abre Claude Code en esa carpeta y pega la fase 4A-R; ya hay Docker, red a registros y acceso (solo lectura) que este sandbox no tiene.

## Qué hará falta localmente
Docker en marcha; `supabase start` (ver `TIENDA-DOCKER-DIAGNOSTICO.md`); volcado estructural con `supabase/scripts/volcado_estructural.sh` (credenciales por entrada oculta, nunca en el chat); decisión de baseline (`TIENDA-BASELINE-INVENTARIO.md`).
