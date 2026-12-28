/**
 * Dark-Bench Precision Field Instrument UI Tokens (legacy)
 * -------------------------------------------------------
 * Kept for screens that have not moved to Site Office Light v2 yet.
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
/* Site Office Light v2 (Paper & Ink) tokens                           */
/* See docs/apex-design-language.md. Use these on new and converted    */
/* screens. BENCH_* above stays until the last dark screen moves.      */
/* ------------------------------------------------------------------ */

export const UI_SPACING = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48
} as const;

export const UI_RADIUS = {
  chip: 'rounded',
  control: 'rounded-md',
  card: 'rounded-lg',
  panel: 'rounded-xl',
  sheet: 'rounded-t-xl'
} as const;

export const UI_TOUCH = {
  minPx: 44,
  button: 'h-11 md:h-9',
  phonePrimary: 'h-12',
  icon: 'h-11 w-11 md:h-8 md:w-8',
  row: 'min-h-[44px]',
  mobileRow: 'min-h-[48px]'
} as const;

export const UI_SURFACES = {
  page: 'bg-paper',
  card: 'bg-surface',
  raised: 'bg-raised',
  sunken: 'bg-sunken',
  graphite: 'bg-graphite'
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

export const UI_ELEVATION = {
  overlay: 'shadow-[0_8px_24px_rgba(20,23,26,0.10)]',
  scrim: 'bg-ink/40'
} as const;

export const UI_FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt focus-visible:ring-offset-2 focus-visible:ring-offset-paper';

export const UI_SAFE_AREA = {
  top: 'pt-[var(--safe-area-top)]',
  bottomBar: 'pb-[var(--safe-area-bottom)]',
  bottomSheet: 'pb-[max(16px,var(--safe-area-bottom))]',
  mobileMainOffset: 'pb-[calc(var(--shell-dock-height)+var(--safe-area-bottom))]'
} as const;

export const UI_TYPE = {
  micro: 'text-[11px] font-semibold uppercase leading-[14px] tracking-wide',
  meta: 'text-xs leading-4',
  bodySmall: 'text-[13px] leading-[18px]',
  body: 'text-sm leading-5',
  control: 'text-sm font-semibold leading-5',
  cardTitle: 'text-sm font-semibold leading-5',
  section: 'text-xl font-semibold leading-[26px]',
  page: 'text-[22px] font-bold leading-7 md:text-2xl md:leading-[30px]',
  job: 'text-2xl font-bold leading-[30px] md:text-[32px] md:leading-[38px]',
  figure: 'font-mono text-[32px] font-medium leading-9 tabular-nums',
  stat: 'font-mono text-2xl font-medium leading-7 tabular-nums'
} as const;

export const UI_STATUS = {
  neutral: { chip: 'bg-sunken text-ink-2', dot: 'bg-muted' },
  blocked: { chip: 'bg-danger-tint text-danger', dot: 'bg-danger' },
  due: { chip: 'bg-warning-tint text-warning', dot: 'bg-warning' },
  done: { chip: 'bg-success-tint text-success', dot: 'bg-success' },
  info: { chip: 'bg-cobalt-tint text-cobalt', dot: 'bg-cobalt' }
} as const;

export type UiStatusTone = keyof typeof UI_STATUS;
