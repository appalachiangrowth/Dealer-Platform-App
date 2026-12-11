import React, { useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, FileText, Pencil, Phone, Trash2 } from 'lucide-react-native';
import { api } from '../../src/lib/api';
import { FORMS, PAYMENT_LABEL, openDealPdf } from '../../src/lib/deals';
import { day, usd } from '../../src/lib/format';
import { C } from '../../src/lib/theme';
import type { Deal } from '../../src/lib/types';
import { DealForm, dealBody, dealDraftFrom, type DealDraft } from '../../src/components/DealForm';
import { Badge, Button, Card, ErrorView, Loading, Screen, SectionTitle, notify } from '../../src/components/ui';

/** One deal: summary, the forms (PDF), edit, complete (and mark the vehicle sold), delete. */
export default function DealScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [opening, setOpening] = useState('');

  // GET /dealer/deals/:id
  const q = useQuery({ queryKey: ['deal', id], queryFn: () => api<Deal>(`/dealer/deals/${id}`), staleTime: 0 });
  const deal = q.data;
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['deal', id] });
    void qc.invalidateQueries({ queryKey: ['deals'] });
  };

  // PATCH /dealer/deals/:id
  const save = useMutation({
    mutationFn: (d: DealDraft) => api<Deal>(`/dealer/deals/${id}`, { method: 'PATCH', body: dealBody(d) }),
    onSuccess: () => {
      notify(true);
      setEditing(false);
      refresh();
    },
    onError: (e) => {
      notify(false);
      Alert.alert('Could not save the deal', (e as Error).message);
    },
  });

  // POST /dealer/deals/:id/complete { markSold }
  const complete = useMutation({
    mutationFn: (markSold: boolean) => api<Deal & { vehicleMarkedSold?: boolean }>(`/dealer/deals/${id}/complete`, { method: 'POST', body: { markSold } }),
    onSuccess: (r) => {
      notify(true);
      refresh();
      void qc.invalidateQueries({ queryKey: ['vehicles'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      Alert.alert('Deal completed', r.vehicleMarkedSold ? 'The vehicle is now marked as Sold.' : 'Open the forms below to print or share them.');
    },
    onError: (e) => {
      notify(false);
      Alert.alert('Could not complete the deal', (e as Error).message);
    },
  });

  const askComplete = () =>
    Alert.alert('Complete this deal?', deal?.vehicleId ? 'Also mark the vehicle as Sold (removed from your website and feeds)?' : undefined, [
      { text: 'Cancel', style: 'cancel' },
      ...(deal?.vehicleId ? [{ text: 'Complete only', onPress: () => complete.mutate(false) }] : []),
      { text: deal?.vehicleId ? 'Complete & mark Sold' : 'Complete', onPress: () => complete.mutate(!!deal?.vehicleId) },
    ]);

  const remove = () =>
    Alert.alert('Delete this deal?', 'The deal and its forms are removed for good.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api(`/dealer/deals/${id}`, { method: 'DELETE' });
            notify(true);
            void qc.invalidateQueries({ queryKey: ['deals'] });
            router.back();
          } catch (e) {
            notify(false);
            Alert.alert('Could not delete', (e as Error).message);
          }
        },
      },
    ]);

  const open = async (kind: string) => {
    if (!deal) return;
    setOpening(kind);
    try {
      await openDealPdf(deal.id, kind, deal.dealNumber);
    } catch (e) {
      Alert.alert('Could not open the form', (e as Error).message);
    } finally {
      setOpening('');
    }
  };

  if (q.isLoading) return <Loading />;
  if (q.error || !deal) return <ErrorView message={(q.error as Error)?.message || 'Deal not found'} onRetry={() => void q.refetch()} />;
  const v = deal.vehicleSnapshot || {};
  const car = [v.year, v.make, v.model, v.trim].filter(Boolean).join(' ');

  if (editing)
    return (
      <>
        <Stack.Screen options={{ title: `Edit ${deal.dealNumber}` }} />
        <DealForm initial={dealDraftFrom(deal as unknown as Record<string, unknown>)} vehicleLabel={car} submitLabel="Save changes" saving={save.isPending} onSubmit={(d) => save.mutate(d)} />
      </>
    );

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
      <Stack.Screen options={{ title: deal.dealNumber }} />
      <Card>
        <View style={st.head}>
          <Text style={st.no}>{deal.dealNumber}</Text>
          <Badge label={deal.status === 'COMPLETED' ? 'Completed' : 'Draft'} tone={deal.status === 'COMPLETED' ? 'ok' : 'warn'} />
        </View>
        <Text style={st.buyer}>{deal.buyerFullName || 'No buyer yet'}</Text>
        {deal.buyerPhone ? (
          <Pressable style={st.call} onPress={() => void Linking.openURL(`tel:${deal.buyerPhone.replace(/[^0-9+]/g, '')}`)} accessibilityRole="link">
            <Phone size={15} color={C.primary} />
            <Text style={st.callText}>{deal.buyerPhone}</Text>
          </Pressable>
        ) : null}
        <Text style={st.meta}>
          {car || 'No vehicle'}
          {v.vin ? ` · VIN ${v.vin}` : ''}
        </Text>
        <Text style={st.meta}>Sale date: {day(deal.saleDate)} · {PAYMENT_LABEL[deal.paymentMethod] || deal.paymentMethod}</Text>
        <View style={st.sums}>
          <Row label="Sale price" value={usd(deal.salePrice)} />
          {deal.docFee ? <Row label="Doc fee" value={usd(deal.docFee)} /> : null}
          {deal.titleRegFee ? <Row label="Title & registration fees" value={usd(deal.titleRegFee)} /> : null}
          {deal.tradeInAllowance ? <Row label="Trade-in allowance" value={`−${usd(deal.tradeInAllowance)}`} /> : null}
          <Row label="Sales tax" value={usd(deal.salesTaxAmount)} />
          <Row label="Total" value={usd(deal.totalPrice)} bold />
          {deal.downPayment ? <Row label="Down payment" value={`−${usd(deal.downPayment)}`} /> : null}
          <Row label="Balance due" value={usd(deal.balanceDue)} bold />
        </View>
      </Card>

      <Card>
        <SectionTitle>Forms</SectionTitle>
        {FORMS.map((f) => (
          <Button key={f.kind} title={f.title} variant="secondary" icon={<FileText size={18} color={C.ink} />} onPress={() => void open(f.kind)} loading={opening === f.kind} style={{ marginBottom: 8 }} />
        ))}
        <Text style={st.meta}>Opens in your phone’s PDF viewer, where you can print or share it.</Text>
      </Card>

      {deal.status !== 'COMPLETED' ? <Button title="Complete deal" icon={<CheckCircle2 size={20} color="#FFFFFF" />} onPress={askComplete} loading={complete.isPending} style={{ marginBottom: 10 }} /> : null}
      <Button title="Edit details" variant="secondary" icon={<Pencil size={18} color={C.ink} />} onPress={() => setEditing(true)} style={{ marginBottom: 10 }} />
      <Button title="Delete deal" variant="ghost" icon={<Trash2 size={18} color={C.bad} />} onPress={remove} />
    </Screen>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={st.row}>
      <Text style={[st.rowLabel, bold && { fontWeight: '800', color: C.ink }]}>{label}</Text>
      <Text style={[st.rowValue, bold && { fontWeight: '800' }]}>{value}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  no: { fontSize: 14, fontWeight: '800', color: C.primary },
  buyer: { fontSize: 19, fontWeight: '800', color: C.ink },
  call: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4, minHeight: 30 },
  callText: { fontSize: 15, fontWeight: '600', color: C.primary },
  meta: { fontSize: 13, color: C.muted, marginTop: 4 },
  sums: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line, paddingTop: 10, marginTop: 12, gap: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  rowLabel: { fontSize: 14, color: C.text },
  rowValue: { fontSize: 14, color: C.ink, fontVariant: ['tabular-nums'] },
});
