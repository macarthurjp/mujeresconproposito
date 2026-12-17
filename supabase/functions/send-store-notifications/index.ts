// Envía los correos de una orden de la Tienda Solidaria (administración y comprador).
//  - Lo invoca submit-store-order (llamada interna con la service role) o una persona de
//    administración con permiso «store_orders.status» para reintentar los envíos fallidos.
//  - Cada envío queda registrado; si uno falla, la orden sigue intacta y se puede reintentar.
//  - El comprador nunca recibe aportes ni datos internos; el PDF se descarga con un enlace seguro.
//  - RC6: el correo agrupa los artículos por colaborador (plantillas.ts).
//  - RC7 (DEC-4): además envía los avisos a COLABORADORES de la bandeja de salida (tienda_notificaciones, tipo «colaborador»), creados por
//    la base en la misma transacción que cada evento. Con {"pendientes": true} solo procesa esa cola (lo pide la web de
//    administración tras una acción; nunca crea avisos nuevos). «Enviada» = aceptada por Brevo, no entregada.
//  - 2026-12-17: todos los superadmin reciben el correo de cada orden nueva (además de CONTACT_EMAIL) y la cola procesa también
//    las push al teléfono de los superadmin (filas tipo «push», push-tienda.ts).
import { corsHeaders, jsonResponse, requiredEnv } from "../_shared/http.ts";
import { sendEmail } from "../_shared/email.ts";
import { serviceRest } from "../_shared/turnstile.ts";
import { sitioPublico } from "../_shared/site.ts";
import { adminEmail, buyerEmail, type Orden } from "./plantillas.ts";
import { enviarAvisosVendedores } from "./cola-vendedores.ts";
import { enviarPushTienda } from "./push-tienda.ts";

// Producción: siempre https://mcp930.org. Staging Docker: web local (SITE_URL), ver _shared/site.ts.
const SITE = sitioPublico();

