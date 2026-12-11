import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, StyleSheet, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { IdCard } from 'lucide-react-native';
import { api } from '../lib/api';
import { PAYMENT_LABEL, US_STATES, num, totals } from '../lib/deals';
import { usd } from '../lib/format';
import { C } from '../lib/theme';
import { Button, Card, Cell, Field, Grid, Input, Notice, Screen, SectionTitle, Select, notify } from './ui';

/** What the mobile "Sell car" form edits — the main fields of the portal's DealForm (the rest keep their defaults). */
export interface DealDraft {
  saleDate: string;
  buyerFirstName: string;
  buyerMiddleName: string;
  buyerLastName: string;
  buyerEmail: string;
  buyerPhone: string;
  buyerAddress: string;
  buyerCity: string;
  buyerState: string;
  buyerZip: string;
  buyerDob: string;
  buyerLicenseNumber: string;
  buyerLicenseState: string;
  buyerLicenseExpiry: string;
  salePrice: string;
  docFee: string;
  titleRegFee: string;
  otherFees: string;
  tradeInAllowance: string;
  tradeInPayoff: string;
  downPayment: string;
  salesTaxRate: string;
  stateCode: string;
  paymentMethod: 'CASH' | 'FINANCE' | 'OUTSIDE_LIEN';
  lienholderName: string;
  odometerReading: string;
  odometerStatus: 'ACTUAL' | 'EXCEEDS_LIMITS' | 'NOT_ACTUAL';
  warrantyType: 'AS_IS' | 'WARRANTY';
  notes: string;
}

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const money = (v: unknown) => (v === null || v === undefined || v === '' || Number(v) === 0 ? '' : String(Number(v)));

export function dealDraftFrom(d: Record<string, unknown>): DealDraft {
  return {
    saleDate: str(d.saleDate).slice(0, 10) || new Date().toISOString().slice(0, 10),
    buyerFirstName: str(d.buyerFirstName), buyerMiddleName: str(d.buyerMiddleName), buyerLastName: str(d.buyerLastName),
    buyerEmail: str(d.buyerEmail), buyerPhone: str(d.buyerPhone), buyerAddress: str(d.buyerAddress), buyerCity: str(d.buyerCity),
    buyerState: str(d.buyerState) || 'VA', buyerZip: str(d.buyerZip), buyerDob: str(d.buyerDob),
    buyerLicenseNumber: str(d.buyerLicenseNumber), buyerLicenseState: str(d.buyerLicenseState) || 'VA', buyerLicenseExpiry: str(d.buyerLicenseExpiry),
    salePrice: money(d.salePrice), docFee: money(d.docFee), titleRegFee: money(d.titleRegFee), otherFees: money(d.otherFees),
    tradeInAllowance: money(d.tradeInAllowance), tradeInPayoff: money(d.tradeInPayoff), downPayment: money(d.downPayment),
    salesTaxRate: str(d.salesTaxRate ?? '4.15'), stateCode: str(d.stateCode) || 'VA',
    paymentMethod: (['CASH', 'FINANCE', 'OUTSIDE_LIEN'].includes(str(d.paymentMethod)) ? d.paymentMethod : 'CASH') as DealDraft['paymentMethod'],
    lienholderName: str(d.lienholderName), odometerReading: str(d.odometerReading),
    odometerStatus: (['ACTUAL', 'EXCEEDS_LIMITS', 'NOT_ACTUAL'].includes(str(d.odometerStatus)) ? d.odometerStatus : 'ACTUAL') as DealDraft['odometerStatus'],
    warrantyType: d.warrantyType === 'WARRANTY' ? 'WARRANTY' : 'AS_IS', notes: str(d.notes),
  };
}

/** body of POST /dealer/deals and PATCH /dealer/deals/:id (the server works out the totals and the buyer's full name) */
export function dealBody(d: DealDraft): Record<string, unknown> {
  return {
    ...d,
    buyerFullName: [d.buyerFirstName, d.buyerMiddleName, d.buyerLastName].map((x) => x.trim()).filter(Boolean).join(' '),
    salePrice: num(d.salePrice), docFee: num(d.docFee), titleRegFee: num(d.titleRegFee), otherFees: num(d.otherFees),
    tradeInAllowance: num(d.tradeInAllowance), tradeInPayoff: num(d.tradeInPayoff), downPayment: num(d.downPayment),
    salesTaxRate: num(d.salesTaxRate), odometerReading: d.odometerReading.trim() === '' ? null : num(d.odometerReading),
  };
}

const PAYMENT_KEYS = Object.keys(PAYMENT_LABEL) as DealDraft['paymentMethod'][];
const ODO_LABEL: Record<DealDraft['odometerStatus'], string> = { ACTUAL: 'Actual mileage', EXCEEDS_LIMITS: 'Exceeds mechanical limits', NOT_ACTUAL: 'Not the actual mileage' };
const ODO_KEYS = Object.keys(ODO_LABEL) as DealDraft['odometerStatus'][];

