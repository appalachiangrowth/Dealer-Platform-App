import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, Image, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { VideoView, useVideoPlayer } from 'expo-video';
import * as ScreenOrientation from 'expo-screen-orientation';
import { useKeepAwake } from 'expo-keep-awake';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';
import { Camera, Check, CircleHelp, Images, MicOff, RotateCcw, SwitchCamera, X, Zap, ZapOff } from 'lucide-react-native';
import { tap } from './ui';

/**
 * In-app guided walkaround recorder — the web portal's LandscapeVideoRecorder
 * (dealer-portal/components/ai/LandscapeVideoRecorder.tsx + walkGuide.ts) in the app, instead of opening the phone's
 * own camera app:
 *  1. guide   — "Before You Record": the same steps and wording as the web guide, then ● Start Recording
 *               (asks for camera + microphone access, with clear messages if they are refused)
 *  2. camera  — full screen, turned to landscape (16:9): ✕ Cancel, the status pill (LANDSCAPE READY / REC 00:42),
 *               the "Pause 1–2s: …" angle strip, the 2-round progress ring (Exterior 360° → Interior & Details) with
 *               the "Film in 2 rounds" card, flip camera, flash (torch), and the record / stop button
 *  3. preview — plays the video back: ↺ Record Again or ✓ Use Video
 * "Use Video" hands the file (uri, length, name, type) to the same upload / frame-extraction pipeline as before.
 *
 * Not on the web version's level (no on-device car detector or compass in the app): the progress ring follows the
 * web's own no-compass / no-detector timing (60 s outside, then 40 s inside), and there are no "too close / too far"
 * warnings. Photos during recording are not taken here; close-ups are added with Take Photos afterwards.
 */
export type RecordedVideo = { uri: string; durationMs: number; fileName: string; mimeType: string };
/**
 * A still photo snapped with "Capture Photo" (before or while recording). `t` = seconds into the video when it was
 * taken (0 before recording) — sent to the server with the video as snapTimes, like the web portal's shutter photos.
 */
export type CapturedPhoto = { uri: string; width: number; height: number; t: number; fromVideo?: boolean };
/** what the recorder hands back: the video (null when only photos were taken) and every captured photo */
export type RecorderResult = { video: RecordedVideo | null; capturedPhotos: CapturedPhoto[] };

type Props = {
  open: boolean;
  onClose: () => void;
  /** "Use Video" (video + photos) or "Done · Use Photos" (photos only) */
  onDone: (result: RecorderResult) => void;
  /** "Use Phone Camera App instead" (the old way), e.g. when the in-app camera can't open */
  onUseSystemCamera?: () => void;
};

/** what the pre-recording guide explains, in order (web GUIDE_STEPS) */
const GUIDE_STEPS: { icon: string; title: string; text: string }[] = [
  { icon: '📱', title: 'Hold your phone sideways (landscape)', text: 'Keep the entire vehicle in view throughout the recording, ensuring it stays within the camera frame.' },
  { icon: '🚶', title: 'Walk slowly around the entire vehicle.', text: 'Front → Front Right → Right Side → Rear Right → Rear → Rear Left → Left Side → Front Left → Wheel.' },
  {
    icon: '🚪',
    title: 'Film the Interior, Trunk, and Engine Bay',
    text: 'Dashboard & Cluster → Front Seats → Rear Seats (from the rear door) → Trunk → Engine Bay.\nFilm each area for 1–2 seconds and move the camera smoothly.',
  },
  {
    icon: '📸',
    title: 'Tap “Capture Photo” Anytime',
    text: 'Tap the camera button under your right thumb anytime — before or while recording — to snap clear close-ups of the vehicle’s corners, interior, wheels, odometer, and VIN. These photos are automatically added to the photos captured from your video.',
  },
];
/** the angle strip under the top bar (web, word for word apart from the shutter hint) */
const ANGLE_STRIP = 'Pause 1–2s: Front R 3/4 → Front L 3/4 → Front → Left → Rear L 3/4 → Rear → Rear R 3/4 → Right → Wheel → Cluster & Dash → Trunk → Seats → Engine · 📸 any time';
/** photos per session (the server reads up to 20 with the video; the rest are added to the listing as they are) */
const MAX_SNAPS = 40;
/** web walkGuide.ts timing without compass / detector */
const ROUND1_S = 60;
const ROUND2_S = 40;
/** the same limit the app used with the phone camera */
const MAX_SECONDS = 180;
/** the AI wants a full walkaround; shorter videos still work but miss angles */
const RECOMMENDED_S = 30;

