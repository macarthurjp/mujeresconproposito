// URL pública de la web usada en los enlaces de los correos.
// En Supabase alojado (producción) es SIEMPRE https://mcp930.org. Solo en Supabase LOCAL (Staging Docker: SUPABASE_URL interno
// kong / 127.0.0.1 / localhost) se acepta SITE_URL apuntando a una web local (http://localhost o http://127.0.0.1), para que los
// enlaces de los correos de Staging abran la web de Staging y nunca envíen números/tokens de órdenes de prueba a producción.
export const SITIO_PRODUCCION = "https://mcp930.org";

export function sitioPublico(
  supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "",
  siteUrl = Deno.env.get("SITE_URL") ?? "",
): string {
  const local = /^https?:\/\/(kong|127\.0\.0\.1|localhost|host\.docker\.internal)(:\d+)?(\/|$)/.test(supabaseUrl);
  const candidato = siteUrl.trim().replace(/\/+$/, "");
  if (local && /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(candidato)) return candidato;
  return SITIO_PRODUCCION;
}
