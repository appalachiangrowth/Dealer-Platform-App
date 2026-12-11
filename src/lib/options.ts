import { api } from './api';

/**
 * Dropdown options and form helpers — the same lists as the Peerless Dealer Portal
 * (dealer-portal/lib/vin-check.ts, lib/vehicle-options.ts and components/VehicleForm.tsx).
 */

/** Vehicle type choices of the Add and Edit forms, in this order (a vehicle saved with another type keeps it) */
export const VEHICLE_TYPE_OPTIONS = ['Car', 'SUV', 'Truck', 'Van', 'Commercial Truck', 'Bus', 'RV / Camper', 'Trailer', 'Specialty / Off-Road', 'Motorcycle', 'Other'];
/** @deprecated older name of VEHICLE_TYPE_OPTIONS */
export const VEHICLE_TYPES = VEHICLE_TYPE_OPTIONS;

/** body styles offered in the forms ("Pickup Truck" is now "Truck") */
export const BODY_STYLES = ['SUV', 'Sedan', 'Truck', 'Hatchback', 'Coupe', 'Convertible', 'Wagon', 'Minivan', 'Van / Passenger Van', 'Cargo Van', 'Other'];

/** older vehicles saved as "Pickup Truck" / "Pickup" show (and save) as "Truck" (the backend does the same) */
export const normBodyStyle = (v: unknown) => {
  const s = String(v ?? '').trim();
  return /^pick[\s-]?up(\s+truck)?$/i.test(s) ? 'Truck' : s;
};

/** drivetrains offered in the Add and Edit forms (the VIN decoder and AI use the same names) */
export const DRIVETRAINS = ['Front-Wheel Drive', 'Rear-Wheel Drive', 'All-Wheel Drive', 'Four-Wheel Drive', 'Two-Wheel Drive'];

/** short / older drivetrain values (FWD, 2WD, 4x4 …) show and save as one of DRIVETRAINS; anything else stays as it is */
export const normDrive = (v: unknown) => {
  const s = String(v ?? '').trim();
  const x = s.toLowerCase();
  if (!x) return '';
  if (/^(awd|all[\s-]?wheel( drive)?)$/.test(x)) return 'All-Wheel Drive';
  if (/^(4wd|4x4|4-?wheel( drive)?|four[\s-]?wheel( drive)?)$/.test(x)) return 'Four-Wheel Drive';
  if (/^(fwd|front[\s-]?wheel( drive)?)$/.test(x)) return 'Front-Wheel Drive';
  if (/^(rwd|rear[\s-]?wheel( drive)?)$/.test(x)) return 'Rear-Wheel Drive';
  if (/^(2wd|4x2|2-?wheel( drive)?|two[\s-]?wheel( drive)?( \(2wd\))?)$/.test(x)) return 'Two-Wheel Drive';
  return s;
};

export const CONDITIONS = ['Used', 'New', 'Rebuilt', 'Salvage'];
export const FUEL_TYPES = ['Gasoline', 'Diesel', 'Hybrid', 'Electric', 'Natural Gas', 'E-85 / Gasoline', 'Gasoline / Natural Gas', 'Propane', 'Flex Fuel', 'Hydrogen', 'Plugin Hybrid'];
export const TRANSMISSIONS = [
  'Automatic', 'Manual', 'CVT', 'IVT',
  '3 Speed', '3 Speed Auto', '3 Speed Manual', '4 Speed', '4 Speed Automatic', '4 Speed Manual', '5 Speed', '5 Speed Automatic', '5 Speed Manual',
  '6 Speed', '6 Speed Automatic', '6 Speed Manual', '7 Speed', '7 Speed Automatic', '7 Speed Manual', '8 Speed Automatic', '8 Speed Manual',
  '9 Speed Automatic', '9 Speed Manual', '10 Speed', '13 Speed Manual', '15 Speed', '18 Speed',
];
export const COLORS = [
  'Alum', 'Arctic Metallic', 'Beige', 'Black', 'Blue', 'Bronze', 'Brown', 'Burgundy', 'Champagne', 'Charcoal', 'Copper', 'Cream', 'Dark Blue', 'Dark Green',
  'Gold', 'Gray', 'Green', 'Light Blue', 'Light Green', 'Magnesium', 'Maroon', 'Matte Black', 'Orange', 'Pearl White', 'Pewter', 'Pink', 'Purple', 'Red',
  'Saddle', 'Sand', 'Silver', 'Spruce Green', 'Tan', 'Teal', 'White', 'Yellow',
];
export const EXTERIOR_COLORS = COLORS;
export const INTERIOR_COLORS = COLORS;
export const CERTIFIED = ['Yes', 'No'];

