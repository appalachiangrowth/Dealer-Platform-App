import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useMutation } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, ClipboardPaste, ScanLine, Sparkles } from 'lucide-react-native';
import { api } from '../lib/api';
import { C } from '../lib/theme';
import { BODY_STYLES, CERTIFIED, CONDITIONS, DRIVETRAINS, EXTERIOR_COLORS, FUEL_TYPES, INTERIOR_COLORS, MAXLEN, STOCK_TAKEN_RE, TRANSMISSIONS, VEHICLE_TYPE_OPTIONS, checkStock, vehicleDefaults, type StockDup } from '../lib/options';
import { checkVin, type VinDup } from '../lib/ai';
import { useSession } from '../lib/session';
import { autoDescription } from '../lib/description';
import { STATUSES, STATUS_LABEL } from '../lib/format';
import { applyVin, cargurusMissing, cleanVin, marketplaceMissing, validate, VIN_RE, type FieldErrors, type VehicleDraft } from '../lib/vehicle';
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
  'exteriorColor', 'interiorColor', 'price', 'drivetrain', 'condition', 'features', 'description',
];

/**
 * Edit Vehicle form. Fields sit 2 per row (Year | Make, Model | Trim, …); VIN, photos, features, description and the
 * buttons span the whole row. Decoding the VIN shows the "X fields decoded" card (field names only, no title line).
 */
