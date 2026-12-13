// Correos de prueba de la Tienda Solidaria (herramienta local; NO forma parte de la función desplegada).
//
// Vista previa (no envía nada): genera un HTML por plantilla, un índice y la constancia en PDF.
//   deno run --allow-read --allow-write --allow-env correos-prueba.ts <carpeta>
//
// Envío real de prueba a UNA dirección (Brevo). Respeta EMAIL_ALLOWLIST y pone «[PRUEBA]» en el asunto:
//   deno run --allow-read --allow-write --allow-env --allow-net correos-prueba.ts <carpeta> --enviar persona@dominio
//   Añade «--solo 01b» para enviar solo los correos cuyo nombre empieza así.
//   (necesita BREVO_API_KEY y EMAIL_FROM en el entorno; por ejemplo, las variables del entorno Demo)
//
// Todos los datos son ficticios.
import { adminEmail, buyerEmail, buyerPaymentEmail, type DatosVendedor, genericEmail, type Orden, vendorEmail } from "./plantillas.ts";
import { aBase64, type Constancia, constanciaPdf } from "./constancia.ts";
import { sendEmail } from "../_shared/email.ts";
import { invitacionColaboradorEmail } from "../manage-users/invitacion.ts";

const SITE = Deno.env.get("SITE_URL") ?? "https://mujeresconproposito.org";

const ORDEN: Orden = {
  id: "00000000-0000-0000-0000-000000000001", numero: "MCP-2026-000099", token_publico: "token-de-prueba",
  created_at: "2026-12-13T15:30:00Z", nombre: "Ana", apellido: "Prueba", email: "ana@ejemplo.test", telefono: "809-555-0101",
  whatsapp: true, observaciones: "Prefiero recoger el sábado.", estado: "recibida", estado_pago: "pendiente", moneda: "DOP",
  subtotal: 2150, descuento_total: 150, itbis_total: 0, total: 2000, aporte_total: 300, reserva_vence_at: "2026-12-16T15:30:00Z",
  tienda_orden_lineas: [
    { nombre: "Libro devocional «Florecer»", sku: "LIB-001", talla: "", color: "", cantidad: 2, precio_unitario: 600, descuento: 100, itbis: 0, total: 1100, orden_vendedor_id: "op1" },
    { nombre: "Blusa bordada", sku: "COS-014", talla: "M", color: "Vino", cantidad: 1, precio_unitario: 950, descuento: 50, itbis: 0, total: 900, orden_vendedor_id: "op2" },
  ],
  tienda_orden_vendedores: [
    { id: "op1", referencia: "MCP-2026-000099-V0003", vendedor_nombre: "Librería Fe y Vida", vendedor_telefono: "809-555-0303",
      vendedor_instrucciones: "Transferencia a la cuenta indicada por WhatsApp.", subtotal: 1200, descuento: 100, itbis: 0, total: 1100, aporte: 165 },
    { id: "op2", referencia: "MCP-2026-000099-V0005", vendedor_nombre: "Costura con Amor", vendedor_telefono: "809-555-0505",
      vendedor_instrucciones: "Efectivo al recoger.", subtotal: 950, descuento: 50, itbis: 0, total: 900, aporte: 135 },
  ],
};

const CONSTANCIA: Constancia = {
  numero: "LIQ-V0003-000099", moneda: "DOP", colaborador: "Librería Fe y Vida", codigo: "V0003",
  periodo_desde: "2026-12-01", periodo_hasta: "2026-12-31", fecha_cierre: "2026-12-13",
  aporte_bruto: 600, creditos: 100, aporte_neto: 500, recibido: 500,
  ventas: [{ referencia: "MCP-2026-000090-V0003", fecha: "2026-12-04", aporte: 283.5 }, { referencia: "MCP-2026-000099-V0003", fecha: "2026-12-09", aporte: 316.5 }],
  pagos: [{ fecha: "2026-12-13", importe: 500, moneda: "DOP", metodo: "transferencia" }],
};

