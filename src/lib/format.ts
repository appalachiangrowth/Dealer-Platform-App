import type { LeadStatus, Vehicle, VehicleStatus } from './types';

export function money(v: number | string | null | undefined): string {
  const n = Number(v);
  if (v === null || v === undefined || v === '' || !Number.isFinite(n)) return '—';
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

export function miles(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—';
  return `${Number(v).toLocaleString('en-US')} mi`;
}

export function vehicleName(v: { year?: number | string | null; make?: string; model?: string; trim?: string }): string {
  return [v.year || '', v.make || '', v.model || '', v.trim || ''].join(' ').replace(/\s+/g, ' ').trim();
}

export function dateTime(iso?: string | number | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n: number) => String(n).padStart(2, '0');
  const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
  const h = d.getHours() % 12 || 12;
  return `${M} ${d.getDate()}, ${d.getFullYear()} · ${h}:${p(d.getMinutes())} ${d.getHours() >= 12 ? 'PM' : 'AM'}`;
}

/**
 * The backend stores PUBLISHED / DRAFT / SOLD. In the app (same words as the Peerless portal):
 *   For sale = PUBLISHED (on the website and feeds)
 *   Draft    = DRAFT     (saved, hidden from the website)
 *   Sold     = SOLD
 */
export const STATUS_LABEL: Record<VehicleStatus, string> = { PUBLISHED: 'For sale', DRAFT: 'Draft', SOLD: 'Sold' };
export const STATUSES: VehicleStatus[] = ['PUBLISHED', 'DRAFT', 'SOLD'];

export function cover(v: Pick<Vehicle, 'images'>): string {
  return v.images?.[0] || '';
}

/** "3 min ago", "2 h ago", "5 d ago", else the date */
export function ago(iso?: string | null): string {
  if (!iso) return 'never';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '—';
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** $1,234.56 (deals) */
export const usd = (x: number | string | null | undefined) => {
  const n = Number(x);
  return `$${(Number.isFinite(n) ? n : 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

/** "2026-12-11" → "Dec 11, 2026" */
export const day = (ymd?: string | null) => {
  if (!ymd) return '—';
  const d = new Date(`${String(ymd).slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

/** an inquiry's status in the app (same words as the portal) */
export const LEAD_STATUS: Record<LeadStatus, [string, 'info' | 'muted' | 'ok' | 'warn']> = {
  UNREAD: ['Unread', 'info'],
  READ: ['Read', 'muted'],
  REPLIED: ['Replied', 'ok'],
  CLOSED: ['Closed', 'muted'],
};
