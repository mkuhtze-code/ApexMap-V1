import type {
  EnvelopeIntentAreaMetric,
  EnvelopeIntentCandidateOutline,
  TriageBoxRegionMm,
  TriageCandidateRubric,
  TriageConfidenceTier,
  TriageDiagnostics,
  TriagePageRole,
  TriagePoint2D,
  TriageRecoveryAction
} from './types';

export interface ScoringTextItem {
  text: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

export interface ScoringDimItem {
  valM: number;
  xMm: number;
  yMm: number;
}

export interface CandidateScoringInput {
  loop: TriagePoint2D[];
  boundsMm: TriageBoxRegionMm;
  widthM: number;
  heightM: number;
  areaM2: number;
  mmPerMetre: number;
  pageWidthMm: number;
  pageHeightMm: number;
  pageRole: TriagePageRole;
  matchedBy: EnvelopeIntentCandidateOutline['matchedBy'];
  overallWidthM: number | null;
  overallHeightM: number | null;
  pitchDeg: number | null;
  buildingAreas: EnvelopeIntentAreaMetric[];
  textTokens: ScoringTextItem[];
  dimTokens: ScoringDimItem[];
  stitchedGapsCount?: number;
}

const STRUCTURAL_LABEL_RE =
  /^(?:RIDGE|HIP|VALLEY|EAVE|GABLE|WALL|APRON|HIGH\s+EAVE|LOW\s+EAVE|MAIN\s+ROOF|GARAGE|CARPORT|COURTYARD|VOID|ATRIUM|SKYLIGHT|PENETRATION|FLUE|FALL|NORTH|N|UP|\d+(?:\.\d+)?\s*(?:°|m|mm|m²|m2)?)$/i;

const NOTES_PROSE_KEYWORD_RE =
  /\b(?:GENERAL\s+NOTES|ROOFING\s+NOTES|SPECIFICATION|FLASHING\s+SCHEDULE|WINDOW\s+SCHEDULE|DOOR\s+SCHEDULE|BRACING|NZBC|E2\/AS1|SHALL\s+BE|COMPLY\s+WITH|ALL\s+DIMENSIONS|DO\s+NOT\s+SCALE|CONTRACTOR\s+TO|BUILDER\s+TO|NOTES\s*:|LEGEND|REVISION|DRAWN\s+BY|CHECKED\s+BY|COPYRIGHT|NOT\s+FOR\s+CONSTRUCTION)\b/i;

function isPointInPolyMm(pt: TriagePoint2D, poly: TriagePoint2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function getAreaDiffAgainstMetric(
  areaM2: number,
  metric: EnvelopeIntentAreaMetric,
  pitchDeg: number | null
): number {
  if (metric.valueM2 <= 0 || areaM2 <= 0) return 1;
  const flatDiff = Math.abs(areaM2 - metric.valueM2) / metric.valueM2;
  if (pitchDeg !== null && /\broof\b/i.test(metric.label)) {
    const slopedM2 = areaM2 / Math.max(0.25, Math.cos((pitchDeg * Math.PI) / 180));
    const slopedDiff = Math.abs(slopedM2 - metric.valueM2) / metric.valueM2;
    return Math.min(flatDiff, slopedDiff);
  }
  return flatDiff;
}

/**
 * Transparent candidate envelope scoring rubric (0–100).
 * Explicitly demotes notes panels / schedules / text-only boxes,
 * rewards scale-consistent edge lengths, 5–40 m dimension chains,
 * printed area agreement, structural complexity, and roof-plan pages.
 */
export function evaluateCandidateRubric(input: CandidateScoringInput): TriageCandidateRubric {
  const {
    loop,
    boundsMm,
    widthM,
    heightM,
    areaM2,
    mmPerMetre,
    pageWidthMm,
    pageHeightMm,
    pageRole,
    matchedBy,
    overallWidthM,
    overallHeightM,
    pitchDeg,
    buildingAreas,
    textTokens,
    dimTokens,
    stitchedGapsCount = 0
  } = input;

  const reasons: string[] = [];
  const penalties: string[] = [];

  // 1. Scale-consistent edge lengths & overall dimension match (0..25)
  let scaleEdgeScore = 0;
  if (matchedBy === 'tight') {
    scaleEdgeScore = 25;
    reasons.push('Matches overall dimension chains within 0.05 m');
  } else if (matchedBy === 'relaxed') {
    scaleEdgeScore = 20;
    reasons.push('Matches overall dimensions within 0.25 m');
  } else if (matchedBy === 'swapped') {
    scaleEdgeScore = 15;
    reasons.push('Matches swapped overall dimensions');
  } else if (matchedBy === 'area_aspect') {
    scaleEdgeScore = 14;
    reasons.push('Matches printed area & aspect ratio');
  } else {
    // Check clean structural metre lengths (2.0 m .. 45.0 m edges)
    let cleanEdges = 0;
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i];
      const b = loop[(i + 1) % loop.length];
      const lenM = Math.hypot(b.x - a.x, b.y - a.y) / mmPerMetre;
      if (lenM >= 1.5 && lenM <= 45) cleanEdges++;
    }
    scaleEdgeScore = Math.min(10, Math.round((cleanEdges / Math.max(1, loop.length)) * 10));
    if (overallWidthM !== null && overallHeightM !== null) {
      const wDiff = Math.abs(widthM - overallWidthM);
      const hDiff = Math.abs(heightM - overallHeightM);
      if (wDiff > 1.5 && hDiff > 1.5) {
        penalties.push(`Size ${widthM.toFixed(1)}×${heightM.toFixed(1)} m differs from ${overallWidthM.toFixed(1)}×${overallHeightM.toFixed(1)} m dims`);
      }
    }
  }

