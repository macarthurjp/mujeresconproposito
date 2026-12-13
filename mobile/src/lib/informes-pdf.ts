// PDF de la Tienda Solidaria que se generan en el teléfono (HTML → expo-print). Módulo puro: se prueba sin React Native.
//  · Constancia de aportes entregados (misma información que el PDF que recibe el colaborador por correo al cerrar su
//    liquidación: supabase/functions/send-store-notifications/constancia.ts).
//  · Informe de aportes de todas las tiendas colaboradoras en un periodo.
import { pieLogoHtml } from './logo-pdf.ts';
import { money } from './tienda-pure.ts';

export type Constancia = {
  numero: string; moneda: string; colaborador: string; codigo: string;
  periodo_desde: string | null; periodo_hasta: string | null; fecha_cierre: string | null;
  aporte_bruto: number; creditos: number; aporte_neto: number; recibido: number;
  ventas: { referencia: string; fecha: string | null; aporte: number }[];
  pagos: { fecha: string; importe: number; moneda: string; metodo: string | null }[];
};

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const simbolo = (moneda?: string | null) => (moneda === 'EUR' ? '€' : 'RD$');
export const dinero = (n: number, moneda?: string | null) => money(Number(n) || 0, { simbolo: simbolo(moneda) });

/** dd/mm/aaaa a partir de «aaaa-mm-dd» (fecha de calendario: sin zona horaria). */
export function fechaDoc(d: string | null | undefined) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '—';
}

export function textoConstancia(c: Constancia) {
  return `Mujeres con Propósito (MCP930) hace constar que ${c.colaborador} entregó la totalidad de los aportes solidarios ` +
    `de la Tienda Solidaria correspondientes al periodo del ${fechaDoc(c.periodo_desde)} al ${fechaDoc(c.periodo_hasta)}, ` +
    `por un importe de ${dinero(c.aporte_neto, c.moneda)}. La liquidación ${c.numero} quedó cerrada el ${fechaDoc(c.fecha_cierre)}.`;
}

const ESTILO = `
  @page { margin: 0; }   /* iOS (expo-print) ignora los márgenes de @page: van en el cuerpo */
  * { box-sizing: border-box; }
  body { font-family: -apple-system, 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #3f2623; font-size: 12px; line-height: 1.45; margin: 0; padding: 36px 40px; }
  .marca { color: #a64b43; font-weight: 700; font-size: 10px; letter-spacing: .06em; text-transform: uppercase; }
  .sub { color: #7a605d; font-size: 10px; }
  h1 { font-size: 22px; margin: 22px 0 6px; letter-spacing: -.01em; }
  .raya { width: 40px; height: 3px; background: #a64b43; margin-bottom: 18px; }
  .datos td { padding: 3px 0; vertical-align: top; } .datos td:first-child { color: #7a605d; width: 130px; } .datos td:last-child { font-weight: 700; }
  .decl { margin: 16px 0; font-size: 12.5px; }
  .caja { background: #fbf6f5; border-radius: 8px; padding: 12px 14px; margin: 10px 0 20px; }
  .fila { display: flex; justify-content: space-between; padding: 3px 0; color: #7a605d; } .fila b { color: #3f2623; font-weight: 400; }
  .fila.total { color: #3f2623; font-weight: 700; font-size: 14px; padding-top: 8px; } .fila.total b { color: #a64b43; font-weight: 700; }
  h2 { font-size: 13px; margin: 18px 0 6px; }
  table.t { width: 100%; border-collapse: collapse; }
  table.t th { text-align: left; color: #7a605d; font-size: 9.5px; text-transform: uppercase; letter-spacing: .04em; padding: 6px 4px; border-bottom: 1px solid #efe3e0; }
  table.t td { padding: 6px 4px; border-bottom: 1px solid #f4ecea; font-size: 11px; }
  table.t .r { text-align: right; white-space: nowrap; } table.t tfoot td { font-weight: 700; border-top: 1.5px solid #3f2623; border-bottom: 0; }
  .muted { color: #7a605d; } .bad { color: #b4532a; } .ok { color: #2e7d4f; }
  .pie { margin-top: 26px; color: #7a605d; font-size: 9px; }
`;

