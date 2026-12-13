// Constancia de aportes entregados (2026-12-13). PDF que recibe el colaborador al CERRARSE su liquidación.
// Los datos vienen de la base (tienda_constancia_datos, dentro del aviso «liquidacion_cerrada»); aquí solo se maqueta.
// Misma información que la constancia que el colaborador descarga desde la app (mobile/src/lib/constancia.ts).
import { PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from "https://esm.sh/pdf-lib@1.17.1";
import { money } from "./plantillas.ts";
import { LOGO_PNG_BASE64 } from "../_shared/logo-pdf.ts";

export type Constancia = {
  numero: string; moneda: string; colaborador: string; codigo: string;
  periodo_desde: string | null; periodo_hasta: string | null; fecha_cierre: string | null;
  aporte_bruto: number; creditos: number; aporte_neto: number; recibido: number;
  ventas: { referencia: string; fecha: string | null; aporte: number }[];
  pagos: { fecha: string; importe: number; moneda: string; metodo: string | null }[];
};

const VINO = rgb(0.651, 0.294, 0.263);
const TINTA = rgb(0.247, 0.149, 0.137);
const GRIS = rgb(0.478, 0.376, 0.365);
const LINEA = rgb(0.937, 0.890, 0.878);

/** dd/mm/aaaa a partir de «aaaa-mm-dd» (sin zonas horarias: es una fecha de calendario). */
export function fecha(d: string | null | undefined) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "—";
}

