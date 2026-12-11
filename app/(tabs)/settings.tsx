import React, { useEffect, useState } from 'react';
import { Alert, Image, KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Upload } from 'lucide-react-native';
import { api, ApiError, mediaUrl, uploadPhoto } from '../../src/lib/api';
import { useSession } from '../../src/lib/session';
import { C, R } from '../../src/lib/theme';
import type { Hours, SettingsAnswer } from '../../src/lib/types';
import { Button, ErrorView, Field, Input, Loading, Notice, PageHeader, Screen, TitledCard, notify } from '../../src/components/ui';
import { useGo } from '../../src/components/DealerShell';
import { fullHours, HoursEditor, hoursProblems } from '../../src/components/HoursEditor';

/** Business details synced with GET / PATCH /dealer/settings (backend/src/tenants/settings.fields.ts) */
type Form = { name: string; phone: string; email: string; siteUrl: string; street: string; city: string; state: string; zip: string; logo: string; defaultProcessingFee: string; hours: Required<Hours> };
const TEXT_KEYS = ['name', 'phone', 'email', 'siteUrl', 'street', 'city', 'state', 'zip', 'logo', 'defaultProcessingFee'] as const;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function formFrom(a: SettingsAnswer): Form {
  const s = a.settings;
  const t = (k: (typeof TEXT_KEYS)[number]) => (typeof s[k] === 'string' ? (s[k] as string) : '');
  return { name: t('name'), phone: t('phone'), email: t('email'), siteUrl: t('siteUrl'), street: t('street'), city: t('city'), state: t('state'), zip: t('zip'), logo: t('logo'), defaultProcessingFee: t('defaultProcessingFee'), hours: fullHours(s.hours) };
}

