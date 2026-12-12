import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { requestRecordingPermissionsAsync, setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus, useAudioStream } from 'expo-audio';
import { File } from 'expo-file-system';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, Mic, Pause, Play, RotateCcw, Square, Trash2, X } from 'lucide-react-native';
import { api } from '../lib/api';
import { C, R } from '../lib/theme';
import { notify, tap } from './ui';

/**
 * Voice — the web portal's voice features in the app, recorded as WAV with expo-audio's PCM stream (the same on iOS
 * and Android; WAV is what both endpoints take):
 *  · VoiceNote          — "Record Voice Note" of Add Pages / Build Your Own Theme (web DesignRequests › VoiceNote):
 *                         record → stop → listen → Re-record / Delete; the file is uploaded with the request
 *                         (POST /dealer/design-requests/upload, field "file" → { url, kind: 'audio' })
 *  · VoiceInputButton   — speak instead of typing (web "Just tell it" voice): Ready to speak → Recording (timer, live
 *                         waveform, Stop / Cancel) → Turning your voice into text → editable text → Use text
 *                         (POST /dealer/ai/transcribe { audio: <base64 WAV> } → { text })
 */

/** 16 kHz mono 16-bit: clear speech, small files (≈ 32 KB a second) */
const SAMPLE_RATE = 16_000;
const BARS = 28;
/** the web's voice-note limit */
export const MAX_NOTE_SECONDS = 5 * 60;
/** /dealer/ai/transcribe takes up to ~6 MB of base64 = a bit over 2 minutes of 16 kHz WAV */
export const MAX_DICTATION_SECONDS = 120;

export type VoiceClip = { uri: string; seconds: number };
type RecState = 'idle' | 'recording' | 'denied';

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** microphone → WAV file, with live levels for the waveform */
function useWavRecorder(maxSeconds: number) {
  const levelsRef = useRef<number[]>(Array(BARS).fill(0));
  const lastPaint = useRef(0);
  const [levels, setLevels] = useState<number[]>(levelsRef.current);
  const onBuffer = useCallback((b: { data: ArrayBuffer }) => {
    const s = new Int16Array(b.data);
    if (!s.length) return;
    let sum = 0;
    for (let i = 0; i < s.length; i += 4) sum += s[i] * s[i];
    const rms = Math.sqrt(sum / Math.ceil(s.length / 4)) / 32768;
    const lvl = Math.min(1, Math.pow(rms * 4, 0.6));
    levelsRef.current = [...levelsRef.current.slice(1), lvl];
    const now = Date.now();
    if (now - lastPaint.current > 70) {
      lastPaint.current = now;
      setLevels(levelsRef.current);
    }
  }, []);
  const { stream } = useAudioStream({ sampleRate: SAMPLE_RATE, channels: 1, encoding: 'int16', onBuffer });
  const [state, setState] = useState<RecState>('idle');
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');
  const [canAsk, setCanAsk] = useState(true);
  const t0 = useRef(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopRef = useRef<() => Promise<VoiceClip | null>>(async () => null);

  const clearTimer = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };
  const release = useCallback(() => {
    clearTimer();
    try {
      stream?.stop();
    } catch {
      /* not running */
    }
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
  }, [stream]);

  const start = useCallback(async (): Promise<boolean> => {
    setError('');
    const perm = await requestRecordingPermissionsAsync().catch(() => null);
    if (!perm?.granted) {
      setCanAsk(perm?.canAskAgain !== false);
      setState('denied');
      return false;
    }
    if (!stream) {
      setError('Voice recording isn’t available on this device. Please type instead.');
      return false;
    }
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await stream.start();
      await stream.startFileRecordingAsync({ format: 'wav' });
    } catch (e) {
      release();
      setError((e as Error)?.message ? `We could not use your microphone: ${(e as Error).message}` : 'We could not use your microphone. Please try again.');
      setState('idle');
      return false;
    }
    levelsRef.current = Array(BARS).fill(0);
    setLevels(levelsRef.current);
    t0.current = Date.now();
    setSeconds(0);
    setState('recording');
    timer.current = setInterval(() => {
      const s = (Date.now() - t0.current) / 1000;
      setSeconds(s);
      if (s >= maxSeconds) void stopRef.current();
    }, 200);
    return true;
  }, [stream, maxSeconds, release]);

  /** stop and keep the file */
  const stop = useCallback(async (): Promise<VoiceClip | null> => {
    clearTimer();
    let clip: VoiceClip | null = null;
    try {
      const r = await stream!.stopFileRecordingAsync();
      clip = { uri: r.uri, seconds: r.duration || (Date.now() - t0.current) / 1000 };
    } catch (e) {
      setError((e as Error)?.message || 'The recording could not be saved. Please try again.');
    }
    release();
    setState('idle');
    if (clip && clip.seconds < 0.8) {
      setError('That was too short. Hold on a moment and speak, then tap Stop.');
      return null;
    }
    return clip;
  }, [stream, release]);
  stopRef.current = stop;

  /** stop and throw the recording away */
  const cancel = useCallback(async () => {
    clearTimer();
    try {
      const r = await stream!.stopFileRecordingAsync();
      new File(r.uri).delete();
    } catch {
      /* nothing recorded */
    }
    release();
    setState('idle');
  }, [stream, release]);

  // leaving the screen while recording: stop the microphone
  useEffect(() => () => release(), [release]);

  return { state, seconds, levels, error, setError, canAsk, start, stop, cancel, reset: () => setState('idle') };
}

