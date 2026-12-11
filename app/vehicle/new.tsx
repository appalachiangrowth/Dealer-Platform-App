import React from 'react';
import { Redirect } from 'expo-router';

/**
 * Old "Add Manually" screen. Adding by hand is part of the one Add Vehicle screen now (Decode VIN + the full form,
 * like the web portal's /dealer/inventory/new → /dealer/inventory/ai): links to this address open it.
 */
export default function NewVehicle() {
  return <Redirect href="/vehicle/ai" />;
}
