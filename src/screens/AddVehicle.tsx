import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Film, Images, Sparkles, Star, Video, X } from 'lucide-react-native';
import { api, uploadPhoto } from '../lib/api';
import { useSession } from '../lib/session';
import {
  ANGLE_LABEL, MAX_AI_PHOTOS, MAX_PHOTOS, MIN_VIDEO_MS, WALK_ANGLE, WALK_MISSING_LABEL, aiPost, analyzeVideoInParts, arrangePhotos, checkVin, decodeVin, extractFrames, nextPhotoId, normVin, readCloseups,
  shrink, videoPhotos, vinOk, walkaroundPhoto, walkaroundStatus, walkaroundUpload, type AiStatus, type Closeups, type Findings, type Frame, type Photo, type VinDup, type WalkError, type WalkStatus,
} from '../lib/ai';
import { BODY_STYLES, DRIVETRAINS, STOCK_TAKEN_RE, VEHICLE_TYPE_OPTIONS, checkStock, normBodyStyle, normDrive, vehicleDefaults, type StockDup } from '../lib/options';
import { listingDescription } from '../lib/listing-description';
import type { Vehicle, VinDecode } from '../lib/types';
import { C, R } from '../lib/theme';
import { DecodedCard, type DecodedItem } from '../components/DecodedCard';
import { WalkaroundRecorder, type CapturedPhoto, type RecorderResult } from '../components/WalkaroundRecorder';
import { VoiceInputButton } from '../components/Voice';
import { Button, Cell, Field, Grid, Input, Notice, Select, notify, s as ui, tap } from '../components/ui';

/**
 * Add Vehicle — ONE screen for every way of adding a vehicle (no separate "Add with AI" / "Add with Video" / "Add
 * Manually" screens), laid out like the web portal's /dealer/inventory/ai page on a phone:
 *  · "AI Smart Input · Quick Fill" at the top: Record / Upload a walkaround video, Take / Upload photos, or type / paste
 *    the VIN and tap Decode VIN. Any of them fills in the form below; they can be combined (VIN + photos, video + extra photos).
 *    Works with AI switched off too: Decode VIN and the form still work.
 *  · "Only you can answer these" (price and history, never filled in by AI)
 *  · as soon as the VIN is decoded, or AI has read the video, the "X fields decoded" card (field names only) and the
 *    full vehicle form open below, already filled in; every value is tagged VIN / AI / You / Required and can be changed.
 *    Values the dealer changed are kept when AI finishes later.
 *  · Save as draft / Publish uploads the photos (POST /dealer/media) and saves the vehicle (POST /dealer/vehicles).
 */

/* ======================= fields of the form (same as the web) ======================= */
const OPT: Record<string, string[]> = {
  vtype: VEHICLE_TYPE_OPTIONS,
  body: BODY_STYLES,
  condition: ['Used', 'New'],
  ext: ['Black', 'White', 'Silver', 'Gray', 'Blue', 'Red', 'Green', 'Brown', 'Beige', 'Gold', 'Orange', 'Yellow', 'Purple'],
  int: ['Black', 'Gray', 'Beige', 'Brown', 'White', 'Red', 'Blue', 'Other'],
  trans: ['Automatic', 'Manual', 'CVT', 'Dual-Clutch'],
  drive: DRIVETRAINS,
  fuel: ['Gasoline', 'Diesel', 'Hybrid', 'Plug-in Hybrid', 'Electric', 'Biodiesel'],
  itype: ['Cloth', 'Leather', 'Leatherette', 'Suede', 'Vinyl'],
};
// [key, label, required, tip, prefix, suffix, size ('wide' = whole row), kind ('area' = multi-line, whole row)]
type FieldDef = [string, string, 0 | 1, string, string?, string?, string?, string?];
const SECTIONS: [string, string, FieldDef[]][] = [
  ['The Basics', 'Confirm your vehicle details.', [
    ['year', 'Year', 1, 'The model year, as 4 digits.'],
    ['make', 'Make', 1, 'The manufacturer, e.g. Toyota or Ford.'],
    ['model', 'Model', 1, 'The model name, e.g. Corolla or F-150.'],
    ['trim', 'Trim', 1, 'The version of the model, e.g. LE or XLT. Badged on the back or shown in the VIN report.'],
    ['vtype', 'Vehicle type', 0, 'The general category; decides which section of your website lists it.'],
    ['body', 'Body style', 1, 'The shape: sedan, SUV, pickup and so on. Facebook Marketplace needs it.'],
  ]],
  ['Pricing & Details', '', [
    ['price', 'Price', 1, 'The selling price buyers see, in US dollars.', '$'],
    ['fee', 'Processing fee', 0, 'Your documentation / processing fee. Filled in from Business details (Default processing fee); change it for this vehicle only. Never added to the CarGurus price.', '$'],
    ['msrp', 'MSRP', 0, 'The original manufacturer price when new. Optional.', '$'],
    ['mileage', 'Mileage', 1, 'The odometer reading in miles. AI reads it from the dashboard; please double-check it.', '', 'mi'],
    ['vin', 'VIN', 1, 'The 17-character Vehicle Identification Number.', '', '', 'wide'],
    ['stock', 'Stock number', 1, 'Your own stock number for this vehicle. Type it in; it is never created automatically.'],
    ['condition', 'Condition', 0, 'New or used.'],
    ['badge', 'Deal badge', 0, 'A short highlight on the listing, e.g. "One owner". Under 30 characters.', '', '', 'wide'],
  ]],
  ['Specifications', '', [
    ['ext', 'Exterior color', 1, 'The main paint color, read by AI from the photos.'],
    ['int', 'Interior color', 1, 'The main cabin color. Choose it yourself: it is never filled in by the VIN or AI.'],
    ['trans', 'Transmission', 1, 'How the vehicle changes gear.'],
    ['drive', 'Drivetrain', 0, 'Which wheels are powered.'],
    ['fuel', 'Fuel type', 0, 'What the vehicle runs on.'],
    ['engine', 'Engine', 0, 'Engine size and layout, e.g. 3.5L V6.'],
    ['hp', 'Horsepower', 0, 'Engine power output.', '', 'hp'],
    ['itype', 'Interior material', 0, 'What the seats are made of (cloth, leather …). Choose it yourself: it is never filled in by the VIN or AI. Added to the features list.'],
    ['mpg', 'Fuel economy', 0, 'Miles per gallon, city / highway. Optional.'],
    ['tank', 'Tank size', 0, 'Fuel tank size in US gallons. Optional.', '', 'gal'],
    ['doors', 'Doors', 0, 'Number of passenger doors.'],
    ['seats', 'Seats', 0, 'How many people it carries.'],
    ['owners', 'Previous owners', 0, 'Optional. How many people owned the vehicle before. Check the vehicle history report. Never filled in by AI.'],
    ['accidents', 'Accidents reported', 0, 'The number of accidents on the vehicle history report. Optional; never filled in by AI.'],
    ['options', 'Installed Options', 0, 'Options and features installed on this vehicle, one per line. Shown in the features list on your website.', '', '', 'wide', 'area'],
  ]],
  ['Description', 'Describe this vehicle.', [
    ['description', 'Description', 1, 'Written in your dealership’s format from the VIN record, what AI saw and your notes. Edit it freely.', '', '', 'wide', 'area'],
  ]],
  ['Online Search & Web Address', 'Auto-populated. Edit as needed.', [
    ['seoTitle', 'Search title', 0, 'The title shown in Google results and the browser tab.', '', '', 'wide'],
    ['slug', 'Web address', 0, 'The end of this vehicle’s web address.', '', '', 'wide'],
  ]],
];
const FORM_KEYS = SECTIONS.flatMap((s) => s[2].map((f) => f[0]));
const LABEL: Record<string, string> = {};
const REQUIRED: string[] = [];
SECTIONS.forEach((s) =>
  s[2].forEach((f) => {
    LABEL[f[0]] = f[1];
    if (f[2]) REQUIRED.push(f[0]);
  }),
);
/** source chip next to a label: [background, text color, text] */
const SRC_CHIP: Record<string, [string, string, string]> = {
  vin: ['#DBEAFE', '#1D4ED8', 'VIN'], ai: ['#EDE9FE', '#5B3FD6', '✨ AI'], unsure: ['#FEF3C7', '#92400E', '✨ Check'],
  you: ['#DCFCE7', '#15803D', 'You'], auto: ['#F1F5F9', '#475569', 'Auto'], miss: ['#FEE2E2', '#B91C1C', 'Required'],
};
/** where a value came from, for the "decoded" summary */
const FEE_NOTE = 'Your default processing fee from Business details. Change it here for this vehicle only.';

const FILLED_BY: Record<string, 'VIN' | 'AI'> = { vin: 'VIN', ai: 'AI', unsure: 'AI' };
const VSTEPS: [string, string][] = [
  ['read', 'Opening the video'], ['frames', 'Looking through your video'], ['audio', 'Listening to what you said'], ['ai', 'AI is reading the video'],
  ['close', 'Reading the VIN and mileage up close'], ['photos', 'Choosing the best photos'], ['vin', 'Looking up the VIN'],
];

type Mode = 'photos' | 'video';
type You = { price: string; condition: string; owners: string; accidents: string; notes: string; title: string };
/** Title status (Only you can answer this): written into the description's notes part, e.g. "Clean title." */
const TITLE_STATUS = ['Clean', 'Rebuilt', 'Salvage', 'Flood', 'Lemon Law Buyback', 'Bonded', 'Other'];
const titleLine = (t: string) => (!t ? '' : t === 'Other' ? '' : `${t} title.`);
/** the dealer's own words for the description: title status + Dealer notes */
const dealerNotes = (y: Pick<You, 'notes' | 'title'>) => [titleLine(y.title), String(y.notes || '').trim()].filter(Boolean).join(' ');
type Res = { v: Record<string, string>; src: Record<string, string>; ev: Record<string, string>; ok: Record<string, boolean> };
type Tone = 'ok' | 'warn' | 'bad' | 'info';
type Note = { tone: Tone; text: string };
type AiState = 'idle' | 'waiting' | 'running' | 'done' | 'error';
type StepSt = { st: 'run' | 'ok' | 'err' | 'skip'; text?: string };
/** form fields that are the answers of "Only you can answer these" (kept in step both ways) */
const YOU_KEYS: Record<string, keyof You> = { price: 'price', condition: 'condition', owners: 'owners', accidents: 'accidents' };

const lines = (s: string) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const clock = (ms: number) => {
  const sec = Math.round(ms / 1000);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};

