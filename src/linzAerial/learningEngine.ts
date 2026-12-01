import type { ProjectEventRow } from '../types/database';
import type {
  AerialConfidenceAssessment,
  AerialConfidenceSignals,
  AerialConfidenceTier,
  AerialGoldLabel,
  AerialLearningMetricsSummary,
  FootprintClass,
  QuantileBand,
  RankerValidationReport,
  RankerValidationSiteResult,
  RegionBbox,
  RegionOutlineCacheRecord,
  ResolvedRegionPrior,
  SuburbProfile,
  SuggestedTypologyOption,
  TrainingRegion,
  TypologyRegionLink,
  TypologyTemplate
} from './learningTypes';
import type {
  AerialTypologyTemplate,
  ClassifiedOutlineCandidate,
  LatLng,
  LinzOutlineFeature
} from './types';
import {
  classifyOutlineCandidates,
  convertLatLngRingsToNormalizedMetres,
  detectReflexVertexIndices,
  haversineDistanceM,
  metersPerDegreeAtLat
} from './linzGeometry';

function computePercentile(sortedAsc: number[], p: number): number {
  if (sortedAsc.length === 0) return 0;
  if (sortedAsc.length === 1) return +sortedAsc[0].toFixed(2);
  const idx = (sortedAsc.length - 1) * Math.max(0, Math.min(1, p));
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return +sortedAsc[lo].toFixed(2);
  const frac = idx - lo;
  return +(sortedAsc[lo] * (1 - frac) + sortedAsc[hi] * frac).toFixed(2);
}

export function buildQuantileBand(values: number[]): QuantileBand {
  const clean = values.filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  if (clean.length === 0) {
    return { p25: 0, p50: 0, p75: 0, count: 0 };
  }
  return {
    p25: computePercentile(clean, 0.25),
    p50: computePercentile(clean, 0.5),
    p75: computePercentile(clean, 0.75),
    count: clean.length
  };
}

/**
 * Deterministically classifies a LINZ footprint polygon into rect | L | T | complex.
 */
export function classifyFootprintShape(ringsLatLng: LatLng[][]): FootprintClass {
  if (!ringsLatLng || ringsLatLng.length === 0 || ringsLatLng[0].length < 3) {
    return 'rect';
  }
  try {
    const converted = convertLatLngRingsToNormalizedMetres(ringsLatLng);
    if (converted.rings.length > 1) return 'complex'; // Courtyard hole
    const outer = converted.rings[0];
    const reflexCount = detectReflexVertexIndices(outer).length;
    const n = outer.length;
    const areaM2 = Math.max(1, converted.areaM2);
    const perimeterM = outer.reduce((acc, pt, idx) => {
      const next = outer[(idx + 1) % outer.length];
      return acc + Math.hypot(next.x - pt.x, next.y - pt.y);
    }, 0);
    const compactness = (4 * Math.PI * areaM2) / Math.max(1, perimeterM * perimeterM);

    if (reflexCount === 0 && (n <= 5 || compactness >= 0.68)) {
      return 'rect';
    }
    if (reflexCount === 1 && n >= 5 && n <= 8) {
      return 'L';
    }
    if (reflexCount === 2 && n >= 7 && n <= 10) {
      return 'T';
    }
    if (reflexCount <= 1 && compactness >= 0.56) {
      return 'L';
    }
    return 'complex';
  } catch {
    return 'rect';
  }
}

export function formatBboxFromCenterRadius(center: LatLng, radiusM: number): RegionBbox {
  const { mPerDegLat, mPerDegLng } = metersPerDegreeAtLat(center.lat);
  const dLat = radiusM / mPerDegLat;
  const dLng = radiusM / mPerDegLng;
  return {
    minLat: +(center.lat - dLat).toFixed(6),
    maxLat: +(center.lat + dLat).toFixed(6),
    minLng: +(center.lng - dLng).toFixed(6),
    maxLng: +(center.lng + dLng).toFixed(6)
  };
}

export function isPointInBbox(pt: LatLng, bbox?: RegionBbox | null): boolean {
  if (!bbox) return false;
  return (
    pt.lat >= bbox.minLat &&
    pt.lat <= bbox.maxLat &&
    pt.lng >= bbox.minLng &&
    pt.lng <= bbox.maxLng
  );
}

