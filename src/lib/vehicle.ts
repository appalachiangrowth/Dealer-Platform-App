import type { Vehicle, VehicleStatus, VinDecode } from './types';
import { mpMissing, normBodyStyle, normDrive } from './options';

/** What the form edits (text inputs keep strings; converted in toBody). Same fields as the Peerless portal's Edit Vehicle form. */
export interface VehicleDraft {
  vin: string;
  stockNumber: string;
  year: string;
  make: string;
  model: string;
  trim: string;
  price: string;
  processingFee: string;
  msrp: string;
  mileage: string;
  condition: string;
  /** '' = "Select…" (not sent on create; the server default applies), 'Yes' | 'No' */
  certified: '' | 'Yes' | 'No';
  dealLabel: string;
  exteriorColor: string;
  interiorColor: string;
  bodyStyle: string;
  vehicleType: string;
  transmission: string;
  drivetrain: string;
  fuelType: string;
  engine: string;
  horsepower: string;
  mpg: string;
  fuelTank: string;
  doors: string;
  seats: string;
  owners: string;
  accidents: string;
  status: VehicleStatus;
  features: string;
  /** one per line */
  safetyFeaturesText: string;
  description: string;
  images: string[];
  /** CarGurus is switched on / off for the whole inventory in Business details (always sent as true, like the portal) */
  syndicateCargurus: boolean;
  syndicateFacebook: boolean;
  title: string;
  metaTitle: string;
  metaDescription: string;
  slug: string;
  /** only set by AI Quick Add; sent as safetyFeatures when present */
  safetyFeatures?: string[];
}

export const EMPTY_DRAFT: VehicleDraft = {
  vin: '', stockNumber: '', year: '', make: '', model: '', trim: '', price: '', processingFee: '', msrp: '', mileage: '', condition: 'Used', certified: '', dealLabel: '',
  exteriorColor: '', interiorColor: '', bodyStyle: '', vehicleType: 'Car', transmission: '', drivetrain: '', fuelType: '', engine: '', horsepower: '',
  mpg: '', fuelTank: '', doors: '', seats: '', owners: '', accidents: '',
  status: 'PUBLISHED', features: '', safetyFeaturesText: '', description: '', images: [], syndicateCargurus: true, syndicateFacebook: true,
  title: '', metaTitle: '', metaDescription: '', slug: '',
};

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const money = (v: unknown) => (v === null || v === undefined || v === '' ? '' : String(Number(v)));

export function draftFrom(v: Vehicle): VehicleDraft {
  const fee = (v.extra && typeof v.extra === 'object' ? (v.extra as Record<string, unknown>).processingFee : undefined) ?? v.processingFee;
  return {
    vin: str(v.vin), stockNumber: str(v.stockNumber), year: str(v.year), make: str(v.make), model: str(v.model), trim: str(v.trim),
    price: money(v.price), processingFee: Number(fee) > 0 ? String(Number(fee)) : '', msrp: money(v.msrp), mileage: str(v.mileage),
    condition: str(v.condition), certified: v.certified ? 'Yes' : 'No', dealLabel: str(v.dealLabel),
    exteriorColor: str(v.exteriorColor), interiorColor: str(v.interiorColor), bodyStyle: normBodyStyle(v.bodyStyle), vehicleType: str(v.vehicleType),
    transmission: str(v.transmission), drivetrain: normDrive(v.drivetrain), fuelType: str(v.fuelType), engine: str(v.engine),
    horsepower: str(v.horsepower), mpg: str(v.mpg), fuelTank: str(v.fuelTank), doors: str(v.doors), seats: str(v.seats), owners: str(v.owners), accidents: str(v.accidents),
    status: v.status, features: (v.features || []).join('\n'), safetyFeaturesText: (v.safetyFeatures || []).join('\n'), description: str(v.description), images: [...(v.images || [])],
    syndicateCargurus: true, syndicateFacebook: v.syndicateFacebook !== false,
    title: str(v.title), metaTitle: str(v.metaTitle), metaDescription: str(v.metaDescription), slug: str(v.slug),
  };
}

export const cleanVin = (s: string) => s.toUpperCase().replace(/[\s-]/g, '');
export const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;
const numOf = (s: string) => Number(String(s).replace(/[$,\s]/g, ''));
const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

