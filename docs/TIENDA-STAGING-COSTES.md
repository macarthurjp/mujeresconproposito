# Staging · costes y capacidad (DR-23) — 2026-12-02 · **BLOQUEADO**

| Comprobación | Resultado |
|---|---|
| Organización Supabase | una: `ktgtlrienxtoctuztpwx` |
| Proyectos | `MujeresConProposito` (producción, ACTIVE) · `EventPlanning` (INACTIVE, no ocupa plaza activa) |
| Plan de la organización | **no verificable**: la CLI no lo expone y leer la credencial de la CLI desde el llavero para consultar la API fue bloqueado por un control de seguridad (no se forzó) |
| Plazas gratuitas | El plan gratuito admite 2 proyectos activos: habría 1 plaza **solo si** la organización es gratuita. En Pro, cada proyecto adicional se factura |

**Decisión:** sin evidencia de coste cero, **no se creó Staging** (DR-23). Tampoco se pausó, movió ni modificó ningún proyecto.
Para desbloquear: confirmar en supabase.com → organización → Billing que el plan es **Free**, o autorizar expresamente el coste.