function igualSeguro(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Red de seguridad (pg_cron cada 5 min, scripts/tienda_programar_avisos.sql): solo puede procesar la cola ya registrada.
// Usa el mismo secreto que los demás avisos programados (MEETING_CRON_SECRET, en el vault «meeting_cron_secret»).
function esCron(req: Request) {
  const secreto = Deno.env.get("STORE_CRON_SECRET") || Deno.env.get("MEETING_CRON_SECRET") || "";
  return igualSeguro(req.headers.get("x-cron-secret") || "", secreto);
}

async function isAuthorized(req: Request, soloCola = false) {
  if (soloCola && esCron(req)) return true;
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!bearer) return false;
  if (bearer === requiredEnv("SUPABASE_SERVICE_ROLE_KEY")) return true;   // llamada interna
  // Persona de administración: se valida su sesión y su permiso en la base de datos.
  const url = requiredEnv("SUPABASE_URL");
  const userResponse = await fetch(`${url}/auth/v1/user`, { headers: { apikey: requiredEnv("SUPABASE_SERVICE_ROLE_KEY"), Authorization: `Bearer ${bearer}` } });
  if (!userResponse.ok) return false;
  const user = await userResponse.json();
  if (!user?.id) return false;
  // Procesar la cola (solo lo ya registrado) basta con poder consultar pedidos o finanzas; reintentar un pedido exige «status».
  const check = soloCola
    ? await serviceRest("rpc/tienda_puede_procesar_notificaciones", { method: "POST", body: JSON.stringify({ p_user: user.id }) })
    : await serviceRest("rpc/admin_user_has_permission", {
      method: "POST", body: JSON.stringify({ p_user_id: user.id, p_module: "store_orders", p_action: "status" }),
    });
  return check.ok && (await check.json()) === true;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ ok: false, error: "Method not allowed" }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    if (body?.pendientes === true) {
      if (!(await isAuthorized(req, true))) return jsonResponse({ ok: false, error: "No autorizado." }, 401);
      const r = await enviarAvisosVendedores();
      let push = { sent: 0, failed: 0, sinTelefono: 0 };
      try { push = await enviarPushTienda(); } catch (e) { console.error("Cola de push de la tienda", e); }
      return jsonResponse({ ok: r.failed === 0, ...r, push });
    }
    if (!(await isAuthorized(req))) return jsonResponse({ ok: false, error: "No autorizado." }, 401);
    const ordenId = body?.orden_id;
    if (!/^[0-9a-f-]{36}$/i.test(String(ordenId))) return jsonResponse({ ok: false, error: "Orden inválida." }, 400);

    // RC6: con sus operaciones por colaborador (instantánea de nombre, teléfono público e instrucciones de pago).
    const orderResponse = await serviceRest(`tienda_ordenes?id=eq.${ordenId}&select=*,tienda_orden_lineas(*),tienda_orden_vendedores(*)`, { method: "GET" });
    const orders = (await orderResponse.json()) as Orden[];
    if (!orderResponse.ok || orders.length !== 1) return jsonResponse({ ok: false, error: "La orden no existe." }, 404);
    const orden = orders[0];

    // Si nadie está configurado para recibir las órdenes, se usa el correo principal para no perder ninguna.
    const existing = await serviceRest(`tienda_notificaciones?orden_id=eq.${ordenId}&tipo=eq.administracion&select=id`, { method: "GET" });
    if (existing.ok && ((await existing.json()) as unknown[]).length === 0) {
      // El índice único es (orden_id, tipo, lower(destinatario)): al ser una expresión, PostgREST no puede usarlo en
      // on_conflict (error 42P10, la fila no se creaba). Se insertan una a una sin on_conflict; un 409 (otra invocación la
      // creó a la vez) equivale a «ya existe»; cualquier otro error se registra.
      // 2026-12-17: + todos los superadmin activos (tienda_superadmin_correos); un fallo al leerlos no impide el correo principal.
      let superadmin: string[] = [];
      try {
        const sa = await serviceRest("rpc/tienda_superadmin_correos", { method: "POST", body: "{}" });
        if (sa.ok) superadmin = ((await sa.json()) as string[]) ?? [];
      } catch (e) { console.error("No se pudieron leer los correos de superadmin", e); }
      const correos = [...new Set([...requiredEnv("CONTACT_EMAIL").split(","), ...superadmin].map((e) => e.trim().toLowerCase()).filter(Boolean))];
      for (const email of correos) {
        const alta = await serviceRest("tienda_notificaciones", {
          method: "POST", headers: { Prefer: "return=minimal" },
          body: JSON.stringify({ orden_id: ordenId, tipo: "administracion", destinatario: email }),
        });
        if (!alta.ok) {
          const detalle = await alta.text();
          // Solo la violación de unicidad (23505) significa «ya existe»; otro 409 (p. ej. 23503, clave foránea) es un error real.
          const duplicado = alta.status === 409 && /"code"\s*:\s*"23505"/.test(detalle);
          if (!duplicado) console.error("No se pudo registrar la notificación de administración", alta.status, detalle);
        }
      }
    }

    const pendingResponse = await serviceRest("rpc/tienda_notificaciones_por_enviar", { method: "POST", body: JSON.stringify({ p_orden: ordenId }) });
    const pending = (await pendingResponse.json()) as { id: string; tipo: string; destinatario: string }[];
    if (!pendingResponse.ok) throw new Error("No se pudo leer las notificaciones pendientes.");

    let sent = 0;
    let failed = 0;
    for (const item of pending) {
      const message = item.tipo === "comprador" ? buyerEmail(orden, SITE) : adminEmail(orden, SITE);
      let ok = false;
      let error = "";
      try {
        const res = await sendEmail({ to: item.destinatario, subject: message.subject, html: message.html, replyTo: item.tipo === "administracion" ? orden.email ?? undefined : undefined });
        // Bloqueado por EMAIL_ALLOWLIST (solo Staging): no se envió, así que no se registra como «enviada».
        if ((res as { skipped?: boolean })?.skipped) error = "No enviado: destinatario fuera de EMAIL_ALLOWLIST (protección de Staging)";
        else ok = true;
      } catch (e) {
        error = e instanceof Error ? e.message : "Error de envío";
        console.error("Fallo al enviar notificación de tienda", item.tipo, error);
      }
      await serviceRest("rpc/tienda_notificacion_resultado", { method: "POST", body: JSON.stringify({ p_id: item.id, p_ok: ok, p_error: ok ? null : error }) });
      ok ? sent++ : failed++;
    }
    // RC7: avisos a los colaboradores de este pedido (y de cualquier otro evento pendiente). Un fallo aquí no afecta al pedido.
    let vendedores = { sent: 0, failed: 0 };
    try { vendedores = await enviarAvisosVendedores(); } catch (e) { console.error("Cola de avisos a colaboradores", e); }
    let push = { sent: 0, failed: 0, sinTelefono: 0 };
    try { push = await enviarPushTienda(); } catch (e) { console.error("Cola de push de la tienda", e); }
    return jsonResponse({ ok: failed === 0 && vendedores.failed === 0, sent, failed, vendedores, push });
  } catch (error) {
    console.error(error);
    return jsonResponse({ ok: false, error: "No se pudieron enviar las notificaciones." }, 500);
  }
});
