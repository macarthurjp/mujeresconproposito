// RC7 (DEC-4) · Envío de la cola de avisos a COLABORADORES (módulo sin servidor: se prueba con fetch simulado en cola-vendedores.test.ts).
import { sendEmail } from "../_shared/email.ts";
import { serviceRest } from "../_shared/turnstile.ts";
import { buyerPaymentEmail, type DatosPagoComprador, type DatosVendedor, vendorEmail } from "./plantillas.ts";
import { aBase64, constanciaPdf } from "./constancia.ts";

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
    // 2026-12-13: en la misma cola va el correo «Recibimos tu pago» al comprador (datos.para = «comprador»).
    const paraComprador = (item.datos as unknown as { para?: string })?.para === "comprador";
    try {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item.destinatario)) throw new Error("Destinatario no válido");
      const message = paraComprador ? buyerPaymentEmail(item.datos as unknown as DatosPagoComprador) : vendorEmail(item.datos);
      // 2026-12-13: al cerrarse la liquidación se adjunta la constancia de aportes en PDF. Si el PDF fallara, el aviso sale igual
      // (la constancia sigue disponible en el portal del colaborador).
      let attachments: { name: string; content: string }[] | undefined;
      if (item.evento === "liquidacion_cerrada" && item.datos.constancia) {
        try {
          attachments = [{ name: `Constancia-aportes-${item.datos.constancia.numero}.pdf`, content: aBase64(await constanciaPdf(item.datos.constancia)) }];
        } catch (e) { console.error("No se pudo generar la constancia en PDF", item.datos.liquidacion, e); }
      }
      const r = await sendEmail({ to: item.destinatario, subject: message.subject, html: message.html, attachments });
      if ((r as { skipped?: boolean })?.skipped) error = "No enviado: destinatario fuera de EMAIL_ALLOWLIST (protección de Staging)";
      else { ok = true; proveedorId = (r as { messageId?: string })?.messageId ?? null; }
    } catch (e) {
      error = e instanceof Error ? e.message : "Error de envío";
      console.error(paraComprador ? "Fallo al enviar correo de pago al comprador" : "Fallo al enviar aviso a colaborador", item.evento, error);
    }
    await serviceRest("rpc/tienda_notificacion_resultado", { method: "POST", body: JSON.stringify({ p_id: item.id, p_ok: ok, p_error: ok ? null : error, p_proveedor_id: proveedorId }) });
    ok ? sent++ : failed++;
  }
  return { sent, failed };
}
