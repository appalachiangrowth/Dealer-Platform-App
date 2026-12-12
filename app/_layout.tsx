import React, { useEffect, useState } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as ScreenOrientation from 'expo-screen-orientation';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SessionProvider, useSession } from '../src/lib/session';
import { ApiError } from '../src/lib/api';
import { C } from '../src/lib/theme';
import { ShellProvider, StackHeader } from '../src/components/DealerShell';

/** Sends the user to Login when there is no session (first launch, logout, expired token → 401) and back in after login. */
function AuthGate() {
  const { ready, me, dealership } = useSession();
  const segments = useSegments() as string[];
  const router = useRouter();
  const authed = !!me && !!dealership;
  const first = segments[0];

  useEffect(() => {
    if (!ready) return;
    const onLogin = first === 'login';
    if (!authed && !onLogin) router.replace('/login');
    else if (authed && (onLogin || first === undefined)) router.replace('/(tabs)');
  }, [ready, authed, first, router]);

  return null;
}

/**
 * The app is portrait; only the walkaround recorder turns the screen to landscape (app.json allows both, and
 * src/components/WalkaroundRecorder.tsx locks landscape while it films, then portrait again).
 */
void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => undefined);

export default function RootLayout() {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            // never retry a "please log in" / "not allowed" / validation answer
            retry: (count, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 2,
          },
          mutations: { retry: false },
        },
      }),
  );

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={client}>
        <SessionProvider>
          <ShellProvider>
            <StatusBar style="dark" />
            <AuthGate />
            <Stack
              screenOptions={{
                // the web portal's white top bar (‹ Back · title · ☰ menu) on every page opened on top
                header: ({ options, route }) => <StackHeader title={typeof options.title === 'string' ? options.title : route.name} />,
                contentStyle: { backgroundColor: C.bg },
              }}
            >
              <Stack.Screen name="index" options={{ headerShown: false }} />
              <Stack.Screen name="login" options={{ headerShown: false }} />
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              {/* one "Add Vehicle" screen (like /dealer/inventory/ai): add / new only forward to it */}
              <Stack.Screen name="vehicle/ai" options={{ title: 'Add with AI' }} />
              <Stack.Screen name="vehicle/add" options={{ title: 'Add a vehicle' }} />
              <Stack.Screen name="vehicle/new" options={{ title: 'Add Manually' }} />
              <Stack.Screen name="design" options={{ title: 'Themes & Designs' }} />
              <Stack.Screen name="design/pages" options={{ title: 'Add Pages' }} />
              <Stack.Screen name="design/custom" options={{ title: 'Custom Design / Theme' }} />
              <Stack.Screen name="vehicle/[id]" options={{ title: 'Vehicle' }} />
              <Stack.Screen name="vehicle/edit/[id]" options={{ title: 'Edit Vehicle' }} />
              <Stack.Screen name="lead/[id]" options={{ title: 'Inquiry' }} />
              <Stack.Screen name="deals/index" options={{ title: 'Deals & Bill of Sale' }} />
              <Stack.Screen name="deals/new" options={{ title: 'New Deal' }} />
              <Stack.Screen name="deals/[id]" options={{ title: 'Deal' }} />
            </Stack>
          </ShellProvider>
        </SessionProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
