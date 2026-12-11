import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated, Easing, Image, LayoutAnimation, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, UIManager, View, useWindowDimensions,
} from 'react-native';
import { usePathname, useRouter, type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import {
  Car, Check, ChevronDown, ChevronLeft, ChevronsUpDown, ExternalLink, FileSignature, House, LogOut, Mail, Megaphone, Menu, Palette, Plus, Settings, Store, X,
} from 'lucide-react-native';
import { api, mediaUrl } from '../lib/api';
import { useSession } from '../lib/session';
import { C, NAV, R } from '../lib/theme';
import type { Dashboard } from '../lib/types';
import { tap } from './ui';

/**
 * The app's navigation, made the same as the Peerless web Dealer Portal on a phone (dealer-portal/components/DealerShell.tsx):
 *  · a white top bar with ☰ (opens the sidebar), the dealership name and a green "+" (Add Vehicle)
 *  · a dark slide-out sidebar: logo + name + "View Live Website", "+ Add vehicle", then the same menu, in the same
 *    order and groups (thin lines between groups, dropdowns for Inventory / Themes & Designs / Marketing), and the
 *    account menu at the bottom. Tapping a link goes there and closes the sidebar.
 * No subscription / billing links (App Store and Play Store rules).
 */

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) UIManager.setLayoutAnimationEnabledExperimental(true);

type Ctx = { openMenu: () => void; closeMenu: () => void };
const ShellCtx = createContext<Ctx>({ openMenu: () => undefined, closeMenu: () => undefined });
export const useShell = () => useContext(ShellCtx);

/** Tab screens (switched without stacking) vs. pages opened on top of them */
const TAB_PATHS = ['/', '/inventory', '/leads', '/cargurus', '/facebook', '/settings', '/account'];
const TAB_HREF: Record<string, Href> = {
  '/': '/(tabs)',
  '/inventory': '/(tabs)/inventory',
  '/leads': '/(tabs)/leads',
  '/cargurus': '/(tabs)/cargurus',
  '/facebook': '/(tabs)/facebook',
  '/settings': '/(tabs)/settings',
  '/account': '/(tabs)/account',
};

type SubItem = { path: string; label: string; feature?: string; perm?: string[] };
type Item = { path: string; label: string; icon: React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>; perm: string[]; feature?: string; badge?: number; done?: boolean; sub?: SubItem[]; group?: boolean };

export const ADD_VEHICLE_PATH = '/vehicle/ai';

/** go to a page from anywhere: tab pages switch tabs (closing pages opened on top); other pages open on top */
export function useGo() {
  const router = useRouter();
  const pathname = usePathname();
  return useCallback(
    (path: string) => {
      const onTab = TAB_PATHS.includes(pathname);
      if (TAB_HREF[path]) {
        if (!onTab && router.canDismiss()) router.dismissAll();
        router.navigate(TAB_HREF[path]);
        return;
      }
      if (path === pathname) return;
      if (!onTab && router.canDismiss()) router.dismissAll();
      router.push(path as Href);
    },
    [router, pathname],
  );
}

export const siteUrlOf = (t: { siteUrl?: string; domains?: string[] } | null | undefined) => {
  if (!t) return '';
  if (t.siteUrl && /^https?:\/\//i.test(t.siteUrl)) return t.siteUrl;
  return t.domains?.[0] ? `https://${t.domains[0]}` : '';
};

export function ShellProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const value = useMemo<Ctx>(() => ({ openMenu: () => setOpen(true), closeMenu: () => setOpen(false) }), []);
  return (
    <ShellCtx.Provider value={value}>
      {children}
      <NavDrawer open={open} onClose={() => setOpen(false)} />
    </ShellCtx.Provider>
  );
}