function Waveform({ levels, color = '#DC2626' }: { levels: number[]; color?: string }) {
  return (
    <View style={st.wave} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {levels.map((l, i) => (
        <View key={i} style={[st.bar, { height: 4 + Math.round(l * 30), backgroundColor: color, opacity: 0.35 + l * 0.65 }]} />
      ))}
    </View>
  );
}

function PermissionNote({ canAsk, onRetry }: { canAsk: boolean; onRetry: () => void }) {
  return (
    <View style={st.perm} accessibilityRole="alert">
      <Text style={st.permText}>
        {canAsk
          ? 'The app needs your microphone to record your voice. Tap the button again and choose Allow.'
          : 'Microphone access is turned off for this app. Turn it on in your phone’s Settings to record your voice.'}
      </Text>
      <Pressable onPress={canAsk ? onRetry : () => void Linking.openSettings()} style={st.permBtn} accessibilityRole="button">
        <Text style={st.permBtnText}>{canAsk ? 'Try again' : 'Open Settings'}</Text>
      </Pressable>
    </View>
  );
}

/* ═════════════════════════ VoiceNote (Add Pages / Build Your Own Theme) ═════════════════════════ */
function NotePlayer({ clip }: { clip: VoiceClip }) {
  const player = useAudioPlayer(clip.uri);
  const status = useAudioPlayerStatus(player);
  const playing = status.playing;
  const pos = status.currentTime || 0;
  const dur = status.duration || clip.seconds;
  return (
    <View style={st.player}>
      <Pressable
        onPress={() => {
          tap();
          if (playing) player.pause();
          else {
            if (dur && pos >= dur - 0.1) void player.seekTo(0);
            player.play();
          }
        }}
        style={st.playBtn}
        accessibilityRole="button"
        accessibilityLabel={playing ? 'Pause voice note' : 'Play voice note'}
      >
        {playing ? <Pause size={18} color="#FFFFFF" /> : <Play size={18} color="#FFFFFF" />}
      </Pressable>
      <View style={st.track}>
        <View style={[st.trackFill, { width: `${dur ? Math.min(100, (pos / dur) * 100) : 0}%` }]} />
      </View>
      <Text style={st.time}>
        {fmtTime(pos)} / {fmtTime(dur)}
      </Text>
    </View>
  );
}

