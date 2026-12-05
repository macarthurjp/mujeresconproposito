// Compartir la Tienda Solidaria o un artículo concreto (hoja nativa). La app abre el artículo con su enlace propio
// (mcp930://tienda/<id>); el sitio web enlaza al catálogo (la web aún no tiene páginas por artículo).
import * as Linking from 'expo-linking';
import { Share } from 'react-native';

import { SITE_URL } from '@/constants/theme';

export const enlaceTiendaWeb = () => (SITE_URL ? `${SITE_URL}/tienda.html` : '');

export async function compartirTienda() {
  const web = enlaceTiendaWeb();
  const app = Linking.createURL('/tienda');
  const message = ['Tienda Solidaria · Mujeres con Propósito', 'Piezas hechas por colaboradoras de la comunidad. Cada compra apoya su crecimiento.', web, `En la app: ${app}`].filter(Boolean).join('\n');
  await Share.share({ message, url: web || undefined, title: 'Tienda Solidaria' }).catch(() => {});
}

export async function compartirArticulo(a: { id: string; nombre: string }, precio: string) {
  const web = enlaceTiendaWeb();
  const app = Linking.createURL(`/tienda/${a.id}`);
  const message = [`${a.nombre} · ${precio}`, 'Tienda Solidaria · Mujeres con Propósito', `Ver en la app: ${app}`, web ? `Catálogo: ${web}` : ''].filter(Boolean).join('\n');
  await Share.share({ message, title: a.nombre }).catch(() => {});
}
