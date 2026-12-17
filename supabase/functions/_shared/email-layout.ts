// One premium layout for every Mujeres con Propósito email, Apple-style and delicate (2026-12-17): soft grey page, white
// card, system font (SF on Apple devices), quiet grey labels, grouped lists with hairlines, the wine colour only for
// accents and the main button. Email-safe: table layout, inline styles, no web fonts.

const C = {
  bg: "#f5f5f7",
  card: "#ffffff",
  ink: "#1d1d1f",
  text: "#424245",
  muted: "#86868b",
  wine: "#a44840",
  wineDark: "#8f3a33",
  fill: "#f5f5f7",
  sand: "#f5f5f7",
  line: "#e8e8ed",
  gold: "#c9a46b",
};
const SERIF = "Georgia, 'Times New Roman', serif";
export const SANS = "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const DISPLAY = "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const SITE = "https://mcp930.org";
const LOGO = `${SITE}/assets/images/email-logo.png`;

export function esc(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** "1988-03-14" → "14 de marzo de 1988" (no time-zone shift). */
export function formatDateEs(iso: string, withYear = true) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(iso || "");
  const months = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const text = `${Number(m[3])} de ${months[Number(m[2]) - 1]}`;
  return withYear ? `${text} de ${m[1]}` : text;
}

/** "2026-11-18" → "miércoles 18 de noviembre". */
export function weekdayDateEs(iso: string) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(iso || "");
  const days = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  return `${days[d.getUTCDay()]} ${formatDateEs(iso, false)}`;
}

export function paragraph(html: string) {
  return `<p style="margin:0 0 16px;font-family:${SANS};font-size:16px;line-height:1.55;color:${C.text};">${html}</p>`;
}

const GROUP = `border-collapse:separate;border-radius:14px;background:${C.fill};margin:0 0 22px;`;
const sep = (i: number) => (i ? `border-top:1px solid ${C.line};` : "");

/** Label / value rows (grouped list). Values are escaped; pass { html: true } to inject markup. */
export function infoTable(rows: { label: string; value: string; html?: boolean; accent?: boolean; strong?: boolean }[]) {
  const body = rows
    .filter((r) => String(r.value ?? "").trim() !== "")
    .map((r, i) => `
      <tr>
        <td style="padding:12px 16px;${sep(i)}font-family:${SANS};font-size:13px;color:${C.muted};width:38%;vertical-align:top;">${esc(r.label)}</td>
        <td style="padding:12px 16px;${sep(i)}font-family:${SANS};font-size:15px;line-height:1.45;color:${r.accent ? C.wine : C.ink};font-weight:${r.accent ? 600 : r.strong ? 600 : 400};vertical-align:top;word-break:break-word;">${r.html ? r.value : esc(r.value)}</td>
      </tr>`).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${GROUP}">${body}</table>`;
}

/** Importe en una sola línea: espacios no separables y nowrap (Gmail en iPhone parte «RD$ 531.00» si no). Escapa. */
export function amountText(value: string) {
  return `<span style="white-space:nowrap;">${esc(value).replace(/ /g, "&nbsp;")}</span>`;
}

/** Resumen de importes: concepto a la izquierda (puede ocupar varias líneas) e importe a la derecha, sin partirse nunca.
 *  { text: true } para una fila de texto libre (frase): se muestra completa debajo del concepto. */
export function amountTable(rows: { label: string; value: string; accent?: boolean; strong?: boolean; text?: boolean }[]) {
  const body = rows
    .filter((r) => String(r.value ?? "").trim() !== "")
    .map((r, i) => {
      const color = r.accent ? C.ink : C.ink;
      const weight = r.accent ? 700 : r.strong ? 600 : 400;
      if (r.text) {
        return `
      <tr><td colspan="2" style="padding:12px 16px;${sep(i)}font-family:${SANS};">
        <div style="font-size:13px;color:${C.muted};">${esc(r.label)}</div>
        <div style="font-size:15px;line-height:1.5;color:${color};font-weight:${weight};margin-top:3px;">${esc(r.value)}</div>
      </td></tr>`;
      }
      return `
      <tr>
        <td style="padding:12px 8px 12px 16px;${sep(i)}font-family:${SANS};font-size:${r.accent ? 15 : 13}px;line-height:1.4;color:${r.accent ? C.ink : C.muted};font-weight:${r.accent ? 600 : 400};vertical-align:top;">${esc(r.label)}</td>
        <td width="1%" align="right" style="padding:12px 16px 12px 8px;${sep(i)}font-family:${SANS};font-size:${r.accent ? 17 : 15}px;color:${r.accent ? C.wine : color};font-weight:${weight};text-align:right;vertical-align:top;white-space:nowrap;">${amountText(r.value)}</td>
      </tr>`;
    }).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${GROUP}">${body}</table>`;
}

