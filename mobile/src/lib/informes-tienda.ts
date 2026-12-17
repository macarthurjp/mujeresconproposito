// Informes exportables de la Tienda Solidaria (app): mismas columnas, textos y reglas que la web (tienda-admin.js · INFORMES).
// Los datos los da tienda_reporte con p_para_exportar=true: el servidor exige store_finance.export y lo audita.
import type { Celda } from './xlsx.ts';

type Tipo = 't' | 'm' | 'd' | 'f' | 'n' | 'n2' | 'x' | 'b' | Record<string, string>;
type Col = [clave: string, titulo: string, tipo: Tipo];

const ESTADO_ORD = { recibida: 'Recibida', en_proceso: 'En proceso', completada: 'Completada', entregada: 'Entregada', cancelada: 'Cancelada', expirada: 'Expirada' };
const ESTADO_PAGO = { pendiente: 'Pago por recibir', parcial: 'Pago parcial', pagado: 'Pagado', reembolsado_parcial: 'Reembolso parcial', reembolsado: 'Reembolsado' };
const TIPO_APORTE = { estimado: 'Estimado', confirmado: 'Confirmado', entregado: 'Entregado', 'sin aporte': 'Sin aporte' };
const ESTADO_APORTE = { estimado: 'Estimado', devengado: 'Devengado', exigible: 'Exigible', en_liquidacion: 'En liquidación', liquidado: 'Liquidado', liquidado_rc5: 'Liquidado (anterior)', sin_aporte: 'Sin aporte', 'sin aporte': 'Sin aporte', mixto: 'Mixto' };
const ESTADO_LIQ = { preparada: 'Pendiente de validación', devuelta: 'Devuelta para corrección', validada: 'Validada · pendiente de cobro', conciliada_parcial: 'Parcialmente conciliada', confirmada: 'Conciliada y cerrada', descartada: 'Descartada' };
const ESTADO_COBRO = { registrada: 'Pendiente de validación', validada: 'Validado', rechazada: 'Rechazado', anulada: 'Anulado' };
const TIPO_REG = { diferencia: 'Regularización de diferencia', credito_aplicado: 'Aplicar crédito a favor del colaborador', exceso_devolucion: 'Exceso devuelto al colaborador', exceso_credito: 'Exceso como crédito a favor del colaborador' };
const ESTADO_REG = { propuesta: 'Pendiente de aprobación', aprobada: 'Aprobada', rechazada: 'Rechazada', anulada: 'Retirada' };
const EJECUCION = { pendiente_ejecucion: 'pendiente de ejecutar por el colaborador', declarado_ejecutado_sin_evidencia: 'declarado ejecutado, sin justificante (no verificado)', declarado_ejecutado_con_evidencia: 'declarado ejecutado con justificante (no verificado por el sistema)' };
const TIPO_AJUSTE = { reduccion_exigible: 'Reducción del exigible', credito_vendedor: 'Crédito a favor del colaborador' };

