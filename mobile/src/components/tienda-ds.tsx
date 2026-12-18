// Sistema de diseño de la Tienda Solidaria (app). Boutique editorial: superficies neutras (blanco y marfil), carbón para el
// texto, terracota/salmón solo para identidad, acciones y selección. Se usa en comprador, Mi Tienda y administración de la tienda;
// no se impone al resto de MCP930 (que sigue usando constants/theme).
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useEffect, useState, type ReactNode } from 'react';
import { FlatList, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, Keyboard, type StyleProp, type ViewStyle } from 'react-native';

import { MaterialFill } from '@/components/glass';
import { SheetHeader } from '@/components/sheet-header';
import { SheetModal } from '@/components/sheet-modal';
import { RuedaSheet } from '@/components/wheel-picker';
import { tapFeedback } from '@/components/ui';
import { sans, serif } from '@/constants/theme';
import { textoBusqueda } from '@/lib/tienda-pure';
import { margenFoto, type Medida } from '@/lib/foto-encajada';

// ---------- Tokens ----------
export const T = {
  white: '#FFFFFF',
  ivory: '#F8F5F2',          // fondo de pantalla
  sand: '#EFE9E4',           // relleno de imagen / controles inactivos
  salmon: '#D99588',         // identidad, indicadores
  salmonSoft: '#F6E7E3',     // selección suave
  terracotta: '#A44840',     // acción principal, precio
  charcoal: '#292524',       // texto principal
  ink2: '#57534E',           // texto secundario
  muted: '#8A817C',          // texto terciario
  line: 'rgba(41,37,36,0.08)',
  lineStrong: 'rgba(41,37,36,0.14)',
  ok: '#2F7A4F', okSoft: '#E8F3EC',
  warn: '#9A6A00', warnSoft: '#FBF1DC',
  bad: '#B3261E', badSoft: '#FBE9E7',
  info: '#2F5F9E', infoSoft: '#E8EFF8',
};
export const R = { xs: 8, sm: 12, md: 16, lg: 22, pill: 999 };
export const S = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28 };
export const type = StyleSheet.create({
  display: { fontFamily: serif, fontSize: 28, lineHeight: 32, color: T.charcoal, letterSpacing: -0.3 },
  title: { fontFamily: sans, fontSize: 20, lineHeight: 25, fontWeight: '700', color: T.charcoal, letterSpacing: -0.2 },
  headline: { fontFamily: sans, fontSize: 17, lineHeight: 22, fontWeight: '600', color: T.charcoal },
  body: { fontFamily: sans, fontSize: 15, lineHeight: 21, color: T.charcoal },
  callout: { fontFamily: sans, fontSize: 14, lineHeight: 19, color: T.ink2 },
  footnote: { fontFamily: sans, fontSize: 13, lineHeight: 17, color: T.muted },
  caption: { fontFamily: sans, fontSize: 11, lineHeight: 14, fontWeight: '600', color: T.muted, letterSpacing: 0.6, textTransform: 'uppercase' },
  money: { fontFamily: sans, fontVariant: ['tabular-nums'], fontWeight: '700', color: T.charcoal },
});
export const hairline = StyleSheet.hairlineWidth;
export const MARK = require('../../assets/images/mcp-mark.png');

