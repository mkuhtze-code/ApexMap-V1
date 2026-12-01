export type TriageWindZone = 'L' | 'M' | 'H' | 'VH' | 'EH';
export type TriageVentedRidge = 'none' | 'RV10P';
export type TriageEdgeType = 'eave' | 'gable' | 'wall' | 'apron' | 'unclassified';
export type TriageSkeletonType = 'ridge' | 'hip' | 'valley';

export interface TriagePoint2D {
  x: number;
  y: number;
}

export interface TriageSourceOriginMm {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  mmPerMetre: number;
  pageWidthMm: number;
  pageHeightMm: number;
}

export interface TriageConfidenceBreakdown {
  overall: number;
  scale: number;
  outline: number;
  pitch: number;
  windZone: number;
  skeleton: number;
}

export type TriageConfidenceTier = 'high' | 'medium' | 'low' | 'blocked';

export type TriageRecoveryAction =
  | 'cycle_candidate'
  | 'pick_on_canvas'
  | 'ignore_region'
  | 'manual_scale'
  | 'switch_page'
  | 'import_partial';

export interface TriageBoxRegionMm {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface TriageCandidateRubric {
  scaleEdgeScore: number;
  areaAgreementScore: number;
  textDensityPenalty: number;
  dimensionProximityScore: number;
  pageRoleScore: number;
  structuralComplexityScore: number;
  totalScore: number;
  reasons: string[];
  penalties: string[];
  textTokensInside: number;
  textDensityPerM2: number;
  isNotesLike: boolean;
  nearbyDimsM: number[];
  areaDeltaRatio: number | null;
}

export interface EnvelopeIntentBody {
  id: string;
  label?: string;
  candidateId?: string;
  included?: boolean;
  outline: TriagePoint2D[];
  holes: TriagePoint2D[][];
  edges: Array<{
    type: TriageEdgeType;
    eaveHeightM?: number;
  }>;
  skeleton: Array<{
    type: TriageSkeletonType;
    from: TriagePoint2D;
    to: TriagePoint2D;
    confidence?: number;
    source?: 'labeled' | 'geometric';
  }>;
  pitchDeg: number | null;
  areaM2?: number;
  confidence?: number;
  stitchedGapsCount?: number;
  sourceOriginMm?: TriageSourceOriginMm;
}

export interface EnvelopeIntentCandidateOutline {
  id: string;
  label: string;
  outline: TriagePoint2D[];
  holes: TriagePoint2D[][];
  boundsM: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    widthM: number;
    heightM: number;
  };
  boundsMm?: TriageBoxRegionMm;
  areaM2: number;
  vertexCount: number;
  score: number;
  matchedBy: 'tight' | 'relaxed' | 'swapped' | 'area_aspect' | 'auxiliary' | 'unconstrained';
  isPrimary?: boolean;
  isSecondaryEligible?: boolean;
  isSelectedSecondary?: boolean;
  stitchedGapsCount?: number;
  rubric?: TriageCandidateRubric;
  sourceOriginMm?: TriageSourceOriginMm;
}

export interface EnvelopeIntentFlashingHint {
  detail: string;
  kind: string;
  coverMm: number | null;
  ventedRidge: TriageVentedRidge | null;
  notes?: string;
}

export interface EnvelopeIntentOpening {
  type: 'skylight' | 'penetration';
  center: TriagePoint2D;
  widthM?: number;
  depthM?: number;
  label?: string;
  confidence?: number;
}

export type TriagePageRole = 'site' | 'floor' | 'roof' | 'elevation' | 'details' | 'notes' | 'other';

export interface EnvelopeIntentPageInfo {
  page: number;
  title: string;
  role: TriagePageRole;
  isRoofPlan: boolean;
  isDetailsSheet: boolean;
  scaleCandidates?: number[];
}

export interface EnvelopeIntentAreaMetric {
  label: string;
  valueM2: number;
  page: number;
}

export interface EnvelopeIntentHeightMetric {
  kind: 'ffl' | 'eave' | 'ridge' | 'rl';
  valueM: number;
  page: number;
  raw?: string;
}

export interface TriageDiagnostics {
  confidenceTier: TriageConfidenceTier;
  headline: string;
  areaConflict?: {
    extractedM2: number;
    printedM2: number;
    printedLabel: string;
    diffPct: number;
    blocked: boolean;
  };
  multiBodyDetected: boolean;
  ambiguousCandidates: boolean;
  tinyLoopSuspect: boolean;
  stitchedGapsCount: number;
  partialSegmentsCount?: number;
  recoveryActions: TriageRecoveryAction[];
  rulesTriggered: string[];
}

export type AerialProvenanceTypology =
  | 'hipped'
  | 'gable'
  | 'l_shape_hip'
  | 'l_shape_gable'
  | 't_shape'
  | 'mono'
  | 'envelope_only';

export interface AerialEnvelopeProvenance {
  address?: string;
  centerLatLng: { lat: number; lng: number };
  selectedOutlineIds: string[];
  outlineSource: 'linz_layer_101290' | 'manual_trace';
  imageryAttribution: string;
  outlineVintage?: string | null;
  pitchAssumed: boolean;
  assumedPitchDeg?: number;
  typology?: AerialProvenanceTypology;
  footprintAreaM2: number;
  pitchedSurfaceAreaM2?: number;
  searchRadiusM?: number;
  baselineBodies?: Array<{
    id: string;
    candidateId?: string;
    label?: string;
    outline: TriagePoint2D[];
    holes: TriagePoint2D[][];
  }>;
  capturedAt: string;
}

export interface EnvelopeIntent {
  fixtureId?: string;
  scope: 'roof_takeoff';
  intakeSource?: 'plans' | 'linz_aerial' | 'site_measure';
  aerialProvenance?: AerialEnvelopeProvenance;
  scale: string | null;
  scaleSource?: 'printed' | 'user' | null;
  scaleCandidates?: number[];
  conflictingScales?: boolean;
  selectedPage?: number;
  recommendedPage?: number;
  pageCount?: number;
  pages?: EnvelopeIntentPageInfo[];
  units: 'm';
  north: 'up' | null;
  profileFamily: string | null;
  windZone: TriageWindZone | null;
  ventedRidge: TriageVentedRidge | null;
  eaveHeightM?: number | null;
  pitchDeg?: number | null;
  areas?: EnvelopeIntentAreaMetric[];
  heights?: EnvelopeIntentHeightMetric[];
  confidence?: number;
  confidenceTier?: TriageConfidenceTier;
  confidenceBreakdown?: TriageConfidenceBreakdown;
  diagnostics?: TriageDiagnostics;
  warnings?: string[];
  bodies: EnvelopeIntentBody[];
  candidateOutlines?: EnvelopeIntentCandidateOutline[];
  ignoredRegionsMm?: TriageBoxRegionMm[];
  flashingHints: EnvelopeIntentFlashingHint[];
  openings: EnvelopeIntentOpening[];
  evidence: Array<{ page: number; text: string }>;
  blockers: string[];
}
