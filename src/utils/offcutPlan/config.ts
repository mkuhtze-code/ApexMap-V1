import { DEFAULT_ROOF_SHEET_SPEC } from '../../constants/roofSheetSpec';
import type {
  OffcutConfig,
  OffcutLayAttempt,
  OffcutLayRule,
  OffcutPriority,
  OffcutProfileRule
} from '../../types/offcutPlan';

export const OFFCUT_FLASHING_NOTICE =
  'Flashings cannot come from profiled roof offcuts. Use flat coil or flat sheet for flashing blanks.';

export const OFFCUT_PLAN_LIMITS = [
  'Sheets are formed to the cut length unless stocked lengths are set for the profile.',
  'Offcuts are reused before new sheets by default. A per-job site override can change the start face, access side, weather or wind; the plan records the reason.',
  'Minimum keep size applies to both length and width (default 300 mm). Shorter or narrower pieces are scrap.',
  'A kept offcut is used on the next face first. If not needed there, reuse later in the same plan counts as same-day reuse. Unused pieces at or above the minimum size stay as spares. The plan does not model calendar days.',
  'Hidden-fixing profiles (for example tray profiles) start at the first sheet on one end and lay one direction across the face. The first sheet sets the line for the whole face. Mid-face starts and back-lay are not allowed.',
  'Long-run (pierced or exposed fixing) profiles may back-lay from a full sheet part way along the face and work out to the ends.',
  'Hip offcuts carry to the opposite hip on the next face in install order, face to face, when the profile and pitch match. The last face does not wrap back to the first face. Offcuts reuse later only as same-day reuse, or stay as spares.',
  'Kept offcuts reuse only within the same material, gauge, profile, direction and lap edge.',
  'The plan is deterministic. It is a practical nested plan, not a proven global optimum.'
];

export const OFFCUT_PRIORITY_DEFAULT: OffcutPriority = 'offcuts_first';

/** Defaults used when the owner has not set a value in Company settings. */
export const DEFAULT_OFFCUT_CONFIG: OffcutConfig = {
  enabled: true,
  priority: OFFCUT_PRIORITY_DEFAULT,
  minKeepMm: 300,
  kerfMm: 3,
  endLapMm: Math.round(DEFAULT_ROOF_SHEET_SPEC.endLap * 1000),
  overhangMm: Math.round(DEFAULT_ROOF_SHEET_SPEC.overhang * 1000),
  profiles: {
    corrugate_762: { layRule: 'long_run', symmetric: true, stockLengthsMm: [], backLayAllowed: true },
    corrugate: { layRule: 'long_run', symmetric: true, stockLengthsMm: [], backLayAllowed: true },
    trapezoidal_5rib: { layRule: 'long_run', symmetric: false, stockLengthsMm: [], backLayAllowed: true },
    trapezoidal: { layRule: 'long_run', symmetric: false, stockLengthsMm: [], backLayAllowed: true },
    commercial_6rib: { layRule: 'long_run', symmetric: false, stockLengthsMm: [], backLayAllowed: true },
    trimdek_monodeck: { layRule: 'long_run', symmetric: false, stockLengthsMm: [], backLayAllowed: true },
    standing_seam: { layRule: 'hidden_fixing', symmetric: false, stockLengthsMm: [], backLayAllowed: false },
    '*': { layRule: 'long_run', symmetric: false, stockLengthsMm: [], backLayAllowed: true }
  }
};

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function cleanStockLengths(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  const list = value
    .map((n) => Math.round(Number(n)))
    .filter((n) => Number.isFinite(n) && n >= 300 && n <= 20000);
  return Array.from(new Set(list)).sort((a, b) => a - b);
}

