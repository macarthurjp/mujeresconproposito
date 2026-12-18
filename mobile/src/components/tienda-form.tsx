// Controles de formulario de la Tienda (iOS y Android): etiqueta siempre visible, error junto al campo, teclados adecuados,
// selector en hoja con búsqueda (hoja nativa en iOS; pantalla con «Atrás» del sistema en Android), teléfono internacional,
// porcentaje con sufijo fijo y fichas de talla/color con muestra. Los catálogos y validaciones viven en lib/tienda-form.
import { Ionicons } from '@expo/vector-icons';
import { Children, cloneElement, isValidElement, useMemo, useState, type ReactNode } from 'react';
import { FlatList, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { SheetHeader } from '@/components/sheet-header';
import { SheetModal } from '@/components/sheet-modal';
import { RuedaSheet } from '@/components/wheel-picker';
import { tapFeedback } from '@/components/ui';
import { C, sans } from '@/constants/theme';
import { colorHex, formatearMientras, monedas, pais, paises } from '@/lib/tienda-form';
import { textoBusqueda } from '@/lib/tienda-pure';

export type Opcion = { value: string; label: string; sub?: string; leading?: string; disabled?: boolean; note?: string };

/** 2026-12-14 · Texto pálido dentro de cada campo (como en el login): si el campo no trae el suyo, se usa su etiqueta. */
export function conTextoPalido(children: ReactNode, label: string): ReactNode {
  return Children.map(children, (c) => {
    if (!isValidElement<TextInputProps>(c)) return c;
    const esCampo = c.type === Entrada || c.type === EntradaCorreo || c.type === EntradaConUnidad || c.type === TextInput;
    return esCampo && !c.props.placeholder ? cloneElement(c, { placeholder: label }) : c;
  });
}

/** Campo con etiqueta, marca de obligatorio/opcional, ayuda y error (anunciado a VoiceOver/TalkBack). */
export function Campo({ label, required, optional, hint, error, children }: { label: string; required?: boolean; optional?: boolean; hint?: string; error?: string; children: ReactNode }) {
  return (
    <View style={t.field}>
      <Text style={t.label}>{label}{required ? <Text style={{ color: C.live }}> *</Text> : null}{optional ? <Text style={t.opt}> (opcional)</Text> : null}</Text>
      {conTextoPalido(children, label)}
      {hint && !error ? <View style={t.hintRow}><Ionicons name="information-circle-outline" size={15} color="#8c817e" /><Text style={t.hint}>{hint}</Text></View> : null}
      {error ? <View style={t.errorRow} accessibilityRole="alert" accessibilityLiveRegion="polite"><Ionicons name="alert-circle" size={16} color="#b3261e" /><Text style={t.error}>{error}</Text></View> : null}
    </View>
  );
}

export function Entrada({ error, style, ...props }: TextInputProps & { error?: string }) {
  return <TextInput placeholderTextColor="#a99a97" {...props} style={[t.input, !!error && t.inputErr, props.editable === false && t.inputRo, props.multiline && { minHeight: 96, paddingTop: 12, textAlignVertical: 'top' }, style]} />;
}

export function EntradaCorreo(props: TextInputProps & { error?: string }) {
  return <Entrada keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" inputMode="email" maxLength={200} {...props} />;
}

/** Número con sufijo fijo (%, horas…) o prefijo (RD$). */
export function EntradaConUnidad({ unidad, prefijo, error, ...props }: TextInputProps & { unidad?: string; prefijo?: string; error?: string }) {
  return (
    <View style={[t.affix, { maxWidth: prefijo ? 260 : 200 }, !!error && t.inputErr, props.editable === false && t.inputRo]}>
      {prefijo ? <Text style={t.unit}>{prefijo}</Text> : null}
      <TextInput placeholderTextColor="#a99a97" keyboardType="decimal-pad" inputMode="decimal" {...props} style={t.affixInput} />
      {unidad ? <Text style={t.unit}>{unidad}</Text> : null}
    </View>
  );
}

/** Hasta cuántas opciones se usa la rueda de iOS en vez de la lista con búsqueda. */
export const MAX_RUEDA = 12;

/** Selector: rueda de iOS para listas cortas; hoja con búsqueda y lista desplazable para las largas. */
export function Selector({ value, options, placeholder, title, onChange, disabled, searchable = true, accessibilityLabel, error, compact }: {
  value: string; options: Opcion[]; placeholder?: string; title: string; onChange: (v: string) => void; disabled?: boolean; searchable?: boolean; accessibilityLabel?: string; error?: string; compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const sel = options.find((o) => o.value === value);
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const lista = useMemo(() => { const x = norm(textoBusqueda(q)); return x ? options.filter((o) => norm(`${o.label} ${o.sub ?? ''} ${o.value}`).includes(x)) : options; }, [q, options]);
  const cerrar = () => { setOpen(false); setQ(''); };
  // En iPhone, las listas cortas se eligen con la rueda de iOS (Cancelar · Listo), como el resto de la app.
  // Las largas (países, prefijos…) siguen con búsqueda.
  const rueda = Platform.OS === 'ios' && options.length > 0 && options.length <= MAX_RUEDA && !options.some((o) => o.disabled);
  const [draft, setDraft] = useState(value);
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`${accessibilityLabel ?? title}: ${sel ? sel.label : 'sin seleccionar'}`} accessibilityState={{ disabled: !!disabled }} accessibilityHint="Abre la lista de opciones"
        disabled={disabled} onPress={() => { tapFeedback(); setDraft(sel ? value : options[0]?.value ?? ''); setOpen(true); }} style={({ pressed }) => [t.input, t.select, compact && t.compact, !!error && t.inputErr, disabled && t.inputRo, pressed && { opacity: 0.7 }]}>
        <Text style={[t.selText, compact && t.selTextCompact, !sel && { color: '#a99a97' }]} numberOfLines={1}>{sel ? [compact ? sel.leading : sel.leading, compact ? sel.sub ?? sel.label : sel.label].filter(Boolean).join('  ') : (placeholder ?? 'Seleccionar')}</Text>
        {!disabled ? <Ionicons name="chevron-down" size={16} color={C.muted} /> : null}
      </Pressable>
      {open && rueda ? <RuedaSheet visible title={title} value={draft} onChange={setDraft} onClose={cerrar}
        options={options.map((o) => ({ value: o.value, label: [o.leading, o.label].filter(Boolean).join('  ') }))}
        onDone={() => { if (draft !== value) onChange(draft); cerrar(); }} /> : null}
      {open && !rueda ? <SheetModal visible onRequestClose={cerrar}>
        <View style={t.sheet}>
          <SheetHeader title={title} onClose={cerrar} closeLabel={Platform.OS === 'ios' ? 'Cancelar' : 'Cerrar'} />
          {searchable ? <View style={t.search}><Ionicons name="search" size={17} color={C.muted} />
            <TextInput value={q} onChangeText={setQ} placeholder="Buscar" placeholderTextColor="#a99a97" style={t.searchInput} autoCorrect={false} autoCapitalize="none" accessibilityLabel={`Buscar en ${title}`} returnKeyType="search" clearButtonMode="while-editing" /></View> : null}
          <FlatList data={lista} keyExtractor={(o) => o.value || '_'} keyboardShouldPersistTaps="handled" initialNumToRender={30}
            ItemSeparatorComponent={() => <View style={t.sep} />} ListEmptyComponent={<Text style={[t.hint, { padding: 20 }]}>Sin resultados.</Text>}
            renderItem={({ item: o }) => (
              <Pressable accessibilityRole="button" accessibilityState={{ selected: o.value === value, disabled: !!o.disabled }} disabled={o.disabled}
                onPress={() => { tapFeedback(); onChange(o.value); cerrar(); }} style={({ pressed }) => [t.opt2, pressed && { backgroundColor: C.fill }, o.disabled && { opacity: 0.45 }]}>
                {o.leading ? <Text style={t.lead}>{o.leading}</Text> : null}
                <View style={{ flex: 1 }}><Text style={t.optText}>{o.label}</Text>{o.sub ? <Text style={t.hint}>{o.sub}</Text> : null}</View>
                {o.note ? <Text style={t.hint}>{o.note}</Text> : o.value === value ? <Ionicons name="checkmark" size={20} color={C.wine} /> : null}
              </Pressable>)} />
        </View>
      </SheetModal> : null}
    </>
  );
}

