// Correo propio de invitación a Mi Tienda Solidaria (2026-12-13). Función pura: se prueba sin red en invitacion.test.ts.
// - Cuenta nueva: botón «Crear mi contraseña» con el enlace seguro de invitación de Supabase (generateLink).
// - Cuenta que ya existe: botón «Entrar en Mi Tienda»; la invitación se acepta al iniciar sesión.
import { esc, noticeBand, paragraph, renderEmail, sectionTitle } from "../_shared/email-layout.ts";

const B = (t: unknown) => `<b style="color:#1d1d1f;font-weight:700;">${esc(t)}</b>`;

function lista(items: string[], numerada = false) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;">${items.map((t, i) => `<tr>
    <td width="34" style="padding:0 0 12px;vertical-align:top;"><div style="width:26px;height:26px;line-height:26px;border-radius:13px;background:${numerada ? "#a44840" : "#f5f5f7"};color:${numerada ? "#ffffff" : "#a44840"};text-align:center;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;font-weight:700;">${numerada ? i + 1 : "✓"}</div></td>
    <td style="padding:3px 0 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#424245;">${t}</td></tr>`).join("")}</table>`;
}

export type DatosInvitacion = { nombre?: string | null; tienda: string; enlace?: string | null; site: string };

export function invitacionColaboradorEmail(d: DatosInvitacion) {
  const nueva = Boolean(d.enlace);
  const portal = `${d.site.replace(/\/$/, "")}/mi-tienda.html`;
  const html = renderEmail({
    preheader: `Te invitamos a vender en la Tienda Solidaria como ${d.tienda}`,
    eyebrow: "Tienda Solidaria · Mujeres con Propósito",
    title: "Te invitamos a Mi Tienda Solidaria",
    introHtml: `${d.nombre ? `Hola ${B(d.nombre)}, ` : ""}Mujeres con Propósito te invita a ofrecer tus productos en la ${B("Tienda Solidaria")} como colaborador ${B(d.tienda)}. Cada venta incluye un aporte solidario que impulsa a nuestra comunidad.`,
    body: sectionTitle("Qué podrás hacer")
      + lista([
        `Publicar tus ${B("artículos")}, fotos, precios y promociones.`,
        `Recibir los ${B("pedidos")} y coordinar el pago y la entrega con cada comprador.`,
        `Consultar tus ${B("aportes")}, liquidaciones y constancias de entrega.`,
      ])
      + sectionTitle("Cómo empezar")
      + lista(nueva
        ? [`Pulsa ${B("Crear mi contraseña")}.`, `Elige tu contraseña: entrarás directamente en ${B("Mi Tienda Solidaria")}.`, `Pulsa ${B("Aceptar y entrar")} para empezar como ${B(d.tienda)}.`]
        : [`Pulsa ${B("Entrar en Mi Tienda")} e inicia sesión con tu cuenta de siempre.`, `Acepta la invitación de ${B(d.tienda)}.`], true)
      + noticeBand(nueva
        ? `<b>Este enlace es personal y caduca en unas horas.</b> Si ya no funciona, entra en ${B(portal.replace(/^https?:\/\//, ""))}, escribe este correo y pulsa ${B("¿Olvidaste tu contraseña o caducó el enlace?")}: te llegará uno nuevo. También puedes pedir que te reenvíen la invitación.`
        : "<b>Usa tu cuenta actual:</b> no necesitas crear otra contraseña.")
      + paragraph("¡Gracias por sumarte! Tu trabajo, unido al de la comunidad, hace posible cada aporte."),
    actions: [{ label: nueva ? "Crear mi contraseña" : "Entrar en Mi Tienda", url: nueva ? d.enlace! : portal }],
    footnote: "Si no esperabas esta invitación, puedes ignorar este correo.",
  });
  return { subject: `Te invitamos a Mi Tienda Solidaria · ${d.tienda}`, html };
}
