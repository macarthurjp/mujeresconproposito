/**
 * Errores de conexión, con el texto que da cada plataforma: iOS «Network request failed», web «Failed to fetch»,
 * Android «fetch failed: java.net.ConnectException …» (también UnknownHost/SocketTimeout). No se muestran tal cual.
 */
export function esErrorDeRed(m: string | null | undefined): boolean {
  return /Network request failed|Failed to fetch|fetch failed|java\.net\.|ConnectException|UnknownHostException|SocketTimeoutException|network/i.test(String(m ?? ''));
}