export default function BusinessTab() {
  const qc = useQueryClient();
  const go = useGo();
  const { reload, can } = useSession();
  const [form, setForm] = useState<Form | null>(null);
  const [saved, setSaved] = useState<Form | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({});
  const [logoPct, setLogoPct] = useState<number | null>(null);

  const q = useQuery({ queryKey: ['settings'], queryFn: () => api<SettingsAnswer>('/dealer/settings') });
  const data = q.data;
  useEffect(() => {
    if (!data) return;
    const f = formFrom(data);
    setForm(f);
    setSaved(f);
  }, [data]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setForm((f) => (f ? { ...f, [k]: v } : f));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const dirtyKeys = (f: Form, base: Form) => (Object.keys(f) as (keyof Form)[]).filter((k) => JSON.stringify(f[k]) !== JSON.stringify(base[k]));
  const dirty = !!form && !!saved && dirtyKeys(form, saved).length > 0;

  // PATCH /dealer/settings — only the changed keys are sent; the answer is the same shape as GET
  const save = useMutation({
    mutationFn: (patch: Record<string, unknown>) => api<SettingsAnswer>('/dealer/settings', { method: 'PATCH', body: patch }),
    onSuccess: (r) => {
      qc.setQueryData(['settings'], r);
      const f = formFrom(r);
      setForm(f);
      setSaved(f);
      notify(true);
      void reload().catch(() => undefined); // header name / logo
      void qc.invalidateQueries({ queryKey: ['cg-monitor'] });
    },
    onError: (e) => {
      notify(false);
      const err = e as ApiError;
      const fields = (err.data as { fields?: string[] } | null)?.fields;
      Alert.alert('Could not save', fields?.length ? `${err.message}: ${fields.join(', ')}` : err.message);
    },
  });

  const submit = () => {
    if (!form || !saved) return;
    const e: Partial<Record<keyof Form, string>> = {};
    if (!form.name.trim()) e.name = 'Enter your dealership name.';
    if (form.email.trim() && !EMAIL_RE.test(form.email.trim())) e.email = 'This email address does not look right.';
    if (form.siteUrl.trim() && !/^https?:\/\/\S+\.\S+/i.test(form.siteUrl.trim())) e.siteUrl = 'Start the website address with https://';
    if (form.defaultProcessingFee.trim() && !/^\d{1,7}(\.\d{1,2})?$/.test(form.defaultProcessingFee.replace(/[$,\s]/g, ''))) e.defaultProcessingFee = 'Enter the fee as a dollar amount, e.g. 499.';
    const bad = hoursProblems(form.hours);
    if (bad.length) e.hours = `Use HH:MM (24-hour) times for: ${bad.join(', ')}.`;
    setErrors(e);
    if (Object.keys(e).length) {
      notify(false);
      return;
    }
    const patch: Record<string, unknown> = {};
    for (const k of dirtyKeys(form, saved)) patch[k] = typeof form[k] === 'string' ? (form[k] as string).trim() : form[k];
    save.mutate(patch);
  };

  // Logo: POST /dealer/media?folder=site (field "files") → url, then PATCH /dealer/settings { logo }
  const pickLogo = async () => {
    // the system photo picker needs no photo-library permission
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (r.canceled || !r.assets?.length) return;
    const a = r.assets[0];
    setLogoPct(0);
    try {
      const f = await uploadPhoto({ uri: a.uri, name: a.fileName, mimeType: a.mimeType }, { folder: 'site', onProgress: setLogoPct });
      await api<SettingsAnswer>('/dealer/settings', { method: 'PATCH', body: { logo: f.url } });
      // only the logo changes here: text typed in the form but not saved yet stays as it is
      setForm((cur) => (cur ? { ...cur, logo: f.url } : cur));
      setSaved((cur) => (cur ? { ...cur, logo: f.url } : cur));
      notify(true);
      void reload().catch(() => undefined);
    } catch (e) {
      notify(false);
      Alert.alert('Logo not uploaded', (e as Error).message);
    } finally {
      setLogoPct(null);
    }
  };

  if (q.isLoading) return <Loading />;
  if (q.error || !form) {
    const denied = q.error instanceof ApiError && q.error.status === 403;
    if (!denied && q.error) return <ErrorView message={(q.error as Error).message} onRetry={() => void q.refetch()} />;
    return (
      <Screen>
        <PageHeader title="Business Details" desc="Your dealership's name, contact details, address and hours." />
        {denied ? <Notice tone="warn">Your login does not have the “Business details” permission. Ask your dealership admin.</Notice> : null}
        <Button title="Account & Settings" variant="secondary" onPress={() => go('/account')} />
      </Screen>
    );
  }

  const canEdit = can('business');

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <Screen refreshing={q.isRefetching} onRefresh={() => void q.refetch()}>
        <PageHeader title="Business Details" desc="Shown on your website, listings and documents." />
        {!canEdit ? <Notice tone="warn">You can view these details, but your login may not change them.</Notice> : null}

        <TitledCard title="Dealership logo">
          <View style={st.logoRow}>
            {form.logo ? (
              <Image source={{ uri: mediaUrl(form.logo) }} style={st.logo} resizeMode="contain" />
            ) : (
              <View style={[st.logo, { alignItems: 'center', justifyContent: 'center' }]}>
                <Building2 size={30} color={C.faint} />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Button
                small
                variant="secondary"
                title={logoPct !== null ? `Uploading ${Math.round(logoPct * 100)}%` : form.logo ? 'Replace logo' : 'Upload logo'}
                icon={<Upload size={16} color={C.ink} />}
                onPress={pickLogo}
                disabled={!canEdit || logoPct !== null}
              />
              <Text style={st.small}>PNG with a transparent background works best.</Text>
            </View>
          </View>
        </TitledCard>

        <TitledCard title="Business details">
          <Field label="Dealership Name" error={errors.name} required>
            <Input value={form.name} onChangeText={(t) => set('name', t)} maxLength={120} invalid={!!errors.name} editable={canEdit} />
          </Field>
          <Field label="Phone">
            <Input value={form.phone} onChangeText={(t) => set('phone', t)} maxLength={40} keyboardType="phone-pad" editable={canEdit} />
          </Field>
          <Field label="Email" error={errors.email}>
            <Input value={form.email} onChangeText={(t) => set('email', t)} maxLength={160} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} invalid={!!errors.email} editable={canEdit} />
          </Field>
          <Field label="Website" error={errors.siteUrl}>
            <Input value={form.siteUrl} onChangeText={(t) => set('siteUrl', t)} maxLength={200} keyboardType="url" autoCapitalize="none" autoCorrect={false} placeholder="https://" invalid={!!errors.siteUrl} editable={canEdit} />
          </Field>
          <Field label="Street Address">
            <Input value={form.street} onChangeText={(t) => set('street', t)} maxLength={160} editable={canEdit} />
          </Field>
          <Field label="City">
            <Input value={form.city} onChangeText={(t) => set('city', t)} maxLength={80} editable={canEdit} />
          </Field>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Field label="State">
                <Input value={form.state} onChangeText={(t) => set('state', t)} maxLength={40} autoCapitalize="characters" editable={canEdit} />
              </Field>
            </View>
            <View style={{ flex: 1 }}>
              <Field label="ZIP Code">
                <Input value={form.zip} onChangeText={(t) => set('zip', t)} maxLength={20} keyboardType="numbers-and-punctuation" editable={canEdit} />
              </Field>
            </View>
          </View>
        </TitledCard>

        <TitledCard title="Vehicle pricing">
          <Field
            label="Default processing fee ($)"
            error={errors.defaultProcessingFee}
            hint="Filled in automatically on every new vehicle; you can still change it on a single vehicle. Never added to the price sent to CarGurus. Leave empty if you do not charge one."
          >
            <Input
              value={form.defaultProcessingFee}
              onChangeText={(t) => set('defaultProcessingFee', t.replace(/[^0-9.]/g, ''))}
              keyboardType="decimal-pad"
              placeholder="e.g. 499"
              invalid={!!errors.defaultProcessingFee}
              editable={canEdit}
            />
          </Field>
        </TitledCard>

        <TitledCard title="Business Hours">
          <HoursEditor value={form.hours} onChange={(h) => set('hours', h)} />
          {errors.hours ? <Text style={st.err}>{errors.hours}</Text> : null}
        </TitledCard>

        <Button title={dirty ? 'Save Changes' : 'Saved'} onPress={submit} loading={save.isPending} disabled={!dirty || !canEdit} style={{ marginBottom: 14 }} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  link: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderRadius: R.lg, borderWidth: 1, borderColor: C.line, padding: 16, marginBottom: 14 },
  linkTitle: { fontSize: 16, fontWeight: '700', color: C.ink },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  logo: { width: 96, height: 72, borderRadius: R.md, backgroundColor: C.bg, borderWidth: 1, borderColor: C.line },
  small: { fontSize: 12, color: C.muted, marginTop: 6 },
  err: { color: C.bad, fontSize: 13, marginTop: 8 },
  kv: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  k: { fontSize: 14, color: C.muted },
  v: { fontSize: 14, color: C.ink, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
});