/** Las fuentes estándar del PDF solo admiten WinAnsi: se sustituye lo que no cabe (emojis, etc.) para que nunca falle. */
function seguro(t: string) {
  return String(t ?? "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7E\xA0-\xFF–—•€]/g, "");
}

export function textoConstancia(c: Constancia) {
  return `Mujeres con Propósito (MCP930) hace constar que ${c.colaborador} entregó la totalidad de los aportes solidarios ` +
    `de la Tienda Solidaria correspondientes al periodo del ${fecha(c.periodo_desde)} al ${fecha(c.periodo_hasta)}, ` +
    `por un importe de ${money(c.aporte_neto, c.moneda)}. La liquidación ${c.numero} quedó cerrada el ${fecha(c.fecha_cierre)}.`;
}

function partir(texto: string, fuente: PDFFont, tam: number, ancho: number) {
  const lineas: string[] = [];
  let actual = "";
  for (const palabra of seguro(texto).split(/\s+/)) {
    const prueba = actual ? `${actual} ${palabra}` : palabra;
    if (fuente.widthOfTextAtSize(prueba, tam) > ancho && actual) { lineas.push(actual); actual = palabra; } else actual = prueba;
  }
  if (actual) lineas.push(actual);
  return lineas;
}

/** Devuelve el PDF de la constancia (A4). */
export async function constanciaPdf(c: Constancia, generado = new Date()): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Constancia de aportes ${c.numero}`);
  pdf.setAuthor("Mujeres con Propósito · MCP930");
  pdf.setSubject(`Aportes de ${c.colaborador}`);
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrita = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ANCHO = 595.28, ALTO = 841.89, M = 56, UTIL = ANCHO - 2 * M;
  let pagina: PDFPage = pdf.addPage([ANCHO, ALTO]);
  let y = ALTO - M;
  const texto = (t: string, x: number, tam: number, f = normal, color = TINTA) => pagina.drawText(seguro(t), { x, y, size: tam, font: f, color });
  const derecha = (t: string, xDer: number, tam: number, f = normal, color = TINTA) =>
    pagina.drawText(seguro(t), { x: xDer - f.widthOfTextAtSize(seguro(t), tam), y, size: tam, font: f, color });
  const nuevaPaginaSiHaceFalta = (alto: number) => { if (y - alto < M + 60) { pagina = pdf.addPage([ANCHO, ALTO]); y = ALTO - M; } };

  // Cabecera
  texto("MUJERES CON PROPÓSITO · MCP930", M, 10, negrita, VINO); y -= 14;
  texto("Tienda Solidaria", M, 10, normal, GRIS); y -= 34;
  texto("Constancia de aportes entregados", M, 22, negrita); y -= 18;
  pagina.drawRectangle({ x: M, y, width: 40, height: 3, color: VINO }); y -= 28;

  // Datos principales
  const filas: [string, string][] = [
    ["Colaborador", `${c.colaborador} (${c.codigo})`],
    ["Periodo", `Del ${fecha(c.periodo_desde)} al ${fecha(c.periodo_hasta)}`],
    ["Liquidación", c.numero],
    ["Fecha de cierre", fecha(c.fecha_cierre)],
  ];
  for (const [k, v] of filas) { texto(k, M, 10, normal, GRIS); texto(v, M + 130, 11, negrita); y -= 18; }
  y -= 10;

  // Declaración
  for (const l of partir(textoConstancia(c), normal, 11, UTIL)) { texto(l, M, 11); y -= 16; }
  y -= 14;

  // Importes
  pagina.drawRectangle({ x: M, y: y - 74, width: UTIL, height: 84, color: rgb(0.984, 0.965, 0.961) });
  y -= 8;
  const importe = (k: string, v: string, fuerte = false) => {
    texto(k, M + 14, fuerte ? 12 : 10.5, fuerte ? negrita : normal, fuerte ? TINTA : GRIS);
    derecha(v, M + UTIL - 14, fuerte ? 13 : 10.5, fuerte ? negrita : normal, fuerte ? VINO : TINTA); y -= fuerte ? 24 : 18;
  };
  importe("Aporte del periodo", money(c.aporte_bruto, c.moneda));
  importe("Créditos descontados", c.creditos > 0 ? `- ${money(c.creditos, c.moneda)}` : money(0, c.moneda));
  y -= 4;
  importe("Aporte entregado", money(c.aporte_neto, c.moneda), true);
  y -= 22;

  // Ventas incluidas
  nuevaPaginaSiHaceFalta(60);
  texto(`Ventas incluidas (${c.ventas.length})`, M, 12, negrita); y -= 18;
  texto("Referencia", M, 9, negrita, GRIS); texto("Entregada", M + 260, 9, negrita, GRIS); derecha("Aporte", M + UTIL, 9, negrita, GRIS); y -= 6;
  for (const v of c.ventas) {
    nuevaPaginaSiHaceFalta(20);
    pagina.drawLine({ start: { x: M, y }, end: { x: M + UTIL, y }, thickness: 0.6, color: LINEA }); y -= 14;
    texto(v.referencia, M, 10); texto(fecha(v.fecha), M + 260, 10, normal, GRIS); derecha(money(v.aporte, c.moneda), M + UTIL, 10); y -= 6;
  }
  y -= 30;

  // Pagos recibidos
  if (c.pagos.length) {
    nuevaPaginaSiHaceFalta(60);
    texto("Pagos recibidos", M, 12, negrita); y -= 18;
    for (const p of c.pagos) {
      nuevaPaginaSiHaceFalta(20);
      texto(`${fecha(p.fecha)}${p.metodo ? ` · ${p.metodo}` : ""}`, M, 10, normal, GRIS); derecha(money(p.importe, p.moneda || c.moneda), M + UTIL, 10); y -= 16;
    }
  }

  // Pie en todas las páginas: logo de Mujeres con Propósito centrado y, debajo, la referencia del documento.
  const logo = await pdf.embedPng(Uint8Array.from(atob(LOGO_PNG_BASE64), (ch) => ch.charCodeAt(0)));
  const alto = 34, ancho = alto * logo.width / logo.height;
  const pie = seguro(`Documento generado automáticamente el ${generado.toLocaleDateString("es-DO", { timeZone: "America/Santo_Domingo" })}. Constancia ${c.numero}.`);
  for (const p of pdf.getPages()) {
    p.drawImage(logo, { x: (ANCHO - ancho) / 2, y: M - 8, width: ancho, height: alto });
    p.drawText(pie, { x: (ANCHO - normal.widthOfTextAtSize(pie, 8)) / 2, y: M - 24, size: 8, font: normal, color: GRIS });
  }
  return await pdf.save();
}

/** Base64 para adjuntar en el correo (Brevo «attachment.content»). */
export function aBase64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
