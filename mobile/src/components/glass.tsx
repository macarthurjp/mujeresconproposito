// Sistema de materiales de MCP930 (inspirado en Apple Liquid Glass, con identidad propia).
//
// Cadena de implementación, de mejor a peor (se decide en tiempo de ejecución y es honesta sobre lo que se usa):
//   1. iOS 26+ con el API disponible → Liquid Glass NATIVO de Apple (expo-glass-effect · UIGlassEffect).
//   2. iOS anterior → desenfoque del sistema (expo-blur · UIVisualEffectView) + velo de color: glassmorphism, NO Liquid Glass.
//   3. Android → superficie opaca/casi opaca con borde fino (el desenfoque real exige envolver el contenido; no se fuerza).
//   4. «Reducir transparencia» activado (iOS) → siempre superficie sólida. La accesibilidad tiene prioridad.
// Un único componente (<Material>) para todas las pantallas: nada de efectos ad hoc por pantalla.
import { BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useEffect, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { tapFeedback } from '@/components/ui';
import { a11yPrefs, useA11yPrefs } from '@/lib/a11y-prefs';

export type MaterialVariant = 'light' | 'regular' | 'contrast' | 'floating' | 'accent' | 'solid' | 'elevated';

const SALMON_TINT = 'rgba(217,149,136,0.30)';
/** Velo y borde por variante (lo que da identidad sobre el vidrio). */
const SPEC: Record<MaterialVariant, { glass: 'clear' | 'regular'; tint?: string; blur: number; veil: string; solid: string; border: string; shadow?: string }> = {
  light:    { glass: 'clear',   blur: 30, veil: 'rgba(255,255,255,0.28)', solid: '#FFFFFF', border: 'rgba(255,255,255,0.55)' },
  regular:  { glass: 'regular', blur: 50, veil: 'rgba(248,245,242,0.42)', solid: '#FBF9F7', border: 'rgba(255,255,255,0.60)' },
  contrast: { glass: 'regular', tint: 'rgba(255,255,255,0.55)', blur: 70, veil: 'rgba(255,255,255,0.78)', solid: '#FFFFFF', border: 'rgba(41,37,36,0.10)' },
  floating: { glass: 'regular', blur: 55, veil: 'rgba(250,247,245,0.45)', solid: '#FBF9F7', border: 'rgba(255,255,255,0.62)', shadow: '0 10px 30px rgba(41,37,36,0.14)' },
  accent:   { glass: 'regular', tint: SALMON_TINT, blur: 50, veil: 'rgba(217,149,136,0.30)', solid: '#F6E7E3', border: 'rgba(255,255,255,0.55)' },
  solid:    { glass: 'regular', blur: 0, veil: '#FFFFFF', solid: '#FFFFFF', border: 'rgba(41,37,36,0.08)' },
  elevated: { glass: 'regular', blur: 0, veil: '#FFFFFF', solid: '#FFFFFF', border: 'rgba(41,37,36,0.06)', shadow: '0 1px 2px rgba(41,37,36,0.05), 0 8px 24px rgba(41,37,36,0.07)' },
};


export const useReduceMotion = () => useA11yPrefs().reduceMotion;

/** Qué material se usa realmente en este dispositivo (para documentar evidencias sin exagerar). */
export function materialBackend(): 'liquid-glass-nativo' | 'desenfoque-sistema' | 'opaco' {
  if (Platform.OS === 'ios' && !a11yPrefs().reduceTransparency) return liquidGlass ? 'liquid-glass-nativo' : 'desenfoque-sistema';
  return 'opaco';
}
const liquidGlass = Platform.OS === 'ios' && (() => { try { return isLiquidGlassAvailable(); } catch { return false; } })();

/** Fondo de material para cualquier superficie (absoluto, detrás del contenido). */
export function MaterialFill({ variant = 'regular', radius = 0, interactive }: { variant?: MaterialVariant; radius?: number; interactive?: boolean }) {
  const { reduceTransparency: rt } = useA11yPrefs();
  const sp = SPEC[variant];
  const base = [StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' as const }];
  if (variant === 'solid' || variant === 'elevated' || Platform.OS !== 'ios' || rt) {
    return <View pointerEvents="none" style={[...base, { backgroundColor: sp.solid, borderWidth: StyleSheet.hairlineWidth, borderColor: Platform.OS === 'ios' && !rt ? sp.border : 'rgba(41,37,36,0.10)' }]} />;
  }
  if (liquidGlass) {
    return <GlassView pointerEvents="none" glassEffectStyle={sp.glass} tintColor={sp.tint} isInteractive={interactive} colorScheme="light" style={base} />;
  }
  return (
    <View pointerEvents="none" style={base}>
      <BlurView tint="light" intensity={sp.blur} style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: sp.veil, borderRadius: radius, borderWidth: StyleSheet.hairlineWidth, borderColor: sp.border }]} />
    </View>
  );
}

