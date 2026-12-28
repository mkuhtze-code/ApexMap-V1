/**
 * Archtech Architectural Roofing - Sheet Metal & Flashing Geometry Engine
 *
 * Implements deterministic engineering calculations for architectural sheet metal folding:
 * - Bend Allowance (BA), Bend Deduction (BD), Setback (SB), and K-Factor
 * - Developed Blank Width (L_blank)
 * - Standard architectural coil materials (0.55mm Vitor+, 0.75mm MagnaFlow, etc.)
 * - Girth tier pricing classification
 * - Fold sequence generation (Brake press operation instructions)
 * - Polyline geometry validation & developed length calculations
 */

import { FlashingEndTreatment, FlashingGirthTier, FlashingProfile, FlashingSegment, PaintSide } from '../types/crm';

export interface SheetMetalMaterialSpec {
  id: string;
  name: string;
  thicknessMm: number;
  defaultInsideRadiusMm: number;
  kFactor: number; // Neutral axis offset factor (typically 0.33 to 0.45 for air bending)
  minBendRadiusMm: number;
  maxRecommendedLengthM: number;
  minFlangeMm: number;
  availableFinishes: string[];
}

export const STANDARD_SHEET_MATERIALS: Record<string, SheetMetalMaterialSpec> = {
  'vitor_055': {
    id: 'vitor_055',
    name: 'Kiwicolour® Vitor+ PVDF Steel',
    thicknessMm: 0.55,
    defaultInsideRadiusMm: 0.8,
    kFactor: 0.38,
    minBendRadiusMm: 0.6,
    maxRecommendedLengthM: 6.0,
    minFlangeMm: 10,
    availableFinishes: ['FlaxPod', 'Slate Grey', 'Titania', 'Ebony', 'Grey Friars', 'Sandstone']
  },
  'magnaflow_075': {
    id: 'magnaflow_075',
    name: 'The Roofing Store MagnaFlow® Alloy',
    thicknessMm: 0.75,
    defaultInsideRadiusMm: 1.0,
    kFactor: 0.40,
    minBendRadiusMm: 0.8,
    maxRecommendedLengthM: 6.0,
    minFlangeMm: 12,
    availableFinishes: ['Slate Grey', 'FlaxPod', 'Cloud Grey', 'Lignite']
  },
  'zenex_055': {
    id: 'zenex_055',
    name: 'Kiwicolour® Zenex+ Extreme Coastal',
    thicknessMm: 0.55,
    defaultInsideRadiusMm: 0.8,
    kFactor: 0.38,
    minBendRadiusMm: 0.6,
    maxRecommendedLengthM: 6.0,
    minFlangeMm: 10,
    availableFinishes: ['Zenex Anthracite', 'Zenex Dune', 'Zenex Titanium']
  },
  'corten_070': {
    id: 'corten_070',
    name: 'Architectural Corten Weathering Steel',
    thicknessMm: 0.70,
    defaultInsideRadiusMm: 1.5,
    kFactor: 0.42,
    minBendRadiusMm: 1.2,
    maxRecommendedLengthM: 3.0,
    minFlangeMm: 14,
    availableFinishes: ['Natural Weathered Patina']
  },
  'copper_060': {
    id: 'copper_060',
    name: 'Architectural Pure Half-Hard Copper',
    thicknessMm: 0.60,
    defaultInsideRadiusMm: 0.6,
    kFactor: 0.35,
    minBendRadiusMm: 0.5,
    maxRecommendedLengthM: 3.0,
    minFlangeMm: 10,
    availableFinishes: ['Natural Bright', 'Pre-Patinated Brown']
  },
  'aluminium_080': {
    id: 'aluminium_080',
    name: 'Marine-Grade 5005 Aluminium',
    thicknessMm: 0.80,
    defaultInsideRadiusMm: 1.2,
    kFactor: 0.42,
    minBendRadiusMm: 1.0,
    maxRecommendedLengthM: 6.0,
    minFlangeMm: 12,
    availableFinishes: ['Mill Finish', 'Powdercoated', 'Anodized 25um']
  }
};

export const NZ_COLORSTEEL_HEX: Record<string, string> = {
  flaxpod: '#2c2f2c',
  ebony: '#222426',
  'slate grey': '#4b5563',
  'grey friars': '#555b61',
  titania: '#d6d4c7',
  sandstone: '#9c927d',
  'sandstone grey': '#8d8980',
  ironsand: '#433d38',
  karaka: '#3a4637',
  thunder: '#4e545c',
  'cloud grey': '#b8bec4',
  lignite: '#4f4339',
  'zenex anthracite': '#2f3439',
  'zenex dune': '#b5a795',
  'zenex titanium': '#7c8288',
  'natural weathered patina': '#8c4a27',
  'natural bright': '#c87344',
  'pre-patinated brown': '#5c3c28',
  'mill finish': '#b6bec6'
};

