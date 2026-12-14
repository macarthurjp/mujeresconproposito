import { Platform } from 'react-native';
import { resolverSitio } from '@/lib/entorno';

// Paleta de MCP930: superficies neutras (marfil/blanco), carbón para texto y terracota/salmón como identidad y acento.
// (2026-12 rediseño premium móvil: se retiran los fondos rosados generalizados.)
export const C = {
  ink: '#292524',          // carbón (antes #3f2623)
  plum: '#f3d5d1',
  wine: '#a44840',          // terracota de identidad
  rose: '#e7a8a0',
  blush: '#f6e7e3',
  gold: '#c9a46b',
  gold2: '#b8864a',
  ivory: '#fbf9f7',
  sand: '#efe9e4',
  paper: '#ffffff',
  text: '#292524',
  muted: '#6b6360',
  line: 'rgba(28,17,23,0.09)',
  // iOS-style grouped surfaces, warmed to the brand
  bg: '#f8f5f2',             // marfil neutro (antes rosado)
  card: '#ffffff',
  fill: 'rgba(164,72,64,0.07)',
  separator: 'rgba(41,37,36,0.11)',
  live: '#d64545',
};

/** Texto pálido dentro de los campos (placeholder): el mismo tono en toda la app y la web. */
export const PALIDO = '#a99a97';

export const serif = Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia, serif' });
// System font (SF Pro on iOS, Roboto on Android) for UI and screen titles, like native apps.
export const sans = Platform.select({ ios: 'System', android: 'sans-serif', default: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", sans-serif' });

export const radius = { sm: 12, md: 20, lg: 28 };

// Room left at the bottom of scroll views for the floating translucent tab bar.
export const TAB_BAR_SPACE = 96;
// Espacio extra al final del contenido para que lo último pueda subir por encima del botón flotante de oración.
export const FAB_SPACE = 64;
export const space = (n: number) => n * 4;

// Desarrollo: sitio local · TestFlight: solo el sitio privado de demostración · App Store: mcp930.org (src/lib/entorno.ts).
export const SITE_URL = resolverSitio();
if (__DEV__ && SITE_URL && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(SITE_URL)) {
  throw new Error('En desarrollo, los enlaces de la app deben apuntar al sitio local.');
}
export const YOUTUBE_URL = 'https://www.youtube.com/@MujeresconProposito930';
export const SOUNDCLOUD_URL = 'https://soundcloud.com/mujeresconproposito930/sets/mujeres-con-proposito-porcion';
export const INSTAGRAM_URL = 'https://instagram.com/mujeresconproposito930';
export const FACEBOOK_URL = 'https://facebook.com/mujeresconproposito930';
