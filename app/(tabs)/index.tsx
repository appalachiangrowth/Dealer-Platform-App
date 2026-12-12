import React, { useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Car, Check, ChevronDown, CircleHelp, ExternalLink, Facebook, ImageIcon, Info, Mail, Phone, Plus, RefreshCw, Sparkles } from 'lucide-react-native';
import { api, ApiError, mediaUrl } from '../../src/lib/api';
import { useSession } from '../../src/lib/session';
import { C, R, SHADOW } from '../../src/lib/theme';
import type { CgMonitor, Dashboard, FbQuickConfig } from '../../src/lib/types';
import { ago, money, vehicleName } from '../../src/lib/format';
import { Button, Notice, Screen, tap } from '../../src/components/ui';
import { siteUrlOf, useGo, useShell } from '../../src/components/DealerShell';
import { VoiceInputButton } from '../../src/components/Voice';
import type { AiStatus } from '../../src/lib/ai';

/**
 * Home — the web portal's Overview (dealer-portal/app/dealer/page.tsx) on a phone: greeting, View website / Add vehicle,
 * website setup steps, key numbers, recently updated vehicles, latest inquiries and "Need a hand?".
 */
const STEP_DEFAULTS = [
  { id: 'business', label: 'Business details', desc: 'Dealership name, phone and address', path: '/settings' },
  { id: 'logo', label: 'Logo', desc: 'Shown in your website header and footer', path: '/settings' },
  { id: 'hours', label: 'Opening hours', desc: 'So customers know when to call or visit', path: '/settings' },
  { id: 'design', label: 'Website design', desc: 'The theme your website uses', path: '/design' },
  { id: 'content', label: 'Website text', desc: 'Headlines, your story and reviews', path: '' },
  { id: 'leads', label: 'Inquiry email', desc: 'Where customer messages are sent', path: '/leads' },
  { id: 'vehicle', label: 'First vehicle', desc: 'At least one vehicle published', path: '/vehicle/add' },
];
const PILL: Record<string, [string, string]> = {
  PUBLISHED: ['#E8F7EE', '#15803D'], DRAFT: ['#F1F5F9', '#526077'], SOLD: ['#EAF1FF', '#1D4ED8'],
  NEW: ['#EAF1FF', '#1D4ED8'], REPLIED: ['#E8F7EE', '#15803D'], CLOSED: ['#F1F5F9', '#526077'],
};
const label = (s: string) => (s === 'PUBLISHED' ? 'For sale' : s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' '));
const greeting = (d = new Date()) => (d.getHours() < 12 ? 'Good morning' : d.getHours() < 18 ? 'Good afternoon' : 'Good evening');

function Pill({ status }: { status: string }) {
  const [bg, fg] = PILL[status] || PILL.DRAFT;
  return (
    <View style={[st.pill, { backgroundColor: bg }]}>
      <View style={[st.pillDot, { backgroundColor: fg }]} />
      <Text style={[st.pillText, { color: fg }]}>{label(status)}</Text>
    </View>
  );
}