function NoteBox({ n }: { n: Note }) {
  return <Notice tone={n.tone}>{n.text}</Notice>;
}
function Num({ n, ok }: { n: number | string; ok: boolean }) {
  return <View style={[st.num, ok && st.numOk]}>{ok ? <Check size={13} color="#FFFFFF" /> : <Text style={st.numText}>{n}</Text>}</View>;
}
function SourceTile({ title, text, icon, onPress, disabled, tint }: { title: string; text: string; icon: React.ReactNode; onPress: () => void; disabled?: boolean; tint?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [st.tile, disabled && { opacity: 0.45 }, pressed && { opacity: 0.85 }]}
    >
      <View style={[st.tileIcon, tint ? { backgroundColor: tint } : { backgroundColor: '#F1F5F9' }]}>{icon}</View>
      <Text style={st.tileTitle} numberOfLines={1} adjustsFontSizeToFit>{title}</Text>
      <Text style={st.tileText} numberOfLines={1}>{text}</Text>
    </Pressable>
  );
}
function CardHead({ n, ok, title, text, right }: { n: number | string; ok: boolean; title: string; text?: string; right?: React.ReactNode }) {
  return (
    <View style={st.hd}>
      <Num n={n} ok={ok} />
      <View style={{ flex: 1 }}>
        <Text style={st.h2}>{title}</Text>
        {text ? <Text style={st.p}>{text}</Text> : null}
      </View>
      {right}
    </View>
  );
}
function Seg({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <View style={st.seg}>
      {options.map((x) => (
        <Pressable
          key={x}
          accessibilityRole="button"
          accessibilityState={{ selected: value === x }}
          onPress={() => {
            tap();
            onChange(x);
          }}
          style={[st.segb, value === x && st.segOn]}
        >
          <Text style={[st.segText, value === x && { color: '#FFFFFF' }]}>{x}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/* ======================= photo strip (◀ ▶, ★ cover, ×) ======================= */
function Thumbs({ photos, onChange, disabled }: { photos: Photo[]; onChange: (p: Photo[]) => void; disabled?: boolean }) {
  const n = photos.length;
  if (!n) return null;
  const move = (i: number, j: number) => {
    if (j < 0 || j >= n) return;
    const a = photos.slice();
    [a[i], a[j]] = [a[j], a[i]];
    onChange(a);
  };
  return (
    <View style={st.thumbs}>
      {photos.map((p, i) => (
        <View key={p.id} style={st.th}>
          <Image source={{ uri: p.uri }} style={st.thImg} />
          <View style={st.thN}>
            <Text style={st.thNText}>
              {i + 1}
              {i === 0 ? ' · Cover' : ''}
            </Text>
          </View>
          {p.angle ? (
            <View style={st.thAng}>
              <Text style={st.thAngText} numberOfLines={1}>
                {ANGLE_LABEL[p.angle] || p.angle}
                {p.quality && p.quality <= 2 ? ' · blurry?' : ''}
              </Text>
            </View>
          ) : null}
          {!disabled ? (
            <>
              <Pressable hitSlop={6} style={[st.thBtn, st.thX]} accessibilityLabel={`Remove photo ${i + 1}`} onPress={() => onChange(photos.filter((x) => x.id !== p.id))}>
                <X size={13} color="#FFFFFF" />
              </Pressable>
              <View style={st.thBar}>
                <Pressable hitSlop={4} disabled={i === 0} style={[st.thSmall, i === 0 && { opacity: 0.3 }]} accessibilityLabel={`Move photo ${i + 1} left`} onPress={() => move(i, i - 1)}>
                  <ChevronLeft size={15} color="#FFFFFF" />
                </Pressable>
                <Pressable
                  hitSlop={4}
                  disabled={i === 0}
                  style={[st.thSmall, i === 0 && { opacity: 0.3 }]}
                  accessibilityLabel={`Make photo ${i + 1} the cover`}
                  onPress={() => onChange([p, ...photos.filter((x) => x.id !== p.id)])}
                >
                  <Star size={13} color="#FDE68A" />
                </Pressable>
                <Pressable hitSlop={4} disabled={i === n - 1} style={[st.thSmall, i === n - 1 && { opacity: 0.3 }]} accessibilityLabel={`Move photo ${i + 1} right`} onPress={() => move(i, i + 1)}>
                  <ChevronRight size={15} color="#FFFFFF" />
                </Pressable>
              </View>
            </>
          ) : null}
        </View>
      ))}
    </View>
  );
}

/* ================================ screen ================================ */
/**
 * The Add Vehicle screen. Two routes use it, like the web portal's /dealer/inventory/ai and /dealer/inventory/ai?mode=manual:
 *  · /vehicle/ai  — Add with AI: the AI Smart Input card (video, photos read by AI, Decode VIN) + the form
 *  · /vehicle/new — Add Manually (manual): VIN + Decode VIN, photos (not read by AI) and the full form, open right away
 */
export function AddVehicleScreen({ manual = false }: { manual?: boolean }) {
  const router = useRouter();
  const navigation = useNavigation();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{ mode?: string }>();
  const { me, dealership } = useSession();
  const dealer = dealership?.name || 'our dealership';

  // GET /dealer/ai/status
  const statusQ = useQuery({ queryKey: ['ai-status'], queryFn: () => api<AiStatus>('/dealer/ai/status'), staleTime: 5 * 60_000, retry: false });
  const status = statusQ.data || (statusQ.error ? { hasKey: false, provider: '', model: '', video: false, voice: false } : null);
  const aiOff = me?.tenant?.features?.ai === false || status?.hasKey === false;
  const canVideo = !aiOff && status?.video !== false;

  const [mode, _setMode] = useState<Mode>(params.mode === 'video' ? 'video' : 'photos');
  const modeRef = useRef<Mode>(mode);

  // VIN
  const [vin, setVin] = useState('');
  const vinRef = useRef('');
  const [vinHint, setVinHint] = useState<{ text: string; tone: 'muted' | 'bad' | 'warn' }>({ text: 'Looks up automatically when all 17 characters are entered.', tone: 'muted' });
  const [vinBusy, setVinBusy] = useState(false);
  const [decoded, _setDecoded] = useState<VinDecode | null>(null);
  const decodedRef = useRef<VinDecode | null>(null);
  const [vinNotes, setVinNotes] = useState<Note[]>([]);

  // photos
  const [photos, _setPhotos] = useState<Photo[]>([]);
  const photosRef = useRef<Photo[]>([]);
  const manualOrder = useRef(false);
  const sentIds = useRef<number[]>([]);
  /** photo id → server URL, so a failed save does not upload the same photo twice */
  const uploaded = useRef<Map<number, string>>(new Map());

  // AI
  const [ai, _setAi] = useState<Findings | null>(null);
  const aiRef = useRef<Findings | null>(null);
  const [aiState, _setAiState] = useState<AiState>('idle');
  const aiStateRef = useRef<AiState>('idle');
  const [aiErr, setAiErr] = useState('');
  const [aiMs, setAiMs] = useState(0);
  const aiVer = useRef(0);
  const lastRun = useRef('');

  // video
  const framesRef = useRef<Frame[]>([]);
  const [videoInfo, setVideoInfo] = useState<{ name: string; durationMs: number } | null>(null);
  const [vsteps, setVsteps] = useState<Record<string, StepSt>>({});
  const [vNotes, setVNotes] = useState<Note[]>([]);
  const [vDone, setVDone] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  // only you
  const [you, setYou] = useState<You>({ price: '', condition: 'Used', owners: '', accidents: '', notes: '', title: '' });
  const youRef = useRef(you);
  youRef.current = you;

  // results
  const [res, setRes] = useState<Res>({ v: {}, src: {}, ev: {}, ok: {} });
  const [rewriting, setRewriting] = useState(false);
  const [saving, setSaving] = useState('');
  const [savedDraft, setSavedDraft] = useState<string | null>(null);
  const [dup, setDup] = useState<VinDup | null>(null);
  // Add Manually: the full form is open from the start (like the web's ?mode=manual)
  const [formOpen, setFormOpen] = useState(manual);
  const touched = useRef<Set<string>>(new Set());
  const allowLeave = useRef(false);

  // scrolling to a field
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const content = useRef<React.ComponentRef<typeof View>>(null);
  const boxes = useRef<Record<string, React.ComponentRef<typeof View> | null>>({});
  const inputs = useRef<Record<string, React.ComponentRef<typeof TextInput> | null>>({});
  const vinInput = useRef<React.ComponentRef<typeof TextInput>>(null);

  const setPhotos = useCallback((p: Photo[]) => {
    photosRef.current = p;
    _setPhotos(p);
  }, []);
  const setAi = (a: Findings | null) => {
    aiRef.current = a;
    _setAi(a);
  };
  const setAiState = (x: AiState) => {
    aiStateRef.current = x;
    _setAiState(x);
  };
  const setDecoded = (d: VinDecode | null) => {
    decodedRef.current = d;
    _setDecoded(d);
  };

  useEffect(() => {
    navigation.setOptions({ title: manual ? 'Add Manually' : 'Add with AI' });
  }, [navigation, manual]);

  // keep the screen from being left by accident while there is work on it
  const dirty = !!vin || photos.length > 0 || !!videoInfo;
  useEffect(() => {
    // the stack's "beforeRemove" event (typed here: the root navigation object of expo-router is untyped)
    const nav = navigation as unknown as {
      addListener: (ev: 'beforeRemove', cb: (e: { preventDefault: () => void; data: { action: Parameters<typeof navigation.dispatch>[0] } }) => void) => () => void;
    };
    const unsub = nav.addListener('beforeRemove', (e) => {
      if (!dirty || allowLeave.current) return;
      e.preventDefault();
      Alert.alert('Leave without saving?', 'The VIN, photos and details on this screen will be lost.', [
        { text: 'Stay', style: 'cancel' },
        { text: 'Leave', style: 'destructive', onPress: () => navigation.dispatch(e.data.action) },
      ]);
    });
    return unsub;
  }, [navigation, dirty]);

  const goField = (k: string) => {
    const box = boxes.current[k];
    if (!box || !content.current) return;
    box.measureLayout(
      content.current,
      (_x: number, y: number) => {
        scroll.current?.scrollTo({ y: Math.max(0, y - 90), animated: true });
        setTimeout(() => inputs.current[k]?.focus(), 350);
      },
      () => undefined,
    );
  };

  /* ---------------- VIN ---------------- */
  const onVin = (raw: string) => {
    const v = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 17);
    setVin(v);
    vinRef.current = v;
    if (/[IOQ]/.test(v)) {
      setVinHint({ text: 'A VIN never contains I, O or Q. These are usually 1 or 0.', tone: 'bad' });
      return;
    }
    if (v.length < 17) {
      setVinHint({ text: 'Looks up automatically when all 17 characters are entered.', tone: 'muted' });
      if (decodedRef.current) {
        setDecoded(null);
        setVinNotes([]);
      }
      return;
    }
    if (!vinOk(v)) setVinHint({ text: 'Check this VIN: the 9th character doesn’t match the rest, which usually means a typo. Looking it up anyway…', tone: 'warn' });
    else setVinHint({ text: 'Looking up…', tone: 'muted' });
    void lookupVin(v);
  };

  const lookupVin = async (v: string) => {
    setVinBusy(true);
    setVinNotes([]);
    try {
      const d = await decodeVin(v);
      if (vinRef.current !== v) return;
      const f = d.fields;
      if (!f.make || !f.year) {
        setDecoded(null);
        setVinNotes([{ tone: 'bad', text: `We couldn’t find this VIN. ${(d.warnings || []).join(' ') || 'Check each character and try again.'}` }]);
        videoVinFailed();
        return;
      }
      const notes: Note[] = [];
      if (!d.clean && d.warnings.length) notes.push({ tone: 'warn', text: `The database flagged this VIN: ${d.warnings.join(' ')}` });
      // no vehicle summary line here: the decoded fields are listed in the "fields decoded" card below
      setVinNotes(notes);
      setVinHint({ text: '', tone: 'muted' });
      setDecoded(d);
      if (modeRef.current === 'video') await videoAfterVin(d);
    } catch (e) {
      if (vinRef.current === v) {
        setVinNotes([{ tone: 'bad', text: (e as Error).message }]);
        videoVinFailed();
      }
    } finally {
      setVinBusy(false);
    }
  };
  /** video: the VIN from the video could not be looked up — the form still opens (AI has read the video) */
  const videoVinFailed = () => {
    if (modeRef.current !== 'video' || !aiRef.current) return;
    vstep('vin', 'err', 'The VIN could not be looked up. Check it below.');
    if (aiStateRef.current === 'running') setAiState('done');
  };

  /* ---------------- photos + AI (starts by itself) ---------------- */
  /** a captured photo as a picked image */
  const snapAsset = (x: CapturedPhoto, i: number): ImagePicker.ImagePickerAsset => ({ uri: x.uri, width: x.width, height: x.height, type: 'image', fileName: `capture-${i + 1}.jpg`, mimeType: 'image/jpeg' });
  /** a captured photo as a listing photo (its place in the video kept for ordering) */
  const snapPhoto = (x: CapturedPhoto, i: number): Photo => ({ id: nextPhotoId(), uri: x.uri, width: x.width, height: x.height, name: `capture-${i + 1}.jpg`, mimeType: 'image/jpeg', t: Math.round(x.t * 1000), angle: null, quality: null });
  const addAssets = (assets: ImagePicker.ImagePickerAsset[]) => {
    const room = MAX_PHOTOS - photosRef.current.length;
    if (assets.length > room) Alert.alert('Photo limit', `A vehicle can have up to ${MAX_PHOTOS} photos.`);
    const add: Photo[] = assets.slice(0, Math.max(0, room)).map((a) => ({ id: nextPhotoId(), uri: a.uri, width: a.width, height: a.height, name: a.fileName, mimeType: a.mimeType, angle: null, quality: null }));
    if (!add.length) return;
    manualOrder.current = false;
    setPhotos([...photosRef.current, ...add]);
  };
  const changePhotos = (p: Photo[]) => {
    manualOrder.current = true;
    setPhotos(p);
  };

  /** open the phone's camera or photo / video picker; null when cancelled */
  const pickAssets = async (from: 'camera' | 'library', kind: 'images' | 'videos'): Promise<ImagePicker.ImagePickerAsset[] | null> => {
    // the camera needs permission; the system photo / video picker does not (Android photo picker / iOS PHPicker)
    if (from === 'camera') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Camera access needed', 'Allow camera access in your phone settings.');
        return null;
      }
    }
    const r =
      from === 'camera'
        ? await ImagePicker.launchCameraAsync(kind === 'images' ? { mediaTypes: ['images'], quality: 0.85 } : { mediaTypes: ['videos'], videoMaxDuration: 180 })
        : await ImagePicker.launchImageLibraryAsync(
            kind === 'images'
              ? { mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: Math.max(1, MAX_PHOTOS - photosRef.current.length), orderedSelection: true, quality: 0.85 }
              : { mediaTypes: ['videos'] },
          );
    if (r.canceled || !r.assets?.length) return null;
    return r.assets;
  };

  /* ---------------- AI Smart Input: one place to start (video, photos or VIN) ---------------- */
  /** Record / Upload walkaround video. Photos added before are replaced by the ones taken from the video (asked first). */
  /** Record Video opens the in-app guided recorder (web LandscapeVideoRecorder), not the phone's camera app */
  const [recorderOpen, setRecorderOpen] = useState(false);
  /**
   * Back from the recorder: { video, capturedPhotos }.
   *  · video (+ photos): the same pipeline as a picked video (upload → frames → AI); the captured photos go up with the
   *    video as the server's shutter photos, and every one the server does not use is added to the listing photos
   *  · photos only ("Done · Use Photos"): added to the vehicle's photos like Take Photos
   */
  const onRecorded = ({ video, capturedPhotos }: RecorderResult) => {
    if (video) {
      setMode('video');
      const asset: ImagePicker.ImagePickerAsset = { uri: video.uri, width: 1920, height: 1080, type: 'video', duration: video.durationMs, fileName: video.fileName, mimeType: video.mimeType };
      void handleVideo(asset, capturedPhotos);
      return;
    }
    if (!capturedPhotos.length) return;
    if (modeRef.current === 'video' && !videoInfo) setMode('photos');
    addAssets(capturedPhotos.map(snapAsset));
  };
  const startVideo = async (from: 'camera' | 'library' | 'system') => {
    if (!canVideo) return;
    const go = async () => {
      if (from === 'camera') {
        setRecorderOpen(true);
        return;
      }
      const a = await pickAssets(from === 'system' ? 'camera' : 'library', 'videos');
      if (!a) return;
      setMode('video');
      void handleVideo(a[0]);
    };
    if (modeRef.current === 'photos' && photosRef.current.length) {
      Alert.alert('Use a video instead?', 'The photos you added are replaced by the best photos from your walkaround video. The VIN and the details you typed are kept.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Use video', onPress: () => void go() },
      ]);
      return;
    }
    await go();
  };
  /** Take / Upload photos. After a video they are added to the photos taken from it. */
  const startPhotos = async (from: 'camera' | 'library') => {
    const a = await pickAssets(from, 'images');
    if (!a) return;
    if (modeRef.current === 'video' && !videoInfo) setMode('photos');
    addAssets(a);
  };
  /** Decode VIN button (it also looks itself up as soon as all 17 characters are typed) */
  const decodeNow = () => {
    const v = vinRef.current;
    if (v.length !== 17) {
      setVinHint({ text: `Enter all 17 characters of the VIN (${v.length} so far).`, tone: 'bad' });
      vinInput.current?.focus();
      return;
    }
    if (/[IOQ]/.test(v)) {
      setVinHint({ text: 'A VIN never contains I, O or Q. These are usually 1 or 0.', tone: 'bad' });
      return;
    }
    setVinHint({ text: vinOk(v) ? 'Looking up…' : 'Check this VIN: the 9th character doesn’t match the rest, which usually means a typo. Looking it up anyway…', tone: vinOk(v) ? 'muted' : 'warn' });
    void lookupVin(v);
  };

  const photoKey = useMemo(() => photos.map((p) => p.id).sort((a, b) => a - b).join(','), [photos]);

  const runAI = useCallback(async () => {
    const d = decodedRef.current;
    if (!d) return;
    const ver = ++aiVer.current;
    const key = `${vinRef.current}|${photosRef.current.map((p) => p.id).sort((a, b) => a - b).join(',')}`;
    setAiState('running');
    setAiErr('');
    const sent = photosRef.current.slice(0, MAX_AI_PHOTOS);
    sentIds.current = sent.map((p) => p.id);
    const t0 = Date.now();
    try {
      // small copies for the AI (made once per photo)
      const data = new Map<number, string>();
      for (const p of sent) data.set(p.id, p.data || (await shrink(p.uri, p.width, p.height, 512, 0.8)));
      if (ver !== aiVer.current) return;
      const f = d.fields;
      const r = await aiPost<{ findings: Findings }>('analyze', {
        vehicle: { year: f.year, make: f.make, model: f.model, trim: f.trim, body: f.body },
        images: sent.map((p) => ({ media_type: 'image/jpeg', data: data.get(p.id) })),
      });
      if (ver !== aiVer.current) return;
      const labels = new Map<number, { angle: string; quality: number }>();
      (r.findings.photos || []).forEach((x) => {
        const p = sent[x.n - 1];
        if (p) labels.set(p.id, x);
      });
      let next: Photo[] = photosRef.current.map((p) => {
        const l = labels.get(p.id);
        return { ...p, data: p.data || data.get(p.id), ...(l ? { angle: l.angle, quality: l.quality } : {}) };
      });
      const coverP = r.findings.best_cover_photo ? sent[r.findings.best_cover_photo - 1] : null;
      if (!manualOrder.current) next = arrangePhotos(next, coverP ? coverP.id : null);
      setPhotos(next);
      setAi(r.findings);
      setAiMs(Date.now() - t0);
      setAiState('done');
      lastRun.current = key;
    } catch (e) {
      if (ver !== aiVer.current) return;
      setAiState('error');
      setAiErr((e as Error).message);
    }
  }, [setPhotos]);

  useEffect(() => {
    if (mode === 'video') return;
    // Add Manually: AI does not read the photos (like the web's Add Manually)
    if (!decoded || !photos.length || aiOff || manual) {
      aiVer.current++;
      setAiState('idle');
      setAi(null);
      lastRun.current = '';
      return;
    }
    if (lastRun.current === `${vinRef.current}|${photoKey}` && aiStateRef.current === 'done') return;
    setAiState('waiting');
    const t = setTimeout(() => void runAI(), 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [decoded, photoKey, mode, aiOff]);

  /* ---------------- mode ---------------- */
  const setMode = (m: Mode) => {
    if (modeRef.current === m) return;
    if (m === 'video' && !canVideo) return;
    modeRef.current = m;
    _setMode(m);
    aiVer.current++;
    setPhotos([]);
    uploaded.current.clear();
    framesRef.current = [];
    setVideoInfo(null);
    setAi(null);
    setAiState('idle');
    setAiErr('');
    setVsteps({});
    setVNotes([]);
    setVDone(false);
    lastRun.current = '';
    touched.current.clear();
    setFormOpen(!!decodedRef.current);
  };

  /* ---------------- walkaround video ---------------- */
  const vstep = (key: string, x: StepSt['st'], text?: string) => setVsteps((cur) => ({ ...cur, [key]: { st: x, text: text ?? cur[key]?.text } }));

  /** the newest video run: a run that is no longer the newest stops (another video was picked meanwhile) */
  const videoRun = useRef(0);

  /**
   * The walkaround on the server (FFmpeg + AI once per video, stored by the video's fingerprint): every frame turned
   * upright, photos chosen by score, the same stored photos in the same order as on the web portal.
   * Returns null when this server can't do it (FFmpeg not installed, or an older backend): the phone method runs.
   */
  const videoOnServer = async (
    a: ImagePicker.ImagePickerAsset,
    live: () => boolean,
    snaps: CapturedPhoto[] = [],
  ): Promise<{ findings: Findings; photos: Photo[]; closeups: Closeups | null; missing: string[] } | null | 'stale'> => {
    let stt: WalkStatus;
    try {
      stt = await walkaroundUpload(
        { uri: a.uri, name: a.fileName, mimeType: a.mimeType },
        (pct) => live() && vstep('read', 'run', `Uploading the video${snaps.length ? ` and ${snaps.length} photo${snaps.length > 1 ? 's' : ''}` : ''} (${pct}%)`),
        snaps.map((x) => ({ uri: x.uri, t: x.t })),
      );
    } catch (e) {
      const err = e as WalkError;
      if (err?.code === 'NO_FFMPEG' || err?.status === 404) return null;
      throw new Error(err?.message || 'The video upload failed.');
    }
    if (!live()) return 'stale';
    vstep('read', 'ok', stt.status === 'done' ? 'Same video as before: using its saved photos' : 'Video uploaded');
    const order = ['frames', 'ai', 'close', 'photos'];
    const keyOf: Record<string, string> = { queued: 'frames', frames: 'frames', orient: 'frames', ai: 'ai', photos: 'photos', close: 'close' };
    let misses = 0;
    while (stt.status !== 'done') {
      if (stt.status === 'error') throw new Error(stt.error || 'The video could not be processed. Please try again.');
      const key = keyOf[stt.step || 'frames'] || 'frames';
      order.slice(0, order.indexOf(key)).forEach((k) => vstep(k, 'ok'));
      vstep(key, 'run', stt.detail || undefined);
      await new Promise((r) => setTimeout(r, 1500));
      if (!live()) return 'stale';
      try {
        stt = await walkaroundStatus(stt.id);
        misses = 0;
      } catch (e) {
        // a short network hiccup while polling is retried; the job keeps running on the server
        if (++misses >= 5) throw e;
      }
    }
    const r = stt.result;
    if (!r) throw new Error('The video could not be processed. Please try again.');
    vstep('frames', 'ok', `Checked ${r.checked} moments of your ${Math.round(r.dur)} s video and judged the ${r.candidates} best frames${r.turned ? ` (${r.turned} turned upright)` : ''}`);
    vstep('audio', 'ok', r.findings?.spoken_notes?.length ? 'Got the sound' : 'Sound checked');
    setAi(r.findings);
    vstep('ai', 'ok', 'AI read the video');
    const out: Photo[] = [];
    for (let k = 0; k < r.photos.length; k++) {
      const p = r.photos[k];
      vstep('photos', 'run', `Loading the photos (${k + 1} of ${r.photos.length})`);
      const uri = await walkaroundPhoto(r.id, p.file);
      out.push({ id: nextPhotoId(), uri, width: 0, height: 0, name: `${p.file.replace(/\.[a-z0-9]+$/i, '')}.jpg`, mimeType: 'image/jpeg', t: Math.round((p.t || 0) * 1000), angle: WALK_ANGLE[p.angle] || p.angle, quality: null });
      if (!live()) return 'stale';
    }
    // captured photos the server did not pick (matched by their time in the video) are added after its photos
    const usedTimes = r.photos.filter((p) => p.manual).map((p) => p.t || 0);
    const extra = snaps.filter((x) => {
      const i = usedTimes.findIndex((t) => Math.abs(t - x.t) < 0.05);
      if (i < 0) return true;
      usedTimes.splice(i, 1);
      return false;
    });
    const added = extra.slice(0, Math.max(0, MAX_PHOTOS - out.length)).map(snapPhoto);
    out.push(...added);
    manualOrder.current = false;
    // already in the dealership order (cover first, then front · side & rear · interior · cargo / engine / wheel); then the other captured photos
    setPhotos(out);
    vstep('photos', 'ok', `${out.length} photos chosen and arranged, best cover first${snaps.length ? ` (with your ${snaps.length} captured photo${snaps.length > 1 ? 's' : ''})` : ''}`);
    return { findings: r.findings || {}, photos: out, closeups: r.closeups || null, missing: (r.missing || []).map((m) => WALK_MISSING_LABEL[m] || m) };
  };

  const handleVideo = async (a: ImagePicker.ImagePickerAsset, snaps: CapturedPhoto[] = []) => {
    const durationMs = a.duration || 0;
    if (durationMs && durationMs < MIN_VIDEO_MS) {
      Alert.alert('Video too short', `Film at least 30 seconds around the car.${snaps.length ? ' Your captured photos were added.' : ''}`);
      if (snaps.length) {
        setMode('photos');
        addAssets(snaps.map(snapAsset));
      }
      return;
    }
    const name = a.fileName || 'Walkaround video';
    setVideoInfo({ name, durationMs });
    setVsteps({});
    setVNotes([]);
    setVDone(false);
    setPhotos([]);
    uploaded.current.clear();
    setAi(null);
    setAiState('running');
    setAiErr('');
    const run = ++videoRun.current;
    const live = () => run === videoRun.current;
    try {
      let findings: Findings;
      let chosen: Photo[];
      let cl: Closeups | null;
      let missing: string[] = [];
      // the server first (the same stored photos on every portal); the phone method only when the server can't
      vstep('read', 'run', 'Uploading the video');
      const srv = await videoOnServer(a, live, snaps);
      if (srv === 'stale') return;
      if (srv) {
        findings = srv.findings;
        chosen = srv.photos;
        cl = srv.closeups;
        missing = srv.missing;
      } else {
        vstep('read', 'ok', `Opened your video${durationMs ? ` (${clock(durationMs)})` : ''}`);
        vstep('frames', 'run');
        const frames = await extractFrames({ uri: a.uri, name, durationMs }, (d, t) => vstep('frames', 'run', `Looking through your video (${d} of ${t} moments)`));
        framesRef.current = frames;
        vstep('frames', 'ok', `Took ${frames.length} still pictures from your ${Math.round(durationMs / 1000)} s video for AI`);
        vstep('audio', 'skip', 'The sound isn’t read on the phone. Type anything buyers should know in “Only you can answer these”.');
        vstep('ai', 'run');
        const r0 = await analyzeVideoInParts(frames, (d, t) => vstep('ai', 'run', `AI is reading the video (${d} of ${t} parts done)`));
        setAi(r0.findings);
        vstep('ai', 'ok', `AI read the video${r0.missed ? ` (${r0.missed} part${r0.missed > 1 ? 's' : ''} skipped: AI was busy)` : ''}`);
        // close-ups of the VIN and the odometer go to the AI while the listing photos are chosen
        vstep('close', 'run');
        const clP: Promise<Closeups | null> = readCloseups(frames, r0.findings).catch(() => null);
        vstep('photos', 'run');
        chosen = videoPhotos(frames, r0.findings);
        // the photos captured in the recorder, after the ones taken from the video
        chosen = [...chosen, ...snaps.slice(0, Math.max(0, MAX_PHOTOS - chosen.length)).map(snapPhoto)];
        manualOrder.current = false;
        setPhotos(chosen);
        vstep('photos', 'ok', `${chosen.length} photos chosen and arranged, best cover first`);
        findings = r0.findings;
        cl = await clP;
      }
      if (!live()) return;
      const f: Findings = { ...(aiRef.current || findings) };
      const v1 = f.vin_in_video || { value: null, confidence: 'low', evidence: '' };
      let found: string | null = null;
      let vinWarn = '';
      if (cl?.vin?.valid) found = cl.vin.value;
      else if (vinOk(v1.value)) found = String(v1.value).toUpperCase();
      else {
        const guess = cl?.vin?.value || v1.value;
        if (guess) {
          found = String(guess).toUpperCase().replace(/[^A-Z0-9]/g, '');
          vinWarn = 'The VIN was hard to read, so one character may be wrong. Please compare it with the sticker.';
        }
      }
      if (cl?.odometer_miles?.value) f.odometer_miles = { value: cl.odometer_miles.value, confidence: cl.odometer_miles.confidence, evidence: 'Close-up of the dashboard in your video' };
      setAi(f);
      const odo = f.odometer_miles?.value;
      vstep('close', found || odo ? 'ok' : 'err', [found ? `VIN read${vinWarn ? ' (please check it)' : ''}` : 'VIN not readable', odo ? 'mileage read' : 'mileage not readable'].join(', '));
      const sn = f.spoken_notes || [];
      if (sn.length && !youRef.current.notes.trim()) setYou((y) => ({ ...y, notes: `${sn.join('. ')}.` }));
      const notes: Note[] = [
        {
          tone: 'ok',
          text: `Found in your video: ${[f.seen_vehicle || null, found ? 'VIN' : null, odo ? `${Number(odo).toLocaleString('en-US')} mi` : null, f.exterior_color?.value ? `${f.exterior_color.value} paint` : null, `${chosen.length} photos`]
            .filter(Boolean)
            .join(' · ')}`,
        },
      ];
      if (vinWarn) notes.push({ tone: 'warn', text: vinWarn });
      if (missing.length) notes.push({ tone: 'info', text: `Tip: these outside angles weren’t filmed: ${missing.join(', ')}. Add photos of them below, or film them next time.` });
      if (!odo) notes.push({ tone: 'info', text: 'The mileage couldn’t be read. Type it in the form below. Tip: film the dashboard for 3 seconds with the car switched on.' });
      setVNotes(notes);
      setVDone(true);
      if (found && found.length === 17) {
        vstep('vin', 'run');
        onVin(found);
      } else {
        vstep('vin', 'err', 'VIN not readable in the video. Please type it below.');
        setAiState('done');
        setTimeout(() => vinInput.current?.focus(), 300);
      }
      notify(true);
    } catch (e) {
      notify(false);
      setAiState('error');
      setAiErr((e as Error).message);
      setVsteps((cur) => Object.fromEntries(Object.entries(cur).map(([k, x]) => [k, x.st === 'run' ? { ...x, st: 'err' as const } : x])));
      setVNotes([{ tone: 'bad', text: (e as Error).message || 'The video could not be read.' }]);
      // the captured photos are never lost: keep them even when the video could not be read
      if (snaps.length && live()) {
        const have = new Set(photosRef.current.map((p) => p.uri));
        const keep = snaps.filter((x) => !have.has(x.uri)).map(snapPhoto);
        if (keep.length) setPhotos([...photosRef.current, ...keep].slice(0, MAX_PHOTOS));
      }
    }
  };

  /** video: once the VIN is known — compare with what was seen, and write the description */
  const videoAfterVin = async (d: VinDecode) => {
    const a = aiRef.current;
    if (!a) return;
    const f = d.fields;
    vstep('vin', 'ok', `VIN found: ${[f.year, f.make, f.model].join(' ')}`);
    const seen = String(a.seen_vehicle || '').toLowerCase();
    setAi({
      ...a,
      vehicle_matches_vin:
        seen && f.make && !seen.includes(f.make.toLowerCase()) ? { status: 'mismatch', note: `The video looks like a ${a.seen_vehicle}, but the VIN is a ${f.make} ${f.model}.` } : { status: 'match', note: '' },
    });
    setAiState('running');
    const facts = {
      dealership: dealer, Year: f.year, Make: f.make, Model: f.model, Trim: f.trim, 'Body style': f.body, Engine: f.engine, Drivetrain: f.drive, 'Fuel type': f.fuel,
      'Exterior color': a.exterior_color?.value, 'Interior color': a.interior_color?.value, 'Interior material': a.interior_material?.value,
      Transmission: f.trans || a.transmission?.value || '',
      Features: (a.features || []).filter((x) => x.confidence !== 'low').map((x) => x.name),
    };
    try {
      const r = await aiPost<{ text: string }>('write-description', { facts });
      setAi({ ...(aiRef.current as Findings), description: r.text });
    } catch {
      setAi({ ...(aiRef.current as Findings), description: '' });
    }
    setAiState('done');
  };

  /* ---------------- dealership defaults and the description format ---------------- */
  // Business details: the Default processing fee (pre-filled in every new vehicle — VIN / photos / video) and the
  // dealership for the description
  const defaultsRef = useRef<{ fee: string; dealer: { name?: string } }>({ fee: '', dealer: {} });
  useEffect(() => {
    let live = true;
    void vehicleDefaults().then((r) => {
      if (!live) return;
      const fee = r.processingFee ? String(r.processingFee) : '';
      defaultsRef.current = { fee, dealer: r.dealer };
      // the form may already be open: fill the fee unless the dealer typed one
      if (fee)
        setRes((R) =>
          touched.current.has('fee') || String(R.v.fee || '').trim() || !('price' in R.v)
            ? R
            : { ...R, v: { ...R.v, fee }, src: { ...R.src, fee: 'auto' }, ev: { ...R.ev, fee: FEE_NOTE } },
        );
    });
    return () => {
      live = false;
    };
  }, []);
  /**
   * The description in the dealership's format, from the details in the form:
   *   "2014 TOYOTA COROLLA LE PLUS <notes> Come check it out before it's gone. We have a $199 processing fee."
   *   (blank line) "197k miles White $6500 <VIN>"
   * notes = the dealer's own notes word for word; else the AI's short sentences (photos / video / Rewrite with AI);
   * else short facts from the details. It keeps up with the form (price, mileage, fee …) until the dealer types in it.
   */
  const aiNotesRef = useRef('');
  const descFrom = (v: Record<string, string>, notes: string) =>
    listingDescription(
      {
        year: v.year, make: v.make, model: v.model, trim: v.trim, exteriorColor: v.ext, engine: v.engine, transmission: v.trans,
        drivetrain: v.drive, mileage: v.mileage, price: v.price, vin: v.vin, processingFee: v.fee, owners: v.owners, accidents: v.accidents,
        features: lines(v.options || ''), safetyFeatures: lines(v.safety || ''), notes,
      },
      { name: defaultsRef.current.dealer.name || dealer, fee: defaultsRef.current.fee },
    );

  /* ---------------- the full form (opens by itself) ---------------- */
  const buildResults = () => {
    const d = decodedRef.current;
    const f: Record<string, string | undefined> = d?.fields || {};
    const a = aiRef.current;
    const y = youRef.current;
    const Rs: Res = { v: {}, src: {}, ev: {}, ok: {} };
    const set = (k: string, val: unknown, src: string, ev?: string) => {
      Rs.v[k] = val == null ? '' : String(val);
      Rs.src[k] = Rs.v[k] ? src : REQUIRED.includes(k) && ['vin', 'ai', 'unsure'].includes(src) ? 'miss' : '';
      if (ev) Rs.ev[k] = ev;
    };
    const aiSet = (k: string, x: Findings['exterior_color'], fmt?: (v: string | number) => string) => {
      if (x && x.value != null && x.value !== '') set(k, fmt ? fmt(x.value) : x.value, x.confidence === 'high' ? 'ai' : 'unsure', x.evidence);
      else {
        Rs.v[k] = '';
        Rs.src[k] = REQUIRED.includes(k) ? 'miss' : '';
        Rs.ev[k] = x && x.evidence && x.evidence !== 'not visible' ? x.evidence : 'Not visible in the photos. Please enter it.';
      }
    };
    (['year', 'make', 'model', 'trim', 'vtype', 'body', 'engine', 'hp', 'fuel', 'drive', 'trans', 'doors', 'seats'] as const).forEach((k) => set(k, f[k], 'vin'));
    if (Rs.v.trim) Rs.v.trim = Rs.v.trim.toUpperCase();
    if (Rs.v.body) Rs.v.body = normBodyStyle(Rs.v.body);
    if (Rs.v.drive) Rs.v.drive = normDrive(Rs.v.drive);
    ['trim', 'trans', 'body'].forEach((k) => {
      if (!Rs.v[k]) Rs.ev[k] = d ? 'Not in the VIN record. Please choose it.' : 'Please choose it.';
    });
    set('vin', vinRef.current, 'you');
    // the dealer's own stock number: typed in, never generated
    Rs.v.stock = '';
    Rs.src.stock = 'miss';
    Rs.ev.stock = 'Enter your own stock number.';
    set('price', String(y.price || '').replace(/[^0-9.]/g, ''), 'you');
    set('condition', y.condition, 'you');
    set('owners', y.owners, 'you');
    set('accidents', y.accidents, 'you');
    ['msrp', 'badge', 'mpg', 'tank'].forEach((k) => set(k, '', ''));
    // the dealership's default processing fee (Business details); the dealer can change it for this vehicle
    const defFee = defaultsRef.current.fee;
    set('fee', defFee, defFee ? 'auto' : '', defFee ? FEE_NOTE : undefined);
    // the dealer's own notes win; otherwise the AI's short sentences about what it saw
    aiNotesRef.current = dealerNotes(y) ? '' : String(a?.description || '').trim();
    const vinSafety = d?.safety || [];
    if (a) {
      aiSet('ext', a.exterior_color);
      if (!Rs.v.trans && a.transmission?.value) aiSet('trans', a.transmission); // the VIN record often leaves it out
      aiSet('mileage', a.odometer_miles, (v) => String(v).replace(/[^0-9]/g, ''));
      const feats = (a.features || []).filter((x) => x.confidence !== 'low').map((x) => x.name);
      set('options', feats.join('\n'), feats.length ? 'ai' : '', (a.features || []).map((x) => `${x.name} (${x.evidence})`).join(' · '));
      const aiSafe = (a.safety_features || []).filter((x) => x.confidence !== 'low').map((x) => x.name);
      const safe = vinSafety.slice();
      aiSafe.forEach((n) => {
        if (!safe.some((x) => x.toLowerCase() === n.toLowerCase())) safe.push(n);
      });
      set('safety', safe.join('\n'), aiSafe.length ? 'ai' : safe.length ? 'vin' : '', vinSafety.length ? `${vinSafety.length} from the official VIN record${aiSafe.length ? `, ${aiSafe.length} seen by AI` : ''}` : '');
    } else {
      ['ext', 'mileage'].forEach((k) => {
        Rs.v[k] = '';
        Rs.src[k] = REQUIRED.includes(k) ? 'miss' : '';
        Rs.ev[k] = 'No AI reading. Please enter it.';
      });
      set('options', '', '');
      set('safety', vinSafety.join('\n'), vinSafety.length ? 'vin' : '');
    }
    // the description in the dealership's format (it keeps up as the form is filled in)
    {
      const t = descFrom(Rs.v, aiNotesRef.current || dealerNotes(y));
      Rs.v.description = t;
      Rs.src.description = t ? 'auto' : 'miss';
      Rs.ev.description = t
        ? `Written from ${dealerNotes(y) ? 'your notes' : aiNotesRef.current ? `the VIN record and the ${modeRef.current === 'video' ? 'video' : 'photos'}` : 'the details above'}; price, mileage and fee update as you fill them in. Type in it to make it your own.`
        : 'Please write a short description.';
    }
    // interior color and interior material (cloth, leather …): never from the VIN record, photos or video —
    // always the dealer's own choice
    Rs.v.int = '';
    Rs.src.int = 'miss';
    Rs.ev.int = 'Choose the interior color yourself. It is never filled in automatically.';
    Rs.v.itype = '';
    Rs.src.itype = '';
    Rs.ev.itype = 'Choose the interior material yourself. It is never filled in automatically.';
    // AI's "Photo 3" refers to the order sent; show the number the photo has now
    if (modeRef.current !== 'video' && sentIds.current.length)
      Object.keys(Rs.ev).forEach((k) => {
        if (Rs.ev[k])
          Rs.ev[k] = String(Rs.ev[k]).replace(/Photo (\d+)/gi, (m, n) => {
            const id = sentIds.current[Number(n) - 1];
            const i = photosRef.current.findIndex((p) => p.id === id);
            return i >= 0 ? `Photo ${i + 1}` : m;
          });
      });
    const name = [Rs.v.year, Rs.v.make, Rs.v.model, Rs.v.trim].filter(Boolean).join(' ');
    set('seoTitle', name ? `${name} for sale | ${dealer}` : '', 'auto');
    set('slug', slugify(name), 'auto');
    // what the dealer already changed in the form stays as they typed it
    setRes((P) => {
      for (const k of touched.current) {
        if (!(k in P.v)) continue;
        Rs.v[k] = P.v[k];
        Rs.src[k] = P.src[k];
        if (P.ev[k] !== undefined) Rs.ev[k] = P.ev[k];
        else delete Rs.ev[k];
        if (P.ok[k]) Rs.ok[k] = true;
      }
      return Rs;
    });
  };

  // open the full form as soon as the VIN is decoded or AI has read the video
  useEffect(() => {
    if (decoded || (mode === 'video' && vDone)) setFormOpen(true);
  }, [decoded, vDone, mode]);
  // and keep it filled in: new VIN / AI results and the "Only you" answers flow in (changed fields are kept)
  useEffect(() => {
    if (formOpen) buildResults();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formOpen, decoded, ai, aiState, you]);

  // an automatic description keeps up with the details until the dealer types in it
  useEffect(() => {
    if (res.src.description !== 'auto' || touched.current.has('description')) return;
    const t = descFrom(res.v, aiNotesRef.current || dealerNotes(you));
    if (t && t !== res.v.description) setRes((R) => (R.src.description === 'auto' ? { ...R, v: { ...R.v, description: t } } : R));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [res.v, res.src.description, you.notes, you.title]);

  // duplicate VIN (exact, trimmed, upper-case) — the VIN typed at the top, or the one in the form once it is open
  const formVin = normVin(formOpen && touched.current.has('vin') ? res.v.vin : vin);
  useEffect(() => {
    if (formVin.length !== 17) {
      setDup(null);
      return;
    }
    let live = true;
    const t = setTimeout(() => void checkVin(formVin, savedDraft || undefined).then((r) => live && setDup(r)), 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [formVin, savedDraft]);

  /* ---------------- duplicate stock number (another vehicle for sale) ---------------- */
  const [stockDup, setStockDup] = useState<StockDup | null>(null);
  const stockNow = String(res.v.stock || '').trim();
  useEffect(() => {
    if (!stockNow) {
      setStockDup(null);
      return;
    }
    let live = true;
    const t = setTimeout(() => void checkStock(stockNow, savedDraft || undefined).then((r) => live && setStockDup(r)), 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [stockNow, savedDraft]);

  /* ---------------- form values ---------------- */
  const setField = (k: string, val: string) => {
    // price and history are the "Only you can answer these" answers: one value, shown in both places
    if (YOU_KEYS[k]) setYou((y) => ({ ...y, [YOU_KEYS[k]]: val }));
    else touched.current.add(k);
    setRes((Rs) => {
      const src = { ...Rs.src };
      const ev = { ...Rs.ev };
      const ok = { ...Rs.ok };
      if (src[k] === 'miss' && val.trim()) {
        src[k] = 'you';
        ev[k] = '';
      }
      if (src[k] === 'unsure') ok[k] = true; // touching it counts as checked
      return { v: { ...Rs.v, [k]: val }, src, ev, ok };
    });
  };

  /**
   * Mileage and stock number in "Only You Can Answer These": the same values as in the form below (one value, shown in
   * both places). What the dealer types there is theirs and is kept when AI finishes later.
   */
  const setOwn = (k: 'mileage' | 'stock', val: string) => {
    setField(k, val);
    setRes((Rs) => ({ ...Rs, src: { ...Rs.src, [k]: val.trim() ? 'you' : REQUIRED.includes(k) ? 'miss' : '' }, ev: { ...Rs.ev, [k]: '' } }));
  };

  const missingReq = (() => {
    const m = REQUIRED.filter((k) => !String(res.v[k] || '').trim());
    if (res.v.vin && res.v.vin.length !== 17 && !m.includes('vin')) m.push('vin');
    if (res.v.price && !(Number(res.v.price) > 0) && !m.includes('price')) m.push('price');
    if (photos.length === 0) m.push('photos');
    return m;
  })();
  const toCheck = Object.keys(res.src).filter((k) => res.src[k] === 'unsure' && !res.ok[k] && res.v[k]);

  const rewriteDesc = async () => {
    setRewriting(true);
    const facts: Record<string, unknown> = { dealership: dealer };
    ['year', 'make', 'model', 'trim', 'body', 'engine', 'fuel', 'drive', 'trans', 'ext', 'int', 'itype', 'condition', 'owners', 'accidents'].forEach((k) => {
      if (res.v[k]) facts[LABEL[k]] = res.v[k];
    });
    facts.Features = lines(res.v.options);
    facts['Safety features'] = lines(res.v.safety);
    if (you.title) facts['Title status'] = you.title;
    if (you.notes) facts['Dealer notes'] = you.notes;
    try {
      const r = await aiPost<{ text: string }>('write-description', { facts });
      // the AI writes the sentences; the header, closing line, fee and spec line are added around them
      aiNotesRef.current = r.text;
      touched.current.delete('description');
      setRes((Rs) => ({ ...Rs, v: { ...Rs.v, description: descFrom(Rs.v, r.text) }, src: { ...Rs.src, description: 'auto' }, ev: { ...Rs.ev, description: '' } }));
      notify(true);
    } catch (e) {
      notify(false);
      Alert.alert('The description was not rewritten', (e as Error).message);
    } finally {
      setRewriting(false);
    }
  };

  /* ---------------- save ---------------- */
  /** the same body as the web portal (POST /dealer/vehicles, PATCH /dealer/vehicles/:id) */
  const vehicleBody = (status: 'PUBLISHED' | 'DRAFT', images: string[]) => {
    const v = res.v;
    const feats = lines(v.options);
    if (v.itype && !feats.some((x) => x.toLowerCase().includes(v.itype.toLowerCase()))) feats.push(`${v.itype} seats`);
    const body: Record<string, unknown> = {
      status,
      year: v.year ? Number(v.year) : null,
      make: v.make, model: v.model, trim: v.trim, vehicleType: v.vtype, bodyStyle: v.body, condition: v.condition || 'Used',
      price: v.price, processingFee: v.fee, msrp: v.msrp, mileage: v.mileage, vin: String(v.vin || '').toUpperCase().trim(), stockNumber: v.stock, dealLabel: v.badge,
      exteriorColor: v.ext, interiorColor: v.int, transmission: v.trans, drivetrain: v.drive, fuelType: v.fuel, engine: v.engine, horsepower: v.hp,
      mpg: v.mpg, fuelTank: v.tank, doors: v.doors, seats: v.seats, owners: v.owners, accidents: v.accidents,
      description: v.description, features: feats, safetyFeatures: lines(v.safety),
      title: [v.year, v.make, v.model, v.trim].filter(Boolean).join(' '), metaTitle: v.seoTitle, images, featured: false,
    };
    if (String(v.slug || '').trim()) body.slug = slugify(v.slug);
    return body;
  };

  /** POST /dealer/media, 3 at a time, in order; photos already uploaded by an earlier try are not sent again */
  const uploadAll = async (): Promise<string[]> => {
    const list = photosRef.current;
    let done = list.filter((p) => uploaded.current.has(p.id)).length;
    let failed = 0;
    setSaving(`Uploading photos (${done} of ${list.length})…`);
    for (let i = 0; i < list.length; i += 3) {
      await Promise.all(
        list.slice(i, i + 3).map(async (p, k) => {
          if (uploaded.current.has(p.id)) return;
          try {
            const f = await uploadPhoto({ uri: p.uri, name: p.name || `photo-${i + k + 1}.jpg`, mimeType: p.mimeType || 'image/jpeg' });
            uploaded.current.set(p.id, f.url);
            setSaving(`Uploading photos (${++done} of ${list.length})…`);
          } catch {
            failed++;
          }
        }),
      );
    }
    if (failed) throw new Error(`${failed} photo${failed > 1 ? 's' : ''} could not be uploaded. Check your connection and tap the button again (the others are kept).`);
    return list.map((p) => uploaded.current.get(p.id) as string);
  };

  const save = async (status: 'PUBLISHED' | 'DRAFT') => {
    // nothing is required to save or publish: only something to recognize the vehicle by
    if (!res.v.make && !res.v.model && !res.v.vin) {
      notify(false);
      Alert.alert('Add a make, model or VIN', 'Enter at least a make, model or VIN.');
      goField('make');
      return;
    }
    // duplicate VIN: never saved twice (in the inventory or already sold)
    const finalVin = normVin(res.v.vin);
    const again = dup || (finalVin.length === 17 ? await checkVin(finalVin, savedDraft || undefined) : null);
    if (again && again.vehicle.id !== savedDraft) {
      setDup(again);
      notify(false);
      Alert.alert('Duplicate VIN', again.message);
      goField('vin');
      return;
    }
    // a vehicle for sale needs a stock number of its own (drafts may share one)
    if (status === 'PUBLISHED' && stockNow) {
      const taken = stockDup || (await checkStock(stockNow, savedDraft || undefined));
      if (taken) {
        setStockDup(taken);
        notify(false);
        Alert.alert('Stock number in use', taken.message);
        goField('stock');
        return;
      }
    }
    try {
      let images: string[] = [];
      if (savedDraft) {
        // a draft was saved already: update it instead of making a second copy
        setSaving('Saving…');
        images = (await api<Vehicle>(`/dealer/vehicles/${savedDraft}`)).images || [];
      } else if (photosRef.current.length) images = await uploadAll();
      setSaving(status === 'PUBLISHED' ? 'Publishing…' : 'Saving draft…');
      const body = vehicleBody(status, images);
      const out = savedDraft
        ? await api<Vehicle>(`/dealer/vehicles/${savedDraft}`, { method: 'PATCH', body })
        : await api<Vehicle>('/dealer/vehicles', { method: 'POST', body });
      void qc.invalidateQueries({ queryKey: ['vehicles'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['cg-monitor'] });
      notify(true);
      if (status === 'DRAFT') {
        setSavedDraft(out.id);
        Alert.alert('Saved as a draft', 'It isn’t on your website yet. Publish it when you are ready.');
        return;
      }
      allowLeave.current = true;
      const open = () => router.replace({ pathname: '/vehicle/[id]', params: { id: out.id } });
      if (me?.tenant?.features?.facebook === false) {
        open();
        return;
      }
      Alert.alert('Vehicle published', 'It is on your website now. Post it on Facebook too?', [
        { text: 'Not now', style: 'cancel', onPress: open },
        {
          text: 'Post on Facebook',
          onPress: () => {
            open();
            setTimeout(() => router.push({ pathname: '/(tabs)/facebook', params: { vehicleId: out.id } }), 50);
          },
        },
      ]);
    } catch (e) {
      notify(false);
      const msg = (e as Error).message;
      if (STOCK_TAKEN_RE.test(msg)) {
        setStockDup({ message: msg, vehicle: { id: '', name: '', status: 'PUBLISHED' } });
        goField('stock');
      }
      Alert.alert('Could not save the vehicle', msg);
    } finally {
      setSaving('');
    }
  };

  /* ---------------- decoded summary ---------------- */
  /** fields filled in by the VIN record or AI (not by the dealer), in form order — names only */
  const decodedItems: DecodedItem[] = FORM_KEYS.filter((k) => FILLED_BY[res.src[k]] && String(res.v[k] || '').trim()).map((k) => ({ key: k, label: LABEL[k], src: FILLED_BY[res.src[k]] }));
  const emptyCount = FORM_KEYS.filter((k) => !String(res.v[k] || '').trim()).length;
  const aiBusy = aiState === 'running' || aiState === 'waiting';

  /* ================================ render ================================ */
  const aiBar = (() => {
    const n = photos.length;
    if (mode === 'video') return n ? <Text style={[st.bar, st.barMuted]}>🎥 {n} photos taken from your video and arranged in the best order. Use ◀ ▶ or ★ to change it.</Text> : null;
    if (!n) return null;
    if (manual) return <Text style={[st.bar, st.barMuted]}>Photos are saved with the vehicle in this order. Use ◀ ▶ or ★ to change it; the first photo is the cover.</Text>;
    if (aiOff) return <Text style={[st.bar, st.barMuted]}>AI is off, so the photos are not read. Fill in colors, interior and mileage yourself.</Text>;
    if (!decoded) return <Text style={[st.bar, st.barMuted]}>✨ AI will read and arrange the photos as soon as the VIN is found.</Text>;
    if (aiState === 'waiting' || aiState === 'running')
      return (
        <View style={[st.barRow, { backgroundColor: '#F1EDFF' }]}>
          <ActivityIndicator size="small" color="#5B3FD6" />
          <Text style={[st.barText, { color: '#5B3FD6' }]}>
            AI is reading and arranging {Math.min(n, MAX_AI_PHOTOS)} photo{n > 1 ? 's' : ''}… you can carry on below.
          </Text>
        </View>
      );
    if (aiState === 'error')
      return (
        <View style={{ marginTop: 10 }}>
          <Notice tone="bad">{aiErr || 'AI could not read the photos.'}</Notice>
          <Button small variant="secondary" title="Try again" onPress={() => void runAI()} />
        </View>
      );
    if (aiState === 'done' && ai)
      return (
        <>
          <Text style={[st.bar, { backgroundColor: '#E8F7EE', color: '#15803D' }]}>
            ✓ Photos read{manualOrder.current ? '' : ' and arranged (best cover first)'} in {(aiMs / 1000).toFixed(1)} s. Use ◀ ▶ or ★ to change the order.
          </Text>
          {n > MAX_AI_PHOTOS ? <Notice tone="info">{`AI read the first ${MAX_AI_PHOTOS} photos; the other ${n - MAX_AI_PHOTOS} are kept.`}</Notice> : null}
        </>
      );
    return null;
  })();

  const fieldBox = (fd: FieldDef) => {
    const [k, label, req, tip, pre, suf, size, kind] = fd;
    const src = res.src[k];
    const val = res.v[k] || '';
    const unsure = src === 'unsure' && !res.ok[k];
    const miss = src === 'miss';
    const chip = src && SRC_CHIP[src] ? (
      <View style={[st.chip, { backgroundColor: SRC_CHIP[src][0] }]}>
        <Text style={[st.chipText, { color: SRC_CHIP[src][1] }]}>{SRC_CHIP[src][2]}</Text>
      </View>
    ) : null;
    const full = !!size || kind === 'area';
    const border = unsure ? { borderColor: '#F59E0B' } : miss ? { borderColor: '#FCA5A5' } : null;
    let input: React.ReactNode;
    if (OPT[k]) input = <Select dense value={val} options={OPT[k]} onChange={(x) => setField(k, x)} title={label} placeholder="Choose…" allowEmpty />;
    else if (kind === 'area')
      input = (
        <Input
          ref={(r) => {
            inputs.current[k] = r;
          }}
          dense
          multiline
          value={val}
          onChangeText={(t) => setField(k, t)}
          style={[k === 'description' ? { minHeight: 150 } : { minHeight: 96 }, border]}
        />
      );
    else
      input = (
        <View style={[st.affix, border]}>
          {pre ? <Text style={st.pre}>{pre}</Text> : null}
          <TextInput
            ref={(r) => {
              inputs.current[k] = r;
            }}
            value={val}
            onChangeText={(t) => setField(k, k === 'vin' ? t.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 17) : t)}
            style={[st.affixInput, k === 'vin' && st.mono]}
            placeholderTextColor={C.faint}
            maxLength={k === 'vin' ? 17 : k === 'year' ? 4 : undefined}
            autoCapitalize={k === 'vin' || k === 'stock' ? 'characters' : 'sentences'}
            autoCorrect={false}
            keyboardType={pre === '$' ? 'decimal-pad' : ['year', 'mileage', 'doors', 'seats', 'owners', 'accidents', 'hp'].includes(k) ? 'number-pad' : 'default'}
          />
          {suf ? <Text style={st.suf}>{suf}</Text> : null}
        </View>
      );
    const showEv = !!res.ev[k] && (unsure || miss || k === 'safety');
    return (
      <Cell key={k} full={full}>
        <View
          ref={(r) => {
            boxes.current[k] = r;
          }}
          collapsable={false}
        >
          <Field dense label={label} required={!!req} tag={chip}>
            {input}
          </Field>
          {showEv ? <Text style={[st.ev, miss && { color: C.bad }]}>{res.ev[k]}</Text> : null}
          {!showEv && full && k !== 'vin' ? <Text style={st.tip}>{tip}</Text> : null}
          {k === 'vin' && dup ? <Text style={[st.ev, { color: C.bad, fontWeight: '700' }]}>{dup.message}</Text> : null}
          {k === 'stock' && stockDup ? <Text style={[st.ev, { color: C.bad, fontWeight: '700' }]}>{stockDup.message}</Text> : null}
          {k === 'description' ? (
            <Button
              small
              variant="secondary"
              title={rewriting ? 'Writing…' : '✨ Rewrite with AI'}
              loading={rewriting}
              disabled={rewriting || aiOff}
              onPress={() => void rewriteDesc()}
              style={{ marginTop: -4, marginBottom: 12 }}
            />
          ) : null}
        </View>
      </Cell>
    );
  };

  const youStepN = 2;
  const hintColor = vinHint.tone === 'bad' ? C.bad : vinHint.tone === 'warn' ? '#92400E' : C.muted;

  /** the VIN box + Decode VIN (in the AI Smart Input card, or in its own card on Add Manually) */
  const vinFields = (
    <>
            <View style={st.labelRow}>
              <Text style={st.label}>
                VIN <Text style={{ color: C.bad }}>*</Text>
              </Text>
              <Text style={[st.count, vin.length === 17 && { color: C.ok }]}>{vin.length} / 17</Text>
            </View>
            <Input
              ref={vinInput}
              value={vin}
              onChangeText={onVin}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={17}
              placeholder="17-character VIN"
              style={st.mono}
              returnKeyType="search"
              onSubmitEditing={decodeNow}
            />
            <Button
              title={decoded ? '✓ VIN decoded' : 'Decode VIN'}
              variant={decoded ? 'secondary' : 'primary'}
              onPress={decodeNow}
              loading={vinBusy}
              disabled={vinBusy}
              style={{ marginTop: 8 }}
            />
            {vinHint.text ? <Text style={[st.small, { color: hintColor, marginTop: 6 }]}>{vinHint.text}</Text> : null}
            {vinBusy ? (
              <View style={[st.barRow, { backgroundColor: '#EFF6FF' }]}>
                <ActivityIndicator size="small" color="#1E3A8A" />
                <Text style={[st.barText, { color: '#1E3A8A' }]}>Looking up the VIN in the official US vehicle database…</Text>
              </View>
            ) : null}
            {vinNotes.length || dup ? <View style={{ height: 10 }} /> : null}
            {vinNotes.map((n, i) => (
              <NoteBox key={i} n={n} />
            ))}
            {dup ? (
              <View>
                <Notice tone="bad">{`${dup.message}${dup.vehicle.name ? ` (${dup.vehicle.name})` : ''}`}</Notice>
                <Button small variant="secondary" title="Open it" onPress={() => router.push({ pathname: '/vehicle/[id]', params: { id: dup.vehicle.id } })} style={{ marginTop: -6, marginBottom: 6 }} />
              </View>
            ) : null}
    </>
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <ScrollView ref={scroll} style={ui.screen} contentContainerStyle={ui.screenPad} keyboardShouldPersistTaps="handled">
        <View ref={content} collapsable={false}>
          {/* page title, like the web's "← Inventory · Add a vehicle" */}
          <View style={st.top}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={st.h1}>{manual ? 'Add Manually' : 'Add with AI'}</Text>
              <Text style={st.lead}>
                {manual
                  ? 'Decode the VIN to fill in the details, then check and complete the form below.'
                  : 'Start with a walkaround video, photos or the VIN. The form below fills itself in; check it and publish.'}
              </Text>
              {/* switch between the two ways (asks first when something was entered) */}
              <Pressable
                onPress={() => {
                  tap();
                  router.replace(manual ? '/vehicle/ai' : '/vehicle/new');
                }}
                hitSlop={8}
                accessibilityRole="link"
                style={{ marginTop: 6, alignSelf: 'flex-start' }}
              >
                <Text style={st.link}>{manual ? '✨ Use Add with AI instead →' : 'Add Manually instead →'}</Text>
              </Pressable>
            </View>
            {status && !manual ? (
              <View style={[st.status, { backgroundColor: aiOff ? C.badSoft : '#F1EDFF' }]}>
                <Text style={[st.statusText, { color: aiOff ? C.bad : '#5B3FD6' }]} numberOfLines={1}>
                  {aiOff ? 'AI is off' : `✨ AI ready${status.model ? ` · ${status.model.split(' · ')[0]}` : ''}`}
                </Text>
              </View>
            ) : null}
          </View>
          {aiOff && !manual ? (
            <Notice tone="warn">
              {me?.tenant?.features?.ai === false
                ? 'AI is not switched on for your dealership. Decode VIN still works and you fill in the rest; photos and videos are not read.'
                : 'AI isn’t switched on for this portal yet. Decode VIN still works, but photos and videos can’t be read. Ask your platform admin to add the AI key (GEMINI_API_KEY) to the server.'}
            </Notice>
          ) : null}

          {/* ===================== ADD MANUALLY: VIN card ===================== */}
          {manual ? (
            <View style={ui.card}>
              <CardHead n={1} ok={!!decoded} title="VIN" text="Type or paste the VIN and tap Decode VIN: most details fill in from the official US vehicle database." />
              {vinFields}
            </View>
          ) : null}

          {/* ===================== AI SMART INPUT · QUICK FILL ===================== */}
          {!manual ? (
          <View style={[ui.card, st.smart]}>
            <View style={st.smartHead}>
              <View style={st.smartIcon}>
                <Sparkles size={18} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={st.h2}>AI Smart Input · Quick Fill</Text>
                <Text style={st.p}>Use any one, or combine them. Everything fills in the form below.</Text>
              </View>
            </View>

            <View style={st.tiles}>
              <SourceTile
                title={mode === 'video' && videoInfo ? 'Record Again' : 'Record Video'}
                text="Walkaround · fastest"
                icon={<Video size={22} color="#FFFFFF" />}
                tint="#7C3AED"
                onPress={() => void startVideo('camera')}
                disabled={!canVideo || aiBusy || !!saving}
              />
              <SourceTile title="Upload Video" text="From your phone" icon={<Film size={22} color="#7C3AED" />} onPress={() => void startVideo('library')} disabled={!canVideo || aiBusy || !!saving} />
              <SourceTile title="Take Photos" text="Camera" icon={<Camera size={22} color="#FFFFFF" />} tint={C.blue} onPress={() => void startPhotos('camera')} disabled={!!saving || photos.length >= MAX_PHOTOS} />
              <SourceTile title="Upload Photos" text={`Up to ${MAX_PHOTOS}`} icon={<Images size={22} color={C.blue} />} onPress={() => void startPhotos('library')} disabled={!!saving || photos.length >= MAX_PHOTOS} />
            </View>
            {!canVideo && !aiOff ? <Text style={[st.small, { marginTop: 8 }]}>Video needs Gemini, OpenRouter or Qwen as the AI on the server.</Text> : null}

            {/* walkaround video: guide, file, progress */}
            {canVideo ? (
              <Pressable onPress={() => setGuideOpen((x) => !x)} style={st.guideHead} accessibilityRole="button" accessibilityState={{ expanded: guideOpen }}>
                <Text style={st.guideTitle}>🎥 How to film a walkaround (60–90 seconds)</Text>
                {guideOpen ? <ChevronUp size={18} color="#5B3FD6" /> : <ChevronDown size={18} color="#5B3FD6" />}
              </Pressable>
            ) : null}
            {guideOpen ? (
              <View style={st.guide}>
                <Text style={st.guideLine}>📱 Hold the phone sideways · 🚶 walk slowly · ☀️ sun behind you · ✋ pause 2 s at each stop</Text>
                <Text style={st.guideH}>🚗 Outside</Text>
                <Text style={st.guideLine}>1. Stand 8–10 ft away so the whole car fits, phone at chest height.</Text>
                <Text style={st.guideLine}>2. Start at the front-left corner (usually the cover photo), then walk all the way around.</Text>
                <Text style={st.guideLine}>3. Step in to about 3 ft for one wheel and any scratch or dent.</Text>
                <Text style={st.guideH}>🪑 Inside</Text>
                <Text style={st.guideLine}>4. Film the VIN sticker on the driver door frame from 6–8 in. Hold still 3 s.</Text>
                <Text style={st.guideLine}>5. Dashboard and front seats, then switch the car on and film the mileage up close. Hold still 3 s.</Text>
                <Text style={st.guideLine}>6. Back seats and the trunk (and the engine if you like).</Text>
              </View>
            ) : null}
            {mode === 'video' && videoInfo ? (
              <View style={st.video}>
                <Film size={22} color="#7C3AED" />
                <View style={{ flex: 1 }}>
                  <Text style={st.videoName} numberOfLines={1}>
                    {videoInfo.name}
                  </Text>
                  <Text style={st.small}>{videoInfo.durationMs ? clock(videoInfo.durationMs) : 'length unknown'} · the video stays on your phone; only still pictures are sent to the AI.</Text>
                </View>
                {vDone ? <Check size={18} color={C.ok} /> : null}
              </View>
            ) : null}
            {mode === 'video' && Object.keys(vsteps).length > 0 ? (
              <View style={st.steps}>
                {VSTEPS.map(([k, t]) => {
                  const x = vsteps[k];
                  return (
                    <View key={k} style={st.stp}>
                      <View style={[st.dot, x?.st === 'ok' && { backgroundColor: C.ok }, x?.st === 'err' && { backgroundColor: C.bad }, (!x || x.st === 'skip') && { backgroundColor: '#CBD5E1' }]}>
                        {x?.st === 'run' ? <ActivityIndicator size="small" color="#FFFFFF" style={{ transform: [{ scale: 0.6 }] }} /> : x?.st === 'ok' ? <Check size={12} color="#FFFFFF" /> : x?.st === 'err' ? <Text style={st.dotText}>!</Text> : <Text style={st.dotText}>•</Text>}
                      </View>
                      <Text style={[st.stpText, !x && { color: C.faint }, x?.st === 'err' && { color: C.bad }, x?.st === 'skip' && { color: C.muted }]}>{x?.text || t}</Text>
                    </View>
                  );
                })}
              </View>
            ) : null}
            {mode === 'video'
              ? vNotes.map((n, i) => (
                  <NoteBox key={i} n={n} />
                ))
              : null}

            {/* VIN + Decode VIN */}
            <View style={st.orRow}>
              <View style={st.orLine} />
              <Text style={st.orText}>{mode === 'video' && videoInfo ? 'VIN found in your video' : 'or decode the VIN'}</Text>
              <View style={st.orLine} />
            </View>
            {vinFields}
          </View>
          ) : null}

          {/* PHOTOS (added here, or taken from the video) */}
          {photos.length > 0 || manual ? (
            <View style={ui.card}>
              <View style={st.cardTop}>
                <Text style={[st.h2, { flex: 1 }]}>{mode === 'video' ? 'Photos from your video' : 'Photos'}</Text>
                <Text style={st.count}>
                  {photos.length} / {MAX_PHOTOS}
                </Text>
              </View>
              {manual && !photos.length ? <Text style={st.small}>Add the vehicle’s photos from your camera or gallery. The first photo is the cover.</Text> : null}
              <Thumbs photos={photos} onChange={changePhotos} disabled={!!saving} />
              {aiBar}
              <View style={[st.row, { marginTop: 10 }]}>
                <Button small variant="secondary" title="Take photo" icon={<Camera size={16} color={C.text} />} onPress={() => void startPhotos('camera')} disabled={!!saving || photos.length >= MAX_PHOTOS} style={{ flex: 1 }} />
                <Button small variant="secondary" title="Add photos" icon={<Images size={16} color={C.text} />} onPress={() => void startPhotos('library')} disabled={!!saving || photos.length >= MAX_PHOTOS} style={{ flex: 1 }} />
              </View>
            </View>
          ) : null}

          {/* ONLY YOU */}
          <View style={ui.card}>
            <CardHead
              n={youStepN}
              ok={Number(String(you.price).replace(/,/g, '')) > 0 && !!String(res.v.mileage || '').trim() && !!String(res.v.stock || '').trim()}
              title="Only You Can Answer These"
              text="AI won’t fill in the price, stock number, or vehicle history. If AI detects the mileage, verify it here."
            />
            <Grid>
              <Cell>
                <Field dense label="Price" required>
                  <View style={st.affix}>
                    <Text style={st.pre}>$</Text>
                    <TextInput value={you.price} onChangeText={(t) => setYou({ ...you, price: t.replace(/[^0-9.,]/g, '') })} keyboardType="decimal-pad" placeholder="e.g. 17900" placeholderTextColor={C.faint} style={st.affixInput} />
                  </View>
                </Field>
              </Cell>
              <Cell>
                <Field
                  dense
                  label="Mileage"
                  required
                  hint={(res.src.mileage === 'ai' || res.src.mileage === 'unsure') && res.v.mileage ? `✨ Detected by AI from your ${mode === 'video' ? 'video' : 'photos'}. Please verify it.` : undefined}
                >
                  <View style={st.affix}>
                    <TextInput value={res.v.mileage || ''} onChangeText={(t) => setOwn('mileage', t.replace(/[^0-9]/g, ''))} keyboardType="number-pad" placeholder="e.g. 42500" placeholderTextColor={C.faint} style={st.affixInput} />
                    <Text style={st.pre}>mi</Text>
                  </View>
                </Field>
              </Cell>
              <Cell full>
                <Field dense label="Stock number" required error={stockDup?.message}>
                  <Input dense value={res.v.stock || ''} onChangeText={(t) => setOwn('stock', t)} autoCapitalize="characters" autoCorrect={false} invalid={!!stockDup} placeholder="e.g. BM-1042" />
                </Field>
              </Cell>
              <Cell full>
                <Field dense label="Condition">
                  <Seg value={you.condition} options={['Used', 'New']} onChange={(x) => setYou({ ...you, condition: x })} />
                </Field>
              </Cell>
              <Cell>
                <Field dense label="Previous owners (optional)">
                  <Input dense value={you.owners} onChangeText={(t) => setYou({ ...you, owners: t.replace(/[^0-9]/g, '') })} keyboardType="number-pad" placeholder="e.g. 1" />
                </Field>
              </Cell>
              <Cell>
                <Field dense label="Accidents reported (optional)">
                  <Input dense value={you.accidents} onChangeText={(t) => setYou({ ...you, accidents: t.replace(/[^0-9]/g, '') })} keyboardType="number-pad" placeholder="e.g. 0" />
                </Field>
              </Cell>
              <Cell full>
                <Field dense label="Title status (optional)" hint="Added to the description, e.g. “Clean title.”">
                  <Select dense value={you.title} options={TITLE_STATUS} onChange={(x) => setYou({ ...you, title: x })} title="Title status" placeholder="Choose…" allowEmpty />
                </Field>
              </Cell>
              <Cell full>
                <Field dense label="Dealer notes (optional)" hint="Anything else buyers should know. Written into the description word for word; AI won’t add history details.">
                  <Input dense multiline value={you.notes} onChangeText={(t) => setYou({ ...you, notes: t })} placeholder="e.g. Full service records, new tires, one owner" style={{ minHeight: 80 }} />
                </Field>
                {/* Voice: say the notes instead of typing them (POST /dealer/ai/transcribe) */}
                <View style={{ alignSelf: 'flex-start', marginTop: -4, marginBottom: 8 }}>
                  <VoiceInputButton
                    label="Speak notes"
                    available={!!status?.voice}
                    title="Dealer notes by voice"
                    hint="Say what buyers should know — e.g. “one owner, full service records, new tires.” You can fix the text before it is added."
                    onText={(t) => setYou((y) => ({ ...y, notes: y.notes.trim() ? `${y.notes.trim()} ${t}` : t }))}
                  />
                </View>
              </Cell>
            </Grid>
          </View>

          {!formOpen ? (
            <View style={[ui.card, { gap: 4 }]}>
              <Text style={st.h2}>{mode === 'video' && videoInfo ? 'AI is reading your video…' : 'Vehicle details'}</Text>
              <Text style={st.small}>
                {mode === 'video' && videoInfo
                  ? 'Once AI has read your video, the completed vehicle form opens here automatically.'
                  : 'Record a video, add photos or decode the VIN above: the full vehicle form opens here by itself, already filled in.'}
              </Text>
              <Pressable onPress={() => setFormOpen(true)} hitSlop={8} accessibilityRole="button">
                <Text style={st.link}>Fill in the form without a VIN lookup →</Text>
              </Pressable>
            </View>
          ) : null}

          {/* ===================== DECODED FIELDS + THE FULL FORM ===================== */}
          {formOpen ? (
            <>
              <DecodedCard items={decodedItems} emptyCount={emptyCount} busy={aiBusy} onPressItem={goField} />
              {!ai && !aiBusy && (aiState === 'error' || photos.length > 0) && !aiOff ? (
                <Notice tone="warn">{`AI didn’t read the photos${aiErr ? ` (${aiErr})` : ''}. Colors, interior and mileage need to be filled in by you.`}</Notice>
              ) : null}
              {!ai && !aiBusy && aiState !== 'error' && !photos.length && mode === 'photos' && !aiOff ? (
                <Notice tone="info">📷 Add photos above and AI fills in colors, interior, features and mileage in the form below.</Notice>
              ) : null}
              {ai?.vehicle_matches_vin?.status === 'mismatch' ? <Notice tone="bad">{`The ${mode === 'video' ? 'video' : 'photos'} may show a different vehicle than the VIN. ${ai.vehicle_matches_vin.note}`}</Notice> : null}
              {ai?.vin_in_photo?.value && String(ai.vin_in_photo.value).replace(/\s/g, '').toUpperCase() !== vin ? (
                <Notice tone="bad">{`A VIN in the photos (${ai.vin_in_photo.value}) doesn’t match the one entered.`}</Notice>
              ) : null}
              {SECTIONS.map((sec, si) => {
                const keys = sec[2].map((f) => f[0]);
                const mi = sec[2].filter((f) => f[2] && missingReq.includes(f[0])).length;
                const ck = keys.filter((k) => toCheck.includes(k)).length;
                const [bg, fg, label] = mi ? ['#FEE2E2', C.bad, `${mi} needed`] : ck ? ['#FEF3C7', '#92400E', `${ck} to check`] : ['#DCFCE7', C.ok, '✓ Complete'];
                return (
                  <View style={ui.card} key={si}>
                    <CardHead
                      n={String.fromCharCode(65 + si)}
                      ok={!mi}
                      title={sec[0]}
                      text={sec[1]}
                      right={
                        <View style={[st.chip, { backgroundColor: bg }]}>
                          <Text style={[st.chipText, { color: fg }]}>{label}</Text>
                        </View>
                      }
                    />
                    <Grid>{sec[2].map(fieldBox)}</Grid>
                    {si === 3 && ai && (ai.visible_condition_notes || []).length > 0 ? (
                      <Notice tone="warn">{`👀 AI noticed (not added to the listing; your call):\n${(ai.visible_condition_notes || []).map((x) => `• ${x.note}${x.evidence ? ` (${x.evidence})` : ''}`).join('\n')}`}</Notice>
                    ) : null}
                  </View>
                );
              })}

              <View style={ui.card}>
                <Text style={st.h2}>{dup ? dup.message : savedDraft ? 'Saved as a draft' : missingReq.length ? `${missingReq.length} detail${missingReq.length > 1 ? 's' : ''} still empty` : 'Ready to publish'}</Text>
                <Text style={[st.small, { marginTop: 2, marginBottom: 10 }]}>{dup ? 'Change the VIN to save this vehicle.' : 'You can publish now and add any empty details later.'}</Text>
                {missingReq.length && !dup ? (
                  <View style={st.missWrap}>
                    {missingReq.map((k) => (
                      <Pressable key={k} onPress={() => k !== 'photos' && goField(k)} style={st.miss} accessibilityRole="button">
                        <Text style={st.missText}>{LABEL[k] || 'At least one photo'}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
                {toCheck.length && !dup ? (
                  <>
                    <Text style={[st.small, { color: '#92400E', fontWeight: '700', marginTop: 4 }]}>AI wasn’t fully sure about these. Change them only if they’re wrong:</Text>
                    <View style={st.missWrap}>
                      {toCheck.map((k) => (
                        <Pressable key={k} onPress={() => goField(k)} style={[st.miss, { backgroundColor: '#FEF3C7', borderColor: '#FCD34D' }]} accessibilityRole="button">
                          <Text style={[st.missText, { color: '#92400E' }]}>{LABEL[k]}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </>
                ) : null}
                {saving ? (
                  <View style={[st.barRow, { backgroundColor: '#EFF6FF', marginBottom: 10 }]}>
                    <ActivityIndicator size="small" color="#1E3A8A" />
                    <Text style={[st.barText, { color: '#1E3A8A' }]}>{saving}</Text>
                  </View>
                ) : null}
                <Button title="✓ Publish vehicle" variant="success" onPress={() => void save('PUBLISHED')} loading={!!saving} disabled={!!saving || !!dup} />
                <Button title={savedDraft ? 'Update draft' : 'Save as draft'} variant="secondary" onPress={() => void save('DRAFT')} disabled={!!saving || !!dup} style={{ marginTop: 10 }} />
              </View>
            </>
          ) : null}
        </View>
      </ScrollView>
      <WalkaroundRecorder open={recorderOpen} onClose={() => setRecorderOpen(false)} onDone={onRecorded} onUseSystemCamera={() => void startVideo('system')} />
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 14 },
  h1: { fontSize: 22, fontWeight: '800', color: C.ink, letterSpacing: -0.4 },
  lead: { fontSize: 13, color: '#526077', marginTop: 4, lineHeight: 19 },
  smart: { borderColor: '#BFDBFE', borderWidth: 1.5, shadowColor: '#2563EB', shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 2 }, elevation: 3 },
  smartHead: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  smartIcon: { width: 34, height: 34, borderRadius: 8, backgroundColor: '#7C3AED', alignItems: 'center', justifyContent: 'center' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { width: '48%', flexGrow: 1, borderWidth: 1, borderColor: C.line, borderRadius: R.md, backgroundColor: '#F8FAFC', padding: 12, gap: 4 },
  tileIcon: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  tileTitle: { fontSize: 14, fontWeight: '700', color: C.ink },
  tileText: { fontSize: 12, color: C.muted },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 16, marginBottom: 12 },
  orLine: { flex: 1, height: 1, backgroundColor: C.line },
  orText: { fontSize: 12, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  status: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, maxWidth: 150, marginTop: 4 },
  statusText: { fontSize: 12, fontWeight: '800' },
  hd: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 12 },
  h2: { fontSize: 16, fontWeight: '800', color: C.ink },
  p: { fontSize: 12.5, color: C.muted, lineHeight: 18, marginTop: 2 },
  num: { width: 26, height: 26, borderRadius: 13, backgroundColor: C.primarySoft, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  numOk: { backgroundColor: C.ok },
  numText: { fontSize: 12.5, fontWeight: '800', color: C.primary },
  row: { flexDirection: 'row', gap: 10 },
  small: { fontSize: 12.5, color: C.muted, lineHeight: 18 },
  count: { fontSize: 12, fontWeight: '700', color: C.muted },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  label: { fontSize: 13, fontWeight: '600', color: C.text },
  mono: { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', letterSpacing: 1 },
  link: { color: C.primary, fontWeight: '700', fontSize: 13, marginTop: 6 },
  bar: { borderRadius: R.md, padding: 10, fontSize: 13, lineHeight: 18, marginTop: 10, overflow: 'hidden' },
  barMuted: { backgroundColor: '#F1F5F9', color: '#475569' },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: R.md, padding: 10, marginTop: 10 },
  barText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '600' },
  guideHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#F7F5FF', borderRadius: R.md, paddingHorizontal: 12, paddingVertical: 10, marginTop: 12, marginBottom: 0 },
  guideTitle: { fontSize: 13.5, fontWeight: '800', color: '#5B3FD6' },
  guide: { backgroundColor: '#FAFAFF', borderWidth: 1, borderColor: '#E9E5FF', borderRadius: R.md, padding: 12, marginTop: 8, marginBottom: 0, gap: 4 },
  guideH: { fontSize: 13, fontWeight: '800', color: C.ink, marginTop: 6 },
  guideLine: { fontSize: 12.5, color: C.text, lineHeight: 18 },
  video: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: C.line, borderRadius: R.md, padding: 12, marginTop: 12 },
  videoName: { fontSize: 14, fontWeight: '700', color: C.ink },
  steps: { marginTop: 12, marginBottom: 6, gap: 2 },
  stp: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5 },
  stpText: { flex: 1, fontSize: 13, color: C.text, lineHeight: 18 },
  dot: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#7C3AED', alignItems: 'center', justifyContent: 'center' },
  dotText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  thumbs: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -3, marginTop: 12 },
  th: { width: '33.333%', padding: 3 },
  thImg: { width: '100%', aspectRatio: 4 / 3, borderRadius: 8, backgroundColor: '#E2E8F0' },
  thN: { position: 'absolute', left: 7, top: 7, backgroundColor: 'rgba(15,23,42,0.75)', borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1 },
  thNText: { color: '#FFFFFF', fontSize: 10.5, fontWeight: '700' },
  thAng: { position: 'absolute', left: 7, right: 7, bottom: 30, alignItems: 'flex-start' },
  thAngText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700', backgroundColor: 'rgba(91,63,214,0.85)', borderRadius: 5, paddingHorizontal: 4, paddingVertical: 1, overflow: 'hidden' },
  thBtn: { position: 'absolute', width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  thX: { right: 7, top: 7, backgroundColor: 'rgba(185,28,28,0.9)' },
  thBar: { position: 'absolute', left: 7, right: 7, bottom: 7, flexDirection: 'row', justifyContent: 'space-between' },
  thSmall: { width: 24, height: 20, borderRadius: 6, backgroundColor: 'rgba(15,23,42,0.7)', alignItems: 'center', justifyContent: 'center' },
  seg: { flexDirection: 'row', borderWidth: 1, borderColor: C.line, borderRadius: R.md, overflow: 'hidden', minHeight: 42 },
  segb: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  segOn: { backgroundColor: C.primary },
  segText: { fontSize: 14, fontWeight: '700', color: C.text },
  affix: { flexDirection: 'row', alignItems: 'center', minHeight: 42, borderWidth: 1, borderColor: C.lineStrong, borderRadius: R.sm, backgroundColor: '#FFFFFF', paddingHorizontal: 10 },
  affixInput: { flex: 1, minWidth: 0, fontSize: 15, color: C.ink, paddingVertical: 8 },
  pre: { fontSize: 14, color: C.muted, marginRight: 4, fontWeight: '600' },
  suf: { fontSize: 12.5, color: C.muted, marginLeft: 4, fontWeight: '600' },
  chip: { borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1, marginBottom: 4 },
  chipText: { fontSize: 10.5, fontWeight: '800' },
  ev: { fontSize: 11.5, color: '#92400E', lineHeight: 16, marginTop: -8, marginBottom: 10 },
  tip: { fontSize: 11.5, color: C.faint, lineHeight: 16, marginTop: -8, marginBottom: 10 },
  missWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  miss: { borderWidth: 1, borderColor: '#FECACA', backgroundColor: '#FEF2F2', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  missText: { fontSize: 12, fontWeight: '700', color: C.bad },
});
