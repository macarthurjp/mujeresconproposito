"""RC7 (DEC-1) · Utilidad de PRUEBAS: concede claves financieras como lo exige el sistema real.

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
    """SQL que concede `claves` financieras a `uid` (como superusuario de la base de pruebas)."""
    out = []
    for k in sorted(set(claves) & FINANCIERAS):
        out.append(
            "with s as (insert into public.admin_permiso_solicitudes (beneficiario, permission_key, motivo, solicitante, estado, resuelta_por, resuelta_at) "
            f"values ({lit(uid)}, {lit(k)}, 'Autorización sintética de prueba (DEC-1)', {lit(SOLICITANTE)}, 'aprobada', {lit(APROBADOR)}, now()) returning id) "
            f"insert into public.admin_permisos_financieros (user_id, permission_key, solicitud_id) select {lit(uid)}, {lit(k)}, id from s;")
    return out
