import React, { useState } from 'react';
import {
  ActivityIndicator, FlatList, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
  type StyleProp, type TextInputProps, type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Check, ChevronDown, X } from 'lucide-react-native';
import { C, R, SHADOW } from '../lib/theme';
import { STATUS_LABEL } from '../lib/format';
import type { VehicleStatus } from '../lib/types';

export const tap = () => {
  void Haptics.selectionAsync().catch(() => undefined);
};
export const notify = (ok: boolean) => {
  void Haptics.notificationAsync(ok ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error).catch(() => undefined);
};

export function Screen({ children, scroll = true, refreshing, onRefresh, style }: {
  children: React.ReactNode; scroll?: boolean; refreshing?: boolean; onRefresh?: () => void; style?: StyleProp<ViewStyle>;
}) {
  if (!scroll) return <View style={[s.screen, style]}>{children}</View>;
  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={[s.screenPad, style]}
      keyboardShouldPersistTaps="handled"
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={C.primary} /> : undefined}
    >
      {children}
    </ScrollView>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function SectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <View style={s.sectionRow}>
      <Text style={s.section}>{children}</Text>
      {right}
    </View>
  );
}

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'facebook' | 'success';
export function Button({ title, onPress, variant = 'primary', loading, disabled, icon, style, small }: {
  title: string; onPress?: () => void; variant?: Variant; loading?: boolean; disabled?: boolean; icon?: React.ReactNode; style?: StyleProp<ViewStyle>; small?: boolean;
}) {
  const off = disabled || loading;
  const bg =
    variant === 'primary' ? C.primary : variant === 'danger' ? '#DC2626' : variant === 'facebook' ? C.fb : variant === 'success' ? C.green : variant === 'secondary' ? C.card : 'transparent';
  const fg = variant === 'secondary' ? C.text : variant === 'ghost' ? C.primary : '#FFFFFF';
  return (
    <Pressable
      accessibilityRole="button"
      disabled={off}
      onPress={() => {
        tap();
        onPress?.();
      }}
      style={({ pressed }) => [
        s.btn, small && s.btnSmall, { backgroundColor: bg }, variant === 'secondary' && s.btnBorder, off && { opacity: 0.5 }, pressed && { opacity: 0.8 }, style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon}
      <Text style={[s.btnText, small && { fontSize: 13 }, { color: fg }]} numberOfLines={1}>{title}</Text>
    </Pressable>
  );
}

export function Field({ label, error, hint, children, required, ai, dense, tag }: {
  label: string; error?: string; hint?: string; children: React.ReactNode; required?: boolean; ai?: boolean;
  /** compact label and spacing, for the 2-column form grid */
  dense?: boolean;
  /** small source tag on the right of the label (e.g. VIN / AI / You), instead of the "AI filled" tag */
  tag?: React.ReactNode;
}) {
  return (
    <View style={[s.field, dense && s.fieldDense, ai && (dense ? s.fieldAiDense : s.fieldAi)]}>
      <View style={[s.labelRow, dense && { gap: 4, flexWrap: 'wrap' }]}>
        <Text style={[s.label, dense && s.labelDense]}>
          {label}
          {required ? <Text style={{ color: C.bad }}> *</Text> : null}
        </Text>
        {tag ?? (ai ? (
          <View style={[s.aiTag, dense && s.aiTagDense]}>
            <Text style={s.aiTagText}>{dense ? '✦ AI' : '✦ AI filled'}</Text>
          </View>
        ) : null)}
      </View>
      {children}
      {error ? <Text style={[s.error, dense && { fontSize: 12 }]}>{error}</Text> : hint ? <Text style={[s.hint, dense && { fontSize: 12 }]}>{hint}</Text> : null}
    </View>
  );
}

/** 2 fields per row (each child is a <Cell>); <Cell full> spans the whole row. */
export function Grid({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.grid, style]}>{children}</View>;
}
export function Cell({ children, full }: { children: React.ReactNode; full?: boolean }) {
  return <View style={full ? s.cellFull : s.cell}>{children}</View>;
}

export function Input({ invalid, dense, style, ...p }: TextInputProps & { invalid?: boolean; dense?: boolean; ref?: React.Ref<React.ComponentRef<typeof TextInput>> }) {
  return <TextInput placeholderTextColor={C.faint} {...p} style={[s.input, dense && s.inputDense, p.multiline && s.inputMulti, invalid && { borderColor: C.bad }, style]} />;
}

