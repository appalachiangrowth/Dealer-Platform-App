import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Directory, File, Paths } from 'expo-file-system';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { api, auth } from './api';
import { getApiUrl } from './config';
import type { VinDecode } from './types';

/**
 * Add with AI / Add with Video — the mobile port of dealer-portal/lib/ai.ts + app/dealer/inventory/ai/page.tsx.
 * Same backend endpoints, same JSON bodies as the web portal:
 *
 *   GET  /dealer/ai/status                → { hasKey, provider, model, video, voice }
 *   POST /dealer/ai/decode-vin            { vin }                                       → { fields, clean, warnings, safety, checkDigitOk }
 *   POST /dealer/ai/analyze               { vehicle, images: [{ media_type, data }] }   ≤ 40 pictures → { findings }
 *   POST /dealer/ai/analyze-video         { frames: [{ data }], audio }                 ≤ 10 frames per part → { findings }
 *   POST /dealer/ai/read-closeups         { images: [{ kind, data }] }                  ≤ 4 pictures (VIN sticker, odometer)
 *   POST /dealer/ai/write-description     { facts }                                     → { text }
 *   POST /dealer/ai/walkaround  (multipart "video")  → { id, status }  ·  GET /dealer/ai/walkaround/:id → { status, step, result }
 *   GET  /dealer/ai/walkaround/:id/photo/:file  (JPEG)  — the walkaround on the server, like the web portal
 *   GET  /dealer/vehicles/vin-check?vin=&id=                                            → { status: none | active | sold, vehicle }
 *   POST /dealer/media  (multipart, field "files")                                      → { files: [{ url }] }   (photos, on save)
 *   POST /dealer/vehicles  /  PATCH /dealer/vehicles/:id                                (JSON, same body as the web)
 *
 * Walkaround video: uploaded to the server first (FFmpeg + AI once per video, the same stored photos on every portal,
 * exactly like the web portal). Only when the server can't do it (older backend / no FFmpeg) are still pictures taken
 * from it on the phone and those small JPEGs sent to the AI.
 */
export type AiStatus = { hasKey: boolean; provider: string; model: string; video: boolean; voice: boolean };

export type Finding = { value: string | number | null; confidence: string; evidence: string };
export type Named = { name: string; confidence?: string; evidence?: string };
export type Angle = { n: number; angle: string; quality: number };
export interface Findings {
  vehicle_matches_vin?: { status: string; note: string };
  exterior_color?: Finding;
  interior_color?: Finding;
  interior_material?: Finding;
  transmission?: Finding;
  odometer_miles?: Finding;
  vin_in_photo?: Finding;
  vin_in_video?: Finding;
  seen_vehicle?: string;
  features?: Named[];
  safety_features?: Named[];
  visible_condition_notes?: { note: string; evidence?: string }[];
  spoken_notes?: string[];
  photos?: Angle[];
  frames?: Angle[];
  vin_frames?: number[];
  odometer_frames?: number[];
  best_cover_photo?: number | null;
  description?: string;
}
export type Closeups = { vin: { value: string; confidence: string; valid: boolean } | null; odometer_miles: { value: number; confidence: string } | null };

/** A photo on the Add screen: a local file until the vehicle is saved (then uploaded to /dealer/media). */
export type Photo = {
  id: number;
  uri: string;
  width: number;
  height: number;
  name?: string | null;
  mimeType?: string | null;
  /** small base64 JPEG copy for the AI (made once, when the AI first reads the photo) */
  data?: string;
  angle: string | null;
  quality: number | null;
  /** video time (ms) for photos taken from the walkaround video */
  t?: number;
};
export type LocalVideo = { uri: string; name: string; durationMs: number };
export type Frame = { t: number; uri: string; width: number; height: number; data: string };

export const MAX_AI_PHOTOS = 40;
export const MAX_PHOTOS = 60;
export const MIN_VIDEO_MS = 3000;