/** The buyer, the price and the paperwork details of a sale (portal: components/deals/DealForm.tsx). */
export function DealForm({ initial, vehicleLabel, submitLabel, saving, onSubmit }: {
  initial: DealDraft; vehicleLabel?: string; submitLabel: string; saving: boolean; onSubmit: (d: DealDraft) => void;
}) {
  const [d, setD] = useState<DealDraft>(initial);
  const [scanning, setScanning] = useState(false);
  const set = <K extends keyof DealDraft>(k: K, v: DealDraft[K]) => setD((cur) => ({ ...cur, [k]: v }));
  const t = totals(d);

  /** POST /dealer/deals/read-license { image } — a photo of the front of the license fills in the buyer */
  const scan = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Camera access needed', 'Allow camera access in your phone settings to scan the license.');
      return;
    }
    const r = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (r.canceled || !r.assets?.[0]) return;
    setScanning(true);
    try {
      const a = r.assets[0];
      const ctx = ImageManipulator.manipulate(a.uri);
      if ((a.width || 0) > 1600) ctx.resize({ width: 1600, height: null });
      const img = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.85, base64: true });
      const x = await api<Record<string, string>>('/dealer/deals/read-license', { method: 'POST', body: { image: img.base64, media_type: 'image/jpeg' }, timeout: 120_000 });
      const pick = (cur: string, v?: string) => (v && v.trim() ? v.trim() : cur);
      setD((cur) => ({
        ...cur,
        buyerFirstName: pick(cur.buyerFirstName, x.firstName),
        buyerMiddleName: pick(cur.buyerMiddleName, x.middleName),
        buyerLastName: pick(cur.buyerLastName, x.lastName),
        buyerAddress: pick(cur.buyerAddress, x.address),
        buyerCity: pick(cur.buyerCity, x.city),
        buyerState: pick(cur.buyerState, x.state),
        buyerZip: pick(cur.buyerZip, x.zip),
        buyerDob: pick(cur.buyerDob, x.dob),
        buyerLicenseNumber: pick(cur.buyerLicenseNumber, x.licenseNumber),
        buyerLicenseState: pick(cur.buyerLicenseState, x.licenseState),
        buyerLicenseExpiry: pick(cur.buyerLicenseExpiry, x.expiry),
      }));
      notify(true);
      Alert.alert('License read', 'Please check the buyer details against the license.');
    } catch (e) {
      notify(false);
      Alert.alert('The license could not be read', (e as Error).message);
    } finally {
      setScanning(false);
    }
  };

  const text = (k: keyof DealDraft, label: string, opts: { ph?: string; kb?: 'email-address' | 'phone-pad' | 'number-pad' | 'decimal-pad'; caps?: 'characters' | 'none' | 'words'; full?: boolean; max?: number } = {}) => (
    <Cell full={opts.full}>
      <Field dense label={label}>
        <Input dense value={String(d[k])} onChangeText={(v) => set(k, v as never)} placeholder={opts.ph} keyboardType={opts.kb} autoCapitalize={opts.caps} maxLength={opts.max} autoCorrect={false} />
      </Field>
    </Cell>
  );
  const amount = (k: keyof DealDraft, label: string) => (
    <Cell>
      <Field dense label={label}>
        <Input dense value={String(d[k])} onChangeText={(v) => set(k, v.replace(/[^0-9.]/g, '') as never)} keyboardType="decimal-pad" placeholder="0" />
      </Field>
    </Cell>
  );

  const submit = () => {
    const y = /^\d{4}-\d{2}-\d{2}$/.test(d.saleDate);
    if (!y) {
      Alert.alert('Check the sale date', 'Enter the sale date as YYYY-MM-DD.');
      return;
    }
    onSubmit(d);
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <Screen>
        {vehicleLabel ? <Notice tone="info">Vehicle: {vehicleLabel}</Notice> : null}

        <Card>
          <SectionTitle>Buyer</SectionTitle>
          <Button title="Scan driver’s license" variant="secondary" icon={<IdCard size={18} color={C.ink} />} onPress={() => void scan()} loading={scanning} style={{ marginBottom: 12 }} />
          <Grid>
            {text('buyerFirstName', 'First name', { caps: 'words' })}
            {text('buyerLastName', 'Last name', { caps: 'words' })}
            {text('buyerMiddleName', 'Middle name', { caps: 'words' })}
            {text('buyerPhone', 'Phone', { kb: 'phone-pad' })}
            {text('buyerEmail', 'Email', { kb: 'email-address', caps: 'none', full: true })}
            {text('buyerAddress', 'Street address', { full: true, caps: 'words' })}
            {text('buyerCity', 'City', { caps: 'words' })}
            <Cell>
              <Field dense label="State">
                <Select dense value={d.buyerState} options={US_STATES} onChange={(v) => set('buyerState', v)} title="State" />
              </Field>
            </Cell>
            {text('buyerZip', 'ZIP code', { kb: 'number-pad', max: 10 })}
            {text('buyerDob', 'Date of birth', { ph: 'YYYY-MM-DD', max: 10 })}
            {text('buyerLicenseNumber', 'License number', { caps: 'characters' })}
            <Cell>
              <Field dense label="License state">
                <Select dense value={d.buyerLicenseState} options={US_STATES} onChange={(v) => set('buyerLicenseState', v)} title="License state" />
              </Field>
            </Cell>
            {text('buyerLicenseExpiry', 'License expires', { ph: 'YYYY-MM-DD', max: 10 })}
          </Grid>
        </Card>

        <Card>
          <SectionTitle>Price & payment</SectionTitle>
          <Grid>
            {text('saleDate', 'Sale date', { ph: 'YYYY-MM-DD', max: 10 })}
            {amount('salePrice', 'Sale price ($)')}
            {amount('docFee', 'Doc fee ($)')}
            {amount('titleRegFee', 'Title & registration fees ($)')}
            {amount('otherFees', 'Other fees ($)')}
            {amount('tradeInAllowance', 'Trade-in allowance ($)')}
            {amount('tradeInPayoff', 'Trade-in payoff ($)')}
            {amount('downPayment', 'Down payment ($)')}
            <Cell>
              <Field dense label="Sales tax rate (%)">
                <Input dense value={d.salesTaxRate} onChangeText={(v) => set('salesTaxRate', v.replace(/[^0-9.]/g, ''))} keyboardType="decimal-pad" />
              </Field>
            </Cell>
            <Cell>
              <Field dense label="Payment">
                <Select dense value={PAYMENT_LABEL[d.paymentMethod]} options={PAYMENT_KEYS.map((k) => PAYMENT_LABEL[k])} onChange={(v) => set('paymentMethod', PAYMENT_KEYS.find((k) => PAYMENT_LABEL[k] === v) || 'CASH')} title="Payment" />
              </Field>
            </Cell>
            {d.paymentMethod !== 'CASH' ? text('lienholderName', 'Lienholder', { full: true, caps: 'words' }) : null}
          </Grid>
          <View style={st.totals}>
            <Row label="Sales tax" value={usd(t.tax)} />
            <Row label="Total" value={usd(t.total)} bold />
            <Row label="Balance due" value={usd(t.balance)} bold />
          </View>
        </Card>

        <Card>
          <SectionTitle>Odometer & warranty</SectionTitle>
          <Grid>
            <Cell>
              <Field dense label="Odometer (mi)">
                <Input dense value={d.odometerReading} onChangeText={(v) => set('odometerReading', v.replace(/[^0-9]/g, ''))} keyboardType="number-pad" />
              </Field>
            </Cell>
            <Cell>
              <Field dense label="Odometer is">
                <Select dense value={ODO_LABEL[d.odometerStatus]} options={ODO_KEYS.map((k) => ODO_LABEL[k])} onChange={(v) => set('odometerStatus', ODO_KEYS.find((k) => ODO_LABEL[k] === v) || 'ACTUAL')} title="Odometer is" />
              </Field>
            </Cell>
            <Cell full>
              <Field dense label="Warranty">
                <Select dense value={d.warrantyType === 'WARRANTY' ? 'Warranty' : 'As is (no warranty)'} options={['As is (no warranty)', 'Warranty']} onChange={(v) => set('warrantyType', v === 'Warranty' ? 'WARRANTY' : 'AS_IS')} title="Warranty" />
              </Field>
            </Cell>
            <Cell full>
              <Field dense label="Notes">
                <Input value={d.notes} onChangeText={(v) => set('notes', v)} multiline maxLength={2000} />
              </Field>
            </Cell>
          </Grid>
          <Text style={st.small}>Co-buyer, trade-in vehicle and warranty details can be added on the web portal.</Text>
        </Card>

        <Button title={submitLabel} onPress={submit} loading={saving} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={st.row}>
      <Text style={[st.rowLabel, bold && { fontWeight: '800', color: C.ink }]}>{label}</Text>
      <Text style={[st.rowValue, bold && { fontWeight: '800' }]}>{value}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  totals: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line, paddingTop: 10, marginTop: 4, gap: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  rowLabel: { fontSize: 14, color: C.text },
  rowValue: { fontSize: 14, color: C.ink, fontVariant: ['tabular-nums'] },
  small: { fontSize: 12.5, color: C.muted, marginTop: 4 },
});