/** "Record Voice Note": record → stop → listen → Re-record / Delete (web VoiceNote) */
export function VoiceNote({ value, onChange, disabled }: { value: VoiceClip | null; onChange: (v: VoiceClip | null) => void; disabled?: boolean }) {
  const rec = useWavRecorder(MAX_NOTE_SECONDS);
  const begin = async () => {
    tap();
    await rec.start();
  };
  const finish = async () => {
    tap();
    const clip = await rec.stop();
    if (clip) {
      notify(true);
      onChange(clip);
    }
  };
  return (
    <View style={st.noteBox}>
      {rec.state === 'recording' ? (
        <View style={{ gap: 10 }}>
          <View style={st.row}>
            <View style={st.recDot} />
            <Text style={st.recText}>Recording… {fmtTime(rec.seconds)}</Text>
            <Text style={st.limit}>max {fmtTime(MAX_NOTE_SECONDS)}</Text>
          </View>
          <Waveform levels={rec.levels} />
          <View style={st.row}>
            <Pressable onPress={() => void finish()} style={[st.btn, st.btnDark]} accessibilityRole="button">
              <Square size={14} color="#FFFFFF" fill="#FFFFFF" />
              <Text style={[st.btnText, { color: '#FFFFFF' }]}>Stop</Text>
            </Pressable>
            <Pressable onPress={() => void rec.cancel()} style={[st.btn, st.btnGhost]} accessibilityRole="button">
              <X size={16} color={C.text} />
              <Text style={st.btnText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      ) : value ? (
        <View style={{ gap: 10 }}>
          <NotePlayer key={value.uri} clip={value} />
          <View style={st.row}>
            <Pressable onPress={() => void begin()} disabled={disabled} style={[st.btn, st.btnGhost]} accessibilityRole="button">
              <RotateCcw size={16} color={C.text} />
              <Text style={st.btnText}>Re-record</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                tap();
                onChange(null);
              }}
              disabled={disabled}
              style={st.delete}
              accessibilityRole="button"
            >
              <Trash2 size={16} color="#DC2626" />
              <Text style={st.deleteText}>Delete</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <View style={[st.row, { flexWrap: 'wrap' }]}>
          <Pressable onPress={() => void begin()} disabled={disabled} style={[st.btn, st.btnGhost, disabled && { opacity: 0.5 }]} accessibilityRole="button">
            <Mic size={16} color={C.text} />
            <Text style={st.btnText}>Record Voice Note</Text>
          </Pressable>
          <Text style={st.hint}>Prefer to talk? Just tell us what you want.</Text>
        </View>
      )}
      {rec.state === 'denied' ? <PermissionNote canAsk={rec.canAsk} onRetry={() => void begin()} /> : null}
      {rec.error ? <Text style={st.err}>{rec.error}</Text> : null}
    </View>
  );
}

/* ═════════════════════════ VoiceInputButton (speak instead of typing) ═════════════════════════ */
type Phase = 'ready' | 'recording' | 'processing' | 'result';