/** Dropdown: opens a bottom sheet list. `allowEmpty` adds the "Select…" (blank) choice. */
export function Select({ value, options, onChange, placeholder = 'Select…', allowEmpty, invalid, title, dense }: {
  value: string; options: string[]; onChange: (v: string) => void; placeholder?: string; allowEmpty?: boolean; invalid?: boolean; title?: string; dense?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const list = value && !options.includes(value) ? [value, ...options] : options;
  const data = allowEmpty ? ['', ...list] : list;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          tap();
          setOpen(true);
        }}
        style={[s.input, dense && s.inputDense, s.selectRow, invalid && { borderColor: C.bad }]}
      >
        <Text style={[s.selectText, dense && { fontSize: 14 }, !value && { color: C.faint }]} numberOfLines={1}>{value || placeholder}</Text>
        <ChevronDown size={dense ? 16 : 18} color={C.muted} />
      </Pressable>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={s.backdrop} onPress={() => setOpen(false)} />
        <SafeAreaView edges={['bottom']} style={s.sheet}>
          <View style={s.sheetHead}>
            <Text style={s.sheetTitle}>{title || placeholder}</Text>
            <Pressable hitSlop={12} onPress={() => setOpen(false)}>
              <X size={22} color={C.muted} />
            </Pressable>
          </View>
          <FlatList
            data={data}
            keyExtractor={(x, i) => `${i}-${x}`}
            renderItem={({ item }) => (
              <Pressable
                style={s.option}
                onPress={() => {
                  tap();
                  onChange(item);
                  setOpen(false);
                }}
              >
                <Text style={[s.optionText, !item && { color: C.muted }]}>{item || placeholder}</Text>
                {item === value ? <Check size={18} color={C.primary} /> : null}
              </Pressable>
            )}
          />
        </SafeAreaView>
      </Modal>
    </>
  );
}

export function Chip({ label, active, onPress, count }: { label: string; active?: boolean; onPress?: () => void; count?: number }) {
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress?.();
      }}
      style={[s.chip, active && s.chipOn]}
    >
      <Text style={[s.chipText, active && { color: '#FFFFFF' }]}>{label}</Text>
      {count !== undefined ? <Text style={[s.chipCount, active && { color: '#DBEAFE' }]}>{count}</Text> : null}
    </Pressable>
  );
}

