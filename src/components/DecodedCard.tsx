import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { C, R } from '../lib/theme';
import { tap } from './ui';

export type DecodedItem = { key: string; label: string; src: 'VIN' | 'AI' };

/**
 * "X fields decoded" — the same summary card as the web portal (dealer-portal/app/dealer/inventory/ai/page.tsx).
 * Only the NAMES of the filled-in fields are shown, as compact chips with a VIN / AI source tag: the values
 * themselves are already in the form below, where they can be changed. No vehicle title / summary line above it.
 */
export function DecodedCard({ items, emptyCount, busy, onPressItem }: {
  items: DecodedItem[];
  emptyCount: number;
  /** AI is still reading the photos / video */
  busy?: boolean;
  onPressItem?: (key: string) => void;
}) {
  const n = items.length;
  const empty = emptyCount ? `${emptyCount} field${emptyCount === 1 ? '' : 's'} still empty.` : 'Every field has a value.';
  return (
    <View style={st.card}>
      <View style={st.head}>
        <View style={[st.num, n > 0 && st.numOk]}>{n > 0 ? <Check size={14} color="#FFFFFF" /> : <Text style={st.numText}>•</Text>}</View>
        <View style={{ flex: 1 }}>
          <Text style={st.title}>
            {n} field{n === 1 ? '' : 's'} decoded
            {busy ? ' · AI is still reading…' : ''}
          </Text>
          <Text style={st.sub}>
            {n ? 'Filled in for you from the official VIN record and by AI. Check them in the form below and change any value.' : 'Nothing filled in yet. Fill in the form below.'} {empty}
          </Text>
        </View>
        {busy ? <ActivityIndicator size="small" color="#6D28D9" /> : null}
      </View>
      {n > 0 ? (
        <View style={st.chips}>
          {items.map((it) => (
            <Pressable
              key={it.key}
              accessibilityRole="button"
              accessibilityLabel={`${it.label}, filled in from the ${it.src === 'AI' ? 'photos or video by AI' : 'official VIN record'}`}
              disabled={!onPressItem}
              onPress={() => {
                tap();
                onPressItem?.(it.key);
              }}
              style={({ pressed }) => [st.chip, pressed && { opacity: 0.7 }]}
            >
              <View style={[st.src, it.src === 'AI' ? st.srcAi : st.srcVin]}>
                <Text style={[st.srcText, { color: it.src === 'AI' ? '#5B3FD6' : '#1D4ED8' }]}>{it.src === 'AI' ? '✨ AI' : 'VIN'}</Text>
              </View>
              <Text style={st.chipText} numberOfLines={1}>
                {it.label}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: R.lg, borderWidth: 1, borderColor: C.line, padding: 14, marginBottom: 14 },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  num: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#E2E8F0', alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  numOk: { backgroundColor: C.ok },
  numText: { color: C.muted, fontWeight: '800' },
  title: { fontSize: 16, fontWeight: '800', color: C.ink },
  sub: { fontSize: 12.5, color: C.muted, lineHeight: 18, marginTop: 3 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: C.line, backgroundColor: '#F8FAFC', borderRadius: 999, paddingLeft: 4, paddingRight: 9, paddingVertical: 3, maxWidth: '100%' },
  chipText: { fontSize: 12.5, fontWeight: '700', color: C.ink, flexShrink: 1 },
  src: { borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1 },
  srcVin: { backgroundColor: '#DBEAFE' },
  srcAi: { backgroundColor: '#EDE9FE' },
  srcText: { fontSize: 10.5, fontWeight: '800' },
});
