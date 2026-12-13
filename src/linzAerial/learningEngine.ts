import type { ProjectEventRow } from '../types/database';
import type { TriagePoint2D } from '../planTriage/types';
import type {
  AerialConfidenceAssessment,
  AerialConfidenceSignals,
  AerialConfidenceTier,
  AerialGoldLabel,
  AerialHypothesisAuditSummary,
  AerialLearningMetricsSummary,
  DistributionBucket,
  FootprintClass,
  FootprintClassificationDetail,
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
  computeSignedAreaM2,
  convertLatLngRingsToNormalizedMetres,
  haversineDistanceM,
  metersPerDegreeAtLat,
  normalizeMetreWinding,
  simplifyNearColinearMetreRing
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

function simplifyPolygonForClassification(
  outer: TriagePoint2D[],
  colinearTolM = 0.28,
  minEdgeLenM = 0.45
): TriagePoint2D[] {
  let pts = normalizeMetreWinding(simplifyNearColinearMetreRing(outer, colinearTolM), true);
  let changed = true;
  let guard = 0;
  while (changed && pts.length > 4 && guard++ < pts.length * 2) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      if (pts.length <= 4) break;
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if (Math.hypot(b.x - a.x, b.y - a.y) < minEdgeLenM) {
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const nextIdx = (i + 1) % pts.length;
        if (nextIdx === 0) {
          pts = [mid, ...pts.slice(1, -1)];
        } else {
          pts = [...pts.slice(0, i), mid, ...pts.slice(i + 2)];
        }
        changed = true;
        break;
      }
    }
  }
  return normalizeMetreWinding(simplifyNearColinearMetreRing(pts, colinearTolM), true);
}

function computeConvexHull2D(pts: TriagePoint2D[]): TriagePoint2D[] {
  if (pts.length <= 3) return pts;
  const sorted = [...pts].sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
  const cross = (o: TriagePoint2D, a: TriagePoint2D, b: TriagePoint2D) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: TriagePoint2D[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: TriagePoint2D[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

function computeMinAreaOBB(pts: TriagePoint2D[]): { obbArea: number; width: number; height: number } {
  const hull = computeConvexHull2D(pts);
  if (hull.length < 3) return { obbArea: 1, width: 1, height: 1 };
  let minArea = Infinity;
  let bestW = 1;
  let bestH = 1;

  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const ux = dx / len;
    const uy = dy / len;
    const vx = -uy;
    const vy = ux;

    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const p of hull) {
      const pu = p.x * ux + p.y * uy;
      const pv = p.x * vx + p.y * vy;
      if (pu < minU) minU = pu;
      if (pu > maxU) maxU = pu;
      if (pv < minV) minV = pv;
      if (pv > maxV) maxV = pv;
    }
    const w = maxU - minU;
    const h = maxV - minV;
    const area = w * h;
    if (area < minArea) {
      minArea = area;
      bestW = Math.max(w, h);
      bestH = Math.min(w, h);
    }
  }
  return {
    obbArea: Number.isFinite(minArea) ? Math.max(1, minArea) : 1,
    width: bestW,
    height: bestH
  };
}

function findSignificantReflexVertices(pts: TriagePoint2D[]): number[] {
  const n = pts.length;
  if (n < 5) return [];
  const indices: number[] = [];

  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    if (len1 < 1.0 || len2 < 1.0) continue;

    const cross = v1x * v2y - v1y * v2x;
    const sinTurn = cross / (len1 * len2);
    if (sinTurn >= -0.26) continue; // Ignore near-colinear wall wobbles (< ~15 deg)

    const chordLen = Math.hypot(next.x - prev.x, next.y - prev.y);
    const perpExcursion = chordLen > 0.1 ? Math.abs(cross) / chordLen : 0;
    if (perpExcursion < 0.75) continue; // Ignore shallow wall indentations / small bays

    indices.push(i);
  }

  return indices;
}