const cabecera = (titulo: string) => `<div class="marca">Mujeres con Propósito · MCP930</div><div class="sub">Tienda Solidaria</div><h1>${esc(titulo)}</h1><div class="raya"></div>`;
const hoyDoc = () => new Date().toLocaleDateString('es-DO', { timeZone: 'America/Santo_Domingo' });

export function constanciaHtml(c: Constancia) {
  const filas = c.ventas.map((v) => `<tr><td>${esc(v.referencia)}</td><td class="muted">${fechaDoc(v.fecha)}</td><td class="r">${esc(dinero(v.aporte, c.moneda))}</td></tr>`).join('');
  const pagos = c.pagos.length ? `<h2>Pagos recibidos</h2><table class="t"><tbody>${c.pagos.map((p) => `<tr><td class="muted">${fechaDoc(p.fecha)}${p.metodo ? ` · ${esc(p.metodo)}` : ''}</td><td class="r">${esc(dinero(p.importe, p.moneda || c.moneda))}</td></tr>`).join('')}</tbody></table>` : '';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Constancia ${esc(c.numero)}</title><style>${ESTILO}</style></head><body>
    ${cabecera('Constancia de aportes entregados')}
    <table class="datos"><tr><td>Colaborador</td><td>${esc(c.colaborador)} (${esc(c.codigo)})</td></tr>
      <tr><td>Periodo</td><td>Del ${fechaDoc(c.periodo_desde)} al ${fechaDoc(c.periodo_hasta)}</td></tr>
      <tr><td>Liquidación</td><td>${esc(c.numero)}</td></tr><tr><td>Fecha de cierre</td><td>${fechaDoc(c.fecha_cierre)}</td></tr></table>
    <p class="decl">${esc(textoConstancia(c))}</p>
    <div class="caja"><div class="fila"><span>Aporte del periodo</span><b>${esc(dinero(c.aporte_bruto, c.moneda))}</b></div>
      <div class="fila"><span>Créditos descontados</span><b>${c.creditos > 0 ? '− ' : ''}${esc(dinero(c.creditos, c.moneda))}</b></div>
      <div class="fila total"><span>Aporte entregado</span><b>${esc(dinero(c.aporte_neto, c.moneda))}</b></div></div>
    <h2>Ventas incluidas (${c.ventas.length})</h2>
    <table class="t"><thead><tr><th>Referencia</th><th>Entregada</th><th class="r">Aporte</th></tr></thead><tbody>${filas}</tbody></table>
    ${pagos}
    <div class="pie">Documento generado el ${esc(hoyDoc())}. Constancia ${esc(c.numero)}.</div>
    ${pieLogoHtml()}
  </body></html>`;
}

// ---------- Informe de aportes de las tiendas colaboradoras (tienda_informe_aportes) ----------
export type AporteTienda = {
  id: string; codigo: string; tienda: string; activo: boolean; ventas_n: number; ventas: number; reembolsado: number; aporte_reembolsado: number;
  aporte: number; pagado: number; pendiente: number; por_cobrar: number; en_preparacion: number; sin_liquidar: number; credito_hoy: number;
};
export type InformeAportes = { desde: string; hasta: string; moneda: string | null; tiendas: AporteTienda[] };
type Totales = Omit<AporteTienda, 'id' | 'codigo' | 'tienda' | 'activo'>;

export function totalesInforme(i: InformeAportes): Totales {
  const cero: Totales = { ventas_n: 0, ventas: 0, reembolsado: 0, aporte_reembolsado: 0, aporte: 0, pagado: 0, pendiente: 0, por_cobrar: 0, en_preparacion: 0, sin_liquidar: 0, credito_hoy: 0 };
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return i.tiendas.reduce((t, x) => {
    (Object.keys(cero) as (keyof Totales)[]).forEach((k) => { t[k] = r2(t[k] + Number(x[k] ?? 0)); });
    return t;
  }, { ...cero });
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export type PeriodoRapido = 'mes' | 'mes_anterior' | 'trimestre' | 'anio';
export const PERIODOS: { id: PeriodoRapido; label: string }[] = [
  { id: 'mes', label: 'Este mes' }, { id: 'mes_anterior', label: 'Mes anterior' }, { id: 'trimestre', label: 'Últimos 3 meses' }, { id: 'anio', label: 'Este año' },
];
/** Fechas (aaaa-mm-dd) de un periodo rápido, contado desde `hoy` (fecha de la tienda). */
export function periodoRapido(id: PeriodoRapido, hoy: Date): { desde: string; hasta: string } {
  const y = hoy.getFullYear(), m = hoy.getMonth();
  if (id === 'mes') return { desde: iso(new Date(y, m, 1)), hasta: iso(new Date(y, m + 1, 0)) };
  if (id === 'mes_anterior') return { desde: iso(new Date(y, m - 1, 1)), hasta: iso(new Date(y, m, 0)) };
  if (id === 'trimestre') return { desde: iso(new Date(y, m - 2, 1)), hasta: iso(new Date(y, m + 1, 0)) };
  return { desde: iso(new Date(y, 0, 1)), hasta: iso(new Date(y, 11, 31)) };
}

export function informeAportesHtml(i: InformeAportes, alcance: string) {
  const d = (n: number) => esc(dinero(n, i.moneda));
  const t = totalesInforme(i);
  const filas = i.tiendas.map((x) => `<tr><td><b>${esc(x.tienda)}</b><div class="muted" style="font-size:9.5px">${esc(x.codigo)} · ${x.ventas_n} ${x.ventas_n === 1 ? 'venta' : 'ventas'}${x.credito_hoy > 0 ? ` · crédito a favor hoy ${d(x.credito_hoy)}` : ''}</div></td>
    <td class="r">${d(x.ventas)}</td><td class="r">${x.reembolsado > 0 ? d(x.reembolsado) : '—'}</td><td class="r"><b>${d(x.aporte)}</b></td>
    <td class="r ok">${d(x.pagado)}</td><td class="r ${x.pendiente > 0 ? 'bad' : ''}">${d(x.pendiente)}</td></tr>`).join('');
  const desglose = (x: Pick<Totales, 'sin_liquidar' | 'en_preparacion' | 'por_cobrar'>) => `<div class="fila"><span>Sin liquidar todavía</span><b>${d(x.sin_liquidar)}</b></div>
    <div class="fila"><span>En liquidación, revisándose</span><b>${d(x.en_preparacion)}</b></div>
    <div class="fila"><span>Liquidado, pendiente de pago del colaborador</span><b>${d(x.por_cobrar)}</b></div>`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Informe de aportes</title><style>${ESTILO}</style></head><body>
    ${cabecera('Informe de aportes')}
    <table class="datos"><tr><td>Periodo</td><td>Del ${fechaDoc(i.desde)} al ${fechaDoc(i.hasta)}</td></tr><tr><td>Tiendas</td><td>${esc(alcance)}</td></tr></table>
    <div class="caja"><div class="fila"><span>Aporte de las ventas entregadas</span><b>${d(t.aporte)}</b></div>
      <div class="fila"><span>Pagado</span><b class="ok">${d(t.pagado)}</b></div>
      <div class="fila total"><span>Pendiente</span><b>${d(t.pendiente)}</b></div></div>
    <table class="t"><thead><tr><th>Tienda</th><th class="r">Ventas</th><th class="r">Reembolsado</th><th class="r">Aporte</th><th class="r">Pagado</th><th class="r">Pendiente</th></tr></thead>
      <tbody>${filas || '<tr><td colspan="6" class="muted">Sin ventas entregadas en el periodo.</td></tr>'}</tbody>
      ${i.tiendas.length > 1 ? `<tfoot><tr><td>Total</td><td class="r">${d(t.ventas)}</td><td class="r">${d(t.reembolsado)}</td><td class="r">${d(t.aporte)}</td><td class="r">${d(t.pagado)}</td><td class="r">${d(t.pendiente)}</td></tr></tfoot>` : ''}</table>
    <h2>Detalle de lo pendiente</h2><div class="caja">${desglose(t)}</div>
    <div class="pie">Ventas entregadas en el periodo. «Ventas» y «Aporte» ya descuentan los reembolsos. «Pagado»: liquidación cerrada.
      Documento generado el ${esc(hoyDoc())}.</div>
    ${pieLogoHtml()}
  </body></html>`;
}
