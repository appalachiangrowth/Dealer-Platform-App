/**
 * Colors of the Peerless web Dealer Portal (dealer-portal/components/DealerShell.tsx, components/ui.tsx,
 * components/ai/aqStyles.ts and app/globals.css), so the app looks the same as the portal on a phone.
 */
export const C = {
  /** page background (globals.css: #f4f6fb) */
  bg: '#F4F6FB',
  card: '#FFFFFF',
  /** slate-900 */
  ink: '#0F172A',
  /** slate-700 */
  text: '#334155',
  /** slate-500 */
  muted: '#64748B',
  /** slate-400 */
  faint: '#94A3B8',
  /** card borders: slate-200 / #E5E9F0 */
  line: '#E5E9F0',
  /** input borders: slate-300 */
  lineStrong: '#CBD5E1',
  /** soft row separators: slate-100 */
  lineSoft: '#F1F5F9',
  /** buttons (blue-700) */
  primary: '#1D4ED8',
  /** sidebar "Add vehicle" button, focus rings (blue-600) */
  blue: '#2563EB',
  primarySoft: '#EFF6FF',
  navy: '#0F172A',
  ok: '#15803D',
  okSoft: '#ECFDF5',
  /** "Publish vehicle" green */
  green: '#16A34A',
  /** header "+" button (emerald-500) */
  emerald: '#10B981',
  warn: '#B45309',
  warnSoft: '#FFFBEB',
  bad: '#B91C1C',
  badSoft: '#FEF2F2',
  violet: '#6D28D9',
  violetSoft: '#F5F3FF',
  fb: '#1877F2',
} as const;

/** the web portal's sidebar (DealerShell) */
export const NAV = {
  bg: '#0F172A',
  border: '#1E293B',
  hover: '#1E293B',
  active: '#1E3A8A',
  text: '#CBD5E1',
  muted: '#94A3B8',
  sub: '#334155',
  link: '#93C5FD',
  live: '#22C55E',
} as const;

/** radii: rounded-lg (buttons, inputs), rounded-xl, rounded-2xl (cards) */
export const R = { sm: 8, md: 12, lg: 16 } as const;

/** shadow-sm of the web cards */
export const SHADOW = {
  shadowColor: '#0F172A',
  shadowOpacity: 0.05,
  shadowRadius: 2,
  shadowOffset: { width: 0, height: 1 },
  elevation: 1,
} as const;