export const INFORMES: Record<string, { titulo: string; cols: Col[] }> = {
  pedidos: { titulo: 'Pedidos', cols: [['numero', 'Pedido', 't'], ['fecha', 'Fecha', 'f'], ['comprador', 'Comprador', 't'], ['estado', 'Estado', ESTADO_ORD], ['estado_pago', 'Pago', ESTADO_PAGO],
    ['operaciones', 'Colaboradores', 'n'], ['subtotal', 'Subtotal', 'm'], ['descuento', 'Desc.', 'm'], ['itbis', 'Impuestos', 'm'], ['total', 'Total', 'm'], ['reembolsado', 'Reembolsado', 'm'], ['aporte', 'Aporte', 'm'], ['aporte_tipo', 'Tipo', TIPO_APORTE], ['estado_aporte', 'Estado del aporte', ESTADO_APORTE]] },
  operaciones: { titulo: 'Operaciones por colaborador', cols: [['referencia', 'Operación', 't'], ['pedido', 'Pedido', 't'], ['fecha', 'Fecha', 'f'], ['vendedor', 'Colaborador', 't'], ['estado', 'Estado', ESTADO_ORD], ['estado_pago', 'Pago', ESTADO_PAGO],
    ['entregada_at', 'Entregada', 'f'], ['total', 'Total', 'm'], ['reembolsado', 'Reembolsado', 'm'], ['aporte', 'Aporte', 'm'], ['aporte_vivo', 'Aporte vigente', 'm'], ['estado_aporte', 'Estado del aporte', ESTADO_APORTE], ['liquidacion', 'Liquidación', 't']] },
  lineas: { titulo: 'Líneas vendidas', cols: [['pedido', 'Pedido', 't'], ['fecha', 'Fecha', 'f'], ['operacion', 'Operación', 't'], ['vendedor', 'Colaborador', 't'], ['sku', 'SKU', 't'], ['articulo', 'Artículo', 't'], ['categoria', 'Categoría', 't'],
    ['cantidad', 'Cant.', 'n'], ['precio_unitario', 'P. unit.', 'm'], ['descuento', 'Desc.', 'm'], ['impuesto_nombre', 'Impuesto', 't'], ['itbis', 'Importe del impuesto', 'm'], ['total', 'Total', 'm'], ['aporte_pct', 'Aporte solidario (%)', 'n'], ['aporte', 'Aporte', 'm'],
    ['cantidad_reembolsada', 'Cant. reemb.', 'n'], ['reembolsado', 'Reembolsado', 'm'], ['aporte_reembolsado', 'Aporte reemb.', 'm'], ['estado_aporte', 'Estado del aporte', ESTADO_APORTE]] },
  articulos: { titulo: 'Por artículo', cols: [['sku', 'SKU', 't'], ['articulo', 'Artículo', 't'], ['vendedor', 'Colaborador', 't'], ['unidades', 'Unidades', 'n'], ['unidades_reembolsadas', 'Reembolsadas', 'n'], ['venta_neta', 'Venta neta', 'm'], ['itbis', 'Impuestos', 'm'], ['total_pagado', 'Total pagado', 'm'], ['reembolsado', 'Reembolsado', 'm'], ['aporte', 'Aporte', 'm']] },
  vendedores: { titulo: 'Por colaborador (saldos)', cols: [['codigo', 'Código', 't'], ['vendedor', 'Colaborador', 't'], ['activo', 'Activo', 'b'], ['operaciones', 'Operaciones', 'n'], ['ventas_pagadas', 'Ventas pagadas', 'm'], ['reembolsos', 'Reembolsos', 'm'], ['aporte_exigible', 'Aporte exigible', 'm'],
    ['pendiente_liquidacion', 'Pendiente de liquidar', 'm'], ['liquidaciones_abiertas', 'Liquidaciones abiertas', 'n'], ['liquidado_neto', 'Liquidado (neto)', 'm'], ['recibido', 'Recibido y validado', 'm'], ['en_validacion', 'Cobros en validación', 'm'],
    ['saldo_pendiente', 'Saldo pendiente', 'm'], ['exceso_pendiente', 'Exceso sin tratar', 'm'], ['saldo_favor_vendedor', 'Saldo a favor del colaborador', 'm']] },
  reembolsos: { titulo: 'Reembolsos', cols: [['fecha', 'Fecha', 'd'], ['operacion', 'Operación', 't'], ['vendedor', 'Colaborador', 't'], ['tipo', 'Tipo', 't'], ['motivo', 'Motivo', 't'], ['referencia', 'Referencia', 't'], ['total', 'Total', 'm'], ['itbis', 'Impuestos', 'm'], ['aporte', 'Aporte', 'm'],
    ['aporte_ya_liquidado', 'Aporte ya liquidado', 'b'], ['estado_ejecucion', 'Ejecución (declarada)', EJECUCION], ['excepcional', 'Excepcional (RC6)', 'b']] },
  ajustes: { titulo: 'Ajustes por colaborador', cols: [['fecha', 'Fecha', 'f'], ['vendedor', 'Colaborador', 't'], ['operacion', 'Operación', 't'], ['tipo', 'Tipo', TIPO_AJUSTE], ['importe', 'Importe', 'm'], ['aplicado', 'Compensado', 'm'], ['saldo', 'Saldo', 'm'], ['motivo', 'Motivo', 't']] },
  liquidaciones: { titulo: 'Liquidaciones', cols: [['numero', 'Número', 't'], ['vendedor', 'Colaborador', 't'], ['estado', 'Estado', ESTADO_LIQ], ['periodo_desde', 'Desde', 'd'], ['periodo_hasta', 'Hasta', 'd'], ['preparada_at', 'Preparada', 'f'], ['fecha_confirmacion', 'Confirmada', 'd'],
    ['operaciones', 'Operaciones', 'n'], ['aporte_bruto', 'Bruto', 'm'], ['ajustes_aplicados', 'Ajustes', 'm'], ['aporte_neto', 'Neto (esperado)', 'm'], ['cobros_validados', 'Cobros validados', 'n'], ['recibido_dop', 'Recibido y validado (DOP)', 'm'],
    ['regularizado', 'Regularizado', 'm'], ['saldo_pendiente', 'Saldo pendiente', 'm'], ['exceso', 'Exceso', 'm'], ['exceso_pendiente', 'Exceso sin tratar', 'm'], ['diferencia', 'Diferencia', 'm'],
    ['preparada_por', 'Preparó', 't'], ['validada_por', 'Validó', 't'], ['confirmada_por', 'Cerró', 't'], ['doble_validacion', 'Doble validación', 'b'], ['excepcional', 'Excepcional (RC6)', 'b']] },
  conciliaciones: { titulo: 'Conciliaciones', cols: [['fecha', 'Fecha', 'd'], ['liquidacion', 'Liquidación', 't'], ['vendedor', 'Colaborador', 't'], ['metodo', 'Método', 't'], ['referencia_bancaria', 'Referencia', 't'], ['moneda', 'Moneda', 't'], ['importe_bruto', 'Bruto', 'n2'], ['comision', 'Comisión', 'n2'],
    ['comision_moneda', 'Moneda comisión', 't'], ['importe_neto', 'Neto', 'n2'], ['tipo_cambio', 'Tipo de cambio', 'x'], ['equivalente_dop', 'Equivalente DOP', 'm'], ['comision_dop', 'Comisión DOP', 'm'], ['diferencia_cambio_dop', 'Dif. cambio DOP', 'm'], ['estado', 'Estado', ESTADO_COBRO], ['registrado_por', 'Registró', 't'], ['validado_por', 'Validó', 't'], ['justificantes', 'Justificantes', 'n']] },
  regularizaciones: { titulo: 'Regularizaciones', cols: [['fecha', 'Fecha', 'f'], ['liquidacion', 'Liquidación', 't'], ['vendedor', 'Colaborador', 't'], ['tipo', 'Tipo', TIPO_REG], ['importe', 'Importe', 'm'], ['motivo', 'Motivo', 't'],
    ['estado', 'Estado', ESTADO_REG], ['propuesta_por', 'Propuso', 't'], ['resuelta_por', 'Resolvió', 't'], ['resuelta_at', 'Resuelta', 'f'], ['justificantes', 'Justificantes', 'n']] },
};

