import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Image, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpDown, Check, ChevronDown, Facebook, FileSignature, ImageIcon, MoreHorizontal, Pencil, Plus, Search, Send, Sparkles, Star, Trash2, X,
} from 'lucide-react-native';
import { api, mediaUrl } from '../../src/lib/api';
import { C, R, SHADOW } from '../../src/lib/theme';
import { cover, money, vehicleName } from '../../src/lib/format';
import type { AiCommand, Vehicle, VehicleList, VehicleStatus } from '../../src/lib/types';
import { looksLikeQuestion } from '../../src/lib/search';
import { Badge, Button, Empty, ErrorView, Loading, Notice, notify, tap } from '../../src/components/ui';
import { useShell } from '../../src/components/DealerShell';

/**
 * Inventory — the web portal's /dealer/inventory on a phone (dealer-portal/app/dealer/inventory/page.tsx):
 *  · PageHeader "Inventory" + "+ Add vehicle" (Add with AI / Add Manually)
 *  · status filter (All · For sale · Drafts · Sold) and the CarGurus filter (All inventory · CarGurus ready ·
 *    CarGurus: details missing — only when CarGurus is switched on), the search box and "Sort: Newest First"
 *    (the same 9 orders; the server sorts the whole inventory)
 *  · compact rows: small photo, "Year Make Model Trim", "Stock #D060 · Truck · White · 20 photos", the website status,
 *    CarGurus and Facebook, the price; ⋯ opens the row actions of the web table (Edit, Facebook, Feature, Mark sold /
 *    Publish, Sell, Delete)
 *  · AI search ("Ask AI") as before
 */
type Filter = '' | VehicleStatus;
type Cg = '' | 'ready' | 'bad';
const FILTERS: [Filter, string][] = [['', 'All'], ['PUBLISHED', 'For sale'], ['DRAFT', 'Drafts'], ['SOLD', 'Sold']];
/** Sort by (same values and labels as the web) */
const SORT_OPTIONS: [string, string][] = [
  ['newest', 'Newest First'],
  ['stock_asc', 'Stock Number: Low to High'],
  ['stock_desc', 'Stock Number: High to Low'],
  ['year_desc', 'Year: Newest First'],
  ['year_asc', 'Year: Oldest First'],
  ['mileage_asc', 'Mileage: Lowest First'],
  ['mileage_desc', 'Mileage: Highest First'],
  ['price_asc', 'Price: Low to High'],
  ['price_desc', 'Price: High to Low'],
];
/** website status pill: [label, background, text, ring] (web WEBSITE colors) */
const WEBSITE: Record<string, [string, string, string, string]> = {
  PUBLISHED: ['For sale', '#ECFDF5', '#047857', '#A7F3D0'],
  DRAFT: ['Draft', '#F1F5F9', '#475569', '#E2E8F0'],
  SOLD: ['Sold', '#EFF6FF', '#1D4ED8', '#BFDBFE'],
};

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** "Stock #D060 · Truck · White · 20 photos" (empty parts left out) */
function metaLine(v: Vehicle): { text: string; noPhotos: boolean } {
  const n = (v.images || []).length;
  const parts = [String(v.stockNumber || '').trim() && `Stock #${String(v.stockNumber).trim()}`, String(v.vehicleType || '').trim(), String(v.exteriorColor || '').trim()].filter(Boolean) as string[];
  if (n) parts.push(`${n} photo${n === 1 ? '' : 's'}`);
  return { text: parts.join(' · '), noPhotos: !n };
}