export const opcionesPais = (conVacio = false): Opcion[] => [...(conVacio ? [{ value: '', label: 'Sin país registrado', leading: '—' }] : []), ...paises.map((p) => ({ value: p.code, label: p.name, sub: p.code, leading: p.flag }))];
export const opcionesMoneda = (actual?: string): Opcion[] => monedas.map((m) => ({ value: m.code, label: `${m.code} — ${m.name}`, sub: m.symbol, leading: m.symbol, disabled: !m.supported && m.code !== actual, note: m.supported ? undefined : 'No disponible' }));

/** Texto pálido del número: un ejemplo con el formato del país (si no lo conocemos, «Número de teléfono»). */
const EJEMPLOS_TEL: Record<string, string> = { DO: '809 555 1234', US: '(201) 555-0123', PR: '(787) 555-0123', ES: '612 34 56 78', LU: '628 123 456', FR: '06 12 34 56 78', MX: '55 1234 5678', CO: '321 1234567', VE: '412-1234567', HT: '34 10 1234' };
export const ejemploTelefono = (cc?: string) => EJEMPLOS_TEL[(cc ?? '').toUpperCase()] ?? 'Número de teléfono';

/** Teléfono: prefijo por país (sugerido) + número con teclado telefónico y formato mientras se escribe. */
export function Telefono({ pais: cc, numero, onChange, error, accessibilityLabel, disabled }: { pais: string; numero: string; onChange: (v: { pais: string; numero: string }) => void; error?: string; accessibilityLabel?: string; disabled?: boolean }) {
  const opciones = useMemo(() => paises.map((p) => ({ value: p.code, label: `${p.name} ${p.dial}`, sub: p.dial, leading: p.flag })), []);
  const p = pais(cc);
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      {/* El prefijo se ajusta a su contenido (+1, +352, +1 868) y a la letra grande de iOS: nunca «+3…». */}
      <View style={{ minWidth: 112, flexShrink: 0 }}><Selector compact disabled={disabled} value={p?.code ?? 'DO'} options={opciones} title="Prefijo del país" accessibilityLabel="Prefijo telefónico" onChange={(v) => onChange({ pais: v, numero: formatearMientras(numero, v) })} /></View>
      <View style={{ flex: 1 }}><Entrada editable={!disabled} value={numero} error={error} onChangeText={(v) => onChange({ pais: cc, numero: formatearMientras(v, cc, numero) })} keyboardType="phone-pad" inputMode="tel" autoComplete="tel" textContentType="telephoneNumber" maxLength={24} accessibilityLabel={accessibilityLabel ?? 'Número de teléfono'} placeholder={ejemploTelefono(p?.code)} /></View>
    </View>
  );
}

