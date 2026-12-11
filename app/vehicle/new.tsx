import React from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';

/**
 * "Add Manually" is gone (like the web portal's /dealer/inventory/new): a vehicle is added with AI (Photos & VIN) or
 * with a walkaround video, and the full form opens there as soon as the VIN is decoded. Old links land on that screen.
 */
export default function NewVehicle() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  return <Redirect href={{ pathname: '/vehicle/ai', params: { mode: mode === 'video' ? 'video' : 'photos' } }} />;
}
