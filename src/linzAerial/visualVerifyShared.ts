import type { AerialConfidenceAssessment, AerialConfidenceTier, FootprintClass, TypologyRegionLink, TypologyTemplate } from './learningTypes';
import type { AerialTypologyTemplate } from './types';

export type VisualPreferredFamily =
  | 'hipped'
  | 'gable'
  | 'l_shape'
  | 't_shape'
  | 'mono'
  | 'unclear';

export interface AerialVisualVerifyResult {
  outlineFit: number; // 0-1 scale: roof mass vs polygon
  structureFit: number; // 0-1 type/facet style agreement
  overall: number; // 0-1 overall visual confidence
  preferredFamily: VisualPreferredFamily;
  agreesWithProposal: boolean;
  vetoHigh: boolean;
  reason: string; // short, UI-safe
}

export interface AerialVisualVerificationState {
  status: 'idle' | 'verifying' | 'verified' | 'skipped';
  result: AerialVisualVerifyResult | null;
  skippedReason: string | null;
  cached: boolean;
  reverified: boolean;
  vetoedHigh: boolean;
  switchedFromTypology: AerialTypologyTemplate | null;
  switchedToTypology: AerialTypologyTemplate | null;
  proposedTypology: AerialTypologyTemplate | null;
  chipDataUrl?: string | null;
}

export const VISUAL_VERIFY_THRESHOLDS = {
  CHIP_SIZE_PX: 384,
  PADDING_RATIO: 0.35,
  MIN_PADDING_M: 5,
  MAX_PADDING_M: 14,
  MIN_AGREE_OVERALL: 0.64,
  VETO_OUTLINE_FIT_MIN: 0.55,
  VETO_STRUCTURE_FIT_MIN: 0.5,
  SWITCH_MIN_OVERALL: 0.45,
  MAX_REVERIFY_ATTEMPTS: 1,
  REQUEST_TIMEOUT_MS: 12000
} as const;

export const AERIAL_VISUAL_VERIFY_SYSTEM_INSTRUCTION = `You inspect a single top-down New Zealand residential aerial photograph cropped tightly around a candidate building outline.
- A thin bright cyan polygon marks the proposed LINZ building footprint boundary.
- Optional thin dashed yellow/blue strokes mark the proposed roof ridge/hip/valley skeleton.

Your job is strictly limited to grading TWO visual signals and returning strict JSON:
1. Scale / footprint fit (outlineFit, 0.0 to 1.0): Does a single coherent roof mass fill the cyan polygon accurately? Score low (< 0.50) if the polygon sits on lawn, driveway, trees, road, empty pad, or only a small shed while cutting across the wrong building.
2. Roof structure / typology agreement (structureFit, 0.0 to 1.0): Does the visible roof facet style (hipped, gable, L-shape, T-shape, mono-pitch) match the proposed typology? Score low (< 0.45) when a complex T-villa or split-wing is proposed on a plain rectangular hip/gable box, or vice versa.
3. preferredFamily: Choose the best matching roof family visible in the photo: 'hipped' | 'gable' | 'l_shape' | 't_shape' | 'mono' | 'unclear'. Pick 'unclear' if shadowed, blurry, heavily treed, or ambiguous.
4. agreesWithProposal: true if preferredFamily matches the proposed family and structureFit >= 0.55.
5. vetoHigh: true if outlineFit < 0.55 OR strong contradiction in roof structure (structureFit < 0.50 or clear family mismatch).
6. reason: Very short UI-safe phrase (max 8 words, e.g., "simple hip box, not T-villa" or "outline clips lawn next to shed").

STRICT RULES:
- Return JSON only matching the response schema.
- NEVER mention roof pitch angles, degrees, metres, square metres, or coordinates.`;

export function typologyToVisualFamily(
  typology?: AerialTypologyTemplate | null
): VisualPreferredFamily {
  if (typology === 'hipped') return 'hipped';
  if (typology === 'gable') return 'gable';
  if (typology === 'l_shape_hip' || typology === 'l_shape_gable') return 'l_shape';
  if (typology === 't_shape') return 't_shape';
  if (typology === 'mono') return 'mono';
  return 'unclear';
}

function normalizePreferredFamily(raw: unknown): VisualPreferredFamily {
  const s = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (s === 'hipped' || s === 'hip' || s === 'full_hip') return 'hipped';
  if (s === 'gable' || s === 'simple_gable') return 'gable';
  if (s === 'l_shape' || s === 'l_shape_hip' || s === 'l_shape_gable' || s === 'l') {
    return 'l_shape';
  }
  if (s === 't_shape' || s === 't_villa' || s === 't') return 't_shape';
  if (s === 'mono' || s === 'mono_pitch' || s === 'skillion') return 'mono';
  return 'unclear';
}

