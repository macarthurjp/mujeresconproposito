// Recibe una orden de la Tienda Solidaria (web y app). Verifica que sea una persona (Turnstile),
// delega TODO el cálculo y la reserva de inventario en tienda_crear_orden() y dispara los correos.
// Nunca confía en precios ni importes enviados por el cliente: solo recibe variante y cantidad.
import { corsHeaders, jsonResponse } from "../_shared/http.ts";
import { getClientIp, humanoValido, serviceRest, verifyHumanToken } from "../_shared/turnstile.ts";

const ALLOWED_HOSTNAMES = new Set(["macarthurjp.github.io", "mcp930.org", "www.mcp930.org"]);
const EXPECTED_ACTION = "store-order";
const USER_ERROR_CODES = new Set(["P0001", "22023", "23514"]);

async function notify(orderId: string) {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return false;
  try {
    const response = await fetch(`${url}/functions/v1/send-store-notifications`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
      body: JSON.stringify({ orden_id: orderId }),
    });
    return response.ok;
  } catch (error) {
    console.error("No se pudo invocar send-store-notifications", error);
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ ok: false, error: "Method not allowed" }, 405);

  try {
    const payload = await req.json();
    const human = await verifyHumanToken(payload.turnstileToken, getClientIp(req), EXPECTED_ACTION);
    if (!humanoValido(human, EXPECTED_ACTION, ALLOWED_HOSTNAMES)) {
      console.warn("Verificación fallida en submit-store-order", human);
      return jsonResponse({ ok: false, error: "No pudimos verificar que eres una persona. Inténtalo de nuevo." }, 403);
    }

    const key = String(payload.idempotencyKey ?? "");
    if (key.length < 8 || key.length > 100) return jsonResponse({ ok: false, error: "Solicitud inválida." }, 400);
    if (!Array.isArray(payload.items) || payload.items.length < 1 || payload.items.length > 30) {
      return jsonResponse({ ok: false, error: "El carrito no es válido." }, 400);
    }
    // Solo se reenvían los campos conocidos; cualquier importe que mande el cliente se descarta.
    const items = payload.items.map((item: Record<string, unknown>) => ({
      variante_id: String(item?.variante_id ?? ""),
      cantidad: Number(item?.cantidad),
    }));
    if (items.some((i: { variante_id: string; cantidad: number }) => !/^[0-9a-f-]{36}$/i.test(i.variante_id) || !Number.isInteger(i.cantidad))) {
      return jsonResponse({ ok: false, error: "El carrito no es válido." }, 400);
    }
    const c = payload.comprador ?? {};
    const comprador = {
      nombre: String(c.nombre ?? ""),
      apellido: String(c.apellido ?? ""),
      email: String(c.email ?? ""),
      telefono: String(c.telefono ?? ""),
      whatsapp: c.whatsapp === true,
      observaciones: String(c.observaciones ?? ""),
      privacidad: c.privacidad === true,
    };

    const response = await serviceRest("rpc/tienda_crear_orden", {
      method: "POST",
      body: JSON.stringify({ p_idempotency_key: key, p_comprador: comprador, p_items: items }),
    });
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      // Los errores de negocio (sin existencias, teléfono inválido...) llevan mensaje en español para la persona.
      if (USER_ERROR_CODES.has(String(data?.code))) return jsonResponse({ ok: false, error: String(data.message) }, 400);
      console.error("tienda_crear_orden falló", response.status, data);
      return jsonResponse({ ok: false, error: "No pudimos registrar tu orden. Inténtalo de nuevo en unos minutos." }, 500);
    }

    // Los correos no pueden hacer fallar la orden: ya está registrada. Si fallan, quedan pendientes y se reintentan desde administración.
    const notificationsSent = data.duplicada ? true : await notify(String(data.id));
    return jsonResponse({
      ok: true,
      orden: { numero: data.numero, token: data.token, total: data.total, moneda: data.moneda },
      // RC6 (DR-47): importe e identificación por colaborador; nunca el aporte.
      operaciones: Array.isArray(data.operaciones)
        ? data.operaciones.map((o: Record<string, unknown>) => ({ referencia: String(o.referencia ?? ""), vendedor: o.vendedor == null ? null : String(o.vendedor), total: Number(o.total ?? 0) }))
        : [],
      duplicada: data.duplicada === true,
      notificationsSent,
    });
  } catch (error) {
    console.error(error);
    return jsonResponse({ ok: false, error: "No pudimos registrar tu orden." }, 500);
  }
});