export function resolveColorsteelHex(colorName?: string, fallbackHex = '#2c2f2c'): string {
  if (!colorName) return fallbackHex;
  const normalized = colorName.trim().toLowerCase();
  if (NZ_COLORSTEEL_HEX[normalized]) return NZ_COLORSTEEL_HEX[normalized];
  for (const [key, hex] of Object.entries(NZ_COLORSTEEL_HEX)) {
    if (normalized.includes(key)) return hex;
  }
  if (/^#[0-9a-f]{6}$/i.test(normalized)) return normalized;
  return fallbackHex;
}

export function resolveMaterialKeyFromName(materialName?: string, thicknessMm?: number): string {
  const raw = (materialName || '').toLowerCase();
  if (raw.includes('magnaflow') || raw.includes('0.75')) return 'magnaflow_075';
  if (raw.includes('zenex')) return 'zenex_055';
  if (raw.includes('corten')) return 'corten_070';
  if (raw.includes('copper')) return 'copper_060';
  if (raw.includes('aluminium') || raw.includes('aluminum') || raw.includes('5005')) return 'aluminium_080';
  if (typeof thicknessMm === 'number' && thicknessMm >= 0.72) return 'magnaflow_075';
  return 'vitor_055';
}

export const DEFAULT_FLASHING_BMT_MM = 0.55;

export interface ResolveFlashingVisualThicknessOptions {
  bmtMm?: number | null;
  displayScale?: number;
  minMm?: number;
  maxMm?: number;
}

/**
 * Resolves a physically calibrated visual sheet thickness in millimetres from
 * material BMT (e.g. 0.40/0.55/0.75mm), strictly clamped to plausible thin
 * sheet-metal gauge range. Never scales from leg length or blank width.
 */
export function resolveFlashingVisualThicknessMm(
  options: ResolveFlashingVisualThicknessOptions = {}
): number {
  const rawBmt = options.bmtMm;
  const safeBmt =
    typeof rawBmt === 'number' && Number.isFinite(rawBmt) && rawBmt > 0
      ? Math.min(3.0, Math.max(0.25, rawBmt))
      : DEFAULT_FLASHING_BMT_MM;
  const scale =
    typeof options.displayScale === 'number' &&
    Number.isFinite(options.displayScale) &&
    options.displayScale > 0
      ? options.displayScale
      : 1.5;
  const minMm =
    typeof options.minMm === 'number' && Number.isFinite(options.minMm) && options.minMm > 0
      ? options.minMm
      : 0.65;
  const maxMm =
    typeof options.maxMm === 'number' && Number.isFinite(options.maxMm) && options.maxMm >= minMm
      ? options.maxMm
      : 2.2;
  const scaled = safeBmt * scale;
  return +Math.min(maxMm, Math.max(minMm, scaled)).toFixed(4);
}

/**
 * Converts calibrated sheet visual thickness into target 3D scene units once
 * (e.g. unitsPerMm = 1 in 1mm piece viewer; unitsPerMm = 0.001 in 1m roof 3D).
 */
export function resolveFlashingThicknessSceneUnits(
  options: ResolveFlashingVisualThicknessOptions & { unitsPerMm: number }
): number {
  const unitsPerMm =
    typeof options.unitsPerMm === 'number' &&
    Number.isFinite(options.unitsPerMm) &&
    options.unitsPerMm > 0
      ? options.unitsPerMm
      : 1;
  const mm = resolveFlashingVisualThicknessMm(options);
  return +(mm * unitsPerMm).toFixed(6);
}

export interface BendCalculationResult {
  interiorAngleDeg: number;
  bendAngleDeg: number; // Turn from straight = 180 - interiorAngle
  insideRadiusMm: number;
  thicknessMm: number;
  kFactor: number;
  bendAllowanceMm: number; // Arc length along neutral axis
  setbackMm: number;
  bendDeductionMm: number; // Amount subtracted from sum of outside leg lengths
}

/**
 * Calculates precision sheet metal bend parameters based on standard mechanical engineering formulas:
 * 
 * Bend Angle phi = 180° - Interior Angle (in degrees)
 * Bend Allowance (BA) = (pi / 180) * phi * (R + K * T)
 * Outside Setback (OSSB) = tan(phi / 2) * (R + T)
 * Bend Deduction (BD) = 2 * OSSB - BA
 */
export function calculateBendParameters(
  interiorAngleDeg: number,
  thicknessMm: number,
  insideRadiusMm: number = 0.8,
  kFactor: number = 0.38
): BendCalculationResult {
  // Clamp interior angle to physical folding range: 10° to 179°
  const clampedInterior = Math.max(10, Math.min(179, interiorAngleDeg));
  const bendAngleDeg = 180 - clampedInterior;
  const phiRad = (bendAngleDeg * Math.PI) / 180;

  // Bend Allowance (neutral axis arc)
  const bendAllowanceMm = phiRad * (insideRadiusMm + kFactor * thicknessMm);

  // Outside Setback (distance from apex to tangent point)
  const halfPhi = phiRad / 2;
  const setbackMm = Math.tan(halfPhi) * (insideRadiusMm + thicknessMm);

  // Bend Deduction
  const bendDeductionMm = 2 * setbackMm - bendAllowanceMm;

  return {
    interiorAngleDeg: clampedInterior,
    bendAngleDeg,
    insideRadiusMm,
    thicknessMm,
    kFactor,
    bendAllowanceMm: Math.round(bendAllowanceMm * 100) / 100,
    setbackMm: Math.round(setbackMm * 100) / 100,
    bendDeductionMm: Math.round(bendDeductionMm * 100) / 100
  };
}

export interface FlashingLeg {
  id: string;
  lengthMm: number;
  /** Unified taper specification (start/end width mm); preferred over endLengthMm. */
  taper?: { startWidthMm: number; endWidthMm: number } | null;
  /** @deprecated Legacy finish-end leg length (mm); read as fallback when `taper` is absent. */
  endLengthMm?: number;
  interiorAngleDeg?: number; // Interior angle to next leg (undefined for last leg)
  turnDirection?: -1 | 1; // -1 = down/CW, 1 = up/CCW
  kind?: 'leg' | 'open_hem' | 'closed_hem' | 'crush_fold' | 'drip' | 'return' | 'safety_fold' | 'hem';
  hemGapMm?: number; // For open hem, gap between return and base leg (e.g. 1.5mm to 3.0mm)
  locked?: boolean;
}

export interface WorkshopBendStep {
  stepNumber: number;
  legIndex: number;
  bendAngleDeg: number;
  interiorAngleDeg: number;
  bendDirection: 'UP' | 'DOWN';
  foldType: 'Standard Bend' | 'Open Teardrop Hem' | 'Crushed Safety Hem' | 'Drip Kick';
  stopPositionMm: number; // Backgauge position from edge at start end
  endStopPositionMm?: number; // Backgauge position at finish end when tapered
  bendAllowanceMm: number;
  setbackMm: number;
  bendDeductionMm: number;
  faceOrientation: 'Inside Paint' | 'Outside Paint';
  recommendedFoldOrder: number;
  foldOrderReason?: string;
  isTapered?: boolean;
  notes: string;
}

export interface FlashingCalculationSummary {
  nominalSumMm: number;
  developedBlankWidthMm: number;
  startBlankWidthMm: number;
  endBlankWidthMm: number;
  isTapered: boolean;
  paintSide: 'outside' | 'inside';
  totalBendDeductionMm: number;
  endAllowanceMm: number;
  girthTier: FlashingGirthTier;
  recommendedSlitWidthMm: number;
  slittingWasteMm: number;
  totalPieceLengthLm: number;
  pieceCount: number;
  totalLinearMetres: number;
  totalWeightKg: number;
  materialSpec: SheetMetalMaterialSpec;
  bendSteps: WorkshopBendStep[];
  optimalFoldSequence: number[];
}

/**
 * Classifies a developed blank width into Archtech's standard pricing girth tiers.
 */
export function classifyGirthTier(developedWidthMm: number): FlashingGirthTier {
  if (developedWidthMm <= 150) return '0-150mm';
  if (developedWidthMm <= 300) return '151-300mm';
  if (developedWidthMm <= 450) return '301-450mm';
  if (developedWidthMm <= 600) return '451-600mm';
  if (developedWidthMm <= 900) return '601-900mm';
  return '901-1200mm';
}

/**
 * Standard master coil slit widths available from The Roofing Store (NZ).
 * Rollformers and slitter tables slice master 1220mm coils into these standard blanks:
 */
export const STANDARD_SLIT_WIDTHS = [100, 150, 200, 250, 300, 350, 400, 450, 500, 600, 750, 900, 1200];

export function computeEndTreatmentCutAllowanceMm(end?: FlashingEndTreatment): number {
  if (!end || end.type === 'square') return 0;
  if (end.type === 'stop_end') return Math.max(15, Math.min(80, Number(end.turnMm) || 25));
  if (end.type === 'kick_out') return Math.max(15, Math.min(60, Number(end.turnMm) || 20));
  if (end.type === 'mitre_left_45' || end.type === 'mitre_right_45') return 0;
  return 0;
}

/**
 * Calculates the complete engineering fabrication profile for a flashing.
 */
export function calculateFlashingEngineering(
  legs: FlashingLeg[],
  materialKey: string = 'vitor_055',
  pieceLengthLm: number = 3.0,
  pieceCount: number = 1,
  options?: {
    paintSide?: PaintSide;
    endTreatments?: {
      left?: FlashingEndTreatment;
      right?: FlashingEndTreatment;
    };
  }
): FlashingCalculationSummary {
  const material = STANDARD_SHEET_MATERIALS[materialKey] || STANDARD_SHEET_MATERIALS['vitor_055'];
  const paintSide = options?.paintSide === 'inside' || options?.paintSide === 'right' ? 'inside' : 'outside';

  const resolveStartLen = (leg: FlashingLeg) =>
    Number(leg.taper ? leg.taper.startWidthMm : leg.lengthMm) || 0;
  const resolveEndLen = (leg: FlashingLeg) =>
    Number(leg.taper ? leg.taper.endWidthMm : leg.endLengthMm ?? leg.lengthMm) || 0;

  // 1. Calculate nominal sums (start vs finish end for tapered flashings)
  const startNominalSumMm = legs.reduce((acc, leg) => acc + resolveStartLen(leg), 0);
  const endNominalSumMm = legs.reduce((acc, leg) => acc + resolveEndLen(leg), 0);
  const isTapered = legs.some(
    (leg) => Math.abs(resolveEndLen(leg) - resolveStartLen(leg)) >= 0.5
  );
  const nominalSumMm = Math.max(startNominalSumMm, endNominalSumMm);

  // 2. Calculate bend deductions for all interior corners
  let totalBendDeductionMm = 0;
  const bendSteps: WorkshopBendStep[] = [];
  let cumulativeLength = 0;
  let endCumulativeLength = 0;

  legs.forEach((leg, idx) => {
    const startLen = resolveStartLen(leg);
    const endLen = resolveEndLen(leg);
    cumulativeLength += startLen;
    endCumulativeLength += endLen;
    const legTapered = Math.abs(startLen - endLen) >= 0.5;

    if (idx < legs.length - 1 && leg.interiorAngleDeg !== undefined) {
      const isHem =
        leg.kind === 'closed_hem' ||
        leg.kind === 'crush_fold' ||
        ((leg.kind === 'safety_fold' || leg.kind === 'hem') && leg.interiorAngleDeg <= 15);
      const isOpenHem = leg.kind === 'open_hem';
      const isStraightSplit = !isHem && !isOpenHem && leg.interiorAngleDeg >= 179.5;

      if (isStraightSplit) {
        return;
      }

      const direction: 'UP' | 'DOWN' = leg.turnDirection === -1 ? 'DOWN' : 'UP';
      const faceOrientation: 'Inside Paint' | 'Outside Paint' =
        (paintSide === 'inside' && direction === 'UP') || (paintSide === 'outside' && direction === 'DOWN')
          ? 'Inside Paint'
          : 'Outside Paint';

      if (isHem) {
        // Flat crush fold: material doubles back onto itself
        const hemDeduction = Math.round(0.5 * material.thicknessMm * 100) / 100;
        totalBendDeductionMm += hemDeduction;

        bendSteps.push({
          stepNumber: bendSteps.length + 1,
          legIndex: idx,
          bendAngleDeg: 180,
          interiorAngleDeg: 0,
          bendDirection: direction,
          foldType: 'Crushed Safety Hem',
          stopPositionMm: Math.round((cumulativeLength - totalBendDeductionMm * 0.5) * 10) / 10,
          ...(isTapered
            ? {
                endStopPositionMm:
                  Math.round((endCumulativeLength - totalBendDeductionMm * 0.5) * 10) / 10,
                isTapered: legTapered
              }
            : {}),
          bendAllowanceMm: Math.round(material.thicknessMm * 1.1 * 100) / 100,
          setbackMm: Math.round(material.thicknessMm * 0.8 * 100) / 100,
          bendDeductionMm: hemDeduction,
          faceOrientation,
          recommendedFoldOrder: 0,
          notes: 'Pre-bend 35° acute then flatten in hem bed.'
        });
      } else if (isOpenHem) {
        const gap = leg.hemGapMm || 2.0;
        const hemDeduction = Math.round((0.3 * material.thicknessMm + gap * 0.2) * 100) / 100;
        totalBendDeductionMm += hemDeduction;

        bendSteps.push({
          stepNumber: bendSteps.length + 1,
          legIndex: idx,
          bendAngleDeg: 175,
          interiorAngleDeg: 5,
          bendDirection: direction,
          foldType: 'Open Teardrop Hem',
          stopPositionMm: Math.round((cumulativeLength - totalBendDeductionMm * 0.5) * 10) / 10,
          ...(isTapered
            ? {
                endStopPositionMm:
                  Math.round((endCumulativeLength - totalBendDeductionMm * 0.5) * 10) / 10,
                isTapered: legTapered
              }
            : {}),
          bendAllowanceMm: Math.round((Math.PI * (gap * 0.5 + material.kFactor * material.thicknessMm)) * 100) / 100,
          setbackMm: Math.round((gap * 0.5 + material.thicknessMm) * 100) / 100,
          bendDeductionMm: hemDeduction,
          faceOrientation,
          recommendedFoldOrder: 0,
          notes: `Fold with ${gap} mm spacer cleat.`
        });
      } else {
        const bendParams = calculateBendParameters(
          leg.interiorAngleDeg,
          material.thicknessMm,
          material.defaultInsideRadiusMm,
          material.kFactor
        );
        totalBendDeductionMm += bendParams.bendDeductionMm;

        const isDrip = leg.kind === 'drip' || leg.interiorAngleDeg > 120;

        bendSteps.push({
          stepNumber: bendSteps.length + 1,
          legIndex: idx,
          bendAngleDeg: bendParams.bendAngleDeg,
          interiorAngleDeg: bendParams.interiorAngleDeg,
          bendDirection: direction,
          foldType: isDrip ? 'Drip Kick' : 'Standard Bend',
          stopPositionMm: Math.round(cumulativeLength * 10) / 10,
          ...(isTapered
            ? {
                endStopPositionMm: Math.round(endCumulativeLength * 10) / 10,
                isTapered: legTapered
              }
            : {}),
          bendAllowanceMm: bendParams.bendAllowanceMm,
          setbackMm: bendParams.setbackMm,
          bendDeductionMm: bendParams.bendDeductionMm,
          faceOrientation,
          recommendedFoldOrder: 0,
          notes: `Bend ${bendParams.bendAngleDeg} ° (Interior ${bendParams.interiorAngleDeg} °)`
        });
      }
    }
  });

  // Compute optimal folder sequence:
  // 1) Crushed / Open hems first while sheet is completely flat
  // 2) Outer boundary drip kicks & short end returns next (furthest from sheet midpoint)
  // 3) Remaining main bends worked symmetrically toward center to preserve backgauge clearance
  if (bendSteps.length > 0) {
    const midIdx = (legs.length - 1) / 2;
    const ranked = bendSteps
      .map((step) => {
        const isHemStep =
          step.foldType === 'Crushed Safety Hem' || step.foldType === 'Open Teardrop Hem';
        const isEdgeBend = step.legIndex === 0 || step.legIndex === legs.length - 2;
        const isDripStep = step.foldType === 'Drip Kick';
        let priority = 3;
        let reason = 'Main body bend after edge hems';
        if (isHemStep) {
          priority = 0;
          reason = 'Pre-fold hem while sheet is flat';
        } else if (isEdgeBend && isDripStep) {
          priority = 1;
          reason = 'Outer perimeter drip/kick before box closes';
        } else if (isEdgeBend) {
          priority = 2;
          reason = 'Outer flange folded before internal bends';
        }
        const edgeDist = Math.abs(step.legIndex - midIdx);
        return { step, priority, edgeDist, reason };
      })
      .sort((a, b) => {
        if (a.priority !== b.priority) return a.priority - b.priority;
        if (b.edgeDist !== a.edgeDist) return b.edgeDist - a.edgeDist;
        return a.step.stepNumber - b.step.stepNumber;
      });

    ranked.forEach((entry, orderIdx) => {
      entry.step.recommendedFoldOrder = orderIdx + 1;
      entry.step.foldOrderReason = entry.reason;
    });
  }

  const optimalFoldSequence = [...bendSteps]
    .sort((a, b) => a.recommendedFoldOrder - b.recommendedFoldOrder)
    .map((s) => s.stepNumber);

  const endAllowanceMm =
    computeEndTreatmentCutAllowanceMm(options?.endTreatments?.left) +
    computeEndTreatmentCutAllowanceMm(options?.endTreatments?.right);

  // True Developed Blank Width (both ends when tapered; slit uses wider end)
  const startBlankWidthMm = Math.max(
    10,
    Math.round((startNominalSumMm - totalBendDeductionMm) * 10) / 10
  );
  const endBlankWidthMm = Math.max(
    10,
    Math.round((endNominalSumMm - totalBendDeductionMm) * 10) / 10
  );
  const developedBlankWidthMm = Math.max(startBlankWidthMm, endBlankWidthMm);
  const avgBlankWidthMm = (startBlankWidthMm + endBlankWidthMm) / 2;
  const girthTier = classifyGirthTier(developedBlankWidthMm);

  // Find optimal coil slit width
  const recommendedSlitWidthMm = STANDARD_SLIT_WIDTHS.find(w => w >= developedBlankWidthMm) || 1200;
  const slittingWasteMm = recommendedSlitWidthMm - developedBlankWidthMm;

  // Total Linear Metres & Total Weight (using mean blank width for accurate tapered mass)
  const effectivePieceLenLm = pieceLengthLm + endAllowanceMm / 1000;
  const totalLinearMetres = Math.round(effectivePieceLenLm * pieceCount * 100) / 100;

  // Approximate weight in kg (Density: Steel ~7.85 g/cm³, Alu ~2.7 g/cm³, Copper ~8.96 g/cm³)
  let densityGcm3 = 7.85;
  if (materialKey.includes('aluminium')) densityGcm3 = 2.70;
  else if (materialKey.includes('copper')) densityGcm3 = 8.96;

  // Area m² = (avgBlankWidthMm / 1000) * totalLinearMetres
  const totalAreaM2 = (avgBlankWidthMm / 1000) * totalLinearMetres;
  const volumeCm3 = totalAreaM2 * 10000 * (material.thicknessMm / 10);
  const totalWeightKg = Math.round((volumeCm3 * densityGcm3) / 1000 * 10) / 10;

  return {
    nominalSumMm: Math.round(nominalSumMm * 10) / 10,
    developedBlankWidthMm,
    startBlankWidthMm,
    endBlankWidthMm,
    isTapered,
    paintSide,
    totalBendDeductionMm: Math.round(totalBendDeductionMm * 100) / 100,
    endAllowanceMm,
    girthTier,
    recommendedSlitWidthMm,
    slittingWasteMm: Math.round(slittingWasteMm * 10) / 10,
    totalPieceLengthLm: pieceLengthLm,
    pieceCount,
    totalLinearMetres,
    totalWeightKg,
    materialSpec: material,
    bendSteps,
    optimalFoldSequence
  };
}

export interface FlashingValidationIssue {
  id: string;
  severity: 'error' | 'warning' | 'info';
  code:
    | 'COIL_LIMIT_EXCEEDED'
    | 'WIDE_FOLDER_REQUIRED'
    | 'FLANGE_TOO_SHORT'
    | 'HEM_TOO_SHORT'
    | 'ACUTE_COLLISION'
    | 'JAW_COLLISION_RISK'
    | 'RUN_LENGTH_EXCEEDED'
    | 'INVALID_LEG_LENGTH'
    | 'TAPER_SLIT_NOTE';
  legIndex?: number;
  message: string;
  remedy: string;
}

export interface FlashingManufacturabilityReport {
  isValid: boolean;
  hasWarnings: boolean;
  errors: FlashingValidationIssue[];
  warnings: FlashingValidationIssue[];
  infos: FlashingValidationIssue[];
  issues: FlashingValidationIssue[];
}

/**
 * Validates profile geometry against NZ brake press / long-folder fabrication constraints.
 */
export function validateFlashingManufacturability(
  legs: FlashingLeg[],
  materialKey: string = 'vitor_055',
  pieceLengthLm: number = 3.0
): FlashingManufacturabilityReport {
  const issues: FlashingValidationIssue[] = [];
  const material = STANDARD_SHEET_MATERIALS[materialKey] || STANDARD_SHEET_MATERIALS['vitor_055'];
  const summary = calculateFlashingEngineering(legs, materialKey, pieceLengthLm, 1);

  if (summary.developedBlankWidthMm > 1200) {
    issues.push({
      id: 'coil-limit',
      severity: 'error',
      code: 'COIL_LIMIT_EXCEEDED',
      message: `Blank width ${summary.developedBlankWidthMm} mm exceeds standard 1200mm master coil width.`,
      remedy: 'Split profile into a 2-piece interlocking flashing or trim over-wide skirts.'
    });
  } else if (summary.developedBlankWidthMm > 900) {
    issues.push({
      id: 'wide-folder',
      severity: 'warning',
      code: 'WIDE_FOLDER_REQUIRED',
      message: `Blank width ${summary.developedBlankWidthMm} mm enters 901–1200mm tier (heavy folder bed needed).`,
      remedy: 'Confirm folder jaw throat depth and coil stock availability before ordering.'
    });
  }

  legs.forEach((leg, idx) => {
    const startLen = Number(leg.taper ? leg.taper.startWidthMm : leg.lengthMm) || 0;
    const endLen = Number(leg.taper ? leg.taper.endWidthMm : leg.endLengthMm ?? leg.lengthMm) || 0;
    const minEndLen = Math.min(startLen, endLen);
    const isHem =
      leg.kind === 'open_hem' ||
      leg.kind === 'closed_hem' ||
      leg.kind === 'crush_fold' ||
      leg.kind === 'hem' ||
      leg.kind === 'safety_fold';

    if (startLen <= 0 || endLen <= 0) {
      issues.push({
        id: `zero-leg-${idx}`,
        severity: 'error',
        code: 'INVALID_LEG_LENGTH',
        legIndex: idx,
        message: `Leg ${idx + 1} has invalid length (${minEndLen} mm).`,
        remedy: 'Set leg length to at least 10mm at both ends.'
      });
    } else if (isHem) {
      if (minEndLen < 8) {
        issues.push({
          id: `short-hem-${idx}`,
          severity: 'error',
          code: 'HEM_TOO_SHORT',
          legIndex: idx,
          message: `Hem on Leg ${idx + 1} (${minEndLen} mm) is below 8mm minimum gripping flange.`,
          remedy: 'Increase safety/crush hem return to 12–18mm so folder fingers can clamp cleanly.'
        });
      }
    } else if (minEndLen < material.minFlangeMm) {
      issues.push({
        id: `short-flange-${idx}`,
        severity: 'warning',
        code: 'FLANGE_TOO_SHORT',
        legIndex: idx,
        message: `Leg ${idx + 1} (${minEndLen} mm) is below ${material.minFlangeMm} mm recommended V-die flange for ${material.thicknessMm} mm gauge.`,
        remedy: `Increase leg to ≥${material.minFlangeMm} mm or mark as a safety hem.`
      });
    }

    if (idx < legs.length - 1 && typeof leg.interiorAngleDeg === 'number') {
      const nextLeg = legs[idx + 1];
      if (
        leg.interiorAngleDeg > 0 &&
        leg.interiorAngleDeg < 28 &&
        leg.kind !== 'closed_hem' &&
        leg.kind !== 'crush_fold' &&
        leg.kind !== 'open_hem'
      ) {
        issues.push({
          id: `acute-col-${idx}`,
          severity: 'warning',
          code: 'ACUTE_COLLISION',
          legIndex: idx,
          message: `Bend ${idx + 1} interior angle (${leg.interiorAngleDeg} °) is very acute for ${nextLeg?.lengthMm || 0} mm adjacent leg.`,
          remedy: 'Convert fold to Open Teardrop Hem or widen interior angle to ≥35° to avoid jaw collision.'
        });
      }
    }

    // U-channel / enclosed pocket throat-depth jaw collision check
    if (idx + 2 < legs.length && typeof leg.interiorAngleDeg === 'number') {
      const midLeg = legs[idx + 1];
      const nextAngle = midLeg.interiorAngleDeg;
      const dir1 = leg.turnDirection ?? 1;
      const dir2 = midLeg.turnDirection ?? 1;
      const isBothInwardSquare =
        typeof nextAngle === 'number' &&
        dir1 === dir2 &&
        leg.interiorAngleDeg >= 55 &&
        leg.interiorAngleDeg <= 115 &&
        nextAngle >= 55 &&
        nextAngle <= 115 &&
        leg.kind === 'leg' &&
        midLeg.kind === 'leg';

      if (isBothInwardSquare) {
        const throatMm = Math.min(
          Number(midLeg.taper ? midLeg.taper.startWidthMm : midLeg.lengthMm) || 0,
          Number(midLeg.taper ? midLeg.taper.endWidthMm : midLeg.endLengthMm ?? midLeg.lengthMm) || 0
        );
        const sideDepthMm = Math.max(
          Number(leg.lengthMm) || 0,
          Number(legs[idx + 2]?.lengthMm) || 0
        );
        if (throatMm > 0 && throatMm < 35 && sideDepthMm > throatMm * 2.2) {
          issues.push({
            id: `jaw-col-${idx}`,
            severity: 'warning',
            code: 'JAW_COLLISION_RISK',
            legIndex: idx + 1,
            message: `Deep narrow channel on Leg ${idx + 2} (${throatMm} mm throat vs ${sideDepthMm} mm wall) risks folder beam collision.`,
            remedy: 'Use relief/gooseneck tooling, widen channel base ≥35mm, or fold deeper flange first.'
          });
        }
      }
    }
  });

  if (summary.isTapered) {
    issues.push({
      id: 'taper-slit-info',
      severity: 'info',
      code: 'TAPER_SLIT_NOTE',
      message: `Tapered blank ${summary.startBlankWidthMm} mm -> ${summary.endBlankWidthMm} mm cuts from ${summary.recommendedSlitWidthMm} mm coil.`,
      remedy: 'Shear diagonal taper cut before loading onto CNC backgauge stops.'
    });
  }

  if (pieceLengthLm > material.maxRecommendedLengthM) {
    issues.push({
      id: 'max-run-length',
      severity: 'warning',
      code: 'RUN_LENGTH_EXCEEDED',
      message: `Piece length ${pieceLengthLm.toFixed(2)} m exceeds ${material.maxRecommendedLengthM.toFixed(1)} m max stick limit for ${material.name}.`,
      remedy: `Split run into ≤${material.maxRecommendedLengthM.toFixed(1)} m sticks with 150mm lap joins.`
    });
  }

  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');
  const infos = issues.filter((i) => i.severity === 'info');

  return {
    isValid: errors.length === 0,
    hasWarnings: warnings.length > 0,
    errors,
    warnings,
    infos,
    issues
  };
}

export interface UnfoldedBlankLegSpan {
  segIndex: number;
  startXMm: number;
  endXMm: number;
  flatWidthMm: number;
  finishStartXMm: number;
  finishEndXMm: number;
  endFlatWidthMm: number;
  nominalLengthMm: number;
  endNominalLengthMm: number;
  kind: string;
}

export interface UnfoldedBlankBendLine {
  stepNumber: number;
  xMm: number;
  endXMm: number;
  bendDirection: 'UP' | 'DOWN';
  bendAngleDeg: number;
  interiorAngleDeg: number;
  foldType: WorkshopBendStep['foldType'];
  faceOrientation: WorkshopBendStep['faceOrientation'];
  recommendedFoldOrder: number;
}

export interface UnfoldedBlankLayout {
  totalBlankWidthMm: number;
  startBlankWidthMm: number;
  endBlankWidthMm: number;
  isTapered: boolean;
  nominalSumMm: number;
  totalBendDeductionMm: number;
  recommendedSlitWidthMm: number;
  slittingWasteMm: number;
  paintSide: 'outside' | 'inside';
  pieceLengthMm: number;
  leftEnd?: FlashingEndTreatment;
  rightEnd?: FlashingEndTreatment;
  legSpans: UnfoldedBlankLegSpan[];
  bendLines: UnfoldedBlankBendLine[];
  optimalFoldSequence: number[];
}

/**
 * Generates an accurate flat pattern (unfolded sheet blank) with bend centerlines,
 * flat segment widths after proportional bend deduction, UP/DOWN marks, taper polygon bounds, and end treatments.
 */
export function computeUnfoldedBlankLayout(
  legs: FlashingLeg[],
  materialKey: string = 'vitor_055',
  paintSide: PaintSide = 'outside',
  pieceLengthMm: number = 3000,
  endTreatments?: { left?: FlashingEndTreatment; right?: FlashingEndTreatment }
): UnfoldedBlankLayout {
  const normalizedPaint = paintSide === 'inside' || paintSide === 'right' ? 'inside' : 'outside';
  const summary = calculateFlashingEngineering(legs, materialKey, pieceLengthMm / 1000, 1, {
    paintSide: normalizedPaint,
    endTreatments
  });

  if (legs.length === 0) {
    return {
      totalBlankWidthMm: 0,
      startBlankWidthMm: 0,
      endBlankWidthMm: 0,
      isTapered: false,
      nominalSumMm: 0,
      totalBendDeductionMm: 0,
      recommendedSlitWidthMm: 100,
      slittingWasteMm: 100,
      paintSide: normalizedPaint,
      pieceLengthMm,
      leftEnd: endTreatments?.left,
      rightEnd: endTreatments?.right,
      legSpans: [],
      bendLines: [],
      optimalFoldSequence: []
    };
  }

  // Distribute each bend deduction evenly (half BD) to its two adjacent legs
  const halfBdBefore = new Array<number>(legs.length).fill(0);
  const halfBdAfter = new Array<number>(legs.length).fill(0);
  const stepByLegIndex = new Map<number, WorkshopBendStep>();

  summary.bendSteps.forEach((step) => {
    stepByLegIndex.set(step.legIndex, step);
    const half = step.bendDeductionMm * 0.5;
    halfBdAfter[step.legIndex] = half;
    if (step.legIndex + 1 < legs.length) {
      halfBdBefore[step.legIndex + 1] = half;
    }
  });

  const legSpans: UnfoldedBlankLegSpan[] = [];
  const bendLines: UnfoldedBlankBendLine[] = [];
  let cursorX = 0;
  let endCursorX = 0;

  legs.forEach((leg, idx) => {
    const rawLen = Number(leg.taper ? leg.taper.startWidthMm : leg.lengthMm) || 0;
    const endRawLen = Number(leg.taper ? leg.taper.endWidthMm : leg.endLengthMm ?? leg.lengthMm) || 0;
    const flatW = Math.max(1, Math.round((rawLen - halfBdBefore[idx] - halfBdAfter[idx]) * 10) / 10);
    const endFlatW = Math.max(
      1,
      Math.round((endRawLen - halfBdBefore[idx] - halfBdAfter[idx]) * 10) / 10
    );
    const startXMm = Math.round(cursorX * 10) / 10;
    const endXMm = Math.round((cursorX + flatW) * 10) / 10;
    const finishStartXMm = Math.round(endCursorX * 10) / 10;
    const finishEndXMm = Math.round((endCursorX + endFlatW) * 10) / 10;

    legSpans.push({
      segIndex: idx,
      startXMm,
      endXMm,
      flatWidthMm: flatW,
      finishStartXMm,
      finishEndXMm,
      endFlatWidthMm: endFlatW,
      nominalLengthMm: rawLen,
      endNominalLengthMm: endRawLen,
      kind: leg.kind || 'leg'
    });

    cursorX = endXMm;
    endCursorX = finishEndXMm;

    const step = stepByLegIndex.get(idx);
    if (step) {
      bendLines.push({
        stepNumber: step.stepNumber,
        xMm: endXMm,
        endXMm: finishEndXMm,
        bendDirection: step.bendDirection,
        bendAngleDeg: step.bendAngleDeg,
        interiorAngleDeg: step.interiorAngleDeg,
        foldType: step.foldType,
        faceOrientation: step.faceOrientation,
        recommendedFoldOrder: step.recommendedFoldOrder
      });
    }
  });

  // Normalize rounding drift so start & finish ends match exact computed blank widths
  if (legSpans.length > 0 && Math.abs(cursorX - summary.startBlankWidthMm) > 0.01) {
    const last = legSpans[legSpans.length - 1];
    last.endXMm = summary.startBlankWidthMm;
    last.flatWidthMm = Math.max(1, Math.round((last.endXMm - last.startXMm) * 10) / 10);
  }
  if (legSpans.length > 0 && Math.abs(endCursorX - summary.endBlankWidthMm) > 0.01) {
    const last = legSpans[legSpans.length - 1];
    last.finishEndXMm = summary.endBlankWidthMm;
    last.endFlatWidthMm = Math.max(
      1,
      Math.round((last.finishEndXMm - last.finishStartXMm) * 10) / 10
    );
  }

  return {
    totalBlankWidthMm: summary.developedBlankWidthMm,
    startBlankWidthMm: summary.startBlankWidthMm,
    endBlankWidthMm: summary.endBlankWidthMm,
    isTapered: summary.isTapered,
    nominalSumMm: summary.nominalSumMm,
    totalBendDeductionMm: summary.totalBendDeductionMm,
    recommendedSlitWidthMm: summary.recommendedSlitWidthMm,
    slittingWasteMm: summary.slittingWasteMm,
    paintSide: normalizedPaint,
    pieceLengthMm,
    leftEnd: endTreatments?.left,
    rightEnd: endTreatments?.right,
    legSpans,
    bendLines,
    optimalFoldSequence: summary.optimalFoldSequence
  };
}

/**
 * Mirrors a profile horizontally across its centerline (flips turn directions without changing dimensions).
 */
export function mirrorFlashingSegments(segments: FlashingSegment[]): FlashingSegment[] {
  return segments.map((seg) => ({
    ...seg,
    turnDirection: seg.turnDirection === -1 ? 1 : -1
  }));
}

/**
 * Reverses the leg traversal order (start-to-end flip) while preserving physical shape.
 */
export function reverseFlashingSegments(segments: FlashingSegment[]): FlashingSegment[] {
  if (segments.length <= 1) return segments.map((s) => ({ ...s }));
  const n = segments.length;
  const reversed: FlashingSegment[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const seg = segments[i];
    const nextOrigBend = i > 0 ? segments[i - 1] : null;
    reversed.push({
      ...seg,
      angleDeg: nextOrigBend ? nextOrigBend.angleDeg : 90,
      turnDirection: nextOrigBend ? (nextOrigBend.turnDirection === -1 ? 1 : -1) : 1
    });
  }
  return reversed;
}

/**
 * Splits a segment into two co-linear segments so a vertex can be introduced mid-leg.
 */
export function splitFlashingSegment(
  segments: FlashingSegment[],
  segIndex: number,
  ratio: number = 0.5
): FlashingSegment[] {
  if (segIndex < 0 || segIndex >= segments.length) return segments;
  const target = segments[segIndex];
  const clampedRatio = Math.max(0.15, Math.min(0.85, ratio));
  const firstLen = Math.max(5, Math.round(target.lengthMm * clampedRatio));
  const secondLen = Math.max(5, Math.round(target.lengthMm - firstLen));

  const firstSeg: FlashingSegment = {
    ...target,
    lengthMm: firstLen,
    angleDeg: 179, // virtually straight continuation until bent
    turnDirection: target.turnDirection ?? 1
  };
  const secondSeg: FlashingSegment = {
    ...target,
    id: `${target.id}-split-${Date.now().toString(36).slice(-4)}`,
    lengthMm: secondLen
  };

  return [
    ...segments.slice(0, segIndex),
    firstSeg,
    secondSeg,
    ...segments.slice(segIndex + 1)
  ];
}

/**
 * Calculates true developed blank width (mm) for a set of segments and thickness.
 */
export function calculateDevelopedBlankWidth(
  segments: { lengthMm: number; taper?: { startWidthMm: number; endWidthMm: number } | null; endLengthMm?: number; angleDeg?: number; kind?: any; turnDirection?: -1 | 1; hemGapMm?: number }[],
  thicknessMm: number = 0.55,
  materialKey?: string
): number {
  if (!segments || !segments.length) return 0;
  const resolvedKey = materialKey || (thicknessMm >= 0.7 ? 'magnaflow_075' : 'vitor_055');
  const legs: FlashingLeg[] = segments.map((s, idx) => ({
    id: `leg-${idx}`,
    lengthMm: s.lengthMm,
    taper: s.taper ?? null,
    endLengthMm: s.endLengthMm,
    interiorAngleDeg: s.angleDeg !== undefined ? s.angleDeg : 90,
    turnDirection: s.turnDirection ?? 1,
    kind: s.kind === 'open_hem' ? 'open_hem' : (s.kind === 'closed_hem' || s.kind === 'crush_fold') ? 'closed_hem' : s.kind === 'drip' ? 'drip' : s.kind === 'return' ? 'return' : s.kind === 'safety_fold' ? 'safety_fold' : 'leg',
    hemGapMm: s.hemGapMm
  }));
  const eng = calculateFlashingEngineering(legs, resolvedKey);
  return eng.developedBlankWidthMm;
}

export interface FlashingProfileBendSummary {
  bendCount: number;
  keyAnglesDeg: number[];
  hasHemCrush: boolean;
  nominalSumMm: number;
  developedBlankWidthMm: number;
  startBlankWidthMm: number;
  endBlankWidthMm: number;
  isTapered: boolean;
  totalBendDeductionMm: number;
  girthTier: FlashingGirthTier;
  recommendedSlitWidthMm: number;
}

/**
 * Extracts complete bend count, key angles, crush/hem status, and developed blank width
 * from an arbitrary array of FlashingSegments.
 */
export function summarizeFlashingProfileBends(
  segments: { lengthMm: number; taper?: { startWidthMm: number; endWidthMm: number } | null; endLengthMm?: number; angleDeg?: number; kind?: any; turnDirection?: -1 | 1; hemGapMm?: number }[],
  thicknessMm: number = 0.55,
  materialKey?: string
): FlashingProfileBendSummary {
  if (!segments || segments.length === 0) {
    return {
      bendCount: 0,
      keyAnglesDeg: [],
      hasHemCrush: false,
      nominalSumMm: 0,
      developedBlankWidthMm: 0,
      startBlankWidthMm: 0,
      endBlankWidthMm: 0,
      isTapered: false,
      totalBendDeductionMm: 0,
      girthTier: '0-150mm',
      recommendedSlitWidthMm: 100
    };
  }
  const legs: FlashingLeg[] = segments.map((s, idx) => ({
    id: `leg-${idx}`,
    lengthMm: Number(s.lengthMm) || 0,
    taper: s.taper ?? null,
    endLengthMm: s.endLengthMm,
    interiorAngleDeg: idx < segments.length - 1 ? (s.angleDeg !== undefined ? s.angleDeg : 90) : undefined,
    turnDirection: s.turnDirection ?? 1,
    kind:
      s.kind === 'open_hem'
        ? 'open_hem'
        : s.kind === 'closed_hem' || s.kind === 'crush_fold'
        ? 'closed_hem'
        : s.kind === 'drip'
        ? 'drip'
        : s.kind === 'return'
        ? 'return'
        : s.kind === 'safety_fold'
        ? 'safety_fold'
        : s.kind === 'hem'
        ? 'hem'
        : 'leg',
    hemGapMm: s.hemGapMm
  }));
  const resolvedKey = materialKey || (thicknessMm >= 0.7 ? 'magnaflow_075' : 'vitor_055');
  const eng = calculateFlashingEngineering(legs, resolvedKey);
  const bendSegs = segments.slice(0, Math.max(0, segments.length - 1));
  const hasHemCrush = segments.some(
    (s, idx) =>
      s.kind === 'closed_hem' ||
      s.kind === 'crush_fold' ||
      s.kind === 'open_hem' ||
      s.kind === 'hem' ||
      (idx < segments.length - 1 &&
        ((typeof s.angleDeg === 'number' && s.angleDeg <= 15) ||
          (s.kind === 'safety_fold' && typeof s.angleDeg === 'number' && (s.angleDeg <= 15 || s.angleDeg >= 175))))
  );
  const keyAnglesDeg = bendSegs.map((s) =>
    Math.round(typeof s.angleDeg === 'number' ? s.angleDeg : 90)
  );
  return {
    bendCount: bendSegs.length,
    keyAnglesDeg,
    hasHemCrush,
    nominalSumMm: eng.nominalSumMm,
    developedBlankWidthMm: eng.developedBlankWidthMm,
    startBlankWidthMm: eng.startBlankWidthMm,
    endBlankWidthMm: eng.endBlankWidthMm,
    isTapered: eng.isTapered,
    totalBendDeductionMm: eng.totalBendDeductionMm,
    girthTier: eng.girthTier,
    recommendedSlitWidthMm: eng.recommendedSlitWidthMm
  };
}

/**
 * Converts a series of 2D profile coordinates into dimensioned segments and bends.
 */
export function outlineToLegs(points: { x: number; y: number }[]): FlashingLeg[] {
  if (points.length < 2) return [];

  const legs: FlashingLeg[] = [];

  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i];
    const p2 = points[i + 1];
    const lengthMm = Math.round(Math.hypot(p2.x - p1.x, p2.y - p1.y));

    let interiorAngleDeg: number | undefined = undefined;
    let turnDirection: -1 | 1 | undefined = undefined;

    if (i < points.length - 2) {
      const p3 = points[i + 2];
      const v1 = { x: p2.x - p1.x, y: p2.y - p1.y };
      const v2 = { x: p3.x - p2.x, y: p3.y - p2.y };

      const dot = v1.x * v2.x + v1.y * v2.y;
      const cross = v1.x * v2.y - v1.y * v2.x;

      const angleRad = Math.atan2(Math.abs(cross), dot);
      const angleDeg = Math.round((angleRad * 180) / Math.PI);

      // Interior corner angle = 180 - angleDeg
      interiorAngleDeg = 180 - angleDeg;
      turnDirection = cross < 0 ? -1 : 1;
    }

    legs.push({
      id: `leg-${i + 1}`,
      lengthMm: Math.max(1, lengthMm),
      interiorAngleDeg,
      turnDirection,
      kind: 'leg'
    });
  }

  return legs;
}