export function buildRegionOutlineCacheRecords(
  regionId: string,
  outlines: LinzOutlineFeature[],
  ingestedAt = new Date().toISOString()
): RegionOutlineCacheRecord[] {
  const precomputed = outlines.map((feat) => {
    let areaM2 = feat.areaM2;
    let perimeterM = 0;
    try {
      const conv = convertLatLngRingsToNormalizedMetres(feat.ringsLatLng);
      if (conv.areaM2 > 0) areaM2 = conv.areaM2;
      const outer = conv.rings[0];
      perimeterM = +outer
        .reduce((sum, pt, idx) => {
          const next = outer[(idx + 1) % outer.length];
          return sum + Math.hypot(next.x - pt.x, next.y - pt.y);
        }, 0)
        .toFixed(2);
    } catch {
      perimeterM = +(Math.sqrt(Math.max(1, areaM2)) * 4).toFixed(2);
    }
    const compactness = +Math.min(
      1,
      Math.max(0, (4 * Math.PI * areaM2) / Math.max(1, perimeterM * perimeterM))
    ).toFixed(3);
    const footprintClass = classifyFootprintShape(feat.ringsLatLng);
    return {
      feat: { ...feat, areaM2: +areaM2.toFixed(2) },
      areaM2: +areaM2.toFixed(2),
      perimeterM,
      compactness,
      footprintClass
    };
  });

  return precomputed.map((item, idx) => {
    let nearestDist: number | null = null;
    let nearbyCount50m = 0;
    for (let j = 0; j < precomputed.length; j++) {
      if (idx === j) continue;
      const d = haversineDistanceM(item.feat.centroid, precomputed[j].feat.centroid);
      if (d <= 50) nearbyCount50m += 1;
      if (nearestDist === null || d < nearestDist) nearestDist = +d.toFixed(1);
    }

    return {
      id: `${regionId}::${item.feat.id}`,
      regionId,
      outlineId: item.feat.id,
      areaM2: item.areaM2,
      perimeterM: item.perimeterM,
      compactness: item.compactness,
      footprintClass: item.footprintClass,
      nearestNeighborDistM: nearestDist,
      nearbyCount50m,
      feature: item.feat,
      ingestedAt
    };
  });
}

export function computeSuburbProfileFromOutlines(params: {
  regionId: string;
  outlines: LinzOutlineFeature[];
  previousProfile?: SuburbProfile | null;
  nextVersion?: number;
}): SuburbProfile {
  const { regionId, outlines, previousProfile, nextVersion } = params;
  const records = buildRegionOutlineCacheRecords(regionId, outlines);

  const mainRecords = records.filter((r) => r.areaM2 >= 55 && r.areaM2 <= 560);
  const secondaryRecords = records.filter((r) => r.areaM2 >= 16 && r.areaM2 < 55);

  const mainAreas =
    mainRecords.length > 0
      ? mainRecords.map((r) => r.areaM2)
      : records.filter((r) => r.areaM2 >= 20).map((r) => r.areaM2);

  const ratios: number[] = [];
  const separations: number[] = [];

  for (const sec of secondaryRecords) {
    let nearestMain: { rec: RegionOutlineCacheRecord; distM: number } | null = null;
    for (const main of mainRecords) {
      const dist = haversineDistanceM(sec.feature.centroid, main.feature.centroid);
      if (dist <= 45 && (!nearestMain || dist < nearestMain.distM)) {
        nearestMain = { rec: main, distM: dist };
      }
    }
    if (nearestMain && nearestMain.rec.areaM2 > 0) {
      ratios.push(+(sec.areaM2 / nearestMain.rec.areaM2).toFixed(3));
      separations.push(+nearestMain.distM.toFixed(1));
    }
  }

  // Fallback separation estimate from nearest neighbor pairs among residential footprints
  if (separations.length === 0) {
    records.forEach((r) => {
      if (r.nearestNeighborDistM !== null && r.nearestNeighborDistM <= 45) {
        separations.push(r.nearestNeighborDistM);
      }
    });
  }

  const mixSource = mainRecords.length > 0 ? mainRecords : records;
  const mixCounts = { rect: 0, L: 0, T: 0, complex: 0, total: mixSource.length };
  mixSource.forEach((r) => {
    mixCounts[r.footprintClass] += 1;
  });

  const densityCounts = records.map((r) => r.nearbyCount50m);
  const densityBand = buildQuantileBand(densityCounts);
  const mean50m =
    densityCounts.length > 0
      ? +(densityCounts.reduce((a, b) => a + b, 0) / densityCounts.length).toFixed(1)
      : 0;
  const max50m = densityCounts.length > 0 ? Math.max(...densityCounts) : 0;

  const ratioBand = buildQuantileBand(ratios);
  const avgRatio =
    ratios.length > 0
      ? +(ratios.reduce((a, b) => a + b, 0) / ratios.length).toFixed(3)
      : 0;

  const profileVersion =
    nextVersion ?? (previousProfile ? previousProfile.profileVersion + 1 : 1);

  return {
    id: previousProfile?.id || `prof-${regionId}`,
    regionId,
    profileVersion,
    computedAt: new Date().toISOString(),
    mainRoofArea: buildQuantileBand(mainAreas),
    secondaryGarageRatio: { ...ratioBand, avgRatio },
    footprintClassMix: mixCounts,
    typicalSeparationM: buildQuantileBand(separations),
    candidateDensity: {
      mean50m,
      p50: densityBand.p50,
      max50m
    },
    lockedMainAreaBand: previousProfile?.lockedMainAreaBand ?? null,
    overrideUseInRanking: previousProfile?.overrideUseInRanking ?? true,
    overrideUseInTypologySuggest: previousProfile?.overrideUseInTypologySuggest ?? true,
    humanNotes: previousProfile?.humanNotes ?? ''
  };
}