  // 2. Printed Roof / Coverage Area Agreement (0..25, or -15 penalty on huge mismatch)
  let areaAgreementScore = 10; // neutral when no area printed
  let areaDeltaRatio: number | null = null;
  if (buildingAreas.length > 0 && areaM2 > 0) {
    // Prefer Roof / Footprint / Coverage area labels first
    const prioritized = [...buildingAreas].sort((a, b) => {
      const scoreLabel = (lbl: string) =>
        /\broof|coverage|footprint\b/i.test(lbl) ? 0 : 1;
      return scoreLabel(a.label) - scoreLabel(b.label);
    });
    const bestMetric = prioritized[0];
    areaDeltaRatio = getAreaDiffAgainstMetric(areaM2, bestMetric, pitchDeg);
    if (areaDeltaRatio <= 0.08) {
      areaAgreementScore = 25;
      reasons.push(`Agrees closely with ${bestMetric.label} (${bestMetric.valueM2.toFixed(0)} m²)`);
    } else if (areaDeltaRatio <= 0.18) {
      areaAgreementScore = 18;
      reasons.push(`Within 18% of ${bestMetric.label} (${bestMetric.valueM2.toFixed(0)} m²)`);
    } else if (areaDeltaRatio <= 0.35) {
      areaAgreementScore = 8;
    } else {
      areaAgreementScore = -12;
      penalties.push(
        `Area ${areaM2.toFixed(0)} m² differs by ${Math.round(areaDeltaRatio * 100)}% from ${bestMetric.label} (${bestMetric.valueM2.toFixed(0)} m²)`
      );
    }
  }

  // 3. Text Density & Notes / Schedule Demotion (0 to -45)
  const insideTokens = textTokens.filter((tok) => {
    const cx = tok.xMm + tok.widthMm / 2;
    const cy = tok.yMm + tok.heightMm / 2;
    return isPointInPolyMm({ x: cx, y: cy }, loop);
  });

