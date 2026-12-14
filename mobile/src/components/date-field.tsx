import { Ionicons } from '@expo/vector-icons';
import { createElement, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text } from 'react-native';

import { C, PALIDO, sans } from '@/constants/theme';

import { CalendarioModal } from './calendario';
import { tapFeedback } from './ui';

const pad = (n: number) => String(n).padStart(2, '0');
/** Local date → "YYYY-MM-DD" (no time-zone shift). */
const toISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromISO = (v: string) => {
  const [y, m, d] = v.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/**
 * Date field that never asks the user to type a date: opens the house calendar
 * (glass card, Monday first, wine selection) on iOS and Android; native input on web.
 * Value is "YYYY-MM-DD".
 */
export function DateField({
  value,
  onChange,
  title,
  placeholder = 'Selecciona la fecha',
  minimumDate = new Date(1920, 0, 1),
  maximumDate = new Date(),
  defaultDate = new Date(1985, 0, 1),
  calendar = false,
  compact = false,
  onClear,
  rangeWith,
}: {
  value: string;
  onChange: (iso: string) => void;
  title: string;
  placeholder?: string;
  minimumDate?: Date;
  maximumDate?: Date;
  defaultDate?: Date;
  /** Chevron style only (the calendar is always a month grid). */
  calendar?: boolean;
  /** Short label ("11 dic 2026") for half-width fields. */
  compact?: boolean;
  /** Shows a clear button when there is a value (optional filters). */
  onClear?: () => void;
  /** Other end of a Desde/Hasta pair ("YYYY-MM-DD"): the calendar shades the range between both days. */
  rangeWith?: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Date>(value ? fromISO(value) : defaultDate);
  const label = value
    ? new Intl.DateTimeFormat('es', { day: 'numeric', month: compact ? 'short' : 'long', year: 'numeric' }).format(fromISO(value)).replace(/\./g, '')
    : '';

  if (Platform.OS === 'web') {
    // Browser date input (calendar popover); same YYYY-MM-DD value.
    return createElement('input', {
      type: 'date',
      value,
      min: toISO(minimumDate),
      max: toISO(maximumDate),
      onChange: (e: { target: { value: string } }) => onChange(e.target.value),
      style: { minHeight: 50, borderRadius: 13, border: '1px solid rgba(28,17,23,0.13)', background: '#fffaf9', padding: '0 14px', fontSize: 16, color: C.ink, fontFamily: 'inherit' },
    });
  }

  const openPicker = () => {
    tapFeedback();
    setDraft(value ? fromISO(value) : defaultDate);
    setOpen(true);
  };

  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={`${title}: ${label || placeholder}`} onPress={openPicker} style={d.field}>
        <Ionicons name="calendar-outline" size={18} color={C.wine} />
        <Text style={[d.value, !label && { color: PALIDO }]} numberOfLines={1}>{label || placeholder}</Text>
        {onClear && value
          ? <Pressable accessibilityRole="button" accessibilityLabel={`Borrar ${title.toLowerCase()}`} hitSlop={10} onPress={() => { tapFeedback(); onClear(); }}><Ionicons name="close-circle" size={18} color={C.muted} /></Pressable>
          : <Ionicons name={calendar ? 'chevron-down' : 'chevron-expand'} size={16} color={C.wine} />}
      </Pressable>
      <CalendarioModal visible={open} value={draft} title={title} minimumDate={minimumDate} maximumDate={maximumDate}
        otherEnd={rangeWith ? fromISO(rangeWith) : null}
        onCancel={() => setOpen(false)} onConfirm={(dt) => { onChange(toISO(dt)); setOpen(false); }} />
    </>
  );
}

const d = StyleSheet.create({
  field: { minHeight: 50, borderRadius: 13, borderWidth: 1, borderColor: 'rgba(28,17,23,0.13)', backgroundColor: '#fffaf9', flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14 },
  value: { flex: 1, fontFamily: sans, fontSize: 16, color: C.ink },
});