/**
 * Resolves an active, non-archived training region and its profile for a live job.
 * Priority: smallest matching bounding box > 4-digit NZ postcode > suburb name/alias match.
 */
export function resolveActiveRegionForJob(params: {
  address?: string | null;
  point?: LatLng | null;
  regions: TrainingRegion[];
  profiles: SuburbProfile[];
}): ResolvedRegionPrior | null {
  const { address, point, regions, profiles } = params;
  const activeRegions = regions.filter((r) => r.priorsActive && r.status !== 'archived');
  if (activeRegions.length === 0) return null;

  const profileByRegion = new Map(profiles.map((p) => [p.regionId, p]));

  const pickWithProfile = (
    region: TrainingRegion | undefined,
    matchMethod: ResolvedRegionPrior['matchMethod']
  ): ResolvedRegionPrior | null => {
    if (!region) return null;
    const profile = profileByRegion.get(region.id);
    if (!profile) return null;
    return { region, profile, matchMethod };
  };

  // 1. Point-in-bbox match (prefer smallest bbox if overlapping regions exist)
  if (point && Number.isFinite(point.lat) && Number.isFinite(point.lng)) {
    const bboxMatches = activeRegions
      .filter((r) => isPointInBbox(point, r.bbox) && profileByRegion.has(r.id))
      .sort((a, b) => {
        const areaA = a.bbox
          ? (a.bbox.maxLat - a.bbox.minLat) * (a.bbox.maxLng - a.bbox.minLng)
          : Infinity;
        const areaB = b.bbox
          ? (b.bbox.maxLat - b.bbox.minLat) * (b.bbox.maxLng - b.bbox.minLng)
          : Infinity;
        return areaA - areaB;
      });
    if (bboxMatches.length > 0) {
      return pickWithProfile(bboxMatches[0], 'bbox');
    }
  }

  const normalizedAddr = (address || '').toLowerCase();
  if (!normalizedAddr) return null;

  // 2. NZ 4-digit postal code match
  const postcodes: string[] = Array.from(normalizedAddr.match(/\b\d{4}\b/g) ?? []);
  if (postcodes.length > 0) {
    const postalMatch = activeRegions.find(
      (r) =>
        profileByRegion.has(r.id) &&
        r.postalCodes.some((code) => postcodes.includes(code.trim().toLowerCase()))
    );
    if (postalMatch) {
      return pickWithProfile(postalMatch, 'postal_code');
    }
  }

  // 3. Suburb / alias substring match (longest token first to avoid partial collisions)
  const candidates = activeRegions
    .filter((r) => profileByRegion.has(r.id))
    .flatMap((r) => {
      const tokens = [r.name, ...(r.suburbAliases || [])]
        .map((t) => t.trim().toLowerCase())
        .filter((t) => t.length >= 3);
      return tokens.map((token) => ({ region: r, token }));
    })
    .sort((a, b) => b.token.length - a.token.length);

  for (const item of candidates) {
    if (normalizedAddr.includes(item.token)) {
      return pickWithProfile(item.region, 'suburb_alias');
    }
  }

  return null;
}

/**
 * Ranks active TypologyTemplates for a confirmed primary outline & active SuburbProfile.
 */