function Pill({ label, bg, fg, ring, dot }: { label: string; bg: string; fg: string; ring: string; dot?: string }) {
  return (
    <View style={[st.pill, { backgroundColor: bg, borderColor: ring }]}>
      {dot ? <View style={[st.pillDot, { backgroundColor: dot }]} /> : null}
      <Text style={[st.pillText, { color: fg }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

function VehicleRow({ v, cgOn, first, last, onPress, onMore }: { v: Vehicle; cgOn: boolean; first: boolean; last: boolean; onPress: () => void; onMore: () => void }) {
  const img = cover(v);
  const meta = metaLine(v);
  const [stLabel, stBg, stFg, stRing] = WEBSITE[v.status] || WEBSITE.DRAFT;
  const issues = v.cargurus ? v.cargurus.issues.length : -1;
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [st.row, first && st.rowFirst, last && st.rowLast, pressed && { backgroundColor: '#F8FAFC' }]}
    >
      <View style={st.thumb}>{img ? <Image source={{ uri: mediaUrl(img) }} style={st.thumbImg} resizeMode="cover" /> : <ImageIcon size={18} color={C.faint} />}</View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={st.name} numberOfLines={1}>{vehicleName(v) || 'Vehicle'}</Text>
        <Text style={st.meta} numberOfLines={2}>
          {meta.text}
          {meta.text && meta.noPhotos ? ' · ' : ''}
          {meta.noPhotos ? <Text style={{ color: '#D97706', fontWeight: '600' }}>no photos</Text> : null}
        </Text>
        <View style={st.pills}>
          <Pill label={stLabel} bg={stBg} fg={stFg} ring={stRing} />
          {cgOn ? (
            issues === 0 ? (
              <Pill label="CarGurus ready" bg="#ECFDF5" fg="#047857" ring="#A7F3D0" dot="#10B981" />
            ) : issues > 0 ? (
              <Pill label={`CarGurus · ${issues} missing`} bg="#FFFBEB" fg="#92400E" ring="#FDE68A" dot="#F59E0B" />
            ) : (
              <Text style={st.notCg}>Not on CarGurus</Text>
            )
          ) : null}
          {v.status === 'PUBLISHED' && v.syndicateFacebook !== false ? (
            <View style={st.fb}>
              <Facebook size={11} color={C.fb} />
            </View>
          ) : null}
          {v.featured ? <Star size={14} color="#FBBF24" fill="#FBBF24" /> : null}
          <Text style={st.price}>{money(v.price)}</Text>
        </View>
      </View>
      <Pressable
        onPress={() => {
          tap();
          onMore();
        }}
        hitSlop={8}
        style={st.more}
        accessibilityRole="button"
        accessibilityLabel={`Actions for ${vehicleName(v)}`}
      >
        <MoreHorizontal size={18} color={C.muted} />
      </Pressable>
    </Pressable>
  );
}

/** a bottom sheet of choices (Sort by, row actions) */
function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(15,23,42,0.45)' }]} onPress={onClose} accessibilityLabel="Close" />
      <View style={[st.sheet, { paddingBottom: insets.bottom + 8 }]}>
        <View style={st.sheetHead}>
          <Text style={st.sheetTitle} numberOfLines={1}>{title}</Text>
          <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close">
            <X size={22} color={C.muted} />
          </Pressable>
        </View>
        <ScrollView bounces={false}>{children}</ScrollView>
      </View>
    </Modal>
  );
}

function ActionRow({ icon, label, onPress, danger }: { icon: React.ReactNode; label: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [st.action, pressed && { backgroundColor: danger ? '#FEF2F2' : '#F8FAFC' }]}
      accessibilityRole="button"
    >
      {icon}
      <Text style={[st.actionText, danger && { color: '#DC2626' }]}>{label}</Text>
    </Pressable>
  );
}

