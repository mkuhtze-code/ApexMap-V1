import { FlashingProfile } from '../types/crm';
import {
  AssignableRoofLine,
  FlashingRebuildConflict,
  FlashingRule,
  FlashingRuleContext,
  FlashingRuleSet,
  RoofAsset,
  RoofFlashingAssignment,
  RoofLineFlashingKind,
  RoofProfileFamily,
  WindZoneCode
} from '../types/exactRoofing';
import {
  extractAssignmentFlashingSpecs,
  findMatchingCategoryRank,
  getDefaultMitreNotes
} from './exactRoofingFlashingBridge';

export const FLASHING_RULES_STORAGE_KEY = 'apexmap.flashingRuleSet.v1';

const WIND_ZONE_ORDER: WindZoneCode[] = ['L', 'M', 'H', 'VH', 'EH'];

let inMemoryRuleSetStore: string | null = null;

function windIndex(code: WindZoneCode): number {
  const idx = WIND_ZONE_ORDER.indexOf(code);
  return idx >= 0 ? idx : 1;
}

export function normalizeWindZoneCode(raw?: string | null): WindZoneCode {
  if (!raw) return 'M';
  const trimmed = raw.trim().toUpperCase();
  if (trimmed === 'L' || trimmed === 'M' || trimmed === 'H' || trimmed === 'VH' || trimmed === 'EH') {
    return trimmed;
  }
  const lower = raw.trim().toLowerCase();
  if (lower.includes('extra') || lower === 'sed' || lower.includes('specific')) return 'EH';
  if (lower.includes('very')) return 'VH';
  if (lower.includes('high')) return 'H';
  if (lower.includes('med')) return 'M';
  if (lower.includes('low')) return 'L';
  return 'H';
}

export function normalizeProfileFamily(raw?: string | null): Exclude<RoofProfileFamily, '*'> {
  const lower = (raw || '').trim().toLowerCase();
  if (lower === 'trapezoidal') return 'trapezoidal';
  if (lower === 'standing_seam') return 'standing_seam';
  if (lower === 'corrugate') return 'corrugate';
  if (/standing\s*seam|super\s*seam|snaplock|euro\s*tray|tray/.test(lower)) {
    return 'standing_seam';
  }
  if (/trapezoid|plumbdeck|trimform|5-?rib|rib/.test(lower)) {
    return 'trapezoidal';
  }
  return 'corrugate';
}

function buildSeedRulesForFamily(
  profileFamily: Exclude<RoofProfileFamily, '*'>,
  basePriority: number
): FlashingRule[] {
  const famTag =
    profileFamily === 'corrugate'
      ? 'cor'
      : profileFamily === 'trapezoidal'
      ? 'trap'
      : 'ss';

  return [
    {
      id: `seed-${famTag}-ridge-lm`,
      label: `${profileFamily} Ridge L–M (Standard)`,
      enabled: true,
      profileFamily,
      lineKind: 'ridge',
      windMin: 'L',
      windMax: 'M',
      ventedRidge: 'none',
      libraryProfileId: 'preset-ventilated-ridge',
      productCode: 'RIDGE-150',
      coverMm: 150,
      priority: basePriority + 10,
      preferredStickMm: 2400,
      maxStickMm: 3000,
      joinAllowanceMm: 150,
      endAllowanceMm: 30,
      shopNotes: '150mm cover; soft-edge wings, 150mm lap, 30mm end turn.'
    },
    {
      id: `seed-${famTag}-ridge-heh`,
      label: `${profileFamily} Ridge H–EH (High Wind)`,
      enabled: true,
      profileFamily,
      lineKind: 'ridge',
      windMin: 'H',
      windMax: 'EH',
      ventedRidge: 'none',
      libraryProfileId: 'preset-ventilated-ridge',
      productCode: 'RIDGE-200',
      coverMm: 200,
      priority: basePriority + 10,
      preferredStickMm: 2400,
      maxStickMm: 3000,
      joinAllowanceMm: 150,
      endAllowanceMm: 30,
      shopNotes: '200mm cover H-EH wind; soft-edge wings, 150mm lap, 30mm end turn.'
    },
    {
      id: `seed-${famTag}-ridge-rv10p`,
      label: `${profileFamily} Vented Ridge RV10P`,
      enabled: true,
      profileFamily,
      lineKind: 'ridge',
      windMin: null,
      windMax: null,
      ventedRidge: 'RV10P',
      libraryProfileId: 'preset-ventilated-ridge',
      productCode: 'RIDGE-RV10P',
      coverMm: 200,
      priority: basePriority + 20,
      preferredStickMm: 2400,
      maxStickMm: 3000,
      joinAllowanceMm: 150,
      endAllowanceMm: 30,
      shopNotes: 'RV10P vented ridge kit; 10mm free vent gap, 150mm lap, 30mm end turn.'
    },
    {
      id: `seed-${famTag}-hip`,
      label: `${profileFamily} Hip Cap`,
      enabled: true,
      profileFamily,
      lineKind: 'hip',
      windMin: null,
      windMax: null,
      ventedRidge: null,
      libraryProfileId: 'preset-ventilated-ridge',
      productCode: 'HIP-150',
      coverMm: 150,
      priority: basePriority + 5,
      preferredStickMm: 2400,
      maxStickMm: 3000,
      joinAllowanceMm: 150,
      endAllowanceMm: 30,
      shopNotes: 'Mitre hip cap at ridge; 150mm lap joins and 30mm stop-end turn.'
    },
    {
      id: `seed-${famTag}-valley`,
      label: `${profileFamily} Valley Trough`,
      enabled: true,
      profileFamily,
      lineKind: 'valley',
      windMin: null,
      windMax: null,
      ventedRidge: null,
      libraryProfileId: 'preset-valley-gutter',
      productCode: 'VALLEY-250',
      coverMm: 250,
      priority: basePriority + 5,
      preferredStickMm: 2400,
      maxStickMm: 3000,
      joinAllowanceMm: 150,
      endAllowanceMm: 30,
      shopNotes: '250mm valley trough; fold 30mm side upstands and safety crush hems.'
    },
    {
      id: `seed-${famTag}-barge`,
      label: `${profileFamily} Barge Flashing`,
      enabled: true,
      profileFamily,
      lineKind: 'barge',
      windMin: null,
      windMax: null,
      ventedRidge: null,
      libraryProfileId: 'preset-barge-roll',
      productCode: 'BARGE-120',
      coverMm: 120,
      priority: basePriority + 5,
      preferredStickMm: 2400,
      maxStickMm: 3000,
      joinAllowanceMm: 150,
      endAllowanceMm: 30,
      shopNotes: '120mm cover barge; 45 deg apex mitre cut and eave stop-end fold-back.'
    },
    {
      id: `seed-${famTag}-apron`,
      label: `${profileFamily} Apron Flashing`,
      enabled: true,
      profileFamily,
      lineKind: 'apron',
      windMin: null,
      windMax: null,
      ventedRidge: null,
      libraryProfileId: 'preset-apron-kick',
      productCode: 'APRON-150',
      coverMm: 150,
      priority: basePriority + 5,
      preferredStickMm: 2400,
      maxStickMm: 3000,
      joinAllowanceMm: 150,
      endAllowanceMm: 30,
      shopNotes: '150mm wall upstand apron; anti-capillary hem and 15mm drip kick.'
    }
  ];
}

