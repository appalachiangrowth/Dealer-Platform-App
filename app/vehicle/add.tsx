import React from 'react';
import { Redirect } from 'expo-router';

/**
 * Old "Add a vehicle" chooser (Add Manually / Add with AI / Add with Video). There is now ONE Add Vehicle screen,
 * like the web portal's /dealer/inventory/ai: links and bookmarks to this address open it.
 */
export default function AddVehicle() {
  return <Redirect href="/vehicle/ai" />;
}
