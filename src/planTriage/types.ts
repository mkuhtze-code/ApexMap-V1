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

export interface EnvelopeIntentBody {
  id: string;
  label?: string;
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
  areaM2: number;
  vertexCount: number;
  score: number;
  matchedBy: 'tight' | 'relaxed' | 'swapped' | 'area_aspect' | 'auxiliary' | 'unconstrained';
  isPrimary?: boolean;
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

export type TriagePageRole = 'site' | 'floor' | 'roof' | 'elevation' | 'details' | 'other';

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

export interface EnvelopeIntent {
  fixtureId?: string;
  scope: 'roof_takeoff';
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
  confidenceBreakdown?: TriageConfidenceBreakdown;
  warnings?: string[];
  bodies: EnvelopeIntentBody[];
  candidateOutlines?: EnvelopeIntentCandidateOutline[];
  flashingHints: EnvelopeIntentFlashingHint[];
  openings: EnvelopeIntentOpening[];
  evidence: Array<{ page: number; text: string }>;
  blockers: string[];
}