export const ANGLE_ORDER = [
  // the walkaround video's 16-slot angle names (from the server walkaround)
  'front_right_three_quarter', 'front_left_three_quarter', 'left_side_profile', 'rear_left_three_quarter',
  'rear_right_three_quarter', 'right_side_profile', 'instrument_cluster', 'dashboard_wide', 'rear_seats_straight', 'rear_seats_side_angle',
  'front_left', 'front', 'front_right', 'right', 'rear_right', 'rear', 'rear_left', 'left', 'wheel', 'interior_front', 'dashboard', 'odometer', 'console', 'front_seats', 'rear_seats', 'trunk', 'engine', 'detail', 'damage', 'other', 'document', 'vin_label'];
export const ANGLE_LABEL: Record<string, string> = {
  front_left: 'Front ¾', front: 'Front', front_right: 'Front ¾ (right)', left: 'Left side', right: 'Right side', rear_left: 'Rear ¾ (left)', rear: 'Rear', rear_right: 'Rear ¾',
  wheel: 'Wheel', interior_front: 'Interior', dashboard: 'Dashboard', odometer: 'Odometer', console: 'Screen / console', front_seats: 'Front seats', rear_seats: 'Back seats',
  trunk: 'Trunk', engine: 'Engine', detail: 'Detail', damage: 'Damage', vin_label: 'VIN sticker', document: 'Paperwork', other: 'Other',
  front_three_quarter: 'Front ¾', side_driver: 'Driver side', side_passenger: 'Passenger side', rear_three_quarter: 'Rear ¾', wheels: 'Wheel',
  interior_rear: 'Back seats', engine_or_trunk: 'Engine / trunk', side: 'Side',
  front_right_three_quarter: 'Front right ¾', front_left_three_quarter: 'Front left ¾', left_side_profile: 'Left side',
  rear_left_three_quarter: 'Rear left ¾', rear_right_three_quarter: 'Rear right ¾', right_side_profile: 'Right side',
  instrument_cluster: 'Instrument cluster', dashboard_wide: 'Dashboard', rear_seats_straight: 'Rear seats', rear_seats_side_angle: 'Rear seats (side)',
};

let PHOTO_ID = 0;
export const nextPhotoId = () => ++PHOTO_ID;

const AI_TIMEOUT = 180_000;
export const aiPost = <T,>(path: string, body: unknown, timeout = AI_TIMEOUT) => api<T>(`/dealer/ai/${path}`, { method: 'POST', body, timeout });

/** The 9th character of a VIN is a check digit (same check as the backend and the web portal). */
export function vinOk(v: unknown): boolean {
  const s = String(v || '').toUpperCase();
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(s)) return false;
  const m: Record<string, number> = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9 };
  const w = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 17; i++) sum += (/\d/.test(s[i]) ? Number(s[i]) : m[s[i]]) * w[i];
  return (sum % 11 === 10 ? 'X' : String(sum % 11)) === s[8];
}

/* ---------------- duplicate VIN (dealer-portal/lib/vin-check.ts) ---------------- */
export const VIN_IN_INVENTORY = 'A vehicle with this VIN is already in your inventory.';
export const VIN_SOLD = 'This vehicle (VIN) has already been sold.';
export type VinDup = { status: 'active' | 'sold'; message: string; vehicle: { id: string; name: string; status: string } };
export const normVin = (v: unknown) => String(v ?? '').trim().toUpperCase().replace(/[\s-]/g, '');

/** null = this VIN is free (or the check could not run; the API checks again on save) */
export async function checkVin(vin: string, exceptId?: string): Promise<VinDup | null> {
  const v = normVin(vin);
  if (!v) return null;
  try {
    const r = await api<{ status: 'none' | 'active' | 'sold'; vehicle: { id: string; name: string; status: string } | null }>(
      `/dealer/vehicles/vin-check?vin=${encodeURIComponent(v)}${exceptId ? `&id=${encodeURIComponent(exceptId)}` : ''}`,
    );
    if (r.status === 'none' || !r.vehicle) return null;
    return { status: r.status, message: r.status === 'sold' ? VIN_SOLD : VIN_IN_INVENTORY, vehicle: r.vehicle };
  } catch {
    return null;
  }
}