function clamp01(value: unknown, fallback = 0): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return +Math.max(0, Math.min(1, n)).toFixed(3);
}

function sanitizeVisualReason(raw: unknown, fallback: string): string {
  const text = String(raw || '')
    .replace(/<[^>]*>/g, ' ')
    // Strip any stray pitch degrees or metre/length claims
    .replace(/\b\d+(?:\.\d+)?\s*(?:°|(?:deg(?:rees?)?|mm|cm|m2|m²|metres?|meters?|m)\b)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return fallback;
  return text.slice(0, 90);
}

/**
 * Validates and clamps a raw visual verification JSON response.
 * Returns null if the payload is malformed or missing numeric overall/fit scores.
 */
export function sanitizeAerialVisualVerifyResult(
  raw: unknown,
  proposedTypology?: AerialTypologyTemplate | null
): AerialVisualVerifyResult | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const rawOutline = Number(obj.outlineFit);
  const rawStructure = Number(obj.structureFit);
  const rawOverall = Number(obj.overall);
  if (
    !Number.isFinite(rawOutline) ||
    !Number.isFinite(rawStructure) ||
    !Number.isFinite(rawOverall)
  ) {
    return null;
  }

  const outlineFit = clamp01(rawOutline);
  const structureFit = clamp01(rawStructure);
  const overall = clamp01(rawOverall);
  const preferredFamily = normalizePreferredFamily(obj.preferredFamily);
  const proposedFamily = typologyToVisualFamily(proposedTypology);

  const rawAgrees =
    typeof obj.agreesWithProposal === 'boolean'
      ? obj.agreesWithProposal
      : preferredFamily !== 'unclear' &&
        (proposedFamily === 'unclear' || preferredFamily === proposedFamily) &&
        structureFit >= VISUAL_VERIFY_THRESHOLDS.VETO_STRUCTURE_FIT_MIN;

  const agreesWithProposal =
    preferredFamily !== 'unclear' &&
    proposedFamily !== 'unclear' &&
    preferredFamily !== proposedFamily
      ? false
      : rawAgrees && structureFit >= VISUAL_VERIFY_THRESHOLDS.VETO_STRUCTURE_FIT_MIN;

  const vetoHigh =
    obj.vetoHigh === true ||
    outlineFit < VISUAL_VERIFY_THRESHOLDS.VETO_OUTLINE_FIT_MIN ||
    structureFit < VISUAL_VERIFY_THRESHOLDS.VETO_STRUCTURE_FIT_MIN ||
    overall < VISUAL_VERIFY_THRESHOLDS.VETO_OUTLINE_FIT_MIN;

  const fallbackReason = vetoHigh
    ? outlineFit < VISUAL_VERIFY_THRESHOLDS.VETO_OUTLINE_FIT_MIN
      ? 'outline mass mismatch on photo'
      : preferredFamily !== 'unclear'
      ? `looks ${preferredFamily.replace('_', ' ')}`
      : 'roof style unclear in photo'
    : 'matches aerial photo';

  return {
    outlineFit,
    structureFit,
    overall,
    preferredFamily,
    agreesWithProposal,
    vetoHigh,
    reason: sanitizeVisualReason(obj.reason, fallbackReason)
  };
}

/**
 * Maps a visual preferred roof family back to a real TypologyTemplate / seed typology
 * from the active company library, preferring region-linked templates first.
 */
export function mapVisualFamilyToLibraryTypology(params: {
  preferredFamily: VisualPreferredFamily;
  footprintClass: FootprintClass;
  currentTypology?: AerialTypologyTemplate | null;
  templates?: TypologyTemplate[];
  regionLinks?: TypologyRegionLink[];
  activeRegionId?: string | null;
}): { typology: AerialTypologyTemplate; pitchDeg: number; templateId: string | null } | null {
  const {
    preferredFamily,
    templates = [],
    regionLinks = [],
    activeRegionId = null
  } = params;

  if (preferredFamily === 'unclear') return null;

  let candidateSeeds: AerialTypologyTemplate[];
  if (preferredFamily === 'hipped') {
    candidateSeeds = ['hipped'];
  } else if (preferredFamily === 'gable') {
    candidateSeeds = ['gable'];
  } else if (preferredFamily === 'l_shape') {
    candidateSeeds = ['l_shape_hip', 'l_shape_gable'];
  } else if (preferredFamily === 't_shape') {
    candidateSeeds = ['t_shape'];
  } else if (preferredFamily === 'mono') {
    candidateSeeds = ['mono'];
  } else {
    return null;
  }

  const activeTemplates = templates.filter(
    (t) => t.isActive && candidateSeeds.includes(t.seedTypology)
  );

  if (activeTemplates.length > 0) {
    const linkOrderMap = new Map<string, number>();
    if (activeRegionId) {
      regionLinks
        .filter((l) => l.regionId === activeRegionId)
        .forEach((l) => linkOrderMap.set(l.typologyId, l.preferenceOrder));
    }

    const sorted = [...activeTemplates].sort((a, b) => {
      const aOrd = linkOrderMap.get(a.id) ?? 999;
      const bOrd = linkOrderMap.get(b.id) ?? 999;
      if (aOrd !== bOrd) return aOrd - bOrd;
      const aSeedIdx = candidateSeeds.indexOf(a.seedTypology);
      const bSeedIdx = candidateSeeds.indexOf(b.seedTypology);
      if (aSeedIdx !== bSeedIdx) return aSeedIdx - bSeedIdx;
      return a.name.localeCompare(b.name);
    });

    const picked = sorted[0];
    return {
      typology: picked.seedTypology,
      pitchDeg: picked.defaultPitchDeg,
      templateId: picked.id
    };
  }

  const fallbackSeed = candidateSeeds[0];
  return {
    typology: fallbackSeed,
    pitchDeg: fallbackSeed === 't_shape' ? 25 : 22.5,
    templateId: null
  };
}