function isStrictTShapeStemAndBar(pts: TriagePoint2D[], reflexIndices: number[]): boolean {
  const n = pts.length;
  if (reflexIndices.length !== 2 || n < 7 || n > 12) return false;

  const [rA, rB] = reflexIndices;
  const forwardSteps = (rB - rA + n) % n;
  const backwardSteps = (rA - rB + n) % n;

  // Pick ordered pair (a, b) spanning the projecting stem (2..4 convex vertices between reflex corners)
  let aIdx: number;
  let bIdx: number;
  if (forwardSteps >= 2 && forwardSteps <= 4) {
    aIdx = rA;
    bIdx = rB;
  } else if (backwardSteps >= 2 && backwardSteps <= 4) {
    aIdx = rB;
    bIdx = rA;
  } else {
    // Adjacent reflex vertices (forwardSteps === 1 or backwardSteps === 1) indicate U-notch / pocket, not T
    return false;
  }

  const prevA = pts[(aIdx - 1 + n) % n];
  const aPt = pts[aIdx];
  const nextA = pts[(aIdx + 1) % n];

  const prevB = pts[(bIdx - 1 + n) % n];
  const bPt = pts[bIdx];
  const nextB = pts[(bIdx + 1) % n];

  const unit = (from: TriagePoint2D, to: TriagePoint2D) => {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy);
    return { ux: len > 1e-6 ? dx / len : 0, uy: len > 1e-6 ? dy / len : 0, len };
  };

  const barFlankA = unit(prevA, aPt);
  const stemWallA = unit(aPt, nextA);
  const stemWallB = unit(prevB, bPt);
  const barFlankB = unit(bPt, nextB);

  if (barFlankA.len < 1.8 || barFlankB.len < 1.8) return false;
  if (stemWallA.len < 2.0 || stemWallB.len < 2.0) return false;

  const stemWidth = Math.hypot(bPt.x - aPt.x, bPt.y - aPt.y);
  if (stemWidth < 1.8) return false;

  const barAlignment = barFlankA.ux * barFlankB.ux + barFlankA.uy * barFlankB.uy;
  const stemAntiparallel = stemWallA.ux * stemWallB.ux + stemWallA.uy * stemWallB.uy;
  const stemPerpToBar = Math.abs(barFlankA.ux * stemWallA.ux + barFlankA.uy * stemWallA.uy);

  return barAlignment >= 0.7 && stemAntiparallel <= -0.7 && stemPerpToBar <= 0.45;
}

/**
 * Deterministically classifies a LINZ footprint polygon into rect | L | T | complex
 * using simplification, oriented bounding box rectangularity, convex hull solidity,
 * and structural reflex wing analysis.
 */
