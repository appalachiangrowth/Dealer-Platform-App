import { File, Directory, Paths } from 'expo-file-system';
import { auth } from './api';
import { getApiUrl } from './config';

/** Deals / Bill of Sale — the same endpoints and forms as the Peerless portal (lib/deals.ts). */
export const FORMS = [
  { kind: 'bill-of-sale', title: 'Bill of Sale' },
  { kind: 'odometer', title: 'Odometer Disclosure' },
  { kind: 'buyers-guide', title: 'Buyers Guide' },
  { kind: 'vsa17a', title: 'VA VSA 17A' },
  { kind: 'packet', title: 'All forms (one PDF)' },
] as const;

export const PAYMENT_LABEL: Record<string, string> = { CASH: 'Cash', FINANCE: 'Dealer financing', OUTSIDE_LIEN: 'Outside lender (lien)' };

export const US_STATES =
  'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ');

export const num = (v: unknown) => {
  const n = Number(String(v ?? '').replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const r2 = (x: number) => Math.round(x * 100) / 100;

/** live totals, same rules as the backend (deal-math.ts): VA 4.15 % of price + doc fee, at least $75, trade-in not deducted */
export function totals(d: {
  salePrice: unknown; docFee: unknown; titleRegFee: unknown; otherFees: unknown; tradeInAllowance: unknown; tradeInPayoff: unknown; downPayment: unknown;
  salesTaxRate: unknown; stateCode?: string;
}) {
  const price = num(d.salePrice);
  const doc = num(d.docFee);
  const rate = num(d.salesTaxRate) / 100;
  let tax = 0;
  if (price > 0 && rate > 0) {
    tax = (d.stateCode || 'VA').toUpperCase() === 'VA' ? r2(Math.max((price + doc) * rate, 75)) : r2(Math.max(0, price + doc - num(d.tradeInAllowance)) * rate);
  }
  const total = r2(price + doc + num(d.titleRegFee) + num(d.otherFees) + tax - num(d.tradeInAllowance) + num(d.tradeInPayoff));
  return { tax, total, balance: r2(total - num(d.downPayment)) };
}

/**
 * GET /dealer/deals/:id/pdf/:form with the login token, saved on the phone, then opened in the phone's own PDF viewer
 * (print or share from there).
 */
export async function openDealPdf(dealId: string, kind: string, dealNumber: string): Promise<void> {
  const dir = new Directory(Paths.cache, 'deals');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const dest = new File(dir, `${(dealNumber || 'deal').replace(/[^A-Za-z0-9_-]/g, '')}-${kind}.pdf`);
  const headers: Record<string, string> = { Accept: 'application/pdf' };
  const t = auth.token();
  if (t) headers.Authorization = `Bearer ${t}`;
  const tenant = auth.supportTenant();
  if (tenant) headers['X-Tenant-Id'] = tenant;
  let file: File;
  try {
    file = await File.downloadFileAsync(`${getApiUrl()}/dealer/deals/${encodeURIComponent(dealId)}/pdf/${encodeURIComponent(kind)}`, dest, { headers, idempotent: true });
  } catch (e) {
    throw new Error(`The form could not be downloaded (${(e as Error).message}). Check your internet connection and try again.`);
  }
  if (!(await File.canPreview(file).catch(() => false))) throw new Error('This phone has no app that can open PDF files.');
  await File.preview(file, { mimeType: 'application/pdf', title: FORMS.find((f) => f.kind === kind)?.title });
}