/**
 * Standard Architectural Flashing Template Catalog
 * Pre-engineered for New Zealand Building Code (NZBC E2/AS1) compliance
 */
export interface FlashingTemplatePreset {
  id: string;
  name: string;
  category: 'Apron & Abutment' | 'Parapet & Cap' | 'Barge & Edge' | 'Ridge & Hip' | 'Valley & Gutter' | 'Window & Penetration';
  description: string;
  nzbcStandard: string;
  defaultMaterial: string;
  girthTier?: FlashingGirthTier;
  developedBlankWidthMm?: number;
  paintSide?: 'inside' | 'outside' | 'left' | 'right';
  material?: string;
  materialKey?: string;
  colorName?: string;
  tags?: string[];
  endTreatments?: {
    left?: FlashingEndTreatment;
    right?: FlashingEndTreatment;
  };
  insideRadiusMm?: number;
  kFactor?: number;
  geometryMm?: { x: number; y: number }[];
  segments?: {
    id: string;
    lengthMm: number;
    angleDeg: number;
    turnDirection?: -1 | 1;
    kind: any;
    hemGapMm?: number;
  }[];
  legs: FlashingLeg[];
}

export const ARCHITECTURAL_FLASHING_PRESETS: FlashingTemplatePreset[] = [
  {
    id: 'preset-apron-kick',
    name: 'E2/AS1 Roof-to-Wall Apron Flashing',
    category: 'Apron & Abutment',
    description: '150mm vertical upstand with 25mm anti-capillary hem, 120mm cover over trays, and 15mm drip kick.',
    nzbcStandard: 'NZBC E2/AS1 Figure 8 (Apron detail with 150mm upstand)',
    defaultMaterial: 'vitor_055',
    tags: ['E2/AS1', 'apron', 'wall-abutment', 'high-wind'],
    endTreatments: {
      left: { type: 'stop_end', turnMm: 25, label: '25mm Stop-End' },
      right: { type: 'stop_end', turnMm: 25, label: '25mm Stop-End' }
    },
    legs: [
      { id: 'l1', lengthMm: 20, interiorAngleDeg: 135, turnDirection: -1, kind: 'safety_fold' },
      { id: 'l2', lengthMm: 150, interiorAngleDeg: 90, turnDirection: 1, kind: 'leg' },
      { id: 'l3', lengthMm: 120, interiorAngleDeg: 135, turnDirection: 1, kind: 'drip' },
      { id: 'l4', lengthMm: 15, kind: 'safety_fold' }
    ]
  },
  {
    id: 'preset-parapet-capping',
    name: 'Architectural Parapet Capping (Dual Drip)',
    category: 'Parapet & Cap',
    description: 'Full parapet capping with 5° positive drainage slope, dual 70mm vertical skirts, and bird-beak drips.',
    nzbcStandard: 'NZBC E2/AS1 Figure 9 (Parapet with minimum 50mm cover and drip edge)',
    defaultMaterial: 'magnaflow_075',
    tags: ['E2/AS1', 'parapet', 'dual-drip', '0.75mm'],
    legs: [
      { id: 'l1', lengthMm: 15, interiorAngleDeg: 45, turnDirection: -1, kind: 'drip' },
      { id: 'l2', lengthMm: 70, interiorAngleDeg: 95, turnDirection: 1, kind: 'leg' },
      { id: 'l3', lengthMm: 280, interiorAngleDeg: 85, turnDirection: 1, kind: 'leg' },
      { id: 'l4', lengthMm: 70, interiorAngleDeg: 45, turnDirection: -1, kind: 'drip' },
      { id: 'l5', lengthMm: 15, kind: 'safety_fold' }
    ]
  },
  {
    id: 'preset-barge-roll',
    name: 'Super Seam Architectural Barge Flashing',
    category: 'Barge & Edge',
    description: 'Clean shadow-line barge with lock seam rebate over timber fascia and return hook hem.',
    nzbcStandard: 'NZBC E2/AS1 Figure 10 (Barge flashing with expansion tolerance)',
    defaultMaterial: 'vitor_055',
    tags: ['E2/AS1', 'barge', 'standing-seam', 'shadow-line'],
    endTreatments: {
      left: { type: 'mitre_left_45', angleDeg: 45, label: '45° Apex Mitre' },
      right: { type: 'stop_end', turnMm: 20, label: 'Eave Stop-End' }
    },
    legs: [
      { id: 'l1', lengthMm: 18, interiorAngleDeg: 35, turnDirection: -1, kind: 'open_hem', hemGapMm: 2.0 },
      { id: 'l2', lengthMm: 90, interiorAngleDeg: 90, turnDirection: 1, kind: 'leg' },
      { id: 'l3', lengthMm: 60, interiorAngleDeg: 90, turnDirection: 1, kind: 'leg' },
      { id: 'l4', lengthMm: 120, interiorAngleDeg: 90, turnDirection: 1, kind: 'leg' },
      { id: 'l5', lengthMm: 15, kind: 'safety_fold' }
    ]
  },
  {
    id: 'preset-ventilated-ridge',
    name: 'Architectural Ventilated Ridge Cap',
    category: 'Ridge & Hip',
    description: 'Continuous ridge cap with air baffles, perforated insect mesh clearance, and dual stiffening returns.',
    nzbcStandard: 'NZBC E2/AS1 Table 21 & MRM Code of Practice Section 8.4',
    defaultMaterial: 'vitor_055',
    tags: ['MRM', 'ridge', 'hip', 'RV10P'],
    legs: [
      { id: 'l1', lengthMm: 15, interiorAngleDeg: 135, turnDirection: -1, kind: 'drip' },
      { id: 'l2', lengthMm: 140, interiorAngleDeg: 150, turnDirection: 1, kind: 'leg' },
      { id: 'l3', lengthMm: 140, interiorAngleDeg: 135, turnDirection: -1, kind: 'leg' },
      { id: 'l4', lengthMm: 15, kind: 'drip' }
    ]
  },
  {
    id: 'preset-valley-gutter',
    name: 'Concealed Valley Gutter with Safety Folds',
    category: 'Valley & Gutter',
    description: 'Wide architectural valley trough with 35mm vertical side risers and dual 15mm crush fold returns.',
    nzbcStandard: 'NZBC E2/AS1 Figure 11 (Valley gutter min 250mm width with 25mm freeboard)',
    defaultMaterial: 'magnaflow_075',
    tags: ['E2/AS1', 'valley', 'concealed', '0.75mm'],
    legs: [
      { id: 'l1', lengthMm: 15, interiorAngleDeg: 0, turnDirection: -1, kind: 'crush_fold' },
      { id: 'l2', lengthMm: 35, interiorAngleDeg: 110, turnDirection: 1, kind: 'leg' },
      { id: 'l3', lengthMm: 150, interiorAngleDeg: 140, turnDirection: 1, kind: 'leg' },
      { id: 'l4', lengthMm: 150, interiorAngleDeg: 110, turnDirection: 1, kind: 'leg' },
      { id: 'l5', lengthMm: 35, interiorAngleDeg: 0, turnDirection: -1, kind: 'crush_fold' },
      { id: 'l6', lengthMm: 15, kind: 'crush_fold' }
    ]
  },
  {
    id: 'preset-window-head',
    name: 'Architectural Window Head with 20mm Stop Ends',
    category: 'Window & Penetration',
    description: 'Window head flashing with 15° cross fall, 75mm upstand with sealant break, and 12mm drip edge.',
    nzbcStandard: 'NZBC E2/AS1 Table 20 & Figure 71 (Head flashing 15° slope)',
    defaultMaterial: 'vitor_055',
    tags: ['E2/AS1', 'window-head', 'stop-end'],
    endTreatments: {
      left: { type: 'stop_end', turnMm: 20, label: '20mm Stop-End' },
      right: { type: 'stop_end', turnMm: 20, label: '20mm Stop-End' }
    },
    legs: [
      { id: 'l1', lengthMm: 15, interiorAngleDeg: 180, turnDirection: 1, kind: 'safety_fold' },
      { id: 'l2', lengthMm: 75, interiorAngleDeg: 105, turnDirection: 1, kind: 'leg' },
      { id: 'l3', lengthMm: 65, interiorAngleDeg: 75, turnDirection: 1, kind: 'drip' },
      { id: 'l4', lengthMm: 12, kind: 'safety_fold' }
    ]
  },
  {
    id: 'preset-standing-seam-soaker',
    name: 'Standing Seam Cladding Apron / Soaker',
    category: 'Apron & Abutment',
    description: 'Deep 175mm vertical upstand with anti-capillary fold, 145mm tray cover, and 22mm kick return for high wind.',
    nzbcStandard: 'NZMRM CoP Section 8.6 (High / Very High wind zone apron abutment)',
    defaultMaterial: 'vitor_055',
    tags: ['NZMRM', 'standing-seam', 'VH-wind', 'soaker'],
    endTreatments: {
      left: { type: 'stop_end', turnMm: 25, label: '25mm Cleat Stop' },
      right: { type: 'stop_end', turnMm: 25, label: '25mm Cleat Stop' }
    },
    legs: [
      { id: 'l1', lengthMm: 18, interiorAngleDeg: 35, turnDirection: -1, kind: 'open_hem', hemGapMm: 2.0 },
      { id: 'l2', lengthMm: 175, interiorAngleDeg: 90, turnDirection: 1, kind: 'leg' },
      { id: 'l3', lengthMm: 145, interiorAngleDeg: 135, turnDirection: 1, kind: 'drip' },
      { id: 'l4', lengthMm: 22, kind: 'return' }
    ]
  },
  {
    id: 'preset-penetration-back-tray',
    name: 'Skylight / Chimney Back-Tray Soaker',
    category: 'Window & Penetration',
    description: 'Stepped back-tray cricket flashing with 120mm sleeper flange, 150mm vertical collar, and top safety hem.',
    nzbcStandard: 'NZBC E2/AS1 Figure 52 (Roof penetration back-tray above purlin)',
    defaultMaterial: 'magnaflow_075',
    tags: ['E2/AS1', 'skylight', 'chimney', 'penetration', 'cricket'],
    endTreatments: {
      left: { type: 'stop_end', turnMm: 35, label: '35mm Cheek Welted End' },
      right: { type: 'stop_end', turnMm: 35, label: '35mm Cheek Welted End' }
    },
    legs: [
      { id: 'l1', lengthMm: 15, interiorAngleDeg: 0, turnDirection: -1, kind: 'crush_fold' },
      { id: 'l2', lengthMm: 180, interiorAngleDeg: 105, turnDirection: 1, kind: 'leg' },
      { id: 'l3', lengthMm: 150, interiorAngleDeg: 90, turnDirection: -1, kind: 'leg' },
      { id: 'l4', lengthMm: 25, interiorAngleDeg: 0, turnDirection: 1, kind: 'crush_fold' },
      { id: 'l5', lengthMm: 15, kind: 'safety_fold' }
    ]
  },
  {
    id: 'preset-eave-drip-starter',
    name: 'Eave Drip Edge & Gutter Starter',
    category: 'Barge & Edge',
    description: '75mm under-roof support flange with 55mm fascia turn-down and 15mm anti-capillary kick into spouting.',
    nzbcStandard: 'NZMRM CoP Section 4.4 (Eave flashing & gutter discharge)',
    defaultMaterial: 'vitor_055',
    tags: ['NZMRM', 'eave', 'gutter-starter', 'drip'],
    legs: [
      { id: 'l1', lengthMm: 75, interiorAngleDeg: 105, turnDirection: -1, kind: 'leg' },
      { id: 'l2', lengthMm: 55, interiorAngleDeg: 135, turnDirection: 1, kind: 'drip' },
      { id: 'l3', lengthMm: 15, kind: 'safety_fold' }
    ]
  },
  {
    id: 'preset-saddle-collar',
    name: 'Penetration Side & Front Collar Flashing',
    category: 'Window & Penetration',
    description: 'Stepped apron skirt for pipe boots, flues, and curb sides with double crush-fold water-check channels.',
    nzbcStandard: 'NZMRM CoP Section 9.3 (Penetration curb & front apron)',
    defaultMaterial: 'vitor_055',
    tags: ['NZMRM', 'collar', 'penetration', 'flue'],
    legs: [
      { id: 'l1', lengthMm: 14, interiorAngleDeg: 0, turnDirection: -1, kind: 'crush_fold' },
      { id: 'l2', lengthMm: 110, interiorAngleDeg: 90, turnDirection: 1, kind: 'leg' },
      { id: 'l3', lengthMm: 95, interiorAngleDeg: 135, turnDirection: 1, kind: 'drip' },
      { id: 'l4', lengthMm: 15, kind: 'safety_fold' }
    ]
  },
  {
    id: 'preset-simple-l',
    name: 'Simple L-Angle Flashing',
    category: 'Barge & Edge',
    description: 'Clean two-leg 90° internal or external corner L-angle ready for quick field sizing.',
    nzbcStandard: 'NZMRM Standard Corner / Scriber Angle',
    defaultMaterial: 'vitor_055',
    tags: ['quick-shape', 'L-angle', 'corner'],
    legs: [
      { id: 'l1', lengthMm: 100, interiorAngleDeg: 90, turnDirection: 1, kind: 'leg' },
      { id: 'l2', lengthMm: 100, kind: 'leg' }
    ]
  },
  {
    id: 'preset-simple-z',
    name: 'Simple Z-Flashing (Step / Weather Strip)',
    category: 'Apron & Abutment',
    description: 'Classic three-leg step Z-flashing for horizontal cladding joins, windows, and flashings.',
    nzbcStandard: 'NZBC E2/AS1 Horizontal Joint Z-Flashing',
    defaultMaterial: 'vitor_055',
    tags: ['quick-shape', 'Z-flashing', 'step'],
    legs: [
      { id: 'l1', lengthMm: 50, interiorAngleDeg: 90, turnDirection: 1, kind: 'leg' },
      { id: 'l2', lengthMm: 40, interiorAngleDeg: 90, turnDirection: -1, kind: 'leg' },
      { id: 'l3', lengthMm: 75, kind: 'leg' }
    ]
  },
  {
    id: 'preset-u-channel',
    name: 'Box / U-Channel Flashing',
    category: 'Parapet & Cap',
    description: 'Open three-leg box channel with parallel return legs for capping, jambs, and tracks.',
    nzbcStandard: 'NZMRM Standard Box / U-Channel',
    defaultMaterial: 'vitor_055',
    tags: ['quick-shape', 'channel', 'U-channel'],
    legs: [
      { id: 'l1', lengthMm: 50, interiorAngleDeg: 90, turnDirection: 1, kind: 'leg' },
      { id: 'l2', lengthMm: 120, interiorAngleDeg: 90, turnDirection: 1, kind: 'leg' },
      { id: 'l3', lengthMm: 50, kind: 'leg' }
    ]
  }
];