export function Muestra({ color, size = 18 }: { color: string; size?: number }) {
  const hex = colorHex(color);
  if (hex === 'multi') return <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', flexDirection: 'row', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(0,0,0,0.25)' }}>{['#d23b32', '#f2c94c', '#2e8b57', '#2f6fd1'].map((c) => <View key={c} style={{ flex: 1, backgroundColor: c }} />)}</View>;
  return <View accessible={false} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: hex ?? '#e9e4e3', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(0,0,0,0.25)' }} />;
}

/** Fichas de selección múltiple (tallas, colores). `bloqueadas` no se pueden quitar (unidades reservadas). */
/** `scroll`: una sola fila con desplazamiento horizontal (p. ej. colores) y, debajo, el resumen de lo elegido para que nada quede oculto. */
export function Fichas({ opciones, seleccion, onToggle, conMuestra, bloqueadas = [], extras = [], disabled, scroll }: { opciones: string[]; seleccion: string[]; onToggle: (v: string) => void; conMuestra?: boolean; bloqueadas?: string[]; extras?: string[]; disabled?: boolean; scroll?: boolean }) {
  const fichas = (<>
      {[...opciones, ...extras.filter((e) => !opciones.includes(e))].map((o) => {
        const on = seleccion.includes(o); const lock = on && bloqueadas.includes(o); const extra = extras.includes(o) && !opciones.includes(o);
        return (
          <Pressable key={o} accessibilityRole="checkbox" accessibilityLabel={o} accessibilityState={{ checked: on, disabled: lock || disabled }} accessibilityHint={lock ? 'Tiene unidades reservadas' : undefined}
            disabled={lock || disabled} onPress={() => { tapFeedback(); onToggle(o); }} style={[t.chip, on && t.chipOn, extra && t.chipExtra]}>
            {conMuestra ? <Muestra color={o} /> : null}
            <Text style={[t.chipText, on && t.chipTextOn]}>{o}</Text>
            {on ? <Ionicons name={lock ? 'lock-closed' : 'checkmark'} size={14} color={C.wine} /> : null}
          </Pressable>);
      })}
  </>);
  if (!scroll) return <View style={t.chips}>{fichas}</View>;
  return (
    <View style={{ gap: 8 }}>
      <ScrollView horizontal style={{ flexGrow: 0 }} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 8 }} keyboardShouldPersistTaps="handled">{fichas}</ScrollView>
      <Text style={t.chipResumen} accessibilityLiveRegion="polite">{seleccion.length ? `Seleccionados: ${seleccion.join(' · ')}` : 'Desliza para ver todos los colores.'}</Text>
    </View>
  );
}