// Etiqueta de descuento: borde blanco y sombra para que destaque sobre cualquier foto (2026-12-15).
const etq = StyleSheet.create({
  caja: { position: 'absolute', backgroundColor: T.terracotta, borderRadius: 9, borderWidth: 1.5, borderColor: T.white, paddingHorizontal: 8, paddingVertical: 3, boxShadow: '0 2px 8px rgba(41,37,36,0.28)' },
  cajaGrande: { borderRadius: 14, borderWidth: 2, paddingHorizontal: 14, paddingVertical: 6, boxShadow: '0 4px 14px rgba(41,37,36,0.32)' },
  texto: { fontFamily: sans, color: T.white, fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  textoGrande: { fontSize: 25, letterSpacing: -0.3 },
});

/** Imagen de producto con respaldo de marca si falta o no carga (nunca un bloque vacío). */
export function StoreImage({ uri, style, label, iconSize = 30, descuento = 0, etiquetaGrande }: { uri?: string | null; style?: StyleProp<ViewStyle>; label?: string; iconSize?: number;
  /** % de descuento: etiqueta en la esquina superior izquierda de la FOTO (no del marco, que puede ser más alto o más ancho). */
  descuento?: number; etiquetaGrande?: boolean }) {
  const [failed, setFailed] = useState(false);
  const [marco, setMarco] = useState<Medida | null>(null);
  const [foto, setFoto] = useState<Medida | null>(null);
  const ok = !!uri && !failed;
  const borde = ok ? margenFoto(marco, foto) : { x: 0, y: 0 };   // null hasta conocer la foto: la etiqueta no salta de sitio
  const sep = etiquetaGrande ? 14 : 8;
  return (
    <View onLayout={descuento > 0 ? (e) => setMarco({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height }) : undefined} style={[{ backgroundColor: T.sand, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, style]} accessible={!!label} accessibilityLabel={label} accessibilityRole={label ? 'image' : undefined}>
      {ok ? <>
        {/* La foto completa, sin recortes; detrás, la misma foto ampliada y difuminada para que el espacio libre tome sus colores. */}
        <Image source={{ uri: uri! }} style={[StyleSheet.absoluteFill, { transform: [{ scale: 1.35 }], opacity: 0.85 }]} contentFit="cover" blurRadius={28} accessible={false} />
        <Image source={{ uri: uri! }} style={StyleSheet.absoluteFill} contentFit="contain" transition={180} onError={() => setFailed(true)}
          onLoad={descuento > 0 ? (e) => setFoto({ width: e.source.width, height: e.source.height }) : undefined} />
      </>
        : <Image source={MARK} style={{ width: iconSize * 1.6, height: iconSize * 1.6, opacity: 0.35, borderRadius: iconSize / 2 }} contentFit="cover" />}
      {descuento > 0 && borde ? <View pointerEvents="none" style={[etq.caja, etiquetaGrande && etq.cajaGrande, { top: borde.y + sep, left: borde.x + sep }]}>
        <Text style={[etq.texto, etiquetaGrande && etq.textoGrande]} maxFontSizeMultiplier={1.2}>−{descuento} %</Text>
      </View> : null}
    </View>
  );
}

// ---------- Teclado: barra «Listo» encima del teclado (iOS) ----------
// Los teclados numérico, decimal y telefónico de iOS no tienen tecla para cerrarse. Esta barra sigue al teclado con sus eventos
// nativos (altura real) y lo cierra con Keyboard.dismiss(). Solo APIs del núcleo (sin InputAccessoryView, que no se enlaza con
// pantallas nativas en la nueva arquitectura). Se monta una vez por layout (tienda, Mi Tienda, administración).
export const KEYBOARD_DONE_ID = 'tienda-listo';
export function KeyboardDoneBar() {
  const [h, setH] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const a = Keyboard.addListener('keyboardWillShow', (e) => setH(e.endCoordinates.height));
    const b = Keyboard.addListener('keyboardWillHide', () => setH(0));
    return () => { a.remove(); b.remove(); };
  }, []);
  if (Platform.OS !== 'ios' || !h) return null;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Listo, cerrar el teclado" hitSlop={8} onPress={() => Keyboard.dismiss()}
      style={({ pressed }) => [ds.kbPill, { bottom: h + 8 }, pressed && { opacity: 0.7 }]}>
      <MaterialFill variant="contrast" radius={18} interactive />
      <Text style={ds.kbDone}>Listo</Text>
    </Pressable>
  );
}

// ---------- Marca ----------
/** `compact`: pantallas estrechas (iPhone SE) — sin el logotipo, para que el título no choque con los botones de la barra. */
/** `maxWidth`: en pantallas estrechas (iPhone SE) el título centrado solo dispone del hueco entre los botones de la barra;
 *  con un ancho máximo reduce algo la letra en lugar de quedar tapado por los botones de la derecha. */
/** Límites de Texto Dinámico (accesibilidad). El texto de lectura crece sin límite; solo se acotan las piezas compactas
 *  para que, con el tamaño máximo de iOS, no se recorten ni partan a mitad de palabra (como hace el propio sistema en la barra). */
export const ESCALA = { barra: 1.2, compacto: 1.35, titulo: 1.6 } as const;

