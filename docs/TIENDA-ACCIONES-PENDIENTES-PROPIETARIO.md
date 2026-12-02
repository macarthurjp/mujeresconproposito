# Acciones pendientes del propietario (actualizado 2026-12-02, cierre de Fase 4A-FINAL)

Resuelto en 4A-FINAL: espacio (13 GB libres), Supabase local real validado, bucket verificado, protección de proyectos comprobada.

| # | Acción | Desbloquea | Cómo |
|---|---|---|---|
| 1 | **Confirmar el plan de GitHub** de la cuenta `macarthurjp` | Hacer privado el repo y el push (DR-15/18) | github.com/settings/billing. Con plan **Pro** (o superior) GitHub Pages sigue sirviendo mcp930.org desde un repo privado. Con plan **gratuito**, hacerlo privado **apagaría el sitio**: alternativa, autorizar un repo privado aparte solo para `feature/tienda-solidaria`. |
| 2 | Hacer el push (lo hago yo con tu confirmación del punto 1) | Preservación remota (Nivel 2) | 5 commits locales: `b72fb97`, `32cd9d7`, `a17b576`, `7c5f15e` y el de documentación. Respaldo local en bundle mientras tanto. |
| 3 | Autorizar la Fase 4B (Staging) | Staging | `TIENDA-STAGING-FASE4B.md` §7-8. Proyecto Supabase aparte (posible coste), Turnstile/Brevo de prueba. |
| 4 | Validación contable del redondeo (DR-10) | GO producción | `TIENDA-RESUMEN-CONTABLE.md` con tu contador. |
| 5 | Pruebas en iPhone y Android | GO producción | `TIENDA-CHECKLIST-MOVIL.md`; la app de desarrollo ya puede apuntar al Supabase local (`local_up.sh`). |
| 6 | (Independiente) Decidir sobre `user_roles_role_backup_20260904` | Deuda técnica | DR-19: se conserva; evaluar en una operación aparte. |
| 7 | Revisión final y decisión de producción | — | Hoy **NO-GO**. |

Opcional: las 2 instancias de prueba (detenidas) ocupan 6 volúmenes Docker `*mcp930*validacion*`; puedes conservarlas o borrarlas tú
(yo no borro volúmenes).
