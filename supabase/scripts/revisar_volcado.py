#!/usr/bin/env python3
"""Revisa un volcado estructural antes de entregarlo: no debe contener datos ni secretos.
Uso: python3 revisar_volcado.py archivo.sql [...]   (solo lectura; imprime hallazgos SIN mostrar el valor secreto completo)
     python3 revisar_volcado.py --solo-datos archivo.sql [...]   (solo comprueba filas de datos; 0 = sin datos, 1 = hay datos)
Salida 0 = APTO, 1 = REVISAR.
Las filas de datos se buscan FUERA de los cuerpos de funciones ($$ … $$ / $tag$ … $tag$): un volcado de solo
esquema contiene `insert into` en funciones plpgsql y antes se tomaba por datos (falso positivo que borraba un
volcado válido de producción). Los secretos, en cambio, se buscan también dentro de los cuerpos."""
import re, sys

REGLAS = [
    ("DATOS", r"^\s*(COPY\s+\S+.*FROM\s+stdin|INSERT\s+INTO)\b", "El volcado contiene filas (debe ser solo esquema). Excepción esperable: ninguna."),
    ("JWT", r"eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}", "Token JWT incrustado (anon/service_role u otro)."),
    ("CLAVE_SUPABASE", r"\bsb_secret_[A-Za-z0-9_-]{10,}", "Clave SECRETA de Supabase."),
    ("CLAVE_PUBLICABLE", r"\bsb_publishable_[A-Za-z0-9_-]{10,}", "Clave publicable (pública por diseño, va en el cliente); no es secreto pero identifica el proyecto: no la subas a repositorios públicos sin necesidad."),
    ("CONTRASENA_ROL", r"(?i)\b(PASSWORD|ENCRYPTED PASSWORD)\s+'[^']+'", "Contraseña o hash en definición de rol."),
    ("SCRAM", r"SCRAM-SHA-256\$\d+:", "Hash SCRAM de contraseña."),
    ("URL_CON_CREDENCIALES", r"[a-z]+://[^/\s:@']+:[^/\s@']+@[^\s']+", "URL con usuario:contraseña."),
    ("AUTH_HEADER", r"(?i)'?authorization'?\s*[:,]\s*'?bearer\s+[A-Za-z0-9._-]{12,}", "Cabecera Authorization con token (típico en cron.schedule/net.http_post)."),
    ("API_KEY", r"(?i)(api[_-]?key|secret|token|passwd|password)\s*['\"]?\s*[:=]\s*['\"][A-Za-z0-9._\-+/=]{12,}['\"]", "Posible clave/secreto asignado en texto."),
    ("BREVO_RESEND", r"\b(xkeysib-[A-Za-z0-9-]{20,}|re_[A-Za-z0-9]{20,})", "Clave de proveedor de correo."),
    ("EMAIL_REAL", r"[A-Za-z0-9._%+-]+@(?!example\.|test\.|localhost)[A-Za-z0-9.-]+\.[a-z]{2,}", "Correo (revisa si es una dirección personal; las de servicio pueden ser aceptables)."),
    ("CRON_JOB", r"cron\.schedule\s*\(", "Tarea programada: revisa que su comando no incluya secretos (debe leerlos de vault)."),
    ("VAULT_SECRET", r"vault\.create_secret\s*\(", "Creación de secreto en vault: debe NO incluir el valor real."),
]
DATOS_RX = re.compile(r"^\s*(COPY\s+\S+.*\bFROM\s+stdin\b|INSERT\s+INTO)\b", re.I)
DOLAR_RX = re.compile(r"\$([A-Za-z_][A-Za-z0-9_]*)?\$")

def fuera_de_cuerpos(lineas):
    """Marca cada línea: True si empieza fuera de un cuerpo entre comillas dólar."""
    abierto = None
    for ln in lineas:
        fuera = abierto is None
        for m in DOLAR_RX.finditer(ln):
            if abierto is None: abierto = m.group(0)
            elif m.group(0) == abierto: abierto = None
        yield fuera

def lineas_con_datos(lineas):
    return [n for n, (ln, fuera) in enumerate(zip(lineas, fuera_de_cuerpos(lineas)), 1) if fuera and DATOS_RX.search(ln)]

INFO = {"CRON_JOB", "EMAIL_REAL", "CLAVE_PUBLICABLE", "VAULT_SECRET"}  # requieren juicio humano, no bloquean automáticamente

def main(paths):
    bloqueos = 0
    for p in paths:
        try:
            lineas = open(p, encoding="utf-8", errors="replace").read().splitlines()
        except OSError as e:
            print(f"[ERROR] {p}: {e}"); bloqueos += 1; continue
        con_datos = set(lineas_con_datos(lineas))
        for n, ln in enumerate(lineas, 1):
            for nombre, rx, desc in REGLAS:
                if nombre == "DATOS" and n not in con_datos: continue
                m = re.search(rx, ln)
                if not m: continue
                nivel = "REVISAR-HUMANO" if nombre in INFO else "BLOQUEA"
                if nivel == "BLOQUEA": bloqueos += 1
                vista = m.group(0)[:12] + "…(oculto)" if nombre not in {"DATOS", "CRON_JOB", "VAULT_SECRET"} else m.group(0)[:40]
                print(f"[{nivel}] {p}:{n} {nombre}: {desc}  «{vista}»")
    print("RESULTADO:", "REVISAR (hay hallazgos que bloquean)" if bloqueos else "APTO (revisa igualmente los avisos REVISAR-HUMANO)")
    return 1 if bloqueos else 0

def solo_datos(paths):
    total = 0
    for p in paths:
        try: lineas = open(p, encoding="utf-8", errors="replace").read().splitlines()
        except OSError: continue  # archivo opcional ausente (p. ej. storage)
        n = lineas_con_datos(lineas); total += len(n)
        if n: print(f"[DATOS] {p}: {len(n)} línea(s) con filas, p. ej. línea {n[0]}")
    return 1 if total else 0

if __name__ == "__main__":
    if len(sys.argv) < 2: print(__doc__); sys.exit(2)
    if sys.argv[1] == "--solo-datos": sys.exit(solo_datos(sys.argv[2:]))
    sys.exit(main(sys.argv[1:]))