export const decodeVin = (vin: string) => aiPost<VinDecode>('decode-vin', { vin }, 45_000);

/* ---------------- pictures ---------------- */

/** A small JPEG copy (longest side ≤ maxSide) as base64 — what the AI reads. Never enlarges. */
export async function shrink(uri: string, width: number, height: number, maxSide: number, compress: number): Promise<string> {
  const ctx = ImageManipulator.manipulate(uri);
  const longest = Math.max(width || 0, height || 0);
  if (!longest || longest > maxSide) {
    if (!longest || width >= height) ctx.resize({ width: maxSide, height: null });
    else ctx.resize({ width: null, height: maxSide });
  }
  const ref = await ctx.renderAsync();
  const out = await ref.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
  if (!out.base64) throw new Error('This picture could not be prepared for the AI.');
  return out.base64;
}

/** Standard dealer order: exterior walk-around → interior → trunk/engine → details. Best front ¾ first (cover). */
export function arrangePhotos(list: Photo[], coverId: number | null): Photo[] {
  const rank = (p: Photo) => {
    const i = ANGLE_ORDER.indexOf(p.angle || 'other');
    return i < 0 ? ANGLE_ORDER.indexOf('other') : i;
  };
  const sorted = list.slice().sort((a, b) => rank(a) - rank(b) || (b.quality || 0) - (a.quality || 0));
  let cover = coverId != null ? sorted.find((p) => p.id === coverId) || null : null;
  if (!cover || (cover.quality || 3) < 3) {
    const bonus: Record<string, number> = { front_left: 0.6, front_right: 0.5, front: 0 };
    const sc = (p: Photo) => (p.quality || 3) + (bonus[p.angle || ''] || 0);
    const cands = sorted.filter((p) => (p.angle || '') in bonus).sort((a, b) => sc(b) - sc(a));
    cover = cands[0] || cover;
  }
  return cover ? [cover, ...sorted.filter((p) => p.id !== cover!.id)] : sorted;
}

/* ---------------- walkaround video ---------------- */

/**
 * Still pictures from the walkaround video, evenly spread (about one every 2.5 s, 16 – 36 in total), at full video
 * resolution (they become the listing photos) plus a 448 px copy for the AI.
 */
export async function extractFrames(video: LocalVideo, onProgress: (done: number, total: number) => void): Promise<Frame[]> {
  const dur = video.durationMs;
  if (!dur) throw new Error('The length of this video could not be read. Try another video, or use Photos & VIN.');
  if (dur < MIN_VIDEO_MS) throw new Error('The video is too short. Film at least 30 seconds around the car.');
  const n = Math.max(16, Math.min(36, Math.round(dur / 2500)));
  const frames: Frame[] = [];
  for (let i = 0; i < n; i++) {
    const t = Math.round(Math.min(dur - 200, 300 + ((dur - 600) * i) / (n - 1)));
    try {
      const th = await VideoThumbnails.getThumbnailAsync(video.uri, { time: Math.max(0, t), quality: 0.92 });
      frames.push({ t, uri: th.uri, width: th.width, height: th.height, data: await shrink(th.uri, th.width, th.height, 448, 0.72) });
    } catch {
      /* a moment that cannot be read is skipped */
    }
    onProgress(i + 1, n);
  }
  if (!frames.length) throw new Error("This video format can't be read on this phone. Try an MP4 video, or use Photos & VIN.");
  return frames;
}