/** Control segmentado (equivale a UISegmentedControl / botones segmentados de Material 3). */
export function Segmentado({ opciones, value, onChange, disabled }: { opciones: [string, string][]; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <View style={t.seg} accessibilityRole="radiogroup">
      {opciones.map(([v, l]) => (
        <Pressable key={v} accessibilityRole="radio" accessibilityState={{ selected: v === value, disabled: !!disabled }} disabled={disabled} onPress={() => { if (v !== value) { tapFeedback(); onChange(v); } }} style={[t.segBtn, v === value && t.segOn]}>
          <Text style={[t.segText, v === value && { color: C.ink }]} numberOfLines={1}>{l}</Text>
        </Pressable>))}
    </View>
  );
}

export const t = StyleSheet.create({
  field: { gap: 6 },
  label: { fontFamily: sans, fontSize: 14, fontWeight: '600', color: C.ink },
  opt: { fontWeight: '400', color: C.muted },
  hintRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 5, marginTop: 1 },
  hint: { flex: 1, fontFamily: sans, fontSize: 12.5, color: C.muted, lineHeight: 17 },
  errorRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, backgroundColor: '#fdf3f2', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(179,38,30,.18)' },
  error: { flex: 1, fontFamily: sans, fontSize: 12.5, fontWeight: '600', color: '#a12a22', lineHeight: 17 },
  input: { minHeight: 48, borderRadius: 12, backgroundColor: '#fff', paddingHorizontal: 14, fontFamily: sans, fontSize: 16, color: C.ink, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: 'rgba(42,29,27,0.18)' },
  inputErr: { borderColor: '#b3261e' },
  inputRo: { backgroundColor: '#f7f6f5', borderColor: 'transparent', color: C.ink },
  select: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  compact: { paddingHorizontal: 12 },
  selTextCompact: { flex: 0, flexShrink: 0 },
  selText: { flex: 1, fontFamily: sans, fontSize: 16, color: C.ink },
  affix: { minHeight: 48, borderRadius: 12, backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', borderWidth: StyleSheet.hairlineWidth * 2, borderColor: 'rgba(42,29,27,0.18)', paddingHorizontal: 14, gap: 6 },
  affixInput: { flex: 1, fontFamily: sans, fontSize: 16, color: C.ink, textAlign: 'right', paddingVertical: 10, fontVariant: ['tabular-nums'] },
  unit: { fontFamily: sans, fontSize: 15, fontWeight: '600', color: C.muted },
  sheet: { flex: 1, backgroundColor: '#fff' },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.separator },
  sheetTitle: { flex: 1, textAlign: 'center', fontFamily: sans, fontSize: 17, fontWeight: '600', color: C.ink },
  sheetBtn: { fontFamily: sans, fontSize: 16, color: C.wine, minWidth: 76 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, margin: 12, paddingHorizontal: 12, minHeight: 40, borderRadius: 10, backgroundColor: '#f2efee' },
  searchInput: { flex: 1, fontFamily: sans, fontSize: 16, color: C.ink, paddingVertical: 8 },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: C.separator, marginLeft: 56 },
  opt2: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8 },
  lead: { width: 28, textAlign: 'center', fontSize: 20 },
  optText: { fontFamily: sans, fontSize: 16, color: C.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chipResumen: { fontFamily: sans, fontSize: 13, lineHeight: 18, color: C.muted },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: '#fff', borderWidth: StyleSheet.hairlineWidth * 2, borderColor: 'rgba(42,29,27,0.18)' },
  chipOn: { borderColor: C.wine, backgroundColor: C.blush },
  chipExtra: { borderStyle: 'dashed' },
  chipText: { fontFamily: sans, fontSize: 14, fontWeight: '600', color: C.ink },
  chipTextOn: { color: '#8f3f38' },
  seg: { flexDirection: 'row', backgroundColor: '#ece8e7', borderRadius: 10, padding: 2 },
  segBtn: { flex: 1, minHeight: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 8, paddingHorizontal: 8 },
  segOn: { backgroundColor: '#fff', shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segText: { fontFamily: sans, fontSize: 13, fontWeight: '600', color: C.muted },
  section: { backgroundColor: '#fff', borderRadius: 16, padding: 16, gap: 14 },
  sectionTitle: { fontFamily: sans, fontSize: 13, fontWeight: '700', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
});