type Stage = 'guide' | 'camera' | 'preview';

const fmtSec = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
const ringOf = (t: number) => {
  const r1 = Math.min(1, t / ROUND1_S);
  const r2 = t > ROUND1_S ? Math.min(1, (t - ROUND1_S) / ROUND2_S) : 0;
  return { ring: r1 / 2 + r2 / 2, label: r1 < 1 ? 'Exterior 360° • Round 1 (50%)' : 'Interior & Details • Round 2 (100%)' };
};
const mimeOf = (uri: string) => (/\.mov(\?|$)/i.test(uri) ? 'video/quicktime' : 'video/mp4');

const lockLandscape = () => ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => undefined);
const lockPortrait = () => ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => undefined);

function KeepAwake() {
  useKeepAwake();
  return null;
}

function ProgressRing({ value, label }: { value: number; label: string }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  return (
    <View style={st.ringWrap} accessibilityLabel={`Walkaround progress ${Math.round(value * 100)}%: ${label}`}>
      <View style={st.ringLabel}>
        <Text style={st.ringLabelText} numberOfLines={1}>
          {label}
        </Text>
      </View>
      <View>
        <Svg width={54} height={54}>
          <Circle cx={27} cy={27} r={r} stroke="rgba(255,255,255,0.25)" strokeWidth={5} fill="rgba(15,23,42,0.55)" />
          <Circle
            cx={27}
            cy={27}
            r={r}
            stroke={value >= 0.5 ? '#38BDF8' : '#F8FAFC'}
            strokeWidth={5}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={`${(c * value).toFixed(1)} ${c.toFixed(1)}`}
            transform="rotate(-90 27 27)"
          />
        </Svg>
        <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
          <Text style={st.ringPct}>{Math.round(value * 100)}%</Text>
        </View>
      </View>
    </View>
  );
}