export function suggestTypologiesForSite(params: {
  primaryRingsLatLng?: LatLng[][];
  footprintClass?: FootprintClass;
  activeProfile?: SuburbProfile | null;
  templates: TypologyTemplate[];
  regionLinks: TypologyRegionLink[];
  limit?: number;
}): SuggestedTypologyOption[] {
  const {
    primaryRingsLatLng,
    activeProfile,
    templates,
    regionLinks,
    limit = 3
  } = params;
  const activeTemplates = templates.filter((t) => t.isActive);
  if (activeTemplates.length === 0) return [];

  const footprintClass: FootprintClass =
    params.footprintClass ??
    (primaryRingsLatLng ? classifyFootprintShape(primaryRingsLatLng) : 'rect');

  const allowRegionPrior = Boolean(
    activeProfile && activeProfile.overrideUseInTypologySuggest
  );

  const linkMap = new Map<string, number>();
  if (allowRegionPrior && activeProfile) {
    regionLinks
      .filter((l) => l.regionId === activeProfile.regionId)
      .forEach((l) => {
        linkMap.set(l.typologyId, l.preferenceOrder);
      });
  }

  const scored: SuggestedTypologyOption[] = activeTemplates.map((template) => {
    const prefOrder = linkMap.has(template.id) ? linkMap.get(template.id)! : null;
    const isRegionPreferred = prefOrder !== null;
    const classMatch = template.footprintClass === footprintClass;

    let score = 0;
    if (classMatch) score += 100;
    else if (
      (footprintClass === 'L' || footprintClass === 'T') &&
      (template.footprintClass === 'L' || template.footprintClass === 'T')
    ) {
      score += 35;
    }

    if (isRegionPreferred && prefOrder !== null) {
      score += Math.max(20, 80 - prefOrder * 10);
    }

    const reasonParts: string[] = [];
    if (isRegionPreferred) reasonParts.push('Region preferred');
    if (classMatch) reasonParts.push(`Matches ${footprintClass} footprint`);
    if (template.era) reasonParts.push(template.era);

    return {
      template,
      isRegionPreferred,
      preferenceOrder: prefOrder,
      score,
      reason: reasonParts.join(' · ') || 'Company typology library'
    };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.template.name.localeCompare(b.template.name);
  });

  return scored.slice(0, Math.max(1, limit));
}

export function getSuggestedTypologyDefaultForSeed(
  suggestions: SuggestedTypologyOption[]
): { typology: AerialTypologyTemplate; pitchDeg: number } | null {
  if (suggestions.length === 0) return null;
  const top = suggestions[0].template;
  return {
    typology: top.seedTypology,
    pitchDeg: top.defaultPitchDeg
  };
}

export function shouldRecommendSplitWing(
  footprintClass: FootprintClass,
  typology?: AerialTypologyTemplate | null
): boolean {
  if (footprintClass !== 'L' && footprintClass !== 'T') return false;
  return typology === 'l_shape_hip' || typology === 'l_shape_gable' || typology === 't_shape';
}

/**
 * Deterministic, explainable confidence model (0–100 -> high / medium / low)
 * gating zero-touch auto-seeding vs lightweight human confirmation.
 */
