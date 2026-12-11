import React, { useState } from 'react';
import { Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../src/lib/api';
import { useSession } from '../../src/lib/session';
import { EMPTY_DRAFT, toBody, type VehicleDraft } from '../../src/lib/vehicle';
import type { Vehicle } from '../../src/lib/types';
import { VehicleForm } from '../../src/components/VehicleForm';
import { notify } from '../../src/components/ui';

/**
 * "Add Manually" (the portal's /dealer/inventory/ai?mode=manual): type or paste the VIN, Decode VIN fills in the
 * details, then price, mileage, stock number, colors and photos. Saved with POST /dealer/vehicles.
 */
export default function NewVehicle() {
  const router = useRouter();
  const qc = useQueryClient();
  const { me } = useSession();
  const [err, setErr] = useState('');

  const save = useMutation({
    mutationFn: (d: VehicleDraft) => api<Vehicle>('/dealer/vehicles', { method: 'POST', body: toBody(d, '', true) }),
    onSuccess: (v) => {
      notify(true);
      setErr('');
      void qc.invalidateQueries({ queryKey: ['vehicles'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
      void qc.invalidateQueries({ queryKey: ['cg-monitor'] });
      router.replace({ pathname: '/vehicle/[id]', params: { id: v.id } });
    },
    onError: (e) => {
      notify(false);
      setErr((e as Error).message);
      Alert.alert('Could not save the vehicle', (e as Error).message);
    },
  });

  return (
    <VehicleForm
      initial={{ ...EMPTY_DRAFT, year: String(new Date().getFullYear() - 3), bodyStyle: 'Sedan', drivetrain: 'Front-Wheel Drive', fuelType: 'Gasoline' }}
      submitLabel="Save Vehicle"
      saving={save.isPending}
      facebookOn={me?.tenant?.features?.facebook !== false}
      serverError={err}
      onSubmit={(d) => save.mutate(d)}
    />
  );
}
