import React, { useState } from 'react';
import { Alert, FlatList, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react-native';
import { api, mediaUrl } from '../../src/lib/api';
import { money, vehicleName } from '../../src/lib/format';
import { C, R } from '../../src/lib/theme';
import type { Deal, DealPrefill, VehicleList } from '../../src/lib/types';
import { DealForm, dealBody, dealDraftFrom, type DealDraft } from '../../src/components/DealForm';
import { Empty, ErrorView, Loading, notify, tap } from '../../src/components/ui';

/** "Sell car": choose the vehicle (or come from a vehicle's page), then the buyer and the price. */
export default function NewDeal() {
  const { vehicleId } = useLocalSearchParams<{ vehicleId?: string }>();
  const [picked, setPicked] = useState(vehicleId || '');
  const router = useRouter();
  const qc = useQueryClient();

  // vehicles for sale to choose from (GET /dealer/vehicles?status=PUBLISHED)
  const vehicles = useQuery({
    queryKey: ['vehicles', 'sell'],
    queryFn: () => api<VehicleList>('/dealer/vehicles?status=PUBLISHED&sort=newest&page=1&pageSize=200'),
    enabled: !picked,
  });
  // GET /dealer/deals/new?vehicleId= → the deal pre-filled from the vehicle and the dealership's deal defaults
  const pre = useQuery({
    queryKey: ['deal-new', picked],
    queryFn: () => api<DealPrefill>(`/dealer/deals/new?vehicleId=${encodeURIComponent(picked)}`),
    enabled: !!picked,
    staleTime: 0,
  });

  // POST /dealer/deals
  const save = useMutation({
    mutationFn: (d: DealDraft) => api<Deal>('/dealer/deals', { method: 'POST', body: { ...dealBody(d), vehicleId: picked } }),
    onSuccess: (deal) => {
      notify(true);
      void qc.invalidateQueries({ queryKey: ['deals'] });
      router.replace({ pathname: '/deals/[id]', params: { id: deal.id } });
    },
    onError: (e) => {
      notify(false);
      Alert.alert('Could not save the deal', (e as Error).message);
    },
  });

  if (!picked) {
    if (vehicles.isLoading) return <Loading label="Loading your vehicles…" />;
    if (vehicles.error) return <ErrorView message={(vehicles.error as Error).message} onRetry={() => void vehicles.refetch()} />;
    return (
      <>
        <Stack.Screen options={{ title: 'Sell car' }} />
        <FlatList
          style={{ flex: 1, backgroundColor: C.bg }}
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          data={vehicles.data?.items || []}
          keyExtractor={(v) => v.id}
          ListHeaderComponent={<Text style={st.h}>Which vehicle are you selling?</Text>}
          ListEmptyComponent={<Empty title="No vehicles for sale" text="Add a vehicle first, then sell it here." />}
          renderItem={({ item: v }) => (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                tap();
                setPicked(v.id);
              }}
              style={({ pressed }) => [st.row, pressed && { opacity: 0.85 }]}
            >
              {v.images?.[0] ? <Image source={{ uri: mediaUrl(v.images[0]) }} style={st.img} /> : <View style={[st.img, { backgroundColor: '#E2E8F0' }]} />}
              <View style={{ flex: 1 }}>
                <Text style={st.name} numberOfLines={1}>{vehicleName(v) || 'Untitled vehicle'}</Text>
                <Text style={st.meta} numberOfLines={1}>
                  {money(v.price)}
                  {v.stockNumber ? ` · Stock # ${v.stockNumber}` : ''}
                </Text>
              </View>
              <ChevronRight size={18} color={C.faint} />
            </Pressable>
          )}
        />
      </>
    );
  }
  if (pre.isLoading) return <Loading />;
  if (pre.error || !pre.data) return <ErrorView message={(pre.error as Error)?.message || 'Could not start the deal'} onRetry={() => void pre.refetch()} />;
  const snap = pre.data.deal.vehicleSnapshot || {};
  const label = [snap.year, snap.make, snap.model, snap.trim].filter(Boolean).join(' ') + (snap.vin ? ` · VIN ${snap.vin}` : '');
  return (
    <>
      <Stack.Screen options={{ title: 'Sell car' }} />
      <DealForm initial={dealDraftFrom(pre.data.deal)} vehicleLabel={label} submitLabel="Save deal" saving={save.isPending} onSubmit={(d) => save.mutate(d)} />
    </>
  );
}

const st = StyleSheet.create({
  h: { fontSize: 18, fontWeight: '800', color: C.ink, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderRadius: R.lg, borderWidth: 1, borderColor: C.line, padding: 10, marginBottom: 10 },
  img: { width: 72, height: 54, borderRadius: 8 },
  name: { fontSize: 15, fontWeight: '700', color: C.ink },
  meta: { fontSize: 13, color: C.muted, marginTop: 2 },
});