  const nonStructuralTokens = insideTokens.filter(
    (tok) => !STRUCTURAL_LABEL_RE.test(tok.text.trim())
  );
  const proseChunks = nonStructuralTokens.filter(
    (tok) => tok.text.trim().length >= 12 || /\s/.test(tok.text.trim())
  );
  const combinedInsideText = nonStructuralTokens.map((t) => t.text).join(' ');
  const hasNotesKeyword = NOTES_PROSE_KEYWORD_RE.test(combinedInsideText);
  const textTokensInside = nonStructuralTokens.length;
  const textDensityPerM2 = areaM2 > 0 ? +(textTokensInside / areaM2).toFixed(3) : textTokensInside;

  const isNotesLike =
    hasNotesKeyword ||
    proseChunks.length >= 4 ||
    (textTokensInside >= 10 && textDensityPerM2 >= 0.32) ||
    (textTokensInside >= 18 && pageRole !== 'floor');

  let textDensityPenalty = 0;
  if (isNotesLike) {
    textDensityPenalty = -45;
    penalties.push(
      hasNotesKeyword
        ? 'Notes / schedule / title panel detected — heavily demoted'
        : `Text-heavy interior (${textTokensInside} prose tokens) — likely notes block`
    );
  } else if (textTokensInside >= 8 && textDensityPerM2 >= 0.18 && pageRole !== 'floor') {
    textDensityPenalty = -22;
    penalties.push(`Elevated interior text density (${textTokensInside} labels)`);
  } else if (textTokensInside <= 4) {
    reasons.push('Low interior text clutter');
  }

  // 4. Proximity to 5–40 m Building Dimension Chains (0..20)
  const padMm = 26;
  const nearbyDimsM: number[] = [];
  for (const dt of dimTokens) {
    const inExpandedBox =
      dt.xMm >= boundsMm.minX - padMm &&
      dt.xMm <= boundsMm.maxX + padMm &&
      dt.yMm >= boundsMm.minY - padMm &&
      dt.yMm <= boundsMm.maxY + padMm;
    if (!inExpandedBox) continue;
    const inInnerBox = isPointInPolyMm({ x: dt.xMm, y: dt.yMm }, loop);
    if (!inInnerBox || dt.valM >= 5) {
      nearbyDimsM.push(dt.valM);
    }
  }
  const buildingClassDims = nearbyDimsM.filter((v) => v >= 4.5 && v <= 45);
  let dimensionProximityScore = 0;
  if (buildingClassDims.length >= 2) {
    dimensionProximityScore = 20;
    reasons.push(`Anchored by ${buildingClassDims.length} building-scale dimensions (5–40 m)`);
  } else if (buildingClassDims.length === 1) {
    dimensionProximityScore = 12;
    reasons.push(`Near ${buildingClassDims[0].toFixed(1)} m dimension chain`);
  } else if (nearbyDimsM.length > 0) {
    dimensionProximityScore = 5;
  }

  // 5. Page Role Score (0..15, or -50 on non-plan)
  let pageRoleScore = 0;
  if (pageRole === 'roof') {
    pageRoleScore = 15;
    reasons.push('On dedicated Roof Plan sheet');
  } else if (pageRole === 'floor') {
    pageRoleScore = 8;
  } else if (pageRole === 'site' || pageRole === 'details' || pageRole === 'elevation' || pageRole === 'notes') {
    pageRoleScore = -50;
    penalties.push(`Sheet role "${pageRole}" cannot serve as primary roof geometry`);
  }

  // 6. Geometric Complexity & Structural Credibility (0..15)
  let structuralComplexityScore = 0;
  const sheetLarge = Math.max(pageWidthMm, pageHeightMm) >= 285;
  if (areaM2 < 12 && sheetLarge) {
    structuralComplexityScore = -20;
    penalties.push(`Tiny ${areaM2.toFixed(1)} m² loop on architectural sheet — likely stamp/callout`);
  } else if (areaM2 >= 25 && areaM2 <= 1500) {
    structuralComplexityScore += 10;
    if (loop.length >= 4 && loop.length <= 24) {
      structuralComplexityScore += 5;
      if (loop.length >= 6) {
        reasons.push(`Multi-wing structural footprint (${loop.length} vertices)`);
      }
    }
  } else if (areaM2 >= 12 && areaM2 < 25) {
    structuralComplexityScore = 5;
  }