function cleanProfileRule(raw: unknown, base: OffcutProfileRule): OffcutProfileRule {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<OffcutProfileRule>;
  const layRule =
    src.layRule === 'hidden_fixing' || src.layRule === 'long_run'
      ? src.layRule
      : base.layRule || 'long_run';
  const rule: OffcutProfileRule = {
    layRule,
    symmetric: typeof src.symmetric === 'boolean' ? src.symmetric : base.symmetric,
    stockLengthsMm: Array.isArray(src.stockLengthsMm)
      ? cleanStockLengths(src.stockLengthsMm)
      : [...(base.stockLengthsMm || [])]
  };
  const lap = src.lapEdgeMm === undefined || src.lapEdgeMm === null ? base.lapEdgeMm : clampNumber(src.lapEdgeMm, base.lapEdgeMm ?? 0, 0, 600);
  if (lap !== undefined) rule.lapEdgeMm = lap;
  const backLay = layRule === 'hidden_fixing'
    ? false
    : typeof src.backLayAllowed === 'boolean'
    ? src.backLayAllowed
    : base.backLayAllowed;
  if (backLay !== undefined) rule.backLayAllowed = backLay;
  if (src.kerfMm !== undefined) rule.kerfMm = Math.round(clampNumber(src.kerfMm, 0, 0, 30) * 10) / 10;
  else if (base.kerfMm !== undefined) rule.kerfMm = base.kerfMm;
  if (src.minKeepLengthMm !== undefined) rule.minKeepLengthMm = Math.round(clampNumber(src.minKeepLengthMm, 300, 0, 2000));
  else if (base.minKeepLengthMm !== undefined) rule.minKeepLengthMm = base.minKeepLengthMm;
  if (src.minKeepWidthMm !== undefined) rule.minKeepWidthMm = Math.round(clampNumber(src.minKeepWidthMm, 300, 0, 2000));
  else if (base.minKeepWidthMm !== undefined) rule.minKeepWidthMm = base.minKeepWidthMm;
  return rule;
}

/** Additive read. Old settings without an offcut block get the safe defaults. */
export function normalizeOffcutConfig(raw?: unknown): OffcutConfig {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<OffcutConfig>;
  const profiles: Record<string, OffcutProfileRule> = {};
  const keys = new Set([
    ...Object.keys(DEFAULT_OFFCUT_CONFIG.profiles),
    ...(src.profiles && typeof src.profiles === 'object' ? Object.keys(src.profiles) : [])
  ]);
  keys.forEach((key) => {
    const base = DEFAULT_OFFCUT_CONFIG.profiles[key] || DEFAULT_OFFCUT_CONFIG.profiles['*'];
    const input = src.profiles && typeof src.profiles === 'object' ? (src.profiles as Record<string, unknown>)[key] : undefined;
    profiles[key] = cleanProfileRule(input, base);
  });
  const priority: OffcutPriority =
    src.priority === 'site_first' || src.priority === 'offcuts_first'
      ? src.priority
      : DEFAULT_OFFCUT_CONFIG.priority;
  const minKeepMm = Math.round(clampNumber(src.minKeepMm, DEFAULT_OFFCUT_CONFIG.minKeepMm, 0, 2000));
  // Separate length/width limits are only stored when set (for example by a profile).
  // Otherwise both follow minKeepMm so the single company setting keeps working.
  const minKeepLengthMm =
    src.minKeepLengthMm !== undefined
      ? Math.round(clampNumber(src.minKeepLengthMm, minKeepMm, 0, 2000))
      : undefined;
  const minKeepWidthMm =
    src.minKeepWidthMm !== undefined
      ? Math.round(clampNumber(src.minKeepWidthMm, minKeepMm, 0, 2000))
      : undefined;
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_OFFCUT_CONFIG.enabled,
    priority,
    minKeepMm,
    ...(minKeepLengthMm !== undefined ? { minKeepLengthMm } : {}),
    ...(minKeepWidthMm !== undefined ? { minKeepWidthMm } : {}),
    kerfMm: Math.round(clampNumber(src.kerfMm, DEFAULT_OFFCUT_CONFIG.kerfMm, 0, 30) * 10) / 10,
    endLapMm: Math.round(clampNumber(src.endLapMm, DEFAULT_OFFCUT_CONFIG.endLapMm, 0, 600)),
    overhangMm: Math.round(clampNumber(src.overhangMm, DEFAULT_OFFCUT_CONFIG.overhangMm, 0, 300)),
    profiles
  };
}