export default function Inventory() {
  const router = useRouter();
  const qc = useQueryClient();
  const { openAddVehicle } = useShell();
  const params = useLocalSearchParams<{ ask?: string }>();
  const [text, setText] = useState('');
  const [filter, setFilter] = useState<Filter>('');
  const [cg, setCg] = useState<Cg>('');
  const [sort, setSort] = useState('newest');
  const [sortOpen, setSortOpen] = useState(false);
  const [rowMenu, setRowMenu] = useState<Vehicle | null>(null);
  /** keyword = instant search while typing · ai = natural language, sent when you press Search */
  const [mode, setMode] = useState<'keyword' | 'ai'>('keyword');
  const [ai, setAi] = useState<{ query: string; r: AiCommand } | null>(null);
  const q = useDebounced(mode === 'keyword' ? text.trim() : '', 250);

  // GET /dealer/vehicles?status=&cg=&q=&sort=&page=&pageSize=  (q searches make, model, trim, VIN, stock # and year)
  const list = useQuery({
    queryKey: ['vehicles', filter, cg, q, sort],
    queryFn: () => api<VehicleList>(`/dealer/vehicles?status=${filter}&cg=${cg}&q=${encodeURIComponent(q)}&sort=${sort}&page=1&pageSize=200`),
    placeholderData: keepPreviousData,
    enabled: !ai,
  });

  /**
   * AI search = the web portal's "Just tell it" bar: POST /dealer/ai/command { text, auto: false }
   *   → { intent, reply, search, car_ids, cars, noAi?, … }
   * auto: false — the server only answers; it never changes anything from this search box.
   */
  const ask = useMutation({
    mutationFn: (query: string) => api<AiCommand>('/dealer/ai/command', { method: 'POST', body: { text: query, auto: false }, timeout: 90_000 }),
    onSuccess: (r, query) => {
      // no AI key on the server, or the AI only gave a search word: fall back to the normal search
      if ((r.noAi || (r.intent === 'search' && !r.car_ids.length)) && (r.search || r.noAi)) {
        setAi(null);
        setMode('keyword');
        setText(r.noAi ? query : r.search);
        return;
      }
      setAi({ query, r });
    },
  });
  const runAsk = ask.mutate;
  const resetAsk = ask.reset;

  // every vehicle (newest 500), to show the AI's matches as normal rows
  const all = useQuery({
    queryKey: ['vehicles', '', '', 'all'],
    queryFn: () => api<VehicleList>('/dealer/vehicles?sort=newest&page=1&pageSize=500'),
    enabled: !!ai && ai.r.car_ids.length > 0,
  });
  const aiItems = useMemo(() => {
    if (!ai) return [];
    const by = new Map((all.data?.items || []).map((v) => [v.id, v]));
    return ai.r.car_ids.map((id) => by.get(id)).filter((v): v is Vehicle => !!v && (!filter || v.status === filter));
  }, [ai, all.data, filter]);

  const clear = useCallback(() => {
    setText('');
    setAi(null);
    resetAsk();
  }, [resetAsk]);

  const submit = () => {
    const t = text.trim();
    if (!t) return;
    // typed a sentence in keyword mode → it is a question for the AI
    if (mode === 'ai' || looksLikeQuestion(t)) {
      setMode('ai');
      setAi(null);
      runAsk(t);
    }
  };

  // opened from Home › "Ask AI"
  const asked = typeof params.ask === 'string' ? params.ask : '';
  useEffect(() => {
    if (!asked) return;
    setText(asked);
    setMode('ai');
    setAi(null);
    runAsk(asked);
    router.setParams({ ask: '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);

  /* ---------------- row actions (the web table's buttons) ---------------- */
  const refreshAll = () => {
    void qc.invalidateQueries({ queryKey: ['vehicles'] });
    void qc.invalidateQueries({ queryKey: ['dashboard'] });
    void qc.invalidateQueries({ queryKey: ['cg-monitor'] });
  };
  const quick = useMutation({
    mutationFn: ({ v, body }: { v: Vehicle; body: Record<string, unknown>; msg: string }) => api<Vehicle>(`/dealer/vehicles/${v.id}`, { method: 'PATCH', body }),
    onSuccess: () => {
      notify(true);
      refreshAll();
    },
    onError: (e) => {
      notify(false);
      Alert.alert('Could not save', (e as Error).message);
    },
  });
  const del = useMutation({
    mutationFn: (v: Vehicle) => api(`/dealer/vehicles/${v.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      notify(true);
      refreshAll();
    },
    onError: (e) => {
      notify(false);
      Alert.alert('Could not delete', (e as Error).message);
    },
  });
  const act = (fn: () => void) => {
    setRowMenu(null);
    setTimeout(fn, 250);
  };

  const counts = list.data?.counts;
  const total = counts ? counts.PUBLISHED + counts.DRAFT + counts.SOLD : undefined;
  const cgOn = !!list.data?.cargurusOn;
  const open = (v: Vehicle) => router.push({ pathname: '/vehicle/[id]', params: { id: v.id } });
  const aiBusy = ask.isPending;
  const filtered = !!(filter || cg || q);
  const sortLabel = (SORT_OPTIONS.find(([k]) => k === sort) || SORT_OPTIONS[0])[1];

  const data: Vehicle[] = ai ? aiItems : mode === 'ai' ? [] : list.data?.items || [];

  const header = (
    <View>
      {/* PageHeader: Inventory + "+ Add vehicle" */}
      <View style={st.head}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={st.h1}>Inventory</Text>
          <Text style={st.desc}>Published vehicles appear online, while drafts and sold vehicles remain hidden.</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add vehicle"
          onPress={() => {
            tap();
            openAddVehicle();
          }}
          style={({ pressed }) => [st.addBtn, pressed && { opacity: 0.85 }]}
        >
          <Plus size={16} color="#FFFFFF" />
          <Text style={st.addText}>Add vehicle</Text>
        </Pressable>
      </View>

      {/* status: All · For sale · Drafts · Sold */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={st.segWrap}>
        <View style={st.seg}>
          {FILTERS.map(([f, label]) => {
            const on = filter === f && !cg;
            const n = ai ? undefined : f === '' ? total : counts?.[f];
            return (
              <Pressable
                key={f || 'all'}
                onPress={() => {
                  tap();
                  setFilter(f);
                  setCg('');
                }}
                style={[st.segBtn, on && st.segOn]}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
              >
                <Text style={[st.segText, on && { color: '#FFFFFF' }]}>
                  {label}
                  {n !== undefined ? <Text style={{ color: on ? '#BFDBFE' : C.faint }}>{` ${n}`}</Text> : null}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>

      {/* CarGurus: All inventory · CarGurus ready · CarGurus: details missing (only when CarGurus is on) */}
      {cgOn ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={st.segWrap}>
          <View style={st.seg}>
            {(
              [
                ['', 'All inventory', null, C.primary],
                ['ready', 'CarGurus ready', counts?.cgReady ?? 0, '#059669'],
                ['bad', 'CarGurus: details missing', counts?.cgExcluded ?? 0, '#DC2626'],
              ] as [Cg, string, number | null, string][]
            ).map(([k, label, n, color]) => {
              const on = cg === k;
              return (
                <Pressable
                  key={k || 'all'}
                  onPress={() => {
                    tap();
                    setCg(k);
                    if (k) setFilter('');
                  }}
                  style={[st.segBtn, on && { backgroundColor: color }]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                >
                  <Text style={[st.segText, on && { color: '#FFFFFF' }]}>
                    {label}
                    {n !== null ? <Text style={{ color: on ? 'rgba(255,255,255,0.7)' : C.faint }}>{` ${n}`}</Text> : null}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
      ) : null}

      {/* search + Sort */}
      <View style={[st.search, mode === 'ai' && st.searchAi]}>
        {mode === 'ai' ? <Sparkles size={18} color="#6D28D9" /> : <Search size={16} color={C.faint} />}
        <TextInput
          value={text}
          onChangeText={(t) => {
            setText(t);
            if (ai) setAi(null);
          }}
          onSubmitEditing={submit}
          placeholder={mode === 'ai' ? 'Ask: red SUV under $25,000 with low mileage' : 'Search make, model, stock number or VIN'}
          placeholderTextColor={C.faint}
          style={st.searchInput}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          editable={!aiBusy}
        />
        {text ? (
          <Pressable hitSlop={10} onPress={clear} accessibilityLabel="Clear search">
            <X size={18} color={C.muted} />
          </Pressable>
        ) : null}
        <Pressable
          accessibilityLabel={mode === 'ai' ? 'Switch to keyword search' : 'Switch to AI search'}
          onPress={() => {
            tap();
            setAi(null);
            resetAsk();
            setMode(mode === 'ai' ? 'keyword' : 'ai');
          }}
          style={[st.modeBtn, mode === 'ai' && st.modeBtnOn]}
        >
          <Sparkles size={13} color={mode === 'ai' ? '#FFFFFF' : '#6D28D9'} />
          <Text style={[st.modeText, mode === 'ai' && { color: '#FFFFFF' }]}>AI</Text>
        </Pressable>
      </View>
      {mode === 'keyword' ? (
        <Pressable
          onPress={() => {
            tap();
            setSortOpen(true);
          }}
          style={st.sortBtn}
          accessibilityRole="button"
          accessibilityLabel={`Sort: ${sortLabel}`}
        >
          <ArrowUpDown size={15} color={C.muted} />
          <Text style={st.sortMuted}>Sort:</Text>
          <Text style={st.sortValue} numberOfLines={1}>{sortLabel}</Text>
          <ChevronDown size={15} color={C.muted} />
        </Pressable>
      ) : null}

      {/* AI search: intro / busy / answer */}
      {mode === 'ai' && !ai ? (
        aiBusy ? (
          <Loading label="AI is reading your question…" />
        ) : (
          <View style={{ marginTop: 12 }}>
            {ask.error ? <Notice tone="bad">{(ask.error as Error).message}</Notice> : null}
            <Notice tone="info">Ask in plain words, then press Search — for example “red SUV under $25,000 with low mileage”, “2021 Honda Civic” or “cars listed over 60 days”.</Notice>
            <Button title="Ask AI" icon={<Sparkles size={18} color="#FFFFFF" />} onPress={submit} disabled={!text.trim()} />
          </View>
        )
      ) : null}
      {ai ? (
        <View style={st.aiBox}>
          <Text style={st.aiReply}>✦ {ai.r.reply}</Text>
          <View style={st.aiChips}>
            <Badge label={`“${ai.query}”`} tone="info" />
            {ai.r.search ? <Badge label={`Search: ${ai.r.search}`} /> : null}
            <Badge label={`${ai.r.car_ids.length} match${ai.r.car_ids.length === 1 ? '' : 'es'}`} tone={ai.r.car_ids.length ? 'ok' : 'warn'} />
            {filter ? <Badge label={FILTERS.find(([f]) => f === filter)?.[1] || filter} /> : null}
          </View>
          {ai.r.intent === 'action' ? <Text style={st.aiNote}>That is a change, not a search. Nothing was changed — the search box only looks things up.</Text> : null}
          {ai.r.intent === 'navigate' ? <Text style={st.aiNote}>Use the ☰ menu to open that page.</Text> : null}
          <Button small variant="secondary" title="Clear" icon={<X size={15} color={C.text} />} onPress={clear} style={{ alignSelf: 'flex-start', marginTop: 10 }} />
        </View>
      ) : null}
      <View style={{ height: 12 }} />
    </View>
  );

  const empty = ai ? (
    all.isLoading ? (
      <Loading />
    ) : (
      <View style={st.emptyBox}>
        <Empty title="No vehicles match" text={ai.r.car_ids.length ? 'The matches are hidden by the status filter above.' : 'Try other words, or search by keyword.'} />
        {!ai.r.car_ids.length ? (
          <Button
            small
            variant="secondary"
            title={`Keyword search for “${ai.r.search || ai.query}”`}
            onPress={() => {
              const term = ai.r.search || ai.query;
              setAi(null);
              setMode('keyword');
              setText(term);
            }}
            style={{ alignSelf: 'center', marginBottom: 20 }}
          />
        ) : null}
      </View>
    )
  ) : mode === 'ai' ? undefined : list.isLoading ? (
    <Loading />
  ) : list.error ? (
    <ErrorView message={(list.error as Error).message} onRetry={() => void list.refetch()} />
  ) : (
    <View style={st.emptyBox}>
      <Empty
        title={filtered ? 'No vehicle matches this filter' : 'Your lot is empty'}
        text={filtered ? 'Try another search or status.' : 'Add your first vehicle with a walkaround video, photos, or the VIN.'}
      />
      {!filtered ? <Button title="Add vehicle" icon={<Plus size={16} color="#FFFFFF" />} onPress={openAddVehicle} style={{ alignSelf: 'center', marginBottom: 24 }} /> : null}
      {q ? (
        <Button
          small
          variant="secondary"
          title="Ask AI instead"
          icon={<Sparkles size={15} color={C.text} />}
          onPress={() => {
            setMode('ai');
            runAsk(q);
          }}
          style={{ alignSelf: 'center', marginBottom: 20 }}
        />
      ) : null}
    </View>
  );

  const v = rowMenu;
  return (
    <View style={st.wrap}>
      <FlatList
        data={data}
        keyExtractor={(x) => x.id}
        renderItem={({ item, index }) => (
          <VehicleRow v={item} cgOn={cgOn} first={index === 0} last={index === data.length - 1} onPress={() => open(item)} onMore={() => setRowMenu(item)} />
        )}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={
          !ai && list.data && list.data.total > list.data.items.length ? (
            <Text style={st.moreText}>Showing {list.data.items.length} of {list.data.total}. Use search or Sort to find the others.</Text>
          ) : undefined
        }
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} tintColor={C.primary} />}
      />

      {/* Sort by */}
      <Sheet open={sortOpen} onClose={() => setSortOpen(false)} title="Sort by">
        {SORT_OPTIONS.map(([k, label]) => {
          const on = k === sort;
          return (
            <Pressable
              key={k}
              onPress={() => {
                tap();
                setSort(k);
                setSortOpen(false);
              }}
              style={[st.sortRow, on && { backgroundColor: 'rgba(239,246,255,0.7)' }]}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
            >
              <Text style={[st.sortRowText, on && { color: C.primary, fontWeight: '600' }]}>{label}</Text>
              <View style={[st.radio, on && { borderColor: C.blue }]}>{on ? <View style={st.radioDot} /> : null}</View>
            </Pressable>
          );
        })}
      </Sheet>

      {/* the web table's row buttons */}
      <Sheet open={!!v} onClose={() => setRowMenu(null)} title={v ? vehicleName(v) || 'Vehicle' : ''}>
        {v ? (
          <>
            <ActionRow icon={<Pencil size={18} color={C.muted} />} label="Edit" onPress={() => act(() => router.push({ pathname: '/vehicle/edit/[id]', params: { id: v.id } }))} />
            <ActionRow
              icon={<Send size={18} color={C.fb} />}
              label="Post to Facebook"
              onPress={() => act(() => router.navigate({ pathname: '/(tabs)/facebook', params: { vehicleId: v.id } }))}
            />
            <ActionRow
              icon={<Star size={18} color={v.featured ? '#FBBF24' : C.muted} fill={v.featured ? '#FBBF24' : 'transparent'} />}
              label={v.featured ? 'Remove from featured' : 'Feature on your home page'}
              onPress={() => act(() => quick.mutate({ v, body: { featured: !v.featured }, msg: '' }))}
            />
            {v.status === 'PUBLISHED' ? (
              <ActionRow icon={<Check size={18} color={C.muted} />} label="Mark sold" onPress={() => act(() => quick.mutate({ v, body: { status: 'SOLD' }, msg: '' }))} />
            ) : (
              <ActionRow
                icon={<Check size={18} color={C.green} />}
                label="Publish"
                onPress={() =>
                  act(() => {
                    if (!(v.images || []).length) {
                      Alert.alert('Add a photo first', 'Add at least one photo before publishing.', [
                        { text: 'Cancel', style: 'cancel' },
                        { text: 'Add photos', onPress: () => router.push({ pathname: '/vehicle/edit/[id]', params: { id: v.id } }) },
                      ]);
                      return;
                    }
                    quick.mutate({ v, body: { status: 'PUBLISHED' }, msg: '' });
                  })
                }
              />
            )}
            {v.status !== 'SOLD' ? (
              <ActionRow icon={<FileSignature size={18} color="#047857" />} label="Sell / Bill of Sale" onPress={() => act(() => router.push({ pathname: '/deals/new', params: { vehicleId: v.id } }))} />
            ) : null}
            <ActionRow
              danger
              icon={<Trash2 size={18} color="#DC2626" />}
              label="Delete"
              onPress={() =>
                act(() =>
                  Alert.alert(`Delete ${vehicleName(v) || 'this vehicle'}?`, 'It is removed from your inventory and website. This cannot be undone.', [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Delete', style: 'destructive', onPress: () => del.mutate(v) },
                  ]),
                )
              }
            />
          </>
        ) : null}
      </Sheet>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: C.bg },
  head: { flexDirection: 'row', alignItems: 'flex-end', gap: 12, marginBottom: 14 },
  h1: { fontSize: 24, fontWeight: '800', color: C.ink, letterSpacing: -0.4 },
  desc: { fontSize: 13, color: C.muted, marginTop: 3, lineHeight: 18 },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingHorizontal: 14, borderRadius: R.sm, backgroundColor: C.primary },
  addText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  segWrap: { flexGrow: 0, marginBottom: 10 },
  seg: { flexDirection: 'row', backgroundColor: '#FFFFFF', borderRadius: R.sm, padding: 4, borderWidth: 1, borderColor: '#E2E8F0' },
  segBtn: { borderRadius: 6, paddingHorizontal: 12, paddingVertical: 7 },
  segOn: { backgroundColor: C.primary },
  segText: { fontSize: 13, fontWeight: '600', color: '#475569' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, height: 44, borderRadius: R.sm, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: C.lineStrong, marginTop: 2 },
  searchInput: { flex: 1, fontSize: 15, color: C.ink, paddingVertical: 0 },
  searchAi: { borderColor: '#A78BFA', backgroundColor: '#FAF5FF' },
  modeBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingHorizontal: 9, borderRadius: 14, backgroundColor: '#EDE9FE' },
  modeBtnOn: { backgroundColor: '#6D28D9' },
  modeText: { fontSize: 12, fontWeight: '800', color: '#6D28D9' },
  sortBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', height: 40, paddingHorizontal: 12, borderRadius: R.sm, borderWidth: 1, borderColor: C.lineStrong, backgroundColor: '#FFFFFF', marginTop: 10, maxWidth: '100%' },
  sortMuted: { fontSize: 14, color: C.muted },
  sortValue: { fontSize: 14, fontWeight: '600', color: '#1E293B', flexShrink: 1 },
  aiBox: { backgroundColor: '#F5F3FF', borderRadius: R.lg, borderWidth: 1, borderColor: '#DDD6FE', padding: 14, marginTop: 12 },
  aiReply: { fontSize: 15, fontWeight: '600', color: C.ink, lineHeight: 21 },
  aiChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  aiNote: { fontSize: 13, color: C.warn, marginTop: 8, lineHeight: 18 },
  // the rows sit in one white rounded box with lines between them, like the web table
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#FFFFFF', borderLeftWidth: 1, borderRightWidth: 1, borderBottomWidth: 1, borderColor: '#E2E8F0', paddingVertical: 12, paddingLeft: 12, paddingRight: 6 },
  rowFirst: { borderTopWidth: 1, borderTopLeftRadius: R.lg, borderTopRightRadius: R.lg },
  rowLast: { borderBottomLeftRadius: R.lg, borderBottomRightRadius: R.lg, ...SHADOW },
  thumb: { width: 64, height: 44, borderRadius: 6, backgroundColor: '#F1F5F9', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  thumbImg: { width: '100%', height: '100%' },
  name: { fontSize: 14, fontWeight: '700', color: C.ink },
  price: { marginLeft: 'auto', fontSize: 14, fontWeight: '700', color: C.ink },
  meta: { fontSize: 12, color: C.muted, marginTop: 2 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 6 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 2 },
  pillDot: { width: 6, height: 6, borderRadius: 3 },
  pillText: { fontSize: 11, fontWeight: '700' },
  notCg: { fontSize: 11, fontWeight: '600', color: C.faint },
  fb: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#E7F0FE', alignItems: 'center', justifyContent: 'center' },
  more: { width: 34, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: R.sm },
  emptyBox: { backgroundColor: '#FFFFFF', borderRadius: R.lg, borderWidth: 1, borderColor: '#E2E8F0', ...SHADOW },
  moreText: { textAlign: 'center', color: C.muted, fontSize: 13, paddingVertical: 14 },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '80%', backgroundColor: '#FFFFFF', borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: C.lineSoft },
  sheetTitle: { flex: 1, fontSize: 16, fontWeight: '700', color: C.ink },
  sortRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16, minHeight: 48 },
  sortRowText: { fontSize: 15, color: C.text },
  radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: '#CBD5E1', alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.blue },
  action: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, minHeight: 52 },
  actionText: { fontSize: 15, fontWeight: '500', color: C.ink },
});