/** Body of POST /dealer/vehicles and PATCH /dealer/vehicles/:id (same keys as the web portal's form). */
export function toBody(d: VehicleDraft, initialSlug = '', isNew = false): Record<string, unknown> {
  const b: Record<string, unknown> = {
    vin: cleanVin(d.vin),
    stockNumber: d.stockNumber.trim(),
    year: d.year.trim() === '' ? null : parseInt(d.year, 10),
    make: d.make.trim(),
    model: d.model.trim(),
    trim: d.trim.trim(),
    price: d.price.trim() === '' ? null : numOf(d.price),
    processingFee: d.processingFee.trim() === '' ? 0 : numOf(d.processingFee),
    msrp: d.msrp.trim() === '' ? null : numOf(d.msrp),
    mileage: d.mileage.trim() === '' ? null : Math.round(numOf(d.mileage)),
    condition: d.condition,
    dealLabel: d.dealLabel.trim(),
    exteriorColor: d.exteriorColor.trim(),
    interiorColor: d.interiorColor.trim(),
    bodyStyle: d.bodyStyle,
    vehicleType: d.vehicleType.trim(),
    transmission: d.transmission.trim(),
    drivetrain: d.drivetrain,
    fuelType: d.fuelType,
    engine: d.engine.trim(),
    horsepower: d.horsepower.trim(),
    mpg: d.mpg.trim(),
    fuelTank: d.fuelTank.trim(),
    doors: d.doors.trim(),
    seats: d.seats.trim(),
    owners: d.owners.trim(),
    accidents: d.accidents.trim(),
    status: d.status,
    features: lines(d.features),
    safetyFeatures: d.safetyFeatures?.length ? d.safetyFeatures : lines(d.safetyFeaturesText),
    description: d.description.trim(),
    images: d.images,
    // CarGurus is decided for the whole inventory in Business details (no per-vehicle switch)
    syndicateCargurus: true,
    syndicateFacebook: d.syndicateFacebook,
    title: d.title.trim(),
    metaTitle: d.metaTitle.trim(),
    metaDescription: d.metaDescription.trim(),
  };
  // a new vehicle without a fee: not sent, so the server uses the Default processing fee from Business details
  if (isNew && !d.processingFee.trim()) delete b.processingFee;
  // Certified Pre-Owned: blank = leave it to the server (the column is yes/no, there is no null)
  if (d.certified) b.certified = d.certified === 'Yes';
  // the web address: only sent when it was changed (the server keeps / creates it otherwise)
  const slug = d.slug.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (slug && slug !== initialSlug) b.slug = slug;
  return b;
}

export type FieldErrors = Partial<Record<keyof VehicleDraft, string>>;

/**
 * The backend's save rules (vehicle.fields.ts: cleanVehicleInput + publishProblems), checked before submit:
 *  - a vehicle only needs something to recognize it by: a make, a model or a VIN (photos, price, mileage … can be added later)
 *  - Year 1900 … this year + 2, price / mileage as numbers, a VIN (when given) has 17 characters without I, O, Q
 *  - publishing with Facebook Marketplace on: the Marketplace fields (same check as the portal)
 */
export function validate(d: VehicleDraft): FieldErrors {
  const e: FieldErrors = {};
  const maxYear = new Date().getFullYear() + 2;
  const vin = cleanVin(d.vin);
  if (vin && !VIN_RE.test(vin)) e.vin = 'A VIN has exactly 17 letters and numbers, and never I, O or Q.';
  if (d.year.trim()) {
    const y = Number(d.year);
    if (!Number.isInteger(y) || y < 1900 || y > maxYear) e.year = `Year must be between 1900 and ${maxYear}.`;
  }
  for (const k of ['price', 'processingFee', 'msrp'] as const) {
    if (d[k].trim()) {
      const p = numOf(d[k]);
      if (!Number.isFinite(p) || p < 0) e[k] = 'Enter the amount as a number.';
    }
  }
  if (d.mileage.trim()) {
    const m = numOf(d.mileage);
    if (!Number.isFinite(m) || m < 0 || Math.floor(m) !== m) e.mileage = 'Mileage must be a whole number.';
  }
  if (!d.make.trim() && !d.model.trim() && !vin) e.make = 'Enter at least a make, model or VIN.';
  return e;
}

/** Facebook Marketplace: what a listing still needs (blocks publishing only when Facebook & Marketplace is on). */
export function marketplaceMissing(d: VehicleDraft): string[] {
  return mpMissing({ ...d, price: d.price, images: d.images });
}

/** What CarGurus also needs (shown as a hint, never blocks saving: every vehicle is sent as it is) — same list as the portal. */
export function cargurusMissing(d: VehicleDraft): string[] {
  const out: string[] = [];
  if (!VIN_RE.test(cleanVin(d.vin))) out.push('VIN');
  if (!d.trim.trim()) out.push('Trim');
  if (!(numOf(d.price) > 0)) out.push('Price');
  if (!d.exteriorColor.trim()) out.push('Exterior Color');
  if (!d.transmission.trim()) out.push('Transmission');
  if (!d.stockNumber.trim()) out.push('Stock #');
  if (!d.description.trim()) out.push('Description');
  if (!d.images.length) out.push('Photos');
  return out;
}

/** Fills the form from POST /dealer/ai/decode-vin (only non-empty answers overwrite). */
export function applyVin(d: VehicleDraft, r: VinDecode): VehicleDraft {
  const f = r.fields || ({} as VinDecode['fields']);
  const pick = (cur: string, v?: string) => (v && String(v).trim() ? String(v).trim() : cur);
  return {
    ...d,
    year: pick(d.year, f.year),
    make: pick(d.make, f.make),
    model: pick(d.model, f.model),
    trim: pick(d.trim, f.trim),
    bodyStyle: normBodyStyle(pick(d.bodyStyle, f.body)),
    seats: pick(d.seats, f.seats),
    vehicleType: pick(d.vehicleType, f.vtype),
    engine: pick(d.engine, f.engine),
    transmission: pick(d.transmission, f.trans),
    drivetrain: normDrive(pick(d.drivetrain, f.drive)),
    fuelType: pick(d.fuelType, f.fuel),
    horsepower: pick(d.horsepower, f.hp),
    doors: pick(d.doors, f.doors),
  };
}
