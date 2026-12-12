import React, { useEffect, useState } from 'react';
import { Alert, Image, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CheckCircle2, Clock, FilePlus2, ImagePlus, Mail, MessageCircle, Palette, Phone, Plus, Send, Sparkles, X,
} from 'lucide-react-native';
import { api, ApiError } from '../lib/api';
import { C, R, SHADOW } from '../lib/theme';
import { Button, ErrorView, Loading, Notice, Screen, notify, tap } from '../components/ui';
import { VoiceNote, type VoiceClip } from '../components/Voice';

/**
 * Themes & Designs › "Add Pages" and "Build Your Own Theme" — the web portal's DesignRequests
 * (dealer-portal/components/DesignRequests.tsx: /dealer/design/pages and /dealer/design/custom), same API:
 *   GET  /dealer/design-requests        → { items, support, contact }
 *   POST /dealer/design-requests/upload  multipart "file" (an image, or the recorded voice note) → { url, kind }
 *   POST /dealer/design-requests        { form: 'simple', requestCategory: ADD_PAGE | CUSTOM_THEME, colorText,
 *                                          description, images[], voiceNoteUrl, contactEmail, contactPhone }
 * The dealer tells the platform team what they need — color preference, a few words and / or a voice note, reference
 * images — the team builds it, and the status and replies show under "My requests".
 * (Website pages themselves are built and published by the platform team; dealers ask for them here, like on the web.)
 */
type Category = 'ADD_PAGE' | 'CUSTOM_THEME';
type Status = 'NEW' | 'IN_REVIEW' | 'IN_PROGRESS' | 'COMPLETED' | 'DECLINED';
type DesignRequest = {
  id: string;
  requestCategory: Category;
  designAreas: string[];
  pageSlug: string;
  title: string;
  description: string;
  colorText?: string;
  images?: string[];
  voiceNoteUrl?: string;
  status: Status;
  adminNotes: string;
  createdAt: string;
  updatedAt: string;
};
type Data = { items: DesignRequest[]; support: { email: string; phone: string; note: string }; contact: { email: string; phone: string } };

const STATUS: Record<Status, { label: string; bg: string; fg: string; step: number }> = {
  NEW: { label: 'New', bg: '#EFF6FF', fg: '#1D4ED8', step: 1 },
  IN_REVIEW: { label: 'In review', bg: '#FFFBEB', fg: '#92400E', step: 2 },
  IN_PROGRESS: { label: 'In progress', bg: '#F5F3FF', fg: '#6D28D9', step: 3 },
  COMPLETED: { label: 'Completed', bg: '#ECFDF5', fg: '#047857', step: 4 },
  DECLINED: { label: 'Declined', bg: '#FEF2F2', fg: '#B91C1C', step: 0 },
};
/** designAreas of older requests (the web shows them by these names) */
const AREA_LABEL: Record<string, string> = {
  FULL_THEME: 'Full custom theme',
  NEW_SECTION: 'Add new section to an existing page',
  COLORS_TYPOGRAPHY: 'Color scheme & typography',
  HEADER_FOOTER: 'Header / navigation / footer redesign',
  WIDGET_BANNER: 'Custom interactive widget / banner',
};
const COLOR_PRESETS = ['Black & Gold', 'Navy & White', 'Red & Black', 'Blue & Silver', 'Green & White', 'Match my logo'];
const PICK_COLORS = ['#000000', '#FFFFFF', '#0F172A', '#1D4ED8', '#0EA5E9', '#0D9488', '#15803D', '#CA8A04', '#D4AF37', '#F59E0B', '#EA580C', '#DC2626', '#BE185D', '#7C3AED', '#64748B', '#C0C0C0'];
const MAX_IMAGES = 10;
const MAX_IMAGE_MB = 15;

const fmtDate = (s: string) => new Date(s).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });

/* ───────────────── sub-menu: Theme & colors | Add Pages | Build Your Own Theme ───────────────── */
const TABS = [
  { path: '/design', label: 'Theme & colors', Icon: Palette },
  { path: '/design/pages', label: 'Add Pages', Icon: FilePlus2 },
  { path: '/design/custom', label: 'Build Your Own Theme', Icon: Sparkles },
];
export function DesignSubNav() {
  const pathname = usePathname() || '';
  const router = useRouter();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginBottom: 16 }}>
      <View style={st.subnav}>
        {TABS.map((t) => {
          const on = t.path === '/design' ? pathname === '/design' : pathname.startsWith(t.path);
          return (
            <Pressable
              key={t.path}
              onPress={() => {
                if (on) return;
                tap();
                router.replace(t.path as '/design');
              }}
              style={[st.subBtn, on && st.subOn]}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
            >
              <t.Icon size={15} color={on ? C.primary : '#475569'} />
              <Text style={[st.subText, on && { color: C.primary }]}>{t.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

/** one file → /uploads/… (POST /dealer/design-requests/upload, field "file") */
async function uploadOne(uri: string, name: string, type: string): Promise<string> {
  const form = new FormData();
  form.append('file', { uri, name, type } as unknown as Blob);
  const r = await api<{ url: string }>('/dealer/design-requests/upload', { method: 'POST', form, timeout: 120_000 });
  return r.url;
}

/* ───────────────── the simple form (Add Pages and Build Your Own Theme) ───────────────── */
type Picked = { uri: string; name: string; type: string };

function SimpleForm({ mode, data, onSent }: { mode: 'pages' | 'custom'; data: Data | undefined; onSent: () => void }) {
  const page = mode === 'pages';
  const insets = useSafeAreaInsets();
  const [colors, setColors] = useState('');
  const [text, setText] = useState('');
  const [voice, setVoice] = useState<VoiceClip | null>(null);
  const [images, setImages] = useState<Picked[]>([]);
  const [sending, setSending] = useState('');
  const [error, setError] = useState('');
  const [pickOpen, setPickOpen] = useState(false);
  const busy = !!sending;

  const addPreset = (p: string) => setColors((c) => (c.trim() ? (c.includes(p) ? c : `${c.trim()}, ${p}`) : p));

  const addImages = async () => {
    setError('');
    const room = MAX_IMAGES - images.length;
    if (room <= 0) return;
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: room, quality: 0.85 });
    if (r.canceled || !r.assets?.length) return;
    const ok = r.assets.filter((a) => !a.fileSize || a.fileSize <= MAX_IMAGE_MB * 1024 * 1024);
    if (ok.length < r.assets.length) setError(`Some files were skipped — images only, up to ${MAX_IMAGE_MB} MB each.`);
    if (ok.length > room) setError(`You can add up to ${MAX_IMAGES} images.`);
    setImages((cur) => [
      ...cur,
      ...ok.slice(0, room).map((a, i) => ({ uri: a.uri, name: a.fileName || `image-${cur.length + i + 1}.jpg`, type: a.mimeType || 'image/jpeg' })),
    ]);
  };

  const submit = async () => {
    setError('');
    if (text.trim().length < 3 && !voice) {
      setError('Tell us what you need in a few words, or record a voice note.');
      return;
    }
    try {
      const urls: string[] = [];
      for (let i = 0; i < images.length; i++) {
        setSending(`Uploading image ${i + 1} of ${images.length}…`);
        urls.push(await uploadOne(images[i].uri, images[i].name, images[i].type));
      }
      let voiceNoteUrl = '';
      if (voice) {
        setSending('Uploading voice note…');
        voiceNoteUrl = await uploadOne(voice.uri, 'voice-note.wav', 'audio/wav');
      }
      setSending('Sending…');
      await api('/dealer/design-requests', {
        method: 'POST',
        body: {
          form: 'simple',
          requestCategory: page ? 'ADD_PAGE' : 'CUSTOM_THEME',
          colorText: colors,
          description: text,
          images: urls,
          voiceNoteUrl,
          // the team can reach the dealer the usual way
          contactEmail: data?.contact.email || '',
          contactPhone: data?.contact.phone || '',
        },
      });
      setColors('');
      setText('');
      setVoice(null);
      setImages([]);
      notify(true);
      Alert.alert('Request sent', 'Request sent — our team will get back to you.');
      onSent();
    } catch (e) {
      notify(false);
      setError((e as Error).message || 'Something went wrong. Please try again.');
    } finally {
      setSending('');
    }
  };

  return (
    <View style={st.form}>
      {/* 1. colors */}
      <View style={st.labelRow}>
        <Palette size={16} color={C.muted} />
        <Text style={st.label}>Color preference</Text>
      </View>
      <TextInput value={colors} onChangeText={setColors} maxLength={200} editable={!busy} style={st.input} accessibilityLabel="Color preference" />
      <View style={st.chips}>
        {COLOR_PRESETS.map((p) => (
          <Pressable key={p} onPress={() => addPreset(p)} disabled={busy} style={st.chip}>
            <Text style={st.chipText}>{p}</Text>
          </Pressable>
        ))}
        <Pressable onPress={() => setPickOpen(true)} disabled={busy} style={[st.chip, st.chipDashed]} accessibilityLabel="Pick a color">
          <View style={st.rainbow} />
          <Text style={[st.chipText, { color: '#475569' }]}>Pick a color</Text>
        </Pressable>
      </View>

      {/* 2. description + voice note */}
      <View style={[st.labelRow, { marginTop: 22 }]}>
        <MessageCircle size={16} color={C.muted} />
        <Text style={st.label}>{page ? 'What do you want added?' : 'What do you want built?'}</Text>
      </View>
      <TextInput value={text} onChangeText={setText} maxLength={5000} editable={!busy} multiline style={[st.input, st.area]} accessibilityLabel={page ? 'What do you want added?' : 'What do you want built?'} />
      <View style={{ marginTop: 8 }}>
        <VoiceNote value={voice} onChange={setVoice} disabled={busy} />
      </View>

      {/* 3. images */}
      <View style={[st.labelRow, { marginTop: 22 }]}>
        <ImagePlus size={16} color={C.muted} />
        <Text style={st.label}>Upload reference or custom images</Text>
      </View>
      <Text style={st.hint}>Logos, banners, shop photos or screenshots of websites you like.</Text>
      <View style={st.images}>
        {images.map((p, i) => (
          <View key={p.uri} style={st.thumb}>
            <Image source={{ uri: p.uri }} style={{ width: '100%', height: '100%' }} />
            <Pressable onPress={() => setImages((cur) => cur.filter((_, j) => j !== i))} disabled={busy} style={st.thumbX} accessibilityLabel={`Remove ${p.name}`}>
              <X size={13} color="#FFFFFF" />
            </Pressable>
          </View>
        ))}
        {images.length < MAX_IMAGES ? (
          <Pressable onPress={() => void addImages()} disabled={busy} style={st.addImg} accessibilityRole="button">
            <Plus size={20} color={C.muted} />
            <Text style={st.addImgText}>Add images</Text>
          </Pressable>
        ) : null}
      </View>

      {error ? <Text style={st.error}>{error}</Text> : null}
      <View style={st.foot}>
        {sending ? <Text style={st.hint}>{sending}</Text> : null}
        <Button title="Send request" icon={<Send size={16} color="#FFFFFF" />} onPress={() => void submit()} loading={busy} />
      </View>

      {/* "Pick a color" (the web's color input) */}
      <Modal visible={pickOpen} transparent animationType="slide" statusBarTranslucent onRequestClose={() => setPickOpen(false)}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(15,23,42,0.45)' }]} onPress={() => setPickOpen(false)} />
        <View style={[st.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={st.sheetHead}>
            <Text style={st.sheetTitle}>Pick a color</Text>
            <Pressable onPress={() => setPickOpen(false)} hitSlop={10} accessibilityLabel="Close">
              <X size={22} color={C.muted} />
            </Pressable>
          </View>
          <View style={st.swatches}>
            {PICK_COLORS.map((c) => (
              <Pressable
                key={c}
                onPress={() => {
                  tap();
                  addPreset(c);
                  setPickOpen(false);
                }}
                style={[st.swatch, { backgroundColor: c }]}
                accessibilityLabel={`Add ${c}`}
              />
            ))}
          </View>
          <Text style={[st.hint, { paddingHorizontal: 20 }]}>The color code is added to your color preference.</Text>
        </View>
      </Modal>
    </View>
  );
}

/* ───────────────── side card ───────────────── */
function SupportCard({ data }: { data: Data | undefined }) {
  const s = data?.support;
  const open = (url: string) => void Linking.openURL(url).catch(() => Alert.alert('Could not open', url));
  return (
    <View style={st.support}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Sparkles size={16} color="#FCD34D" />
        <Text style={st.supportTitle}>Need to discuss directly?</Text>
      </View>
      <Text style={st.supportText}>{s?.note || 'Talk to the platform team about your idea.'}</Text>
      {s?.email ? (
        <Pressable onPress={() => open(`mailto:${s.email}?subject=${encodeURIComponent('Website request')}`)} style={st.supportBtn}>
          <Mail size={16} color="#93C5FD" />
          <Text style={st.supportBtnText} numberOfLines={1}>{s.email}</Text>
        </Pressable>
      ) : null}
      {s?.phone ? (
        <>
          <Pressable onPress={() => open(`tel:${s.phone.replace(/[^\d+]/g, '')}`)} style={st.supportBtn}>
            <Phone size={16} color="#6EE7B7" />
            <Text style={st.supportBtnText}>{s.phone}</Text>
          </Pressable>
          <Pressable onPress={() => open(`https://wa.me/${s.phone.replace(/\D/g, '')}`)} style={[st.supportBtn, { backgroundColor: 'rgba(16,185,129,0.9)' }]}>
            <MessageCircle size={16} color="#FFFFFF" />
            <Text style={[st.supportBtnText, { fontWeight: '600' }]}>Message on WhatsApp</Text>
          </Pressable>
        </>
      ) : null}
      {data && !s?.email && !s?.phone ? <Text style={[st.supportText, { marginTop: 4 }]}>Send a request with the form — the team replies here.</Text> : null}
    </View>
  );
}

/* ───────────────── My requests ───────────────── */
function MyRequests({ data, highlight }: { data: Data | undefined; highlight: Category }) {
  const [show, setShow] = useState<'all' | Category>('all');
  const all = data?.items || [];
  const items = show === 'all' ? all : all.filter((r) => r.requestCategory === show);
  const count = (c: Category) => all.filter((r) => r.requestCategory === c).length;
  return (
    <View style={[st.card, { padding: 0 }]}>
      <View style={st.reqHead}>
        <Text style={st.cardTitle}>My requests</Text>
        <Text style={st.hint}>Status and replies from the platform team.</Text>
        <View style={[st.chips, { marginTop: 10 }]}>
          {(
            [
              ['all', `All (${all.length})`, '#0F172A'],
              ['ADD_PAGE', `Pages (${count('ADD_PAGE')})`, '#2563EB'],
              ['CUSTOM_THEME', `Own theme (${count('CUSTOM_THEME')})`, '#059669'],
            ] as const
          ).map(([v, l, c]) => {
            const on = show === v;
            return (
              <Pressable key={v} onPress={() => setShow(v)} style={[st.filter, on && { backgroundColor: c }, v === highlight && !on && { borderWidth: 1, borderColor: '#CBD5E1' }]}>
                <Text style={[st.filterText, on && { color: '#FFFFFF' }]}>{l}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      {!items.length ? <Text style={[st.hint, { textAlign: 'center', paddingVertical: 28, paddingHorizontal: 16 }]}>No requests yet — your requests and their progress will show here.</Text> : null}
      {items.map((r) => {
        const s = STATUS[r.status] || STATUS.NEW;
        const page = r.requestCategory === 'ADD_PAGE';
        const meta = [
          page && r.pageSlug ? `/${r.pageSlug}` : '',
          !page && r.designAreas?.length ? r.designAreas.map((a) => AREA_LABEL[a] || a).join(', ') : '',
          r.voiceNoteUrl ? 'Voice note' : '',
          r.images?.length ? `${r.images.length} image${r.images.length === 1 ? '' : 's'}` : '',
          `Sent ${fmtDate(r.createdAt)}`,
          r.updatedAt !== r.createdAt ? `Updated ${fmtDate(r.updatedAt)}` : '',
        ].filter(Boolean);
        return (
          <View key={r.id} style={[st.req, { borderLeftColor: page ? '#3B82F6' : '#10B981' }]}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={st.reqTitle}>{r.title}</Text>
                <View style={[st.kind, { backgroundColor: page ? '#DBEAFE' : '#D1FAE5' }]}>
                  <Text style={[st.kindText, { color: page ? '#1D4ED8' : '#047857' }]}>{page ? 'Add Pages' : 'Build Your Own Theme'}</Text>
                </View>
              </View>
              <View style={[st.status, { backgroundColor: s.bg }]}>
                {r.status === 'COMPLETED' ? <CheckCircle2 size={12} color={s.fg} /> : <Clock size={12} color={s.fg} />}
                <Text style={[st.statusText, { color: s.fg }]}>{s.label}</Text>
              </View>
            </View>
            <Text style={[st.hint, { marginTop: 4 }]}>{meta.join(' · ')}</Text>
            {s.step > 0 ? (
              <View style={st.steps} accessibilityLabel={`Step ${s.step} of 4`}>
                {[1, 2, 3, 4].map((n) => (
                  <View key={n} style={[st.stepBar, n <= s.step && { backgroundColor: s.step === 4 ? '#10B981' : page ? '#2563EB' : '#059669' }]} />
                ))}
              </View>
            ) : null}
            {r.adminNotes ? (
              <View style={st.reply}>
                <Text style={st.replyHead}>Reply from the team</Text>
                <Text style={st.replyText}>{r.adminNotes}</Text>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/* ───────────────── page ───────────────── */
export function DesignRequestsScreen({ mode }: { mode: 'pages' | 'custom' }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['design-requests'], queryFn: () => api<Data>('/dealer/design-requests') });
  const reload = () => void qc.invalidateQueries({ queryKey: ['design-requests'] });

  // see the team's replies without pulling down: refreshed every minute while this screen is open
  useEffect(() => {
    const id = setInterval(() => void q.refetch(), 60_000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (q.isLoading) return <Loading />;
  const denied = q.error instanceof ApiError && q.error.status === 403;
  if (q.error && !denied) return <ErrorView message={(q.error as Error).message} onRetry={() => void q.refetch()} />;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <Screen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
        <DesignSubNav />
        <Text style={[st.eyebrow, { color: mode === 'pages' ? C.primary : '#047857' }]}>Design & colors</Text>
        <Text style={st.h1}>{mode === 'pages' ? 'Add Pages' : 'Build Your Own Theme'}</Text>
        <Text style={st.lead}>Tell us what you need in a few words or record a quick voice note—our team will build it for you.</Text>
        {denied ? (
          <Notice tone="warn">Your login does not have the “Design & colors” permission. Ask your dealership admin.</Notice>
        ) : (
          <>
            <SimpleForm key={mode} mode={mode} data={q.data} onSent={reload} />
            <SupportCard data={q.data} />
            <MyRequests data={q.data} highlight={mode === 'pages' ? 'ADD_PAGE' : 'CUSTOM_THEME'} />
          </>
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  subnav: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: R.md, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: 'rgba(241,245,249,0.7)' },
  subBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: R.sm },
  subOn: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F0', ...SHADOW },
  subText: { fontSize: 13, fontWeight: '600', color: '#475569' },
  eyebrow: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8 },
  h1: { fontSize: 24, fontWeight: '800', color: C.ink, letterSpacing: -0.4, marginTop: 2 },
  lead: { fontSize: 14, color: C.muted, marginTop: 4, marginBottom: 16, lineHeight: 20 },
  form: { backgroundColor: '#FFFFFF', borderRadius: R.lg, borderWidth: 1, borderColor: '#E2E8F0', padding: 16, marginBottom: 14, ...SHADOW },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  label: { fontSize: 14, fontWeight: '600', color: C.ink },
  input: { minHeight: 46, borderWidth: 1, borderColor: C.lineStrong, borderRadius: R.sm, backgroundColor: '#FFFFFF', paddingHorizontal: 12, fontSize: 16, color: C.ink },
  area: { minHeight: 120, paddingTop: 10, textAlignVertical: 'top' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF', paddingHorizontal: 12, paddingVertical: 5 },
  chipDashed: { borderStyle: 'dashed', borderColor: '#CBD5E1' },
  chipText: { fontSize: 12, fontWeight: '500', color: C.text },
  rainbow: { width: 14, height: 14, borderRadius: 7, borderWidth: 3, borderColor: '#F59E0B', backgroundColor: '#3B82F6' },
  hint: { fontSize: 12, color: C.muted, lineHeight: 17 },
  images: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 10 },
  thumb: { width: 88, height: 88, borderRadius: R.md, overflow: 'hidden', borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#F1F5F9' },
  thumbX: { position: 'absolute', top: 4, right: 4, width: 24, height: 24, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  addImg: { width: 88, height: 88, borderRadius: R.md, borderWidth: 2, borderStyle: 'dashed', borderColor: '#CBD5E1', alignItems: 'center', justifyContent: 'center', gap: 2 },
  addImgText: { fontSize: 12, fontWeight: '500', color: C.muted },
  error: { marginTop: 14, borderRadius: R.sm, backgroundColor: '#FEF2F2', paddingHorizontal: 12, paddingVertical: 8, fontSize: 14, color: '#B91C1C' },
  foot: { marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: C.lineSoft, gap: 8 },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#FFFFFF', borderTopLeftRadius: 16, borderTopRightRadius: 16, gap: 12 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: C.lineSoft },
  sheetTitle: { fontSize: 16, fontWeight: '700', color: C.ink },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingHorizontal: 20 },
  swatch: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: '#E2E8F0' },
  support: { borderRadius: R.lg, backgroundColor: '#0F172A', padding: 16, marginBottom: 14, gap: 8 },
  supportTitle: { fontSize: 14, fontWeight: '600', color: '#FFFFFF' },
  supportText: { fontSize: 13, color: '#CBD5E1', lineHeight: 19 },
  supportBtn: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: R.md, backgroundColor: 'rgba(255,255,255,0.1)', paddingHorizontal: 12, minHeight: 44 },
  supportBtnText: { fontSize: 14, fontWeight: '500', color: '#FFFFFF', flexShrink: 1 },
  card: { backgroundColor: '#FFFFFF', borderRadius: R.lg, borderWidth: 1, borderColor: '#E2E8F0', padding: 16, marginBottom: 14, ...SHADOW },
  cardTitle: { fontSize: 15, fontWeight: '600', color: C.ink },
  reqHead: { padding: 16, borderBottomWidth: 1, borderBottomColor: C.lineSoft },
  filter: { borderRadius: 999, backgroundColor: '#F1F5F9', paddingHorizontal: 12, paddingVertical: 5 },
  filterText: { fontSize: 12, fontWeight: '600', color: '#475569' },
  req: { borderLeftWidth: 4, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: C.lineSoft },
  reqTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  kind: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, marginTop: 4 },
  kindText: { fontSize: 11, fontWeight: '700' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  statusText: { fontSize: 11, fontWeight: '600' },
  steps: { flexDirection: 'row', gap: 6, marginTop: 10 },
  stepBar: { flex: 1, height: 6, borderRadius: 3, backgroundColor: '#E2E8F0' },
  reply: { marginTop: 10, borderRadius: R.md, borderWidth: 1, borderColor: '#DBEAFE', backgroundColor: 'rgba(239,246,255,0.6)', paddingHorizontal: 12, paddingVertical: 8 },
  replyHead: { fontSize: 11, fontWeight: '700', color: C.primary, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 2 },
  replyText: { fontSize: 14, color: C.text, lineHeight: 20 },
});