const numerico = (t: Tipo) => t === 'm' || t === 'n' || t === 'n2' || t === 'x';
const fechaHora = (iso: string) => { const d = new Date(iso); return isNaN(d.getTime()) ? iso : d.toLocaleString('es-DO', { timeZone: 'America/Santo_Domingo', dateStyle: 'medium', timeStyle: 'short' }); };

/** Cabecera y filas listas para libroXlsx: importes y cantidades como números; estados con su texto; fechas legibles. */
export function hojaInforme(tipo: string, filas: Record<string, unknown>[]): { titulo: string; cabecera: string[]; filas: Celda[][] } {
  const def = INFORMES[tipo];
  if (!def) throw new Error(`Informe desconocido: ${tipo}`);
  return {
    titulo: def.titulo,
    cabecera: def.cols.map((c) => c[1]),
    filas: filas.map((r) => def.cols.map(([k, , t]): Celda => {
      const v = r[k];
      if (v == null || v === '') return null;
      if (numerico(t)) { const n = Number(v); return Number.isFinite(n) ? n : null; }
      if (typeof t === 'object') return (t as Record<string, string>)[String(v)] ?? String(v);
      if (t === 'b') return v ? 'Sí' : 'No';
      if (t === 'f') return fechaHora(String(v));
      if (t === 'd') return String(v).slice(0, 10);
      return String(v);
    })),
  };
}

/** Nombre del fichero (lo ve el usuario: nunca «vendedores», terminología «colaborador»). */
export const nombreInforme = (tipo: string, hoy: string) => (tipo === 'pedidos' ? `tienda-solidaria-${hoy}` : `tienda-solidaria-${tipo === 'vendedores' ? 'colaboradores' : tipo}-${hoy}`);