/** The answers of the video parts → one set of findings (same rules as the web portal's mergeVideo). */
export function mergeVideo(list: { r: Findings; off: number }[]): Findings {
  const rank: Record<string, number> = { high: 3, medium: 2, low: 1 };
  type Key = 'vin_in_video' | 'exterior_color' | 'interior_color' | 'interior_material' | 'transmission' | 'odometer_miles';
  const best = (key: Key, test?: (v: Finding) => boolean): Finding | null => {
    let b: Finding | null = null;
    for (const { r } of list) {
      const v = r[key];
      if (v && v.value != null && v.value !== '' && (!test || test(v)) && (!b || (rank[v.confidence] || 0) > (rank[b.confidence] || 0))) b = v;
    }
    return b;
  };
  const union = (key: 'features' | 'safety_features'): Named[] => {
    const seen = new Set<string>();
    const out: Named[] = [];
    for (const { r } of list)
      for (const x of r[key] || []) {
        const id = String(x.name || '').toLowerCase();
        if (id && !seen.has(id)) {
          seen.add(id);
          out.push(x);
        }
      }
    return out;
  };
  const first = list[0].r;
  const f: Findings = { ...first };
  f.vin_in_video = best('vin_in_video', (v) => vinOk(v.value)) || best('vin_in_video') || { value: null, confidence: 'low', evidence: 'not visible' };
  for (const k of ['exterior_color', 'interior_color', 'interior_material', 'transmission', 'odometer_miles'] as const) f[k] = best(k) || first[k] || { value: null, confidence: 'low', evidence: '' };
  f.seen_vehicle = list.map((x) => x.r.seen_vehicle).find(Boolean) || '';
  f.features = union('features');
  f.safety_features = union('safety_features');
  f.visible_condition_notes = list.flatMap((x) => x.r.visible_condition_notes || []);
  f.spoken_notes = [...new Set(list.flatMap((x) => x.r.spoken_notes || []))];
  f.frames = list.flatMap(({ r, off }) => (r.frames || []).map((x) => ({ ...x, n: x.n + off })));
  f.vin_frames = list.flatMap(({ r, off }) => (r.vin_frames || []).map((n) => n + off));
  f.odometer_frames = list.flatMap(({ r, off }) => (r.odometer_frames || []).map((n) => n + off));
  return f;
}

/** The video stills go to the AI in parts of 10 (in parallel, one retry each), like the web portal. */
export async function analyzeVideoInParts(frames: Frame[], onPart: (done: number, total: number) => void): Promise<{ findings: Findings; missed: number }> {
  const parts: { off: number; frames: Frame[] }[] = [];
  for (let i = 0; i < frames.length; i += 10) parts.push({ off: i, frames: frames.slice(i, i + 10) });
  let done = 0;
  onPart(0, parts.length);
  const one = async (p: (typeof parts)[number]) => {
    // audio: '' — the phone does not send the sound (the web portal reads it in the browser)
    const body = { frames: p.frames.map((f) => ({ data: f.data })), audio: '' };
    for (let tryN = 0; ; tryN++) {
      try {
        const r = await aiPost<{ findings: Findings }>('analyze-video', body);
        onPart(++done, parts.length);
        return r.findings;
      } catch (e) {
        if (tryN >= 1 || /limit|sign in|not set up/i.test((e as Error).message)) throw e;
        await new Promise((res) => setTimeout(res, 1500));
      }
    }
  };
  const out = await Promise.allSettled(parts.map(one));
  const ok: { r: Findings; off: number }[] = [];
  out.forEach((x, k) => {
    if (x.status === 'fulfilled') ok.push({ r: x.value, off: parts[k].off });
  });
  if (!ok.length) throw (out[0] as PromiseRejectedResult).reason;
  return { findings: mergeVideo(ok), missed: out.length - ok.length };
}

/** Sharp close-ups of the VIN sticker and the odometer (from the frames the AI pointed at) → /dealer/ai/read-closeups */
export async function readCloseups(frames: Frame[], f: Findings): Promise<Closeups | null> {
  const fr = f.frames || [];
  const byAngle = (g: string) => fr.filter((x) => x.angle === g).sort((a, b) => b.quality - a.quality).map((x) => x.n);
  const vinN = [...new Set([...(f.vin_frames || []), ...byAngle('vin_label'), ...byAngle('document')])].slice(0, 2);
  const odoN = [...new Set([...(f.odometer_frames || []), ...byAngle('odometer'), ...byAngle('dashboard')])].slice(0, 2);
  const imgs: { kind: string; data: string }[] = [];
  for (const [list, kind] of [[vinN, 'VIN sticker'], [odoN, 'instrument cluster / odometer']] as const)
    for (const n of list) {
      const x = frames[n - 1];
      if (x) imgs.push({ kind, data: await shrink(x.uri, x.width, x.height, 1800, 0.92) });
    }
  if (!imgs.length) return null;
  return aiPost<Closeups>('read-closeups', { images: imgs.slice(0, 4) });
}

