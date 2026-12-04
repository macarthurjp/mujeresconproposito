// RC7 (DEC-4) · Envío de la cola de avisos a COLABORADORES (módulo sin servidor: se prueba con fetch simulado en cola-vendedores.test.ts).
import { sendEmail } from "../_shared/email.ts";
import { serviceRest } from "../_shared/turnstile.ts";
import { type DatosVendedor, vendorEmail } from "./plantillas.ts";

/** Envía los avisos de colaborador pendientes (reclamo atómico en la base: nunca dos veces el mismo). */
export async function enviarAvisosVendedores(limite = 50): Promise<{ sent: number; failed: number }> {
  const res = await serviceRest("rpc/tienda_notificaciones_vendedor_por_enviar", { method: "POST", body: JSON.stringify({ p_limite: limite }) });
  if (!res.ok) throw new Error("No se pudo leer la cola de avisos a colaboradores.");
  const cola = (await res.json()) as { id: string; destinatario: string; evento: string; datos: DatosVendedor }[];
  let sent = 0;
  let failed = 0;
  for (const item of cola) {
    let ok = false;
    let error = "";
    let proveedorId: string | null = null;
    try {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item.destinatario)) throw new Error("Destinatario no válido");
      const message = vendorEmail(item.datos);
      const r = await sendEmail({ to: item.destinatario, subject: message.subject, html: message.html });
      if ((r as { skipped?: boolean })?.skipped) error = "No enviado: destinatario fuera de EMAIL_ALLOWLIST (protección de Staging)";
      else { ok = true; proveedorId = (r as { messageId?: string })?.messageId ?? null; }
    } catch (e) {
      error = e instanceof Error ? e.message : "Error de envío";
      console.error("Fallo al enviar aviso a colaborador", item.evento, error);
    }
    await serviceRest("rpc/tienda_notificacion_resultado", { method: "POST", body: JSON.stringify({ p_id: item.id, p_ok: ok, p_error: ok ? null : error, p_proveedor_id: proveedorId }) });
    ok ? sent++ : failed++;
  }
  return { sent, failed };
}
