import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { C, sans } from '@/constants/theme';
import { supabase } from '@/lib/supabase';

type Quien = { nombre: string; sub: string; correo: string; logo?: string | null; codigo?: string | null };

const iniciales = (t: string) => t.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') || '·';

/** Arriba a la derecha: quién está conectado. 2026-12-18: solo las iniciales (o el logo) para no cortar el título de la pantalla;
 *  al tocarlas se abre una tarjeta de cuenta al estilo de iOS (avatar, nombre y datos agrupados).
 *  Colaborador (`tienda`): su tienda + persona de contacto. Administración: su nombre (user_roles.nombre) + correo. */
export function UsuarioConectado({ tienda }: { tienda?: boolean }) {
  const [q, setQ] = useState<Quien | null>(null);
  const [abierta, setAbierta] = useState(false);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      const { data } = await supabase.auth.getUser();
      const correo = (data.user?.email ?? '').toLowerCase();
      if (!data.user) return;
      if (tienda) {
        const r = await supabase.rpc('tienda_portal_perfil');
        const p = r.data as { nombre_comercial?: string; contacto_nombre?: string | null; logo_url?: string | null; codigo?: string | null } | null;
        if (vivo) setQ({ nombre: p?.nombre_comercial || correo, sub: (p?.contacto_nombre || '').trim() || correo, correo, logo: p?.logo_url || null, codigo: p?.codigo ?? null });
        return;
      }
      const r = await supabase.from('user_roles').select('nombre').eq('user_id', data.user.id).maybeSingle();
      const nombre = ((r.data as { nombre?: string } | null)?.nombre ?? '').trim();
      if (vivo) setQ({ nombre: nombre || correo, sub: nombre ? correo : 'Administración', correo });
    })().catch(() => {});
    return () => { vivo = false; };
  }, [tienda]);

  if (!q) return null;
  const filas: [string, string][] = (tienda
    ? [['Tienda', q.nombre], ['Código', q.codigo ?? ''], ['Contacto', q.sub !== q.correo ? q.sub : ''], ['Correo', q.correo]]
    : [['Nombre', q.nombre !== q.correo ? q.nombre : ''], ['Correo', q.correo], ['Acceso', 'Administración']]).filter(([, v]) => !!v) as [string, string][];
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`Sesión iniciada: ${q.nombre}, ${q.sub}`} accessibilityHint="Muestra los datos de la cuenta" hitSlop={8}
        onPress={() => setAbierta(true)} style={({ pressed }) => [s.chip, pressed && { opacity: 0.6 }]}>
        <Avatar q={q} size={34} />
      </Pressable>
      <Modal visible={abierta} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setAbierta(false)}>
        <Pressable style={s.fondo} accessibilityLabel="Cerrar" onPress={() => setAbierta(false)}>
          <Pressable style={s.tarjeta} accessibilityViewIsModal onPress={() => {}}>
            <Avatar q={q} size={68} />
            <Text style={s.titulo} numberOfLines={2} maxFontSizeMultiplier={1.3}>{q.nombre}</Text>
            <Text style={s.subtitulo} numberOfLines={1} maxFontSizeMultiplier={1.3}>{tienda ? 'Tu tienda en la Tienda Solidaria' : 'Sesión iniciada'}</Text>
            <View style={s.grupo}>
              {filas.map(([k, v], i) => (
                <View key={k} style={[s.fila, i > 0 && s.sep]} accessible accessibilityLabel={`${k}: ${v}`}>
                  <Text style={s.clave} maxFontSizeMultiplier={1.3}>{k}</Text>
                  <Text style={s.valor} numberOfLines={1} ellipsizeMode="middle" selectable maxFontSizeMultiplier={1.3}>{v}</Text>
                </View>))}
            </View>
            <Pressable accessibilityRole="button" onPress={() => setAbierta(false)} style={({ pressed }) => [s.boton, pressed && { opacity: 0.85 }]}>
              <Text style={s.botonTexto} maxFontSizeMultiplier={1.3}>Listo</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

function Avatar({ q, size }: { q: Quien; size: number }) {
  return (
    <View style={[s.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
      {q.logo ? <Image source={{ uri: q.logo }} style={StyleSheet.absoluteFill} contentFit="cover" />
        : <Text style={[s.ini, { fontSize: Math.round(size * 0.38) }]} maxFontSizeMultiplier={1.1}>{iniciales(q.nombre)}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  chip: { height: 40, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center' },
  avatar: { overflow: 'hidden', backgroundColor: 'rgba(164,72,64,0.14)', alignItems: 'center', justifyContent: 'center' },
  ini: { fontFamily: sans, fontWeight: '700', color: C.wine, letterSpacing: 0.3 },
  fondo: { flex: 1, backgroundColor: 'rgba(0,0,0,0.28)', alignItems: 'center', justifyContent: 'center', padding: 28 },
  tarjeta: { width: '100%', maxWidth: 340, backgroundColor: '#ffffff', borderRadius: 28, paddingTop: 26, paddingHorizontal: 18, paddingBottom: 18, alignItems: 'center',
    shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 30, shadowOffset: { width: 0, height: 14 }, elevation: 12 },
  titulo: { fontFamily: sans, fontSize: 21, fontWeight: '700', color: '#1d1d1f', letterSpacing: -0.3, textAlign: 'center', marginTop: 12 },
  subtitulo: { fontFamily: sans, fontSize: 14, color: '#86868b', marginTop: 3, textAlign: 'center' },
  grupo: { alignSelf: 'stretch', backgroundColor: '#f5f5f7', borderRadius: 14, marginTop: 18, overflow: 'hidden' },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, minHeight: 46 },
  sep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#d2d2d7' },
  clave: { fontFamily: sans, fontSize: 15, color: '#86868b' },
  valor: { flex: 1, fontFamily: sans, fontSize: 15, color: '#1d1d1f', textAlign: 'right' },
  boton: { alignSelf: 'stretch', height: 50, borderRadius: 25, backgroundColor: C.wine, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  botonTexto: { fontFamily: sans, fontSize: 17, fontWeight: '600', color: '#ffffff' },
});