export function BrandTitle({ title, subtitle, compact, maxWidth }: { title: string; subtitle?: string; compact?: boolean; maxWidth?: number }) {
  return (
    <View style={ds.brand} accessible accessibilityRole="header" accessibilityLabel={`${title}${subtitle ? `, ${subtitle}` : ''}`}>
      {compact ? null : <Image source={MARK} style={ds.brandMark} contentFit="cover" />}
      <View style={compact ? { alignItems: 'center', maxWidth } : undefined}>
        <Text style={ds.brandTitle} numberOfLines={1} adjustsFontSizeToFit={!!maxWidth} minimumFontScale={0.75} maxFontSizeMultiplier={ESCALA.barra}>{title}</Text>
        {subtitle ? <Text style={ds.brandSub} numberOfLines={1} maxFontSizeMultiplier={ESCALA.barra}>{subtitle}</Text> : null}
      </View>
    </View>
  );
}

export function CartButton({ count, onPress }: { count: number; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={count ? `Carrito, ${count} ${count === 1 ? 'artículo' : 'artículos'}` : 'Carrito vacío'} hitSlop={10}
      onPress={() => { tapFeedback(); onPress(); }} style={({ pressed }) => [ds.cartBtn, pressed && { opacity: 0.6 }]}>
      <Ionicons name="bag-handle-outline" size={23} color={T.charcoal} />
      {count > 0 ? <View style={ds.cartBadge}><Text style={ds.cartBadgeText}>{count > 99 ? '99+' : count}</Text></View> : null}
    </Pressable>
  );
}

/** Volver a la pantalla de Inicio de la app (la tienda es una pila propia sin botón atrás en su portada). */
/** Compartir (barra de navegación): hoja nativa de compartir. */
export function ShareButton({ onPress, label = 'Compartir' }: { onPress: () => void; label?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={10}
      onPress={() => { tapFeedback(); onPress(); }} style={({ pressed }) => [ds.cartBtn, pressed && { opacity: 0.6 }]}>
      <Ionicons name="share-outline" size={22} color={T.charcoal} />
    </Pressable>
  );
}

/** «‹ Atrás» genérico para la primera pantalla de una pila (cuando el sistema no muestra el botón). */
export function BackButton({ onPress, label = 'Atrás' }: { onPress: () => void; label?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={10}
      onPress={() => { tapFeedback(); onPress(); }} style={({ pressed }) => [ds.homeBtn, pressed && { opacity: 0.6 }]}>
      <Ionicons name="chevron-back" size={22} color={T.charcoal} />
      <Text style={ds.homeBtnText} maxFontSizeMultiplier={ESCALA.barra}>{label}</Text>
    </Pressable>
  );
}

export function HomeButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Volver al inicio de la aplicación" hitSlop={10}
      onPress={() => { tapFeedback(); onPress(); }} style={({ pressed }) => [ds.homeBtn, pressed && { opacity: 0.6 }]}>
      <Ionicons name="chevron-back" size={22} color={T.charcoal} />
      <Text style={ds.homeBtnText} maxFontSizeMultiplier={ESCALA.barra}>Inicio</Text>
    </Pressable>
  );
}

/** Acceso de colaboradores dentro de la tienda (patrón iOS: perfil en la barra, junto al carrito). */
export function AccountButton({ signedIn, onPress }: { signedIn: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={signedIn ? 'Mi Tienda Solidaria, sesión iniciada' : 'Acceso de colaboradores, iniciar sesión'} hitSlop={10}
      onPress={() => { tapFeedback(); onPress(); }} style={({ pressed }) => [ds.cartBtn, pressed && { opacity: 0.6 }]}>
      <Ionicons name={signedIn ? 'person-circle' : 'person-circle-outline'} size={26} color={signedIn ? T.terracotta : T.charcoal} />
    </Pressable>
  );
}

