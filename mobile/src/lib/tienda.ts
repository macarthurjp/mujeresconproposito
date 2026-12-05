import AsyncStorage from '@react-native-async-storage/async-storage';
import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { useSyncExternalStore } from 'react';

import type { TiendaConfigPublica } from './api';
import { orderHtml, type OrdenPdf } from './tienda-pure';

export * from './tienda-pure';

// ---------- Carrito (persistente; nunca guarda precios, solo variante y cantidad) ----------
export type CartLine = { variante_id: string; articulo_id: string; cantidad: number };
const CART_KEY = 'mcp930.tienda.cart.v1';
const MAX_PER_LINE = 99;

let cart: CartLine[] = [];
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => { listeners.forEach((fn) => fn()); };
const persist = () => { void AsyncStorage.setItem(CART_KEY, JSON.stringify(cart)).catch(() => {}); };

export async function loadCart() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = await AsyncStorage.getItem(CART_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    cart = Array.isArray(parsed) ? parsed.filter((l): l is CartLine => typeof l?.variante_id === 'string' && Number.isInteger(l?.cantidad) && l.cantidad > 0).slice(0, 50) : [];
  } catch { cart = []; }
  emit();
}

export const cartStore = {
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  get: () => cart,
  add(line: CartLine, max: number) {
    const existing = cart.find((l) => l.variante_id === line.variante_id);
    const limit = Math.min(max, MAX_PER_LINE);
    if (existing) cart = cart.map((l) => (l === existing ? { ...l, cantidad: Math.min(limit, l.cantidad + line.cantidad) } : l));
    else cart = [...cart, { ...line, cantidad: Math.min(limit, line.cantidad) }];
    persist(); emit();
  },
  setQty(varianteId: string, cantidad: number) {
    cart = cantidad <= 0 ? cart.filter((l) => l.variante_id !== varianteId) : cart.map((l) => (l.variante_id === varianteId ? { ...l, cantidad: Math.min(cantidad, MAX_PER_LINE) } : l));
    persist(); emit();
  },
  clear() { cart = []; persist(); emit(); },
};

export function useCart() {
  return useSyncExternalStore(cartStore.subscribe, cartStore.get, cartStore.get);
}

export const newKey = () => `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 12)}`;

// ---------- Última orden (para volver a descargar el PDF) ----------
const LAST_KEY = 'mcp930.tienda.last.v1';
export const saveLastOrder = (numero: string, token: string) => AsyncStorage.setItem(LAST_KEY, JSON.stringify({ numero, token })).catch(() => {});
export async function readLastOrder(): Promise<{ numero: string; token: string } | null> {
  try { const raw = await AsyncStorage.getItem(LAST_KEY); const v = raw ? JSON.parse(raw) : null; return v?.numero && v?.token ? v : null; } catch { return null; }
}

/** Genera el PDF en el teléfono y abre la hoja de compartir/guardar. */
export async function shareOrderPdf(o: OrdenPdf, config: TiendaConfigPublica | null, interno = false) {
  const { uri: temporal } = await Print.printToFileAsync({ html: orderHtml(o, config, interno), width: 612, height: 792 });
  if (!(await Sharing.isAvailableAsync())) throw new Error('Este dispositivo no permite compartir archivos.');
  // Nombre legible para quien lo recibe («Pedido-MCP-2026-000021.pdf»); si no se puede renombrar, se comparte el temporal.
  let uri = temporal;
  try {
    const destino = new File(Paths.cache, `Pedido-${o.numero.replace(/[^\w.-]+/g, '-')}.pdf`);
    if (destino.exists) destino.delete();
    new File(temporal).copy(destino);
    uri = destino.uri;
  } catch { /* se comparte el archivo temporal */ }
  await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: `Orden ${o.numero}` });
}