export function VehicleForm({ initial, submitLabel, saving, onSubmit, vehicleId, facebookOn = true, serverError }: {
  initial: VehicleDraft; submitLabel: string; saving: boolean; onSubmit: (d: VehicleDraft) => void;
  /** the vehicle being edited (left out of the duplicate VIN / stock number checks) */
  vehicleId?: string;
  /** false = Facebook is not switched on for this dealership (no Facebook switch, no Marketplace check) */
  facebookOn?: boolean;
  /** the last save error from the API (a stock number taken meanwhile is shown under the field) */
  serverError?: string;
}) {
  const [d, setD] = useState<VehicleDraft>(initial);
  const [moreOpen, setMoreOpen] = useState(false);
  /** the description follows the details above until the dealer types in it (like the portal) */
  const [descAuto, setDescAuto] = useState(!initial.description.trim());
  const [vinDup, setVinDup] = useState<VinDup | null>(null);
  const [stockDup, setStockDup] = useState<StockDup | null>(null);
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
  // Business details: the Default processing fee (pre-filled in a NEW vehicle) and the dealership for the description
  const { me } = useSession();
  const [dealerInfo, setDealerInfo] = useState<{ name?: string; fee?: number | null }>({});
  useEffect(() => {
    let live = true;
    void vehicleDefaults().then((r) => {
      if (!live) return;
      setDealerInfo({ name: r.dealer.name, fee: r.processingFee });
      if (!vehicleId && r.processingFee && !initial.processingFee.trim())
        setD((x) => (x.processingFee.trim() ? x : { ...x, processingFee: String(r.processingFee) }));
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the automatic description (dealership format) follows every change above it, until the dealer writes their own
  useEffect(() => {
    if (!descAuto) return;
    const list = (t: string) => t.split('\n').map((x) => x.trim()).filter(Boolean);
    const text = autoDescription({ ...d }, list(d.features), list(d.safetyFeaturesText), { name: dealerInfo.name || me?.tenant?.name, fee: dealerInfo.fee });
    if (text !== d.description) setD((cur) => ({ ...cur, description: text }));
  }, [d, descAuto, dealerInfo, me?.tenant?.name]);

  // duplicate VIN (in the inventory or already sold) and stock number (another vehicle for sale), checked while typing
  const vinNow = cleanVin(d.vin);
  useEffect(() => {
    if (vinNow.length !== 17) {
      setVinDup(null);
      return;
    }
    let live = true;
    const t = setTimeout(() => void checkVin(vinNow, vehicleId).then((r) => live && setVinDup(r && r.vehicle.id !== vehicleId ? r : null)), 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [vinNow, vehicleId]);
  const stockNow = d.stockNumber.trim();
  useEffect(() => {
    if (!stockNow) {
      setStockDup(null);
      return;
    }
    let live = true;
    const t = setTimeout(() => void checkStock(stockNow, vehicleId).then((r) => live && setStockDup(r && r.vehicle.id !== vehicleId ? r : null)), 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [stockNow, vehicleId]);
  const stockErr = stockDup?.message || (serverError && STOCK_TAKEN_RE.test(serverError) ? serverError : '');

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

  const submit = async () => {
    if (uploading) {
      Alert.alert('Photos are still uploading', 'Wait until every photo has finished uploading, then save.');
      return;
    }
    const e = validate(d);
    if (vinDup) e.vin = vinDup.message;
    setErrors(e);
    const list = Object.values(e).filter(Boolean) as string[];
    if (list.length) {
      notify(false);
      Alert.alert('Please check the form', list.join('\n'));
      return;
    }
    if (d.status === 'PUBLISHED') {
      // Facebook Marketplace checks (only when this vehicle goes to Facebook & Marketplace)
      const mp = facebookOn && d.syndicateFacebook ? marketplaceMissing(d) : [];
      if (mp.length) {
        notify(false);
        Alert.alert('Please complete the required details', `Facebook Marketplace needs: ${mp.join(', ')}.\n\nFill them in, switch off Facebook & Marketplace for this vehicle, or save it as a draft.`);
        return;
      }
      // a vehicle for sale needs a stock number of its own (drafts may share one)
      if (stockNow) {
        const taken = stockDup || (await checkStock(stockNow, vehicleId));
        if (taken && taken.vehicle.id !== vehicleId) {
          setStockDup(taken);
          notify(false);
          Alert.alert('Stock number in use', taken.message);
          return;
        }
      }
    }
    onSubmit({ ...d, syndicateFacebook: facebookOn ? d.syndicateFacebook : false });
  };

  const cgMiss = d.status === 'PUBLISHED' ? cargurusMissing(d) : [];
  const mpMiss = d.status === 'PUBLISHED' && facebookOn && d.syndicateFacebook ? marketplaceMissing(d) : [];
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
          <Field label="VIN (17 characters)" error={errors.vin || vinDup?.message} hint={`${vin.length}/17`}>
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
          <Text style={st.small}>The first photo is the cover shown on your website, CarGurus and Facebook.</Text>
        </Card>

        <Card>
          <SectionTitle>The Basics</SectionTitle>
          <Grid>
            <Cell>
              <Field dense label="Year" tag={vinTag('year')} error={errors.year}>
                <Input dense value={d.year} onChangeText={(t) => set('year', t.replace(/[^0-9]/g, '').slice(0, 4))} keyboardType="number-pad" invalid={!!errors.year} placeholder="e.g. 2021" />
              </Field>
            </Cell>
            <Cell>
              <Field dense label="Make" tag={vinTag('make')} error={errors.make}>
                <Input dense value={d.make} onChangeText={(t) => set('make', t)} maxLength={MAXLEN.make} invalid={!!errors.make} placeholder="e.g. Toyota" />
              </Field>
            </Cell>
            <Cell>
              <Field dense label="Model" tag={vinTag('model')} error={errors.model}>
                <Input dense value={d.model} onChangeText={(t) => set('model', t)} maxLength={MAXLEN.model} invalid={!!errors.model} placeholder="e.g. Corolla" />
              </Field>
            </Cell>
            <Cell>
              <Field dense label="Trim" tag={vinTag('trim')}>
                <Input dense value={d.trim} onChangeText={(t) => set('trim', t)} maxLength={MAXLEN.trim} placeholder="e.g. XLT" autoCorrect={false} />
              </Field>
            </Cell>
            <Cell>{sel('vehicleType', 'Vehicle type', VEHICLE_TYPE_OPTIONS)}</Cell>
            <Cell>{sel('bodyStyle', 'Body style', BODY_STYLES)}</Cell>
          </Grid>
        </Card>

        <Card>
          <SectionTitle>Pricing & Details</SectionTitle>
          <Grid>
            <Cell>
              <Field dense label="Price ($)" error={errors.price}>
                <Input dense value={d.price} onChangeText={(t) => set('price', t.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" invalid={!!errors.price} placeholder="e.g. 24995" />
              </Field>
            </Cell>
            <Cell>
              <Field dense label="Processing fee ($)" error={errors.processingFee} hint="Starts with your default fee from Business details. Never added to the CarGurus price.">
                <Input dense value={d.processingFee} onChangeText={(t) => set('processingFee', t.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" invalid={!!errors.processingFee} placeholder="e.g. 499" />
              </Field>
            </Cell>
            <Cell>
              <Field dense label="MSRP ($)" error={errors.msrp}>
                <Input dense value={d.msrp} onChangeText={(t) => set('msrp', t.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" invalid={!!errors.msrp} placeholder="Optional" />
              </Field>
            </Cell>
            <Cell>
              <Field dense label="Mileage (mi)" error={errors.mileage}>
                <Input dense value={d.mileage} onChangeText={(t) => set('mileage', t.replace(/[^0-9]/g, ''))} keyboardType="number-pad" invalid={!!errors.mileage} placeholder="e.g. 42500" />
              </Field>
            </Cell>
            <Cell>
              <Field dense label="Stock number" error={stockErr || undefined}>
                <Input dense value={d.stockNumber} onChangeText={(t) => set('stockNumber', t)} maxLength={MAXLEN.stockNumber} autoCapitalize="characters" autoCorrect={false} invalid={!!stockErr} placeholder="e.g. BM-1042" />
              </Field>
            </Cell>
            <Cell>{sel('condition', 'Condition', CONDITIONS)}</Cell>
            <Cell full>
              <Field dense label="Certified Pre-Owned" hint="Yes only if it passed a manufacturer's certified pre-owned inspection program.">
                <Select dense value={d.certified} options={CERTIFIED} onChange={(v) => set('certified', v as VehicleDraft['certified'])} title="Certified Pre-Owned" allowEmpty />
              </Field>
            </Cell>
            <Cell full>
              <Field dense label="Deal badge" hint="A short highlight shown on the listing. Keep it under 30 characters.">
                <Input dense value={d.dealLabel} onChangeText={(t) => set('dealLabel', t)} maxLength={MAXLEN.dealLabel} placeholder="e.g. $1,500 below market" />
              </Field>
            </Cell>
          </Grid>
        </Card>

        <Card>
          <SectionTitle>Specifications</SectionTitle>
          <Grid>
            <Cell>{sel('exteriorColor', 'Exterior color', EXTERIOR_COLORS)}</Cell>
            <Cell>{sel('interiorColor', 'Interior color', INTERIOR_COLORS)}</Cell>
            <Cell>{sel('transmission', 'Transmission', TRANSMISSIONS)}</Cell>
            <Cell>{sel('drivetrain', 'Drivetrain', DRIVETRAINS)}</Cell>
            <Cell>{sel('fuelType', 'Fuel type', FUEL_TYPES)}</Cell>
            <Cell>
              <Field dense label="Engine" tag={vinTag('engine')}>
                <Input dense value={d.engine} onChangeText={(t) => set('engine', t)} maxLength={MAXLEN.engine} placeholder="e.g. 3.5L V6" />
              </Field>
            </Cell>
          </Grid>
          <Pressable onPress={() => setMoreOpen((o) => !o)} style={st.more} accessibilityRole="button" hitSlop={6}>
            <Text style={st.moreText}>More options</Text>
            {moreOpen ? <ChevronUp size={18} color={C.primary} /> : <ChevronDown size={18} color={C.primary} />}
          </Pressable>
          {moreOpen ? (
            <Grid>
              <Cell>
                <Field dense label="Horsepower" tag={vinTag('horsepower')}>
                  <Input dense value={d.horsepower} onChangeText={(t) => set('horsepower', t)} maxLength={MAXLEN.horsepower} keyboardType="number-pad" placeholder="e.g. 300" />
                </Field>
              </Cell>
            <Cell>
              <Field dense label="Fuel economy">
                <Input dense value={d.mpg} onChangeText={(t) => set('mpg', t)} maxLength={MAXLEN.mpg} placeholder="e.g. 18 city / 24 hwy" />
              </Field>
            </Cell>
            <Cell>
              <Field dense label="Tank size (gal)">
                <Input dense value={d.fuelTank} onChangeText={(t) => set('fuelTank', t)} maxLength={MAXLEN.fuelTank} placeholder="e.g. 23" keyboardType="decimal-pad" />
              </Field>
            </Cell>
              <Cell>
                <Field dense label="Doors" tag={vinTag('doors')}>
                  <Input dense value={d.doors} onChangeText={(t) => set('doors', t.replace(/[^0-9]/g, ''))} maxLength={MAXLEN.doors} keyboardType="number-pad" placeholder="e.g. 4" />
                </Field>
              </Cell>
              <Cell>
                <Field dense label="Seats">
                  <Input dense value={d.seats} onChangeText={(t) => set('seats', t.replace(/[^0-9]/g, ''))} maxLength={MAXLEN.seats} keyboardType="number-pad" placeholder="e.g. 5" />
                </Field>
              </Cell>
              <Cell>
                <Field dense label="Previous owners">
                  <Input dense value={d.owners} onChangeText={(t) => set('owners', t.replace(/[^0-9]/g, ''))} maxLength={MAXLEN.owners} keyboardType="number-pad" placeholder="e.g. 1" />
                </Field>
              </Cell>
              <Cell>
                <Field dense label="Accidents reported">
                  <Input dense value={d.accidents} onChangeText={(t) => set('accidents', t.replace(/[^0-9]/g, ''))} maxLength={MAXLEN.accidents} keyboardType="number-pad" placeholder="e.g. 0" />
                </Field>
              </Cell>
              <Cell full>
                <Field dense label="Installed Options" hint="One per line. Shown in the features list on your website.">
                  <Input value={d.features} onChangeText={(t) => set('features', t)} multiline placeholder={'Heated seats\nApple CarPlay\nSunroof'} />
                </Field>
              </Cell>
              <Cell full>
                <Field dense label="Safety features" hint="One per line.">
                  <Input value={d.safetyFeaturesText} onChangeText={(t) => set('safetyFeaturesText', t)} multiline placeholder={'Backup camera\nBlind-spot monitoring'} />
                </Field>
              </Cell>
              <Cell full>
                <Text style={st.subhead}>Online Search & Web Address</Text>
                <Text style={st.small}>Auto-populated. Edit as needed.</Text>
              </Cell>
              <Cell full>
                <Field dense label="Search title">
                  <Input dense value={d.metaTitle} onChangeText={(t) => set('metaTitle', t)} maxLength={MAXLEN.metaTitle} placeholder="e.g. 2021 Toyota Corolla LE for sale in Salem" />
                </Field>
              </Cell>
              <Cell full>
                <Field dense label="Web address">
                  <Input dense value={d.slug} onChangeText={(t) => set('slug', t.toLowerCase().replace(/[^a-z0-9-]/g, '-'))} maxLength={MAXLEN.slug} autoCapitalize="none" autoCorrect={false} placeholder="2021-toyota-corolla-le" />
                </Field>
              </Cell>
              <Cell full>
                <Field dense label="Custom listing title">
                  <Input dense value={d.title} onChangeText={(t) => set('title', t)} maxLength={MAXLEN.title} placeholder="e.g. One-owner Toyota Camry SE" />
                </Field>
              </Cell>
              <Cell full>
                <Field dense label="Search description">
                  <Input value={d.metaDescription} onChangeText={(t) => set('metaDescription', t)} multiline maxLength={MAXLEN.metaDescription} placeholder="A one or two sentence summary shown under the title in Google…" />
                </Field>
              </Cell>
            </Grid>
          ) : null}
        </Card>

        <Card>
          <SectionTitle>Description</SectionTitle>
          <Field label="Description">
            <Input
              value={d.description}
              onChangeText={(t) => {
                setDescAuto(false);
                set('description', t);
              }}
              multiline
              maxLength={MAXLEN.description}
              style={{ minHeight: 150 }}
              placeholder="Describe the vehicle’s condition, history and highlights…"
            />
          </Field>
          {descAuto ? (
            <View style={[st.row, { alignItems: 'center', marginTop: -6, marginBottom: 6 }]}>
              <Sparkles size={14} color={C.primary} />
              <Text style={[st.small, { flex: 1, marginBottom: 0 }]}>Written automatically in your dealership’s format from the details above; price, mileage and fee update as you fill them in. Type in it to use your own words.</Text>
            </View>
          ) : (
            <Button
              title="Write it for me"
              small
              variant="secondary"
              icon={<Sparkles size={16} color={C.ink} />}
              onPress={() => {
                if (!d.description.trim()) {
                  setDescAuto(true);
                  return;
                }
                Alert.alert('Replace your description?', 'A new description will be written from the vehicle details.', [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Replace', onPress: () => setDescAuto(true) },
                ]);
              }}
            />
          )}
        </Card>

        <Card>
          <SectionTitle>Status & where it is sent</SectionTitle>
          <View style={[st.row, { flexWrap: 'wrap', marginBottom: 6 }]}>
            {STATUSES.map((x: VehicleStatus) => (
              <Chip key={x} label={STATUS_LABEL[x]} active={d.status === x} onPress={() => set('status', x)} />
            ))}
          </View>
          <Text style={st.small}>
            {d.status === 'PUBLISHED' ? 'For sale: shown on your website and sent to your feeds.' : d.status === 'DRAFT' ? 'Draft: saved, hidden from your website.' : 'Sold: kept in your records, removed from sale.'}
          </Text>
          {facebookOn ? (
            <View style={st.sw}>
              <Text style={st.swText}>Facebook & Marketplace</Text>
              <Switch value={d.syndicateFacebook} onValueChange={(v) => set('syndicateFacebook', v)} />
            </View>
          ) : null}
          <Text style={[st.small, { marginTop: 8 }]}>CarGurus is switched on or off for your whole inventory in Business details.</Text>
          {mpMiss.length ? (
            <View style={{ marginTop: 12, marginBottom: -14 }}>
              <Notice tone="warn">Facebook Marketplace needs these before it can be listed: {mpMiss.join(', ')}.</Notice>
            </View>
          ) : null}
          {cgMiss.length ? (
            <View style={{ marginTop: 12, marginBottom: -14 }}>
              <Notice tone="info">CarGurus gets this vehicle as it is. Buyers see more when these are filled in: {cgMiss.join(', ')}.</Notice>
            </View>
          ) : null}
        </Card>

        <Button title={uploading ? 'Uploading photos…' : submitLabel} onPress={() => void submit()} loading={saving} disabled={uploading || !!vinDup} />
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
  more: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 10, marginTop: -4, marginBottom: 6 },
  moreText: { fontSize: 14, fontWeight: '700', color: C.primary },
  subhead: { fontSize: 14.5, fontWeight: '800', color: C.ink, marginTop: 6 },
});
