import { esCompilacionPruebas, resolverBackend } from './entorno';
import { conAgotado } from './tienda-pure';

// Development: only the isolated local stack. TestFlight test build: only the HTTPS demo backend (never production).
// App Store build: explicit configuration or the hosted project. See src/lib/entorno.ts.
const { url: SUPABASE_URL, key: SUPABASE_KEY } = resolverBackend();
const isDevelopment = __DEV__;
if (isDevelopment && SUPABASE_URL && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(SUPABASE_URL)) {
  throw new Error('En desarrollo, la app solo puede usar Supabase local (localhost o 127.0.0.1).');
}
const localUnconfigured = (isDevelopment || esCompilacionPruebas) && (!SUPABASE_URL || !SUPABASE_KEY);

const headers = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  'Content-Type': 'application/json',
};

function assertConfigured() {
  if (localUnconfigured) throw new Error(esCompilacionPruebas ? 'Compilación de pruebas sin servidor de demostración: no se puede conectar.' : 'Supabase local no está configurado. Define EXPO_PUBLIC_SUPABASE_URL y EXPO_PUBLIC_SUPABASE_ANON_KEY antes de iniciar la app.');
}

async function rest<T>(path: string): Promise<T> {
  assertConfigured();
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers });
  if (!response.ok) throw new Error(`Error ${response.status} al cargar datos`);
  return response.json() as Promise<T>;
}

