import React, { useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, FileSignature, Plus, Search } from 'lucide-react-native';
import { api } from '../../src/lib/api';
import { day, usd } from '../../src/lib/format';
import { C, R } from '../../src/lib/theme';
import type { Deal, DealStatus } from '../../src/lib/types';
import { Badge, Button, Chip, Empty, ErrorView, Loading, tap } from '../../src/components/ui';

/** Deals / Bill of Sale: every vehicle sale with its forms (portal: /dealer/deals). */
export default function Deals() {
  const router = useRouter();
  const [status, setStatus] = useState<'' | DealStatus>('');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  // GET /dealer/deals?status=&search= → Deal[]
  const list = useQuery({ queryKey: ['deals', status, search], queryFn: () => api<Deal[]>(`/dealer/deals?status=${status}&search=${encodeURIComponent(search)}`) });

  const header = (
    <View>
      <Text style={st.h}>Deals / Bill of Sale</Text>
      <Text style={st.sub}>Sell a vehicle and open the bill of sale, odometer statement, Buyers Guide and VA VSA 17A.</Text>
      <Button title="Sell car" icon={<Plus size={20} color="#FFFFFF" />} onPress={() => router.push('/deals/new')} />
      <View style={st.search}>
        <Search size={18} color={C.muted} />
        <TextInput
          value={q}
          onChangeText={setQ}
          onSubmitEditing={() => setSearch(q.trim())}
          onBlur={() => setSearch(q.trim())}
          placeholder="Deal no., buyer or phone"
          placeholderTextColor={C.faint}
          returnKeyType="search"
          style={st.searchInput}
          autoCorrect={false}
        />
      </View>
      <View style={st.chips}>
        {([
          ['', 'All'],
          ['DRAFT', 'Drafts'],
          ['COMPLETED', 'Completed'],
        ] as ['' | DealStatus, string][]).map(([k, l]) => (
          <Chip key={k || 'all'} label={l} active={status === k} onPress={() => setStatus(k)} />
        ))}
      </View>
    </View>
  );

  if (list.isLoading && !list.data) return <Loading label="Loading deals…" />;
  if (list.error && !list.data) return <ErrorView message={(list.error as Error).message} onRetry={() => void list.refetch()} />;

  return (
    <>
      <Stack.Screen options={{ title: 'Deals' }} />
      <FlatList
        style={{ flex: 1, backgroundColor: C.bg }}
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        data={list.data || []}
        keyExtractor={(d) => d.id}
        ListHeaderComponent={header}
        ListEmptyComponent={
          <View style={{ alignItems: 'center' }}>
            <FileSignature size={32} color={C.faint} style={{ marginTop: 24 }} />
            <Empty title={search || status ? 'No deals found' : 'No deals yet'} text="Open a vehicle in Inventory and tap “Sell car”, or start here." />
          </View>
        }
        refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} tintColor={C.primary} />}
        renderItem={({ item: d }) => {
          const v = d.vehicleSnapshot || {};
          return (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                tap();
                router.push({ pathname: '/deals/[id]', params: { id: d.id } });
              }}
              style={({ pressed }) => [st.row, pressed && { opacity: 0.85 }]}
            >
              <View style={{ flex: 1, gap: 3 }}>
                <View style={st.top}>
                  <Text style={st.no}>{d.dealNumber}</Text>
                  <Text style={st.when}>{day(d.saleDate)}</Text>
                </View>
                <Text style={st.name} numberOfLines={1}>{d.buyerFullName || '—'}</Text>
                <Text style={st.car} numberOfLines={1}>{[v.year, v.make, v.model].filter(Boolean).join(' ') || '—'}</Text>
                <View style={st.bottom}>
                  <Badge label={d.status === 'COMPLETED' ? 'Completed' : 'Draft'} tone={d.status === 'COMPLETED' ? 'ok' : 'warn'} />
                  <Text style={st.total}>{usd(d.totalPrice)}</Text>
                </View>
              </View>
              <ChevronRight size={18} color={C.faint} />
            </Pressable>
          );
        }}
      />
    </>
  );
}

const st = StyleSheet.create({
  h: { fontSize: 20, fontWeight: '800', color: C.ink },
  sub: { fontSize: 13, color: C.muted, marginTop: 4, marginBottom: 12, lineHeight: 19 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: R.md, paddingHorizontal: 12, height: 48, marginTop: 12 },
  searchInput: { flex: 1, fontSize: 16, color: C.ink, paddingVertical: 0 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.card, borderRadius: R.lg, borderWidth: 1, borderColor: C.line, padding: 14, marginBottom: 10 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  no: { fontSize: 13, fontWeight: '800', color: C.primary, fontVariant: ['tabular-nums'] },
  when: { fontSize: 12, color: C.muted },
  name: { fontSize: 16, fontWeight: '700', color: C.ink },
  car: { fontSize: 13, color: C.text },
  bottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  total: { fontSize: 15, fontWeight: '800', color: C.ink, fontVariant: ['tabular-nums'] },
});
