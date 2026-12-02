# Preservación en GitHub privado (DR-21) — 2026-12-02

| Elemento | Valor |
|---|---|
| Repositorio privado | `macarthurjp/mcp930-development` (privado, sin Pages, wiki ni issues; **GitHub Actions desactivado** antes del primer push; 0 ejecuciones) |
| Remoto local | `development` → privado. `origin` → público **sin cambios** |
| Rama | solo `feature/tienda-solidaria` (`git push development feature/tienda-solidaria`; sin `--all`, `--mirror`, tags ni force) |
| Repo público | intacto: público, Pages activo, sin rama de la tienda, `main` sin cambios; mcp930.org 200 |
| Coste | repos privados incluidos en el plan gratuito; Actions desactivado (0 minutos) |

Auditoría de secretos previa: el historial transferido coincide con el público salvo los commits de la tienda; en sus líneas añadidas solo
aparecen datos sintéticos (URL local por defecto `postgres:postgres@127.0.0.1`, referencias ficticias `abcdefghijklmnopqrst`, JWT falso de
autopruebas). Sin `.env`, claves, volcados ni respaldos en el árbol.

**Recuperar:** `git clone --single-branch -b feature/tienda-solidaria https://github.com/macarthurjp/mcp930-development.git mcp930`
(comprobado: HEAD idéntico, 276 commits, `git fsck` sin errores). Para seguir desde el clon: `git remote add origin
https://github.com/macarthurjp/mujeresconproposito.git` solo para leer; nunca hacer push de la tienda al público.
