// Pruebas de submit-store-order y form-fallback-token con Turnstile y PostgREST SIMULADOS.
// No usa red, ni secretos reales: todas las llamadas a fetch se interceptan.
// Ejecutar: deno test --allow-env --allow-net=none --no-lock supabase/functions/submit-store-order/index.test.ts
function assertEquals(a: unknown, b: unknown) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`esperado ${JSON.stringify(b)}, recibido ${JSON.stringify(a)}`);
}

Deno.env.set("TURNSTILE_SECRET", "secreto-de-prueba");
Deno.env.set("SUPABASE_URL", "http://local.test");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "clave-de-prueba");

type Handler = (req: Request) => Promise<Response> | Response;
const handlers: Handler[] = [];
(Deno as unknown as { serve: (h: Handler) => void }).serve = (h) => { handlers.push(h); };

const calls: { url: string; body: string }[] = [];
let turnstile: Record<string, unknown> = { success: true, action: "store-order", hostname: "mcp930.org" };
let rpc: { status: number; body: unknown } = { status: 200, body: { id: "o1", numero: "T-1", token: "tok", total: 10, moneda: "DOP", duplicada: false } };
const nonces = new Map<string, boolean>();

globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  const body = typeof init?.body === "string" ? init.body : init?.body ? String(init.body) : "";
  calls.push({ url, body });
  if (url.includes("challenges.cloudflare.com")) return new Response(JSON.stringify(turnstile), { status: 200 });
  if (url.includes("/rpc/tienda_crear_orden")) return new Response(JSON.stringify(rpc.body), { status: rpc.status });
  if (url.includes("/functions/v1/send-store-notifications")) return new Response("{}", { status: 200 });
  if (url.includes("form_verification_fallbacks") && init?.method === "HEAD") return new Response(null, { status: 200, headers: { "content-range": "*/0" } });
  if (url.includes("form_verification_fallbacks") && init?.method === "POST") { const n = JSON.parse(body).nonce; nonces.set(n, false); return new Response("{}", { status: 201 }); }
  if (url.includes("form_verification_fallbacks") && init?.method === "PATCH") {
    const n = decodeURIComponent(url.split("nonce=eq.")[1].split("&")[0]);
    if (nonces.get(n) === false) { nonces.set(n, true); return new Response(JSON.stringify([{ nonce: n }]), { status: 200 }); }
    return new Response("[]", { status: 200 });
  }
  return new Response("{}", { status: 404 });
}) as typeof fetch;

await import("./index.ts");
await import("../form-fallback-token/index.ts");
const [submit, fallback] = handlers;

const VID = "11111111-1111-1111-1111-111111111111";
const good = () => ({
  turnstileToken: "tok-ok", idempotencyKey: "clave-idempotente-1", items: [{ variante_id: VID, cantidad: 2, precio: 0.01, total: 0 }],
  comprador: { nombre: "A", apellido: "B", email: "a@test.local", telefono: "+34600000000", privacidad: true },
});
const post = (h: Handler, b: unknown, headers: Record<string, string> = {}) =>
  h(new Request("http://x/", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(b) }));