// ---------- Búsqueda ----------
export function SearchField({ value, onChangeText, placeholder = 'Buscar', onFilters, filtersActive }: { value: string; onChangeText: (v: string) => void; placeholder?: string; onFilters?: () => void; filtersActive?: boolean }) {
  return (
    <View style={ds.searchRow}>
      <View style={ds.search}>
        <Ionicons name="search" size={18} color={T.muted} />
        <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor="#a99a97" style={ds.searchInput}
          returnKeyType="search" autoCorrect={false} clearButtonMode="never" accessibilityLabel={placeholder} />
        {value ? <Pressable accessibilityRole="button" accessibilityLabel="Borrar búsqueda" hitSlop={10} onPress={() => onChangeText('')}><Ionicons name="close-circle" size={18} color={T.muted} /></Pressable> : null}
      </View>
      {onFilters ? (
        <Pressable accessibilityRole="button" accessibilityLabel={filtersActive ? 'Filtros, hay filtros activos' : 'Filtros'} onPress={() => { tapFeedback(); onFilters(); }}
          style={({ pressed }) => [ds.filterBtn, filtersActive && ds.filterBtnOn, pressed && { opacity: 0.7 }]}>
          <Ionicons name="options-outline" size={20} color={filtersActive ? T.white : T.charcoal} />
        </Pressable>) : null}
    </View>
  );
}

// ---------- Segmentos de una fila (categorías, estados): escala a cualquier número de opciones ----------
export type Seg = { id: string | null; label: string; count?: number };
export function SegmentRail({ items, value, onChange, max = 8, onSeeAll, seeAllLabel = 'Ver todas', style }: {
  items: Seg[]; value: string | null; onChange: (id: string | null) => void; max?: number; onSeeAll?: () => void; seeAllLabel?: string; style?: StyleProp<ViewStyle>;
}) {
  // Siempre visibles: las primeras `max` y, si no está entre ellas, la seleccionada (para que la selección nunca quede oculta).
  const head = items.slice(0, max);
  const sel = items.find((i) => i.id === value);
  const shown = sel && !head.includes(sel) ? [...head, sel] : head;
  const hidden = items.length - shown.length;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={ds.rail} style={[{ flexGrow: 0 }, style]} accessibilityRole="tablist">
      {shown.map((c) => {
        const on = c.id === value;
        return (
          <Pressable key={c.id ?? '__all'} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={c.count != null ? `${c.label}, ${c.count}` : c.label}
            onPress={() => { tapFeedback(); onChange(c.id); }} style={({ pressed }) => [ds.seg, on && ds.segOn, pressed && !on && { backgroundColor: T.sand }]}>
            <Text style={[ds.segText, on && ds.segTextOn]} numberOfLines={1}>{c.label}</Text>
            {c.count != null ? <Text style={[ds.segCount, on && { color: 'rgba(255,255,255,0.75)' }]}>{c.count}</Text> : null}
          </Pressable>);
      })}
      {onSeeAll && hidden > 0 ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`${seeAllLabel}, ${hidden} más`} onPress={() => { tapFeedback(); onSeeAll(); }} style={({ pressed }) => [ds.seeAll, pressed && { opacity: 0.6 }]}>
          <Text style={ds.seeAllText}>{seeAllLabel}</Text><Ionicons name="chevron-forward" size={14} color={T.terracotta} />
        </Pressable>) : null}
    </ScrollView>
  );
}

/** Hoja con búsqueda para elegir entre muchas opciones (categorías, colaboradores…). Lista virtualizada. */
export function PickerSheet({ visible, title, items, value, onChange, onClose }: { visible: boolean; title: string; items: Seg[]; value: string | null; onChange: (id: string | null) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const list = textoBusqueda(q) ? items.filter((i) => norm(i.label).includes(norm(textoBusqueda(q)))) : items;
  const [draft, setDraft] = useState<string | null>(null);
  const close = () => { setQ(''); setDraft(null); onClose(); };
  // En iPhone, pocas opciones → rueda de iOS (Cancelar · Listo); muchas → lista con búsqueda.
  const rueda = Platform.OS === 'ios' && items.length > 0 && items.length <= 12;
  const clave = (id: string | null) => id ?? '__all';
  if (rueda) {
    return (
      <RuedaSheet visible={visible} title={title} value={draft ?? clave(value)} onChange={setDraft} onClose={close}
        options={items.map((i) => ({ value: clave(i.id), label: i.count != null ? `${i.label} (${i.count})` : i.label }))}
        onDone={() => { const it = items.find((i) => clave(i.id) === (draft ?? clave(value))); if (it && it.id !== value) onChange(it.id); close(); }} />
    );
  }
  return (
    <SheetModal visible={visible} onRequestClose={close}>
      <View style={ds.sheet}>
        <SheetHeader title={title} onClose={close} />
        <View style={{ paddingHorizontal: S.lg, paddingTop: S.md, paddingBottom: S.sm }}><SearchField value={q} onChangeText={setQ} placeholder="Buscar" /></View>
        <FlatList data={list} keyExtractor={(i) => i.id ?? '__all'} keyboardShouldPersistTaps="handled" initialNumToRender={24}
          ItemSeparatorComponent={() => <View style={ds.sep} />}
          ListEmptyComponent={<Text style={[type.callout, { padding: S.xl, textAlign: 'center' }]}>Sin resultados</Text>}
          renderItem={({ item }) => {
            const on = item.id === value;
            return (
              <Pressable accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => { tapFeedback(); onChange(item.id); close(); }} style={({ pressed }) => [ds.sheetRow, pressed && { backgroundColor: T.ivory }]}>
                <Text style={[type.body, { flex: 1 }, on && { fontWeight: '600' }]}>{item.label}</Text>
                {item.count != null ? <Text style={type.footnote}>{item.count}</Text> : null}
                {on ? <Ionicons name="checkmark" size={20} color={T.terracotta} /> : null}
              </Pressable>);
          }} />
      </View>
    </SheetModal>
  );
}