/* ================================ sidebar drawer ================================ */
function NavDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // phones: like the web drawer (w-72, max 82vw)
  const W = Math.min(288, Math.round(width * 0.82));
  const x = useRef(new Animated.Value(-W)).current;
  const fade = useRef(new Animated.Value(0)).current;
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (open) {
      setShown(true);
      x.setValue(-W);
      Animated.parallel([
        Animated.timing(x, { toValue: 0, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(fade, { toValue: 1, duration: 240, useNativeDriver: true }),
      ]).start();
    } else if (shown) {
      Animated.parallel([
        Animated.timing(x, { toValue: -W, duration: 200, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
        Animated.timing(fade, { toValue: 0, duration: 200, useNativeDriver: true }),
      ]).start(() => setShown(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, W]);

  return (
    <Modal visible={shown} transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.4)', opacity: fade }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close menu" />
      </Animated.View>
      <Animated.View style={[st.drawer, { width: W, paddingTop: insets.top + 16, paddingBottom: insets.bottom + 12, transform: [{ translateX: x }] }]}>
        <Sidebar onClose={onClose} />
      </Animated.View>
      <Animated.View style={{ position: 'absolute', top: insets.top + 14, left: W + 10, opacity: fade }}>
        <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close menu">
          <X size={24} color="#FFFFFF" />
        </Pressable>
      </Animated.View>
    </Modal>
  );
}

function Sidebar({ onClose }: { onClose: () => void }) {
  const { me, dealership, can, isOwner, logout } = useSession();
  const pathname = usePathname();
  const go = useGo();
  const features = me?.tenant?.features || {};
  const on = (f?: string) => !f || features[f] !== false;
  const [openMenus, setOpenMenus] = useState<Record<string, boolean>>({});
  const [userMenu, setUserMenu] = useState(false);

  // numbers next to Inventory (for sale) and Leads (unread), like the web sidebar
  const dash = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Dashboard>('/dealer/dashboard'), enabled: !!me && can('dashboard', 'inventory', 'leads'), staleTime: 30_000 });
  const site = siteUrlOf(me?.tenant);

  const nav = (path: string) => {
    tap();
    onClose();
    // let the drawer start closing first so the next page draws smoothly
    setTimeout(() => go(path), 60);
  };

  const groups: Item[][] = [
    [{ path: '/', label: 'Home', icon: House, perm: ['dashboard'] }],
    [
      {
        path: '/inventory',
        label: 'Inventory',
        icon: Car,
        perm: ['inventory'],
        badge: dash.data?.vehicles.published,
        sub: [{ path: ADD_VEHICLE_PATH, label: 'Add Vehicle (AI & VIN decoder)' }],
      },
      { path: '/leads', label: 'Leads & Inquiries', icon: Mail, perm: ['leads'], badge: dash.data?.leads.unread },
      { path: '/design', label: 'Themes & Designs', icon: Palette, perm: ['design'], group: true, sub: [{ path: '/design', label: 'Design & Colors' }] },
      {
        path: '/marketing',
        label: 'Marketing',
        icon: Megaphone,
        perm: ['inventory'],
        group: true,
        sub: [
          { path: '/cargurus', label: 'CarGurus', feature: 'cargurus' },
          { path: '/facebook', label: 'Facebook Marketplace', feature: 'facebook' },
        ],
      },
      { path: '/deals', label: 'Deals & Bill of Sale', icon: FileSignature, perm: ['inventory'] },
    ],
    [{ path: '/settings', label: 'Business Details', icon: Store, perm: ['business', 'settings'] }],
    [{ path: '/account', label: 'Account & Settings', icon: Settings, perm: [] }],
  ];

  const isOn = (p: string) => (p === '/' ? pathname === '/' : pathname === p || pathname.startsWith(`${p}/`));
  const visible = groups
    .map((g) =>
      g
        .filter((i) => (!i.perm.length || can(...i.perm)) && on(i.feature))
        .map((i) => ({ ...i, sub: i.sub?.filter((s) => on(s.feature)) }))
        .filter((i) => !i.group || (i.sub && i.sub.length)),
    )
    .filter((g) => g.length);

  const toggle = (label: string, cur: boolean) => {
    LayoutAnimation.configureNext(LayoutAnimation.create(200, 'easeInEaseOut', 'opacity'));
    setOpenMenus((m) => ({ ...m, [label]: !cur }));
  };
  const openSite = () => {
    if (site) void Linking.openURL(site).catch(() => undefined);
  };

  const name = me?.user.name || me?.user.login || '';
  const initials = name.split(/\s+/).filter(Boolean).map((x) => x[0]).join('').slice(0, 2).toUpperCase() || '?';
  const role = isOwner ? 'Platform owner' : (me?.user.role || '').replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  return (
    <View style={{ flex: 1 }}>
      {/* dealership */}
      <View style={st.brand}>
        {dealership?.logo ? (
          <Image source={{ uri: mediaUrl(dealership.logo) }} style={st.logo} resizeMode="contain" />
        ) : (
          <View style={[st.logo, { backgroundColor: C.blue, padding: 0, alignItems: 'center', justifyContent: 'center' }]}>
            <Car size={22} color="#FFFFFF" />
          </View>
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={st.brandName} numberOfLines={1}>{dealership?.name || 'Your dealership'}</Text>
          <Text style={st.brandSub}>Dealer Portal</Text>
          {site ? (
            <Pressable onPress={openSite} style={st.live} accessibilityRole="link" hitSlop={6}>
              <View style={st.liveDot} />
              <Text style={st.liveText}>View Live Website</Text>
              <ExternalLink size={12} color={NAV.link} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {can('inventory') ? (
        <Pressable onPress={() => nav(ADD_VEHICLE_PATH)} style={({ pressed }) => [st.add, pressed && { opacity: 0.85 }]} accessibilityRole="button">
          <Plus size={18} color="#FFFFFF" />
          <Text style={st.addText}>Add vehicle</Text>
        </Pressable>
      ) : null}

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 12 }} showsVerticalScrollIndicator={false}>
        {visible.map((g, gi) => (
          <View key={gi} style={[st.group, gi > 0 && st.groupLine]}>
            {g.map((i) => {
              const subs = i.sub || [];
              const cur = subs.filter((s) => isOn(s.path)).sort((a, b) => b.path.length - a.path.length)[0]?.path ?? null;
              const isOpen = subs.length ? (openMenus[i.label] ?? !!(cur || (i.group && isOn(i.path)))) : false;
              const active = cur ? !isOpen : i.group ? false : isOn(i.path) && !(subs.length && cur);
              const Icon = i.icon;
              const inner = (
                <>
                  <Icon size={18} color={active ? '#FFFFFF' : NAV.text} strokeWidth={1.8} />
                  <Text style={[st.itemText, active && st.itemTextOn]} numberOfLines={1}>{i.label}</Text>
                  {i.done && !(i.group && subs.length) ? <Check size={16} color={NAV.live} /> : null}
                  {i.badge ? (
                    <View style={st.badge}>
                      <Text style={st.badgeText}>{i.badge}</Text>
                    </View>
                  ) : null}
                </>
              );
              const chevron = <ChevronDown size={16} color={NAV.muted} style={{ transform: [{ rotate: isOpen ? '180deg' : '0deg' }] }} />;
              return (
                <View key={i.label}>
                  {i.group && subs.length ? (
                    <Pressable onPress={() => toggle(i.label, isOpen)} style={({ pressed }) => [st.item, active && st.itemOn, pressed && !active && st.itemPressed]} accessibilityRole="button" accessibilityState={{ expanded: isOpen }}>
                      {inner}
                      {chevron}
                    </Pressable>
                  ) : (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                      <Pressable
                        onPress={() => nav(i.path)}
                        style={({ pressed }) => [st.item, { flex: 1 }, active && st.itemOn, pressed && !active && st.itemPressed]}
                        accessibilityRole="link"
                        accessibilityState={{ selected: active }}
                      >
                        {inner}
                      </Pressable>
                      {subs.length ? (
                        <Pressable onPress={() => toggle(i.label, isOpen)} style={st.chevBtn} hitSlop={4} accessibilityRole="button" accessibilityLabel={`${isOpen ? 'Hide' : 'Show'} more ${i.label} options`}>
                          {chevron}
                        </Pressable>
                      ) : null}
                    </View>
                  )}
                  {isOpen
                    ? subs.map((s) => {
                        const sOn = cur === s.path;
                        return (
                          <Pressable key={s.path + s.label} onPress={() => nav(s.path)} style={({ pressed }) => [st.sub, sOn && st.subOn, pressed && !sOn && { backgroundColor: NAV.hover }]} accessibilityRole="link">
                            <Text style={[st.subText, sOn && { color: '#FFFFFF', fontWeight: '600' }]} numberOfLines={1}>{s.label}</Text>
                          </Pressable>
                        );
                      })
                    : null}
                </View>
              );
            })}
          </View>
        ))}
      </ScrollView>

      {/* account menu (avatar at the bottom), like the web */}
      <View style={st.footer}>
        {userMenu ? (
          <View style={st.menu}>
            <View style={{ paddingHorizontal: 14, paddingTop: 6, paddingBottom: 8 }}>
              <Text style={st.menuName} numberOfLines={1}>{name}</Text>
              <Text style={st.menuSub} numberOfLines={1}>{dealership?.name}</Text>
            </View>
            <View style={st.menuLine} />
            {site ? (
              <Pressable onPress={openSite} style={st.menuItem} accessibilityRole="link">
                <View style={{ width: 18, alignItems: 'center' }}>
                  <View style={[st.liveDot, { width: 8, height: 8 }]} />
                </View>
                <Text style={[st.menuItemText, { flex: 1 }]}>View Live Website</Text>
                <ExternalLink size={14} color={C.faint} />
              </Pressable>
            ) : null}
            <View style={st.menuLine} />
            {can('business', 'settings') ? (
              <Pressable onPress={() => nav('/settings')} style={st.menuItem} accessibilityRole="link">
                <Store size={18} color={C.muted} strokeWidth={1.8} />
                <Text style={st.menuItemText}>Business Profile</Text>
              </Pressable>
            ) : null}
            <Pressable onPress={() => nav('/account')} style={st.menuItem} accessibilityRole="link">
              <Settings size={18} color={C.muted} strokeWidth={1.8} />
              <Text style={st.menuItemText}>Account Settings</Text>
            </Pressable>
            <View style={st.menuLine} />
            <Pressable
              onPress={() => {
                onClose();
                void logout();
              }}
              style={st.menuItem}
              accessibilityRole="button"
            >
              <LogOut size={18} color={C.bad} strokeWidth={1.8} />
              <Text style={[st.menuItemText, { color: C.bad }]}>Sign Out</Text>
            </Pressable>
          </View>
        ) : null}
        <Pressable
          onPress={() => {
            tap();
            setUserMenu((o) => !o);
          }}
          style={[st.me, userMenu && { backgroundColor: NAV.hover }]}
          accessibilityRole="button"
          accessibilityState={{ expanded: userMenu }}
        >
          <View style={st.avatar}>
            <Text style={st.avatarText}>{initials}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={st.meName} numberOfLines={1}>{name}</Text>
            <Text style={st.meRole} numberOfLines={1}>{role}</Text>
          </View>
          <ChevronsUpDown size={16} color={NAV.muted} />
        </Pressable>
      </View>
    </View>
  );
}

/* ================================ top bars ================================ */
/** Top bar of the main pages (web, phone width): ☰ · dealership name · green "+" (Add Vehicle). */
export function AppHeader() {
  const insets = useSafeAreaInsets();
  const { openMenu } = useShell();
  const { dealership, can } = useSession();
  const go = useGo();
  return (
    <View style={[st.bar, { paddingTop: insets.top + 10 }]}>
      <Pressable
        onPress={() => {
          tap();
          openMenu();
        }}
        hitSlop={10}
        style={st.barBtn}
        accessibilityRole="button"
        accessibilityLabel="Menu"
      >
        <Menu size={22} color={C.ink} />
      </Pressable>
      <Text style={st.barTitle} numberOfLines={1}>{dealership?.name || 'Dealer Portal'}</Text>
      {can('inventory') ? (
        <Pressable
          onPress={() => {
            tap();
            go(ADD_VEHICLE_PATH);
          }}
          hitSlop={8}
          style={({ pressed }) => [st.plus, pressed && { opacity: 0.85 }]}
          accessibilityRole="button"
          accessibilityLabel="Add vehicle"
        >
          <Plus size={18} color="#FFFFFF" />
        </Pressable>
      ) : (
        <View style={{ width: 32 }} />
      )}
    </View>
  );
}

/** Top bar of pages opened on top (vehicle, inquiry, deal …): ‹ Back · page title · ☰ */
export function StackHeader({ title, onBack }: { title: string; onBack?: () => void }) {
  const insets = useSafeAreaInsets();
  const { openMenu } = useShell();
  const router = useRouter();
  const back = () => {
    tap();
    if (onBack) onBack();
    else if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  };
  return (
    <View style={[st.bar, { paddingTop: insets.top + 10 }]}>
      <Pressable onPress={back} hitSlop={10} style={[st.barBtn, { flexDirection: 'row', alignItems: 'center', width: 70, marginLeft: -6 }]} accessibilityRole="button" accessibilityLabel="Back">
        <ChevronLeft size={24} color={C.ink} strokeWidth={2.2} />
        <Text style={st.backText}>Back</Text>
      </Pressable>
      <Text style={st.barTitle} numberOfLines={1}>{title}</Text>
      <Pressable
        onPress={() => {
          tap();
          openMenu();
        }}
        hitSlop={10}
        style={[st.barBtn, { width: 70, alignItems: 'flex-end' }]}
        accessibilityRole="button"
        accessibilityLabel="Menu"
      >
        <Menu size={22} color={C.ink} />
      </Pressable>
    </View>
  );
}

const st = StyleSheet.create({
  drawer: { position: 'absolute', top: 0, bottom: 0, left: 0, backgroundColor: NAV.bg, borderRightWidth: 1, borderRightColor: NAV.border, paddingHorizontal: 14 },
  brand: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 6, marginBottom: 18 },
  logo: { width: 40, height: 40, borderRadius: 10, backgroundColor: '#FFFFFF', padding: 4 },
  brandName: { fontSize: 16, fontWeight: '700', color: '#FFFFFF' },
  brandSub: { fontSize: 12, color: NAV.muted, marginTop: 1 },
  live: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 5, alignSelf: 'flex-start' },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: NAV.live },
  liveText: { fontSize: 12, fontWeight: '600', color: NAV.link },
  add: { minHeight: 42, borderRadius: R.sm, backgroundColor: C.blue, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 16 },
  addText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  group: { gap: 2, paddingBottom: 10 },
  groupLine: { borderTopWidth: 1, borderTopColor: NAV.border, paddingTop: 10 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: R.sm, paddingHorizontal: 10, minHeight: 42 },
  itemOn: { backgroundColor: NAV.active },
  itemPressed: { backgroundColor: NAV.hover },
  itemText: { flex: 1, fontSize: 14, fontWeight: '500', color: NAV.text },
  itemTextOn: { color: '#FFFFFF', fontWeight: '600' },
  chevBtn: { width: 30, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: R.sm },
  badge: { backgroundColor: NAV.border, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 },
  badgeText: { fontSize: 12, fontWeight: '600', color: NAV.text },
  sub: { marginLeft: 26, borderLeftWidth: 1, borderLeftColor: NAV.sub, paddingVertical: 9, paddingLeft: 12, paddingRight: 8, borderRadius: R.sm, borderTopLeftRadius: 0, borderBottomLeftRadius: 0, marginVertical: 1 },
  subOn: { borderLeftColor: NAV.link, backgroundColor: NAV.hover },
  subText: { fontSize: 13, color: NAV.muted },
  footer: { borderTopWidth: 1, borderTopColor: NAV.border, paddingTop: 10 },
  me: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: R.sm, padding: 6 },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.blue, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  meName: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  meRole: { color: NAV.muted, fontSize: 12 },
  menu: { backgroundColor: '#FFFFFF', borderRadius: R.md, borderWidth: 1, borderColor: C.line, paddingVertical: 6, marginBottom: 8, shadowColor: '#020617', shadowOpacity: 0.35, shadowRadius: 20, shadowOffset: { width: 0, height: 10 }, elevation: 10 },
  menuName: { fontSize: 14, fontWeight: '600', color: C.ink },
  menuSub: { fontSize: 12, color: C.muted },
  menuLine: { height: 1, backgroundColor: C.line, marginVertical: 4 },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, minHeight: 42 },
  menuItemText: { fontSize: 14, fontWeight: '500', color: C.ink },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: '#E2E8F0', paddingHorizontal: 16, paddingBottom: 10 },
  barBtn: { minWidth: 32, height: 34, justifyContent: 'center' },
  barTitle: { flex: 1, textAlign: 'center', fontSize: 15, fontWeight: '700', color: C.ink },
  backText: { fontSize: 15, fontWeight: '600', color: C.ink, marginLeft: -2 },
  plus: { width: 32, height: 32, borderRadius: R.sm, backgroundColor: C.emerald, alignItems: 'center', justifyContent: 'center' },
});