/**
 * Deterministic confidence + Visual grading blend.
 * Deterministic rules own rank/area/class gates and Low floor;
 * visual vetoHigh forces final tier <= Medium (never auto-seeds).
 */
export function blendVisualIntoConfidence(
  assessment: AerialConfidenceAssessment,
  visual: AerialVisualVerifyResult | null,
  options?: {
    switchedFromTypology?: AerialTypologyTemplate | null;
    finalTypology?: AerialTypologyTemplate | null;
  }
): AerialConfidenceAssessment {
  if (!visual) return assessment;

  const switched =
    Boolean(options?.switchedFromTypology) &&
    Boolean(options?.finalTypology) &&
    options?.switchedFromTypology !== options?.finalTypology;

  const delta = Math.max(-20, Math.min(8, Math.round((visual.overall - 0.68) * 32)));
  const deterministicHigh = assessment.tier === 'high';
  const targetTypology = options?.finalTypology ?? assessment.recommendedTypology;
  const targetIsCommonSuburban =
    targetTypology !== 't_shape' && targetTypology !== 'envelope_only';
  const visualBlocksHigh =
    visual.vetoHigh ||
    !visual.agreesWithProposal ||
    !targetIsCommonSuburban ||
    visual.outlineFit < VISUAL_VERIFY_THRESHOLDS.VETO_OUTLINE_FIT_MIN ||
    visual.structureFit < VISUAL_VERIFY_THRESHOLDS.VETO_STRUCTURE_FIT_MIN ||
    visual.overall < VISUAL_VERIFY_THRESHOLDS.MIN_AGREE_OVERALL;

  let finalTier: AerialConfidenceTier = assessment.tier;
  let finalScore = assessment.score;
  const disqualifiers = [...assessment.disqualifiers];

  if (assessment.tier === 'low') {
    finalTier = 'low';
    finalScore = Math.max(0, Math.min(41, assessment.score + Math.min(0, delta)));
  } else if (!deterministicHigh) {
    finalTier = 'medium';
    finalScore = Math.max(44, Math.min(68, assessment.score + delta));
    if (visual.vetoHigh) {
      disqualifiers.push(`visual: ${visual.reason}`);
    }
  } else if (visualBlocksHigh) {
    finalTier = 'medium';
    finalScore = Math.max(44, Math.min(68, Math.min(assessment.score + delta, 66)));
    disqualifiers.push(`visual: ${visual.reason}`);
  } else {
    finalTier = 'high';
    finalScore = Math.max(76, Math.min(100, assessment.score + delta));
  }

  let reasonSummary = assessment.reasonSummary;
  if (finalTier === 'medium' && (deterministicHigh || visual.vetoHigh)) {
    reasonSummary = `Medium · visual: ${visual.reason}`;
  } else if (switched && options?.finalTypology) {
    const tierTitle = finalTier === 'high' ? 'High' : finalTier === 'medium' ? 'Medium' : 'Low';
    reasonSummary = `${tierTitle} · visual switched → ${options.finalTypology} · ${visual.reason}`;
  } else if (finalTier === 'high') {
    reasonSummary = `${assessment.reasonSummary} · visual match`;
  }

  return {
    ...assessment,
    score: finalScore,
    tier: finalTier,
    reasonSummary,
    shouldAutoSelectPrimary: finalTier === 'high' || finalTier === 'medium',
    shouldAutoApplyTypology: finalTier === 'high',
    shouldAutoBuildSeed: finalTier === 'high',
    disqualifiers
  };
}