export function validateOffcutConfig(config: OffcutConfig): string[] {
  const errors: string[] = [];
  if (config.priority !== 'offcuts_first' && config.priority !== 'site_first') {
    errors.push('Offcut priority must be offcuts_first or site_first.');
  }
  if (!Number.isFinite(config.minKeepMm) || config.minKeepMm < 0 || config.minKeepMm > 2000) {
    errors.push('Offcut minimum keep length must be between 0 and 2000 mm.');
  }
  if (!Number.isFinite(config.kerfMm) || config.kerfMm < 0 || config.kerfMm > 30) {
    errors.push('Offcut kerf must be between 0 and 30 mm.');
  }
  if (!Number.isFinite(config.endLapMm) || config.endLapMm < 0 || config.endLapMm > 600) {
    errors.push('Offcut end lap must be between 0 and 600 mm.');
  }
  if (!Number.isFinite(config.overhangMm) || config.overhangMm < 0 || config.overhangMm > 300) {
    errors.push('Offcut overhang must be between 0 and 300 mm.');
  }
  Object.entries(config.profiles || {}).forEach(([key, rule]) => {
    (rule.stockLengthsMm || []).forEach((n) => {
      if (!Number.isFinite(n) || n < 300 || n > 20000) {
        errors.push(`Stock length for ${key} must be between 300 and 20000 mm.`);
      }
    });
  });
  return errors;
}

/** Resolve the profile rule used for one roof profile. */
export function resolveProfileRule(
  config: OffcutConfig,
  profileKey?: string
): OffcutProfileRule {
  const profiles = config.profiles || {};
  let rule: OffcutProfileRule | undefined;
  if (profileKey && profiles[profileKey]) rule = profiles[profileKey];
  if (!rule) {
    const wildcard = profiles['*'] || DEFAULT_OFFCUT_CONFIG.profiles['*'];
    if (profileKey) {
      const lower = profileKey.toLowerCase();
      const found = Object.keys(profiles).find(
        (k) => k !== '*' && lower.includes(k.toLowerCase())
      );
      if (found) rule = profiles[found];
    }
    if (!rule) rule = wildcard;
  }
  return {
    ...rule,
    layRule: rule.layRule === 'hidden_fixing' ? 'hidden_fixing' : 'long_run'
  };
}

/** Map the roof profile family to the offcut profile settings key. */
export function offcutProfileKeyForFamily(family?: string | null): string {
  const lower = (family || '').trim().toLowerCase();
  if (lower === 'standing_seam' || lower.includes('standing seam') || lower.includes('tray')) {
    return 'standing_seam';
  }
  if (lower === 'trapezoidal' || lower.includes('trapezoid') || lower.includes('plumbdeck')) {
    return 'trapezoidal_5rib';
  }
  return 'corrugate_762';
}

export function resolveLayRule(config: OffcutConfig, profileKey?: string): OffcutLayRule {
  return resolveProfileRule(config, profileKey).layRule || 'long_run';
}

/** Plain statement of the profile lay rule for the plan. */
export function describeLayRule(
  layRule: OffcutLayRule,
  profileKey?: string,
  backLayAllowed?: boolean
): string {
  const key = profileKey || 'profile';
  if (layRule === 'hidden_fixing') {
    return `Hidden-fixing profile ${key}: start at the first sheet on one end and lay one direction across the face. The first sheet sets the line for the whole face. Mid-face starts and back-lay are refused.`;
  }
  if (backLayAllowed === false) {
    return `Long-run profile ${key}: back-lay from a full sheet is switched off for this profile. Start at one end and lay one direction across the face.`;
  }
  return `Long-run profile ${key}: back-lay from a full sheet part way along the face is allowed. Lay one direction across the face from the chosen start.`;
}

/** Check a requested lay start. Hidden fixing refuses mid-face starts and back-lay. */
export function validateLayAttempt(
  layRule: OffcutLayRule,
  attempt: OffcutLayAttempt | undefined,
  profileKey?: string,
  backLayAllowed?: boolean
): { allowed: boolean; warning?: string } {
  if (!attempt || attempt === 'first_sheet') return { allowed: true };
  if (layRule === 'long_run') {
    if (attempt === 'back_lay' && backLayAllowed === false) {
      return {
        allowed: false,
        warning: `Long-run profile ${profileKey || 'profile'}: refused back-lay. Back-lay is switched off for this profile. Start at the first sheet on one end and lay one direction.`
      };
    }
    return { allowed: true };
  }
  const what = attempt === 'back_lay' ? 'back-lay' : 'mid-face start';
  return {
    allowed: false,
    warning: `Hidden-fixing profile ${profileKey || 'profile'}: refused ${what}. Start at the first sheet on one end and lay one direction; mid-face starts and back-lay are not allowed.`
  };
}
