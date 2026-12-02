# Protección de proyectos ajenos — Fase 4A-FINAL (2026-12-02)

Inventario inicial (fuera del repo): `~/MCP930-respaldos-tienda/inventario-20261202-210519.txt` (contenedores, volúmenes, redes, imágenes).

| Comprobación | Inicial | Final | Resultado |
|---|---|---|---|
| Stack activo `matmax-b2-disposable-closure` (6 servicios) | Up (iniciado fuera de esta sesión) | Up ~1 h sin reinicios | Preservado |
| Volúmenes Docker | 109 | 109 + 6 nuevos (solo `mcp930-validacion` y `mcp930-mcp930-local-validacion-2`) | 0 eliminados |
| Imágenes | 22 | 22 | 0 eliminadas en esta fase |
| Redes | 31 | 31 + las de las instancias de prueba | 0 eliminadas |
| Proyectos Supabase locales detectados | MCP930 (devocional), MatMax (b2, connect, appointments, sec…), MBS (billing, integ, visual review), Club app | sin cambios | No se arrancaron, detuvieron ni consultaron |
| Respaldos `MatMaxBackups`, `MatMaxBackups-copia2`, `MatMaxBackups.sparsebundle` | presentes | presentes | Intactos (no abiertos) |

Las instancias MCP930 de prueba usan los puertos 54321-54327 (MatMax usa 5652x): sin conflictos. Se detuvieron al final con
`supabase stop --workdir` (conserva volúmenes). No se consultó ninguna base de datos ajena.