export function assessAerialIntakeConfidence(params: {
  candidates: ClassifiedOutlineCandidate[];
  primaryCandidate?: ClassifiedOutlineCandidate | null;
  resolvedPrior?: ResolvedRegionPrior | null;
  templates?: TypologyTemplate[];
  regionLinks?: TypologyRegionLink[];
  suggestedTypologies?: SuggestedTypologyOption[];
}): AerialConfidenceAssessment {
  const { candidates, resolvedPrior, templates = [], regionLinks = [] } = params;
  const primary = params.primaryCandidate ?? candidates[0] ?? null;

  if (!primary) {
    return {
      score: 0,
      tier: 'low',
      reasonSummary: 'Low · no LINZ building matched · pick or trace footprint',
      footprintClass: 'rect',
      shouldAutoSelectPrimary: false,
      shouldAutoApplyTypology: false,
      shouldAutoBuildSeed: false,
      recommendedTypology: null,
      recommendedPitchDeg: null,
      recommendedSplitWing: false,
      signals: {
        rankGapPts: 0,
        regionBandPts: 0,
        footprintClassPts: 0,
        regionPriorPts: 0,
        typologyAgreementPts: 0,
        outlineQualityPts: 0
      },
      disqualifiers: ['no_outline_candidate']
    };
  }

  const footprintClass = classifyFootprintShape(primary.ringsLatLng);
  const suggested =
    params.suggestedTypologies && params.suggestedTypologies.length > 0
      ? params.suggestedTypologies
      : suggestTypologiesForSite({
          primaryRingsLatLng: primary.ringsLatLng,
          footprintClass,
          activeProfile: resolvedPrior?.profile ?? null,
          templates,
          regionLinks,
          limit: 3
        });

  const defaultSeed = getSuggestedTypologyDefaultForSeed(suggested);
  const recommendedTypology = defaultSeed?.typology ?? null;
  const recommendedPitchDeg = defaultSeed?.pitchDeg ?? null;
  const recommendedSplitWing = shouldRecommendSplitWing(footprintClass, recommendedTypology);

  const disqualifiers: string[] = [];
  const positiveReasons: string[] = [];

  // 1. Primary rank gap (0..25 pts)
  let rankGapPts = 0;
  const runnerUp = candidates.find((c) => c.id !== primary.id) ?? null;
  const rankGap = runnerUp ? primary.rankScore - runnerUp.rankScore : 100;
  if (!runnerUp) {
    rankGapPts = primary.areaM2 >= 40 ? 22 : 10;
    if (primary.areaM2 >= 40) positiveReasons.push('single clear building');
  } else if (rankGap >= 70) {
    rankGapPts = 25;
    positiveReasons.push('clear rank lead');
  } else if (rankGap >= 38) {
    rankGapPts = 20;
    positiveReasons.push('clear rank lead');
  } else if (rankGap >= 16) {
    rankGapPts = 13;
  } else {
    rankGapPts = 4;
    if (runnerUp.areaM2 >= 55) {
      disqualifiers.push('multi-equal candidates');
    }
  }

  // 2. Area vs region main band (0..20 pts)
  let regionBandPts = 0;
  const lockedBand = resolvedPrior?.profile.lockedMainAreaBand;
  const pArea = resolvedPrior?.profile.mainRoofArea;
  const hasRegionBand = Boolean(
    (lockedBand && lockedBand.maxM2 > lockedBand.minM2) ||
      (pArea && pArea.count >= 3 && pArea.p75 > pArea.p25)
  );
  const bandMin =
    lockedBand && lockedBand.minM2 > 0
      ? lockedBand.minM2
      : pArea && pArea.count >= 3 && pArea.p25 > 0
      ? pArea.p25
      : 70;
  const bandMax =
    lockedBand && lockedBand.maxM2 > bandMin
      ? lockedBand.maxM2
      : pArea && pArea.count >= 3 && pArea.p75 > bandMin
      ? pArea.p75
      : 350;

  if (primary.areaM2 < 40) {
    regionBandPts = 0;
    disqualifiers.push('small outline (< 40 m²)');
  } else if (primary.areaM2 >= bandMin && primary.areaM2 <= bandMax) {
    regionBandPts = 20;
    positiveReasons.push('main band match');
  } else if (primary.areaM2 >= bandMin * 0.8 && primary.areaM2 <= bandMax * 1.2) {
    regionBandPts = 12;
  } else if (primary.areaM2 > 540) {
    regionBandPts = 2;
    disqualifiers.push('oversized slab');
  } else {
    regionBandPts = 6;
    if (hasRegionBand) {
      disqualifiers.push('outside region main band');
    }
  }

  // 3. Footprint class (0..20 pts)
  let footprintClassPts = 0;
  if (footprintClass === 'rect') {
    footprintClassPts = 20;
    positiveReasons.push('rectangular');
  } else if (footprintClass === 'L') {
    footprintClassPts = 17;
    positiveReasons.push('clean L-shape');
  } else if (footprintClass === 'T') {
    footprintClassPts = 13;
    positiveReasons.push('T-shape');
  } else {
    footprintClassPts = 5;
    disqualifiers.push('complex outline');
  }

  // 4. Region priors matched (0..10 pts)
  const regionPriorPts = resolvedPrior ? 10 : 3;
  if (resolvedPrior) {
    positiveReasons.push(`${resolvedPrior.region.name} prior`);
  }

  // 5. Typology library agreement (0..15 pts)
  let typologyAgreementPts = 0;
  const topSug = suggested[0] ?? null;
  if (topSug) {
    if (topSug.template.footprintClass === footprintClass && topSug.isRegionPreferred) {
      typologyAgreementPts = 15;
    } else if (topSug.template.footprintClass === footprintClass) {
      typologyAgreementPts = 13;
    } else {
      typologyAgreementPts = 6;
    }
  }

  // 6. Outline quality (0..10 pts)
  let outlineQualityPts = 10;
  if (primary.areaM2 < 45) {
    outlineQualityPts -= 8;
  }
  if (primary.distanceFromPinM > 32) {
    outlineQualityPts -= 5;
    disqualifiers.push('pin far from outline');
  }
  if (runnerUp && runnerUp.areaM2 >= 60 && Math.abs(rankGap) < 10) {
    outlineQualityPts -= 6;
    if (!disqualifiers.includes('multi-equal candidates')) {
      disqualifiers.push('multi-equal candidates');
    }
  }
  outlineQualityPts = Math.max(0, Math.min(10, outlineQualityPts));

  const signals: AerialConfidenceSignals = {
    rankGapPts,
    regionBandPts,
    footprintClassPts,
    regionPriorPts,
    typologyAgreementPts,
    outlineQualityPts
  };

  let rawScore =
    rankGapPts +
    regionBandPts +
    footprintClassPts +
    regionPriorPts +
    typologyAgreementPts +
    outlineQualityPts;

  // Hard safety caps so low-quality or ambiguous sites never silently auto-seed
  const forceLow =
    primary.areaM2 < 40 ||
    (runnerUp !== null && runnerUp.areaM2 >= 60 && rankGap < 10);
  const capMedium = footprintClass === 'complex' || primary.distanceFromPinM > 35;

  if (forceLow) {
    rawScore = Math.min(rawScore, 41);
  } else if (capMedium) {
    rawScore = Math.min(rawScore, 68);
  }

  const score = Math.max(0, Math.min(100, Math.round(rawScore)));
  const tier: AerialConfidenceTier =
    score >= 72 ? 'high' : score >= 44 ? 'medium' : 'low';

  let reasonParts: string[];
  if (tier === 'high') {
    const ordered: string[] = [];
    if (positiveReasons.includes('main band match')) ordered.push('main band match');
    const shapeLabel = positiveReasons.find((r) =>
      r === 'rectangular' || r === 'clean L-shape' || r === 'T-shape'
    );
    if (shapeLabel) ordered.push(shapeLabel);
    if (resolvedPrior) ordered.push(`${resolvedPrior.region.name} prior`);
    else if (positiveReasons.includes('clear rank lead')) ordered.push('clear rank lead');
    else if (positiveReasons.includes('single clear building')) ordered.push('single clear building');
    reasonParts = ordered.slice(0, 3);
  } else if (tier === 'medium') {
    reasonParts = [...disqualifiers.slice(0, 2), ...positiveReasons.slice(0, 1)];
    if (reasonParts.length === 0) reasonParts.push('confirm typology');
  } else {
    reasonParts = [...disqualifiers.slice(0, 2), 'confirm primary'];
  }

  const tierTitle = tier === 'high' ? 'High' : tier === 'medium' ? 'Medium' : 'Low';
  const reasonSummary = [tierTitle, ...reasonParts].join(' · ');

  return {
    score,
    tier,
    reasonSummary,
    footprintClass,
    shouldAutoSelectPrimary: tier === 'high' || tier === 'medium',
    shouldAutoApplyTypology: tier === 'high',
    shouldAutoBuildSeed: tier === 'high',
    recommendedTypology,
    recommendedPitchDeg,
    recommendedSplitWing,
    signals,
    disqualifiers
  };
}

