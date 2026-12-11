import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, StyleSheet, Switch, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useMutation } from '@tanstack/react-query';
import { ClipboardPaste, ScanLine } from 'lucide-react-native';
import { api } from '../lib/api';
import { C } from '../lib/theme';
import { BODY_STYLES, CERTIFIED, COLORS, CONDITIONS, DRIVETRAINS, FUEL_TYPES, MAXLEN, TRANSMISSIONS, VEHICLE_TYPES } from '../lib/options';
import { STATUSES, STATUS_LABEL } from '../lib/format';
import { applyVin, cargurusMissing, cleanVin, validate, VIN_RE, type FieldErrors, type VehicleDraft } from '../lib/vehicle';
import type { VehicleStatus, VinDecode } from '../lib/types';
import { Button, Card, Cell, Chip, Field, Grid, Input, Notice, Screen, SectionTitle, Select, notify } from './ui';
import { DecodedCard, type DecodedItem } from './DecodedCard';
import { PhotoManager } from './PhotoManager';

/** labels of the fields the VIN decoder can fill in (for the "X fields decoded" card) */
const VIN_LABEL: Partial<Record<keyof VehicleDraft, string>> = {
  year: 'Year', make: 'Make', model: 'Model', trim: 'Trim', vehicleType: 'Vehicle type', bodyStyle: 'Body style', transmission: 'Transmission',
  fuelType: 'Fuel type', engine: 'Engine', horsepower: 'Horsepower', doors: 'Doors', drivetrain: 'Drivetrain',
};
/** the form fields counted for "X fields still empty" */
const FORM_FIELDS: (keyof VehicleDraft)[] = [
  'vin', 'year', 'make', 'model', 'trim', 'vehicleType', 'bodyStyle', 'stockNumber', 'mileage', 'transmission', 'fuelType', 'engine', 'horsepower', 'doors',
  'exteriorColor', 'interiorColor', 'price', 'drivetrain', 'condition', 'certified', 'features', 'description',
];

/**
 * Edit Vehicle form. Fields sit 2 per row (Year | Make, Model | Trim, …); VIN, photos, features, description and the
 * buttons span the whole row. Decoding the VIN shows the "X fields decoded" card (field names only, no title line).
 */