type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'muted' | 'violet';
/** [background, text, ring] — the web portal's Badge colors (emerald / amber / red / blue / slate / violet) */
const TONE: Record<Tone, [string, string, string]> = {
  ok: ['#ECFDF5', '#047857', 'rgba(5,150,105,0.25)'],
  warn: ['#FFFBEB', '#92400E', 'rgba(217,119,6,0.25)'],
  bad: ['#FEF2F2', '#B91C1C', 'rgba(220,38,38,0.25)'],
  info: ['#EFF6FF', '#1D4ED8', 'rgba(37,99,235,0.25)'],
  muted: ['#F1F5F9', '#334155', 'rgba(100,116,139,0.25)'],
  violet: ['#F5F3FF', '#6D28D9', 'rgba(124,58,237,0.25)'],
};
export function Badge({ label, tone = 'muted' }: { label: string; tone?: Tone }) {
  const [bg, fg, ring] = TONE[tone];
  return (
    <View style={[s.badge, { backgroundColor: bg, borderColor: ring }]}>
      <Text style={[s.badgeText, { color: fg }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}
export function StatusBadge({ status }: { status: VehicleStatus }) {
  // web: PUBLISHED green · DRAFT slate · SOLD violet
  return <Badge label={STATUS_LABEL[status] || status} tone={status === 'PUBLISHED' ? 'ok' : status === 'SOLD' ? 'violet' : 'muted'} />;
}

export function Loading({ label }: { label?: string }) {
  return (
    <View style={s.center}>
      <ActivityIndicator size="large" color={C.primary} />
      {label ? <Text style={[s.hint, { marginTop: 10 }]}>{label}</Text> : null}
    </View>
  );
}

export function ErrorView({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={s.center}>
      <Text style={s.errTitle}>Something went wrong</Text>
      <Text style={s.errText}>{message}</Text>
      {onRetry ? <Button title="Try again" variant="secondary" onPress={onRetry} style={{ marginTop: 14 }} /> : null}
    </View>
  );
}

export function Empty({ title, text }: { title: string; text?: string }) {
  return (
    <View style={[s.center, { paddingVertical: 40 }]}>
      <Text style={s.errTitle}>{title}</Text>
      {text ? <Text style={s.errText}>{text}</Text> : null}
    </View>
  );
}

export function Notice({ tone = 'info', children }: { tone?: Tone; children: React.ReactNode }) {
  const [bg, fg, ring] = TONE[tone];
  return (
    <View style={[s.notice, { backgroundColor: bg, borderColor: ring }]}>
      <Text style={{ color: fg, fontSize: 14, lineHeight: 20 }}>{children}</Text>
    </View>
  );
}

/** Page title like the web portal's PageHeader: big bold title, grey description, actions on the right. */
export function PageHeader({ title, desc, right }: { title: string; desc?: string; right?: React.ReactNode }) {
  return (
    <View style={s.pageHead}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.pageTitle}>{title}</Text>
        {desc ? <Text style={s.pageDesc}>{desc}</Text> : null}
      </View>
      {right ? <View style={s.pageRight}>{right}</View> : null}
    </View>
  );
}

/** A number tile like the web portal's Stat (uppercase label, big value, small line under it). */
export function Stat({ label, value, sub, icon, tone, onPress }: {
  label: string; value: string; sub?: string; icon?: React.ReactNode; tone?: 'ok' | 'warn' | 'bad'; onPress?: () => void;
}) {
  const color = tone === 'ok' ? C.ok : tone === 'warn' ? C.warn : tone === 'bad' ? C.bad : C.ink;
  return (
    <Pressable
      disabled={!onPress}
      onPress={() => {
        tap();
        onPress?.();
      }}
      style={({ pressed }) => [s.stat, pressed && { opacity: 0.85 }]}
    >
      <View style={s.statHead}>
        <Text style={s.statLabel} numberOfLines={1}>{label}</Text>
        {icon}
      </View>
      <Text style={[s.statValue, { color }, value.length > 7 && { fontSize: 18 }]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      {sub ? <Text style={s.statSub} numberOfLines={2}>{sub}</Text> : null}
    </Pressable>
  );
}

/** Card with a header row (title + actions) and a line under it, like the web Card with a title. */
export function TitledCard({ title, right, children, style, pad = true }: { title: string; right?: React.ReactNode; children: React.ReactNode; style?: StyleProp<ViewStyle>; pad?: boolean }) {
  return (
    <View style={[s.card, { padding: 0 }, style]}>
      <View style={s.cardHead}>
        <Text style={s.cardTitle}>{title}</Text>
        {right}
      </View>
      <View style={pad ? { padding: 16 } : undefined}>{children}</View>
    </View>
  );
}

/** Underlined tabs like the web portal's Tabs. */
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (id: T) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.tabs} contentContainerStyle={{ gap: 4 }}>
      {tabs.map((t) => {
        const on = t.id === value;
        return (
          <Pressable
            key={t.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => {
              tap();
              onChange(t.id);
            }}
            style={[s.tab, on && s.tabOn]}
          >
            <Text style={[s.tabText, on && { color: C.primary }]}>{t.label}</Text>
            {t.count !== undefined ? <Text style={[s.tabCount, on && { color: C.primary }]}>{t.count}</Text> : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** The web portal's status filter: a white box with segments, the chosen one blue (Inventory, Leads, Deals). */
export function Segmented<T extends string>({ options, value, onChange }: { options: { id: T; label: string; count?: number }[]; value: T; onChange: (id: T) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginBottom: 12 }}>
      <View style={s.seg}>
        {options.map((o) => {
          const on = o.id === value;
          return (
            <Pressable
              key={o.id || 'all'}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => {
                tap();
                onChange(o.id);
              }}
              style={[s.segBtn, on && s.segOn]}
            >
              <Text style={[s.segText, on && { color: '#FFFFFF' }]}>
                {o.label}
                {o.count !== undefined ? <Text style={{ color: on ? '#BFDBFE' : C.faint }}>{` ${o.count}`}</Text> : null}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

export const s = StyleSheet.create({
  seg: { flexDirection: 'row', backgroundColor: '#FFFFFF', borderRadius: R.sm, padding: 4, borderWidth: 1, borderColor: '#E2E8F0' },
  segBtn: { borderRadius: 6, paddingHorizontal: 12, paddingVertical: 7 },
  segOn: { backgroundColor: C.primary },
  segText: { fontSize: 13, fontWeight: '600', color: '#475569' },
  screen: { flex: 1, backgroundColor: C.bg },
  screenPad: { padding: 16, paddingBottom: 40 },
  // web Card: rounded-2xl, border slate-200, white, shadow-sm
  card: { backgroundColor: C.card, borderRadius: R.lg, padding: 16, borderWidth: 1, borderColor: C.line, marginBottom: 14, ...SHADOW },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 16, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: C.lineSoft },
  cardTitle: { fontSize: 14, fontWeight: '700', color: C.ink, flexShrink: 1 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, marginTop: 2 },
  section: { fontSize: 15, fontWeight: '700', color: C.ink },
  // web Button: rounded-lg, font-semibold
  btn: { minHeight: 46, borderRadius: R.sm, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  btnSmall: { minHeight: 36, paddingHorizontal: 12 },
  btnBorder: { borderWidth: 1, borderColor: C.lineStrong },
  btnText: { fontSize: 15, fontWeight: '600' },
  field: { marginBottom: 14 },
  fieldDense: { marginBottom: 12 },
  // web Field label: text-xs, semibold, uppercase, tracking-wide, slate-500
  label: { fontSize: 12, fontWeight: '600', color: C.muted, marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.5 },
  // Add-vehicle form labels (aqStyles .lbl): 13px semibold slate-800, not uppercase
  labelDense: { fontSize: 13, fontWeight: '600', color: '#1E293B', marginBottom: 6, flexShrink: 1, textTransform: 'none', letterSpacing: 0 },
  labelRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  fieldAi: { backgroundColor: '#FBFAFF', borderRadius: R.sm, padding: 8, marginHorizontal: -8 },
  fieldAiDense: { backgroundColor: '#FBFAFF', borderRadius: R.sm, padding: 4, marginHorizontal: -4 },
  aiTag: { backgroundColor: '#F1EDFF', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, marginBottom: 6 },
  aiTagDense: { paddingHorizontal: 6, paddingVertical: 1, marginBottom: 4 },
  aiTagText: { fontSize: 11, fontWeight: '700', color: '#5B3FD6' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5 },
  cell: { width: '50%', paddingHorizontal: 5 },
  cellFull: { width: '100%', paddingHorizontal: 5 },
  // web input: rounded-lg, border slate-300, white, shadow-sm
  input: { minHeight: 46, borderWidth: 1, borderColor: C.lineStrong, borderRadius: R.sm, backgroundColor: '#FFFFFF', paddingHorizontal: 12, fontSize: 16, color: C.ink },
  inputDense: { minHeight: 42, paddingHorizontal: 10, fontSize: 15 },
  inputMulti: { minHeight: 110, paddingTop: 10, textAlignVertical: 'top' },
  selectRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  selectText: { fontSize: 16, color: C.ink, flex: 1 },
  error: { color: '#DC2626', fontSize: 12, marginTop: 5 },
  hint: { color: C.muted, fontSize: 12, marginTop: 5, lineHeight: 17 },
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.4)' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 16, borderTopRightRadius: 16, maxHeight: '70%' },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderBottomColor: C.line },
  sheetTitle: { fontSize: 16, fontWeight: '700', color: C.ink },
  option: { minHeight: 50, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  optionText: { fontSize: 16, color: C.ink },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12, borderRadius: R.sm, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: C.lineStrong, marginRight: 8 },
  chipOn: { backgroundColor: C.primary, borderColor: C.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: C.text },
  chipCount: { fontSize: 12, fontWeight: '700', color: C.muted },
  // web Badge: rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1
  badge: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, borderWidth: 1 },
  badgeText: { fontSize: 11, fontWeight: '600' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  errTitle: { fontSize: 14, fontWeight: '700', color: '#1E293B', textAlign: 'center' },
  errText: { fontSize: 14, color: C.muted, textAlign: 'center', marginTop: 4, lineHeight: 20 },
  notice: { borderRadius: R.md, padding: 12, marginBottom: 14, borderWidth: 1 },
  pageHead: { flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12, marginBottom: 18 },
  pageTitle: { fontSize: 24, fontWeight: '800', color: C.ink, letterSpacing: -0.4 },
  pageDesc: { fontSize: 14, color: C.muted, marginTop: 4, lineHeight: 20 },
  pageRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stat: { flex: 1, backgroundColor: C.card, borderRadius: R.lg, borderWidth: 1, borderColor: C.line, padding: 14, minHeight: 96, ...SHADOW },
  statHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  statLabel: { flex: 1, fontSize: 11, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  statValue: { fontSize: 24, fontWeight: '800', marginTop: 8 },
  statSub: { fontSize: 12, color: C.muted, marginTop: 3 },
  tabs: { flexGrow: 0, borderBottomWidth: 1, borderBottomColor: '#E2E8F0', marginBottom: 14 },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 2, borderBottomColor: 'transparent', marginBottom: -1 },
  tabOn: { borderBottomColor: C.primary },
  tabText: { fontSize: 14, fontWeight: '600', color: C.muted },
  tabCount: { fontSize: 12, fontWeight: '700', color: C.faint },
});
