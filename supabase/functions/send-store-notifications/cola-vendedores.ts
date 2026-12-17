// RC7 (DEC-4) · Envío de la cola de avisos a COLABORADORES (módulo sin servidor: se prueba con fetch simulado en cola-vendedores.test.ts).
import { sendEmail } from "../_shared/email.ts";
import { serviceRest } from "../_shared/turnstile.ts";
import { buyerPaymentEmail, type DatosInterno, type DatosPagoComprador, type DatosVendedor, internalEmail, vendorEmail } from "./plantillas.ts";
import { sitioPublico } from "../_shared/site.ts";
import { aBase64, constanciaPdf } from "./constancia.ts";
import { requiredEnv } from "../_shared/http.ts";

const MAX_ADJUNTO = 10 * 1024 * 1024;
const RUTA_JUSTIFICANTE = /^aportes\/[0-9a-f-]{36}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|jpeg|png|webp)$/;

/** 2026-12-13: justificante que el colaborador subió al informar su aporte (bucket privado), para adjuntarlo al correo a MCP930.
 *  Solo rutas de justificantes de aportes; nunca otra carpeta. */
export async function adjuntoJustificante(ruta: string, nombre?: string): Promise<{ name: string; content: string }> {
  if (!RUTA_JUSTIFICANTE.test(ruta)) throw new Error("Ruta de justificante no válida");
  const key = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
  const res = await fetch(`${requiredEnv("SUPABASE_URL")}/storage/v1/object/tienda-justificantes/${ruta}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  if (!res.ok) throw new Error(`No se pudo descargar el justificante (${res.status})`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_ADJUNTO) throw new Error("Justificante vacío o demasiado grande");
  const ext = ruta.split(".").pop()!;
  const base = String(nombre || "justificante").replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, 80) || "justificante";
  return { name: `${base}.${ext}`, content: aBase64(bytes) };
}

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
      // 2026-12-17: los avisos internos (equipo y superadmin) llevan «detalle» → correo con el caso completo y la tienda.
      const interno = (item.datos as unknown as DatosInterno)?.generico && (item.datos as unknown as DatosInterno)?.detalle;
      const message = paraComprador ? buyerPaymentEmail(item.datos as unknown as DatosPagoComprador)
        : interno ? internalEmail(item.datos as unknown as DatosInterno, sitioPublico()) : vendorEmail(item.datos);
      // 2026-12-13: al cerrarse la liquidación se adjunta la constancia de aportes en PDF. Si el PDF fallara, el aviso sale igual
      // (la constancia sigue disponible en el portal del colaborador).
      let attachments: { name: string; content: string }[] | undefined;
      if (item.evento === "liquidacion_cerrada" && item.datos.constancia) {
        try {
          attachments = [{ name: `Constancia-aportes-${item.datos.constancia.numero}.pdf`, content: aBase64(await constanciaPdf(item.datos.constancia)) }];
        } catch (e) { console.error("No se pudo generar la constancia en PDF", item.datos.liquidacion, e); }
      }
      // 2026-12-13: el justificante subido en la misma acción (p. ej. «Aporte informado») va adjunto. Si no se pudiera
      // descargar, el aviso sale igual: el justificante sigue en Admin › Tienda.
      const adj = (item.datos as unknown as { adjunto?: { ruta?: string; nombre?: string } })?.adjunto;
      if (!attachments && adj?.ruta) {
        try { attachments = [await adjuntoJustificante(adj.ruta, adj.nombre)]; }
        catch (e) { console.error("No se pudo adjuntar el justificante", item.evento, e instanceof Error ? e.message : e); }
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