// ---------- Superficies ----------
export function Surface({ children, style, padded = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  return <View style={[ds.surface, padded && { padding: S.lg }, style]}>{children}</View>;
}
export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={ds.sectionHead}>
      <Text style={type.caption} accessibilityRole="header">{title}</Text>
      {action && onAction ? <Pressable hitSlop={8} accessibilityRole="button" onPress={() => { tapFeedback(); onAction(); }}><Text style={ds.sectionAction}>{action}</Text></Pressable> : null}
    </View>
  );
}

/** Fila de una lista agrupada estilo iOS (navegación o dato). */
export function ListRow({ icon, title, subtitle, value, onPress, tone, last }: { icon?: keyof typeof Ionicons.glyphMap; title: string; subtitle?: string; value?: string; onPress?: () => void; tone?: 'bad'; last?: boolean }) {
  const body = (
    <View style={[ds.row, !last && ds.rowLine]}>
      {icon ? <View style={ds.rowIcon}><Ionicons name={icon} size={18} color={T.terracotta} /></View> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[type.body, tone === 'bad' && { color: T.bad }]}>{title}</Text>
        {subtitle ? <Text style={type.footnote}>{subtitle}</Text> : null}
      </View>
      {value ? <Text style={[type.callout, { maxWidth: '45%' }]}>{value}</Text> : null}
      {onPress ? <Ionicons name="chevron-forward" size={16} color={T.muted} /> : null}
    </View>
  );
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel={`${title}${subtitle ? `. ${subtitle}` : ''}${value ? `. ${value}` : ''}`} onPress={() => { tapFeedback(); onPress(); }} style={({ pressed }) => pressed && { backgroundColor: T.ivory }}>{body}</Pressable> : body;
}

// ---------- Estados ----------
type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'neutral' | 'brand';
const TONES: Record<Tone, [string, string]> = { ok: [T.ok, T.okSoft], warn: [T.warn, T.warnSoft], bad: [T.bad, T.badSoft], info: [T.info, T.infoSoft], neutral: [T.ink2, T.sand], brand: [T.terracotta, T.salmonSoft] };
export function StatusBadge({ label, tone = 'neutral' }: { label: string; tone?: Tone }) {
  const [fg, bg] = TONES[tone];
  return <View style={[ds.badge, { backgroundColor: bg }]}><View style={[ds.badgeDot, { backgroundColor: fg }]} /><Text style={[ds.badgeText, { color: fg }]} numberOfLines={1} maxFontSizeMultiplier={ESCALA.compacto}>{label}</Text></View>;
}

export function EmptyState({ icon = 'bag-outline', title, text, action }: { icon?: keyof typeof Ionicons.glyphMap; title: string; text?: string; action?: ReactNode }) {
  return (
    <View style={ds.empty}>
      <View style={ds.emptyIcon}><Ionicons name={icon} size={28} color={T.terracotta} /></View>
      <Text style={[type.headline, { textAlign: 'center' }]}>{title}</Text>
      {text ? <Text style={[type.callout, { textAlign: 'center' }]}>{text}</Text> : null}
      {action}
    </View>
  );
}

