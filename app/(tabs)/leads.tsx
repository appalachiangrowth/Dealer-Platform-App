import React, { useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, ChevronRight, Search, Send } from 'lucide-react-native';
import { api } from '../../src/lib/api';
import { LEAD_STATUS, ago, vehicleName } from '../../src/lib/format';
import { C, R } from '../../src/lib/theme';
import type { Lead, LeadList, LeadStatus } from '../../src/lib/types';
import { Badge, Button, Chip, Empty, ErrorView, Field, Input, Loading, notify, tap } from '../../src/components/ui';

/** "Hot lead" / "Warm" … from the visitor's website activity (portal: IntentBadges) */
function Intent({ a }: { a: Lead['activity'] }) {
  if (!a) return null;
  const out: React.ReactNode[] = [];
  if (a.intentScore === 'HOT') out.push(<Badge key="hot" label="Hot lead" tone="bad" />);
  if (a.isRepeatVisitor) out.push(<Badge key="rep" label="Repeat visitor" tone="info" />);
  if (a.vehiclesViewed > 0 && out.length < 2) out.push(<Badge key="veh" label={`Viewed ${a.vehiclesViewed} car${a.vehiclesViewed === 1 ? '' : 's'}`} />);
  return out.length ? <View style={st.badges}>{out}</View> : null;
}

/** where inquiries are emailed (GET / PUT /dealer/leads/email, POST /dealer/leads/email/test) */
function LeadEmail() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['lead-email'], queryFn: () => api<{ leadTo: string; fallback: string }>('/dealer/leads/email'), retry: false });
  const [v, setV] = useState('');
  useEffect(() => {
    if (q.data) setV(q.data.leadTo);
  }, [q.data]);
  const save = useMutation({
    mutationFn: () => api<{ leadTo: string; fallback: string }>('/dealer/leads/email', { method: 'PUT', body: { leadTo: v.trim() } }),
    onSuccess: (r) => {
      notify(true);
      qc.setQueryData(['lead-email'], r);
    },
    onError: (e) => {
      notify(false);
      Alert.alert('Not saved', (e as Error).message);
    },
  });
  const test = useMutation({
    mutationFn: () => api<{ ok: boolean; to: string }>('/dealer/leads/email/test', { method: 'POST' }),
    onSuccess: (r) => {
      notify(true);
      Alert.alert('Test email sent', `Sent to ${r.to}.`);
    },
    onError: (e) => {
      notify(false);
      Alert.alert('The test email could not be sent', (e as Error).message);
    },
  });
  if (!q.data) return null;
  return (
    <View style={st.emailCard}>
      <Field dense label="Inquiries are emailed to" hint={!q.data.leadTo && q.data.fallback ? `Empty: your public email ${q.data.fallback} is used.` : undefined}>
        <Input dense value={v} onChangeText={setV} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} placeholder="sales@yourdealership.com" />
      </Field>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button title="Save" small onPress={() => save.mutate()} loading={save.isPending} disabled={v.trim() === q.data.leadTo} style={{ flex: 1 }} />
        <Button title="Send test email" small variant="secondary" icon={<Send size={16} color="#0F172A" />} onPress={() => test.mutate()} loading={test.isPending} style={{ flex: 1.4 }} />
      </View>
    </View>
  );
}