const OPERACION: DatosVendedor = {
  evento: "pedido_nuevo", pedido: ORDEN.numero, operacion: "MCP-2026-000099-V0003", vendedor: "Librería Fe y Vida",
  estado: "recibida", estado_pago: "pendiente", reserva_vence_at: ORDEN.reserva_vence_at, moneda: "DOP",
  comprador: { nombre: "Ana Prueba", telefono: "809-555-0101" },
  lineas: [{ articulo: "Libro devocional «Florecer»", sku: "LIB-001", talla: "", color: "", cantidad: 2, precio_unitario: 600,
    subtotal: 1200, descuento: 100, itbis: 0, total: 1100, aporte: 165 }],
  subtotal: 1200, descuento: 100, itbis: 0, total: 1100, aporte: 165, aporte_exigible: 165, aporte_tipo: "estimado",
};
const LIQUIDACION: DatosVendedor = {
  evento: "liquidacion_validada", vendedor: "Librería Fe y Vida", moneda: "DOP", liquidacion: CONSTANCIA.numero,
  aporte_bruto: 600, ajustes_aplicados: 100, aporte_neto: 500,
  operaciones: CONSTANCIA.ventas.map((v) => ({ referencia: v.referencia, aporte: v.aporte })),
  saldo: { esperado: 500, validado: 0, pendiente: 500, exceso: 0, regularizado: 0 },
};

type Muestra = { id: string; para: string; correo: { subject: string; html: string }; adjunto?: boolean };
const muestras: Muestra[] = [
  { id: "01-comprador-pedido", para: "Persona compradora", correo: buyerEmail(ORDEN, SITE) },
  { id: "01b-comprador-pago-recibido", para: "Persona compradora", correo: buyerPaymentEmail({ para: "comprador", evento: "pago_registrado",
    pedido: ORDEN.numero, operacion: "MCP-2026-000099-V0003", nombre: "Ana", moneda: "DOP", colaborador: "Librería Fe y Vida", telefono: "809-555-0303",
    fecha_pago: "2026-12-13T16:00:00Z", lineas: [{ articulo: "Libro devocional «Florecer»", talla: "", color: "", cantidad: 2, total: 1100 }],
    subtotal: 1200, descuento: 100, itbis: 0, total: 1100, pendientes: 1 }) },
  { id: "02-admin-pedido-nuevo", para: "Administración MCP930", correo: adminEmail(ORDEN, SITE) },
  { id: "03-colab-pedido-nuevo", para: "Colaborador", correo: vendorEmail(OPERACION) },
  { id: "04-colab-pago-registrado", para: "Colaborador", correo: vendorEmail({ ...OPERACION, evento: "pago_registrado", estado_pago: "pagado" }) },
  { id: "05-colab-prorroga", para: "Colaborador", correo: vendorEmail({ ...OPERACION, evento: "prorroga", prorroga: { anterior: "2026-12-16T15:30:00Z", nueva: "2026-12-19T15:30:00Z" } }) },
  { id: "06-colab-cancelacion", para: "Colaborador", correo: vendorEmail({ ...OPERACION, evento: "cancelacion", estado: "cancelada" }) },
  { id: "07-colab-expiracion", para: "Colaborador", correo: vendorEmail({ ...OPERACION, evento: "expiracion", estado: "expirada" }) },
  { id: "08-colab-reembolso", para: "Colaborador", correo: vendorEmail({ ...OPERACION, evento: "reembolso", estado_pago: "reembolsado_parcial",
    reembolso: { total: 550, aporte: 82.5, efecto_aporte: "reduce_aporte", fecha: "2026-12-13" } }) },
  { id: "09-colab-liquidacion-lista", para: "Colaborador", correo: vendorEmail(LIQUIDACION) },
  { id: "10-colab-aporte-recibido", para: "Colaborador", correo: vendorEmail({ ...LIQUIDACION, evento: "aporte_recibido",
    cobro: { fecha: "2026-12-13", moneda: "DOP", importe: 500, equivalente_dop: 500 }, saldo: { esperado: 500, validado: 500, pendiente: 0, exceso: 0, regularizado: 0 } }) },
  { id: "11-colab-liquidacion-cerrada", para: "Colaborador (con constancia PDF)", adjunto: true, correo: vendorEmail({ ...LIQUIDACION, evento: "liquidacion_cerrada",
    saldo: { esperado: 500, validado: 500, pendiente: 0, exceso: 0, regularizado: 0 }, constancia: CONSTANCIA }) },
  { id: "12-colab-liquidacion-anulada", para: "Colaborador", correo: vendorEmail({ ...LIQUIDACION, evento: "liquidacion_descartada" }) },
  { id: "13-colab-ajuste", para: "Colaborador", correo: vendorEmail({ ...LIQUIDACION, evento: "ajuste", ajuste: { tipo: "credito_vendedor", importe: 100, motivo: "Reembolso" } }) },
  { id: "15-invitacion-colaborador-nueva", para: "Colaborador invitado (cuenta nueva)", correo: invitacionColaboradorEmail({ nombre: "Ana",
    tienda: "Costura con Amor", enlace: "https://mcp930.org/reset-password.html#ejemplo-de-enlace-seguro", site: SITE }) },
  { id: "16-invitacion-colaborador-existente", para: "Colaborador invitado (cuenta existente)", correo: invitacionColaboradorEmail({ nombre: "Ana",
    tienda: "Costura con Amor", site: SITE }) },
  { id: "14-aviso-generico", para: "Colaborador / equipo", correo: genericEmail({ titulo: "Nueva promoción activa", cuerpo: "Tu promoción «Navidad» ya está visible en la tienda hasta el 31/12/2026." }) },
];