function StatCard({ label: l, value, sub, icon, onPress, tone }: { label: string; value: string; sub?: string; icon: React.ReactNode; onPress?: () => void; tone?: 'ok' | 'warn' }) {
  return (
    <Pressable
      disabled={!onPress}
      onPress={() => {
        tap();
        onPress?.();
      }}
      style={({ pressed }) => [st.card, st.stat, pressed && { borderColor: '#BFD3FE' }]}
      accessibilityRole={onPress ? 'link' : undefined}
    >
      <View style={st.statHead}>
        <Text style={st.statLabel} numberOfLines={1}>{l}</Text>
        <View style={st.iconTile}>{icon}</View>
      </View>
      <Text style={[st.statValue, tone === 'ok' && { color: C.ok }, tone === 'warn' && { color: C.warn }]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      {sub ? <Text style={st.statSub} numberOfLines={2}>{sub}</Text> : null}
    </Pressable>
  );
}

function CardHeader({ title, link, onLink }: { title: string; link?: string; onLink?: () => void }) {
  return (
    <View style={st.cardHead}>
      <Text style={st.h2}>{title}</Text>
      {link ? (
        <Pressable onPress={onLink} hitSlop={8} style={st.lnkRow} accessibilityRole="link">
          <Text style={st.lnk}>{link}</Text>
          <ArrowRight size={14} color={C.primary} />
        </Pressable>
      ) : null}
    </View>
  );
}

export default function Home() {
  const router = useRouter();
  const go = useGo();
  const { openAddVehicle } = useShell();
  const { me, can } = useSession();
  const [ask, setAsk] = useState('');
  const [showSteps, setShowSteps] = useState(false);
  const canInv = can('inventory');
  const site = siteUrlOf(me?.tenant);
  const features = me?.tenant?.features || {};

  // AI search: the question is answered on the Inventory page
  // GET /dealer/ai/status → voice: the server can turn speech into text
  const aiStatus = useQuery({ queryKey: ['ai-status'], queryFn: () => api<AiStatus>('/dealer/ai/status'), staleTime: 5 * 60_000, retry: false, enabled: canInv });
  const goAsk = (spoken?: string) => {
    const t = (spoken ?? ask).trim();
    if (!t) return;
    setAsk('');
    router.navigate({ pathname: '/(tabs)/inventory', params: { ask: t } });
  };

  // GET /dealer/dashboard → { vehicles, leads, checklist, recentVehicles, latestLeads … }
  const dash = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Dashboard>('/dealer/dashboard'), enabled: can('dashboard') });
  // GET /dealer/feeds/cargurus/monitor (403 code "cargurus_off" when CarGurus is not switched on)
  const cg = useQuery({ queryKey: ['cg-monitor'], queryFn: () => api<CgMonitor>('/dealer/feeds/cargurus/monitor'), enabled: canInv && features.cargurus !== false });
  // GET /dealer/facebook/quick-config → saved Facebook login (does not wake the server browser)
  const fb = useQuery({ queryKey: ['fb-config'], queryFn: () => api<FbQuickConfig>('/dealer/facebook/quick-config'), enabled: canInv && features.facebook !== false });

  const d = dash.data;
  const v = d?.vehicles;
  const cgOff = cg.error instanceof ApiError && cg.error.status === 403;
  const cgValue = cg.data ? (cg.data.liveCount > 0 ? `${cg.data.liveCount} live` : cg.data.pending ? 'In review' : 'Not sent') : cgOff ? 'Off' : cg.isLoading ? '…' : '—';
  const cgSub = cg.data ? `${cg.data.ready.length} ready · ${cg.data.attention.length} need attention` : cgOff ? 'Not switched on' : cg.error ? 'Could not load' : '';
  const fbOn = !!fb.data?.connection.connected;
  const fbValue = fb.data ? (fbOn ? 'Connected' : fb.data.connection.loginLost ? 'Login lost' : 'Not connected') : fb.isLoading ? '…' : '—';

  const steps = STEP_DEFAULTS.map((def) => ({ ...def, done: !!(d?.checklist || []).find((c) => c.id === def.id)?.done }));
  const doneCount = steps.filter((x) => x.done).length;
  const allDone = doneCount === steps.length;
  const activeIndex = steps.findIndex((x) => !x.done);
  const firstName = (me?.user.name || me?.user.login || '').split(/\s+/)[0];
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' });
  const support = me?.support || {};

  const refreshing = dash.isRefetching || cg.isRefetching || fb.isRefetching;
  const refresh = () => {
    void dash.refetch();
    if (canInv) {
      void cg.refetch();
      void fb.refetch();
    }
  };

  const stepRow = (x: (typeof steps)[number], i: number) => {
    const active = i === activeIndex;
    return (
      <Pressable
        key={x.id}
        disabled={!x.path}
        onPress={() => x.path && go(x.path)}
        style={({ pressed }) => [st.step, active && { backgroundColor: 'rgba(234,241,255,0.6)' }, pressed && { backgroundColor: '#F8FAFC' }]}
      >
        {x.done ? (
          <View style={[st.stepNum, { backgroundColor: '#E8F7EE' }]}>
            <Check size={12} color="#15803D" strokeWidth={3} />
          </View>
        ) : (
          <View style={[st.stepNum, { backgroundColor: active ? C.blue : '#F1F5F9' }]}>
            <Text style={[st.stepNumText, active && { color: '#FFFFFF' }]}>{i + 1}</Text>
          </View>
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[st.stepLabel, x.done && { color: '#526077' }]}>{x.label}</Text>
          <Text style={st.stepDesc} numberOfLines={1}>{x.path ? x.desc : `${x.desc} · on the web portal`}</Text>
        </View>
        {x.path ? (
          active ? (
            <View style={st.startBtn}>
              <Text style={st.startText}>Start</Text>
            </View>
          ) : (
            <Text style={st.lnk}>{x.done ? 'Edit' : 'Open'}</Text>
          )
        ) : null}
      </Pressable>
    );
  };

  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      {/* heading */}
      <Text style={st.today}>{today}</Text>
      <Text style={st.h1}>
        {greeting()}
        {firstName ? `, ${firstName}` : ''}
      </Text>
      <Text style={st.lead}>Here’s what’s happening at {me?.tenant?.name || 'your dealership'} today.</Text>
      <View style={st.actions}>
        {site ? <Button title="View website" variant="secondary" icon={<ExternalLink size={16} color={C.text} />} onPress={() => void Linking.openURL(site).catch(() => undefined)} style={{ flex: 1 }} /> : null}
        {canInv ? <Button title="Add vehicle" icon={<Plus size={16} color="#FFFFFF" />} onPress={openAddVehicle} style={{ flex: 1, backgroundColor: C.blue }} /> : null}
      </View>

      {/* the "Just tell it" AI command bar of the web header */}
      {canInv ? (
        <View style={st.ask}>
          <Sparkles size={18} color="#6D28D9" />
          <TextInput
            value={ask}
            onChangeText={setAsk}
            onSubmitEditing={() => goAsk()}
            placeholder="Ask AI: red SUV under $25,000…"
            placeholderTextColor={C.faint}
            style={st.askInput}
            returnKeyType="search"
            autoCorrect={false}
          />
          <VoiceInputButton
            compact
            available={!!aiStatus.data?.voice}
            title="Ask AI by voice"
            hint="Ask about your inventory — e.g. “red SUV under twenty-five thousand with low miles.”"
            onText={(t) => goAsk(t)}
          />
          <Pressable onPress={() => goAsk()} disabled={!ask.trim()} style={[st.askBtn, !ask.trim() && { opacity: 0.4 }]} accessibilityLabel="Ask AI">
            <Text style={st.askBtnText}>Ask</Text>
          </Pressable>
        </View>
      ) : null}

      {dash.error ? <Notice tone="bad">{(dash.error as Error).message}</Notice> : null}

      {/* website setup */}
      {d && can('dashboard') ? (
        allDone ? (
          <View style={[st.done]}>
            <View style={st.doneRow}>
              <View style={st.doneIcon}>
                <Check size={20} color="#FFFFFF" strokeWidth={2.6} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={st.setupTitle}>Your website setup is complete</Text>
                <Text style={st.setupText}>All {steps.length} setup steps are done. Your website shows every vehicle you publish.</Text>
              </View>
            </View>
            <Pressable onPress={() => setShowSteps((x) => !x)} style={st.reviewBtn} accessibilityRole="button" accessibilityState={{ expanded: showSteps }}>
              <Text style={st.reviewText}>{showSteps ? 'Hide steps' : 'Review steps'}</Text>
              <ChevronDown size={16} color={C.ink} style={{ transform: [{ rotate: showSteps ? '180deg' : '0deg' }] }} />
            </Pressable>
            {showSteps ? <View style={st.stepsBox}>{steps.map(stepRow)}</View> : null}
          </View>
        ) : (
          <View style={[st.card, { padding: 0, overflow: 'hidden' }]}>
            <View style={st.setupHead}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={st.setupTitle}>Finish setting up your website</Text>
                  <Text style={st.setupText}>Follow the steps in order. Your website shows friendly placeholders until each detail is filled in.</Text>
                </View>
                <Text style={st.setupCount}>
                  {doneCount} of {steps.length}
                </Text>
              </View>
              <View style={st.track}>
                <View style={[st.trackFill, { width: `${(doneCount / steps.length) * 100}%` }]} />
              </View>
            </View>
            <View style={{ padding: 6 }}>{steps.map(stepRow)}</View>
          </View>
        )
      ) : null}

      {/* key numbers */}
      {can('dashboard') ? (
        <View style={st.grid}>
          <StatCard
            label="Vehicles for sale"
            icon={<Car size={18} color={C.primary} />}
            value={v ? String(v.published) : '…'}
            sub={v ? `${v.draft} draft${v.draft === 1 ? '' : 's'} · ${v.sold} sold` : undefined}
            onPress={canInv ? () => go('/inventory') : undefined}
          />
          <StatCard
            label="Inquiries · 7 days"
            icon={<Mail size={18} color={C.primary} />}
            value={d ? String(d.leads.last7) : '…'}
            sub={d ? `${d.leads.unread ? `${d.leads.unread} unread` : 'No unread messages'} · ${d.leads.last30} in 30 days` : undefined}
            onPress={can('leads') ? () => go('/leads') : undefined}
          />
          {canInv && features.cargurus !== false ? (
            <StatCard label="CarGurus" icon={<RefreshCw size={18} color={C.primary} />} value={cgValue} sub={cgSub} tone={cg.data?.liveCount ? 'ok' : cg.data?.attention.length ? 'warn' : undefined} onPress={() => go('/cargurus')} />
          ) : null}
          {canInv && features.facebook !== false ? (
            <StatCard
              label="Facebook"
              icon={<Facebook size={18} color={C.primary} />}
              value={fbValue}
              sub={fbOn && fb.data?.connection.fbName ? fb.data.connection.fbName : 'Marketplace posting'}
              tone={fbOn ? 'ok' : fb.data ? 'warn' : undefined}
              onPress={() => go('/facebook')}
            />
          ) : null}
        </View>
      ) : null}

      {/* recently updated vehicles */}
      {d && canInv ? (
        <View style={[st.card, { padding: 0 }]}>
          <CardHeader title="Recently updated vehicles" link="View all" onLink={() => go('/inventory')} />
          {!(d.recentVehicles || []).length ? (
            <View style={{ alignItems: 'center', gap: 12, paddingVertical: 28, paddingHorizontal: 16 }}>
              <Text style={st.muted}>No vehicles yet.</Text>
              <Button title="Add your first vehicle" icon={<Plus size={16} color="#FFFFFF" />} onPress={openAddVehicle} style={{ backgroundColor: C.blue }} />
            </View>
          ) : (
            <View style={{ padding: 6 }}>
              {(d.recentVehicles || []).map((x) => (
                <Pressable key={x.id} onPress={() => router.push({ pathname: '/vehicle/[id]', params: { id: x.id } })} style={({ pressed }) => [st.vrow, pressed && { backgroundColor: '#F8FAFC' }]}>
                  <View style={st.thumb}>
                    {x.images?.[0] ? <Image source={{ uri: mediaUrl(x.images[0]) }} style={{ width: '100%', height: '100%' }} /> : <ImageIcon size={22} color="#526077" />}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={st.vname} numberOfLines={1}>{vehicleName(x)}</Text>
                    <Text style={st.vprice}>{money(x.price)}</Text>
                  </View>
                  <Pill status={x.status} />
                </Pressable>
              ))}
            </View>
          )}
        </View>
      ) : null}

      {/* latest inquiries */}
      {d && can('leads') ? (
        <View style={[st.card, { padding: 0 }]}>
          <CardHeader title="Latest inquiries" link="View all" onLink={() => go('/leads')} />
          {!(d.latestLeads || []).length ? (
            <Text style={[st.muted, { textAlign: 'center', paddingVertical: 24, paddingHorizontal: 16 }]}>No inquiries yet. Messages from your website forms appear here.</Text>
          ) : (
            <View style={{ padding: 6 }}>
              {(d.latestLeads || []).map((l) => (
                <Pressable key={l.id} onPress={() => router.push({ pathname: '/lead/[id]', params: { id: l.id } })} style={({ pressed }) => [st.lrow, pressed && { backgroundColor: '#F8FAFC' }]}>
                  <View style={st.initials}>
                    <Text style={st.initialsText}>{(l.name || '?').slice(0, 2).toUpperCase()}</Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Text style={[st.vname, { fontSize: 14, flex: 1 }]} numberOfLines={1}>{l.name}</Text>
                      <Text style={st.small}>{ago(l.createdAt)}</Text>
                    </View>
                    {l.topic ? <Text style={[st.small, { fontWeight: '600' }]}>{l.topic}</Text> : null}
                    {l.message ? <Text style={st.msg} numberOfLines={1}>“{l.message}”</Text> : null}
                    <View style={{ marginTop: 3 }}>
                      <Pill status={l.status} />
                    </View>
                  </View>
                </Pressable>
              ))}
            </View>
          )}
          {!d.leads.unread ? (
            <View style={st.caught}>
              <Info size={18} color={C.primary} />
              <Text style={[st.small, { flex: 1, fontSize: 13 }]}>You’re all caught up. New messages from your website appear here and are emailed to you.</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* need a hand? */}
      {support.email || support.phone ? (
        <View style={[st.card, { gap: 12 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={[st.iconTile, { width: 40, height: 40 }]}>
              <CircleHelp size={20} color={C.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[st.h2, { fontSize: 15 }]}>Need a hand?</Text>
              <Text style={st.setupText}>Our team can help you with listings, design or Facebook posting.</Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {support.phone ? (
              <Button title="Call support" variant="secondary" icon={<Phone size={16} color={C.text} />} onPress={() => void Linking.openURL(`tel:${String(support.phone).replace(/[^\d+]/g, '')}`)} style={{ flex: 1 }} />
            ) : null}
            {support.email ? (
              <Button title="Contact support" variant="secondary" icon={<Mail size={16} color={C.text} />} onPress={() => void Linking.openURL(`mailto:${support.email}`)} style={{ flex: 1 }} />
            ) : null}
          </View>
        </View>
      ) : null}
    </Screen>
  );
}

const st = StyleSheet.create({
  today: { fontSize: 13, fontWeight: '500', color: '#526077' },
  h1: { fontSize: 26, fontWeight: '700', color: C.ink, letterSpacing: -0.5, marginTop: 2 },
  lead: { fontSize: 15, color: '#526077', marginTop: 4 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14, marginBottom: 16 },
  ask: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: C.line, borderRadius: 10, paddingLeft: 12, paddingRight: 6, height: 48, marginBottom: 16, ...SHADOW },
  askInput: { flex: 1, minWidth: 0, fontSize: 15, color: C.ink, paddingVertical: 0 },
  askBtn: { backgroundColor: '#6D28D9', borderRadius: R.sm, paddingHorizontal: 14, height: 36, alignItems: 'center', justifyContent: 'center' },
  askBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  card: { backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 16, marginBottom: 16, ...SHADOW },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: C.line },
  h2: { flex: 1, fontSize: 17, fontWeight: '700', color: C.ink },
  lnkRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  lnk: { fontSize: 13, fontWeight: '600', color: C.primary },
  muted: { fontSize: 14, color: '#526077' },
  small: { fontSize: 12, color: '#526077' },
  setupHead: { padding: 16, gap: 12, borderBottomWidth: 1, borderBottomColor: C.line },
  setupTitle: { fontSize: 15, fontWeight: '700', color: C.ink },
  setupText: { fontSize: 13, color: '#526077', marginTop: 2, lineHeight: 19 },
  setupCount: { fontSize: 14, fontWeight: '700', color: C.ink },
  track: { height: 6, borderRadius: 3, backgroundColor: '#EEF2F7', overflow: 'hidden' },
  trackFill: { height: '100%', borderRadius: 3, backgroundColor: C.blue },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: R.sm, paddingHorizontal: 8, paddingVertical: 10 },
  stepNum: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  stepNumText: { fontSize: 11, fontWeight: '700', color: '#526077' },
  stepLabel: { fontSize: 14, fontWeight: '600', color: C.ink },
  stepDesc: { fontSize: 12, color: '#526077' },
  startBtn: { backgroundColor: C.blue, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 4 },
  startText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600' },
  done: { borderRadius: 14, borderWidth: 1, borderColor: '#BBE5CB', backgroundColor: '#E8F7EE', padding: 16, marginBottom: 16, gap: 12, overflow: 'hidden' },
  doneRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  doneIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#15803D', alignItems: 'center', justifyContent: 'center' },
  reviewBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 40, borderRadius: R.sm, borderWidth: 1, borderColor: C.lineStrong, backgroundColor: '#FFFFFF' },
  reviewText: { fontSize: 14, fontWeight: '600', color: C.ink },
  stepsBox: { backgroundColor: '#FFFFFF', borderRadius: 10, padding: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 16 },
  stat: { width: '47%', flexGrow: 1, gap: 8, marginBottom: 0 },
  statHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  statLabel: { flex: 1, fontSize: 13, fontWeight: '600', color: '#526077' },
  iconTile: { width: 34, height: 34, borderRadius: 9, backgroundColor: '#EAF1FF', alignItems: 'center', justifyContent: 'center' },
  statValue: { fontSize: 28, fontWeight: '700', color: C.ink, letterSpacing: -0.5 },
  statSub: { fontSize: 13, color: '#526077' },
  vrow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 10, padding: 10 },
  thumb: { width: 72, height: 52, borderRadius: R.sm, borderWidth: 1, borderColor: C.line, backgroundColor: '#F8FAFC', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  vname: { fontSize: 15, fontWeight: '600', color: C.ink },
  vprice: { fontSize: 14, color: '#526077', marginTop: 2 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start' },
  pillDot: { width: 6, height: 6, borderRadius: 3 },
  pillText: { fontSize: 12, fontWeight: '600' },
  lrow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, borderRadius: 10, padding: 10 },
  initials: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#EAF1FF', alignItems: 'center', justifyContent: 'center' },
  initialsText: { fontSize: 13, fontWeight: '700', color: C.primary },
  msg: { fontSize: 13, color: C.ink },
  caught: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginHorizontal: 16, marginBottom: 16, borderRadius: 10, borderWidth: 1, borderColor: C.line, backgroundColor: '#F8FAFC', padding: 12 },
});