/** Leads & Inquiries — every message from the website's contact, vehicle, financing and trade-in forms. */
export default function Leads() {
  const router = useRouter();
  const [status, setStatus] = useState<'' | LeadStatus>('');
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  // GET /dealer/leads?status=&q=&page=1&pageSize=100 → { items, total, unread }
  const list = useQuery({
    queryKey: ['leads', status, term],
    queryFn: () => api<LeadList>(`/dealer/leads?status=${status}&q=${encodeURIComponent(term)}&page=1&pageSize=100`),
  });
  const items = list.data?.items || [];
  const unread = list.data?.unread || 0;

  const header = (
    <View>
      <Text style={st.h}>Leads & Inquiries</Text>
      <Text style={st.sub}>Every message from your website’s contact, vehicle, financing and trade-in forms.</Text>
      <LeadEmail />
      <View style={st.search}>
        <Search size={18} color={C.muted} />
        <TextInput
          value={q}
          onChangeText={setQ}
          onSubmitEditing={() => setTerm(q.trim())}
          onBlur={() => setTerm(q.trim())}
          placeholder="Search name, email, phone, message…"
          placeholderTextColor={C.faint}
          returnKeyType="search"
          style={st.searchInput}
          autoCorrect={false}
        />
      </View>
      <View style={st.chips}>
        {([
          ['', 'All'],
          ['UNREAD', 'Unread'],
          ['REPLIED', 'Replied'],
          ['CLOSED', 'Closed'],
        ] as ['' | LeadStatus, string][]).map(([k, l]) => (
          <Chip key={k || 'all'} label={l} count={k === 'UNREAD' && unread ? unread : undefined} active={status === k} onPress={() => setStatus(k)} />
        ))}
      </View>
    </View>
  );

  if (list.isLoading && !list.data) return <Loading label="Loading inquiries…" />;
  if (list.error && !list.data) return <ErrorView message={(list.error as Error).message} onRetry={() => void list.refetch()} />;

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
      data={items}
      keyExtractor={(l) => l.id}
      ListHeaderComponent={header}
      ListEmptyComponent={<Empty title={term || status ? 'No inquiries found' : 'No inquiries yet'} text="New messages from your website show up here." />}
      refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} tintColor={C.primary} />}
      renderItem={({ item: l }) => {
        const [label, tone] = LEAD_STATUS[l.status] || [l.status, 'muted'];
        const replies = l._count?.replies || 0;
        return (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              tap();
              router.push({ pathname: '/lead/[id]', params: { id: l.id } });
            }}
            style={({ pressed }) => [st.row, l.status === 'UNREAD' && st.rowUnread, pressed && { opacity: 0.85 }]}
          >
            <View style={{ flex: 1, gap: 3 }}>
              <View style={st.top}>
                <Text style={[st.name, l.status === 'UNREAD' && { fontWeight: '800' }]} numberOfLines={1}>{l.name}</Text>
                <Text style={st.when}>{ago(l.createdAt)}</Text>
              </View>
              <Text style={st.topic} numberOfLines={1}>{l.topic}</Text>
              <Text style={st.msg} numberOfLines={2}>{l.message}</Text>
              {l.vehicle ? <Text style={st.vehicle} numberOfLines={1}>Vehicle: {vehicleName(l.vehicle)}</Text> : null}
              <View style={st.badges}>
                <Badge label={label} tone={tone} />
                {replies ? <Badge label={`${replies} repl${replies === 1 ? 'y' : 'ies'}`} tone="ok" /> : null}
                {l.photos?.length ? (
                  <View style={st.photoTag}>
                    <Camera size={12} color={C.text} />
                    <Text style={st.photoTagText}>{l.photos.length}</Text>
                  </View>
                ) : null}
              </View>
              <Intent a={l.activity} />
            </View>
            <ChevronRight size={18} color={C.faint} />
          </Pressable>
        );
      }}
    />
  );
}

const st = StyleSheet.create({
  h: { fontSize: 20, fontWeight: '800', color: C.ink },
  emailCard: { backgroundColor: C.card, borderRadius: R.lg, borderWidth: 1, borderColor: C.line, padding: 14, marginBottom: 12 },
  sub: { fontSize: 13, color: C.muted, marginTop: 4, marginBottom: 12, lineHeight: 19 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: R.md, paddingHorizontal: 12, height: 48 },
  searchInput: { flex: 1, fontSize: 16, color: C.ink, paddingVertical: 0 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.card, borderRadius: R.lg, borderWidth: 1, borderColor: C.line, padding: 14, marginBottom: 10 },
  rowUnread: { borderColor: '#BFDBFE', backgroundColor: '#F8FBFF' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, fontSize: 16, fontWeight: '700', color: C.ink },
  when: { fontSize: 12, color: C.muted },
  topic: { fontSize: 14, fontWeight: '600', color: C.text },
  msg: { fontSize: 13, color: C.muted, lineHeight: 18 },
  vehicle: { fontSize: 12.5, fontWeight: '600', color: C.text },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  photoTag: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#E2E8F0', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  photoTagText: { fontSize: 12, fontWeight: '700', color: C.text },
});