export function classifyFootprintShapeDetailed(
  ringsLatLng: LatLng[][]
): FootprintClassificationDetail {
  if (!ringsLatLng || ringsLatLng.length === 0 || ringsLatLng[0].length < 3) {
    return {
      footprintClass: 'rect',
      isStrongClass: false,
      significantReflexCount: 0,
      rectangularity: 1,
      solidity: 1,
      cleanVertexCount: 0,
      reason: 'degenerate fallback rect'
    };
  }
  try {
    const converted = convertLatLngRingsToNormalizedMetres(ringsLatLng);
    const holeAreaM2 = converted.rings
      .slice(1)
      .reduce((acc, ring) => acc + Math.abs(computeSignedAreaM2(ring)), 0);
    if (converted.rings.length > 1 && holeAreaM2 >= 3) {
      return {
        footprintClass: 'complex',
        isStrongClass: true,
        significantReflexCount: 0,
        rectangularity: 0.7,
        solidity: 0.75,
        cleanVertexCount: converted.rings[0].length,
        reason: 'courtyard void'
      };
    }

    const clean = simplifyPolygonForClassification(converted.rings[0], 0.28, 0.45);
    const polyArea = Math.max(1, Math.abs(computeSignedAreaM2(clean)));
    const hull = computeConvexHull2D(clean);
    const hullArea = Math.max(polyArea, Math.abs(computeSignedAreaM2(hull)));
    const { obbArea } = computeMinAreaOBB(clean);

    const rectangularity = +Math.min(1, polyArea / obbArea).toFixed(3);
    const solidity = +Math.min(1, polyArea / hullArea).toFixed(3);
    const sigReflex = findSignificantReflexVertices(clean);
    const n = clean.length;

    // 1. No meaningful reflex notch -> rectangular (strong if high rectangularity & simple ortho/quad)
    if (sigReflex.length === 0) {
      if (rectangularity >= 0.78 && solidity >= 0.88) {
        const strong = rectangularity >= 0.85 && solidity >= 0.92 && n <= 6;
        return {
          footprintClass: 'rect',
          isStrongClass: strong,
          significantReflexCount: 0,
          rectangularity,
          solidity,
          cleanVertexCount: n,
          reason: strong ? 'clean rectangular' : 'irregular quad/rect'
        };
      }
      return {
        footprintClass: 'complex',
        isStrongClass: false,
        significantReflexCount: 0,
        rectangularity,
        solidity,
        cleanVertexCount: n,
        reason: 'low rectangularity polygon'
      };
    }

    // 2. Shallow facade bays / tiny corner cut-ins on an otherwise rectangular slab -> prefer rect
    if (rectangularity >= 0.89 && solidity >= 0.93 && sigReflex.length <= 2) {
      const strong = rectangularity >= 0.92 && solidity >= 0.95 && sigReflex.length <= 1;
      return {
        footprintClass: 'rect',
        isStrongClass: strong,
        significantReflexCount: sigReflex.length,
        rectangularity,
        solidity,
        cleanVertexCount: n,
        reason: strong ? 'rect with minor facade step' : 'rect with shallow notch'
      };
    }

    // 3. Single clear reflex notch -> L-shape
    if (sigReflex.length === 1 && n >= 5 && n <= 10 && rectangularity >= 0.4 && rectangularity <= 0.9) {
      const rIdx = sigReflex[0];
      const prev = clean[(rIdx - 1 + n) % n];
      const curr = clean[rIdx];
      const next = clean[(rIdx + 1) % n];
      const minArm = Math.min(
        Math.hypot(curr.x - prev.x, curr.y - prev.y),
        Math.hypot(next.x - curr.x, next.y - curr.y)
      );
      const strong = solidity <= 0.91 && rectangularity <= 0.88 && minArm >= 2.0 && n <= 8;
      return {
        footprintClass: 'L',
        isStrongClass: strong,
        significantReflexCount: 1,
        rectangularity,
        solidity,
        cleanVertexCount: n,
        reason: strong ? 'clean L-shape' : 'shallow/ambiguous L-shape'
      };
    }

    // 4. Two significant reflex corners -> strict stem+bar T, or chamfered L-elbow, else complex
    if (sigReflex.length === 2) {
      if (isStrictTShapeStemAndBar(clean, sigReflex)) {
        return {
          footprintClass: 'T',
          isStrongClass: true,
          significantReflexCount: 2,
          rectangularity,
          solidity,
          cleanVertexCount: n,
          reason: 'strict stem+bar T'
        };
      }
      const [r1, r2] = sigReflex;
      const stepDist = Math.min((r2 - r1 + n) % n, (r1 - r2 + n) % n);
      const elbowDistM = Math.hypot(clean[r2].x - clean[r1].x, clean[r2].y - clean[r1].y);
      if (stepDist === 1 && elbowDistM <= 1.8 && n <= 8 && rectangularity >= 0.5 && solidity >= 0.72) {
        return {
          footprintClass: 'L',
          isStrongClass: false,
          significantReflexCount: 2,
          rectangularity,
          solidity,
          cleanVertexCount: n,
          reason: 'chamfered L-elbow'
        };
      }
    }

    return {
      footprintClass: 'complex',
      isStrongClass: false,
      significantReflexCount: sigReflex.length,
      rectangularity,
      solidity,
      cleanVertexCount: n,
      reason: sigReflex.length >= 3 ? 'multi-wing complex' : 'irregular non-T complex'
    };
  } catch {
    return {
      footprintClass: 'rect',
      isStrongClass: false,
      significantReflexCount: 0,
      rectangularity: 1,
      solidity: 1,
      cleanVertexCount: 0,
      reason: 'fallback rect'
    };
  }
}

