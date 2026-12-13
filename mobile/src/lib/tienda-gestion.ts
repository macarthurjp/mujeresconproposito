// RC8-03 · Reglas de presentación de la gestión financiera en la app (puras, sin Expo). El control real lo hace la base de datos;
// aquí solo se decide qué botón ver, con las mismas reglas que la web: permisos financieros efectivos y doble validación
// (quien prepara no valida ni cierra; quien registra un cobro o propone un ajuste no lo valida).
export type Saldo = { moneda?: string; esperado: number; recibido?: number; validado?: number; en_validacion?: number; ajustes?: number; regularizado?: number;
  pendiente: number; exceso?: number; exceso_pendiente?: number; credito_disponible?: number; elegible_cierre?: boolean };
export type Cobro = { id: string; estado: string; created_by: string | null; importe_bruto: number; comision: number; fecha: string; referencia_bancaria: string | null;
  justificantes?: { id: string }[] };
export type Ajuste = { id: string; tipo: string; estado: string; importe: number; motivo: string; propuesta_por: string | null; justificantes?: { id: string }[] };
export type Liquidacion = { id: string; numero: string; vendedor?: string; estado: string; moneda?: string; aporte_neto: number; aporte_bruto?: number; ajustes_aplicados?: number; preparada_por: string | null;
  reenviada_por?: string | null; preparada_por_nombre?: string | null; validada_por_nombre?: string | null; confirmada_por_nombre?: string | null;
  saldo?: Saldo; cobros?: Cobro[]; regularizaciones?: Ajuste[] };
export type Fin = (accion: 'prepare' | 'settle' | 'refund' | 'receipts' | 'export') => boolean;

export const ESTADO_LIQ: Record<string, string> = { preparada: 'Pendiente de validación', devuelta: 'Devuelta para corrección', validada: 'Validada · pendiente de cobro',
  conciliada_parcial: 'Parcialmente conciliada', confirmada: 'Cerrada', descartada: 'Descartada' };
export const ESTADO_COBRO: Record<string, string> = { registrada: 'Pendiente de validación', validada: 'Validado', rechazada: 'Rechazado', anulada: 'Anulado' };
export const ESTADO_AJUSTE: Record<string, string> = { propuesta: 'Pendiente de aprobación', aprobada: 'Aprobada', rechazada: 'Rechazada', anulada: 'Retirada' };
export const TIPO_AJUSTE: Record<string, string> = { diferencia: 'Regularización de diferencia', credito_aplicado: 'Crédito a favor aplicado',
  exceso_devolucion: 'Exceso devuelto al colaborador', exceso_credito: 'Exceso como crédito a favor' };
export const ESTADO_AVISO: Record<string, string> = { pendiente: 'Pendiente', enviando: 'Enviando', enviada: 'Aceptada por Brevo', fallida: 'Fallida', omitida: 'Omitida · contacto manual' };

const viva = (l: Liquidacion) => l.estado === 'validada' || l.estado === 'conciliada_parcial';
const otra = (yo: string | null, ...ids: (string | null | undefined)[]) => !!yo && ids.every((x) => !x || x !== yo);

// excepcion: la cuenta superadministradora autorizada por la propietaria puede hacer todos los pasos (el servidor lo audita).
export function accionesLiquidacion(l: Liquidacion, yo: string | null, fin: Fin, excepcion = false) {
  const otraPersona = excepcion || otra(yo, l.preparada_por, l.reenviada_por);
  const sinMovimientos = !(l.cobros ?? []).some((c) => c.estado === 'registrada' || c.estado === 'validada');
  return {
    validar: l.estado === 'preparada' && fin('settle') && otraPersona,
    devolver: (l.estado === 'preparada' || (l.estado === 'validada' && sinMovimientos)) && fin('settle') && otraPersona,
    reenviar: l.estado === 'devuelta' && fin('prepare'),
    // Sin pendiente (cubierta o con exceso): un cobro más solo crearía (más) exceso; toca cerrar o tratar el exceso.
    registrarCobro: viva(l) && !l.saldo?.elegible_cierre && !(l.saldo?.pendiente != null && Number(l.saldo.pendiente) <= 0) && (fin('prepare') || fin('settle')),
    proponerAjuste: viva(l) && (fin('prepare') || fin('settle')),
    cerrar: viva(l) && fin('settle') && otraPersona && !!l.saldo?.elegible_cierre,
    descartar: ['preparada', 'devuelta', 'validada'].includes(l.estado) && fin('prepare'),
    esMia: l.estado === 'preparada' && !otraPersona,
  };
}

export function accionesCobro(l: Liquidacion, c: Cobro, yo: string | null, fin: Fin, excepcion = false) {
  const v = viva(l) && c.estado === 'registrada';
  const otraPersona = excepcion || otra(yo, c.created_by);
  return {
    adjuntar: v && (fin('prepare') || fin('settle')),
    validar: v && fin('settle') && otraPersona && (c.justificantes ?? []).length > 0,
    // Rechazar no exige justificante (precisamente puede faltar): mismas reglas que la web y el servidor.
    rechazar: v && fin('settle') && otraPersona,
    faltaJustificante: v && (c.justificantes ?? []).length === 0,
  };
}

export function accionesAjuste(l: Liquidacion, a: Ajuste, yo: string | null, fin: Fin, excepcion = false) {
  const v = viva(l) && a.estado === 'propuesta';
  const otraPersona = excepcion || otra(yo, a.propuesta_por);
  return {
    adjuntar: v && a.tipo !== 'credito_aplicado' && (fin('prepare') || fin('settle')),
    aprobar: v && fin('settle') && otraPersona && (a.tipo === 'credito_aplicado' || (a.justificantes ?? []).length > 0),
    rechazar: v && fin('settle') && otraPersona,
    retirar: v && !otra(yo, a.propuesta_por),
  };
}

/** Importe con dos decimales positivo (los importes se validan además en el servidor). */
export function importeValido(texto: string): number | null {
  const n = Number(String(texto).replace(',', '.'));
  return Number.isFinite(n) && n > 0 && Math.round(n * 100) === n * 100 ? n : null;
}

/** Enlace de WhatsApp manual al colaborador, sin importes ni datos del comprador (DEC-4). */
export function whatsappVendedor(telefono: string | null | undefined, referencia: string): string | null {
  const d = String(telefono ?? '').replace(/\D/g, '');
  return d.length >= 10 ? `https://wa.me/${d}?text=${encodeURIComponent(`Hola, te escribimos de Mujeres con Propósito sobre la operación ${referencia} de la Tienda Solidaria.`)}` : null;
}

/** Etiqueta del estado de una liquidación. «conciliada_parcial» abarca cualquier cobro validado, también el que ya cubre todo lo
 *  esperado: en ese caso se muestra «Cobrada · lista para cerrar» en vez de «Parcialmente conciliada». */
export function etiquetaLiquidacion(l: Pick<Liquidacion, 'estado' | 'saldo'>): string {
  if (l.estado === 'conciliada_parcial' && l.saldo?.elegible_cierre) return 'Cobrada · lista para cerrar';
  return ESTADO_LIQ[l.estado] ?? l.estado;
}