const args = [...Deno.args];
const iEnviar = args.indexOf("--enviar");
const destino = iEnviar >= 0 ? args[iEnviar + 1] : null;
const iSolo = args.indexOf("--solo");
const solo = iSolo >= 0 ? args[iSolo + 1] : null;
const carpeta = args.find((a, i) => !a.startsWith("--") && (iEnviar < 0 || i !== iEnviar + 1) && (iSolo < 0 || i !== iSolo + 1)) ?? "correos-prueba";
if (iEnviar >= 0 && !destino?.includes("@")) throw new Error("Uso: --enviar persona@dominio");

await Deno.mkdir(carpeta, { recursive: true });
const pdf = await constanciaPdf(CONSTANCIA, new Date("2026-12-13T16:00:00Z"));
await Deno.writeFile(`${carpeta}/Constancia-aportes-${CONSTANCIA.numero}.pdf`, pdf);
for (const m of muestras) await Deno.writeTextFile(`${carpeta}/${m.id}.html`, m.correo.html);

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
await Deno.writeTextFile(`${carpeta}/index.html`, `<!doctype html><meta charset="utf-8"><title>Correos de la Tienda Solidaria</title>
<style>body{font:15px -apple-system,system-ui,sans-serif;margin:0;display:grid;grid-template-columns:340px 1fr;height:100vh;color:#3f2623}
nav{overflow:auto;border-right:1px solid #efe3e0;padding:16px;background:#fbf7f6}h1{font-size:17px;margin:0 0 12px}
a{display:block;padding:9px 10px;border-radius:10px;color:inherit;text-decoration:none;margin-bottom:4px}a:hover{background:#f3e8e6}
small{display:block;color:#7a605d}iframe{border:0;width:100%;height:100%}</style>
<nav><h1>Correos de la Tienda Solidaria</h1>${muestras.map((m) => `<a href="${m.id}.html" target="v"><b>${esc(m.correo.subject)}</b><small>Para: ${esc(m.para)}${m.adjunto ? " · adjunta PDF" : ""}</small></a>`).join("")}
<a href="Constancia-aportes-${CONSTANCIA.numero}.pdf" target="v"><b>Constancia en PDF (adjunto)</b><small>Se adjunta al correo «Liquidación cerrada»</small></a></nav>
<iframe name="v" src="${muestras[0].id}.html"></iframe>`);
console.log(`Vista previa: ${muestras.length} correos + constancia PDF en ${carpeta}/index.html`);

if (destino) {
  let ok = 0;
  for (const m of muestras.filter((x) => !solo || x.id.startsWith(solo))) {
    const r = await sendEmail({
      to: destino, subject: `[PRUEBA] ${m.correo.subject}`, html: m.correo.html,
      attachments: m.adjunto ? [{ name: `Constancia-aportes-${CONSTANCIA.numero}.pdf`, content: aBase64(pdf) }] : undefined,
    });
    if ((r as { skipped?: boolean }).skipped) { console.log("No enviado: la dirección no está en EMAIL_ALLOWLIST."); break; }
    ok++;
    await new Promise((res) => setTimeout(res, 400));
  }
  console.log(`Enviados ${ok} correos de prueba.`);
}