/** Indicador financiero/operativo. `hero` = cifra principal de la pantalla (fondo carbón). */
export function Metric({ label, value, hint, hero, tone }: { label: string; value: string; hint?: string; hero?: boolean; tone?: 'ok' | 'warn' | 'brand' }) {
  const accent = tone === 'ok' ? T.ok : tone === 'warn' ? T.warn : tone === 'brand' ? T.terracotta : undefined;
  return (
    <View style={[ds.metric, hero && ds.metricHero]} accessible accessibilityLabel={`${label}: ${value}${hint ? `. ${hint}` : ''}`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: hero ? 'center' : undefined }}>
        {accent && !hero ? <View style={[ds.badgeDot, { backgroundColor: accent }]} /> : null}
        <Text style={[ds.metricLabel, hero && { color: 'rgba(255,255,255,0.72)' }]}>{label}</Text>
      </View>
      <Text style={[ds.metricValue, hero && { color: T.white, fontSize: 30, textAlign: 'center' }]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={ESCALA.titulo}>{value}</Text>
      {hint ? <Text style={[ds.metricHint, hero && { color: 'rgba(255,255,255,0.65)', textAlign: 'center' }]}>{hint}</Text> : null}
    </View>
  );
}

/** Aviso contextual sobrio (información, revisión, error). */
export function InfoNote({ children, tone = 'info', title }: { children: ReactNode; tone?: 'info' | 'warn' | 'bad' | 'ok'; title?: string }) {
  const [fg, bg] = TONES[tone];
  const icon = tone === 'warn' ? 'time-outline' : tone === 'bad' ? 'alert-circle-outline' : tone === 'ok' ? 'checkmark-circle-outline' : 'information-circle-outline';
  return (
    <View style={[ds.note, { backgroundColor: bg }]} accessibilityRole={tone === 'bad' || tone === 'warn' ? 'alert' : undefined}>
      <Ionicons name={icon} size={18} color={fg} style={{ marginTop: 1 }} />
      <View style={{ flex: 1, gap: 2 }}>
        {title ? <Text style={[type.callout, { color: fg, fontWeight: '700' }]}>{title}</Text> : null}
        <Text style={[type.callout, { color: T.ink2 }]}>{children}</Text>
      </View>
    </View>
  );
}

/** Botones de la tienda: primario carbón/terracota, secundario contorno, terciario texto. */
export function StoreButton({ label, onPress, variant = 'primary', icon, disabled, style }: { label: string; onPress: () => void; variant?: 'primary' | 'secondary' | 'quiet' | 'danger'; icon?: keyof typeof Ionicons.glyphMap; disabled?: boolean; style?: StyleProp<ViewStyle> }) {
  const fg = variant === 'primary' ? T.white : variant === 'danger' ? T.bad : variant === 'quiet' ? T.terracotta : T.charcoal;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={() => { tapFeedback(); onPress(); }}
      style={({ pressed }) => [ds.btn, variant === 'primary' && ds.btnPrimary, variant === 'secondary' && ds.btnSecondary, variant === 'danger' && ds.btnSecondary, variant === 'quiet' && ds.btnQuiet, disabled && { opacity: 0.45 }, pressed && { opacity: 0.8, transform: [{ scale: 0.99 }] }, style]}>
      {icon ? <Ionicons name={icon} size={18} color={fg} /> : null}
      <Text style={[ds.btnText, { color: fg }]} numberOfLines={1} maxFontSizeMultiplier={ESCALA.compacto}>{label}</Text>
    </Pressable>
  );
}

