import type { TriageVentedRidge, TriageWindZone } from '../planTriage/types';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface LinzGeocodeResult {
  label: string;
  lat: number;
  lng: number;
  source: 'linz_address' | 'nominatim_nz';
  suburb?: string | null;
  city?: string | null;
}

export interface LinzStatusResponse {
  hasBasemapsKey: boolean;
  hasDataKey: boolean;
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
}

export type OutlineCandidateRole = 'primary_main' | 'secondary_garage' | 'outbuilding';

export interface ClassifiedOutlineCandidate extends LinzOutlineFeature {
  role: OutlineCandidateRole;
  label: string;
  distanceFromPinM: number;
  perimeterM: number;
  edgeLengthsM: number[];
  confidenceNote: string;
}

export type AerialTypologyTemplate = 'hipped' | 'gable' | 'mono' | 'envelope_only';

export interface AerialRidgeHintLatLng {
  from: LatLng;
  to: LatLng;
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
