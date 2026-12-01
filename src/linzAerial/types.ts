import type { TriageEdgeType, TriageVentedRidge, TriageWindZone } from '../planTriage/types';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface LinzGeocodeResult {
  label: string;
  lat: number;
  lng: number;
  source: 'google_geocode' | 'linz_address' | 'nominatim_nz';
  placeId?: string | null;
  granularity?: string | null;
  suburb?: string | null;
  city?: string | null;
}

export interface LinzStatusResponse {
  hasBasemapsKey: boolean;
  hasDataKey: boolean;
  hasGoogleMapsKey?: boolean;
  dataLayer: number;
  attribution: string;
}

export interface LinzOutlineFeature {
  id: string;
  name?: string | null;
  use?: string | null;
  suburb?: string | null;
  territorialAuthority?: string | null;
  captureFrom?: string | null;
  captureTo?: string | null;
  lastModified?: string | null;
  ringsLatLng: LatLng[][];
  centroid: LatLng;
  areaM2: number;
  linzProvidedAreaM2?: number | null;
  sourceCrs?: string | null;
}

export type OutlineCandidateRole = 'primary_main' | 'secondary_garage' | 'outbuilding';

export interface ClassifiedOutlineCandidate extends LinzOutlineFeature {
  rank: number;
  rankScore: number;
  compactness: number;
  role: OutlineCandidateRole;
  label: string;
  distanceFromPinM: number;
  perimeterM: number;
  edgeLengthsM: number[];
  confidenceNote: string;
}

export type AerialTypologyTemplate =
  | 'hipped'
  | 'gable'
  | 'l_shape_hip'
  | 'l_shape_gable'
  | 't_shape'
  | 'mono'
  | 'envelope_only';

export interface AerialRidgeHintLatLng {
  from: LatLng;
  to: LatLng;
}

export interface AerialSeedRefinement {
  /** Perpendicular offset of primary ridge/apex in metres (+ = North/West side, - = South/East side) */
  ridgeOffsetM?: number;
  /** Decompose L/T/reflex footprints into separate wing bodies instead of single compound roof */
  splitWing?: boolean;
  /** Ignore LINZ inner courtyard hole rings and treat footprint as solid */
  ignoreVoids?: boolean;
  /** User-drawn courtyard cutout rings in LatLng */
  customVoidsLatLng?: LatLng[][];
  /** Optional low-eave edge index override for mono-pitch */
  lowEdgeIndex?: number;
}

export interface AerialSeedPreviewSegment {
  type: 'ridge' | 'hip' | 'valley';
  from: LatLng;
  to: LatLng;
}

export interface AerialSeedPreviewEdge {
  type: TriageEdgeType;
  from: LatLng;
  to: LatLng;
}

export interface AerialSeedPreview {
  segments: AerialSeedPreviewSegment[];
  edges: AerialSeedPreviewEdge[];
  footprintAreaM2: number;
  pitchedSurfaceAreaM2: number;
  planeCount: number;
  bodyCount: number;
  hasReflexCorners: boolean;
  hasDetectedVoids: boolean;
}

export interface BuildAerialEnvelopeOptions {
  selectedCandidates: ClassifiedOutlineCandidate[];
  primaryCandidateId: string | null;
  customTraceLatLng?: LatLng[] | null;
  ridgeHintLatLng?: AerialRidgeHintLatLng | null;
  centerLatLng: LatLng;
  address?: string;
  pitchDeg: number;
  typology: AerialTypologyTemplate;
  windZone: TriageWindZone;
  profileFamily: 'corrugate' | 'trapezoidal' | 'standing_seam';
  eaveHeightM?: number;
  ventedRidge?: TriageVentedRidge;
  searchRadiusM?: number;
  refinement?: AerialSeedRefinement;
  imageryAttribution: string;
}

export interface AerialVsPlanComparison {
  aerialFootprintM2: number;
  aerialPitchAdjustedM2: number;
  planAreaM2: number;
  deltaM2: number;
  deltaPct: number;
  severity: 'match' | 'minor_diff' | 'major_mismatch';
  summary: string;
}