Deno.test("orden válida: se registra y se notifica; los importes del cliente se descartan", async () => {
  calls.length = 0;
  const r = await post(submit, good());
  const j = await r.json();
  assertEquals([r.status, j.ok, j.orden.numero, j.notificationsSent], [200, true, "T-1", true]);
  assertEquals(j.operaciones, []);
  const sent = JSON.parse(calls.find((c) => c.url.includes("tienda_crear_orden"))!.body);
  assertEquals(Object.keys(sent.p_items[0]).sort(), ["cantidad", "variante_id"]);
});
Deno.test("Turnstile fallido, acción o host incorrectos → 403 y no llega a la base", async () => {
  for (const t of [{ success: false }, { success: true, action: "join", hostname: "mcp930.org" }, { success: true, action: "store-order", hostname: "evil.test" }]) {
    turnstile = t; calls.length = 0;
    const r = await post(submit, good());
    assertEquals(r.status, 403);
    assertEquals(calls.some((c) => c.url.includes("tienda_crear_orden")), false);
    await r.body?.cancel();
  }
  turnstile = { success: true, action: "store-order", hostname: "mcp930.org" };
});
Deno.test("validación de entrada: clave corta, carrito vacío, variante inválida, cantidad no entera → 400", async () => {
  const cases = [{ ...good(), idempotencyKey: "x" }, { ...good(), items: [] }, { ...good(), items: [{ variante_id: "no", cantidad: 1 }] }, { ...good(), items: [{ variante_id: VID, cantidad: 1.5 }] }];
  for (const c of cases) { const r = await post(submit, c); assertEquals(r.status, 400); await r.body?.cancel(); }
});
Deno.test("error de negocio (sin existencias) llega en español; error interno no filtra detalles", async () => {
  rpc = { status: 400, body: { code: "P0001", message: "No hay existencias suficientes." } };
  let r = await post(submit, good()); let j = await r.json();
  assertEquals([r.status, j.error], [400, "No hay existencias suficientes."]);
  rpc = { status: 500, body: { code: "XX000", message: "detalle interno secreto" } };
  r = await post(submit, good()); j = await r.json();
  assertEquals(r.status, 500); assertEquals(String(j.error).includes("secreto"), false);
  rpc = { status: 200, body: { id: "o1", numero: "T-1", token: "tok", total: 10, moneda: "DOP", duplicada: false } };
});
Deno.test("orden duplicada (idempotencia) no reenvía correos", async () => {
  rpc = { status: 200, body: { id: "o1", numero: "T-1", token: "tok", total: 10, moneda: "DOP", duplicada: true } };
  calls.length = 0;
  const j = await (await post(submit, good())).json();
  assertEquals([j.duplicada, calls.some((c) => c.url.includes("send-store-notifications"))], [true, false]);
});
Deno.test("fallback: token de un solo uso para store-order; segundo uso rechazado; origen no permitido 403", async () => {
  turnstile = { success: false };
  const bad = await post(fallback, { action: "store-order" }, { origin: "https://evil.test" }); assertEquals(bad.status, 403); await bad.body?.cancel();
  const t = await (await post(fallback, { action: "store-order", code: "300010" }, { origin: "https://mcp930.org" })).json();
  assertEquals(t.ok, true);
  rpc = { status: 200, body: { id: "o2", numero: "T-2", token: "t2", total: 5, moneda: "DOP", duplicada: false } };
  const first = await post(submit, { ...good(), turnstileToken: t.token }); assertEquals(first.status, 200); await first.body?.cancel();
  const second = await post(submit, { ...good(), turnstileToken: t.token }); assertEquals(second.status, 403); await second.body?.cancel();
  const forged = await post(submit, { ...good(), turnstileToken: t.token.slice(0, -2) + "xx" }); assertEquals(forged.status, 403); await forged.body?.cancel();
  const wrong = await (await post(fallback, { action: "join" }, { origin: "https://mcp930.org" })).json();
  const wrongAction = await post(submit, { ...good(), turnstileToken: wrong.token }); assertEquals(wrongAction.status, 403); await wrongAction.body?.cancel();
});

Deno.test("RC6: la respuesta incluye las operaciones por colaborador sin campos extra (nunca el aporte)", async () => {
  rpc = { status: 200, body: { id: "o3", numero: "T-3", token: "t3", total: 30, moneda: "DOP", duplicada: false,
    operaciones: [{ referencia: "T-3-V0001", vendedor: "Taller A", total: 10, aporte: 3 }, { referencia: "T-3-V0002", vendedor: "Taller B", total: 20, aporte: 6 }] } };
  turnstile = { success: true, action: "store-order", hostname: "mcp930.org" };
  const j = await (await post(submit, { ...good(), idempotencyKey: "clave-idempotente-rc6" })).json();
  assertEquals(j.operaciones, [{ referencia: "T-3-V0001", vendedor: "Taller A", total: 10 }, { referencia: "T-3-V0002", vendedor: "Taller B", total: 20 }]);
});
