#!/usr/bin/env python3
"""Web local de MCP930 para Staging Docker (solo 127.0.0.1).

Sirve el repositorio en http://localhost:8090 y añade /staging-inicio, que:
  1. guarda en localStorage la conexión a Supabase LOCAL (la web se niega a usar otra en localhost),
  2. prepara un carrito sintético de 1 unidad (artículo «Taza» si existe; si no, el primero con existencias),
  3. abre /tienda.html.
No rellena el formulario ni toca la verificación humana: la persona completa los datos y marca Turnstile.

Uso:  SB_URL=http://127.0.0.1:55321 SB_ANON=<anon local> python3 supabase/scripts/staging_web_local.py [--puerto 8090]
"""
import argparse, functools, http.server, json, os, re, sys

RAIZ = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
ap = argparse.ArgumentParser(); ap.add_argument("--puerto", type=int, default=8090); args = ap.parse_args()
URL, ANON = os.environ.get("SB_URL", ""), os.environ.get("SB_ANON", "")
if not re.match(r"^http://(127\.0\.0\.1|localhost):\d+$", URL) or not ANON:
    sys.exit("ABORTADO: SB_URL debe ser un Supabase LOCAL (127.0.0.1/localhost) y SB_ANON es obligatorio")

CFG = json.dumps({"url": URL, "anonKey": ANON})
PAGINA = f"""<!doctype html><html lang="es"><meta charset="utf-8"><title>MCP930 · Staging local</title>
<body style="font-family:-apple-system,system-ui;padding:2rem">Preparando la compra sintética de Staging…
<script>
(async () => {{
  const cfg = {CFG};
  localStorage.setItem("mcp930.localSupabase", JSON.stringify(cfg));
  try {{
    const r = await fetch(cfg.url + "/rest/v1/rpc/tienda_catalogo", {{ method: "POST",
      headers: {{ apikey: cfg.anonKey, Authorization: "Bearer " + cfg.anonKey, "Content-Type": "application/json" }},
      body: JSON.stringify({{ p_busqueda: null, p_categoria: null }}) }});
    const cat = (await r.json()) || [];
    const ok = (a) => !a.agotado && (a.variantes || []).some((v) => v.disponible > 0);
    const a = cat.find((x) => /^Taza/.test(x.nombre) && ok(x)) || cat.find(ok);
    if (a) {{
      const v = a.variantes.find((x) => x.disponible > 0);
      localStorage.setItem("mcp930.tienda.carrito", JSON.stringify([{{ variante_id: v.id, articulo_id: a.id, cantidad: 1 }}]));
    }}
  }} catch (_) {{ /* sin carrito: la persona lo añade a mano */ }}
  location.replace("/tienda.html");
}})();
</script></body></html>""".encode()


class Manejador(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.split("?")[0] == "/staging-inicio":
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(PAGINA)))
            self.end_headers(); self.wfile.write(PAGINA); return
        return super().do_GET()


print(f"Web local en http://localhost:{args.puerto}/staging-inicio (solo 127.0.0.1)", flush=True)
http.server.ThreadingHTTPServer(("127.0.0.1", args.puerto), functools.partial(Manejador, directory=RAIZ)).serve_forever()
