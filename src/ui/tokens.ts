/**
 * Dark-Bench Precision Field Instrument UI Tokens
 * ----------------------------------------------
 * Shared constants and class helpers enforcing 4/8/12/16 spacing rhythm,
 * crisp 1px hairline borders, 3-step surface elevation, high-contrast
 * outdoor legibility, >=44px mobile touch hitboxes, and safe-area offsets.
 */

export const BENCH_SPACING = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 24
} as const;

export const BENCH_RADIUS = {
  control: 'rounded-lg',
  card: 'rounded-xl',
  sheet: 'rounded-t-2xl sm:rounded-2xl',
  modal: 'rounded-2xl',
  pill: 'rounded-full'
} as const;

export const BENCH_TOUCH = {
  minPx: 44,
  button: 'min-h-[44px] min-w-[44px]',
  row: 'min-h-[52px]',
  compactOnDesktopButton: 'min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0'
} as const;

export const BENCH_Z = {
  canvas: 0,
  hud: 20,
  chrome: 30,
  bottomRail: 40,
  sheet: 50,
  picker: 70,
  fullscreen: 75,
  toast: 85
} as const;

export const BENCH_SURFACES = {
  canvas: 'bg-[var(--bench-canvas)]',
  chrome: 'bg-[var(--bench-chrome)]',
  surface: 'bg-[var(--bench-surface)]',
  elevated: 'bg-[var(--bench-elevated)]',
  input: 'bg-[var(--bench-input)]'
} as const;

export const BENCH_BORDERS = {
  hairline: 'border-[color:var(--bench-border)]',
  subtle: 'border-[color:var(--bench-border-subtle)]',
  active: 'border-[color:var(--bench-border-active)]'
} as const;

export const BENCH_TEXT = {
  primary: 'text-[var(--bench-text-primary)]',
  secondary: 'text-[var(--bench-text-secondary)]',
  muted: 'text-[var(--bench-text-muted)]',
  numeric: 'font-mono tabular-nums'
} as const;

export const BENCH_SAFE_AREA = {
  top: 'pt-[env(safe-area-inset-top)]',
  bottom: 'pb-[max(6px,env(safe-area-inset-bottom))]',
  bottomSheet: 'pb-[max(16px,env(safe-area-inset-bottom))]',
  mobileMainOffset: 'pb-[calc(58px+env(safe-area-inset-bottom))]'
} as const;

export const BENCH_FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--bench-chrome)]';

/* ------------------------------------------------------------------ */
/* Site Office Light tokens (docs/DESIGN_SPEC.md)                      */
/* Use these on migrated screens. BENCH_* above stays for dark screens */
/* until the last one moves.                                           */
/* ------------------------------------------------------------------ */

export const UI_SURFACES = {
  page: 'bg-paper',
  card: 'bg-surface',
  raised: 'bg-raised',
  sunken: 'bg-sunken'
} as const;

export const UI_BORDERS = {
  line: 'border-line',
  strong: 'border-line-strong',
  active: 'border-cobalt'
} as const;

export const UI_TEXT = {
  primary: 'text-ink',
  secondary: 'text-ink-2',
  muted: 'text-muted',
  numeric: 'font-mono tabular-nums'
} as const;

export const UI_STATE = {
  danger: 'text-danger',
  warning: 'text-warning',
  success: 'text-success'
} as const;

export const UI_FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284c7] focus-visible:ring-offset-2 focus-visible:ring-offset-paper';

export const UI_TOUCH = {
  minPx: 44,
  button: 'min-h-[44px] min-w-[44px]',
  row: 'min-h-[44px]',
  mobileRow: 'min-h-[48px]'
} as const;

export const UI_RADIUS = {
  control: 'rounded',
  card: 'rounded-md',
  panel: 'rounded-lg'
} as const;
