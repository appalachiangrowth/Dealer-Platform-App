import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Brush, Check, CheckCircle2, Clock, FilePlus2, LayoutTemplate, Mail, MessageCircle, Monitor, Moon, Palette, PanelTop, Phone, Plus, Send, Sparkles, Sun, X,
} from 'lucide-react-native';
import { api, ApiError } from '../lib/api';
import { C, R, SHADOW } from '../lib/theme';
import { Button, ErrorView, Field, Input, Loading, Notice, Screen, Select, notify, tap } from '../components/ui';

/**
 * Themes & Designs › "Add Pages" and "Add Custom Design / Theme" — the web portal's DesignRequests
 * (dealer-portal/components/DesignRequests.tsx, /dealer/design/pages and /dealer/design/custom), same API:
 *   GET  /dealer/design-requests → { items, support, contact }
 *   POST /dealer/design-requests { requestCategory: ADD_PAGE | CUSTOM_THEME, … }
 * A dealer asks the platform team for a new page, or a custom theme / section / colors & fonts / header & footer;
 * the team builds it and the status and replies show under "My requests". (Pages are built and published by the
 * platform team — the page editor itself is in the Platform Admin, like on the web.)
 */
type Category = 'ADD_PAGE' | 'CUSTOM_THEME';
type Status = 'NEW' | 'IN_REVIEW' | 'IN_PROGRESS' | 'COMPLETED' | 'DECLINED';
type Contact = 'PORTAL' | 'EMAIL' | 'PHONE';
type DesignRequest = {
  id: string;
  requestCategory: Category;
  designAreas: string[];
  pageSlug: string;
  layoutStyle: string;
  requestedSections: string[];
  title: string;
  targetPage: string;
  description: string;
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
const LAYOUTS = [
  { id: 'CLEAN_INFO', label: 'Clean informational', desc: 'Easy-to-read text and pictures' },
  { id: 'LEAD_FOCUSED', label: 'Conversion / lead-focused', desc: 'Built around a form or call to action' },
  { id: 'MEDIA_GALLERY', label: 'Media & gallery heavy', desc: 'Big photos, galleries and video' },
  { id: 'MATCH_SITE', label: 'Match my existing site', desc: 'Same look as the rest of your website' },
];
const SECTIONS = ['Hero Banner', 'Image + Text Blocks', 'Interactive Form / Lead Capture', 'FAQ Accordion', 'Testimonials / Reviews', 'Pricing / Packages Cards', 'Video Embed', 'Location / Hours Map'];
const PAGE_IDEAS = ['Service Department', 'Warranty & Protection', 'Customer Reviews', 'Meet Our Team', 'Custom Landing Page'];
const AREAS: { id: string; label: string; desc: string; Icon: React.ComponentType<{ size?: number; color?: string }> }[] = [
  { id: 'FULL_THEME', label: 'Full custom theme', desc: 'A bespoke website design made for your brand', Icon: Sparkles },
  { id: 'NEW_SECTION', label: 'Add new section to an existing page', desc: 'A new block on Home, Inventory, About…', Icon: LayoutTemplate },
  { id: 'COLORS_TYPOGRAPHY', label: 'Color scheme & typography', desc: 'Brand colors, light / dark look, fonts', Icon: Palette },
  { id: 'HEADER_FOOTER', label: 'Header / navigation / footer redesign', desc: 'Logo area, menu, footer layout', Icon: PanelTop },
  { id: 'WIDGET_BANNER', label: 'Custom interactive widget / banner', desc: 'Promo banner, trust badges, video showcase…', Icon: Brush },
];
const TARGET_PAGES = ['Home page', 'Inventory page', 'Vehicle detail page', 'About page', 'Contact page', 'Every page', 'Another page…'];
const FONTS = ['Modern sans-serif', 'Classic serif', 'Bold / condensed', 'Friendly rounded', 'Match my logo'];
const SWATCHES = ['#0F172A', '#1D4ED8', '#0EA5E9', '#0D9488', '#15803D', '#CA8A04', '#F59E0B', '#EA580C', '#DC2626', '#BE185D', '#7C3AED', '#475569'];
const HEX6 = /^#[0-9a-f]{6}$/i;

const fmtDate = (s: string) => new Date(s).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

/* ───────────────── sub-menu: Theme & colors | Add Pages | Add Custom Design / Theme ───────────────── */
const TABS = [
  { path: '/design', label: 'Theme & colors', Icon: Palette },
  { path: '/design/pages', label: 'Add Pages', Icon: FilePlus2 },
  { path: '/design/custom', label: 'Add Custom Design / Theme', Icon: Sparkles },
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

/* ───────────────── small pieces ───────────────── */
function Label({ children, required, right }: { children: React.ReactNode; required?: boolean; right?: React.ReactNode }) {
  return (
    <View style={st.labelRow}>
      <Text style={st.label}>
        {children}
        {required ? <Text style={{ color: '#DC2626' }}> *</Text> : null}
      </Text>
      {right}
    </View>
  );
}

type ContactState = { pref: Contact; email: string; phone: string };
function useContact(data: Data | undefined) {
  const [contact, setContact] = useState<ContactState>({ pref: 'PORTAL', email: '', phone: '' });
  useEffect(() => {
    if (data?.contact) setContact((c) => ({ ...c, email: c.email || data.contact.email || '', phone: c.phone || data.contact.phone || '' }));
  }, [data?.contact]);
  return [contact, setContact] as const;
}
function ContactFields({ contact, setContact }: { contact: ContactState; setContact: (c: ContactState) => void }) {
  return (
    <View>
      <Label>Preferred contact method</Label>
      <View style={st.segRow}>
        {(
          [
            ['PORTAL', 'In the app', MessageCircle],
            ['EMAIL', 'Email', Mail],
            ['PHONE', 'Phone call', Phone],
          ] as const
        ).map(([v, label, Icon]) => {
          const on = contact.pref === v;
          return (
            <Pressable
              key={v}
              onPress={() => {
                tap();
                setContact({ ...contact, pref: v });
              }}
              style={[st.segItem, on && st.segItemOn]}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
            >
              <Icon size={14} color={on ? C.primary : '#475569'} />
              <Text style={[st.segItemText, on && { color: C.primary }]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={{ marginTop: 12 }}>
        <Field label={contact.pref === 'EMAIL' ? 'Email *' : 'Email'}>
          <Input value={contact.email} onChangeText={(t) => setContact({ ...contact, email: t })} maxLength={160} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} placeholder="you@dealership.com" />
        </Field>
        <Field label={contact.pref === 'PHONE' ? 'Phone *' : 'Phone'}>
          <Input value={contact.phone} onChangeText={(t) => setContact({ ...contact, phone: t })} maxLength={40} keyboardType="phone-pad" placeholder="+1 555 123 4567" />
        </Field>
      </View>
    </View>
  );
}

function CheckBox({ on }: { on: boolean }) {
  return <View style={[st.check, on && st.checkOn]}>{on ? <Check size={12} color="#FFFFFF" strokeWidth={3} /> : null}</View>;
}

/* ───────────────── Add Pages ───────────────── */
const EMPTY_PAGE = { title: '', slug: '', slugEdited: false, layoutStyle: 'MATCH_SITE', sections: ['Hero Banner'] as string[], custom: '', contentNotes: '', referenceUrl: '' };

function PageForm({ data, onSent }: { data: Data | undefined; onSent: () => void }) {
  const [f, setF] = useState(EMPTY_PAGE);
  const [contact, setContact] = useContact(data);
  const [err, setErr] = useState('');
  const setTitle = (title: string) => setF((x) => ({ ...x, title, slug: x.slugEdited ? x.slug : slugify(title) }));
  const toggle = (sec: string) => setF((x) => ({ ...x, sections: x.sections.includes(sec) ? x.sections.filter((y) => y !== sec) : [...x.sections, sec] }));
  const addCustom = () => {
    const v = f.custom.trim().slice(0, 60);
    if (!v) return;
    setF((x) => ({ ...x, custom: '', sections: x.sections.some((y) => y.toLowerCase() === v.toLowerCase()) ? x.sections : [...x.sections, v] }));
  };
  const customs = f.sections.filter((x) => !SECTIONS.includes(x));

  const send = useMutation({
    mutationFn: () =>
      api('/dealer/design-requests', {
        method: 'POST',
        body: {
          requestCategory: 'ADD_PAGE',
          title: f.title,
          pageSlug: f.slug,
          layoutStyle: f.layoutStyle,
          requestedSections: f.sections,
          contentNotes: f.contentNotes,
          referenceUrl: f.referenceUrl,
          contactPreference: contact.pref,
          contactEmail: contact.email,
          contactPhone: contact.phone,
        },
      }),
    onSuccess: () => {
      notify(true);
      setF(EMPTY_PAGE);
      onSent();
      Alert.alert('Page request sent', 'The platform team will review it and reply here under My requests.');
    },
    onError: (e) => {
      notify(false);
      setErr((e as Error).message);
    },
  });
  const submit = () => {
    setErr('');
    if (f.title.trim().length < 3) return setErr('Enter the page title, e.g. "Service Department".');
    if (!f.sections.length) return setErr('Check at least one section the page should have.');
    if (f.contentNotes.trim().length < 10) return setErr('Tell us what the page should say in "Page content & copy notes".');
    if (contact.pref === 'EMAIL' && !contact.email.trim()) return setErr('Enter your email, or choose another contact method.');
    if (contact.pref === 'PHONE' && !contact.phone.trim()) return setErr('Enter your phone number, or choose another contact method.');
    send.mutate();
  };

  return (
    <View style={[st.form, { borderTopColor: '#3B82F6' }]}>
      <Label required>Page title</Label>
      <Input value={f.title} onChangeText={setTitle} maxLength={120} placeholder="e.g. Service Department" />
      <View style={st.ideas}>
        {PAGE_IDEAS.map((x) => (
          <Pressable key={x} onPress={() => setTitle(x)} style={st.idea}>
            <Text style={st.ideaText}>{x}</Text>
          </Pressable>
        ))}
      </View>

      <View style={{ marginTop: 16 }}>
        <Label>Page address (slug idea)</Label>
        <View style={st.slugBox}>
          <Text style={st.slugPre}>/</Text>
          <TextInput
            value={f.slug}
            onChangeText={(t) => setF({ ...f, slug: slugify(t) || t.toLowerCase().slice(0, 60), slugEdited: true })}
            maxLength={60}
            placeholder="service-department"
            placeholderTextColor={C.faint}
            autoCapitalize="none"
            autoCorrect={false}
            style={st.slugInput}
          />
        </View>
        <Text style={st.hint}>Where the page will live on your website.</Text>
      </View>

      <View style={{ marginTop: 18 }}>
        <Label required>Page style / layout</Label>
        <View style={{ gap: 8 }}>
          {LAYOUTS.map((l) => {
            const on = f.layoutStyle === l.id;
            return (
              <Pressable key={l.id} onPress={() => setF({ ...f, layoutStyle: l.id })} style={[st.choice, on && st.choiceOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                <Text style={st.choiceTitle}>{l.label}</Text>
                <Text style={st.choiceText}>{l.desc}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ marginTop: 18 }}>
        <Label required right={<Text style={st.hint}>{f.sections.length} selected</Text>}>
          Sections needed inside this page
        </Label>
        <View style={{ gap: 8 }}>
          {SECTIONS.map((x) => {
            const on = f.sections.includes(x);
            return (
              <Pressable key={x} onPress={() => toggle(x)} style={[st.checkRow, on && st.checkRowOn]} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                <CheckBox on={on} />
                <Text style={st.checkText}>{x}</Text>
              </Pressable>
            );
          })}
        </View>
        {customs.length ? (
          <View style={[st.ideas, { marginTop: 10 }]}>
            {customs.map((x) => (
              <Pressable key={x} onPress={() => toggle(x)} style={st.customTag} accessibilityLabel={`Remove ${x}`}>
                <Text style={st.customTagText}>{x}</Text>
                <X size={12} color="#FFFFFF" />
              </Pressable>
            ))}
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
          <Input value={f.custom} onChangeText={(t) => setF({ ...f, custom: t })} onSubmitEditing={addCustom} maxLength={60} placeholder="Another section, e.g. Financing calculator" style={{ flex: 1 }} returnKeyType="done" />
          <Button title="Add" variant="secondary" icon={<Plus size={16} color={C.text} />} onPress={addCustom} disabled={!f.custom.trim()} />
        </View>
      </View>

      <View style={{ marginTop: 18 }}>
        <Field label="Page content & copy notes *" hint="Headlines, text, services, prices, opening hours — anything that should be on the page.">
          <Input
            multiline
            value={f.contentNotes}
            onChangeText={(t) => setF({ ...f, contentNotes: t })}
            maxLength={5000}
            placeholder="e.g. Headline: Expert service for every make. List: oil change $39, brakes from $129…"
            style={{ minHeight: 130 }}
          />
        </Field>
        <Field label="Reference URL (optional)" hint="A page you like the look of.">
          <Input value={f.referenceUrl} onChangeText={(t) => setF({ ...f, referenceUrl: t })} maxLength={500} keyboardType="url" autoCapitalize="none" autoCorrect={false} placeholder="https://" />
        </Field>
      </View>

      <ContactFields contact={contact} setContact={setContact} />
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Text style={[st.hint, { marginBottom: 10 }]}>You will see the team’s reply and progress under My requests.</Text>
      <Button title="Request this page" icon={<Send size={16} color="#FFFFFF" />} onPress={submit} loading={send.isPending} />
    </View>
  );
}

/* ───────────────── Add Custom Design / Theme ───────────────── */
const EMPTY_CUSTOM = { areas: ['FULL_THEME'] as string[], targetPage: TARGET_PAGES[0], otherTarget: '', title: '', description: '', referenceUrl: '', primary: '#1D4ED8', accent: '#F59E0B', mode: 'either', font: '' };

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const valid = HEX6.test(value);
  return (
    <View style={{ marginBottom: 14 }}>
      <Label>{label}</Label>
      <View style={st.colorRow}>
        <View style={[st.colorSwatch, { backgroundColor: valid ? value : '#FFFFFF' }]} />
        <TextInput
          value={value}
          onChangeText={(t) => onChange(t.trim().toUpperCase().slice(0, 7))}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={7}
          placeholder="#1D4ED8"
          placeholderTextColor={C.faint}
          style={st.colorInput}
        />
      </View>
      {!valid && value ? <Text style={[st.hint, { color: '#DC2626' }]}>Use a hex code like #1D4ED8.</Text> : null}
      <View style={[st.ideas, { marginTop: 8 }]}>
        {SWATCHES.map((c) => (
          <Pressable key={c} onPress={() => onChange(c)} style={[st.dotSwatch, { backgroundColor: c }, value.toUpperCase() === c && st.dotSwatchOn]} accessibilityLabel={`${label} ${c}`} />
        ))}
      </View>
    </View>
  );
}

function CustomForm({ data, onSent }: { data: Data | undefined; onSent: () => void }) {
  const [f, setF] = useState(EMPTY_CUSTOM);
  const [contact, setContact] = useContact(data);
  const [err, setErr] = useState('');
  const has = (a: string) => f.areas.includes(a);
  const toggle = (a: string) => setF((x) => ({ ...x, areas: x.areas.includes(a) ? x.areas.filter((y) => y !== a) : [...x.areas, a] }));
  const target = f.targetPage === 'Another page…' ? f.otherTarget : f.targetPage;

  const send = useMutation({
    mutationFn: () =>
      api('/dealer/design-requests', {
        method: 'POST',
        body: {
          requestCategory: 'CUSTOM_THEME',
          designAreas: f.areas,
          title: f.title,
          targetPage: has('NEW_SECTION') ? target : '',
          description: f.description,
          colorPreferences: has('COLORS_TYPOGRAPHY') ? { primary: f.primary, accent: f.accent, mode: f.mode, font: f.font } : undefined,
          referenceUrl: f.referenceUrl,
          contactPreference: contact.pref,
          contactEmail: contact.email,
          contactPhone: contact.phone,
        },
      }),
    onSuccess: () => {
      notify(true);
      setF(EMPTY_CUSTOM);
      onSent();
      Alert.alert('Design request sent', 'The platform team will review it and reply here under My requests.');
    },
    onError: (e) => {
      notify(false);
      setErr((e as Error).message);
    },
  });
  const submit = () => {
    setErr('');
    if (!f.areas.length) return setErr('Choose what you would like to customize.');
    if (f.title.trim().length < 3) return setErr('Give your request a short title / summary.');
    if (f.description.trim().length < 10) return setErr('Describe what you want in the design brief.');
    if (has('NEW_SECTION') && !target.trim()) return setErr('Choose the page the new section should go on.');
    if (has('COLORS_TYPOGRAPHY') && (!HEX6.test(f.primary) || !HEX6.test(f.accent))) return setErr('Use hex codes like #1D4ED8 for the colors.');
    if (contact.pref === 'EMAIL' && !contact.email.trim()) return setErr('Enter your email, or choose another contact method.');
    if (contact.pref === 'PHONE' && !contact.phone.trim()) return setErr('Enter your phone number, or choose another contact method.');
    send.mutate();
  };

  return (
    <View style={[st.form, { borderTopColor: '#10B981' }]}>
      <Label required right={<Text style={st.hint}>Choose one or more</Text>}>
        What would you like to customize?
      </Label>
      <View style={{ gap: 8 }}>
        {AREAS.map((a) => {
          const on = has(a.id);
          return (
            <Pressable key={a.id} onPress={() => toggle(a.id)} style={[st.area, on && st.areaOn]} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
              <View style={[st.areaIcon, on && { backgroundColor: '#059669' }]}>
                <a.Icon size={16} color={on ? '#FFFFFF' : '#475569'} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={st.choiceTitle}>{a.label}</Text>
                <Text style={st.choiceText}>{a.desc}</Text>
              </View>
              <View style={[st.check, on && { backgroundColor: '#059669', borderColor: '#059669' }]}>{on ? <Check size={12} color="#FFFFFF" strokeWidth={3} /> : null}</View>
            </Pressable>
          );
        })}
      </View>

      {has('NEW_SECTION') ? (
        <View style={st.sub}>
          <Field label="Which page should the new section go on?">
            <Select value={f.targetPage} options={TARGET_PAGES} onChange={(x) => setF({ ...f, targetPage: x })} title="Page" />
          </Field>
          {f.targetPage === 'Another page…' ? <Input value={f.otherTarget} onChangeText={(t) => setF({ ...f, otherTarget: t })} maxLength={120} placeholder="Which page?" /> : null}
        </View>
      ) : null}

      {has('COLORS_TYPOGRAPHY') ? (
        <View style={st.sub}>
          <ColorField label="Primary color" value={f.primary} onChange={(v) => setF({ ...f, primary: v })} />
          <ColorField label="Accent color" value={f.accent} onChange={(v) => setF({ ...f, accent: v })} />
          <Label>Light or dark look</Label>
          <View style={[st.segRow, { marginBottom: 14 }]}>
            {(
              [
                ['light', 'Light', Sun],
                ['dark', 'Dark', Moon],
                ['either', 'Either', Monitor],
              ] as const
            ).map(([v, l, Icon]) => {
              const on = f.mode === v;
              return (
                <Pressable key={v} onPress={() => setF({ ...f, mode: v })} style={[st.segItem, on && { backgroundColor: '#059669' }]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                  <Icon size={14} color={on ? '#FFFFFF' : '#475569'} />
                  <Text style={[st.segItemText, on && { color: '#FFFFFF' }]}>{l}</Text>
                </Pressable>
              );
            })}
          </View>
          <Field label="Font style">
            <Input value={f.font} onChangeText={(t) => setF({ ...f, font: t })} maxLength={60} placeholder="e.g. Modern sans-serif" />
          </Field>
          <View style={[st.ideas, { marginTop: -6 }]}>
            {FONTS.map((x) => (
              <Pressable key={x} onPress={() => setF({ ...f, font: x })} style={[st.idea, { backgroundColor: '#ECFDF5' }]}>
                <Text style={[st.ideaText, { color: '#047857' }]}>{x}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      <View style={{ marginTop: 18 }}>
        <Field label="Title / summary *">
          <Input value={f.title} onChangeText={(t) => setF({ ...f, title: t })} maxLength={120} placeholder="e.g. Premium dark theme with our red brand color" />
        </Field>
        <Field label="Target pages & detailed design brief *" hint="Which pages, layout, colors, animations, how a section should behave — the more the better.">
          <Input
            multiline
            value={f.description}
            onChangeText={(t) => setF({ ...f, description: t })}
            maxLength={5000}
            placeholder="e.g. Home page: full-width video of our lot at the top, then featured trucks…"
            style={{ minHeight: 130 }}
          />
        </Field>
        <Field label="Reference / inspiration URLs (optional)" hint="One link per line, up to 5.">
          <Input multiline value={f.referenceUrl} onChangeText={(t) => setF({ ...f, referenceUrl: t })} maxLength={2600} autoCapitalize="none" autoCorrect={false} placeholder={'https://\nhttps://'} style={{ minHeight: 80 }} />
        </Field>
      </View>

      <ContactFields contact={contact} setContact={setContact} />
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Text style={[st.hint, { marginBottom: 10 }]}>You will see the team’s reply and progress under My requests.</Text>
      <Button title="Send design request" variant="success" icon={<Send size={16} color="#FFFFFF" />} onPress={submit} loading={send.isPending} />
    </View>
  );
}

/* ───────────────── side cards ───────────────── */
function SupportCard({ data }: { data: Data | undefined }) {
  const s = data?.support;
  const open = (url: string) => void Linking.openURL(url).catch(() => Alert.alert('Could not open', url));
  return (
    <View style={st.support}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Sparkles size={16} color="#FCD34D" />
        <Text style={st.supportTitle}>Need to discuss directly?</Text>
      </View>
      <Text style={st.supportText}>{s?.note || 'Talk to the platform team about your idea — we are happy to help you plan it.'}</Text>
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
      {data && !s?.email && !s?.phone ? <Text style={[st.supportText, { marginTop: 10 }]}>Send a request with the form — the team replies here.</Text> : null}
    </View>
  );
}

function HowItWorks() {
  return (
    <View style={st.card}>
      <Text style={st.cardTitle}>How it works</Text>
      {[
        ['Send your request', 'Describe what you would like added.'],
        ['We review it', 'The team checks it and may ask questions.'],
        ['We build it', 'You can follow the progress below.'],
        ['It goes live', 'Your website is updated — nothing to install.'],
      ].map(([t, d], i) => (
        <View key={t} style={{ flexDirection: 'row', gap: 12, marginTop: 12 }}>
          <View style={st.stepNum}>
            <Text style={st.stepNumText}>{i + 1}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={st.stepTitle}>{t}</Text>
            <Text style={st.hint}>{d}</Text>
          </View>
        </View>
      ))}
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
        <View style={[st.ideas, { marginTop: 10 }]}>
          {(
            [
              ['all', `All (${all.length})`, '#0F172A'],
              ['ADD_PAGE', `Pages (${count('ADD_PAGE')})`, '#2563EB'],
              ['CUSTOM_THEME', `Custom design (${count('CUSTOM_THEME')})`, '#059669'],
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
        return (
          <View key={r.id} style={[st.req, { borderLeftColor: page ? '#3B82F6' : '#10B981' }]}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={st.reqTitle}>{r.title}</Text>
                <View style={[st.kind, { backgroundColor: page ? '#DBEAFE' : '#D1FAE5' }]}>
                  <Text style={[st.kindText, { color: page ? '#1D4ED8' : '#047857' }]}>{page ? 'Add Page' : 'Custom Theme'}</Text>
                </View>
              </View>
              <View style={[st.status, { backgroundColor: s.bg }]}>
                {r.status === 'COMPLETED' ? <CheckCircle2 size={12} color={s.fg} /> : <Clock size={12} color={s.fg} />}
                <Text style={[st.statusText, { color: s.fg }]}>{s.label}</Text>
              </View>
            </View>
            <Text style={[st.hint, { marginTop: 4 }]}>
              {page && r.pageSlug ? `/${r.pageSlug} · ` : ''}
              {!page && r.designAreas?.length ? `${r.designAreas.map((a) => AREAS.find((x) => x.id === a)?.label || a).join(', ')} · ` : ''}
              Sent {fmtDate(r.createdAt)}
              {r.updatedAt !== r.createdAt ? ` · Updated ${fmtDate(r.updatedAt)}` : ''}
            </Text>
            {s.step > 0 ? (
              <View style={st.steps}>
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

  if (q.isLoading) return <Loading />;
  if (q.error && !(q.error instanceof ApiError && q.error.status === 403)) return <ErrorView message={(q.error as Error).message} onRetry={() => void q.refetch()} />;
  const denied = q.error instanceof ApiError && q.error.status === 403;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <Screen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
        <DesignSubNav />
        <Text style={[st.eyebrow, { color: mode === 'pages' ? C.primary : '#047857' }]}>Themes & Designs</Text>
        <Text style={st.h1}>{mode === 'pages' ? 'Add a new page' : 'Add a custom design / theme'}</Text>
        <Text style={st.lead}>
          {mode === 'pages'
            ? 'Ask for a brand-new page on your website — a service department, warranty info, reviews, your team or a landing page. We build it and let you know when it is live.'
            : 'Ask for a bespoke theme for your brand, a new section on an existing page, new colors and fonts, or a redesigned header, menu or footer.'}
        </Text>
        {denied ? (
          <Notice tone="warn">Your login does not have the “Design & colors” permission. Ask your dealership admin.</Notice>
        ) : (
          <>
            {mode === 'pages' ? <PageForm data={q.data} onSent={reload} /> : <CustomForm data={q.data} onSent={reload} />}
            <SupportCard data={q.data} />
            <HowItWorks />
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
  form: { backgroundColor: '#FFFFFF', borderRadius: R.lg, borderWidth: 1, borderColor: '#E2E8F0', borderTopWidth: 4, padding: 16, marginBottom: 14, ...SHADOW },
  labelRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginBottom: 8 },
  label: { fontSize: 12, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5, flexShrink: 1 },
  hint: { fontSize: 12, color: C.muted, lineHeight: 17 },
  ideas: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  idea: { backgroundColor: '#EFF6FF', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3, marginTop: 8 },
  ideaText: { fontSize: 11, fontWeight: '500', color: C.primary },
  slugBox: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: C.lineStrong, borderRadius: R.sm, backgroundColor: '#FFFFFF', minHeight: 46 },
  slugPre: { paddingLeft: 12, fontSize: 15, color: C.faint, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
  slugInput: { flex: 1, paddingHorizontal: 4, fontSize: 15, color: C.ink, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
  choice: { borderWidth: 1, borderColor: '#E2E8F0', borderRadius: R.md, paddingHorizontal: 12, paddingVertical: 10 },
  choiceOn: { borderColor: '#2563EB', backgroundColor: 'rgba(239,246,255,0.7)', borderWidth: 2, paddingHorizontal: 11, paddingVertical: 9 },
  choiceTitle: { fontSize: 14, fontWeight: '700', color: C.ink },
  choiceText: { fontSize: 12, color: C.muted, marginTop: 1 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#E2E8F0', borderRadius: R.sm, paddingHorizontal: 12, minHeight: 42 },
  checkRowOn: { borderColor: '#3B82F6', backgroundColor: 'rgba(239,246,255,0.6)' },
  checkText: { fontSize: 14, color: C.ink, flex: 1 },
  check: { width: 18, height: 18, borderRadius: 4, borderWidth: 1, borderColor: '#CBD5E1', alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: '#2563EB', borderColor: '#2563EB' },
  customTag: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#2563EB', borderRadius: 999, paddingLeft: 10, paddingRight: 8, paddingVertical: 4 },
  customTagText: { fontSize: 12, fontWeight: '600', color: '#FFFFFF' },
  segRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, padding: 4, borderRadius: R.sm, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#F8FAFC', alignSelf: 'flex-start' },
  segItem: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 6 },
  segItemOn: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F0' },
  segItemText: { fontSize: 13, fontWeight: '500', color: '#475569' },
  area: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, borderWidth: 1, borderColor: '#E2E8F0', borderRadius: R.md, padding: 12 },
  areaOn: { borderColor: '#059669', backgroundColor: 'rgba(236,253,245,0.6)', borderWidth: 2, padding: 11 },
  areaIcon: { width: 36, height: 36, borderRadius: R.sm, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  sub: { marginTop: 14, borderRadius: R.md, borderWidth: 1, borderColor: '#D1FAE5', backgroundColor: 'rgba(236,253,245,0.4)', padding: 14 },
  colorRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: C.lineStrong, borderRadius: R.sm, backgroundColor: '#FFFFFF', paddingHorizontal: 8, minHeight: 46 },
  colorSwatch: { width: 32, height: 28, borderRadius: 6, borderWidth: 1, borderColor: '#E2E8F0' },
  colorInput: { flex: 1, fontSize: 15, color: C.ink, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
  dotSwatch: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: '#E2E8F0' },
  dotSwatchOn: { borderWidth: 3, borderColor: C.ink },
  support: { borderRadius: R.lg, backgroundColor: '#0F172A', padding: 16, marginBottom: 14, gap: 8 },
  supportTitle: { fontSize: 14, fontWeight: '600', color: '#FFFFFF' },
  supportText: { fontSize: 13, color: '#CBD5E1', lineHeight: 19 },
  supportBtn: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: R.md, backgroundColor: 'rgba(255,255,255,0.1)', paddingHorizontal: 12, minHeight: 44 },
  supportBtnText: { fontSize: 14, fontWeight: '500', color: '#FFFFFF', flexShrink: 1 },
  card: { backgroundColor: '#FFFFFF', borderRadius: R.lg, borderWidth: 1, borderColor: '#E2E8F0', padding: 16, marginBottom: 14, ...SHADOW },
  cardTitle: { fontSize: 15, fontWeight: '600', color: C.ink },
  stepNum: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#EFF6FF', alignItems: 'center', justifyContent: 'center' },
  stepNumText: { fontSize: 12, fontWeight: '700', color: C.primary },
  stepTitle: { fontSize: 14, fontWeight: '700', color: '#1E293B' },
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