function DictationSheet({ open, onClose, onUse, title, hint }: { open: boolean; onClose: () => void; onUse: (text: string) => void; title: string; hint: string }) {
  const insets = useSafeAreaInsets();
  const rec = useWavRecorder(MAX_DICTATION_SECONDS);
  const [phase, setPhase] = useState<Phase>('ready');
  const [text, setText] = useState('');
  const run = useRef(0);

  useEffect(() => {
    if (open) {
      setPhase('ready');
      setText('');
      rec.setError('');
      rec.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const begin = async () => {
    tap();
    rec.setError('');
    if (await rec.start()) setPhase('recording');
  };
  const finish = async () => {
    tap();
    const clip = await rec.stop();
    if (!clip) {
      setPhase('ready');
      return;
    }
    const id = ++run.current;
    setPhase('processing');
    try {
      const file = new File(clip.uri);
      const audio = await file.base64();
      // POST /dealer/ai/transcribe { audio: base64 WAV } → { text }
      const r = await api<{ text: string }>('/dealer/ai/transcribe', { method: 'POST', body: { audio }, timeout: 90_000 });
      try {
        file.delete();
      } catch {
        /* cache: cleared by the system anyway */
      }
      if (id !== run.current) return;
      const t = String(r?.text || '').trim();
      if (!t) {
        rec.setError('No words were heard. Please try again, a little closer to the phone.');
        setPhase('ready');
        return;
      }
      notify(true);
      setText(t);
      setPhase('result');
    } catch (e) {
      if (id !== run.current) return;
      notify(false);
      rec.setError((e as Error)?.message || 'Voice could not be turned into text here. Please type instead.');
      setPhase('ready');
    }
  };
  const close = () => {
    run.current++;
    if (rec.state === 'recording') void rec.cancel();
    onClose();
  };

  return (
    <Modal visible={open} transparent animationType="slide" statusBarTranslucent onRequestClose={close}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(15,23,42,0.5)' }]} onPress={close} accessibilityLabel="Close" />
        <View style={[st.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={st.grab} />
          <View style={st.sheetHead}>
            <View style={{ flex: 1 }}>
              <Text style={st.sheetTitle}>{title}</Text>
              <Text style={st.sheetSub}>
                {phase === 'ready'
                  ? 'Ready to speak'
                  : phase === 'recording'
                    ? 'Listening…'
                    : phase === 'processing'
                      ? 'Turning your voice into text…'
                      : 'Check the text — you can change it before using it.'}
              </Text>
            </View>
            <Pressable onPress={close} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
              <X size={22} color={C.muted} />
            </Pressable>
          </View>

          <View style={{ padding: 20, gap: 14 }}>
            {phase === 'ready' ? (
              <View style={{ alignItems: 'center', gap: 12 }}>
                <Pressable onPress={() => void begin()} style={({ pressed }) => [st.bigMic, pressed && { transform: [{ scale: 0.96 }] }]} accessibilityRole="button" accessibilityLabel="Start speaking">
                  <Mic size={34} color="#FFFFFF" />
                </Pressable>
                <Text style={st.bigLabel}>Tap to speak</Text>
                <Text style={st.center}>{hint}</Text>
              </View>
            ) : phase === 'recording' ? (
              <View style={{ alignItems: 'center', gap: 14 }}>
                <View style={st.row}>
                  <View style={st.recDot} />
                  <Text style={[st.recText, { fontSize: 22 }]}>{fmtTime(rec.seconds)}</Text>
                  <Text style={st.limit}>/ {fmtTime(MAX_DICTATION_SECONDS)}</Text>
                </View>
                <Waveform levels={rec.levels} />
                <View style={[st.row, { justifyContent: 'center' }]}>
                  <Pressable onPress={() => void finish()} style={[st.btn, st.btnRed, { minWidth: 140 }]} accessibilityRole="button">
                    <Square size={14} color="#FFFFFF" fill="#FFFFFF" />
                    <Text style={[st.btnText, { color: '#FFFFFF' }]}>Stop</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      void rec.cancel();
                      setPhase('ready');
                    }}
                    style={[st.btn, st.btnGhost]}
                    accessibilityRole="button"
                  >
                    <X size={16} color={C.text} />
                    <Text style={st.btnText}>Cancel</Text>
                  </Pressable>
                </View>
              </View>
            ) : phase === 'processing' ? (
              <View style={{ alignItems: 'center', gap: 12, paddingVertical: 18 }}>
                <ActivityIndicator size="large" color={C.violet} />
                <Text style={st.bigLabel}>Transcribing…</Text>
              </View>
            ) : (
              <View style={{ gap: 12 }}>
                <TextInput value={text} onChangeText={setText} multiline style={st.result} autoFocus={false} accessibilityLabel="Transcribed text" />
                <View style={st.row}>
                  <Pressable onPress={() => void begin()} style={[st.btn, st.btnGhost]} accessibilityRole="button">
                    <RotateCcw size={16} color={C.text} />
                    <Text style={st.btnText}>Record again</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      tap();
                      const t = text.trim();
                      if (t) onUse(t);
                      onClose();
                    }}
                    disabled={!text.trim()}
                    style={[st.btn, st.btnBlue, { flex: 1 }, !text.trim() && { opacity: 0.5 }]}
                    accessibilityRole="button"
                  >
                    <Check size={16} color="#FFFFFF" />
                    <Text style={[st.btnText, { color: '#FFFFFF' }]}>Use text</Text>
                  </Pressable>
                </View>
              </View>
            )}
            {rec.state === 'denied' ? <PermissionNote canAsk={rec.canAsk} onRetry={() => void begin()} /> : null}
            {rec.error ? <Text style={[st.err, { textAlign: 'center' }]}>{rec.error}</Text> : null}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/**
 * A 🎤 button that opens the voice sheet; the confirmed text goes to onText. Hidden when the server's AI can't turn
 * voice into text (pass `available={status.voice}` from GET /dealer/ai/status).
 */
export function VoiceInputButton({
  onText,
  available = true,
  title = 'Speak instead of typing',
  hint = 'Talk normally — the AI writes down what you say, and you can fix it before it is used.',
  label,
  compact,
}: {
  onText: (text: string) => void;
  available?: boolean;
  title?: string;
  hint?: string;
  /** text next to the mic ("Speak"); none = icon only */
  label?: string;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (!available) return null;
  return (
    <>
      <Pressable
        onPress={() => {
          tap();
          setOpen(true);
        }}
        hitSlop={6}
        style={({ pressed }) => [compact ? st.micCompact : st.micBtn, pressed && { opacity: 0.8 }]}
        accessibilityRole="button"
        accessibilityLabel={title}
      >
        <Mic size={compact ? 15 : 16} color={C.violet} />
        {label ? <Text style={st.micText}>{label}</Text> : null}
      </Pressable>
      <DictationSheet open={open} onClose={() => setOpen(false)} onUse={onText} title={title} hint={hint} />
    </>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  noteBox: { borderRadius: R.md, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#F8FAFC', padding: 12, gap: 8 },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 40, paddingHorizontal: 14, borderRadius: R.sm },
  btnGhost: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: C.lineStrong },
  btnDark: { backgroundColor: '#0F172A' },
  btnRed: { backgroundColor: '#DC2626' },
  btnBlue: { backgroundColor: C.primary },
  btnText: { fontSize: 14, fontWeight: '600', color: C.text },
  hint: { fontSize: 12, color: C.muted, flexShrink: 1 },
  recDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#DC2626' },
  recText: { fontSize: 14, fontWeight: '700', color: '#DC2626', fontVariant: ['tabular-nums'] },
  limit: { fontSize: 12, color: C.faint },
  wave: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, height: 38 },
  bar: { width: 4, borderRadius: 2 },
  delete: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, minHeight: 40 },
  deleteText: { fontSize: 14, fontWeight: '600', color: '#DC2626' },
  player: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  playBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  track: { flex: 1, height: 6, borderRadius: 3, backgroundColor: '#E2E8F0', overflow: 'hidden' },
  trackFill: { height: '100%', backgroundColor: C.primary },
  time: { fontSize: 12, color: C.muted, fontVariant: ['tabular-nums'] },
  err: { fontSize: 12, color: '#DC2626', lineHeight: 17 },
  perm: { borderRadius: R.sm, borderWidth: 1, borderColor: '#FECACA', backgroundColor: '#FEF2F2', padding: 10, gap: 8 },
  permText: { fontSize: 13, color: '#991B1B', lineHeight: 18 },
  permBtn: { alignSelf: 'flex-start', backgroundColor: '#B91C1C', borderRadius: R.sm, paddingHorizontal: 12, paddingVertical: 7 },
  permBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#FFFFFF', borderTopLeftRadius: 18, borderTopRightRadius: 18 },
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: '#CBD5E1', marginTop: 8 },
  sheetHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: C.line },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: C.ink },
  sheetSub: { fontSize: 13, color: C.muted, marginTop: 2 },
  bigMic: { width: 84, height: 84, borderRadius: 42, backgroundColor: '#7C3AED', alignItems: 'center', justifyContent: 'center', shadowColor: '#7C3AED', shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 6 },
  bigLabel: { fontSize: 16, fontWeight: '700', color: C.ink },
  center: { fontSize: 13, color: C.muted, textAlign: 'center', lineHeight: 19 },
  result: { minHeight: 110, maxHeight: 220, borderWidth: 1, borderColor: C.lineStrong, borderRadius: R.sm, padding: 12, fontSize: 16, color: C.ink, textAlignVertical: 'top' },
  micBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12, borderRadius: 999, backgroundColor: '#F5F3FF', borderWidth: 1, borderColor: '#DDD6FE' },
  micCompact: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 30, paddingHorizontal: 8, borderRadius: 15, backgroundColor: '#EDE9FE' },
  micText: { fontSize: 13, fontWeight: '700', color: C.violet },
});