// Enrich all presets with calculated girthTier and segments
ARCHITECTURAL_FLASHING_PRESETS.forEach((preset) => {
  const eng = calculateFlashingEngineering(preset.legs, preset.defaultMaterial);
  preset.girthTier = eng.girthTier;
  preset.developedBlankWidthMm = eng.developedBlankWidthMm;
  preset.segments = preset.legs.map((leg, idx) => ({
    id: `seg-${preset.id}-${idx + 1}`,
    lengthMm: leg.lengthMm,
    angleDeg: leg.interiorAngleDeg !== undefined ? leg.interiorAngleDeg : 90,
    turnDirection: leg.turnDirection || 1,
    kind: leg.kind || 'leg',
    hemGapMm: leg.hemGapMm
  }));
  preset.paintSide = 'outside';
  preset.materialKey = preset.defaultMaterial;
  preset.material = eng.materialSpec.name;
  preset.colorName = 'FlaxPod';
});

/**
 * Converts a preset into a rich FlashingProfile with calculated engineering properties.
 */
export function presetToFlashingProfile(preset: FlashingTemplatePreset): FlashingProfile {
  const segments: FlashingSegment[] = preset.legs.map((leg, idx) => ({
    id: `seg-${preset.id}-${idx + 1}`,
    lengthMm: leg.lengthMm,
    angleDeg: leg.interiorAngleDeg !== undefined ? leg.interiorAngleDeg : 90,
    turnDirection: leg.turnDirection || 1,
    kind: leg.kind || 'leg',
    hemGapMm: leg.hemGapMm
  }));

  const eng = calculateFlashingEngineering(preset.legs, preset.defaultMaterial);

  return {
    id: preset.id,
    name: preset.name,
    category: preset.category,
    segments,
    material: eng.materialSpec.name,
    materialKey: preset.defaultMaterial,
    thicknessMm: eng.materialSpec.thicknessMm,
    insideRadiusMm: eng.materialSpec.defaultInsideRadiusMm,
    kFactor: eng.materialSpec.kFactor,
    colorName: 'FlaxPod',
    paintSide: 'outside',
    notes: `${preset.description} Standard: ${preset.nzbcStandard}`,
    tags: preset.tags,
    libraryScope: 'company',
    endTreatments: preset.endTreatments,
    isTemplate: true,
    developedLengthMm: eng.nominalSumMm,
    developedBlankWidthMm: eng.developedBlankWidthMm,
    totalBendDeductionMm: eng.totalBendDeductionMm,
    girthTier: eng.girthTier,
    recommendedSlitWidthMm: eng.recommendedSlitWidthMm,
    createdAt: '2026-10-20',
    updatedAt: '2026-10-20'
  };
}

export const DEFAULT_ARCHITECTURAL_PROFILES: FlashingProfile[] =
  ARCHITECTURAL_FLASHING_PRESETS.map(presetToFlashingProfile);


