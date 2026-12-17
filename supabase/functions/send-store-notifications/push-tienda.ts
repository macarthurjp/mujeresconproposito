// 2026-12-17 · Push al teléfono de los superadmin para cada aviso de la tienda (filas tipo «push» de tienda_notificaciones).
// La base reclama las filas y da los teléfonos vinculados a la cuenta (push_tokens.user_id, lo fija la app al iniciar sesión).
// Al tocar la notificación, la app abre el caso exacto (misma ruta que la campana: lib/avisos-tienda.ts).
import { sendExpoPush } from "../_shared/expo-push.ts";
import { serviceRest } from "../_shared/turnstile.ts";

type Destino = { tipo?: string; id?: string; orden_id?: string } | null | undefined;

/** Ruta de la app para un destino (igual que destinoAvisoAdmin en mobile/src/lib/avisos-tienda.ts). */
export function rutaApp(d: Destino) {
  const q = (o: Record<string, string>) => new URLSearchParams(o).toString();
  if (d?.tipo === "operacion" && d.orden_id) return `/admin/tienda?${q({ tab: "ordenes", orden: d.orden_id })}`;
  if (d?.tipo === "liquidacion" && d.id) return `/admin/tienda?${q({ tab: "aportes", liquidacion: d.id })}`;
  if (d?.tipo === "articulo" && d.id) return `/admin/tienda-articulo?${q({ id: d.id })}`;
  if (d?.tipo === "vendedor" && d.id) return `/admin/tienda?${q({ tab: "vendedores", vendedor: d.id })}`;
  return "/notificaciones";
}

const corto = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

export async function enviarPushTienda(limite = 100): Promise<{ sent: number; failed: number; sinTelefono: number }> {
  const res = await serviceRest("rpc/tienda_push_por_enviar", { method: "POST", body: JSON.stringify({ p_limite: limite }) });
  if (!res.ok) throw new Error("No se pudo leer la cola de push de la tienda.");
  const cola = (await res.json()) as { id: string; titulo: string | null; cuerpo: string | null; datos: { destino?: Destino } | null; tokens: string[] }[];
  let sent = 0, failed = 0, sinTelefono = 0;
  for (const item of cola) {
    let enviados = 0;
    let error: string | null = null;
    let muertos: string[] = [];
    const tokens = (item.tokens ?? []).filter(Boolean);
    if (!tokens.length) sinTelefono++;
    else {
      try {
        const r = await sendExpoPush(tokens.map((to) => ({
          to, title: corto(item.titulo || "Tienda Solidaria", 90), body: corto(item.cuerpo || "", 180), channelId: "reuniones",
          data: { type: "content", ruta: rutaApp(item.datos?.destino) },
        })));
        enviados = r.sent;
        muertos = r.dead;
        if (!enviados) error = "Expo no aceptó la notificación";
      } catch (e) {
        error = e instanceof Error ? e.message : "Error de push";
        console.error("Fallo al enviar push de la tienda", error);
      }
      enviados ? sent++ : failed++;
    }
    await serviceRest("rpc/tienda_push_resultado", { method: "POST", body: JSON.stringify({ p_id: item.id, p_enviados: enviados, p_error: error, p_muertos: muertos }) });
  }
  return { sent, failed, sinTelefono };
}