export const DEFAULT_FLASHING_RULE_SEEDS: FlashingRule[] = [
  ...buildSeedRulesForFamily('corrugate', 0),
  ...buildSeedRulesForFamily('trapezoidal', 0),
  ...buildSeedRulesForFamily('standing_seam', 0)
];

export function createSeedFlashingRuleSet(): FlashingRuleSet {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    rules: DEFAULT_FLASHING_RULE_SEEDS.map((r) => ({ ...r }))
  };
}

function readRawRuleStore(): string | null {
  try {
    if (typeof localStorage !== 'undefined' && localStorage) {
      return localStorage.getItem(FLASHING_RULES_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
  return inMemoryRuleSetStore;
}

function writeRawRuleStore(raw: string): void {
  inMemoryRuleSetStore = raw;
  try {
    if (typeof localStorage !== 'undefined' && localStorage) {
      localStorage.setItem(FLASHING_RULES_STORAGE_KEY, raw);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function clearFlashingRuleStoreForTest(): void {
  inMemoryRuleSetStore = null;
  try {
    if (typeof localStorage !== 'undefined' && localStorage) {
      localStorage.removeItem(FLASHING_RULES_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

export function saveFlashingRuleSet(ruleSet: FlashingRuleSet): FlashingRuleSet {
  const next: FlashingRuleSet = {
    version: Math.max(1, Number(ruleSet.version || 1)),
    updatedAt: new Date().toISOString(),
    rules: (ruleSet.rules || []).map((r) => ({ ...r }))
  };
  writeRawRuleStore(JSON.stringify(next));
  return next;
}

/**
 * Loads the persisted admin-editable FlashingRuleSet.
 * Seeds ONCE when no saved rules exist; never overwrites saved admin edits on reload.
 */
export function loadFlashingRuleSet(): FlashingRuleSet {
  const raw = readRawRuleStore();
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as FlashingRuleSet;
      if (parsed && Array.isArray(parsed.rules)) {
        return {
          version: Number(parsed.version || 1),
          updatedAt: parsed.updatedAt || new Date().toISOString(),
          rules: parsed.rules.map((r) => ({ ...r }))
        };
      }
    } catch {
      // fall through to initial seed
    }
  }
  const seeded = createSeedFlashingRuleSet();
  writeRawRuleStore(JSON.stringify(seeded));
  return seeded;
}

/**
 * Explicit admin action to restore the factory seed rules.
 */
export function resetFlashingRuleSetToSeeds(prevVersion = 0): FlashingRuleSet {
  const next: FlashingRuleSet = {
    version: Math.max(1, prevVersion + 1),
    updatedAt: new Date().toISOString(),
    rules: DEFAULT_FLASHING_RULE_SEEDS.map((r) => ({ ...r }))
  };
  writeRawRuleStore(JSON.stringify(next));
  return next;
}

function mapDormerFallbackKind(kind: RoofLineFlashingKind): RoofLineFlashingKind | null {
  switch (kind) {
    case 'dormer_ridge':
      return 'ridge';
    case 'dormer_valley':
      return 'valley';
    case 'dormer_barge':
      return 'barge';
    case 'dormer_apron':
      return 'apron';
    default:
      return null;
  }
}

/**
 * Deterministic rule matcher:
 * filters enabled rules -> scores specificity (exact profileFamily, exact lineKind,
 * exact ventedRidge, pitch bounds, abutment cladding, narrower wind span) + priority -> returns single winner or null.
 */
export function resolveMatchingFlashingRule(
  rules: FlashingRule[],
  lineKind: RoofLineFlashingKind,
  context: Pick<FlashingRuleContext, 'roofProfileFamily' | 'windZone' | 'ventedRidge'> &
    Partial<Pick<FlashingRuleContext, 'pitchDeg' | 'abutmentCladding'>>
): FlashingRule | null {
  const family =
    context.roofProfileFamily === '*'
      ? 'corrugate'
      : normalizeProfileFamily(context.roofProfileFamily);
  const wind = normalizeWindZoneCode(context.windZone);
  const windPos = windIndex(wind);
  const vented = context.ventedRidge || 'none';
  const baseKind = mapDormerFallbackKind(lineKind);
  const pitchDeg =
    typeof context.pitchDeg === 'number' && Number.isFinite(context.pitchDeg)
      ? context.pitchDeg
      : null;
  const abutment = (context.abutmentCladding || '').trim().toLowerCase();

  const candidates: Array<{
    rule: FlashingRule;
    exactProfile: number;
    exactKind: number;
    exactVented: number;
    exactCladding: number;
    boundedPitch: number;
    boundedWind: number;
    negWindSpan: number;
    priority: number;
    index: number;
  }> = [];

  rules.forEach((rule, index) => {
    if (!rule.enabled) return;

    const profileMatch = rule.profileFamily === family || rule.profileFamily === '*';
    if (!profileMatch) return;

    const kindMatch =
      rule.lineKind === lineKind
        ? 2
        : baseKind && rule.lineKind === baseKind
        ? 1
        : rule.lineKind === '*'
        ? 0
        : -1;
    if (kindMatch < 0) return;

    const minIdx = rule.windMin ? windIndex(rule.windMin) : 0;
    const maxIdx = rule.windMax ? windIndex(rule.windMax) : 4;
    const lo = Math.min(minIdx, maxIdx);
    const hi = Math.max(minIdx, maxIdx);
    if (windPos < lo || windPos > hi) return;

    const ventedMatch =
      rule.ventedRidge === null || rule.ventedRidge === '*' || rule.ventedRidge === vented;
    if (!ventedMatch) return;

    // Optional pitch filtering when caller provides roof line pitch
    const hasPitchMin = typeof rule.pitchMinDeg === 'number' && Number.isFinite(rule.pitchMinDeg);
    const hasPitchMax = typeof rule.pitchMaxDeg === 'number' && Number.isFinite(rule.pitchMaxDeg);
    if (pitchDeg !== null) {
      if (hasPitchMin && pitchDeg < (rule.pitchMinDeg as number)) return;
      if (hasPitchMax && pitchDeg > (rule.pitchMaxDeg as number)) return;
    }

    // Optional wall abutment cladding filter
    const ruleCladding = (rule.abutmentCladding || '').trim().toLowerCase();
    if (ruleCladding && ruleCladding !== '*' && abutment && ruleCladding !== abutment) {
      return;
    }

    const isBoundedWind = rule.windMin !== null || rule.windMax !== null ? 1 : 0;
    const isBoundedPitch = hasPitchMin || hasPitchMax ? 1 : 0;
    const exactCladding = ruleCladding && ruleCladding !== '*' && ruleCladding === abutment ? 1 : 0;

    candidates.push({
      rule,
      exactProfile: rule.profileFamily === family ? 1 : 0,
      exactKind: kindMatch,
      exactVented: rule.ventedRidge === vented ? 1 : 0,
      exactCladding,
      boundedPitch: isBoundedPitch,
      boundedWind: isBoundedWind,
      negWindSpan: -(hi - lo),
      priority: Number.isFinite(rule.priority) ? rule.priority : 0,
      index
    });
  });

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    if (b.exactKind !== a.exactKind) return b.exactKind - a.exactKind;
    if (b.exactCladding !== a.exactCladding) return b.exactCladding - a.exactCladding;
    if (b.boundedPitch !== a.boundedPitch) return b.boundedPitch - a.boundedPitch;
    if (b.exactProfile !== a.exactProfile) return b.exactProfile - a.exactProfile;
    if (b.exactVented !== a.exactVented) return b.exactVented - a.exactVented;
    if (b.boundedWind !== a.boundedWind) return b.boundedWind - a.boundedWind;
    if (b.negWindSpan !== a.negWindSpan) return b.negWindSpan - a.negWindSpan;
    if (b.priority !== a.priority) return b.priority - a.priority;
    return a.index - b.index;
  });

  return candidates[0].rule;
}

export interface RuleStickPlan {
  quantity: number;
  pieceLengthMm: number;
  pieceLengthLm: number;
  totalLinearMetres: number;
  effectiveRunMm: number;
}

/**
 * Splits a flashing slope run into bounded sticks using rule parameters:
 * - maxStickMm caps every stick length
 * - incorporates endAllowanceMm and (qty - 1) * joinAllowanceMm
 * - e.g. 5000mm run with preferredStickMm=2400, maxStickMm=3000 splits to 2 sticks <= 3000mm
 */
export function computeRuleStickPlan(
  trueSlopeLengthM: number,
  rule: Pick<
    FlashingRule,
    'preferredStickMm' | 'maxStickMm' | 'joinAllowanceMm' | 'endAllowanceMm'
  >
): RuleStickPlan {
  const runMm = Math.max(100, Math.round(trueSlopeLengthM * 1000));
  const preferredStickMm = Math.max(300, Math.round(rule.preferredStickMm || 2400));
  const maxStickMm = Math.max(preferredStickMm, Math.round(rule.maxStickMm || 3000));
  const joinAllowanceMm = Math.max(0, Math.min(maxStickMm - 200, Math.round(rule.joinAllowanceMm ?? 150)));
  const endAllowanceMm = Math.max(0, Math.round(rule.endAllowanceMm ?? 30));

  const singleNeedMm = Math.ceil((runMm + endAllowanceMm) / 10) * 10;
  if (singleNeedMm <= maxStickMm) {
    const pieceLengthMm = Math.max(300, singleNeedMm);
    const pieceLengthLm = +(pieceLengthMm / 1000).toFixed(3);
    return {
      quantity: 1,
      pieceLengthMm,
      pieceLengthLm,
      totalLinearMetres: pieceLengthLm,
      effectiveRunMm: singleNeedMm
    };
  }

  let quantity = 2;
  let chosenStickMm = maxStickMm;
  let effectiveRunMm = runMm + endAllowanceMm + joinAllowanceMm;

  while (quantity <= 200) {
    const totalNeedMm = runMm + endAllowanceMm + (quantity - 1) * joinAllowanceMm;
    const perStickMm = Math.ceil(totalNeedMm / quantity / 10) * 10;
    if (perStickMm <= maxStickMm) {
      chosenStickMm = Math.max(300, perStickMm);
      effectiveRunMm = totalNeedMm;
      break;
    }
    quantity += 1;
  }

  const pieceLengthLm = +(chosenStickMm / 1000).toFixed(3);
  return {
    quantity,
    pieceLengthMm: chosenStickMm,
    pieceLengthLm,
    totalLinearMetres: +(quantity * pieceLengthLm).toFixed(3),
    effectiveRunMm
  };
}

function resolveLibraryProfileForRule(
  rule: FlashingRule,
  line: AssignableRoofLine,
  libraryProfiles: FlashingProfile[]
): FlashingProfile | null {
  const exact = libraryProfiles.find((p) => p.id === rule.libraryProfileId);
  if (exact) return exact;
  const sorted = [...libraryProfiles].sort(
    (a, b) =>
      findMatchingCategoryRank(a.category, line.suggestedCategory) -
      findMatchingCategoryRank(b.category, line.suggestedCategory)
  );
  return sorted[0] || null;
}

function defaultEndTreatmentsForKind(kind: RoofLineFlashingKind): {
  leftEndTreatment: string;
  rightEndTreatment: string;
} {
  switch (kind) {
    case 'barge':
    case 'dormer_barge':
      return { leftEndTreatment: 'mitre_left_45', rightEndTreatment: 'stop_end' };
    case 'valley':
    case 'dormer_valley':
      return { leftEndTreatment: 'mitre_left_45', rightEndTreatment: 'kick_out' };
    case 'apron':
    case 'dormer_apron':
      return { leftEndTreatment: 'stop_end', rightEndTreatment: 'kick_out' };
    case 'eave':
      return { leftEndTreatment: 'square', rightEndTreatment: 'square' };
    case 'ridge':
    case 'dormer_ridge':
    case 'hip':
    default:
      return { leftEndTreatment: 'stop_end', rightEndTreatment: 'stop_end' };
  }
}

export interface FlashingLineRecommendation {
  rule: FlashingRule | null;
  profile: FlashingProfile | null;
  stickPlan: RuleStickPlan;
  confidence: 'high' | 'medium' | 'low';
  reason: string;
  shopNotes: string;
  leftEndTreatment: string;
  rightEndTreatment: string;
}

/**
 * Recommends the best NZBC E2/AS1-aligned flashing profile & stick plan for a roof line,
 * returning confidence + plain-language rationale for the detailer.
 */
export function recommendFlashingForRoofLine(
  line: AssignableRoofLine,
  context: Pick<FlashingRuleContext, 'roofProfileFamily' | 'windZone' | 'ventedRidge'> &
    Partial<Pick<FlashingRuleContext, 'pitchDeg' | 'abutmentCladding'>>,
  rules: FlashingRule[],
  libraryProfiles: FlashingProfile[]
): FlashingLineRecommendation {
  const family =
    context.roofProfileFamily === '*'
      ? 'corrugate'
      : normalizeProfileFamily(context.roofProfileFamily);
  const wind = normalizeWindZoneCode(context.windZone);
  const avgPitchDeg =
    line.pitchesDeg.length > 0
      ? line.pitchesDeg.reduce((s, p) => s + p, 0) / line.pitchesDeg.length
      : context.pitchDeg;
  const ends = defaultEndTreatmentsForKind(line.flashingKind);

  const isPenetrationKit =
    line.suggestedCategory === 'Window & Penetration' || line.lineId.endsWith('-kit');

  if (isPenetrationKit) {
    const preferredPenId =
      line.trueSlopeLengthM >= 1.2 || line.label.toLowerCase().includes('skylight')
        ? 'preset-penetration-back-tray'
        : 'preset-saddle-collar';
    const penProfile =
      libraryProfiles.find((p) => p.id === preferredPenId) ||
      libraryProfiles.find((p) => p.id === 'preset-penetration-back-tray') ||
      libraryProfiles.find((p) => p.category === 'Window & Penetration') ||
      libraryProfiles[0] ||
      null;
    const stickPlan = computeRuleStickPlan(line.trueSlopeLengthM, {
      preferredStickMm: 2400,
      maxStickMm: 3000,
      joinAllowanceMm: 100,
      endAllowanceMm: 50
    });
    return {
      rule: null,
      profile: penProfile,
      stickPlan,
      confidence: penProfile ? 'high' : 'medium',
      reason: `Penetration detail (${line.label}): NZBC E2/AS1 Fig. 52 diverter back-tray + welded/folded collar to shed water clear of cladding pans.`,
      shopNotes: `Solder/seal corner stop-ends; 50mm side ribs & 150mm upslope back-tray apron.`,
      leftEndTreatment: 'stop_end',
      rightEndTreatment: 'stop_end'
    };
  }

  const matchedRule = resolveMatchingFlashingRule(rules, line.flashingKind, {
    ...context,
    pitchDeg: avgPitchDeg
  });

  // Standing seam apron override when library provides dedicated pan soaker and rule uses generic apron
  let profile = matchedRule
    ? resolveLibraryProfileForRule(matchedRule, line, libraryProfiles)
    : [...libraryProfiles].sort(
        (a, b) =>
          findMatchingCategoryRank(a.category, line.suggestedCategory) -
          findMatchingCategoryRank(b.category, line.suggestedCategory)
      )[0] || null;

  if (
    family === 'standing_seam' &&
    (line.flashingKind === 'apron' || line.flashingKind === 'dormer_apron') &&
    (!matchedRule || matchedRule.libraryProfileId === 'preset-apron-kick')
  ) {
    const ssSoaker = libraryProfiles.find((p) => p.id === 'preset-standing-seam-soaker');
    if (ssSoaker) profile = ssSoaker;
  }

  if (line.flashingKind === 'eave' && !matchedRule) {
    const eaveDrip = libraryProfiles.find((p) => p.id === 'preset-eave-drip-starter');
    if (eaveDrip) profile = eaveDrip;
  }

  const stickPlan = computeRuleStickPlan(
    line.trueSlopeLengthM,
    matchedRule || {
      preferredStickMm: 2400,
      maxStickMm: 3000,
      joinAllowanceMm: 150,
      endAllowanceMm: 30
    }
  );

  const reasons: string[] = [];
  if (matchedRule?.reason?.trim()) {
    reasons.push(matchedRule.reason.trim());
  } else {
    if (matchedRule) {
      reasons.push(`Matched rule "${matchedRule.label || matchedRule.productCode}" (${matchedRule.coverMm} mm cover)`);
    } else {
      reasons.push(`Matched by line category "${line.suggestedCategory}"`);
    }
    if (wind === 'H' || wind === 'VH' || wind === 'EH') {
      reasons.push(`${wind} wind zone: verify 150–200mm cover & anti-capillary hem`);
    }
    if (typeof avgPitchDeg === 'number' && avgPitchDeg < 10 && (line.flashingKind === 'valley' || line.flashingKind === 'apron')) {
      reasons.push(`Low pitch (${avgPitchDeg.toFixed(1)} °): widen tray/upstand & seal laps`);
    }
    if (context.ventedRidge === 'RV10P' && (line.flashingKind === 'ridge' || line.flashingKind === 'dormer_ridge')) {
      reasons.push('RV10P passive ridge vent clearance');
    }
    if (family === 'standing_seam' && (line.flashingKind === 'apron' || line.flashingKind === 'dormer_apron')) {
      reasons.push('Standing seam 175mm deep pan soaker apron');
    }
  }

  const confidence: FlashingLineRecommendation['confidence'] =
    matchedRule && profile
      ? matchedRule.lineKind === line.flashingKind || matchedRule.profileFamily === family
        ? 'high'
        : 'medium'
      : profile
      ? 'medium'
      : 'low';

  return {
    rule: matchedRule,
    profile,
    stickPlan,
    confidence,
    reason: reasons.join(' · '),
    shopNotes: matchedRule?.shopNotes?.trim() || getDefaultMitreNotes(line.flashingKind),
    ...ends
  };
}

export interface PenetrationFlashingSuggestion {
  assetId: string;
  assetLabel: string;
  assetType: RoofAsset['type'];
  recommendedProfileId: string;
  recommendedProfileName: string;
  perimeterM: number;
  backTrayWidthMm: number;
  notes: string;
}

/**
 * Generates NZBC E2/AS1 flashing collar & back-tray suggestions for modeled skylights & chimneys.
 */
export function generatePenetrationFlashingSuggestions(
  assets: RoofAsset[],
  roofProfileFamily: RoofProfileFamily,
  windZone: WindZoneCode | string,
  libraryProfiles: FlashingProfile[]
): PenetrationFlashingSuggestion[] {
  const family =
    roofProfileFamily === '*' ? 'corrugate' : normalizeProfileFamily(roofProfileFamily);
  const wind = normalizeWindZoneCode(windZone);
  const backTray =
    libraryProfiles.find((p) => p.id === 'preset-penetration-back-tray') || libraryProfiles[0];
  const collar =
    libraryProfiles.find((p) => p.id === 'preset-saddle-collar') || backTray || libraryProfiles[0];

  return assets
    .filter((a) => a.type === 'skylight' || a.type === 'chimney')
    .map((asset) => {
      const isWide = asset.widthM >= 0.7 || asset.type === 'skylight';
      const chosen = isWide ? backTray : collar;
      const perimeterM = +(2 * (asset.widthM + asset.depthM) + 0.4).toFixed(2);
      const backTrayWidthMm = Math.round(asset.widthM * 1000 + 300);
      return {
        assetId: asset.id,
        assetLabel: asset.label || (asset.type === 'skylight' ? 'Skylight' : 'Chimney'),
        assetType: asset.type,
        recommendedProfileId: chosen?.id || 'preset-penetration-back-tray',
        recommendedProfileName: chosen?.name || 'Skylight / Penetration Back-Tray Diverter',
        perimeterM,
        backTrayWidthMm,
        notes: `${family} · Wind ${wind}: Full over-sheet diverter back-tray (${backTrayWidthMm} mm blank span) + soldered saddle corners.`
      };
    });
}

export interface AssignStandardFlashingsResult {
  assignments: RoofFlashingAssignment[];
  appliedRuleIds: string[];
  unresolvedLineIds: string[];
  ruleSet: FlashingRuleSet;
}

/**
 * Deterministically assigns standard flashings using the active ruleSet.
 * - Preserves any line with existing `source === 'user'` (never overwritten by rules)
 * - Skips optional `eave` lines and out-of-scope lines
 * - Replaces prior rule-based assignments on unlocked lines when rules or context change
 */
export function assignStandardFlashings(
  lines: AssignableRoofLine[],
  context: FlashingRuleContext,
  libraryProfiles: FlashingProfile[],
  ruleSetParam?: FlashingRuleSet,
  existingAssignments: RoofFlashingAssignment[] = []
): AssignStandardFlashingsResult {
  const ruleSet = ruleSetParam
    ? {
        version: Number(ruleSetParam.version || 1),
        updatedAt: ruleSetParam.updatedAt || new Date().toISOString(),
        rules: (ruleSetParam.rules || []).map((r) => ({ ...r }))
      }
    : loadFlashingRuleSet();

  const outOfScopeIds = new Set(context.outOfScopeLineIds || []);
  const outOfScopeKinds = new Set(context.outOfScopeKinds || []);

  const existingByLineId = new Map<string, RoofFlashingAssignment>();
  existingAssignments.forEach((a) => existingByLineId.set(a.lineId, a));

  const nextAssignments: RoofFlashingAssignment[] = [];
  const appliedRuleIds = new Set<string>();
  const unresolvedLineIds: string[] = [];
  const seenLineIds = new Set<string>();

  lines.forEach((line) => {
    seenLineIds.add(line.lineId);
    const existing = existingByLineId.get(line.lineId);

    // Preserve explicit manual/custom assignments untouched
    if (existing && existing.source === 'user') {
      nextAssignments.push(existing);
      return;
    }

    // Eaves are optional spouting/drip unless already assigned; out-of-scope skipped cleanly
    if (
      line.flashingKind === 'eave' ||
      outOfScopeIds.has(line.lineId) ||
      outOfScopeKinds.has(line.flashingKind)
    ) {
      if (existing) nextAssignments.push(existing);
      return;
    }

    const avgPitchDeg =
      line.pitchesDeg.length > 0
        ? +(line.pitchesDeg.reduce((s, p) => s + p, 0) / line.pitchesDeg.length).toFixed(1)
        : context.pitchDeg;

    const matchedRule = resolveMatchingFlashingRule(ruleSet.rules, line.flashingKind, {
      ...context,
      pitchDeg: avgPitchDeg
    });
    if (!matchedRule) {
      unresolvedLineIds.push(line.lineId);
      return;
    }

    const recommendation = recommendFlashingForRoofLine(line, context, ruleSet.rules, libraryProfiles);
    const profile = resolveLibraryProfileForRule(matchedRule, line, libraryProfiles);
    const stickPlan = computeRuleStickPlan(line.trueSlopeLengthM, matchedRule);
    const extracted = profile
      ? extractAssignmentFlashingSpecs(profile, line.flashingKind)
      : {
          productCode: matchedRule.productCode,
          developedBlankWidthMm: Math.max(matchedRule.coverMm + 120, 250),
          girthTier: '301-450mm',
          bendCount: 2,
          keyAnglesDeg: [],
          hasHemCrush: false
        };

    const blankWidthMm = Math.max(
      extracted.developedBlankWidthMm,
      Math.round(matchedRule.coverMm || 0)
    );
    const productCode = (matchedRule.productCode || extracted.productCode).trim().toUpperCase();
    const notesText = matchedRule.shopNotes?.trim() || getDefaultMitreNotes(line.flashingKind);

    appliedRuleIds.add(matchedRule.id);

    nextAssignments.push({
      id: existing?.id || `assign-rule-${line.lineId}`,
      lineId: line.lineId,
      lineLabel: line.label,
      flashingKind: line.flashingKind,
      profileId: profile?.id || matchedRule.libraryProfileId,
      profileName: profile?.name || matchedRule.label || productCode,
      productCode,
      developedBlankWidthMm: blankWidthMm,
      girthTier: extracted.girthTier,
      bendCount: extracted.bendCount,
      keyAnglesDeg: extracted.keyAnglesDeg,
      hasHemCrush: extracted.hasHemCrush,
      material:
        context.material || context.materialName || profile?.material || '0.55mm ColorCote Vitor+',
      colorName: context.colorName || profile?.colorName || 'FlaxPod',
      planLengthM: line.planLengthM,
      trueSlopeLengthM: line.trueSlopeLengthM,
      pieceLengthLm: stickPlan.pieceLengthLm,
      pieceLengthMm: stickPlan.pieceLengthMm,
      quantity: stickPlan.quantity,
      totalLinearMetres: stickPlan.totalLinearMetres,
      notes: notesText,
      assignedAt: new Date().toISOString(),
      orderedToWorkshop: existing?.orderedToWorkshop ?? false,
      orderedToCrm: existing?.orderedToCrm ?? false,
      source: 'rule',
      ruleId: matchedRule.id,
      coverMm: matchedRule.coverMm,
      preferredStickMm: matchedRule.preferredStickMm,
      maxStickMm: matchedRule.maxStickMm,
      joinAllowanceMm: matchedRule.joinAllowanceMm,
      endAllowanceMm: matchedRule.endAllowanceMm,
      shopNotes: matchedRule.shopNotes,
      ...(typeof avgPitchDeg === 'number' ? { pitchDeg: avgPitchDeg } : {}),
      ...(typeof line.eaveHeightM === 'number' ? { eaveHeightM: +line.eaveHeightM.toFixed(2) } : {}),
      recommendationReason: recommendation.reason,
      recommendationConfidence: recommendation.confidence,
      leftEndTreatment: recommendation.leftEndTreatment,
      rightEndTreatment: recommendation.rightEndTreatment
    });
  });

  // Retain user-created manual assignments for custom/removed-line edges only if user-owned
  existingAssignments.forEach((existing) => {
    if (!seenLineIds.has(existing.lineId) && existing.source === 'user') {
      nextAssignments.push(existing);
    }
  });

  return {
    assignments: nextAssignments,
    appliedRuleIds: Array.from(appliedRuleIds),
    unresolvedLineIds,
    ruleSet
  };
}

export interface StaleFlashingItem {
  assignment: RoofFlashingAssignment;
  line: AssignableRoofLine;
  reasons: string[];
  deltaLengthM: number;
}

export interface DetectStaleFlashingOptions {
  flashingContext?: FlashingRuleContext;
  libraryProfiles?: FlashingProfile[];
  ruleSet?: FlashingRuleSet;
  previousConflicts?: FlashingRebuildConflict[];
  nowIso?: string;
}

export interface StaleFlashingReport {
  staleItems: StaleFlashingItem[];
  orphanAssignments: RoofFlashingAssignment[];
  syncedAssignments: RoofFlashingAssignment[];
  flashingConflicts: FlashingRebuildConflict[];
  warnings: string[];
  hasChanges: boolean;
}

/**
 * Synchronizes existing flashing assignments against CURRENT assignable roof lines:
 * - Never leaves stale lengths/pitches/eave-heights on active edges (tight thresholds: >0.02m length, >0.5deg pitch, >0.02m eave Z)
 * - Re-resolves rule-owned assignments (`source === 'rule'`) when edge `flashingKind` changes
 * - Surfaces structured `FlashingRebuildConflict` records (without silently dropping or ordering the wrong profile)
 *   when a `source === 'user'` override is orphaned or its edge `flashingKind` changes incompatibly
 * - Drops orphaned `source === 'rule'` assignments cleanly with a warning
 * - Idempotent when invoked repeatedly on unchanged geometry
 */
export function detectStaleFlashingAssignments(
  assignableLines: AssignableRoofLine[],
  assignments: RoofFlashingAssignment[],
  options?: DetectStaleFlashingOptions
): StaleFlashingReport {
  const lineById = new Map(assignableLines.map((l) => [l.lineId, l]));
  const staleItems: StaleFlashingItem[] = [];
  const orphanAssignments: RoofFlashingAssignment[] = [];
  const syncedAssignments: RoofFlashingAssignment[] = [];
  const flashingConflicts: FlashingRebuildConflict[] = [];
  const warnings: string[] = [];
  const processedLineIds = new Set<string>();
  let hasChanges = false;
  const nowIso = options?.nowIso || new Date().toISOString();

  // Merge active assignments + any prior unresolved user conflicts so temporary edge disappearances
  // or repeated double-recompute passes remain strictly idempotent.
  const candidates: Array<{ assign: RoofFlashingAssignment; fromPriorConflict?: FlashingRebuildConflict }> =
    assignments.map((a) => ({ assign: a }));

  (options?.previousConflicts || []).forEach((prevConflict) => {
    if (!assignments.some((a) => a.lineId === prevConflict.lineId)) {
      candidates.push({ assign: prevConflict.assignment, fromPriorConflict: prevConflict });
    }
  });

  candidates.forEach(({ assign, fromPriorConflict }) => {
    if (processedLineIds.has(assign.lineId)) return;
    processedLineIds.add(assign.lineId);

    const isRuleOwned = assign.source === 'rule';
    const line = lineById.get(assign.lineId);

    if (!line) {
      if (!fromPriorConflict) {
        orphanAssignments.push(assign);
        hasChanges = true;
      }
      if (isRuleOwned) {
        warnings.push(
          `Removed rule flashing on "${assign.lineLabel}" (${assign.flashingKind}) because the edge no longer exists.`
        );
      } else {
        const conflict: FlashingRebuildConflict = fromPriorConflict
          ? {
              ...fromPriorConflict,
              currentKind: undefined,
              reason: 'orphaned_user_assignment',
              message: `Manual flashing "${assign.profileName}" on "${assign.lineLabel}" lost its roof edge after geometry rebuild.`
            }
          : {
              id: `flash-conflict-orphan-${assign.lineId}`,
              lineId: assign.lineId,
              lineLabel: assign.lineLabel,
              reason: 'orphaned_user_assignment',
              previousKind: assign.flashingKind,
              profileId: assign.profileId,
              profileName: assign.profileName,
              productCode: assign.productCode,
              message: `Manual flashing "${assign.profileName}" on "${assign.lineLabel}" lost its roof edge after geometry rebuild.`,
              assignment: assign
            };
        flashingConflicts.push(conflict);
        warnings.push(conflict.message);
      }
      return;
    }

    const avgPitch =
      line.pitchesDeg.length > 0
        ? +(line.pitchesDeg.reduce((s, p) => s + p, 0) / line.pitchesDeg.length).toFixed(1)
        : undefined;
    const currentEaveH =
      typeof line.eaveHeightM === 'number' ? +line.eaveHeightM.toFixed(2) : undefined;

    const kindChanged = line.flashingKind !== assign.flashingKind;
    const outOfScope =
      Boolean(options?.flashingContext?.outOfScopeLineIds?.includes(line.lineId)) ||
      Boolean(options?.flashingContext?.outOfScopeKinds?.includes(line.flashingKind));

    // Role change handling (e.g. eave <-> barge, ridge <-> hip)
    if (kindChanged) {
      if (isRuleOwned) {
        if (line.flashingKind === 'eave' || outOfScope) {
          hasChanges = true;
          staleItems.push({
            assignment: assign,
            line,
            reasons: [`Edge role changed ${assign.flashingKind} -> ${line.flashingKind} (rule dropped)`],
            deltaLengthM: +(line.trueSlopeLengthM - assign.trueSlopeLengthM).toFixed(3)
          });
          warnings.push(
            `Removed rule flashing on "${line.label}" after role changed from ${assign.flashingKind} to ${line.flashingKind}.`
          );
          return;
        }

        if (options?.ruleSet && options?.flashingContext && options?.libraryProfiles) {
          const matchedRule = resolveMatchingFlashingRule(options.ruleSet.rules, line.flashingKind, {
            ...options.flashingContext,
            pitchDeg: avgPitch ?? options.flashingContext.pitchDeg
          });
          if (!matchedRule) {
            hasChanges = true;
            const conflict: FlashingRebuildConflict = {
              id: `flash-conflict-norule-${line.lineId}`,
              lineId: line.lineId,
              lineLabel: line.label,
              reason: 'no_rule_for_new_role',
              previousKind: assign.flashingKind,
              currentKind: line.flashingKind,
              profileId: assign.profileId,
              profileName: assign.profileName,
              productCode: assign.productCode,
              message: `"${line.label}" changed from ${assign.flashingKind} to ${line.flashingKind}, and no active flashing rule matches the new role.`,
              assignment: assign
            };
            flashingConflicts.push(conflict);
            warnings.push(conflict.message);
            return;
          }

          const recommendation = recommendFlashingForRoofLine(
            line,
            options.flashingContext,
            options.ruleSet.rules,
            options.libraryProfiles
          );
          const profile = resolveLibraryProfileForRule(matchedRule, line, options.libraryProfiles);
          const stickPlan = computeRuleStickPlan(line.trueSlopeLengthM, matchedRule);
          const extracted = profile
            ? extractAssignmentFlashingSpecs(profile, line.flashingKind)
            : {
                productCode: matchedRule.productCode,
                developedBlankWidthMm: Math.max(matchedRule.coverMm + 120, 250),
                girthTier: '301-450mm',
                bendCount: 2,
                keyAnglesDeg: [],
                hasHemCrush: false
              };
          const blankWidthMm = Math.max(
            extracted.developedBlankWidthMm,
            Math.round(matchedRule.coverMm || 0)
          );
          const productCode = (matchedRule.productCode || extracted.productCode)
            .trim()
            .toUpperCase();
          const notesText = matchedRule.shopNotes?.trim() || getDefaultMitreNotes(line.flashingKind);

          hasChanges = true;
          staleItems.push({
            assignment: assign,
            line,
            reasons: [`Edge role changed ${assign.flashingKind} -> ${line.flashingKind} (rule updated)`],
            deltaLengthM: +(line.trueSlopeLengthM - assign.trueSlopeLengthM).toFixed(3)
          });
          syncedAssignments.push({
            ...assign,
            lineLabel: line.label,
            flashingKind: line.flashingKind,
            profileId: profile?.id || matchedRule.libraryProfileId,
            profileName: profile?.name || matchedRule.label || productCode,
            productCode,
            developedBlankWidthMm: blankWidthMm,
            girthTier: extracted.girthTier,
            bendCount: extracted.bendCount,
            keyAnglesDeg: extracted.keyAnglesDeg,
            hasHemCrush: extracted.hasHemCrush,
            planLengthM: line.planLengthM,
            trueSlopeLengthM: line.trueSlopeLengthM,
            pieceLengthLm: stickPlan.pieceLengthLm,
            pieceLengthMm: stickPlan.pieceLengthMm,
            quantity: stickPlan.quantity,
            totalLinearMetres: stickPlan.totalLinearMetres,
            notes: notesText,
            ruleId: matchedRule.id,
            coverMm: matchedRule.coverMm,
            preferredStickMm: matchedRule.preferredStickMm,
            maxStickMm: matchedRule.maxStickMm,
            joinAllowanceMm: matchedRule.joinAllowanceMm,
            endAllowanceMm: matchedRule.endAllowanceMm,
            shopNotes: matchedRule.shopNotes,
            ...(typeof avgPitch === 'number' ? { pitchDeg: avgPitch } : {}),
            ...(typeof currentEaveH === 'number' ? { eaveHeightM: currentEaveH } : {}),
            recommendationReason: recommendation.reason,
            recommendationConfidence: recommendation.confidence,
            leftEndTreatment: recommendation.leftEndTreatment,
            rightEndTreatment: recommendation.rightEndTreatment,
            assignedAt: nowIso
          });
          warnings.push(
            `Re-resolved rule flashing on "${line.label}" from ${assign.flashingKind} (${assign.productCode || assign.profileName}) to ${line.flashingKind} (${productCode}).`
          );
          return;
        }
      } else {
        // User manual override on an edge whose flashingKind changed:
        // do NOT silently order the wrong profile type, and do NOT lose user override data.
        if (!fromPriorConflict) {
          hasChanges = true;
        }
        const conflict: FlashingRebuildConflict = {
          id: `flash-conflict-role-${line.lineId}`,
          lineId: line.lineId,
          lineLabel: line.label,
          reason: 'role_changed_manual_override',
          previousKind: assign.flashingKind,
          currentKind: line.flashingKind,
          profileId: assign.profileId,
          profileName: assign.profileName,
          productCode: assign.productCode,
          message: `Manual ${assign.flashingKind} flashing "${assign.profileName}" on "${line.label}" conflicts with updated edge role (${line.flashingKind}). Reassign or clear conflict.`,
          assignment: assign,
          ...(fromPriorConflict?.keptOverride ? { keptOverride: true } : {})
        };
        flashingConflicts.push(conflict);
        warnings.push(conflict.message);
        return;
      }
    }

    if (isRuleOwned && outOfScope) {
      hasChanges = true;
      staleItems.push({
        assignment: assign,
        line,
        reasons: [`Edge marked out of scope for ${line.flashingKind} rule`],
        deltaLengthM: +(line.trueSlopeLengthM - assign.trueSlopeLengthM).toFixed(3)
      });
      warnings.push(`Removed rule flashing on "${line.label}" because it is now out of scope.`);
      return;
    }

    const matchedRuleSameKind =
      isRuleOwned &&
      !kindChanged &&
      options?.ruleSet &&
      options?.flashingContext &&
      options?.libraryProfiles
        ? resolveMatchingFlashingRule(options.ruleSet.rules, line.flashingKind, {
            ...options.flashingContext,
            pitchDeg: avgPitch ?? options.flashingContext.pitchDeg
          })
        : null;
    const ruleProfileChanged = Boolean(
      matchedRuleSameKind && assign.ruleId && matchedRuleSameKind.id !== assign.ruleId
    );

    const reasons: string[] = [];
    const deltaLengthM = +(line.trueSlopeLengthM - assign.trueSlopeLengthM).toFixed(3);
    const deltaPlanM = +(line.planLengthM - assign.planLengthM).toFixed(3);
    if (Math.abs(deltaLengthM) > 0.02 || Math.abs(deltaPlanM) > 0.02) {
      reasons.push(
        `Slope run changed ${assign.trueSlopeLengthM.toFixed(2)} m -> ${line.trueSlopeLengthM.toFixed(2)} m`
      );
    }
    if (kindChanged) {
      reasons.push(`Edge role changed ${assign.flashingKind} -> ${line.flashingKind}`);
    }
    if (
      typeof avgPitch === 'number' &&
      typeof assign.pitchDeg === 'number' &&
      Math.abs(avgPitch - assign.pitchDeg) > 0.5
    ) {
      reasons.push(`Pitch changed ${assign.pitchDeg.toFixed(1)} ° -> ${avgPitch.toFixed(1)} °`);
    }
    if (
      typeof currentEaveH === 'number' &&
      typeof assign.eaveHeightM === 'number' &&
      Math.abs(currentEaveH - assign.eaveHeightM) > 0.02
    ) {
      reasons.push(`Eave Z changed ${assign.eaveHeightM.toFixed(2)} m -> ${currentEaveH.toFixed(2)} m`);
    }
    if (ruleProfileChanged && matchedRuleSameKind) {
      reasons.push(
        `Active flashing rule changed to ${matchedRuleSameKind.productCode || matchedRuleSameKind.id}`
      );
    }

    if (reasons.length === 0) {
      // Recover prior conflict cleanly if the edge returned with matching role/geometry
      if (fromPriorConflict) {
        hasChanges = true;
      }
      // Backfill missing pitchDeg / eaveHeightM deterministically without bumping assignedAt
      const needsMetaBackfill =
        (typeof avgPitch === 'number' && assign.pitchDeg === undefined) ||
        (typeof currentEaveH === 'number' && assign.eaveHeightM === undefined);
      if (needsMetaBackfill) {
        syncedAssignments.push({
          ...assign,
          ...(typeof avgPitch === 'number' && assign.pitchDeg === undefined ? { pitchDeg: avgPitch } : {}),
          ...(typeof currentEaveH === 'number' && assign.eaveHeightM === undefined
            ? { eaveHeightM: currentEaveH }
            : {})
        });
      } else {
        syncedAssignments.push(assign);
      }
      return;
    }

    hasChanges = true;
    staleItems.push({ assignment: assign, line, reasons, deltaLengthM });

    if (
      ruleProfileChanged &&
      matchedRuleSameKind &&
      options?.ruleSet &&
      options?.flashingContext &&
      options?.libraryProfiles
    ) {
      const recommendation = recommendFlashingForRoofLine(
        line,
        options.flashingContext,
        options.ruleSet.rules,
        options.libraryProfiles
      );
      const profile = resolveLibraryProfileForRule(
        matchedRuleSameKind,
        line,
        options.libraryProfiles
      );
      const stickPlan = computeRuleStickPlan(line.trueSlopeLengthM, matchedRuleSameKind);
      const extracted = profile
        ? extractAssignmentFlashingSpecs(profile, line.flashingKind)
        : {
            productCode: matchedRuleSameKind.productCode,
            developedBlankWidthMm: Math.max(matchedRuleSameKind.coverMm + 120, 250),
            girthTier: '301-450mm',
            bendCount: 2,
            keyAnglesDeg: [],
            hasHemCrush: false
          };
      const blankWidthMm = Math.max(
        extracted.developedBlankWidthMm,
        Math.round(matchedRuleSameKind.coverMm || 0)
      );
      const productCode = (matchedRuleSameKind.productCode || extracted.productCode)
        .trim()
        .toUpperCase();
      const notesText =
        matchedRuleSameKind.shopNotes?.trim() || getDefaultMitreNotes(line.flashingKind);

      syncedAssignments.push({
        ...assign,
        lineLabel: line.label,
        flashingKind: line.flashingKind,
        profileId: profile?.id || matchedRuleSameKind.libraryProfileId,
        profileName: profile?.name || matchedRuleSameKind.label || productCode,
        productCode,
        developedBlankWidthMm: blankWidthMm,
        girthTier: extracted.girthTier,
        bendCount: extracted.bendCount,
        keyAnglesDeg: extracted.keyAnglesDeg,
        hasHemCrush: extracted.hasHemCrush,
        planLengthM: line.planLengthM,
        trueSlopeLengthM: line.trueSlopeLengthM,
        pieceLengthLm: stickPlan.pieceLengthLm,
        pieceLengthMm: stickPlan.pieceLengthMm,
        quantity: stickPlan.quantity,
        totalLinearMetres: stickPlan.totalLinearMetres,
        notes: notesText,
        ruleId: matchedRuleSameKind.id,
        coverMm: matchedRuleSameKind.coverMm,
        preferredStickMm: matchedRuleSameKind.preferredStickMm,
        maxStickMm: matchedRuleSameKind.maxStickMm,
        joinAllowanceMm: matchedRuleSameKind.joinAllowanceMm,
        endAllowanceMm: matchedRuleSameKind.endAllowanceMm,
        shopNotes: matchedRuleSameKind.shopNotes,
        ...(typeof avgPitch === 'number' ? { pitchDeg: avgPitch } : {}),
        ...(typeof currentEaveH === 'number' ? { eaveHeightM: currentEaveH } : {}),
        recommendationReason: recommendation.reason,
        recommendationConfidence: recommendation.confidence,
        leftEndTreatment: recommendation.leftEndTreatment,
        rightEndTreatment: recommendation.rightEndTreatment,
        assignedAt: nowIso
      });
      warnings.push(
        `Re-resolved rule flashing on "${line.label}" to ${productCode} for updated slope/context.`
      );
      return;
    }

    const stickPlan = computeRuleStickPlan(line.trueSlopeLengthM, {
      preferredStickMm: assign.preferredStickMm || Math.round(assign.pieceLengthLm * 1000) || 2400,
      maxStickMm: assign.maxStickMm || Math.max(3000, Math.round(assign.pieceLengthLm * 1000)),
      joinAllowanceMm: assign.joinAllowanceMm ?? 150,
      endAllowanceMm: assign.endAllowanceMm ?? 30
    });

    syncedAssignments.push({
      ...assign,
      lineLabel: line.label,
      flashingKind: line.flashingKind,
      planLengthM: line.planLengthM,
      trueSlopeLengthM: line.trueSlopeLengthM,
      pieceLengthLm: stickPlan.pieceLengthLm,
      pieceLengthMm: stickPlan.pieceLengthMm,
      quantity: stickPlan.quantity,
      totalLinearMetres: stickPlan.totalLinearMetres,
      ...(typeof avgPitch === 'number' ? { pitchDeg: avgPitch } : {}),
      ...(typeof currentEaveH === 'number' ? { eaveHeightM: currentEaveH } : {}),
      assignedAt: nowIso
    });
  });

  if (staleItems.length > 0) {
    warnings.unshift(
      `Synchronized ${staleItems.length} flashing assignment(s) after geometry changes.`
    );
  }

  return {
    staleItems,
    orphanAssignments,
    syncedAssignments,
    flashingConflicts,
    warnings,
    hasChanges
  };
}