/** Highlighted free text (messages, comments). */
export function messageBlock(label: string, text: string) {
  const safe = esc(text).replace(/\n/g, "<br>");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px;"><tr><td style="background:${C.fill};border-radius:14px;padding:16px 18px;">
    <div style="font-family:${SANS};font-size:13px;font-weight:600;color:${C.muted};margin-bottom:6px;">${esc(label)}</div>
    <div style="font-family:${SANS};font-size:16px;line-height:1.55;color:${C.ink};">${safe}</div>
  </td></tr></table>`;
}

/** Scripture / quote with a thin gold rule. */
export function quoteBlock(text: string, reference: string) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 24px;"><tr><td style="border-left:2px solid ${C.gold};padding:2px 0 2px 18px;">
    <div style="font-family:${SERIF};font-style:italic;font-size:19px;line-height:1.5;color:${C.ink};">${esc(text)}</div>
    <div style="font-family:${SANS};font-size:13px;font-weight:600;color:${C.muted};margin-top:8px;">${esc(reference)}</div>
  </td></tr></table>`;
}

/** Importe destacado (cifra grande y tranquila). label/value/note se escapan; note admite **negrita** con noteHtml. */
export function amountHero(label: string, value: string, note = "", noteHtml = false) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;"><tr><td align="center" style="background:${C.fill};border-radius:18px;padding:24px 18px;">
    <div style="font-family:${SANS};font-size:13px;font-weight:500;color:${C.muted};">${esc(label)}</div>
    <div style="font-family:${DISPLAY};font-size:34px;line-height:1.15;font-weight:700;letter-spacing:-0.5px;color:${C.ink};margin-top:6px;white-space:nowrap;">${esc(value)}</div>
    ${note ? `<div style="font-family:${SANS};font-size:14px;line-height:1.5;color:${C.text};margin-top:8px;">${noteHtml ? note : esc(note)}</div>` : ""}
  </td></tr></table>`;
}

/** Título de sección: cabecera pequeña en gris, como las listas agrupadas de Ajustes, y un detalle opcional. */
export function sectionTitle(text: string, detail = "") {
  return `<div style="margin:8px 0 8px;padding:0 4px;font-family:${SANS};"><span style="font-size:13px;font-weight:600;letter-spacing:0.2px;color:${C.ink};">${esc(text)}</span>${detail ? `<span style="font-size:13px;color:${C.muted};">&nbsp;·&nbsp;${esc(detail)}</span>` : ""}</div>`;
}

/** Tabla sencilla con cabecera y fila de total opcional. Las celdas son HTML (escápalas antes). */
export function dataTable(head: { label: string; align?: "left" | "center" | "right" }[], rows: string[][], total?: string[]) {
  const al = (i: number) => head[i]?.align ?? "left";
  const th = head.map((h, i) => `<td style="padding:10px 14px 8px;font-family:${SANS};font-size:12px;font-weight:500;color:${C.muted};text-align:${al(i)};">${esc(h.label)}</td>`).join("");
  const tr = rows.map((r) => `<tr>${r.map((c, i) => `<td style="padding:11px 14px;border-top:1px solid ${C.line};font-family:${SANS};font-size:14px;line-height:1.4;color:${C.ink};text-align:${al(i)};vertical-align:top;${al(i) === "right" ? "white-space:nowrap;" : ""}">${c}</td>`).join("")}</tr>`).join("");
  const tt = total ? `<tr>${total.map((c, i) => `<td style="padding:12px 14px;border-top:1px solid ${C.line};font-family:${SANS};font-size:14px;font-weight:600;color:${C.ink};text-align:${al(i)};white-space:nowrap;">${c}</td>`).join("")}</tr>` : "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${GROUP}overflow:hidden;"><tr>${th}</tr>${tr}${tt}</table>`;
}

