"""RC7/RC8 · Utilidad de PRUEBAS: concede claves financieras como lo exige el sistema real (RC8: permisos granulares centrales).

Desde RC7 las 6 claves financieras no se obtienen por rol, plantilla, excepción ni por ser superadministrador: solo con una
autorización financiera vigente, nacida de una solicitud APROBADA por otra persona. Las suites que antes las ponían en un rol
sintético las conceden ahora con este SQL (solicitud aprobada por un aprobador sintético distinto + autorización). Solo para bases
locales/desechables de prueba.
"""
FINANCIERAS = {"store_orders.confirm_payment", "store_finance.refund", "store_finance.prepare",
               "store_finance.settle", "store_finance.receipts", "store_finance.export"}
SOLICITANTE = "00000000-0000-0000-0000-00000000a5a1"   # superadministradores sintéticos (sin cuenta): solo identificadores
APROBADOR = "00000000-0000-0000-0000-00000000a5a2"


def lit(text):
    return "'" + str(text).replace("'", "''") + "'"


def separar(perms):
    """(no financieras, financieras) de un conjunto de claves."""
    perms = set(perms)
    return perms - FINANCIERAS, perms & FINANCIERAS


def sql_conceder(uid, claves):
    """SQL que concede `claves` financieras a `uid` con el sistema granular CENTRAL (RC8-02): excepción individual permitida.
    Se ejecuta como superusuario de la base de pruebas (las guardas impiden la autoconcesión; RC8.1: a superadministradoras solo explícitas y por otra persona)."""
    return [f"insert into public.admin_user_permission_overrides (user_id, permission_key, allowed) values ({lit(uid)}, {lit(k)}, true) "
            f"on conflict (user_id, permission_key) do update set allowed = true;" for k in sorted(set(claves) & FINANCIERAS)]
