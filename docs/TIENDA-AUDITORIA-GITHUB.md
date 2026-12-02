# Auditoría GitHub (DR-18) — 2026-12-02

| Elemento | Valor |
|---|---|
| Repositorio | `macarthurjp/mujeresconproposito` (cuenta personal `macarthurjp`) |
| Visibilidad | **public** (sin cambios) |
| Rama principal | `main` (no modificada) |
| GitHub Pages | **activo**: fuente `main` `/`, build legacy, `cname: mcp930.org`, HTTPS forzado, estado `built`; entorno `github-pages` |
| Workflows | `Sync share pages`, `Website tests`, `pages-build-deployment` |
| Webhooks / deploy keys | 0 / 0 |
| Sitio | `https://mcp930.org` 200 (servidor GitHub.com, 185.199.108.153); `www.mcp930.org` → 301 a `https://mcp930.org/` |

## Matriz de impacto de hacerlo privado
| Componente | Depende de repo público | Impacto | Evidencia |
|---|---|---|---|
| Sitio mcp930.org | **Sí, salvo plan de pago** | En cuentas gratuitas, GitHub Pages no publica repos privados → el sitio caería | `server: GitHub.com`; Pages desde `main` |
| Plan de la cuenta | **No verificable** | Sin plan Pro/Team, el cambio apaga el sitio | El token tiene scopes `repo, workflow, gist, read:org`; no puede leer el plan (`user` scope) |
| Workflows de Actions | No | Minutos de Actions en privados cuentan contra el plan (posible coste) | 3 workflows activos |
| App móvil / Supabase / EAS | No | Ninguno conocido | Sin integración con el repo |

**Decisión (DR-18): NO se cambió la visibilidad** porque no se puede demostrar que sea seguro. **Push NO realizado** (DR-15).
Para desbloquear: confirmar el plan en github.com/settings/billing (o `gh auth refresh -s user`). Con plan Pro el cambio es seguro para
Pages; alternativa sin riesgo para el sitio: un repositorio privado aparte solo para la rama de la tienda (requiere tu autorización).