  if (stitchedGapsCount > 0) {
    penalties.push(`Stitched ${stitchedGapsCount} broken CAD gap${stitchedGapsCount === 1 ? '' : 's'}`);
  }

  const rawTotal =
    scaleEdgeScore +
    areaAgreementScore +
    textDensityPenalty +
    dimensionProximityScore +
    pageRoleScore +
    structuralComplexityScore;
  const totalScore = Math.max(0, Math.min(100, Math.round(rawTotal)));

  return {
    scaleEdgeScore,
    areaAgreementScore,
    textDensityPenalty,
    dimensionProximityScore,
    pageRoleScore,
    structuralComplexityScore,
    totalScore,
    reasons,
    penalties,
    textTokensInside,
    textDensityPerM2,
    isNotesLike,
    nearbyDimsM: nearbyDimsM.slice(0, 8),
    areaDeltaRatio
  };
}

export interface DiagnosticsEvaluationInput {
  pageRole: TriagePageRole;
  pageWidthMm: number;
  pageHeightMm: number;
  primaryCandidate: EnvelopeIntentCandidateOutline | null;
  allCandidates: EnvelopeIntentCandidateOutline[];
  includedAreaM2: number;
  pitchDeg: number | null;
  buildingAreas: EnvelopeIntentAreaMetric[];
  warnings: string[];
  existingBlockers: string[];
  stitchedGapsCount: number;
  partialSegmentsCount?: number;
  explicitUserCandidatePick: boolean;
  allowAreaMismatchOverride: boolean;
  hasSecondaryBodies: boolean;
  matchedBy: EnvelopeIntentCandidateOutline['matchedBy'];
}

export interface DiagnosticsEvaluationResult {
  blockers: string[];
  warnings: string[];
  confidenceTier: TriageConfidenceTier;
  diagnostics: TriageDiagnostics;
}

/**
 * Evaluates explicit domain gates:
 * - Notes/schedule ban
 * - >35% printed Roof/Coverage/Footprint area conflict blocker (or >35% when unverified by overall dims)
 * - Single tiny loop (<18 m²) on large sheet suspect gate
 * - Multiple large ambiguous candidates -> low confidence / candidate picker required
 */
