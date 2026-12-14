// Administración de la tienda (app): exportar los informes a Excel (.xlsx) y compartirlos, como «Exportar Excel» de la web.
// tienda_reporte con p_para_exportar=true: el servidor exige store_finance.export y deja la exportación auditada.
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { DateField } from '@/components/date-field';
import { m, Nota } from '@/components/mi-tienda-ui';
import { SheetHeader } from '@/components/sheet-header';
import { SheetModal } from '@/components/sheet-modal';
import { T } from '@/components/tienda-ds';
import { Campo, Selector } from '@/components/tienda-form';
import { C, sans } from '@/constants/theme';
import { hojaInforme, INFORMES, nombreInforme } from '@/lib/informes-tienda';
import { supabase } from '@/lib/supabase';
import { hoyTienda } from '@/lib/tienda-pure';
import { libroXlsx } from '@/lib/xlsx';

const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function ExportarExcel({ vendedores, onClose }: { vendedores: { id: string; nombre: string; codigo: string }[]; onClose: () => void }) {
  const [tipo, setTipo] = useState('operaciones');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [vendedor, setVendedor] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const exportar = async () => {
    if (busy) return;
    if (desde && hasta && desde > hasta) return setError('La fecha «desde» no puede ser posterior a «hasta».');
    setBusy(true); setError('');
    try {
      const r = await supabase.rpc('tienda_reporte', { p_desde: desde || null, p_hasta: hasta || null, p_estado: null, p_pago: null, p_articulo: null, p_categoria: null,
        p_para_exportar: true, p_vendedor: vendedor || null, p_tipo: tipo });
      if (r.error) throw new Error(r.error.message);
      const h = hojaInforme(tipo, (r.data ?? []) as Record<string, unknown>[]);
      if (!h.filas.length) { setError('No hay datos para estos filtros.'); return; }
      if (!(await Sharing.isAvailableAsync())) throw new Error('Este dispositivo no permite compartir archivos.');
      const raiz = new Directory(Paths.cache, 'informes-excel');
      if (raiz.exists) raiz.delete();   // exportaciones anteriores (la hoja de compartir ya se cerró)
      raiz.create({ intermediates: true, idempotent: true });
      const archivo = new File(raiz, `${nombreInforme(tipo, hoyTienda())}.xlsx`);
      archivo.create();
      await archivo.write(libroXlsx(h.titulo, h.cabecera, h.filas));
      await Sharing.shareAsync(archivo.uri, { mimeType: MIME, UTI: 'org.openxmlformats.spreadsheetml.sheet', dialogTitle: `Tienda Solidaria · ${h.titulo}` });
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo exportar. Inténtalo de nuevo.'); }
    finally { setBusy(false); }
  };

  return (
    <SheetModal visible onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <SheetHeader eyebrow="Exportar" title="Informe en Excel" left={{ label: 'Cerrar', onPress: onClose }}
          right={{ label: busy ? 'Preparando…' : 'Exportar', strong: true, disabled: busy, onPress: () => void exportar() }} />
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
          <Nota>Las mismas columnas que la exportación de la web. Los importes salen como números para poder sumarlos. Cada exportación queda registrada.</Nota>
          <View style={m.card}>
            <Campo label="Informe">
              <Selector value={tipo} title="Informe" searchable={false} options={Object.entries(INFORMES).map(([value, d]) => ({ value, label: d.titulo }))} onChange={(v) => { setTipo(v); setError(''); }} />
            </Campo>
            <Campo label="Colaborador" optional>
              <Selector value={vendedor} title="Colaborador" placeholder="Todos" options={[{ value: '', label: 'Todos' }, ...vendedores.map((v) => ({ value: v.id, label: v.nombre, sub: v.codigo }))]} onChange={(v) => { setVendedor(v); setError(''); }} />
            </Campo>
            <Campo label="Desde" optional><DateField calendar title="Desde" rangeWith={hasta} value={desde} onChange={(x) => { setDesde(x); setError(''); }} minimumDate={new Date(2024, 0, 1)} maximumDate={new Date()} defaultDate={new Date()} /></Campo>
            <Campo label="Hasta" optional><DateField calendar title="Hasta" rangeWith={desde} value={hasta} onChange={(x) => { setHasta(x); setError(''); }} minimumDate={new Date(2024, 0, 1)} maximumDate={new Date()} defaultDate={new Date()} /></Campo>
          </View>
          {error ? <Text style={e.error} accessibilityRole="alert">{error}</Text> : null}
        </ScrollView>
      </View>
    </SheetModal>
  );
}

const e = StyleSheet.create({ error: { fontFamily: sans, fontSize: 14.5, lineHeight: 20, color: T.bad, fontWeight: '600', paddingHorizontal: 4 } });