async function rpc(name: string, body: Record<string, unknown>) {
  assertConfigured();
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Error ${response.status}: ${await response.text()}`);
}

async function rpcJson<T>(name: string, body: Record<string, unknown>): Promise<T> {
  assertConfigured();
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, { method: 'POST', headers, body: JSON.stringify(body) });
  const text = await response.text();
  if (!response.ok) {
    let message = text;
    try { message = JSON.parse(text).message || text; } catch { /* plain text */ }
    throw new Error(message);
  }
  return (text ? JSON.parse(text) : null) as T;
}

async function submitJoin(payload: Record<string, unknown>) {
  assertConfigured();
  const response = await fetch(`${SUPABASE_URL}/functions/v1/submit-join`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const result = await response.json().catch(() => ({})) as { error?: string; notificationsSent?: boolean };
  if (!response.ok) throw new Error(result.error || `Error ${response.status} al enviar la solicitud`);
  return result;
}

async function submitContact(payload: { nombre: string; email: string; mensaje: string; turnstileToken: string }) {
  assertConfigured();
  const response = await fetch(`${SUPABASE_URL}/functions/v1/submit-contact`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ ...payload, action: 'contact', source: 'app' }),
  });
  const result = await response.json().catch(() => ({})) as { error?: string; notificationSent?: boolean };
  if (!response.ok) throw new Error(result.error || `Error ${response.status} al enviar el mensaje`);
  return result;
}

export type TiendaConfigPublica = { activa: boolean; visible?: boolean; moneda: string; simbolo: string; contacto_email?: string | null; contacto_telefono?: string | null; mensaje_confirmacion: string; reserva_horas?: number; categorias: { id: string; nombre: string }[] };
export type TiendaVariante = { id: string; talla: string; color: string; disponible: number };
export type TiendaVendedorPublico = { id: string; codigo: string; nombre: string };
export type TiendaArticulo = { id: string; nombre: string; descripcion: string; categoria_id: string | null; precio: number; descuento_pct: number; descuento_hasta?: string | null; descuento_origen?: 'articulo' | 'categoria' | 'colaborador' | null; itbis_pct: number; impuesto_nombre?: string | null; agotado: boolean; usa_variantes: boolean; imagenes: { url: string; principal: boolean }[]; variantes: TiendaVariante[]; vendedor?: TiendaVendedorPublico | null };
/** RC6 (DR-47): una operación por colaborador; lo que ve el comprador (nunca el aporte). */
export type TiendaOperacionPublica = { referencia: string; vendedor: string | null; telefono?: string | null; instrucciones_pago?: string | null; estado?: string; estado_pago?: string; subtotal?: number; descuento?: number; itbis?: number; impuesto_nombre?: string | null; total: number };
export type TiendaOrdenPublica = {
  numero: string; fecha: string; estado: string; estado_pago: string; moneda: string; reserva_vence_at?: string | null;
  comprador: { nombre: string; apellido: string; email: string | null; telefono: string; whatsapp: boolean }; observaciones: string | null;
  subtotal: number; descuento_total: number; itbis_total: number; total: number;
  /** 2026-12-18 · impuesto por país: nombre del pedido («Impuestos» si mezcla países) y desglose por nombre. */
  impuesto_nombre?: string | null; impuestos?: { nombre: string; importe: number }[] | null;
  lineas: { nombre: string; sku?: string; talla: string; color: string; cantidad: number; precio_unitario: number; descuento: number; itbis: number; impuesto_nombre?: string | null; total: number; operacion?: string; vendedor?: string | null }[];
  operaciones?: TiendaOperacionPublica[];
};
export type StoreOrderPayload = {
  turnstileToken: string; idempotencyKey: string;
  comprador: { nombre: string; apellido: string; email: string; telefono: string; whatsapp: boolean; observaciones: string; privacidad: boolean };
  items: { variante_id: string; cantidad: number }[];
};

async function submitStoreOrder(payload: StoreOrderPayload) {
  assertConfigured();
  const response = await fetch(`${SUPABASE_URL}/functions/v1/submit-store-order`, { method: 'POST', headers, body: JSON.stringify(payload) });
  const result = await response.json().catch(() => ({})) as { ok?: boolean; error?: string; orden?: { numero: string; token: string; total: number; moneda: string }; operaciones?: TiendaOperacionPublica[] };
  if (!response.ok || result.ok === false || !result.orden) throw new Error(result.error || 'No pudimos registrar tu orden. Inténtalo de nuevo.');
  return { ...result.orden, operaciones: Array.isArray(result.operaciones) ? result.operaciones : [] };
}

export type Birthday = { nombreCompleto: string; fecha?: string; dias?: number };

// Development-only preview: open the web preview with ?demo=cumple to see
// sample birthdays without touching real data. Never active in release builds.
function demoBirthdays() {
  if (!__DEV__ || typeof window === 'undefined' || !window.location?.search?.includes('demo=cumple')) return null;
  const day = (offset: number) => {
    const d = new Date(Date.now() + offset * 86_400_000);
    return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  return {
    cumpleanerasHoy: [{ nombreCompleto: 'Lucía' }],
    proximosCumpleanos: [
      { nombreCompleto: 'Marisol', fecha: day(1), dias: 1 },
      { nombreCompleto: 'Esther', fecha: day(4), dias: 4 },
    ],
  };
}

async function confetti() {
  const rows = await rest<{ activa: boolean; fecha: string | null; mensaje: string }[]>('site_confetti?select=activa,fecha,mensaje&id=eq.1&limit=1');
  return rows[0] ?? null;
}

async function birthdays() {
  assertConfigured();
  const demo = demoBirthdays();
  if (demo) return demo;
  const response = await fetch(`${SUPABASE_URL}/functions/v1/get-today-birthdays`, {
    method: 'POST',
    headers,
    body: JSON.stringify({}),
  });
  if (!response.ok) throw new Error(`Error ${response.status} al cargar los cumpleaños`);
  return response.json() as Promise<{ cumpleanerasHoy: Birthday[]; proximosCumpleanos: Birthday[] }>;
}

export type Evento = {
  id: string;
  icono: string | null;
  titulo: string;
  horario: string;
  link: string | null;
  zona_horaria: string | null;
  orden: number;
};
/** Blocked days. `dias` = loose days (null on older rows = the whole range); `eventos` = cancelled meetings (null = all). */
export type CalendarioBloqueo = { id: string; titulo: string; mensaje: string | null; fecha_inicio: string; fecha_fin: string; dias?: string[] | null; eventos?: number[] | null };

export type Destacada = { id: string; foto_url: string; nombre: string; titulo: string | null; inscripcion_abierta?: boolean | null; cupo?: number | null; fecha_evento?: string | null; lugar?: string | null };
export type Foto = { id: string; foto_url: string; categoria: string; texto: string | null; orden: number | null; portada: boolean | null };
export type Video = { id: string; video_id: string; titulo: string; subtitulo: string | null; etiqueta: string };
export type Devocional = {
  id: number;
  titulo: string | null;
  slug: string;
  resumen: string | null;
  contenido: string | null;
  introduccion_html: string | null;
  contenido_html: string | null;
  versiculo: string | null;
  autora: string;
  imagen_url: string | null;
  cover_alt?: string | null;
  oracion_html?: string | null;
  fecha_publicacion: string | null;
};
export type CuentaAporte = {
  id: string;
  metodo: string;
  titular: string | null;
  detalle: string;
  nota: string | null;
  link: string | null;
  qr_url: string | null;
};

export const api = {
  confetti,
  eventos: () => rest<Evento[]>('eventos?select=*&activa=eq.true&order=orden.asc'),
  calendarioBloqueos: () => rest<CalendarioBloqueo[]>('calendario_bloqueos?select=*&activa=eq.true&order=fecha_inicio.asc'),
  destacadas: () => rest<Destacada[]>('destacadas?select=*&activa=eq.true&order=orden.asc'),
  galeria: () => rest<Foto[]>('galeria?select=id,foto_url,categoria,texto,orden,portada&activa=eq.true&order=orden.asc'),
  videos: () => rest<Video[]>('youtube?select=id,video_id,titulo,subtitulo,etiqueta&activa=eq.true&order=orden.asc'),
  devocionales: () =>
    rest<Devocional[]>(
      'devocionales?select=id,titulo,slug,resumen,contenido,introduccion_html,contenido_html,oracion_html,cover_alt,versiculo,autora,imagen_url,fecha_publicacion&publicado=eq.true&order=fecha_publicacion.desc',
    ),
  devocional: async (slug: string) => {
    const rows = await rest<Devocional[]>(
      `devocionales?select=id,titulo,slug,resumen,contenido,introduccion_html,contenido_html,oracion_html,cover_alt,versiculo,autora,imagen_url,fecha_publicacion&publicado=eq.true&slug=eq.${encodeURIComponent(slug)}&limit=1`,
    );
    return rows[0] ?? null;
  },
  tiendaConfig: () => rpcJson<TiendaConfigPublica | null>('tienda_publica_config', {}),
  tiendaCatalogo: async (busqueda: string | null = null, categoria: string | null = null) => {
    const rows = await rpcJson<TiendaArticulo[]>('tienda_catalogo', { p_busqueda: busqueda, p_categoria: categoria });
    return rows ? rows.map(conAgotado) : rows;
  },
  tiendaOrden: (numero: string, token: string) => rpcJson<TiendaOrdenPublica | null>('tienda_orden_publica', { p_numero: numero, p_token: token }),
  submitStoreOrder,
  cuentasAporte: () => rest<CuentaAporte[]>('cuentas_aporte?select=id,metodo,titular,detalle,nota,link,qr_url&order=orden.asc'),
  registerPushToken: (token: string, plataforma: 'ios' | 'android', zona: string) =>
    rpc('register_push_token', { p_token: token, p_plataforma: plataforma, p_zona_horaria: zona }),
  unregisterPushToken: (token: string) => rpc('unregister_push_token', { p_token: token }),
  setDevicePrefs: (token: string, avisosContenido: boolean, comunidad: string | null) =>
    rpc('set_device_preferences', { p_token: token, p_avisos_contenido: avisosContenido, p_comunidad: comunidad }),
  inscribirse: (destacadaId: string, nombre: string, email: string, telefono: string, acompanantes: number) =>
    rpcJson<{ ok: boolean; ocupados: number; cupo: number | null }>('inscribirse', { p_destacada: destacadaId, p_nombre: nombre, p_email: email, p_telefono: telefono, p_acompanantes: acompanantes }),
  plazasEvento: (destacadaId: string) => rpcJson<{ ocupados: number; cupo: number | null }>('plazas_evento', { p_destacada: destacadaId }),
  /** Anonymous counters for the stats screen; never blocks the UI. */
  metrica: (tipo: 'lectura_devocional' | 'unirme_reunion', ref: string) => { void rpc('registrar_metrica', { p_tipo: tipo, p_ref: ref }).catch(() => {}); },
  setMeetingAlerts: (token: string, enabled: boolean) => rpc('set_meeting_alerts', { p_token: token, p_enabled: enabled }),
  setBirthdayPush: (token: string, avisos: number[], hora: number, minuto: number, zona: string) =>
    rpc('set_birthday_push_prefs', { p_token: token, p_avisos: avisos, p_hora: hora, p_minuto: minuto, p_zona_horaria: zona }),
  submitJoin,
  submitContact,
  birthdays,
};

/** Turns stored rich-text HTML into plain paragraphs for native rendering. */
export function htmlToParagraphs(html: string | null | undefined): string[] {
  if (!html) return [];
  return html
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<h[1-6][^>]*>/gi, '## ')
    .replace(/<blockquote[^>]*>/gi, '> ')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<(strong|b)>/gi, '**').replace(/<\/(strong|b)>/gi, '**')
    .replace(/<(em|i)>/gi, '*').replace(/<\/(em|i)>/gi, '*')
    .replace(/<u>/gi, '__').replace(/<\/u>/gi, '__')
    .replace(/<(del|s|strike)>/gi, '~~').replace(/<\/(del|s|strike)>/gi, '~~')
    .replace(/<\/(p|div|h[1-6]|li|blockquote|ul|ol)>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export function formatDate(value: string | null) {
  if (!value) return '';
  return new Intl.DateTimeFormat('es', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(value));
}