/** At least 15 listing photos from different sides (sharpest moment of each side first), then arranged — web rules. */
export function videoPhotos(frames: Frame[], f: Findings): Photo[] {
  const fr = (f.frames || []).filter((x) => frames[x.n - 1] && !['vin_label', 'document'].includes(x.angle));
  const tOf = (x: { n: number }) => frames[x.n - 1].t;
  const picked: Angle[] = [];
  const far = (x: Angle, gapMs: number) => picked.every((p) => Math.abs(tOf(p) - tOf(x)) >= gapMs);
  const groups: Record<string, Angle[]> = {};
  fr.forEach((x) => (groups[x.angle] = groups[x.angle] || []).push(x));
  ANGLE_ORDER.forEach((g) => {
    const list = (groups[g] || []).sort((p, q) => q.quality - p.quality);
    if (list[0] && list[0].quality >= 2) picked.push(list[0]);
  });
  const target = Math.max(15, Math.min(20, picked.length + 6));
  const rest = fr.filter((x) => !picked.includes(x)).sort((p, q) => q.quality - p.quality);
  for (const gap of [2000, 1000, 0])
    for (const x of rest) {
      if (picked.length >= target) break;
      if (!picked.includes(x) && x.quality >= (gap ? 3 : 1) && far(x, gap)) picked.push(x);
    }
  if (picked.length < 15)
    frames.forEach((_, i) => {
      if (picked.length < 15 && !picked.some((p) => p.n === i + 1)) picked.push({ n: i + 1, angle: 'other', quality: 3 });
    });
  const out: Photo[] = picked.map((x) => {
    const fm = frames[x.n - 1];
    return { id: nextPhotoId(), uri: fm.uri, width: fm.width, height: fm.height, name: `video-${x.n}.jpg`, mimeType: 'image/jpeg', data: fm.data, t: fm.t, angle: x.angle, quality: x.quality };
  });
  return arrangePhotos(out, null);
}

/* ---------------- walkaround video on the server (dealer-portal/lib/ai.ts: walkaroundUpload …) ---------------- */
export type WalkPhoto = { file: string; n: number; t: number; angle: string; label: string; slot: string; group: number; score: number; manual?: boolean };
export type WalkResult = { v: string; id: string; dur: number; checked: number; candidates: number; findings: Findings; closeups: Closeups | null; photos: WalkPhoto[]; missing: string[]; turned: number };
export type WalkStatus = { id: string; status: 'queued' | 'running' | 'done' | 'error'; step?: string; detail?: string; error?: string; result?: WalkResult };
export type WalkError = { status: number; message: string; code?: string };
/** server angle names → the app's photo angles (tile labels) */
export const WALK_ANGLE: Record<string, string> = {
  left_side: 'left_side_profile', right_side: 'right_side_profile', rear_seats_side: 'rear_seats_side_angle', interior_detail: 'interior_front', exterior_detail: 'detail',
};
/** the outside angles the server reports as not filmed (filming tip) */
export const WALK_MISSING_LABEL: Record<string, string> = {
  front_right_three_quarter: 'front right ¾', front_left_three_quarter: 'front left ¾', front: 'front', left_side: 'left side',
  rear_left_three_quarter: 'rear left ¾', rear: 'rear', rear_right_three_quarter: 'rear right ¾', right_side: 'right side',
};

function authHeaders(): Record<string, string> {
  const h: Record<string, string> = { Accept: 'application/json' };
  const t = auth.token();
  if (t) h.Authorization = `Bearer ${t}`;
  const tenant = auth.supportTenant();
  if (tenant) h['X-Tenant-Id'] = tenant;
  return h;
}

/**
 * Uploads the walkaround video (multipart field "video", up to 700 MB) with progress. Resolves with the job state
 * (status "done" with the stored result when this exact video was processed before, on any portal); rejects with a
 * WalkError (code "NO_FFMPEG" or status 404 = the server can't do it: use the phone method).
 */
