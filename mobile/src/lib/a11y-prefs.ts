// Preferencias de accesibilidad del sistema compartidas por toda la app (Reducir movimiento / Reducir transparencia).
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

const state = { reduceMotion: false, reduceTransparency: false };
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
void AccessibilityInfo.isReduceMotionEnabled().then((v) => { state.reduceMotion = v; emit(); });
AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => { state.reduceMotion = v; emit(); });
if (Platform.OS === 'ios') {
  void AccessibilityInfo.isReduceTransparencyEnabled().then((v) => { state.reduceTransparency = v; emit(); });
  AccessibilityInfo.addEventListener('reduceTransparencyChanged', (v) => { state.reduceTransparency = v; emit(); });
}
export const a11yPrefs = () => state;
export function useA11yPrefs() {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((n) => n + 1); subs.add(f); return () => { subs.delete(f); }; }, []);
  return state;
}