export function evaluateTriageRulesAndDiagnostics(
  input: DiagnosticsEvaluationInput
): DiagnosticsEvaluationResult {
  const {
    pageRole,
    pageWidthMm,
    pageHeightMm,
    primaryCandidate,
    allCandidates,
    includedAreaM2,
    pitchDeg,
    buildingAreas,
    warnings: initialWarnings,
    existingBlockers,
    stitchedGapsCount,
    partialSegmentsCount,
    explicitUserCandidatePick,
    allowAreaMismatchOverride,
    hasSecondaryBodies,
    matchedBy
  } = input;

  const blockers = [...existingBlockers];
  const warnings = [...initialWarnings];
  const rulesTriggered: string[] = [];
  const recoveryActions = new Set<TriageRecoveryAction>();

  if (allCandidates.some((c) => c.rubric?.isNotesLike)) {
    rulesTriggered.push('notes_panel_demoted');
  }

  if (primaryCandidate?.holes && primaryCandidate.holes.length > 0) {
    rulesTriggered.push('courtyard_hole_detected');
  }

  if ((primaryCandidate?.rubric?.nearbyDimsM.filter((d) => d >= 5 && d <= 40).length ?? 0) > 0) {
    rulesTriggered.push('dim_5_40m_boost');
  }

  // Area conflict gate (> ~35% vs printed roof / coverage / footprint area, or any printed area when dims unconfirmed)
  let areaConflict: TriageDiagnostics['areaConflict'];
  const prioritizedAreas = [...buildingAreas].sort((a, b) => {
    const rank = (lbl: string) =>
      /\b(?:net\s+roof|gross\s+roof|roof\s+area|roof\s+coverage|building\s+coverage|footprint)\b/i.test(lbl)
        ? 0
        : 1;
    return rank(a.label) - rank(b.label);
  });
  const refMetric = prioritizedAreas[0] ?? null;
  if (refMetric && includedAreaM2 > 0) {
    const diffRatio = getAreaDiffAgainstMetric(includedAreaM2, refMetric, pitchDeg);
    const diffPct = Math.round(diffRatio * 100);
    const isRoofOrCoverageMetric = /\b(?:roof|coverage|footprint)\b/i.test(refMetric.label);
    const dimsConfirmedBothAxes = matchedBy === 'tight' || matchedBy === 'relaxed' || matchedBy === 'swapped';
    const isSevereMismatch =
      diffRatio > 0.35 &&
      (isRoofOrCoverageMetric || !dimsConfirmedBothAxes || diffRatio > 0.45);

    if (diffRatio > 0.15) {
      areaConflict = {
        extractedM2: +includedAreaM2.toFixed(1),
        printedM2: +refMetric.valueM2.toFixed(1),
        printedLabel: refMetric.label,
        diffPct,
        blocked: isSevereMismatch && !allowAreaMismatchOverride && !explicitUserCandidatePick
      };

      if (isSevereMismatch) {
        rulesTriggered.push('area_mismatch_gt_35pct');
        recoveryActions.add('cycle_candidate');
        recoveryActions.add('pick_on_canvas');
        recoveryActions.add('ignore_region');
        recoveryActions.add('manual_scale');
        recoveryActions.add('import_partial');
        if (!allowAreaMismatchOverride && !explicitUserCandidatePick) {
          const msg = `Area conflict (${diffPct}%): best outline is ${includedAreaM2.toFixed(1)} m² but plan states ${refMetric.valueM2.toFixed(1)} m² (${refMetric.label}) — likely notes panel, wrong scale, or partial wing.`;
          if (!blockers.some((b) => b.includes('Area conflict'))) {
            blockers.push(msg);
          }
        }
      }
    }
  }

  // Single tiny loop on a large sheet rule
  const isLargeSheet = Math.max(pageWidthMm, pageHeightMm) >= 285;
  const tinyLoopSuspect = Boolean(
    primaryCandidate &&
      primaryCandidate.areaM2 < 18 &&
      isLargeSheet &&
      !explicitUserCandidatePick &&
      (allCandidates.length <= 1 || matchedBy === 'unconstrained')
  );
  if (tinyLoopSuspect && primaryCandidate) {
    rulesTriggered.push('tiny_loop_on_large_sheet');
    recoveryActions.add('pick_on_canvas');
    recoveryActions.add('manual_scale');
    recoveryActions.add('switch_page');
    recoveryActions.add('import_partial');
    warnings.push(
      `Extracted loop is only ${primaryCandidate.areaM2.toFixed(1)} m² on a full drawing sheet — verify this is not a stamp, inset, or wrong scale.`
    );
  }

  // Notes-like loop forced as best fallback
  if (primaryCandidate?.rubric?.isNotesLike && !explicitUserCandidatePick) {
    rulesTriggered.push('notes_only_fallback');
    recoveryActions.add('ignore_region');
    recoveryActions.add('cycle_candidate');
    recoveryActions.add('pick_on_canvas');
    blockers.push(
      `Best closed box (${primaryCandidate.areaM2.toFixed(1)} m²) appears to be a notes/schedule panel rather than roof geometry — mark it to ignore or pick the roof outline.`
    );
  }

  // Multiple plausible large candidates -> require explicit confirm / picker when ambiguous
  const credibleNonNotes = allCandidates.filter(
    (c) => !c.rubric?.isNotesLike && c.areaM2 >= 25
  );
  let ambiguousCandidates = false;
  if (credibleNonNotes.length >= 2 && !explicitUserCandidatePick && !hasSecondaryBodies) {
    const top1 = credibleNonNotes[0];
    const top2 = credibleNonNotes[1];
    const scoreGap = (top1.rubric?.totalScore ?? 0) - (top2.rubric?.totalScore ?? 0);
    const dimsAlreadyLockedWinner =
      (matchedBy === 'tight' || matchedBy === 'relaxed') &&
      (top1.rubric?.totalScore ?? 0) >= 75 &&
      top2.matchedBy === 'unconstrained' &&
      scoreGap >= 20;
    if (!dimsAlreadyLockedWinner && scoreGap <= 18) {
      ambiguousCandidates = true;
      rulesTriggered.push('multiple_large_candidates');
      recoveryActions.add('cycle_candidate');
      recoveryActions.add('pick_on_canvas');
      warnings.push(
        `Multiple plausible roof outlines (${credibleNonNotes.length} candidates ≥25 m²) — review highlighted candidates or add secondary body.`
      );
    }
  }

  if (stitchedGapsCount > 0) {
    rulesTriggered.push('near_loop_cad_stitched');
  }

  if (pageRole !== 'roof' && pageRole !== 'floor') {
    rulesTriggered.push('page_role_non_roof');
    recoveryActions.add('switch_page');
  }

  let confidenceTier: TriageConfidenceTier;
  if (blockers.length > 0 || !primaryCandidate) {
    confidenceTier = 'blocked';
    if (primaryCandidate) recoveryActions.add('import_partial');
  } else if (ambiguousCandidates || tinyLoopSuspect || (primaryCandidate.rubric?.totalScore ?? 0) < 50) {
    confidenceTier = 'low';
    recoveryActions.add('cycle_candidate');
    recoveryActions.add('pick_on_canvas');
  } else if (
    warnings.length > 0 ||
    stitchedGapsCount > 0 ||
    pageRole === 'floor' ||
    matchedBy === 'unconstrained'
  ) {
    confidenceTier = 'medium';
  } else {
    confidenceTier = 'high';
  }

  let headline = 'Roof envelope extracted cleanly.';
  if (confidenceTier === 'blocked') {
    if (areaConflict?.blocked) {
      headline = `Best outline is ${areaConflict.extractedM2.toFixed(1)} m² but plan states ${areaConflict.printedM2.toFixed(1)} m² (${areaConflict.printedLabel}) — likely notes panel, wrong scale, or partial wing.`;
    } else if (blockers.length > 0) {
      headline = blockers[0];
    } else {
      headline = 'No credible roof outline extracted from this sheet.';
    }
  } else if (confidenceTier === 'low') {
    headline = ambiguousCandidates
      ? `${credibleNonNotes.length} plausible roof envelopes detected — confirm primary roof outline or add secondary bodies.`
      : tinyLoopSuspect
        ? `Extracted outline is unusually small (${primaryCandidate?.areaM2.toFixed(1)} m²) — confirm scale or pick the true outline.`
        : 'Low geometry confidence — verify candidate outline before importing.';
  } else if (confidenceTier === 'medium') {
    headline =
      warnings[0] ??
      (pageRole === 'floor'
        ? 'Using floor-plan footprint proxy (interior partition lines kept empty).'
        : 'Envelope extracted with minor notes — review warnings before takeoff.');
  } else if (hasSecondaryBodies) {
    headline = 'Multi-body roof envelope extracted with high confidence.';
  }

  return {
    blockers,
    warnings,
    confidenceTier,
    diagnostics: {
      confidenceTier,
      headline,
      ...(areaConflict ? { areaConflict } : {}),
      multiBodyDetected: hasSecondaryBodies || credibleNonNotes.length >= 2,
      ambiguousCandidates,
      tinyLoopSuspect,
      stitchedGapsCount,
      ...(partialSegmentsCount !== undefined ? { partialSegmentsCount } : {}),
      recoveryActions: [...recoveryActions],
      rulesTriggered
    }
  };
}