/**
 * Computes global or per-region learning metrics from real `aerial_*` events.
 * Groups events into sessions by projectId + 30-minute activity gaps.
 */
export function computeAerialLearningMetrics(
  events: ProjectEventRow[],
  region?: TrainingRegion | null
): AerialLearningMetricsSummary {
  const aerialEvents = events
    .filter((ev) => String(ev.type || '').startsWith('aerial_'))
    .filter((ev) => {
      if (!region) return true;
      return ev.details?.region_id === region.id;
    })
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));

  interface SessionBucket {
    projectId: string;
    startedMs: number;
    lastMs: number;
    locatedMs: number | null;
    importedMs: number | null;
    explicitElapsedMs: number | null;
    hasLocated: boolean;
    hasScored: boolean;
    hasPrimarySelected: boolean;
    hasAutoSeeded: boolean;
    hasOverriddenAfterAutoSeed: boolean;
    hasPrimaryRank1Override: boolean;
    hasAnyOverride: boolean;
    hasImported: boolean;
  }

  const sessions: SessionBucket[] = [];
  const SESSION_GAP_MS = 30 * 60 * 1000;

  for (const ev of aerialEvents) {
    const ts = Date.parse(ev.created_at) || Date.now();
    const existing = [...sessions]
      .reverse()
      .find((s) => s.projectId === ev.project_id && ts - s.lastMs <= SESSION_GAP_MS);

    const bucket: SessionBucket = existing ?? {
      projectId: ev.project_id,
      startedMs: ts,
      lastMs: ts,
      locatedMs: null,
      importedMs: null,
      explicitElapsedMs: null,
      hasLocated: false,
      hasScored: false,
      hasPrimarySelected: false,
      hasAutoSeeded: false,
      hasOverriddenAfterAutoSeed: false,
      hasPrimaryRank1Override: false,
      hasAnyOverride: false,
      hasImported: false
    };
    if (!existing) sessions.push(bucket);
    bucket.lastMs = Math.max(bucket.lastMs, ts);

    if (ev.type === 'aerial_located') {
      bucket.hasLocated = true;
      if (bucket.locatedMs === null) bucket.locatedMs = ts;
    }
    if (ev.type === 'aerial_confidence_scored') {
      bucket.hasScored = true;
    }
    if (ev.type === 'aerial_primary_selected') {
      bucket.hasPrimarySelected = true;
    }
    if (ev.type === 'aerial_auto_seeded') {
      bucket.hasAutoSeeded = true;
    }
    if (ev.type === 'aerial_typology_chosen') {
      const chosenBy = String(ev.details?.chosen_by || '');
      if (bucket.hasAutoSeeded && chosenBy === 'user') {
        bucket.hasOverriddenAfterAutoSeed = true;
      }
    }
    if (ev.type === 'aerial_outline_overridden') {
      bucket.hasAnyOverride = true;
      if (bucket.hasAutoSeeded) {
        bucket.hasOverriddenAfterAutoSeed = true;
      }
      const kind = String(ev.details?.override_kind || '');
      if (kind === 'make_primary' || kind === 'manual_trace') {
        bucket.hasPrimaryRank1Override = true;
      }
    }
    if (ev.type === 'aerial_imported' || ev.type === 'aerial_measure_seeded') {
      bucket.hasImported = true;
      bucket.importedMs = ts;
      if (ev.details?.overridden_after_auto_seed === true && bucket.hasAutoSeeded) {
        bucket.hasOverriddenAfterAutoSeed = true;
      }
      const rawElapsed = Number(ev.details?.elapsed_locate_to_import_ms);
      if (Number.isFinite(rawElapsed) && rawElapsed >= 0) {
        bucket.explicitElapsedMs = rawElapsed;
      }
    }
  }

  const thirtyDaysAgoMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const sessionVolume30d = sessions.filter((s) => s.lastMs >= thirtyDaysAgoMs).length;

  const primaryEvaluated = sessions.filter((s) => s.hasPrimarySelected);
  const primaryHits = primaryEvaluated.filter((s) => !s.hasPrimaryRank1Override);
  const primaryHitRatePct =
    primaryEvaluated.length > 0
      ? +((primaryHits.length / primaryEvaluated.length) * 100).toFixed(1)
      : null;

  const zeroOverrideBase = sessions.filter((s) => s.hasPrimarySelected || s.hasImported);
  const zeroOverrides = zeroOverrideBase.filter((s) => !s.hasAnyOverride);
  const zeroOverrideRatePct =
    zeroOverrideBase.length > 0
      ? +((zeroOverrides.length / zeroOverrideBase.length) * 100).toFixed(1)
      : null;

  const locatedSessions = sessions.filter((s) => s.hasLocated || s.hasPrimarySelected);
  const importedFromLocated = locatedSessions.filter((s) => s.hasImported);
  const importCompletionRatePct =
    locatedSessions.length > 0
      ? +((importedFromLocated.length / locatedSessions.length) * 100).toFixed(1)
      : null;

  const scoredBase = sessions.filter(
    (s) => s.hasScored || s.hasAutoSeeded || s.hasPrimarySelected
  );
  const autoSeededSessions = scoredBase.filter((s) => s.hasAutoSeeded);
  const autoSeededCount = autoSeededSessions.length;
  const autoSeedRatePct =
    scoredBase.length > 0
      ? +((autoSeededCount / scoredBase.length) * 100).toFixed(1)
      : null;

  const autoSeedOverriddenCount = autoSeededSessions.filter(
    (s) => s.hasOverriddenAfterAutoSeed
  ).length;
  const autoSeedOverriddenRatePct =
    autoSeededCount > 0
      ? +((autoSeedOverriddenCount / autoSeededCount) * 100).toFixed(1)
      : null;

  const locateToImportSecs = sessions
    .map((s) => {
      if (s.explicitElapsedMs !== null) {
        return s.explicitElapsedMs / 1000;
      }
      if (s.locatedMs !== null && s.importedMs !== null && s.importedMs >= s.locatedMs) {
        return (s.importedMs - s.locatedMs) / 1000;
      }
      return null;
    })
    .filter((sec): sec is number => sec !== null && Number.isFinite(sec) && sec <= 1800)
    .sort((a, b) => a - b);

  const medianLocateToImportSec =
    locateToImportSecs.length > 0
      ? +computePercentile(locateToImportSecs, 0.5).toFixed(1)
      : null;

  return {
    scopeLabel: region ? region.name : 'All NZ Regions',
    ...(region ? { regionId: region.id } : {}),
    sessionVolume30d,
    totalSessions: sessions.length,
    primaryHitRatePct,
    primaryEvaluatedCount: primaryEvaluated.length,
    zeroOverrideRatePct,
    importCompletionRatePct,
    locatedSessionsCount: locatedSessions.length,
    importedSessionsCount: importedFromLocated.length,
    autoSeedRatePct,
    autoSeededCount,
    autoSeedOverriddenRatePct,
    medianLocateToImportSec
  };
}