export const ds = StyleSheet.create({
  kbPill: { position: 'absolute', right: 12, height: 36, paddingHorizontal: 16, borderRadius: 18, alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 14px rgba(41,37,36,0.18)' },
  kbDone: { fontFamily: sans, fontSize: 16, fontWeight: '600', color: T.terracotta },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandMark: { width: 28, height: 28, borderRadius: 8 },
  brandTitle: { fontFamily: serif, fontSize: 18, color: T.charcoal, letterSpacing: -0.2 },
  brandSub: { fontFamily: sans, fontSize: 10.5, fontWeight: '600', color: T.muted, letterSpacing: 0.8, textTransform: 'uppercase', marginTop: -1 },
  cartBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  homeBtn: { height: 40, flexDirection: 'row', alignItems: 'center', paddingLeft: 2, paddingRight: 8 },
  homeBtnText: { fontFamily: sans, fontSize: 17, color: T.charcoal, marginLeft: 1 },
  cartBadge: { position: 'absolute', top: 2, right: 0, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: T.terracotta, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderWidth: 2, borderColor: T.ivory },
  cartBadgeText: { color: T.white, fontSize: 10.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: S.sm },
  search: { flex: 1, height: 44, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderRadius: R.sm, backgroundColor: T.white, borderWidth: hairline, borderColor: T.lineStrong },
  searchInput: { flex: 1, height: 44, fontFamily: sans, fontSize: 16, color: T.charcoal },
  filterBtn: { width: 44, height: 44, borderRadius: R.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: T.white, borderWidth: hairline, borderColor: T.lineStrong },
  filterBtnOn: { backgroundColor: T.charcoal, borderColor: T.charcoal },
  rail: { gap: 8, paddingHorizontal: S.xl, alignItems: 'center' },
  seg: { height: 34, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, borderRadius: R.pill, backgroundColor: T.white, borderWidth: hairline, borderColor: T.lineStrong, maxWidth: 220 },
  segOn: { backgroundColor: T.charcoal, borderColor: T.charcoal },
  segText: { fontFamily: sans, fontSize: 14, fontWeight: '500', color: T.charcoal },
  segTextOn: { color: T.white, fontWeight: '600' },
  segCount: { fontFamily: sans, fontSize: 12, color: T.muted, fontVariant: ['tabular-nums'] },
  seeAll: { height: 34, flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 8 },
  seeAllText: { fontFamily: sans, fontSize: 14, fontWeight: '600', color: T.terracotta },
  sheet: { flex: 1, backgroundColor: T.white },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: S.lg, paddingTop: S.lg, paddingBottom: S.md },
  sheetClose: { fontFamily: sans, fontSize: 17, color: T.terracotta, fontWeight: '600' },
  sheetRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: S.lg },
  sep: { height: hairline, backgroundColor: T.line, marginLeft: S.lg },
  surface: { backgroundColor: T.white, borderRadius: R.md, borderWidth: hairline, borderColor: T.line },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4, marginTop: S.sm, marginBottom: 2 },
  sectionAction: { fontFamily: sans, fontSize: 14, fontWeight: '600', color: T.terracotta },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: S.lg },
  rowLine: { borderBottomWidth: hairline, borderBottomColor: T.line },
  rowIcon: { width: 30, height: 30, borderRadius: 9, backgroundColor: T.salmonSoft, alignItems: 'center', justifyContent: 'center' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', paddingHorizontal: 8, height: 22, borderRadius: R.pill },
  badgeDot: { width: 6, height: 6, borderRadius: 3 },
  badgeText: { fontFamily: sans, fontSize: 12, fontWeight: '600' },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 36, paddingHorizontal: 24 },
  emptyIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: T.salmonSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  metric: { flexGrow: 1, flexBasis: '46%', backgroundColor: T.white, borderRadius: R.md, borderWidth: hairline, borderColor: T.line, padding: 14, gap: 4 },
  metricHero: { flexBasis: '100%', backgroundColor: T.charcoal, borderColor: T.charcoal, padding: 18 },
  metricLabel: { fontFamily: sans, fontSize: 12.5, fontWeight: '600', color: T.muted },
  metricValue: { fontFamily: sans, fontSize: 21, fontWeight: '700', color: T.charcoal, fontVariant: ['tabular-nums'], letterSpacing: -0.3 },
  metricHint: { fontFamily: sans, fontSize: 11.5, color: T.muted },
  note: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: R.sm },
  btn: { minHeight: 50, borderRadius: R.sm, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 18 },
  btnPrimary: { backgroundColor: T.terracotta },
  btnSecondary: { backgroundColor: T.white, borderWidth: 1, borderColor: T.lineStrong },
  btnQuiet: { backgroundColor: 'transparent', minHeight: 44 },
  btnText: { fontFamily: sans, fontSize: 16, fontWeight: '600' },
});