export function classifyFootprintShape(ringsLatLng: LatLng[][]): FootprintClass {
  return classifyFootprintShapeDetailed(ringsLatLng).footprintClass;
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
 * Enforces suburban common-stock preferences:
 * - rect: hipped & gable beat mono (unless region links mono explicitly) and always beat t_shape
 * - L: l_shape_hip & l_shape_gable beat t_shape
 * - T: t_shape preferred, with simple hip/L fallbacks
 * - complex: simplest common templates ahead of ornate T-villa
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
    const seed = template.seedTypology;

    let score = 0;

    if (footprintClass === 'rect') {
      if (seed === 'hipped') score += 124;
      else if (seed === 'gable') score += 122;
      else if (seed === 'mono') score += 96;
      else if (seed === 'l_shape_hip' || seed === 'l_shape_gable') score += 20;
      else if (seed === 't_shape') score -= 60;
      else if (classMatch) score += 80;
    } else if (footprintClass === 'L') {
      if (seed === 'l_shape_hip') score += 124;
      else if (seed === 'l_shape_gable') score += 122;
      else if (classMatch) score += 105;
      else if (seed === 'hipped') score += 45;
      else if (seed === 'gable') score += 40;
      else if (seed === 't_shape') score -= 30;
    } else if (footprintClass === 'T') {
      if (seed === 't_shape' || classMatch) score += 115;
      else if (seed === 'l_shape_hip' || seed === 'l_shape_gable') score += 52;
      else if (seed === 'hipped' || seed === 'gable') score += 35;
    } else {
      // complex: prefer simplest common suburban stock over ornate T-villa
      if (seed === 'hipped') score += 82;
      else if (seed === 'gable') score += 76;
      else if (seed === 'l_shape_hip') score += 70;
      else if (seed === 'l_shape_gable') score += 64;
      else if (seed === 't_shape') score -= 35;
      else if (classMatch) score += 60;
    }

    if (isRegionPreferred && prefOrder !== null) {
      // Keep T-villa from overriding rect footprints even if region-linked
      const regionBonus =
        footprintClass === 'rect' && seed === 't_shape'
          ? 0
          : Math.max(15, 65 - prefOrder * 10);
      score += regionBonus;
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
  suggestions: SuggestedTypologyOption[],
  footprintClass?: FootprintClass
): { typology: AerialTypologyTemplate; pitchDeg: number } | null {
  if (footprintClass === 'complex') {
    return {
      typology: 'envelope_only',
      pitchDeg: 22.5
    };
  }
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

const COMMON_AUTO_SEED_TYPOLOGIES = new Set<AerialTypologyTemplate>([
  'hipped',
  'gable',
  'l_shape_hip',
  'l_shape_gable',
  'mono'
]);

/**
 * Deterministic, calibrated confidence model (0–100 -> high / medium / low).
 * High is reserved for clear, boring, high-agreement suburban footprints (rect or strong L)
 * paired with common suburban typologies. T, complex, ambiguous shape, or T-villa typologies
 * are always capped at Medium and require lightweight confirmation.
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
      classConfidenceStrong: false,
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

  const classDetail = classifyFootprintShapeDetailed(primary.ringsLatLng);
  const footprintClass = classDetail.footprintClass;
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

  const defaultSeed = getSuggestedTypologyDefaultForSeed(suggested, footprintClass);
  const recommendedTypology = defaultSeed?.typology ?? null;
  const recommendedPitchDeg = defaultSeed?.pitchDeg ?? null;
  const recommendedSplitWing = shouldRecommendSplitWing(footprintClass, recommendedTypology);

  const disqualifiers: string[] = [];
  const positiveReasons: string[] = [];

  // 1. Primary rank gap (0..30 pts)
  let rankGapPts = 0;
  const runnerUp = candidates.find((c) => c.id !== primary.id) ?? null;
  const rankGap = runnerUp ? primary.rankScore - runnerUp.rankScore : 100;
  const hasClearRankLead = !runnerUp
    ? primary.areaM2 >= 40
    : rankGap >= 25 && !(runnerUp.areaM2 >= 60 && rankGap < 12);

  if (!runnerUp) {
    rankGapPts = primary.areaM2 >= 40 ? 26 : 10;
    if (primary.areaM2 >= 40) positiveReasons.push('single clear building');
  } else if (rankGap >= 70) {
    rankGapPts = 30;
    positiveReasons.push('clear rank lead');
  } else if (rankGap >= 35) {
    rankGapPts = 24;
    positiveReasons.push('clear rank lead');
  } else if (rankGap >= 16) {
    rankGapPts = 14;
    disqualifiers.push('narrow rank lead');
  } else {
    rankGapPts = 4;
    disqualifiers.push(runnerUp.areaM2 >= 55 ? 'multi-equal candidates' : 'narrow rank lead');
  }

  // 2. Area vs region main band (0..25 pts)
  let regionBandPts = 0;
  const lockedBand = resolvedPrior?.profile.lockedMainAreaBand;
  const pArea = resolvedPrior?.profile.mainRoofArea;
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

  const inMainBand = primary.areaM2 >= bandMin && primary.areaM2 <= bandMax;

  if (primary.areaM2 < 40) {
    regionBandPts = 0;
    disqualifiers.push('small outline (< 40 m²)');
  } else if (inMainBand) {
    regionBandPts = 25;
    positiveReasons.push('main band match');
  } else if (primary.areaM2 >= bandMin * 0.85 && primary.areaM2 <= bandMax * 1.15) {
    regionBandPts = 14;
    disqualifiers.push('borderline area band');
  } else if (primary.areaM2 > 540) {
    regionBandPts = 2;
    disqualifiers.push('oversized slab');
  } else {
    regionBandPts = 6;
    disqualifiers.push('outside main area band');
  }

  // 3. Footprint class & structural clarity (0..20 pts)
  let footprintClassPts = 0;
  if (footprintClass === 'rect') {
    if (classDetail.isStrongClass) {
      footprintClassPts = 20;
      positiveReasons.push('rectangular');
    } else {
      footprintClassPts = 12;
      disqualifiers.push(classDetail.reason);
    }
  } else if (footprintClass === 'L') {
    if (classDetail.isStrongClass) {
      footprintClassPts = 16;
      positiveReasons.push('clean L-shape');
    } else {
      footprintClassPts = 10;
      disqualifiers.push(classDetail.reason);
    }
  } else if (footprintClass === 'T') {
    footprintClassPts = 8;
    disqualifiers.push('T-shape needs confirmation');
  } else {
    footprintClassPts = 4;
    disqualifiers.push('complex footprint');
  }

  // 4. Region priors matched (0..10 pts)
  const regionPriorPts = resolvedPrior ? 10 : 4;
  if (resolvedPrior) {
    positiveReasons.push(`${resolvedPrior.region.name} prior`);
  }

  // 5. Common suburban typology sanity check (0..5 pts — non-circular, never boosts T/complex to High)
  const isCommonAutoTypology = Boolean(
    recommendedTypology && COMMON_AUTO_SEED_TYPOLOGIES.has(recommendedTypology)
  );
  let typologyAgreementPts = 0;
  if (isCommonAutoTypology && (footprintClass === 'rect' || footprintClass === 'L')) {
    typologyAgreementPts = 5;
  } else if (!isCommonAutoTypology && recommendedTypology) {
    disqualifiers.push(`${recommendedTypology} requires review`);
  }

  // 6. Outline quality (0..10 pts)
  let outlineQualityPts = 10;
  if (primary.areaM2 < 45) {
    outlineQualityPts -= 8;
    if (!disqualifiers.includes('small outline (< 40 m²)')) {
      disqualifiers.push('small main (< 45 m²)');
    }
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

  // Hard Low floor
  const forceLow =
    primary.areaM2 < 40 ||
    (runnerUp !== null && runnerUp.areaM2 >= 60 && rankGap < 10);

  // Calibrated High requirements: EVERY condition must hold
  const eligibleForHigh =
    !forceLow &&
    hasClearRankLead &&
    inMainBand &&
    primary.areaM2 >= 45 &&
    primary.distanceFromPinM <= 32 &&
    (footprintClass === 'rect' || footprintClass === 'L') &&
    classDetail.isStrongClass &&
    isCommonAutoTypology;

  if (forceLow) {
    rawScore = Math.min(rawScore, 41);
  } else if (!eligibleForHigh) {
    rawScore = Math.min(rawScore, 68);
  }

  const score = Math.max(0, Math.min(100, Math.round(rawScore)));
  const tier: AerialConfidenceTier =
    eligibleForHigh && score >= 76 ? 'high' : score >= 44 ? 'medium' : 'low';

  let reasonParts: string[];
  if (tier === 'high') {
    const ordered: string[] = [];
    if (positiveReasons.includes('main band match')) ordered.push('main band match');
    const shapeLabel = positiveReasons.find(
      (r) => r === 'rectangular' || r === 'clean L-shape'
    );
    if (shapeLabel) ordered.push(shapeLabel);
    if (resolvedPrior) ordered.push(`${resolvedPrior.region.name} prior`);
    else if (positiveReasons.includes('clear rank lead')) ordered.push('clear rank lead');
    else if (positiveReasons.includes('single clear building')) ordered.push('single clear building');
    reasonParts = ordered.slice(0, 3);
  } else if (tier === 'medium') {
    reasonParts = disqualifiers.slice(0, 2);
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
    classConfidenceStrong: classDetail.isStrongClass,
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

function buildDistributionBuckets(
  counts: Map<string, number>,
  orderedKeys: Array<{ key: string; label: string }>,
  total: number
): DistributionBucket[] {
  const denom = Math.max(1, total);
  const buckets: DistributionBucket[] = orderedKeys.map(({ key, label }) => {
    const count = counts.get(key) ?? 0;
    return {
      key,
      label,
      count,
      pct: total > 0 ? +((count / denom) * 100).toFixed(1) : 0
    };
  });
  for (const [key, count] of counts.entries()) {
    if (!orderedKeys.some((o) => o.key === key)) {
      buckets.push({
        key,
        label: key,
        count,
        pct: total > 0 ? +((count / denom) * 100).toFixed(1) : 0
      });
    }
  }
  return buckets;
}

/**
 * Acceptance audit instrumentation across cached LINZ outlines and live aerial_* sessions:
 * footprint class mix, auto-selected typology mix, confidence tier mix, primary role mix,
 * High + typology-changed rate, and primary override rate.
 */
export function computeAerialHypothesisAudit(params: {
  events: ProjectEventRow[];
  outlineCacheByRegion?: Record<string, RegionOutlineCacheRecord[]>;
  regionId?: string | null;
}): AerialHypothesisAuditSummary {
  const { events, outlineCacheByRegion = {}, regionId } = params;

  // 1. Re-evaluate cached LINZ outlines using the current classifier so stale localStorage reflects fixes
  const cachedRecords = regionId
    ? outlineCacheByRegion[regionId] ?? []
    : Object.values(outlineCacheByRegion).flat();

  const mainCached = cachedRecords.filter((r) => r.areaM2 >= 55 && r.areaM2 <= 560);
  const cacheMixSource = mainCached.length > 0 ? mainCached : cachedRecords;
  const cacheClassCounts = new Map<string, number>();

  for (const rec of cacheMixSource) {
    const cls =
      rec.feature?.ringsLatLng?.length > 0
        ? classifyFootprintShape(rec.feature.ringsLatLng)
        : rec.footprintClass;
    cacheClassCounts.set(cls, (cacheClassCounts.get(cls) ?? 0) + 1);
  }

  const cachePrimarySizedPct =
    cachedRecords.length > 0
      ? +((mainCached.length / cachedRecords.length) * 100).toFixed(1)
      : null;

  // 2. Group live aerial_* events into 30-min sessions
  const aerialEvents = events
    .filter((ev) => String(ev.type || '').startsWith('aerial_'))
    .filter((ev) => (!regionId ? true : ev.details?.region_id === regionId))
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));

  interface AuditSession {
    projectId: string;
    lastMs: number;
    footprintClass: FootprintClass | null;
    confidenceTier: AerialConfidenceTier | null;
    autoTypology: string | null;
    finalTypology: string | null;
    typologyChangedFromAuto: boolean;
    primaryRole: 'main' | 'secondary' | null;
    hasPrimaryEvaluated: boolean;
    hasPrimaryOverride: boolean;
    hasVisualEvaluated: boolean;
    hasVisualSkipped: boolean;
    hasVisualVetoedHigh: boolean;
    hasVisualTypologySwitched: boolean;
  }

  const sessions: AuditSession[] = [];
  const SESSION_GAP_MS = 30 * 60 * 1000;

  for (const ev of aerialEvents) {
    const ts = Date.parse(ev.created_at) || Date.now();
    const existing = [...sessions]
      .reverse()
      .find((s) => s.projectId === ev.project_id && ts - s.lastMs <= SESSION_GAP_MS);

    const bucket: AuditSession = existing ?? {
      projectId: ev.project_id,
      lastMs: ts,
      footprintClass: null,
      confidenceTier: null,
      autoTypology: null,
      finalTypology: null,
      typologyChangedFromAuto: false,
      primaryRole: null,
      hasPrimaryEvaluated: false,
      hasPrimaryOverride: false,
      hasVisualEvaluated: false,
      hasVisualSkipped: false,
      hasVisualVetoedHigh: false,
      hasVisualTypologySwitched: false
    };
    if (!existing) sessions.push(bucket);
    bucket.lastMs = ts;

    const details = (ev.details || {}) as Record<string, unknown>;
    const evClass = details.footprint_class as FootprintClass | undefined;
    if (evClass === 'rect' || evClass === 'L' || evClass === 'T' || evClass === 'complex') {
      bucket.footprintClass = evClass;
    }

    const evTier = details.confidence_tier as AerialConfidenceTier | undefined;
    if (evTier === 'high' || evTier === 'medium' || evTier === 'low') {
      bucket.confidenceTier = evTier;
    }

    if (ev.type === 'aerial_primary_selected') {
      bucket.hasPrimaryEvaluated = true;
      const areaM2 = Number(details.footprint_m2);
      const rawRole = String(details.primary_structural_role || details.primary_role || '');
      if (rawRole === 'secondary' || rawRole === 'secondary_garage' || rawRole === 'outbuilding') {
        bucket.primaryRole = 'secondary';
      } else if (Number.isFinite(areaM2) && areaM2 > 0) {
        bucket.primaryRole = areaM2 >= 55 ? 'main' : 'secondary';
      } else {
        bucket.primaryRole = 'main';
      }
    }

    if (ev.type === 'aerial_auto_seeded') {
      bucket.confidenceTier = 'high';
      if (typeof details.typology === 'string') {
        bucket.autoTypology = details.typology;
      }
    }

    if (ev.type === 'aerial_typology_chosen') {
      const chosenBy = String(details.chosen_by || '');
      const typ = typeof details.typology === 'string' ? details.typology : null;
      if (typeof details.typology_auto === 'string' && !bucket.autoTypology) {
        bucket.autoTypology = details.typology_auto;
      }
      if (chosenBy === 'auto' && typ) {
        bucket.autoTypology = typ;
      } else if (chosenBy === 'user' && typ) {
        bucket.finalTypology = typ;
        if (
          details.typology_changed_from_auto === true ||
          (bucket.autoTypology && typ !== bucket.autoTypology)
        ) {
          bucket.typologyChangedFromAuto = true;
        }
      }
    }

    if (ev.type === 'aerial_outline_overridden') {
      const kind = String(details.override_kind || '');
      if (kind === 'make_primary' || kind === 'manual_trace') {
        bucket.hasPrimaryOverride = true;
      }
    }

    if (ev.type === 'aerial_imported' || ev.type === 'aerial_measure_seeded') {
      if (typeof details.typology_auto === 'string' && !bucket.autoTypology) {
        bucket.autoTypology = details.typology_auto;
      }
      if (typeof details.typology === 'string') {
        bucket.finalTypology = details.typology;
      }
      if (
        details.typology_changed_from_auto === true ||
        (bucket.autoTypology && bucket.finalTypology && bucket.finalTypology !== bucket.autoTypology)
      ) {
        bucket.typologyChangedFromAuto = true;
      }
    }

    if (
      ev.type === 'aerial_visual_verified' ||
      typeof details.visual_overall === 'number' ||
      typeof details.visual_skipped === 'string'
    ) {
      if (typeof details.visual_skipped === 'string' && details.visual_skipped) {
        if (!bucket.hasVisualEvaluated) {
          bucket.hasVisualSkipped = true;
        }
      } else if (typeof details.visual_overall === 'number') {
        bucket.hasVisualEvaluated = true;
        bucket.hasVisualSkipped = false;
        if (details.visual_veto_high === true) {
          bucket.hasVisualVetoedHigh = true;
        }
        if (details.visual_typology_switched === true) {
          bucket.hasVisualTypologySwitched = true;
        }
      }
    }
  }

  const liveClassCounts = new Map<string, number>();
  const autoTypologyCounts = new Map<string, number>();
  const tierCounts = new Map<string, number>();
  const roleCounts = new Map<string, number>();

  let liveClassTotal = 0;
  let autoTypTotal = 0;
  let tierTotal = 0;
  let roleTotal = 0;
  let highConfidenceSessionsCount = 0;
  let highTypologyChangedCount = 0;
  let primaryEvaluatedCount = 0;
  let primaryOverriddenCount = 0;
  let visualEvaluatedCount = 0;
  let visualSkippedCount = 0;
  let visualVetoedHighCount = 0;
  let visualTypologySwitchedCount = 0;

  for (const s of sessions) {
    if (s.footprintClass) {
      liveClassTotal += 1;
      liveClassCounts.set(s.footprintClass, (liveClassCounts.get(s.footprintClass) ?? 0) + 1);
    }
    const typKey = s.autoTypology || s.finalTypology;
    if (typKey) {
      autoTypTotal += 1;
      autoTypologyCounts.set(typKey, (autoTypologyCounts.get(typKey) ?? 0) + 1);
    }
    if (s.confidenceTier) {
      tierTotal += 1;
      tierCounts.set(s.confidenceTier, (tierCounts.get(s.confidenceTier) ?? 0) + 1);
    }
    if (s.primaryRole) {
      roleTotal += 1;
      roleCounts.set(s.primaryRole, (roleCounts.get(s.primaryRole) ?? 0) + 1);
    }
    if (s.confidenceTier === 'high') {
      highConfidenceSessionsCount += 1;
      if (s.typologyChangedFromAuto) {
        highTypologyChangedCount += 1;
      }
    }
    if (s.hasPrimaryEvaluated) {
      primaryEvaluatedCount += 1;
      if (s.hasPrimaryOverride) {
        primaryOverriddenCount += 1;
      }
    }
    if (s.hasVisualEvaluated) {
      visualEvaluatedCount += 1;
      if (s.hasVisualVetoedHigh) visualVetoedHighCount += 1;
      if (s.hasVisualTypologySwitched) visualTypologySwitchedCount += 1;
    } else if (s.hasVisualSkipped) {
      visualSkippedCount += 1;
    }
  }

  const classOrder = [
    { key: 'rect', label: 'Rect' },
    { key: 'L', label: 'L-Shape' },
    { key: 'T', label: 'T-Shape' },
    { key: 'complex', label: 'Complex' }
  ];

  const typologyOrder = [
    { key: 'hipped', label: 'Full Hip' },
    { key: 'gable', label: 'Simple Gable' },
    { key: 'l_shape_hip', label: 'L-Hip' },
    { key: 'l_shape_gable', label: 'L-Gable' },
    { key: 'mono', label: 'Mono-Pitch' },
    { key: 't_shape', label: 'T-Villa' },
    { key: 'envelope_only', label: 'Envelope Only' }
  ];

  const tierOrder = [
    { key: 'high', label: 'High' },
    { key: 'medium', label: 'Medium' },
    { key: 'low', label: 'Low' }
  ];

  const roleOrder = [
    { key: 'main', label: 'Main Roof (≥55m²)' },
    { key: 'secondary', label: 'Secondary (<55m²)' }
  ];

  return {
    cacheTotalOutlines: cachedRecords.length,
    cacheMainOutlines: mainCached.length,
    cacheClassMix: buildDistributionBuckets(cacheClassCounts, classOrder, cacheMixSource.length),
    cachePrimarySizedPct,
    liveSessionCount: sessions.length,
    liveClassMix: buildDistributionBuckets(liveClassCounts, classOrder, liveClassTotal),
    autoTypologyMix: buildDistributionBuckets(autoTypologyCounts, typologyOrder, autoTypTotal),
    confidenceTierMix: buildDistributionBuckets(tierCounts, tierOrder, tierTotal),
    primaryRoleMix: buildDistributionBuckets(roleCounts, roleOrder, roleTotal),
    highConfidenceSessionsCount,
    highTypologyChangedCount,
    highTypologyChangedRatePct:
      highConfidenceSessionsCount > 0
        ? +((highTypologyChangedCount / highConfidenceSessionsCount) * 100).toFixed(1)
        : null,
    primaryEvaluatedCount,
    primaryOverriddenCount,
    primaryOverrideRatePct:
      primaryEvaluatedCount > 0
        ? +((primaryOverriddenCount / primaryEvaluatedCount) * 100).toFixed(1)
        : null,
    visualEvaluatedCount,
    visualSkippedCount,
    visualVetoedHighCount,
    visualVetoedHighRatePct:
      visualEvaluatedCount > 0
        ? +((visualVetoedHighCount / visualEvaluatedCount) * 100).toFixed(1)
        : null,
    visualTypologySwitchedCount,
    visualTypologySwitchedRatePct:
      visualEvaluatedCount > 0
        ? +((visualTypologySwitchedCount / visualEvaluatedCount) * 100).toFixed(1)
        : null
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