/** Superficie con material. Úsese con moderación: barras flotantes, controles sobre fotos, resúmenes destacados. */
export function Material({ variant = 'regular', radius = 22, style, children, interactive }: { variant?: MaterialVariant; radius?: number; style?: StyleProp<ViewStyle>; children?: ReactNode; interactive?: boolean }) {
  const sp = SPEC[variant];
  return (
    <View style={[{ borderRadius: radius }, sp.shadow ? { boxShadow: sp.shadow } : null, style]}>
      <MaterialFill variant={variant} radius={radius} interactive={interactive} />
      {children}
    </View>
  );
}

/** Pulsable con respuesta física discreta (escala con muelle corto; sin animación si se reduce el movimiento). */
export function PressScale({ children, onPress, style, scale = 0.96, accessibilityLabel, accessibilityRole = 'button', disabled, hitSlop }: {
  children: ReactNode; onPress?: () => void; style?: StyleProp<ViewStyle>; scale?: number; accessibilityLabel?: string; accessibilityRole?: 'button' | 'tab' | 'link'; disabled?: boolean; hitSlop?: number;
}) {
  const { reduceMotion: rm } = useA11yPrefs();
  const k = useSharedValue(1);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: k.value }] }));
  return (
    <Pressable accessibilityRole={accessibilityRole} accessibilityLabel={accessibilityLabel} accessibilityState={{ disabled: !!disabled }} disabled={disabled} hitSlop={hitSlop}
      onPressIn={() => { if (!rm) k.set(withSpring(scale, { damping: 18, stiffness: 420 })); }}
      onPressOut={() => { k.set(rm ? 1 : withSpring(1, { damping: 14, stiffness: 320 })); }}
      onPress={() => { tapFeedback(); onPress?.(); }}>
      <Animated.View style={[style, anim, disabled && { opacity: 0.45 }]}>{children}</Animated.View>
    </Pressable>
  );
}

/** Botón circular de vidrio (sobre fotos, barras flotantes). */
export function GlassIconButton({ children, onPress, size = 40, accessibilityLabel, variant = 'regular' }: { children: ReactNode; onPress: () => void; size?: number; accessibilityLabel: string; variant?: MaterialVariant }) {
  return (
    <PressScale onPress={onPress} accessibilityLabel={accessibilityLabel} style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }}>
      <MaterialFill variant={variant} radius={size / 2} interactive />
      {children}
    </PressScale>
  );
}

/** Aparición suave (fade + desplazamiento corto); inmediata si se reduce el movimiento. */
export function FadeIn({ children, delay = 0, style }: { children: ReactNode; delay?: number; style?: StyleProp<ViewStyle> }) {
  const { reduceMotion: rm } = useA11yPrefs();
  const v = useSharedValue(rm ? 1 : 0);
  useEffect(() => { if (!rm) v.set(withTiming(1, { duration: 260 + delay })); }, [rm, delay, v]);
  const anim = useAnimatedStyle(() => ({ opacity: v.value, transform: [{ translateY: (1 - v.value) * 8 }] }));
  return <Animated.View style={[style, anim]}>{children}</Animated.View>;
}
