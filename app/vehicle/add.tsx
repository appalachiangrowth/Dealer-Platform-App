import React from 'react';
import { Text } from 'react-native';
import { AddVehicleOptions, useGo } from '../../src/components/DealerShell';
import { PageHeader, Screen } from '../../src/components/ui';

/** "Add a vehicle" as a page (old links): the same two choices as the sheet — Add with AI or Add Manually. */
export default function AddVehicle() {
  const go = useGo();
  return (
    <Screen>
      <PageHeader title="Add a vehicle" desc="Choose how you want to start." />
      <AddVehicleOptions onPick={(path) => go(path)} />
      <Text style={{ fontSize: 12, color: '#64748B', marginTop: 14, lineHeight: 18 }}>You can switch between the two at the top of the next screen.</Text>
    </Screen>
  );
}