/** Max text lengths accepted by the backend (backend/src/vehicles/vehicle.fields.ts → VEHICLE_TEXT). */
export const MAXLEN = {
  title: 200, metaTitle: 200, metaDescription: 320,
  make: 60, model: 80, trim: 80, vehicleType: 40, bodyStyle: 40, condition: 20, stockNumber: 40, vin: 17,
  exteriorColor: 60, interiorColor: 60, engine: 80, horsepower: 20, doors: 10, drivetrain: 60, transmission: 60, fuelType: 40,
  mpg: 40, fuelTank: 20, seats: 10, owners: 10, accidents: 10, dealLabel: 80, slug: 80, description: 8000,
} as const;

/* ---------------- duplicate stock number (published vehicles; trimmed, case-insensitive) ---------------- */
export type StockDup = { message: string; vehicle: { id: string; name: string; status: string; year?: number | string | null; make?: string | null; model?: string | null } };

/** "2019 Honda Accord": year, make and model only (never the trim) */
export const yearMakeModel = (vehicle: object | null | undefined) => {
  const v = (vehicle ?? {}) as { year?: unknown; make?: unknown; model?: unknown };
  return [v.year, v.make, v.model].map((x) => String(x ?? '').trim()).filter(Boolean).join(' ');
};

/** the error under Stock number: names the other vehicle by year, make and model (no trim) */
export const stockInUse = (stock: string, v: object | null | undefined) => {
  const ymm = yearMakeModel(v);
  return `Stock number ${stock} is already assigned to ${ymm ? `a ${ymm}` : 'another vehicle'}. Please enter a different stock number to proceed.`;
};
/** matches the stock number error from the API (current and older wording) */
export const STOCK_TAKEN_RE = /^Stock number .* is already (in use|assigned)/;

/** GET /dealer/vehicles/stock-check — null = the stock number is free (or the check could not run; the API checks again when publishing) */
export async function checkStock(stock: string, exceptId?: string): Promise<StockDup | null> {
  const s = String(stock ?? '').trim();
  if (!s) return null;
  try {
    const r = await api<{ stock: string; status: 'none' | 'active'; vehicle: StockDup['vehicle'] | null }>(
      `/dealer/vehicles/stock-check?stock=${encodeURIComponent(s)}${exceptId ? `&id=${encodeURIComponent(exceptId)}` : ''}`,
    );
    if (r.status !== 'active' || !r.vehicle) return null;
    return { message: stockInUse(s, r.vehicle), vehicle: r.vehicle };
  } catch {
    return null;
  }
}

/* ---------------- Facebook Marketplace (dealer-portal/lib/marketplace.ts) ---------------- */
/** the vehicle fields a Marketplace listing needs (the backend checks the same before it publishes) */
export function mpMissing(v: Record<string, unknown> | null | undefined): string[] {
  const filled = (x: unknown) => String(x ?? '').trim() !== '';
  if (!v) return ['Year', 'Make', 'Model', 'Price', 'Photos', 'Mileage', 'Body style', 'Exterior color', 'Interior color'];
  const out: string[] = [];
  const year = Number(v.year);
  if (!(year >= 1900 && year <= new Date().getFullYear() + 2)) out.push('Year');
  if (!filled(v.make)) out.push('Make');
  if (!filled(v.model)) out.push('Model');
  if (!(Number(String(v.price ?? '').replace(/[^0-9.]/g, '')) > 0)) out.push('Price');
  const imgs = Array.isArray(v.images) ? v.images.filter(filled) : [];
  if (!imgs.length) out.push('Photos');
  // Marketplace does not take 0 miles: the mileage must be a number above 0
  if (!(Number(String(v.mileage ?? '').replace(/[,\s]/g, '')) > 0)) out.push('Mileage');
  if (!filled(v.bodyStyle) && !filled(v.vehicleType)) out.push('Body style');
  if (!filled(v.exteriorColor)) out.push('Exterior color');
  if (!filled(v.interiorColor)) out.push('Interior color');
  return out;
}

/* ---------------- new-vehicle defaults (Business details) ---------------- */
export type VehicleDefaults = { processingFee: number | null; dealer: { name?: string; city?: string; state?: string; phone?: string } };
/**
 * GET /dealer/vehicles/defaults — the dealership's Default processing fee (pre-filled in every new vehicle; each
 * vehicle can change it, it is never added to the CarGurus price) and the dealership for the description.
 * Older servers without the endpoint: no defaults.
 */
export async function vehicleDefaults(): Promise<VehicleDefaults> {
  try {
    const r = await api<Partial<VehicleDefaults>>('/dealer/vehicles/defaults');
    const fee = Number(r?.processingFee) || 0;
    return { processingFee: fee > 0 ? fee : null, dealer: r?.dealer || {} };
  } catch {
    return { processingFee: null, dealer: {} };
  }
}
