import React from 'react';
import { Tabs } from 'expo-router';
import { AppHeader } from '../../src/components/DealerShell';
import { C } from '../../src/lib/theme';

/**
 * The main pages. Like the web Dealer Portal on a phone there is no bottom tab bar: every page has the white top
 * bar (☰ · dealership name · +) and the slide-out sidebar (src/components/DealerShell.tsx) moves between them.
 * (Tabs is kept as the navigator so each page keeps its place and scroll position when you come back to it.)
 */
export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        header: () => <AppHeader />,
        tabBarStyle: { display: 'none' },
        sceneStyle: { backgroundColor: C.bg },
        animation: 'fade',
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="inventory" options={{ title: 'Inventory' }} />
      <Tabs.Screen name="leads" options={{ title: 'Leads & Inquiries' }} />
      <Tabs.Screen name="cargurus" options={{ title: 'CarGurus' }} />
      <Tabs.Screen name="facebook" options={{ title: 'Facebook Marketplace' }} />
      <Tabs.Screen name="settings" options={{ title: 'Business Details' }} />
      <Tabs.Screen name="account" options={{ title: 'Account & Settings' }} />
    </Tabs>
  );
}