/**
 * Deterministically samples N diverse candidate sites from a region's cached LINZ outlines
 * for human Gold Label review and offline ranker validation.
 */
export function sampleGoldLabelSitesFromCache(params: {
  regionId: string;
  cacheRecords: RegionOutlineCacheRecord[];
  count: number;
  existingOutlineIds?: Set<string>;
}): Array<{
  siteCentroid: LatLng;
  pinPoint: LatLng;
  candidateOutlines: LinzOutlineFeature[];
  suggestedPrimaryId: string;
  suggestedFootprintClass: FootprintClass;
}> {
  const { cacheRecords, count, existingOutlineIds } = params;
  const eligibleMains = cacheRecords
    .filter((r) => r.areaM2 >= 65 && r.areaM2 <= 480)
    .filter((r) => !existingOutlineIds?.has(r.outlineId));

  const pool =
    eligibleMains.length > 0
      ? eligibleMains
      : cacheRecords.filter((r) => r.areaM2 >= 24 && !existingOutlineIds?.has(r.outlineId));

  if (pool.length === 0 || count <= 0) return [];

  // Spread sampling evenly across footprint classes (rect, L, T, complex)
  const buckets: Record<FootprintClass, RegionOutlineCacheRecord[]> = {
    rect: [],
    L: [],
    T: [],
    complex: []
  };
  pool.forEach((rec) => buckets[rec.footprintClass].push(rec));
  Object.values(buckets).forEach((arr) => arr.sort((a, b) => a.areaM2 - b.areaM2));

  const picked: RegionOutlineCacheRecord[] = [];
  const classes: FootprintClass[] = ['L', 'T', 'rect', 'complex'];
  let round = 0;
  while (picked.length < count && round < pool.length + 5) {
    let addedInRound = false;
    for (const cls of classes) {
      if (picked.length >= count) break;
      const list = buckets[cls];
      if (list.length > 0) {
        const strideIdx = Math.min(list.length - 1, Math.floor((round * 7) % list.length));
        const candidate = list.splice(strideIdx, 1)[0];
        if (candidate) {
          picked.push(candidate);
          addedInRound = true;
        }
      }
    }
    if (!addedInRound) break;
    round += 1;
  }

  return picked.map((mainRec) => {
    // Realistic small pin jitter (~2-4m from roof centroid) matching real geocodes
    const { mPerDegLat, mPerDegLng } = metersPerDegreeAtLat(mainRec.feature.centroid.lat);
    const pinPoint: LatLng = {
      lat: +(mainRec.feature.centroid.lat + 2.2 / mPerDegLat).toFixed(6),
      lng: +(mainRec.feature.centroid.lng + 1.8 / mPerDegLng).toFixed(6)
    };

    const nearby = cacheRecords
      .filter((other) => {
        const d = haversineDistanceM(pinPoint, other.feature.centroid);
        return d <= 75;
      })
      .map((r) => r.feature);

    const ensuredCandidates = nearby.some((c) => c.id === mainRec.feature.id)
      ? nearby
      : [mainRec.feature, ...nearby];

    return {
      siteCentroid: mainRec.feature.centroid,
      pinPoint,
      candidateOutlines: ensuredCandidates.slice(0, 12),
      suggestedPrimaryId: mainRec.outlineId,
      suggestedFootprintClass: mainRec.footprintClass
    };
  });
}

