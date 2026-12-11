import React from 'react';
import { AddVehicleScreen } from '../../src/screens/AddVehicle';

/**
 * Add Manually — the web portal's /dealer/inventory/new (= /dealer/inventory/ai?mode=manual): VIN + Decode VIN, photos
 * (not read by AI) and the full form, open right away. Same form, Default processing fee, Vehicle type list and
 * dealership description as Add with AI.
 */
export default function AddManually() {
  return <AddVehicleScreen manual />;
}