/** a shutter photo sent with the video: its file and its time in the video (seconds) */
export type WalkSnap = { uri: string; t: number };
/** the server reads up to 20 shutter photos with a video (backend ai.controller walkaround: maxCount 20) */
export const MAX_WALK_SNAPS = 20;

/**
 * POST /dealer/ai/walkaround (multipart): `video` + up to 20 `snaps` shutter photos and `snapTimes` JSON — like the web
 * portal's walkaroundUpload(file, snaps). The server judges the snaps with the video frames (a bonus for them) when it
 * picks the listing photos.
 */
export function walkaroundUpload(video: { uri: string; name?: string | null; mimeType?: string | null }, onProgress: (pct: number) => void, snaps: WalkSnap[] = []): Promise<WalkStatus> {
  return new Promise((resolve, reject) => {
    const ext = (video.uri.split(/[?#]/)[0].match(/\.([a-zA-Z0-9]{2,5})$/) || [])[1]?.toLowerCase() || 'mp4';
    const type = video.mimeType || (ext === 'mov' ? 'video/quicktime' : 'video/mp4');
    const fd = new FormData();
    // React Native file part: { uri, name, type }
    fd.append('video', { uri: video.uri, name: video.name || `walkaround.${ext}`, type } as unknown as Blob);
    const sent = snaps.slice(0, MAX_WALK_SNAPS);
    sent.forEach((x, i) => fd.append('snaps', { uri: x.uri, name: `snap${i + 1}.jpg`, type: 'image/jpeg' } as unknown as Blob));
    fd.append('snapTimes', JSON.stringify(sent.map((x) => Math.max(0, Math.round(x.t * 1000) / 1000))));
    const x = new XMLHttpRequest();
    x.open('POST', `${getApiUrl()}/dealer/ai/walkaround`);
    const h = authHeaders();
    for (const k of Object.keys(h)) x.setRequestHeader(k, h[k]);
    x.timeout = 30 * 60 * 1000;
    x.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    x.onload = () => {
      let d: { message?: string | string[]; code?: string } | null = null;
      try {
        d = JSON.parse(x.responseText);
      } catch {
        /* not JSON */
      }
      if (x.status === 401) void auth.clear();
      if (x.status >= 200 && x.status < 300 && d) resolve(d as unknown as WalkStatus);
      else reject({ status: x.status, message: (d && (Array.isArray(d.message) ? d.message.join(', ') : d.message)) || 'The video upload failed.', code: d?.code } as WalkError);
    };
    x.onerror = () => reject({ status: 0, message: 'The video upload failed (network). Please try again.' } as WalkError);
    x.ontimeout = () => reject({ status: 0, message: 'The video upload took too long. Please try again on a faster connection (Wi-Fi).' } as WalkError);
    x.send(fd);
  });
}

/** the job's state (and its result once done) */
export const walkaroundStatus = (id: string) => api<WalkStatus>(`/dealer/ai/walkaround/${encodeURIComponent(id)}`);

/** one stored listing photo of a processed walkaround, saved on the phone (it is uploaded with the vehicle on save) */
export async function walkaroundPhoto(id: string, file: string): Promise<string> {
  const dir = new Directory(Paths.cache, 'walkaround');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const dest = new File(dir, `${id.replace(/[^A-Za-z0-9_-]/g, '')}-${file.replace(/[^A-Za-z0-9_.-]/g, '')}`);
  if (dest.exists && dest.size > 0) return dest.uri;
  for (let tryN = 0; ; tryN++) {
    try {
      const out = await File.downloadFileAsync(`${getApiUrl()}/dealer/ai/walkaround/${encodeURIComponent(id)}/photo/${encodeURIComponent(file)}`, dest, {
        headers: authHeaders(),
        idempotent: true,
      });
      return out.uri;
    } catch (e) {
      if (tryN >= 2) throw new Error(`A photo could not be loaded (${(e as Error).message}).`);
      await new Promise((res) => setTimeout(res, 1000));
    }
  }
}
