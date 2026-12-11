import React from 'react';
import { Tabs } from 'expo-router';
import { Building2, Car, Facebook, Home, Mail } from 'lucide-react-native';
import { C } from '../../src/lib/theme';

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: C.navy },
        headerTintColor: '#FFFFFF',
        headerTitleStyle: { fontWeight: '700' },
        tabBarActiveTintColor: C.primary,
        tabBarInactiveTintColor: C.muted,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: ({ color, size }) => <Home color={color} size={size} /> }} />
      <Tabs.Screen name="inventory" options={{ title: 'Inventory', tabBarIcon: ({ color, size }) => <Car color={color} size={size} /> }} />
      <Tabs.Screen name="leads" options={{ title: 'Leads', tabBarIcon: ({ color, size }) => <Mail color={color} size={size} /> }} />
      {/* CarGurus: opened from Home (like the portal's Marketing menu); kept out of the tab bar so it stays at 5 tabs */}
      <Tabs.Screen name="cargurus" options={{ title: 'CarGurus', href: null }} />
      <Tabs.Screen name="facebook" options={{ title: 'Facebook', tabBarIcon: ({ color, size }) => <Facebook color={color} size={size} /> }} />
      <Tabs.Screen name="settings" options={{ title: 'Business', tabBarIcon: ({ color, size }) => <Building2 color={color} size={size} /> }} />
    </Tabs>
  );
}