/**
 * Runs offline validation comparing baseline ranker vs profile-biased ranker on confirmed Gold Labels.
 */
export function validateRankerAgainstGoldLabels(params: {
  regionId: string;
  goldLabels: AerialGoldLabel[];
  profile: SuburbProfile | null;
}): RankerValidationReport {
  const { regionId, goldLabels, profile } = params;
  const scoped = goldLabels.filter((g) => g.regionId === regionId);

  const siteResults: RankerValidationSiteResult[] = scoped.map((gold) => {
    const baselineRanked = classifyOutlineCandidates(gold.candidateOutlines, gold.pinPoint, {
      maxCandidates: 5,
      activeProfile: null
    });
    const biasedRanked = classifyOutlineCandidates(gold.candidateOutlines, gold.pinPoint, {
      maxCandidates: 5,
      activeProfile: profile
    });

    const baselineTop1Id = baselineRanked[0]?.id ?? null;
    const biasedTop1Id = biasedRanked[0]?.id ?? null;

    return {
      goldId: gold.id,
      confirmedPrimaryId: gold.confirmedPrimaryOutlineId,
      baselineTop1Id,
      biasedTop1Id,
      baselineHit: baselineTop1Id === gold.confirmedPrimaryOutlineId,
      biasedHit: biasedTop1Id === gold.confirmedPrimaryOutlineId,
      candidateCount: gold.candidateOutlines.length
    };
  });

  const totalGoldSites = siteResults.length;
  const baselineHits = siteResults.filter((s) => s.baselineHit).length;
  const biasedHits = siteResults.filter((s) => s.biasedHit).length;
  const baselineHitRatePct =
    totalGoldSites > 0 ? +((baselineHits / totalGoldSites) * 100).toFixed(1) : 0;
  const biasedHitRatePct =
    totalGoldSites > 0 ? +((biasedHits / totalGoldSites) * 100).toFixed(1) : 0;

  return {
    regionId,
    totalGoldSites,
    baselineHits,
    biasedHits,
    baselineHitRatePct,
    biasedHitRatePct,
    deltaPct: +(biasedHitRatePct - baselineHitRatePct).toFixed(1),
    siteResults
  };
}