/** Aviso destacado (banda fina sobre el contenido). html ya escapado. */
export function noticeBand(html: string) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px;"><tr><td style="background:${C.fill};border-radius:12px;padding:11px 14px;font-family:${SANS};font-size:13px;line-height:1.5;color:${C.text};">${html}</td></tr></table>`;
}

export function button(label: string, url: string, variant: "primary" | "secondary" = "primary") {
  const primary = variant === "primary";
  return `<a href="${esc(url)}" style="display:inline-block;padding:13px 26px;border-radius:999px;white-space:nowrap;font-family:${SANS};font-size:15px;font-weight:600;text-decoration:none;${primary ? `background:${C.wine};color:#ffffff;` : `background:${C.fill};color:${C.ink};`}">${esc(label)}</a>`;
}

export type EmailOptions = {
  preheader: string;
  eyebrow?: string;
  title: string;
  intro?: string; // plain text under the title
  introHtml?: string; // alternative to intro: already-escaped HTML (allows <b>)
  body: string; // HTML built with the helpers above
  actions?: { label: string; url: string; variant?: "primary" | "secondary" }[];
  footnote?: string; // small grey text under the buttons
  footer?: string; // line in the footer under the brand
};

export function renderEmail(o: EmailOptions) {
  const actions = (o.actions || [])
    .map((a) => `<tr><td align="center" style="padding:0 0 10px;">${button(a.label, a.url, a.variant)}</td></tr>`).join("");
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(o.title)}</title>
</head>
<body style="margin:0;padding:0;background:${C.bg};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${esc(o.preheader)}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg};">
  <tr><td align="center" style="padding:32px 14px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">
      <tr><td align="center" style="padding:0 0 20px;">
        <a href="${SITE}" style="text-decoration:none;">
          <img src="${LOGO}" width="44" height="44" alt="" style="display:block;border:0;border-radius:12px;margin:0 auto 8px;">
          <span style="font-family:${SANS};font-size:13px;font-weight:600;color:${C.muted};letter-spacing:0.1px;">Mujeres con Propósito</span>
        </a>
      </td></tr>
      <tr><td style="background:${C.card};border-radius:24px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          <tr><td style="padding:36px 32px 10px;">
            ${o.eyebrow ? `<div style="font-family:${SANS};font-size:13px;font-weight:600;color:${C.wine};margin-bottom:8px;">${esc(o.eyebrow)}</div>` : ""}
            <h1 style="margin:0 0 ${o.intro || o.introHtml ? "12px" : "24px"};font-family:${DISPLAY};font-weight:700;font-size:28px;line-height:1.18;letter-spacing:-0.5px;color:${C.ink};">${esc(o.title)}</h1>
            ${o.intro || o.introHtml ? `<p style="margin:0 0 26px;font-family:${SANS};font-size:17px;line-height:1.5;color:${C.text};">${o.introHtml ?? esc(o.intro)}</p>` : ""}
            ${o.body}
          </td></tr>
          ${actions ? `<tr><td align="center" style="padding:8px 27px 20px;"><table role="presentation" cellpadding="0" cellspacing="0">${actions}</table></td></tr>` : ""}
          ${o.footnote ? `<tr><td align="center" style="padding:0 32px 30px;font-family:${SANS};font-size:12px;line-height:1.5;color:${C.muted};">${o.footnote}</td></tr>` : `<tr><td style="padding:0 0 16px;"></td></tr>`}
        </table>
      </td></tr>
      <tr><td align="center" style="padding:22px 16px 8px;font-family:${SANS};font-size:12px;line-height:1.6;color:${C.muted};">
        ${esc(o.footer || "Fe · Hermandad · Crecimiento · Propósito")}<br>
        <a href="${SITE}" style="color:${C.muted};text-decoration:underline;">mcp930.org</a>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}