/** the recorded video, playing in a loop, with the web's Record Again / Use Video */
function Preview({ uri, seconds, snaps, onRetake, onUse }: { uri: string; seconds: number; snaps: number; onRetake: () => void; onUse: () => void }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.play();
  });
  const insets = useSafeAreaInsets();
  return (
    <View style={st.black}>
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls />
      <View style={[st.topBar, { paddingTop: insets.top + 8, paddingLeft: insets.left + 14, paddingRight: insets.right + 14 }]} pointerEvents="box-none">
        <View style={[st.pill, { backgroundColor: 'rgba(22,163,74,0.9)' }]}>
          <Text style={st.pillText}>RECORDED {fmtSec(seconds)}</Text>
        </View>
      </View>
      <View style={[st.previewBar, { paddingBottom: insets.bottom + 14, paddingLeft: insets.left + 16, paddingRight: insets.right + 16 }]}>
        {seconds < RECOMMENDED_S ? <Text style={st.short}>This video is {Math.round(seconds)} s. A full walkaround is usually 60–90 s — the AI may miss some angles.</Text> : null}
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Pressable onPress={onRetake} style={({ pressed }) => [st.btn, st.btnGhost, pressed && { opacity: 0.8 }]} accessibilityRole="button">
            <RotateCcw size={18} color="#FFFFFF" />
            <Text style={st.btnText}>Record Again</Text>
          </Pressable>
          <Pressable onPress={onUse} style={({ pressed }) => [st.btn, { backgroundColor: '#16A34A' }, pressed && { opacity: 0.85 }]} accessibilityRole="button">
            <Check size={18} color="#FFFFFF" />
            <Text style={st.btnText}>Use Video{snaps ? ` + ${snaps} photo${snaps > 1 ? 's' : ''}` : ''}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export function WalkaroundRecorder({ open, onClose, onDone, onUseSystemCamera }: Props) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [camPerm, requestCam] = useCameraPermissions();
  const [micPerm, requestMic] = useMicrophonePermissions();
  const [stage, setStage] = useState<Stage>('guide');
  const [starting, setStarting] = useState(false);
  const [permMsg, setPermMsg] = useState('');
  const [ready, setReady] = useState(false);
  const [camErr, setCamErr] = useState('');
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [torch, setTorch] = useState(false);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [introOpen, setIntroOpen] = useState(true);
  const [pending, setPending] = useState<{ uri: string; seconds: number } | null>(null);
  /* Capture Photo */
  const [snaps, setSnaps] = useState<CapturedPhoto[]>([]);
  const snapsRef = useRef<CapturedPhoto[]>([]);
  const [snapToast, setSnapToast] = useState('');
  const [capturing, setCapturing] = useState(false);
  /** 'picture' only for a moment, when the phone can't take a picture in video mode before recording */
  const [camMode, setCamMode] = useState<'video' | 'picture'>('video');
  /** moments to take from the video afterwards (phones that can't take a picture while recording) */
  const queuedTimes = useRef<number[]>([]);
  const readyWaiter = useRef<(() => void) | null>(null);
  const flash = useRef(new Animated.Value(0)).current;
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const camRef = useRef<CameraView | null>(null);
  const startedAt = useRef(0);
  const elapsedRef = useRef(0);
  const progressSeen = useRef(false);
  const cancelled = useRef(false);

  // back to the guide each time the recorder opens
  useEffect(() => {
    if (!open) return;
    setStage('guide');
    setPending(null);
    setPermMsg('');
    setCamErr('');
    setRecording(false);
    setElapsed(0);
    setTorch(false);
    setFacing('back');
    setIntroOpen(true);
    setSnaps([]);
    snapsRef.current = [];
    queuedTimes.current = [];
    setSnapToast('');
    setCamMode('video');
  }, [open]);

  // landscape for the camera and the preview, portrait for the guide and the rest of the app
  useEffect(() => {
    if (!open) return;
    if (stage === 'guide') void lockPortrait();
    else void lockLandscape();
  }, [open, stage]);
  useEffect(() => () => void lockPortrait(), []);

  // the timer: the camera's own progress events when they come, else the clock
  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => {
      if (progressSeen.current) return;
      const t = (Date.now() - startedAt.current) / 1000;
      elapsedRef.current = t;
      setElapsed(t);
    }, 250);
    return () => clearInterval(id);
  }, [recording]);

  const micOn = !!micPerm?.granted;

  /* ---------------- guide → camera: permissions ---------------- */
  const openCamera = async () => {
    tap();
    setPermMsg('');
    setStarting(true);
    try {
      let cam = camPerm;
      if (!cam?.granted) cam = await requestCam();
      if (!cam?.granted) {
        setPermMsg(
          cam?.canAskAgain === false
            ? 'Camera access is turned off for this app. Turn it on in your phone’s Settings to record the walkaround here.'
            : 'The app needs the camera to record the walkaround. Tap Start Recording again and choose Allow.',
        );
        return;
      }
      let mic = micPerm;
      if (!mic?.granted && mic?.canAskAgain !== false) mic = await requestMic();
      setReady(false);
      setStage('camera');
    } finally {
      setStarting(false);
    }
  };

  /* ---------------- recording ---------------- */
  const startRecording = async () => {
    const cam = camRef.current;
    if (!cam || !ready || recording) return;
    tap();
    setIntroOpen(false);
    setCamErr('');
    setPending(null);
    cancelled.current = false;
    progressSeen.current = false;
    elapsedRef.current = 0;
    setElapsed(0);
    startedAt.current = Date.now();
    setRecording(true);
    try {
      const res = await cam.recordAsync({ maxDuration: MAX_SECONDS });
      const seconds = elapsedRef.current || (Date.now() - startedAt.current) / 1000;
      setRecording(false);
      if (cancelled.current) return;
      if (!res?.uri) {
        setCamErr('The recording could not be saved. Try again.');
        return;
      }
      if (seconds >= MAX_SECONDS - 1) Alert.alert('3-minute limit reached', 'Recording stopped at 3:00. You can use this video or record again.');
      if (queuedTimes.current.length) await takeQueued(res.uri);
      setPending({ uri: res.uri, seconds });
      setStage('preview');
    } catch (e) {
      setRecording(false);
      queuedTimes.current = [];
      if (!cancelled.current) setCamErr((e as Error)?.message || 'The recording stopped unexpectedly. Try again.');
    }
  };
  const stopRecording = () => {
    tap();
    camRef.current?.stopRecording();
  };

  /* ---------------- Capture Photo (before and while recording) ---------------- */
  const addSnap = (x: CapturedPhoto) => {
    snapsRef.current = [...snapsRef.current, x];
    setSnaps(snapsRef.current);
  };
  const toast = (text: string) => {
    setSnapToast(text);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setSnapToast(''), 1600);
  };
  const shutterFlash = () => {
    flash.setValue(0.85);
    Animated.timing(flash, { toValue: 0, duration: 260, useNativeDriver: true }).start();
  };
  /** resolves at the next onCameraReady (after a camera mode change) */
  const waitReady = () =>
    new Promise<void>((resolve) => {
      const t = setTimeout(resolve, 2500);
      readyWaiter.current = () => {
        clearTimeout(t);
        resolve();
      };
    });
  const capturePhoto = async () => {
    const cam = camRef.current;
    if (!cam || !ready || capturing) return;
    if (snapsRef.current.length + queuedTimes.current.length >= MAX_SNAPS) {
      toast(`Up to ${MAX_SNAPS} photos`);
      return;
    }
    tap();
    shutterFlash();
    setIntroOpen(false);
    const t = recording ? elapsedRef.current : pending ? pending.seconds : 0;
    setCapturing(true);
    try {
      // the video keeps recording: takePictureAsync does not stop recordAsync
      const pic = await cam.takePictureAsync({ quality: 0.9, shutterSound: false });
      if (!pic?.uri) throw new Error('no picture');
      addSnap({ uri: pic.uri, width: pic.width, height: pic.height, t });
      toast(`+1 Photo Captured (${snapsRef.current.length + queuedTimes.current.length})`);
    } catch {
      if (recording) {
        // this phone can't take a picture while it records: the still is taken from the video at this moment instead
        queuedTimes.current = [...queuedTimes.current, t];
        toast(`+1 Photo — taken from the video at ${fmtSec(t)}`);
      } else {
        // video mode can't take pictures on this phone: switch to photo mode for a moment, then back
        try {
          setReady(false);
          setCamMode('picture');
          await waitReady();
          const pic = await camRef.current?.takePictureAsync({ quality: 0.9, shutterSound: false });
          if (pic?.uri) {
            addSnap({ uri: pic.uri, width: pic.width, height: pic.height, t });
            toast(`+1 Photo Captured (${snapsRef.current.length})`);
          } else toast('The photo could not be taken. Try again.');
        } catch {
          toast('The photo could not be taken. Try again.');
        } finally {
          setReady(false);
          setCamMode('video');
          await waitReady();
        }
      }
    } finally {
      setCapturing(false);
    }
  };
  /** photos queued while recording: taken from the finished video, at the moments the button was tapped */
  const takeQueued = async (videoUri: string) => {
    const times = queuedTimes.current;
    queuedTimes.current = [];
    for (const t of times) {
      try {
        const th = await VideoThumbnails.getThumbnailAsync(videoUri, { time: Math.max(0, Math.round(t * 1000)), quality: 1 });
        addSnap({ uri: th.uri, width: th.width, height: th.height, t, fromVideo: true });
      } catch {
        /* that moment could not be read: the video still has it */
      }
    }
  };

  const close = useCallback(() => {
    const leave = () => {
      cancelled.current = true;
      try {
        camRef.current?.stopRecording();
      } catch {
        /* not recording */
      }
      void lockPortrait();
      onClose();
    };
    if (recording || pending || snapsRef.current.length) {
      const n = snapsRef.current.length;
      Alert.alert(recording ? 'Stop and discard this recording?' : pending ? 'Discard this video?' : `Discard ${n} photo${n > 1 ? 's' : ''}?`, n && (recording || pending) ? `The ${n} photo${n > 1 ? 's' : ''} you captured will be discarded too.` : undefined, [
        { text: 'Keep', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: leave },
      ]);
      return;
    }
    leave();
  }, [recording, pending, onClose]);

  const useVideo = () => {
    if (!pending) return;
    tap();
    const v: RecordedVideo = {
      uri: pending.uri,
      durationMs: Math.round(pending.seconds * 1000),
      fileName: `walkaround-${new Date().toISOString().replace(/[:.]/g, '-')}.${mimeOf(pending.uri) === 'video/quicktime' ? 'mov' : 'mp4'}`,
      mimeType: mimeOf(pending.uri),
    };
    void lockPortrait();
    onClose();
    onDone({ video: v, capturedPhotos: snapsRef.current });
  };
  /** "Done · Use Photos": only photos were taken (no video) */
  const usePhotos = () => {
    if (!snapsRef.current.length) return;
    tap();
    void lockPortrait();
    onClose();
    onDone({ video: null, capturedPhotos: snapsRef.current });
  };

  const useSystemCamera = () => {
    void lockPortrait();
    onClose();
    setTimeout(() => onUseSystemCamera?.(), 300);
  };

  const portraitScreen = height > width;
  const { ring, label } = ringOf(elapsed);

  return (
    <Modal visible={open} animationType="slide" presentationStyle="fullScreen" supportedOrientations={['portrait', 'landscape-left', 'landscape-right']} statusBarTranslucent onRequestClose={close}>
      {stage === 'guide' ? (
        /* ---------------- 1. the pre-recording guide (web "Before You Record") ---------------- */
        <View style={[st.guideBg, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 }]}>
          <View style={st.guideCard}>
            <View style={st.guideHead}>
              <View style={{ flex: 1 }}>
                <Text style={st.eyebrow}>Before You Record</Text>
                <Text style={st.guideTitle}>Walkaround video</Text>
                <Text style={st.guideNote}>
                  When standing in front of the vehicle and facing it:{'\n'}Your left = Vehicle’s right.{'\n'}Your right = Vehicle’s left.
                </Text>
              </View>
              <Pressable onPress={close} hitSlop={10} style={st.closeBtn} accessibilityRole="button" accessibilityLabel="Close video guide">
                <X size={18} color="#475569" />
              </Pressable>
            </View>
            <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 10, paddingBottom: 4 }}>
              {GUIDE_STEPS.map((g, i) => (
                <View key={g.title} style={st.step}>
                  <View style={st.stepIcon}>
                    <Text style={{ fontSize: 17 }}>{g.icon}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={st.stepTitle}>
                      {i + 1}. {g.title}
                    </Text>
                    <Text style={st.stepText}>{g.text}</Text>
                  </View>
                </View>
              ))}
            </ScrollView>
            {permMsg ? (
              <View style={st.permBox} accessibilityRole="alert">
                <Text style={st.permText}>{permMsg}</Text>
                {camPerm && !camPerm.granted && camPerm.canAskAgain === false ? (
                  <Pressable onPress={() => void Linking.openSettings()} style={st.permBtn} accessibilityRole="button">
                    <Text style={st.permBtnText}>Open Settings</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            <Pressable onPress={() => void openCamera()} disabled={starting} style={({ pressed }) => [st.recBig, (pressed || starting) && { backgroundColor: '#B91C1C' }]} accessibilityRole="button">
              {starting ? <ActivityIndicator color="#FFFFFF" /> : null}
              <Text style={st.recBigText}>{starting ? 'Opening the camera…' : '● Start Recording'}</Text>
            </Pressable>
            <Text style={st.turnHint}>📱↻ The camera opens in landscape — turn your phone sideways.</Text>
            {onUseSystemCamera ? (
              <Pressable onPress={useSystemCamera} style={st.altBtn} accessibilityRole="button">
                <Text style={st.altBtnText}>Use Phone Camera App instead</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : stage === 'preview' && pending ? (
        /* ---------------- 3. preview ---------------- */
        <Preview
          uri={pending.uri}
          seconds={pending.seconds}
          onRetake={() => {
            tap();
            setPending(null);
            setElapsed(0);
            setReady(false);
            setStage('camera');
          }}
          snaps={snaps.length}
          onUse={useVideo}
        />
      ) : (
        /* ---------------- 2. the camera ---------------- */
        <View style={st.black}>
          <KeepAwake />
          <CameraView
            ref={camRef}
            style={StyleSheet.absoluteFill}
            mode={camMode}
            facing={facing}
            enableTorch={torch && facing === 'back'}
            videoQuality="1080p"
            mute={!micOn}
            responsiveOrientationWhenOrientationLocked
            onCameraReady={() => {
              setReady(true);
              readyWaiter.current?.();
              readyWaiter.current = null;
            }}
            onMountError={(e) => setCamErr(e.message || 'The camera could not start.')}
            onRecordingProgress={(p) => {
              progressSeen.current = true;
              elapsedRef.current = p.duration;
              setElapsed(p.duration);
            }}
          />

          {/* top: ✕ Cancel · status pill · angle strip */}
          <View style={[st.topBar, { paddingTop: insets.top + 8, paddingLeft: insets.left + 14, paddingRight: insets.right + 14 }]} pointerEvents="box-none">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Pressable onPress={close} style={st.cancel} accessibilityRole="button">
                <Text style={st.cancelText}>✕ Cancel</Text>
              </Pressable>
              <View style={[st.pill, recording && { backgroundColor: 'rgba(220,38,38,0.92)' }]}>
                <View style={[st.dot, recording && { backgroundColor: '#FFFFFF' }]} />
                <Text style={st.pillText}>{recording ? `REC ${fmtSec(elapsed)}` : 'LANDSCAPE READY (16:9)'}</Text>
              </View>
              {!micOn ? (
                <View style={[st.pill, { backgroundColor: 'rgba(180,83,9,0.9)' }]}>
                  <MicOff size={13} color="#FFFFFF" />
                  <Text style={st.pillText}>NO SOUND</Text>
                </View>
              ) : null}
            </View>
            <Text style={st.strip} numberOfLines={2}>
              {ANGLE_STRIP}
            </Text>
          </View>

          {/* the 2-round progress ring (top right) */}
          <View style={{ position: 'absolute', top: insets.top + 64, right: insets.right + 14, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Pressable onPress={() => setIntroOpen(true)} hitSlop={8} style={st.help} accessibilityRole="button" accessibilityLabel="How to film the walkaround">
              <CircleHelp size={20} color="#FFFFFF" />
            </Pressable>
            <ProgressRing value={ring} label={label} />
          </View>

          {/* rotate warning: only if the screen did not turn */}
          {portraitScreen ? (
            <View style={st.rotate} pointerEvents="none">
              <Text style={st.rotateText}>📱↻ Rotate your phone horizontally (Landscape) for full-car framing</Text>
            </View>
          ) : null}

          {/* errors / no microphone */}
          {camErr ? (
            <View style={st.errBox}>
              <Text style={st.errText}>{camErr}</Text>
              {onUseSystemCamera ? (
                <Pressable onPress={useSystemCamera} style={[st.permBtn, { marginTop: 8 }]}>
                  <Text style={st.permBtnText}>Use Phone Camera App instead</Text>
                </Pressable>
              ) : null}
            </View>
          ) : !micOn && !recording && !introOpen ? (
            <View style={[st.errBox, { backgroundColor: 'rgba(254,243,199,0.96)', borderColor: '#F59E0B' }]}>
              <Text style={[st.errText, { color: '#78350F' }]}>Sound is off — allow the microphone in Settings so the AI can hear what you say about the vehicle.</Text>
              <Pressable onPress={() => void Linking.openSettings()} style={[st.permBtn, { marginTop: 8, backgroundColor: '#B45309' }]}>
                <Text style={st.permBtnText}>Open Settings</Text>
              </Pressable>
            </View>
          ) : null}

          {/* "Film in 2 rounds" (web intro card, shown before the first recording) */}
          {introOpen && !recording ? (
            <View style={[st.introWrap, { top: insets.top + 64, bottom: insets.bottom + 72, paddingLeft: insets.left + 16, paddingRight: insets.right + 124 }]} pointerEvents="box-none">
              <View style={[st.intro, !portraitScreen && { maxWidth: 640 }]}>
                <Text style={st.introTitle}>Film in 2 rounds</Text>
                <View style={!portraitScreen ? { flexDirection: 'row', gap: 14 } : { gap: 8 }}>
                  <View style={[st.introRow, !portraitScreen && { flex: 1 }]}>
                    <View style={[st.introNum, { backgroundColor: '#F8FAFC' }]}>
                      <Text style={st.introNumText}>1</Text>
                    </View>
                    <Text style={st.introText}>
                      <Text style={{ fontWeight: '800' }}>Round 1 · 0% → 50% — Exterior 360°{'\n'}</Text>
                      Walk a full circle around the car at a normal distance, keeping the whole car in the frame.
                    </Text>
                  </View>
                  <View style={[st.introRow, !portraitScreen && { flex: 1 }]}>
                    <View style={[st.introNum, { backgroundColor: '#38BDF8' }]}>
                      <Text style={st.introNumText}>2</Text>
                    </View>
                    <Text style={st.introText}>
                      <Text style={{ fontWeight: '800' }}>Round 2 · 50% → 100% — Interior & details{'\n'}</Text>
                      Step in and open the doors, hood and trunk / bed: film the dashboard, seats, trunk / bed and engine bay up close.
                    </Text>
                  </View>
                </View>
                <Pressable onPress={() => setIntroOpen(false)} style={st.gotIt} accessibilityRole="button">
                  <Text style={st.gotItText}>Got it</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {/* shutter flash for Capture Photo */}
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#FFFFFF', opacity: flash }]} />
          {snapToast ? (
            <View pointerEvents="none" style={[st.snapToast, { top: insets.top + 122 }]}>
              <Text style={st.snapToastText}>{snapToast}</Text>
            </View>
          ) : null}

          {/* bottom left: light · switch camera · Done (photos only) */}
          <View style={[st.leftBar, { bottom: insets.bottom + 14, left: insets.left + 18 }]} pointerEvents="box-none">
            <Pressable
              onPress={() => {
                tap();
                setTorch((t) => !t);
              }}
              disabled={facing === 'front'}
              style={[st.round, facing === 'front' && { opacity: 0.35 }, torch && { backgroundColor: '#FACC15' }]}
              accessibilityRole="button"
              accessibilityLabel={torch ? 'Turn the light off' : 'Turn the light on'}
            >
              {torch ? <Zap size={22} color="#0F172A" /> : <ZapOff size={22} color="#FFFFFF" />}
            </Pressable>
            <Pressable
              onPress={() => {
                tap();
                setReady(false);
                setTorch(false);
                setFacing((f) => (f === 'back' ? 'front' : 'back'));
              }}
              disabled={recording || capturing}
              style={[st.round, (recording || capturing) && { opacity: 0.35 }]}
              accessibilityRole="button"
              accessibilityLabel="Switch camera"
            >
              <SwitchCamera size={22} color="#FFFFFF" />
            </Pressable>
            {snaps.length && !recording ? (
              <Pressable onPress={usePhotos} style={({ pressed }) => [st.doneBtn, pressed && { opacity: 0.85 }]} accessibilityRole="button">
                <Check size={18} color="#FFFFFF" />
                <Text style={st.doneText}>Done · Use Photos ({snaps.length})</Text>
              </Pressable>
            ) : null}
          </View>

          {/* right rail, under the right thumb in landscape: Record / Stop, then Capture Photo */}
          <View style={[st.rail, { bottom: insets.bottom + 10, right: insets.right + 4 }]} pointerEvents="box-none">
            <Pressable
              onPress={recording ? stopRecording : () => void startRecording()}
              disabled={!ready || capturing}
              style={[st.shutter, (!ready || capturing) && !recording && { opacity: 0.5 }]}
              accessibilityRole="button"
              accessibilityLabel={recording ? 'Stop recording' : 'Start recording'}
            >
              {recording ? <View style={st.stopSquare} /> : <View style={st.recDot} />}
            </Pressable>
            <Text style={st.railLabel} numberOfLines={1}>
              {!ready && !capturing ? 'Opening…' : recording ? `Stop · ${fmtSec(elapsed)}` : 'Record'}
            </Text>

            <View style={st.snapRow}>
              {snaps.length ? (
                <View style={st.lastSnap}>
                  <Image source={{ uri: snaps[snaps.length - 1].uri }} style={{ width: '100%', height: '100%' }} />
                </View>
              ) : null}
              <Pressable
                onPress={() => void capturePhoto()}
                disabled={!ready || capturing}
                style={({ pressed }) => [st.snapBtn, (!ready || capturing) && { opacity: 0.6 }, pressed && { transform: [{ scale: 0.94 }] }]}
                accessibilityRole="button"
                accessibilityLabel={recording ? 'Capture photo (the video keeps recording)' : 'Capture photo'}
              >
                {capturing ? <ActivityIndicator color="#0F172A" /> : <Camera size={26} color="#0F172A" />}
                {snaps.length ? (
                  <View style={st.snapBadge}>
                    <Text style={st.snapBadgeText}>{snaps.length}</Text>
                  </View>
                ) : null}
              </Pressable>
            </View>
            <Text style={st.railLabel} numberOfLines={1}>
              {snaps.length ? `Photos (${snaps.length})` : 'Capture Photo'}
            </Text>
          </View>
        </View>
      )}
    </Modal>
  );
}

const st = StyleSheet.create({
  black: { flex: 1, backgroundColor: '#000000' },
  rail: { position: 'absolute', width: 112, alignItems: 'center', gap: 4 },
  railLabel: { color: '#FFFFFF', fontSize: 12, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 3, marginBottom: 6 },
  snapRow: { flexDirection: 'row', alignItems: 'center' },
  snapBtn: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#FFFFFF', borderWidth: 3, borderColor: 'rgba(255,255,255,0.55)', alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 4 },
  snapBadge: { position: 'absolute', top: -4, right: -4, minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 5, backgroundColor: '#2563EB', borderWidth: 2, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  snapBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  lastSnap: { position: 'absolute', right: 70, width: 40, height: 40, borderRadius: 8, overflow: 'hidden', borderWidth: 2, borderColor: '#FFFFFF', backgroundColor: '#1E293B' },
  snapToast: { position: 'absolute', alignSelf: 'center', backgroundColor: 'rgba(15,23,42,0.85)', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  snapToastText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  leftBar: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 12 },
  doneBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 48, paddingHorizontal: 16, borderRadius: 24, backgroundColor: '#16A34A' },
  doneText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  // guide
  guideBg: { flex: 1, backgroundColor: 'rgba(15,23,42,0.96)', paddingHorizontal: 14, justifyContent: 'center' },
  guideCard: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 18, maxHeight: '100%', gap: 12 },
  guideHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  eyebrow: {
    alignSelf: 'flex-start',
    fontSize: 11,
    fontWeight: '800',
    color: '#B91C1C',
    backgroundColor: '#FEE2E2',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    overflow: 'hidden',
  },
  guideTitle: { fontSize: 20, fontWeight: '800', color: '#0F172A', marginTop: 8 },
  guideNote: { fontSize: 13, color: '#475569', marginTop: 6, lineHeight: 19 },
  closeBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  step: { flexDirection: 'row', gap: 12, backgroundColor: '#F8FAFC', borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0', padding: 12 },
  stepIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E8F0', alignItems: 'center', justifyContent: 'center' },
  stepTitle: { fontSize: 14, fontWeight: '800', color: '#0F172A' },
  stepText: { fontSize: 13, color: '#475569', marginTop: 3, lineHeight: 19 },
  permBox: { backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FECACA', borderRadius: 12, padding: 12, gap: 8 },
  permText: { fontSize: 13, color: '#991B1B', lineHeight: 19 },
  permBtn: { alignSelf: 'flex-start', backgroundColor: '#B91C1C', borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8 },
  permBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  recBig: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 50, borderRadius: 10, backgroundColor: '#DC2626' },
  recBigText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  turnHint: { fontSize: 12, color: '#64748B', textAlign: 'center' },
  altBtn: { minHeight: 44, borderRadius: 10, borderWidth: 1, borderColor: '#CBD5E1', alignItems: 'center', justifyContent: 'center' },
  altBtnText: { fontSize: 14, fontWeight: '600', color: '#334155' },
  // camera overlays
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, paddingBottom: 18, gap: 8, backgroundColor: 'rgba(2,6,23,0.45)' },
  cancel: { backgroundColor: 'rgba(15,23,42,0.7)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  cancelText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(15,23,42,0.7)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#22C55E' },
  pillText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800', letterSpacing: 0.4 },
  strip: { color: '#E2E8F0', fontSize: 12, fontWeight: '600', lineHeight: 17, marginRight: 230 },
  ringWrap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  ringLabel: { backgroundColor: 'rgba(15,23,42,0.6)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, maxWidth: 210 },
  ringLabelText: { color: '#E2E8F0', fontSize: 11.5, fontWeight: '600' },
  ringPct: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  help: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(15,23,42,0.6)', alignItems: 'center', justifyContent: 'center' },
  rotate: { position: 'absolute', left: 16, right: 16, top: '42%', alignItems: 'center' },
  rotateText: {
    backgroundColor: 'rgba(245,158,11,0.95)',
    color: '#1C1917',
    fontSize: 14,
    fontWeight: '800',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    overflow: 'hidden',
    textAlign: 'center',
  },
  errBox: { position: 'absolute', left: 16, bottom: 80, maxWidth: 420, backgroundColor: 'rgba(254,226,226,0.96)', borderWidth: 1, borderColor: '#FCA5A5', borderRadius: 12, padding: 12 },
  errText: { color: '#7F1D1D', fontSize: 13, fontWeight: '600', lineHeight: 18 },
  introWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  intro: { width: '100%', maxWidth: 460, backgroundColor: 'rgba(15,23,42,0.92)', borderRadius: 14, paddingHorizontal: 16, paddingVertical: 12, gap: 8 },
  introTitle: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  introRow: { flexDirection: 'row', gap: 10 },
  introNum: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  introNumText: { color: '#0F172A', fontSize: 12, fontWeight: '800' },
  introText: { flex: 1, color: '#E2E8F0', fontSize: 12.5, lineHeight: 18 },
  gotIt: { marginTop: 4, backgroundColor: '#F8FAFC', borderRadius: 10, alignItems: 'center', paddingVertical: 9 },
  gotItText: { color: '#0F172A', fontSize: 14, fontWeight: '800' },
  round: { width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(15,23,42,0.65)', alignItems: 'center', justifyContent: 'center' },
  shutter: { width: 68, height: 68, borderRadius: 34, borderWidth: 5, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  recDot: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#DC2626' },
  stopSquare: { width: 28, height: 28, borderRadius: 6, backgroundColor: '#DC2626' },
  // preview
  previewBar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 14, gap: 10, alignItems: 'center', backgroundColor: 'rgba(2,6,23,0.55)' },
  short: { color: '#FDE68A', fontSize: 13, fontWeight: '600', textAlign: 'center' },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48, minWidth: 170, borderRadius: 12, paddingHorizontal: 18 },
  btnGhost: { backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)' },
  btnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
});
