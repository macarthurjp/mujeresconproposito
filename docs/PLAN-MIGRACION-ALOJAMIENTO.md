# Plan: mover el sitio de GitHub Pages a Cloudflare Pages y privatizar los repositorios

**Estado: PLAN, no ejecutado.** Requiere autorización expresa (toca DNS y despliegue). Se hará después de cerrar la tienda.

## Por qué
GitHub Pages en plan gratuito exige repositorio público. Para hacer privados los repositorios hay que alojar el sitio en otro lugar. Recomendado: **Cloudflare Pages** (gratuito, admite repos privados y dominio propio).

## Antes de empezar (verificar, solo lectura)
1. GitHub → repo → Settings → Pages: ¿está activo? ¿rama y carpeta de publicación? ¿dominio `mcp930.org`?
2. Dónde está el DNS de `mcp930.org` (Cloudflare u otro) y qué registros apuntan a GitHub (A `185.199.108-111.153`, CNAME `macarthurjp.github.io`).
3. Qué otros repos tuyos usan Pages.

## Pasos
1. Cloudflare → Workers & Pages → Create → Pages → conectar el repositorio (la app de Cloudflare pide acceso a ese repo, incluso privado). Sin comando de build (sitio estático); directorio de salida: raíz.
2. Probar en la dirección temporal `*.pages.dev` (que cargue el sitio, formularios, admin y Turnstile).
3. En el proyecto de Pages añadir el dominio personalizado `mcp930.org` y `www`. Si el DNS ya está en Cloudflare el cambio es inmediato y reversible (restituir los registros previos).
4. Comprobar el sitio en `https://mcp930.org` durante 24 h; mantener Pages de GitHub activo hasta entonces.
5. Actualizar la lista de hosts permitidos en las Edge Functions (`macarthurjp.github.io` → el nuevo host si procede) y los orígenes de Turnstile/CORS. **Esto es un despliegue de funciones: requiere autorización aparte.**
6. Desactivar Pages en GitHub y pasar los repositorios a privado (Settings → Danger zone → Change visibility).

## Puntos a vigilar
- `sync-share-pages.yml` hace commit cada hora desde Actions: en privado consume minutos (≈ 720 ejecuciones/mes; el plan gratuito incluye 2 000 min). Cloudflare Pages reconstruirá en cada commit.
- Las páginas `d/` e `i/` de vista previa para compartir deben seguir accesibles públicamente (están en el sitio, no en el repo).
- Webhooks y secretos del repo: revisar antes de privatizar.
- Cuenta de GitHub: no puede ser «privada» entera; sí todos los repositorios.

## Reversión
Restaurar los registros DNS anteriores y reactivar Pages en GitHub (mientras el repo siga público).