export function VehicleForm({ initial, submitLabel, saving, onSubmit }: {
  initial: VehicleDraft; submitLabel: string; saving: boolean; onSubmit: (d: VehicleDraft) => void;
}) {
  const [d, setD] = useState<VehicleDraft>(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [uploading, setUploading] = useState(false);
  /** fields the last VIN decode filled in (dropped from the list once the dealer changes them) */
  const [vinSet, setVinSet] = useState<(keyof VehicleDraft)[] | null>(null);
  const [vinWarn, setVinWarn] = useState('');
  const isVin = (k: keyof VehicleDraft) => !!vinSet?.includes(k);

  const set = <K extends keyof VehicleDraft>(k: K, v: VehicleDraft[K]) => {
    setD((cur) => ({ ...cur, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
    // changed by hand: no longer "from the VIN record"
    if (vinSet?.includes(k)) setVinSet((cur) => (cur ? cur.filter((x) => x !== k) : cur));
  };
  const vinTag = (k: keyof VehicleDraft) =>
    isVin(k) ? (
      <View style={st.vinTag}>
        <Text style={st.vinTagText}>VIN</Text>
      </View>
    ) : undefined;

  // POST /dealer/ai/decode-vin { vin } → { fields, warnings, checkDigitOk }
  const decode = useMutation({
    mutationFn: (vin: string) => api<VinDecode>('/dealer/ai/decode-vin', { body: { vin }, timeout: 45_000 }),
    onSuccess: (r) => {
      const got = (r.fields || {}) as Record<string, string | undefined>;
      // the fields the official VIN record has a value for (applyVin only overwrites with non-empty answers)
      const filled = (Object.keys(VIN_LABEL) as (keyof VehicleDraft)[]).filter((k) => String(got[VIN_KEY[k] || ''] || '').trim());
      setD((cur) => applyVin(cur, r));
      setVinSet(filled);
      const warn = [...(r.checkDigitOk ? [] : ['The VIN check digit does not match — please re-read the VIN.']), ...(r.clean ? [] : r.warnings || [])];
      if (!r.fields?.make && !r.fields?.year) warn.unshift('The VIN database had no details for this VIN.');
      setVinWarn(warn.join(' '));
      notify(filled.length > 0);
    },
    onError: (e) => {
      setVinSet(null);
      setVinWarn((e as Error).message);
      notify(false);
    },
  });

  const vin = cleanVin(d.vin);
  const runDecode = () => {
    if (!VIN_RE.test(vin)) {
      setErrors((e) => ({ ...e, vin: 'A VIN has exactly 17 letters and numbers, and never I, O or Q.' }));
      return;
    }
    setVinWarn('');
    decode.mutate(vin);
  };
  const paste = async () => {
    const t = cleanVin((await Clipboard.getStringAsync()) || '').slice(0, 17);
    if (t) set('vin', t);
  };

  const submit = () => {
    if (uploading) {
      Alert.alert('Photos are still uploading', 'Wait until every photo has finished uploading, then save.');
      return;
    }
    const e = validate(d);
    setErrors(e);
    const list = Object.values(e).filter(Boolean) as string[];
    if (list.length) {
      notify(false);
      Alert.alert('Please check the form', list.join('\n'));
      return;
    }
    onSubmit(d);
  };

  const cgMiss = d.status === 'PUBLISHED' && d.syndicateCargurus ? cargurusMissing(d) : [];
  const decodedItems: DecodedItem[] = (vinSet || []).filter((k) => String(d[k] || '').trim()).map((k) => ({ key: k, label: VIN_LABEL[k] as string, src: 'VIN' }));
  const emptyCount = FORM_FIELDS.filter((k) => !String(d[k] ?? '').trim()).length;
  const pub = d.status === 'PUBLISHED';

  const sel = (k: keyof VehicleDraft, label: string, options: string[]) => (
    <Field dense label={label} tag={vinTag(k)}>
      <Select dense value={String(d[k] || '')} options={options} onChange={(v) => set(k, v as never)} title={label} allowEmpty />
    </Field>
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <Screen>
        <Card>
          <SectionTitle>VIN decoder</SectionTitle>
          <Field label="VIN (17 characters)" error={errors.vin} hint={`${vin.length}/17`}>
            <View style={st.row}>
              <Input
                value={d.vin}
                onChangeText={(t) => set('vin', cleanVin(t).slice(0, MAXLEN.vin))}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={MAXLEN.vin}
                placeholder="1HGCM82633A004352"
                invalid={!!errors.vin}
                style={{ flex: 1, letterSpacing: 1 }}
              />
              <Button title="Paste" small variant="secondary" icon={<ClipboardPaste size={18} color={C.ink} />} onPress={paste} style={{ minHeight: 48 }} />
            </View>
          </Field>
          <Button title="Decode VIN" icon={<ScanLine size={20} color="#FFFFFF" />} onPress={runDecode} loading={decode.isPending} disabled={vin.length !== 17} />
          {vinWarn ? (
            <View style={{ marginTop: 12, marginBottom: -14 }}>
              <Notice tone="warn">{vinWarn}</Notice>
            </View>
          ) : null}
        </Card>

        {vinSet ? <DecodedCard items={decodedItems} emptyCount={emptyCount} /> : null}

        <Card>
          <SectionTitle>Photos</SectionTitle>
          <PhotoManager value={d.images} onChange={(urls) => set('images', urls)} onBusyChange={setUploading} error={errors.images} />
        </Card>

        <Card>
          <SectionTitle>Vehicle details</SectionTitle>
          <Grid>
            <Cell>
              <Field dense label="Year" tag={vinTag('year')} error={errors.year} required={pub}>
                <Input dense value={d.year} onChangeText={(t) => set('year', t.replace(/[^0-9]/g, '').slice(0, 4))} keyboardType="number-pad" invalid={!!errors.year} placeholder="2021" />
              </Field>
            </Cell>
            <Cell>
              <Field dense label="Make" tag={vinTag('make')} error={errors.make} required>
                <Input dense value={d.make} onChangeText={(t) => set('make', t)} maxLength={MAXLEN.make} invalid={!!errors.make} placeholder="Ford" />
              </Field>
            </Cell>
            <Cell>
              <Field dense label="Model" tag={vinTag('model')} error={errors.model} required={pub}>
                <Input dense value={d.model} onChangeText={(t) => set('model', t)} maxLength={MAXLEN.model} invalid={!!errors.model} placeholder="F-150" />
              </Field>
            </Cell>
            <Cell>
              <Field dense label="Trim" tag={vinTag('trim')}>
                <Input dense value={d.trim} onChangeText={(t) => set('trim', t)} maxLength={MAXLEN.trim} placeholder="XLT" />
              </Field>
            </Cell>
            <Cell>{sel('vehicleType', 'Vehicle type', VEHICLE_TYPES)}</Cell>
            <Cell>{sel('bodyStyle', 'Body style', BODY_STYLES)}</Cell>
            <Cell>
              <Field dense label="Stock No">
                <Input dense value={d.stockNumber} onChangeText={(t) => set('stockNumber', t)} maxLength={MAXLEN.stockNumber} autoCapitalize="characters" autoCorrect={false} />
              </Field>
            </Cell>
            <Cell>
              <Field dense label="Mileage" error={errors.mileage} required={pub}>
                <Input dense value={d.mileage} onChangeText={(t) => set('mileage', t.replace(/[^0-9]/g, ''))} keyboardType="number-pad" invalid={!!errors.mileage} placeholder="45210" />
              </Field>
            </Cell>
            <Cell>{sel('transmission', 'Transmission', TRANSMISSIONS)}</Cell>
            <Cell>{sel('fuelType', 'Fuel type', FUEL_TYPES)}</Cell>
            <Cell>
              <Field dense label="Engine" tag={vinTag('engine')}>
                <Input dense value={d.engine} onChangeText={(t) => set('engine', t)} maxLength={MAXLEN.engine} placeholder="3.5L V6" />
              </Field>
            </Cell>
            <Cell>
              <Field dense label="Horsepower" tag={vinTag('horsepower')}>
                <Input dense value={d.horsepower} onChangeText={(t) => set('horsepower', t)} maxLength={MAXLEN.horsepower} keyboardType="number-pad" placeholder="300" />
              </Field>
            </Cell>
            <Cell>
              <Field dense label="Doors" tag={vinTag('doors')}>
                <Input dense value={d.doors} onChangeText={(t) => set('doors', t.replace(/[^0-9]/g, ''))} maxLength={MAXLEN.doors} keyboardType="number-pad" placeholder="4" />
              </Field>
            </Cell>
            <Cell>{sel('exteriorColor', 'Exterior Color', COLORS)}</Cell>
            <Cell>{sel('interiorColor', 'Interior Color', COLORS)}</Cell>
            <Cell>
              <Field dense label="Price ($)" error={errors.price} required={pub}>
                <Input dense value={d.price} onChangeText={(t) => set('price', t.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" invalid={!!errors.price} placeholder="24995" />
              </Field>
            </Cell>
            <Cell>{sel('drivetrain', 'Drivetrain', DRIVETRAINS)}</Cell>
            <Cell>{sel('condition', 'Condition', CONDITIONS)}</Cell>
            <Cell full>
              <Field dense label="Certified Pre-Owned" hint="Yes only if it passed a manufacturer's certified pre-owned program.">
                <Select dense value={d.certified} options={CERTIFIED} onChange={(v) => set('certified', v as VehicleDraft['certified'])} title="Certified Pre-Owned" allowEmpty />
              </Field>
            </Cell>
          </Grid>
        </Card>

        <Card>
          <SectionTitle>Features & description</SectionTitle>
          <Field label="Features" hint="One feature per line.">
            <Input value={d.features} onChangeText={(t) => set('features', t)} multiline placeholder={'Backup camera\nHeated seats\nApple CarPlay'} />
          </Field>
          <Field label="Description">
            <Input value={d.description} onChangeText={(t) => set('description', t)} multiline maxLength={MAXLEN.description} style={{ minHeight: 150 }} />
          </Field>
        </Card>

        <Card>
          <SectionTitle>Status & where it is sent</SectionTitle>
          <View style={[st.row, { flexWrap: 'wrap', marginBottom: 6 }]}>
            {STATUSES.map((x: VehicleStatus) => (
              <Chip key={x} label={STATUS_LABEL[x]} active={d.status === x} onPress={() => set('status', x)} />
            ))}
          </View>
          <Text style={st.small}>
            {d.status === 'PUBLISHED' ? 'Available: shown on your website and sent to your feeds.' : d.status === 'DRAFT' ? 'Pending: saved, hidden from your website.' : 'Sold: kept in your records, removed from sale.'}
          </Text>
          <View style={st.sw}>
            <Text style={st.swText}>Send to CarGurus</Text>
            <Switch value={d.syndicateCargurus} onValueChange={(v) => set('syndicateCargurus', v)} />
          </View>
          <View style={st.sw}>
            <Text style={st.swText}>Facebook & Marketplace</Text>
            <Switch value={d.syndicateFacebook} onValueChange={(v) => set('syndicateFacebook', v)} />
          </View>
          {cgMiss.length ? (
            <View style={{ marginTop: 12, marginBottom: -14 }}>
              <Notice tone="warn">CarGurus will skip this vehicle until these are filled in: {cgMiss.join(', ')}. You can still save it.</Notice>
            </View>
          ) : null}
        </Card>

        <Button title={uploading ? 'Uploading photos…' : submitLabel} onPress={submit} loading={saving} disabled={uploading} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

/** draft key → decode-vin field key */
const VIN_KEY: Partial<Record<keyof VehicleDraft, string>> = {
  year: 'year', make: 'make', model: 'model', trim: 'trim', vehicleType: 'vtype', bodyStyle: 'body', transmission: 'trans', fuelType: 'fuel', engine: 'engine',
  horsepower: 'hp', doors: 'doors', drivetrain: 'drive',
};

const st = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  small: { fontSize: 13, color: C.muted, marginBottom: 6 },
  sw: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line, marginTop: 6 },
  swText: { fontSize: 15, color: C.ink, fontWeight: '600' },
  vinTag: { backgroundColor: '#DBEAFE', borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1, marginBottom: 4 },
  vinTagText: { fontSize: 10.5, fontWeight: '800', color: '#1D4ED8' },
});
