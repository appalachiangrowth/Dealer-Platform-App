import React, { useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { ChevronRight, ExternalLink, LogOut, Mail, Palette, Shield, Store, Trash2 } from 'lucide-react-native';
import { api } from '../../src/lib/api';
import { useSession } from '../../src/lib/session';
import { C, R, SHADOW } from '../../src/lib/theme';
import { Badge, Button, PageHeader, Screen, TitledCard, notify, tap } from '../../src/components/ui';
import { siteUrlOf, useGo } from '../../src/components/DealerShell';

/**
 * Account & Settings — the web portal's account menu (avatar at the bottom of the sidebar) as a page:
 * who is signed in, the live website, business profile, help, privacy policy, sign out and Delete Account
 * (required by the App Store / Play Store). No subscription or billing links.
 */
const PRIVACY_POLICY_URL = 'https://appalachiangrowthsolutions.com/privacy-policy';
const SUPPORT_EMAIL = 'appalachiangrowth@gmail.com';

function Row({ icon, title, text, onPress, external }: { icon: React.ReactNode; title: string; text?: string; onPress: () => void; external?: boolean }) {
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [st.row, pressed && { backgroundColor: '#F8FAFC' }]}
      accessibilityRole={external ? 'link' : 'button'}
    >
      <View style={st.rowIcon}>{icon}</View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={st.rowTitle}>{title}</Text>
        {text ? <Text style={st.rowText} numberOfLines={1}>{text}</Text> : null}
      </View>
      {external ? <ExternalLink size={16} color={C.faint} /> : <ChevronRight size={18} color={C.faint} />}
    </Pressable>
  );
}

export default function AccountScreen() {
  const { me, dealership, logout, can, isOwner } = useSession();
  const go = useGo();
  const [isDeleting, setIsDeleting] = useState(false);
  const site = siteUrlOf(me?.tenant);
  const name = me?.user.name || me?.user.login || '';
  const initials = name.split(/\s+/).filter(Boolean).map((x) => x[0]).join('').slice(0, 2).toUpperCase() || '?';
  const role = isOwner ? 'Platform owner' : (me?.user.role || '').replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  const open = (url: string) =>
    void Linking.openURL(url).catch(() => Alert.alert('Unable to open browser', `Please open this address in your browser:\n\n${url}`));

  const confirmLogout = () =>
    Alert.alert('Sign out?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign Out', style: 'destructive', onPress: () => void logout() },
    ]);

  const handleDeleteAccount = async () => {
    setIsDeleting(true);
    try {
      // DELETE /auth/account (backend auth.controller.ts — also answered at /dealer/auth/account)
      await api('/auth/account', { method: 'DELETE' });
      notify(true);
      Alert.alert('Account Deleted', 'Your login has been deleted and can no longer be used.', [{ text: 'OK', onPress: () => void logout() }]);
    } catch (e: unknown) {
      notify(false);
      Alert.alert('Could Not Delete Account', (e as Error)?.message || 'Unable to delete account. Please contact support.');
    } finally {
      setIsDeleting(false);
    }
  };

  const confirmDeleteAccount = () =>
    Alert.alert(
      'Delete your account?',
      'Your login is deleted and can no longer be used. This cannot be undone. Your dealership’s website, inventory and other team members are not affected. To also remove your dealership’s data, contact support.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete Permanently', style: 'destructive', onPress: () => void handleDeleteAccount() },
      ],
    );

  return (
    <Screen>
      <PageHeader title="Account & Settings" desc="Your login, your dealership and app settings." />

      <View style={[st.me, SHADOW]}>
        <View style={st.avatar}>
          <Text style={st.avatarText}>{initials}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={st.meName} numberOfLines={1}>{name}</Text>
          <Text style={st.meSub} numberOfLines={1}>{me?.user.email || me?.user.login}</Text>
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
            {role ? <Badge label={role} tone="info" /> : null}
            <Badge label={dealership?.status === 'SUSPENDED' ? 'Suspended' : 'Active'} tone={dealership?.status === 'SUSPENDED' ? 'bad' : 'ok'} />
            {isOwner ? <Badge label="Support mode" tone="warn" /> : null}
          </View>
        </View>
      </View>

      <TitledCard title="Dealership" pad={false}>
        {site ? (
          <Row icon={<View style={st.liveDot} />} title="View Live Website" text={site.replace(/^https?:\/\//, '')} onPress={() => open(site)} external />
        ) : null}
        {can('business', 'settings') ? <Row icon={<Store size={18} color={C.muted} strokeWidth={1.8} />} title="Business Profile" text="Name, address, hours, processing fee" onPress={() => go('/settings')} /> : null}
        {can('design') ? <Row icon={<Palette size={18} color={C.muted} strokeWidth={1.8} />} title="Design & Colors" text="Website design and brand colors" onPress={() => go('/design')} /> : null}
      </TitledCard>

      <TitledCard title="Help & legal" pad={false}>
        <Row
          icon={<Mail size={18} color={C.muted} strokeWidth={1.8} />}
          title="Help & Support"
          text={SUPPORT_EMAIL}
          onPress={() => open(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Dealer app support')}`)}
          external
        />
        <Row icon={<Shield size={18} color={C.muted} strokeWidth={1.8} />} title="Privacy Policy" text="How we handle and protect your data" onPress={() => open(PRIVACY_POLICY_URL)} external />
      </TitledCard>

      <TitledCard title="App info">
        <View style={st.kv}>
          <Text style={st.k}>Signed in as</Text>
          <Text style={st.v}>{name}{isOwner ? ' (Platform Admin)' : ''}</Text>
        </View>
        <View style={st.kv}>
          <Text style={st.k}>Dealership</Text>
          <Text style={st.v}>{dealership?.name}</Text>
        </View>
        <View style={[st.kv, { borderBottomWidth: 0, marginBottom: 12 }]}>
          <Text style={st.k}>App version</Text>
          <Text style={st.v}>{Constants.expoConfig?.version || '1.0.0'}</Text>
        </View>
        <Button title="Sign Out" variant="secondary" icon={<LogOut size={18} color={C.bad} />} onPress={confirmLogout} />
      </TitledCard>

      <TitledCard title="Danger Zone" style={{ borderColor: '#FECACA' }}>
        <Text style={[st.k, { marginBottom: 12, lineHeight: 20 }]}>
          Permanently delete your login. A dealership needs at least one admin, so the last admin is asked to contact support instead.
        </Text>
        <Button title="Delete Account" variant="danger" icon={<Trash2 size={18} color="#FFFFFF" />} loading={isDeleting} onPress={confirmDeleteAccount} />
      </TitledCard>
    </Screen>
  );
}

const st = StyleSheet.create({
  me: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: C.card, borderRadius: R.lg, borderWidth: 1, borderColor: C.line, padding: 16, marginBottom: 14 },
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: C.blue, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  meName: { fontSize: 17, fontWeight: '700', color: C.ink },
  meSub: { fontSize: 13, color: C.muted, marginTop: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, minHeight: 58, borderBottomWidth: 1, borderBottomColor: C.lineSoft },
  rowIcon: { width: 20, alignItems: 'center' },
  rowTitle: { fontSize: 14, fontWeight: '600', color: C.ink },
  rowText: { fontSize: 12, color: C.muted, marginTop: 1 },
  liveDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#22C55E' },
  kv: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  k: { fontSize: 14, color: C.muted },
  v: { fontSize: 14, color: C.ink, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
});
