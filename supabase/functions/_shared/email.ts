import { requiredEnv } from "./http.ts";

type EmailPayload = {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
  headers?: Record<string, string>;
  /** Adjuntos (contenido en base64). Brevo: «attachment». */
  attachments?: { name: string; content: string }[];
};

/**
 * Protección de Staging (DR-24): si EMAIL_ALLOWLIST está definida (lista separada por comas de direcciones o de dominios
 * "@dominio"), solo se envía a esos destinatarios aunque una orden sintética contenga otra dirección. Sin la variable
 * (producción) no cambia nada.
 */
export function filtrarDestinatarios(to: string[], allowlist = Deno.env.get("EMAIL_ALLOWLIST") ?? ""): string[] {
  const reglas = allowlist.split(",").map((r) => r.trim().toLowerCase()).filter(Boolean);
  if (!reglas.length) return to;
  return to.filter((d) => {
    const e = d.trim().toLowerCase();
    return reglas.some((r) => (r.startsWith("@") ? e.endsWith(r) : e === r));
  });
}

export async function sendEmail({ to, subject, html, text, replyTo, headers, attachments }: EmailPayload) {
  const destinatarios = filtrarDestinatarios(Array.isArray(to) ? to : [to]);
  if (!destinatarios.length) {
    console.warn("Correo NO enviado: ningún destinatario está en EMAIL_ALLOWLIST (protección de Staging)");
    return { skipped: true };
  }
  const apiKey = requiredEnv("BREVO_API_KEY");
  const sender = parseSender(requiredEnv("EMAIL_FROM"));

  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      sender,
      to: destinatarios.map((email) => ({ email })),
      subject,
      htmlContent: html,
      textContent: text,
      replyTo: replyTo ? { email: replyTo } : undefined,
      headers,
      attachment: attachments?.length ? attachments : undefined,
    }),
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data?.message || data?.error || `Email provider error: ${response.status}`);
  }

  return data;
}

function parseSender(value: string) {
  const match = value.match(/^\s*(.*?)\s*<([^<>]+)>\s*$/);

  if (match) {
    return {
      name: match[1].trim(),
      email: match[2].trim(),
    };
  }

  return {
    name: Deno.env.get("EMAIL_FROM_NAME") || "Mujeres con Proposito",
    email: value.trim(),
  };
}

export function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
