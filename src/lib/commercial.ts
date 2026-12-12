/**
 * Commercial settings for quoting, proposals and client documents.
 *
 * These values used to be hard-coded (15% GST, 30-day validity, 20%/17% markup,
 * "QT-" numbers). The company settings screen owns them now, and this module
 * keeps a small runtime copy so pure helpers (calculateGST, quote numbering,
 * validity dates) can read them without threading props through every call.
 */

export type RoundingMode = 'none' | 'nearest_dollar' | 'nearest_ten';

export interface CommercialSettings {
  gstPercent: number;
  quoteValidityDays: number;
  quoteNumberPrefix: string;
  quoteNumberNext: number;
  defaultMarkupPercent: number;
  defaultMarginPercent: number;
  roundingMode: RoundingMode;
  showCents: boolean;
  depositPercent: number;
}

export const DEFAULT_COMMERCIAL_SETTINGS: CommercialSettings = {
  gstPercent: 15,
  quoteValidityDays: 30,
  quoteNumberPrefix: 'QT-',
  quoteNumberNext: 1000,
  defaultMarkupPercent: 20,
  defaultMarginPercent: 17,
  roundingMode: 'none',
  showCents: false,
  depositPercent: 20
};

export const ROUNDING_MODE_LABELS: Record<RoundingMode, string> = {
  none: 'Exact cents',
  nearest_dollar: 'Nearest dollar',
  nearest_ten: 'Nearest $10'
};

let activeCommercialSettings: CommercialSettings = { ...DEFAULT_COMMERCIAL_SETTINGS };

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function normalizeCommercialSettings(
  input?: Partial<CommercialSettings> | null
): CommercialSettings {
  const src = input || {};
  const rounding: RoundingMode =
    src.roundingMode === 'nearest_dollar' || src.roundingMode === 'nearest_ten' || src.roundingMode === 'none'
      ? src.roundingMode
      : DEFAULT_COMMERCIAL_SETTINGS.roundingMode;
  const rawPrefix = typeof src.quoteNumberPrefix === 'string' ? src.quoteNumberPrefix.trim() : '';
  return {
    gstPercent: clampNumber(src.gstPercent, DEFAULT_COMMERCIAL_SETTINGS.gstPercent, 0, 50),
    quoteValidityDays: Math.round(
      clampNumber(src.quoteValidityDays, DEFAULT_COMMERCIAL_SETTINGS.quoteValidityDays, 1, 365)
    ),
    quoteNumberPrefix: rawPrefix || DEFAULT_COMMERCIAL_SETTINGS.quoteNumberPrefix,
    quoteNumberNext: Math.round(
      clampNumber(src.quoteNumberNext, DEFAULT_COMMERCIAL_SETTINGS.quoteNumberNext, 1, 999999)
    ),
    defaultMarkupPercent: clampNumber(
      src.defaultMarkupPercent,
      DEFAULT_COMMERCIAL_SETTINGS.defaultMarkupPercent,
      0,
      300
    ),
    defaultMarginPercent: clampNumber(
      src.defaultMarginPercent,
      DEFAULT_COMMERCIAL_SETTINGS.defaultMarginPercent,
      0,
      95
    ),
    roundingMode: rounding,
    showCents: typeof src.showCents === 'boolean' ? src.showCents : DEFAULT_COMMERCIAL_SETTINGS.showCents,
    depositPercent: clampNumber(src.depositPercent, DEFAULT_COMMERCIAL_SETTINGS.depositPercent, 0, 100)
  };
}

/** Replaces the runtime copy. Call this whenever company settings load or save. */
export function setCommercialSettings(input?: Partial<CommercialSettings> | null): CommercialSettings {
  activeCommercialSettings = normalizeCommercialSettings(input);
  return activeCommercialSettings;
}

export function getCommercialSettings(): CommercialSettings {
  return activeCommercialSettings;
}

/** Rounds money for display and for stored totals, using the company rounding rule. */
export function roundMoney(amount: number, mode: RoundingMode = activeCommercialSettings.roundingMode): number {
  if (!Number.isFinite(amount)) return 0;
  if (mode === 'nearest_dollar') return Math.round(amount);
  if (mode === 'nearest_ten') return Math.round(amount / 10) * 10;
  return Math.round(amount * 100) / 100;
}

/** GST at the configured rate. Defaults to the company rate when none is given. */
export function calculateConfiguredGst(
  subtotal: number,
  gstPercent: number = activeCommercialSettings.gstPercent
): { subtotal: number; gst: number; total: number } {
  const rate = Number.isFinite(gstPercent) ? gstPercent : DEFAULT_COMMERCIAL_SETTINGS.gstPercent;
  const gst = Math.round(subtotal * (rate / 100) * 100) / 100;
  const total = Math.round((subtotal + gst) * 100) / 100;
  return { subtotal, gst, total };
}

/** Validity date at the configured number of days from the issue date. */
export function calculateValidityDate(
  issueDateStr?: string,
  validityDays: number = activeCommercialSettings.quoteValidityDays
): string {
  const base = issueDateStr ? new Date(issueDateStr) : new Date();
  const days = Number.isFinite(validityDays) && validityDays > 0
    ? Math.round(validityDays)
    : DEFAULT_COMMERCIAL_SETTINGS.quoteValidityDays;
  const valid = new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
  return valid.toISOString().split('T')[0];
}

export function formatQuoteNumber(
  sequence: number,
  prefix: string = activeCommercialSettings.quoteNumberPrefix
): string {
  return `${prefix}${sequence}`;
}
