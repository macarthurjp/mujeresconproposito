import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { C, sans } from '@/constants/theme';
import { supabase } from '@/lib/supabase';

type Quien = { nombre: string; sub: string; correo: string; logo?: string | null };

const iniciales = (t: string) => t.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') || '·';

/** 2026-12-14 · Arriba a la derecha: quién está conectado. Colaborador (`tienda`): nombre de su tienda + persona de contacto.
 *  Administración: su nombre (user_roles.nombre) + correo. Al tocarlo se ven los datos completos. */
export function UsuarioConectado({ tienda }: { tienda?: boolean }) {
  const [q, setQ] = useState<Quien | null>(null);

  useEffect(() => {
    let vivo = true;
    void (async () => {
      const { data } = await supabase.auth.getUser();
      const correo = (data.user?.email ?? '').toLowerCase();
      if (!data.user) return;
      if (tienda) {
        const r = await supabase.rpc('tienda_portal_perfil');
        const p = r.data as { nombre_comercial?: string; contacto_nombre?: string | null; logo_url?: string | null } | null;
        if (vivo) setQ({ nombre: p?.nombre_comercial || correo, sub: (p?.contacto_nombre || '').trim() || correo, correo, logo: p?.logo_url || null });
        return;
      }
      const r = await supabase.from('user_roles').select('nombre').eq('user_id', data.user.id).maybeSingle();
      const nombre = ((r.data as { nombre?: string } | null)?.nombre ?? '').trim();
      if (vivo) setQ({ nombre: nombre || correo, sub: nombre ? correo : 'Administración', correo });
    })().catch(() => {});
    return () => { vivo = false; };
  }, [tienda]);

  if (!q) return null;
  const detalle = () => Alert.alert(tienda ? 'Tu tienda' : 'Sesión iniciada', [q.nombre, q.sub !== q.nombre ? q.sub : null, q.correo !== q.sub ? q.correo : null].filter(Boolean).join('\n'));
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Sesión iniciada: ${q.nombre}, ${q.sub}`} accessibilityHint="Muestra los datos de la cuenta" hitSlop={8} onPress={detalle}
      style={({ pressed }) => [s.wrap, pressed && { opacity: 0.6 }]}>
      <View style={s.textos}>
        <Text style={s.nombre} numberOfLines={1} maxFontSizeMultiplier={1.2}>{q.nombre}</Text>
        <Text style={s.sub} numberOfLines={1} maxFontSizeMultiplier={1.2}>{q.sub}</Text>
      </View>
      <View style={s.avatar}>
        {q.logo ? <Image source={{ uri: q.logo }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Text style={s.ini} maxFontSizeMultiplier={1.1}>{iniciales(q.nombre)}</Text>}
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: 170 },
  textos: { alignItems: 'flex-end', flexShrink: 1, minWidth: 0 },
  nombre: { fontFamily: sans, fontSize: 13, fontWeight: '700', color: C.ink, maxWidth: 120 },
  sub: { fontFamily: sans, fontSize: 11, color: C.muted, maxWidth: 120 },
  avatar: { width: 32, height: 32, borderRadius: 16, overflow: 'hidden', backgroundColor: 'rgba(164,72,64,0.12)', alignItems: 'center', justifyContent: 'center' },
  ini: { fontFamily: sans, fontSize: 12, fontWeight: '700', color: C.wine },
});
