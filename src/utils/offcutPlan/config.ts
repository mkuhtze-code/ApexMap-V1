import type { OffcutConfig, OffcutPriority, OffcutProfileRule } from '../../types/offcutPlan';

export const OFFCUT_FLASHING_NOTICE =
  'Flashings cannot come from profiled roof offcuts. Use flat coil or flat sheet for flashing blanks.';

export const OFFCUT_PLAN_LIMITS = [
  'Sheets are formed to the cut length unless stocked lengths are set for the profile.',
  'Offcuts are reused before new sheets by default. A per-job site override can change the start face, access side, weather or wind; the plan records the reason.',
  'Minimum keep size applies to both length and width (default 300 mm). Shorter or narrower pieces are scrap.',
  'A kept offcut is used on the next face first. If not needed there, reuse later in the same plan counts as same-day reuse. Unused pieces at or above the minimum size stay as spares. The plan does not model calendar days.',
  'Hip offcuts carry to the opposite hip on the next face in install order when the profile and pitch match.',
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
  endLapMm: 150,
  overhangMm: 50,
  profiles: {
    corrugate_762: { symmetric: true, stockLengthsMm: [] },
    corrugate: { symmetric: true, stockLengthsMm: [] },
    trapezoidal_5rib: { symmetric: false, stockLengthsMm: [] },
    trapezoidal: { symmetric: false, stockLengthsMm: [] },
    commercial_6rib: { symmetric: false, stockLengthsMm: [] },
    trimdek_monodeck: { symmetric: false, stockLengthsMm: [] },
    standing_seam: { symmetric: false, stockLengthsMm: [] },
    '*': { symmetric: false, stockLengthsMm: [] }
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
  const rule: OffcutProfileRule = {
    symmetric: typeof src.symmetric === 'boolean' ? src.symmetric : base.symmetric,
    stockLengthsMm: Array.isArray(src.stockLengthsMm)
      ? cleanStockLengths(src.stockLengthsMm)
      : [...(base.stockLengthsMm || [])]
  };
  const lap = src.lapEdgeMm === undefined || src.lapEdgeMm === null ? base.lapEdgeMm : clampNumber(src.lapEdgeMm, base.lapEdgeMm ?? 0, 0, 600);
  if (lap !== undefined) rule.lapEdgeMm = lap;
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
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_OFFCUT_CONFIG.enabled,
    priority,
    minKeepMm: Math.round(clampNumber(src.minKeepMm, DEFAULT_OFFCUT_CONFIG.minKeepMm, 0, 2000)),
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
  if (profileKey && profiles[profileKey]) return profiles[profileKey];
  const wildcard = profiles['*'] || DEFAULT_OFFCUT_CONFIG.profiles['*'];
  if (profileKey) {
    const lower = profileKey.toLowerCase();
    const found = Object.keys(profiles).find((k) => k !== '*' && lower.includes(k.toLowerCase()));
    if (found) return profiles[found];
  }
  return wildcard;
}
