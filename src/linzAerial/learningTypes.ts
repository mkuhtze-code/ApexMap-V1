import type { AerialTypologyTemplate, LatLng, LinzOutlineFeature } from './types';

export type TrainingRegionType = 'suburb' | 'postal_code' | 'custom';
export type TrainingRegionStatus = 'draft' | 'ready' | 'archived';
export type FootprintClass = 'rect' | 'L' | 'T' | 'complex';

export interface RegionBbox {
  minLat: number;
  minLng: number;
  maxLat: number;
  maxLng: number;
}

export interface TrainingRegion {
  id: string;
  name: string;
  type: TrainingRegionType;
  bbox?: RegionBbox | null;
  postalCodes: string[];
  suburbAliases: string[];
  status: TrainingRegionStatus;
  priorsActive: boolean;
  lastIngestAt: string | null;
  outlineCount: number;
  profileVersion: number;
  curatorNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface RegionOutlineCacheRecord {
  id: string;
  regionId: string;
  outlineId: string;
  areaM2: number;
  perimeterM: number;
  compactness: number;
  footprintClass: FootprintClass;
  nearestNeighborDistM: number | null;
  nearbyCount50m: number;
  feature: LinzOutlineFeature;
  ingestedAt: string;
}

export interface QuantileBand {
  p25: number;
  p50: number;
  p75: number;
  count: number;
}

export interface SuburbProfile {
  id: string;
  regionId: string;
  profileVersion: number;
  computedAt: string;
  mainRoofArea: QuantileBand;
  secondaryGarageRatio: QuantileBand & { avgRatio: number };
  footprintClassMix: {
    rect: number;
    L: number;
    T: number;
    complex: number;
    total: number;
  };
  typicalSeparationM: QuantileBand;
  candidateDensity: {
    mean50m: number;
    p50: number;
    max50m: number;
  };
  lockedMainAreaBand?: { minM2: number; maxM2: number } | null;
  overrideUseInRanking: boolean;
  overrideUseInTypologySuggest: boolean;
  humanNotes: string;
}

export interface TypologyTemplate {
  id: string;
  name: string;
  footprintClass: FootprintClass;
  defaultPitchDeg: number;
  seedTypology: AerialTypologyTemplate;
  regionTags: string[];
  era: string;
  notes: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TypologyRegionLink {
  id: string;
  regionId: string;
  typologyId: string;
  preferenceOrder: number;
}

export interface AerialGoldLabel {
  id: string;
  regionId: string;
  siteCentroid: LatLng;
  pinPoint: LatLng;
  candidateOutlines: LinzOutlineFeature[];
  confirmedPrimaryOutlineId: string;
  footprintClass: FootprintClass;
  confirmedTypology: AerialTypologyTemplate;
  typologyTemplateId?: string | null;
  notes: string;
  labeledBy: string;
  labeledAt: string;
}

export interface ResolvedRegionPrior {
  region: TrainingRegion;
  profile: SuburbProfile;
  matchMethod: 'bbox' | 'postal_code' | 'suburb_alias';
}

export interface SuggestedTypologyOption {
  template: TypologyTemplate;
  isRegionPreferred: boolean;
  preferenceOrder: number | null;
  score: number;
  reason: string;
}

export type AerialConfidenceTier = 'high' | 'medium' | 'low';

export interface AerialConfidenceSignals {
  rankGapPts: number;
  regionBandPts: number;
  footprintClassPts: number;
  regionPriorPts: number;
  typologyAgreementPts: number;
  outlineQualityPts: number;
}

export interface FootprintClassificationDetail {
  footprintClass: FootprintClass;
  isStrongClass: boolean;
  significantReflexCount: number;
  rectangularity: number;
  solidity: number;
  cleanVertexCount: number;
  reason: string;
}

export interface AerialConfidenceAssessment {
  score: number;
  tier: AerialConfidenceTier;
  reasonSummary: string;
  footprintClass: FootprintClass;
  classConfidenceStrong: boolean;
  shouldAutoSelectPrimary: boolean;
  shouldAutoApplyTypology: boolean;
  shouldAutoBuildSeed: boolean;
  recommendedTypology: AerialTypologyTemplate | null;
  recommendedPitchDeg: number | null;
  recommendedSplitWing: boolean;
  signals: AerialConfidenceSignals;
  disqualifiers: string[];
}

export interface DistributionBucket {
  key: string;
  label: string;
  count: number;
  pct: number;
}

export interface AerialHypothesisAuditSummary {
  cacheTotalOutlines: number;
  cacheMainOutlines: number;
  cacheClassMix: DistributionBucket[];
  cachePrimarySizedPct: number | null;
  liveSessionCount: number;
  liveClassMix: DistributionBucket[];
  autoTypologyMix: DistributionBucket[];
  confidenceTierMix: DistributionBucket[];
  primaryRoleMix: DistributionBucket[];
  highConfidenceSessionsCount: number;
  highTypologyChangedCount: number;
  highTypologyChangedRatePct: number | null;
  primaryEvaluatedCount: number;
  primaryOverriddenCount: number;
  primaryOverrideRatePct: number | null;
  visualEvaluatedCount: number;
  visualSkippedCount: number;
  visualVetoedHighCount: number;
  visualVetoedHighRatePct: number | null;
  visualTypologySwitchedCount: number;
  visualTypologySwitchedRatePct: number | null;
}

export interface AerialLearningMetricsSummary {
  scopeLabel: string;
  regionId?: string;
  sessionVolume30d: number;
  totalSessions: number;
  primaryHitRatePct: number | null;
  primaryEvaluatedCount: number;
  zeroOverrideRatePct: number | null;
  importCompletionRatePct: number | null;
  locatedSessionsCount: number;
  importedSessionsCount: number;
  autoSeedRatePct: number | null;
  autoSeededCount: number;
  autoSeedOverriddenRatePct: number | null;
  medianLocateToImportSec: number | null;
}

export interface RankerValidationSiteResult {
  goldId: string;
  confirmedPrimaryId: string;
  baselineTop1Id: string | null;
  biasedTop1Id: string | null;
  baselineHit: boolean;
  biasedHit: boolean;
  candidateCount: number;
}

export interface RankerValidationReport {
  regionId: string;
  totalGoldSites: number;
  baselineHits: number;
  biasedHits: number;
  baselineHitRatePct: number;
  biasedHitRatePct: number;
  deltaPct: number;
  siteResults: RankerValidationSiteResult[];
}

export interface LinzIngestJobProgress {
  jobId: string;
  regionId: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  totalCells: number;
  cellsCompleted: number;
  progressPct: number;
  outlinesFetched: number;
  error?: string;
  outlines?: LinzOutlineFeature[];
  startedAt: string;
  finishedAt?: string;
}
