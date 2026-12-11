import React, { useEffect, useState } from 'react';
import { Alert, Image, KeyboardAvoidingView, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, Mail, MessageSquare, Phone, Send, Trash2 } from 'lucide-react-native';
import { api, mediaUrl } from '../../src/lib/api';
import { LEAD_STATUS, dateTime, vehicleName } from '../../src/lib/format';
import { C, R } from '../../src/lib/theme';
import type { LeadDetail, LeadReply, LeadStatus } from '../../src/lib/types';
import { Badge, Button, Card, ErrorView, Field, Input, Loading, Screen, SectionTitle, Select, notify } from '../../src/components/ui';

const STATUS_KEYS: LeadStatus[] = ['UNREAD', 'READ', 'REPLIED', 'CLOSED'];

/** One inquiry: the message, trade-in photos, email replies, status and private notes (portal: LeadDrawer). */
export default function LeadScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const [reply, setReply] = useState('');
  const [notes, setNotes] = useState('');

  // GET /dealer/leads/:id (opening it marks an unread inquiry as read)
  const q = useQuery({ queryKey: ['lead', id], queryFn: () => api<LeadDetail>(`/dealer/leads/${id}`), staleTime: 0 });
  const lead = q.data;
  useEffect(() => {
    if (lead) setNotes(lead.notes || '');
  }, [lead]);
  useEffect(() => {
    // the list shows the new status (Read) right away
    if (lead) void qc.invalidateQueries({ queryKey: ['leads'] });
  }, [lead?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['lead', id] });
    void qc.invalidateQueries({ queryKey: ['leads'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  // PATCH /dealer/leads/:id { status } / { notes }
  const patch = useMutation({
    mutationFn: (body: { status?: LeadStatus; notes?: string }) => api(`/dealer/leads/${id}`, { method: 'PATCH', body }),
    onSuccess: () => {
      notify(true);
      refresh();
    },
    onError: (e) => {
      notify(false);
      Alert.alert('Could not save', (e as Error).message);
    },
  });

  // POST /dealer/leads/:id/reply { body } → the reply (the inquiry becomes Replied)
  const send = useMutation({
    mutationFn: (body: string) => api<LeadReply>(`/dealer/leads/${id}/reply`, { method: 'POST', body: { body } }),
    onSuccess: () => {
      notify(true);
      setReply('');
      refresh();
      Alert.alert('Reply sent', 'The customer’s answer comes back to your inquiry email.');
    },
    onError: (e) => {
      notify(false);
      Alert.alert('The reply could not be sent', (e as Error).message);
    },
  });

  const remove = () =>
    Alert.alert('Delete this inquiry?', 'It is removed for good.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api(`/dealer/leads/${id}`, { method: 'DELETE' });
            notify(true);
            void qc.invalidateQueries({ queryKey: ['leads'] });
            void qc.invalidateQueries({ queryKey: ['dashboard'] });
            router.back();
          } catch (e) {
            notify(false);
            Alert.alert('Could not delete', (e as Error).message);
          }
        },
      },
    ]);

  if (q.isLoading) return <Loading />;
  if (q.error || !lead) return <ErrorView message={(q.error as Error)?.message || 'Inquiry not found'} onRetry={() => void q.refetch()} />;
  const [label, tone] = LEAD_STATUS[lead.status] || [lead.status, 'muted'];
  const first = lead.name.split(' ')[0] || 'there';

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <Stack.Screen options={{ title: lead.topic || 'Inquiry' }} />
      <Screen>
        <Card>
          <View style={st.head}>
            <Text style={st.name}>{lead.name}</Text>
            <Badge label={label} tone={tone} />
          </View>
          <View style={st.contacts}>
            {lead.phone ? (
              <Pressable style={st.contact} onPress={() => void Linking.openURL(`tel:${lead.phone.replace(/[^0-9+]/g, '')}`)} accessibilityRole="link">
                <Phone size={16} color={C.primary} />
                <Text style={st.contactText}>{lead.phone}</Text>
              </Pressable>
            ) : null}
            {lead.phone ? (
              <Pressable style={st.contact} onPress={() => void Linking.openURL(`sms:${lead.phone.replace(/[^0-9+]/g, '')}`)} accessibilityRole="link">
                <MessageSquare size={16} color={C.primary} />
                <Text style={st.contactText}>Text</Text>
              </Pressable>
            ) : null}
            {lead.email ? (
              <Pressable style={st.contact} onPress={() => void Linking.openURL(`mailto:${lead.email}`)} accessibilityRole="link">
                <Mail size={16} color={C.primary} />
                <Text style={st.contactText} numberOfLines={1}>{lead.email}</Text>
              </Pressable>
            ) : null}
          </View>
          <View style={st.msgBox}>
            <Text style={st.meta}>
              {dateTime(lead.createdAt)} · from {lead.page || 'website'}
            </Text>
            <Text style={st.msg}>{lead.message}</Text>
            {lead.vehicle ? (
              <Pressable onPress={() => router.push({ pathname: '/vehicle/[id]', params: { id: lead.vehicle!.id } })} accessibilityRole="link">
                <Text style={st.vehicle}>
                  Vehicle: {vehicleName(lead.vehicle)} {lead.vehicle.stockNumber ? `(Stock # ${lead.vehicle.stockNumber})` : ''} ›
                </Text>
              </Pressable>
            ) : null}
          </View>
        </Card>

        {lead.photos?.length ? (
          <Card>
            <SectionTitle>Trade-in photos ({lead.photos.length})</SectionTitle>
            <View style={st.photos}>
              {lead.photos.map((u, i) => (
                <Pressable key={u} style={st.photo} onPress={() => void Linking.openURL(mediaUrl(u))} accessibilityLabel={`Open trade-in photo ${i + 1}`}>
                  <Image source={{ uri: `${mediaUrl(u)}?w=600` }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                  <View style={st.photoNum}>
                    <Text style={st.photoNumText}>{i + 1}</Text>
                  </View>
                </Pressable>
              ))}
            </View>
            <View style={[st.contact, { marginTop: 6 }]}>
              <Camera size={14} color={C.muted} />
              <Text style={st.meta}>Tap a photo to open it full size.</Text>
            </View>
          </Card>
        ) : null}

        {lead.replies.length ? (
          <Card>
            <SectionTitle>Your replies</SectionTitle>
            {lead.replies.map((r) => (
              <View key={r.id} style={st.reply}>
                <Text style={st.meta}>
                  You replied · {dateTime(r.createdAt)} · by {r.sentBy}
                </Text>
                <Text style={st.msg}>{r.body}</Text>
              </View>
            ))}
          </Card>
        ) : null}

        {lead.email ? (
          <Card>
            <SectionTitle>Reply by email</SectionTitle>
            <Field label="Message" hint="The customer’s answer comes back to your inquiry email.">
              <Input value={reply} onChangeText={setReply} multiline style={{ minHeight: 120 }} placeholder={`Hi ${first}, thanks for your message…`} />
            </Field>
            <Button title="Send reply" icon={<Send size={18} color="#FFFFFF" />} onPress={() => send.mutate(reply.trim())} loading={send.isPending} disabled={!reply.trim()} />
          </Card>
        ) : null}

        <Card>
          <SectionTitle>Status & notes</SectionTitle>
          <Field label="Status">
            <Select
              value={LEAD_STATUS[lead.status]?.[0] || lead.status}
              options={STATUS_KEYS.map((k) => LEAD_STATUS[k][0])}
              onChange={(v) => {
                const k = STATUS_KEYS.find((x) => LEAD_STATUS[x][0] === v);
                if (k && k !== lead.status) patch.mutate({ status: k });
              }}
              title="Status"
            />
          </Field>
          <Field label="Private notes" hint="Only your team sees these.">
            <Input value={notes} onChangeText={setNotes} multiline style={{ minHeight: 90 }} onBlur={() => notes !== (lead.notes || '') && patch.mutate({ notes })} />
          </Field>
          <Button title="Delete inquiry" variant="ghost" icon={<Trash2 size={18} color={C.bad} />} onPress={remove} style={{ alignSelf: 'flex-start' }} />
        </Card>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  name: { flex: 1, fontSize: 19, fontWeight: '800', color: C.ink },
  contacts: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginBottom: 12 },
  contact: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32 },
  contactText: { fontSize: 15, fontWeight: '600', color: C.primary, maxWidth: 240 },
  msgBox: { backgroundColor: '#F8FAFC', borderRadius: R.md, padding: 12, gap: 6 },
  meta: { fontSize: 12, color: C.muted },
  msg: { fontSize: 15, color: C.ink, lineHeight: 21 },
  vehicle: { fontSize: 13, fontWeight: '700', color: C.primary, marginTop: 4 },
  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  photo: { width: '31%', aspectRatio: 4 / 3, borderRadius: 8, overflow: 'hidden', backgroundColor: '#E2E8F0' },
  photoNum: { position: 'absolute', left: 4, bottom: 4, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 },
  photoNumText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700' },
  reply: { backgroundColor: '#EFF6FF', borderRadius: R.md, padding: 12, gap: 4, marginBottom: 8 },
});
