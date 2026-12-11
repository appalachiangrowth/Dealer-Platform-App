import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Sparkles, Video } from 'lucide-react-native';
import { api } from '../../src/lib/api';
import { useSession } from '../../src/lib/session';
import type { AiStatus } from '../../src/lib/ai';
import { C, R } from '../../src/lib/theme';
import { Notice, Screen, tap } from '../../src/components/ui';

/**
 * "Add a vehicle": Add with AI (Photos & VIN) or Add with Video (Walkaround Video) — like the web portal's
 * AddVehicleChooser. There is no manual entry: the full form opens on the next screen as soon as the VIN is decoded.
 */
export default function AddVehicle() {
  const router = useRouter();
  const { me } = useSession();
  // GET /dealer/ai/status → { hasKey, video, … }
  const status = useQuery({ queryKey: ['ai-status'], queryFn: () => api<AiStatus>('/dealer/ai/status'), staleTime: 5 * 60_000, retry: false });
  const featureOff = me?.tenant?.features?.ai === false;
  const aiOff = featureOff || status.data?.hasKey === false;
  const videoOff = aiOff || status.data?.video === false;

  const Option = ({ title, text, icon, onPress, disabled, tint, badge }: { title: string; text: string; icon: React.ReactNode; onPress: () => void; disabled?: boolean; tint: [string, string, string]; badge?: string }) => (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [st.opt, { borderColor: tint[1], backgroundColor: tint[2] }, disabled && { opacity: 0.5 }, pressed && { opacity: 0.85 }]}
    >
      <View style={[st.icon, { backgroundColor: tint[0] }]}>{icon}</View>
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={st.title}>{title}</Text>
          {badge ? (
            <View style={st.badge}>
              <Text style={st.badgeText}>{badge}</Text>
            </View>
          ) : null}
        </View>
        <Text style={st.text}>{text}</Text>
      </View>
      <ChevronRight size={20} color={C.faint} />
    </Pressable>
  );

  return (
    <Screen>
      <Text style={st.h}>Add a vehicle</Text>
      <Text style={st.sub}>Choose how you want to start. The full form opens as soon as the VIN is decoded.</Text>
      <Option
        title="Add with AI"
        text="Type or paste the VIN and add your photos. The VIN fills in the details, AI reads the photos for colors, mileage and features."
        icon={<Sparkles size={24} color="#FFFFFF" />}
        tint={['#2563EB', '#BFDBFE', '#F5F9FF']}
        onPress={() => router.replace({ pathname: '/vehicle/ai', params: { mode: 'photos' } })}
      />
      <Option
        badge="Fastest"
        title="Add with Video"
        text="Record or choose one walkaround video. AI extracts the VIN, the best photos and the mileage."
        icon={<Video size={24} color="#FFFFFF" />}
        tint={['#7C3AED', '#C4B5FD', '#F7F5FF']}
        onPress={() => router.replace({ pathname: '/vehicle/ai', params: { mode: 'video' } })}
        disabled={videoOff}
      />
      {aiOff ? (
        <Notice tone="warn">
          {featureOff
            ? 'AI is not switched on for your dealership. You can still use Add with AI: the VIN lookup works and you fill in the rest.'
            : 'AI is not set up on the server yet (no AI key in the backend .env). You can still use Add with AI: the VIN lookup works and you fill in the rest.'}
        </Notice>
      ) : videoOff ? (
        <Notice tone="info">Add with Video needs Gemini, OpenRouter or Qwen as the AI on the server.</Notice>
      ) : null}
    </Screen>
  );
}

const st = StyleSheet.create({
  h: { fontSize: 20, fontWeight: '800', color: C.ink },
  sub: { fontSize: 13, color: C.muted, marginTop: 4, marginBottom: 16, lineHeight: 19 },
  opt: { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: R.lg, borderWidth: 2, padding: 16, marginBottom: 14 },
  icon: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 17, fontWeight: '800', color: C.ink },
  text: { fontSize: 13, color: '#475569', marginTop: 3, lineHeight: 19 },
  badge: { backgroundColor: '#EDE9FE', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  badgeText: { fontSize: 11, fontWeight: '800', color: '#5B3FD6' },
});
