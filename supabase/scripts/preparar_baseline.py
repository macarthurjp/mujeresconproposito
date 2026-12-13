#!/usr/bin/env python3
"""Prepara el BASELINE estructural (estrategia A, DR-13) a partir de un volcado ya revisado (revisar_volcado.py APTO).

Uso: python3 preparar_baseline.py volcado/public.sql salida/baseline.sql --corte 20261130100000 [--storage volcado/storage-policies.sql] [--extensiones volcado/extensiones.txt]

Por qué no basta con cargar el volcado tal cual (hallazgo F-4AR-2, 2026-12-02, con el volcado real):
  Supabase (y el shim de emulación) tienen PRIVILEGIOS POR DEFECTO en el esquema public que conceden
  ALL/EXECUTE a anon, authenticated y service_role sobre todo objeto nuevo. pg_dump solo escribe
  `REVOKE ... FROM PUBLIC` + los `GRANT` explícitos; nunca "quítaselo a anon", porque en producción nunca lo tuvo.
  Cargado en un Supabase nuevo, CADA función y tabla quedaría abierta a anon (p. ej. devocional_apply_pending,
  que en producción solo puede ejecutar service_role). El volcado restablece esos privilegios por defecto AL FINAL,
  después de crear los objetos. Este script antepone la revocación de los privilegios por defecto para que los
  objetos queden EXACTAMENTE con los permisos de producción, y deja que las líneas finales del volcado los
  restablezcan para las migraciones posteriores.

Se niega a trabajar si el volcado contiene filas de datos o secretos (reutiliza revisar_volcado.py).
La salida debe quedar FUERA del repositorio hasta que el propietario decida versionarla (repo hoy público).
"""
import hashlib, os, re, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import revisar_volcado  # noqa: E402

ROLES = "anon, authenticated, service_role"
CABECERA = """-- BASELINE estructural MCP930 (estrategia A, DR-13). Generado por supabase/scripts/preparar_baseline.py
-- Corte: migraciones <= {corte} ya incluidas. Aplicar después SOLO las migraciones posteriores al corte.
-- Origen: {origen} (sha256 {sha}). Solo estructura; revisado con revisar_volcado.py (APTO).
-- No editar a mano: regenerar desde un volcado revisado.

-- F-4AR-2: sin esto, los privilegios por defecto del entorno abrirían a anon/authenticated
-- todo objeto creado abajo. El propio volcado los restablece al final para las migraciones posteriores.
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON TABLES FROM {roles};
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON SEQUENCES FROM {roles};
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON FUNCTIONS FROM {roles};

"""


POLITICA_STORAGE = re.compile(r'^CREATE POLICY "[^"]+" ON "storage"\."objects".*?;\s*$', re.S | re.M)


def politicas_storage(ruta):
    """Solo las políticas de storage.objects: el resto del esquema storage lo gestiona Supabase."""
    texto = open(ruta, encoding="utf-8").read()
    if revisar_volcado.main([ruta]) != 0:
        raise SystemExit("ERROR: el volcado de storage tiene hallazgos que bloquean.")
    return POLITICA_STORAGE.findall(texto)


# Extensiones que Supabase ya trae en una instalación nueva; el resto se crea (hallazgo F-4AR-6).
EXT_BASE = {"plpgsql", "pgcrypto", "uuid-ossp", "pg_stat_statements", "supabase_vault", "pg_graphql"}


def extensiones(ruta):
    """Lee `nombre|versión|esquema` (una por línea; lo guarda volcado_estructural.sh) y devuelve los CREATE EXTENSION
    necesarios. El volcado de `public` no las incluye: sin pg_cron/pg_net una instalación nueva no tiene tareas programadas."""
    sql = []
    for linea in open(ruta, encoding="utf-8").read().splitlines():
        partes = linea.strip().split("|")
        if len(partes) != 3 or not all(re.fullmatch(r"[a-z0-9_-]+|[0-9.]+", p) for p in partes): continue
        nombre, version, esquema = partes
        if nombre in EXT_BASE: continue
        sql.append(f'CREATE EXTENSION IF NOT EXISTS "{nombre}" WITH SCHEMA "{esquema}"; -- producción: {version}')
    return sql


def preparar(origen, destino, corte, storage=None, ext=None):
    if not re.fullmatch(r"\d{14}", corte or ""):
        raise SystemExit("ERROR: --corte debe ser una versión de migración de 14 dígitos (p. ej. 20261130100000).")
    repo = subprocess.run(["git", "-C", HERE, "rev-parse", "--show-toplevel"], capture_output=True, text=True).stdout.strip()
    if repo and os.path.abspath(destino).startswith(repo + os.sep):
        raise SystemExit("ERROR: la salida está DENTRO del repositorio (público). Elige una ruta fuera; versionarlo es decisión del propietario.")
    texto = open(origen, encoding="utf-8").read()
    lineas = texto.splitlines()
    if revisar_volcado.lineas_con_datos(lineas):
        raise SystemExit("ERROR: el volcado contiene filas de datos; no se genera baseline.")
    if revisar_volcado.main([origen]) != 0:
        raise SystemExit("ERROR: revisar_volcado.py encontró hallazgos que bloquean; corrígelos antes.")
    if not any(l.startswith("ALTER DEFAULT PRIVILEGES") for l in lineas):
        print("AVISO: el volcado no restablece privilegios por defecto; las migraciones posteriores no recibirán los de Supabase.")
    sha = hashlib.sha256(texto.encode("utf-8")).hexdigest()
    os.makedirs(os.path.dirname(os.path.abspath(destino)), exist_ok=True)
    with open(destino, "w", encoding="utf-8") as f:
        f.write(CABECERA.format(corte=corte, origen=os.path.basename(origen), sha=sha, roles=ROLES))
        if ext:
            lineas_ext = extensiones(ext)
            f.write("-- Extensiones de producción que no trae el volcado de public (F-4AR-6).\n" + "\n".join(lineas_ext) + "\n\n")
            print(f"Extensiones añadidas: {len(lineas_ext)}")
        f.write(texto)
        if storage:
            pols = politicas_storage(storage)
            f.write("\n\n-- Políticas de storage.objects (hallazgo F-4AR-4): el baseline de public no las incluye y sin ellas\n"
                    f"-- nadie puede subir imágenes. Origen: {os.path.basename(storage)}. Se recrean de forma idempotente.\n")
            for pol in pols:
                nombre = re.match(r'CREATE POLICY ("[^"]+")', pol).group(1)
                f.write(f'DROP POLICY IF EXISTS {nombre} ON "storage"."objects";\n{pol}\n')
            print(f"Políticas de storage añadidas: {len(pols)}")
    os.chmod(destino, 0o600)
    print(f"Baseline listo: {destino} (corte {corte}, origen sha256 {sha[:12]}…)")


if __name__ == "__main__":
    args = sys.argv[1:]
    if len(args) < 4 or args[2] != "--corte" or len(args) % 2:
        print(__doc__); sys.exit(2)
    opc = dict(zip(args[4::2], args[5::2]))
    if set(opc) - {"--storage", "--extensiones"}:
        print(__doc__); sys.exit(2)
    preparar(args[0], args[1], args[3], opc.get("--storage"), opc.get("--extensiones"))
