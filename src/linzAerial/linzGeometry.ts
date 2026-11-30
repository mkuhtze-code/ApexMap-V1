import type {
  EnvelopeIntent,
  EnvelopeIntentBody,
  TriageEdgeType,
  TriagePoint2D
} from '../planTriage/types';
import type {
  AerialTypologyTemplate,
  AerialVsPlanComparison,
  BuildAerialEnvelopeOptions,
  ClassifiedOutlineCandidate,
  LatLng,
  LinzOutlineFeature
} from './types';

export const WEBMERCATOR_TILE_SIZE = 256;
const EARTH_RADIUS_M = 6371008.8;
const MAX_MERCATOR_LAT = 85.05112878;

export function clampLat(lat: number): number {
  return Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
}

export function latLngToWorldPx(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const scale = WEBMERCATOR_TILE_SIZE * Math.pow(2, zoom);
  const clamped = clampLat(lat);
  const sinLat = Math.sin((clamped * Math.PI) / 180);
  const x = ((lng + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

export function worldPxToLatLng(px: number, py: number, zoom: number): LatLng {
  const scale = WEBMERCATOR_TILE_SIZE * Math.pow(2, zoom);
  const lng = (px / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * py) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lat, lng };
}

export function latLngToTileXY(
  lat: number,
  lng: number,
  zoom: number
): { x: number; y: number } {
  const world = latLngToWorldPx(lat, lng, zoom);
  return {
    x: Math.floor(world.x / WEBMERCATOR_TILE_SIZE),
    y: Math.floor(world.y / WEBMERCATOR_TILE_SIZE)
  };
}

export function metersPerPixelAtLat(lat: number, zoom: number): number {
  return (156543.03392 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom);
}

export function haversineDistanceM(a: LatLng, b: LatLng): number {
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Tangent-plane WGS84 -> local metres conversion.
 * Matches ApexMap SVG canvas Y-down orientation:
 * +X = East, +Y = South (-lat), so North stays UP on canvas.
 */
export function metersPerDegreeAtLat(lat: number): { mPerDegLat: number; mPerDegLng: number } {
  const latRad = (lat * Math.PI) / 180;
  const mPerDegLat =
    111132.92 - 559.82 * Math.cos(2 * latRad) + 1.175 * Math.cos(4 * latRad);
  const mPerDegLng = 111412.84 * Math.cos(latRad) - 93.5 * Math.cos(3 * latRad);
  return { mPerDegLat, mPerDegLng };
}

export function projectLatLngToMetres(pt: LatLng, origin: LatLng): TriagePoint2D {
  const { mPerDegLat, mPerDegLng } = metersPerDegreeAtLat(origin.lat);
  return {
    x: (pt.lng - origin.lng) * mPerDegLng,
    y: (origin.lat - pt.lat) * mPerDegLat
  };
}

export function stripClosedDuplicateVertex<T extends { x?: number; y?: number; lat?: number; lng?: number }>(
  ring: T[],
  eps = 1e-6
): T[] {
  if (ring.length <= 2) return ring;
  const first = ring[0];
  const last = ring[ring.length - 1];
  const dx =
    first.x !== undefined && last.x !== undefined
      ? Math.abs(first.x - last.x)
      : Math.abs((first.lng ?? 0) - (last.lng ?? 0));
  const dy =
    first.y !== undefined && last.y !== undefined
      ? Math.abs(first.y - last.y)
      : Math.abs((first.lat ?? 0) - (last.lat ?? 0));
  if (dx <= eps && dy <= eps) {
    return ring.slice(0, -1);
  }
  return ring;
}

export function computeSignedAreaM2(pts: TriagePoint2D[]): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

export function computePolygonAreaM2FromRings(rings: TriagePoint2D[][]): number {
  if (rings.length === 0) return 0;
  const outer = Math.abs(computeSignedAreaM2(rings[0]));
  const holes = rings
    .slice(1)
    .reduce((acc, ring) => acc + Math.abs(computeSignedAreaM2(ring)), 0);
  return Math.max(0, +(outer - holes).toFixed(2));
}

export function computeLatLngRingsAreaM2(ringsLatLng: LatLng[][]): number {
  if (ringsLatLng.length === 0 || ringsLatLng[0].length < 3) return 0;
  const origin = computeLatLngCentroid(ringsLatLng[0]);
  const metreRings = ringsLatLng.map((ring) =>
    stripClosedDuplicateVertex(ring, 1e-7).map((p) => projectLatLngToMetres(p, origin))
  );
  return computePolygonAreaM2FromRings(metreRings);
}

export function computeLatLngCentroid(pts: LatLng[]): LatLng {
  if (pts.length === 0) return { lat: -36.8485, lng: 174.7633 };
  const cleaned = stripClosedDuplicateVertex(pts, 1e-7);
  const n = cleaned.length || 1;
  return {
    lat: cleaned.reduce((sum, p) => sum + p.lat, 0) / n,
    lng: cleaned.reduce((sum, p) => sum + p.lng, 0) / n
  };
}

/**
 * Removes near-colinear jitter vertices (< toleranceM perpendicular deviation)
 * common in automated LINZ building outline extractions while keeping >= 3 vertices.
 */
export function simplifyNearColinearMetreRing(
  pts: TriagePoint2D[],
  toleranceM = 0.08
): TriagePoint2D[] {
  const cleaned = stripClosedDuplicateVertex(pts, 0.01);
  if (cleaned.length <= 4) return cleaned;

  let current = [...cleaned];
  let changed = true;
  while (changed && current.length > 4) {
    changed = false;
    for (let i = 0; i < current.length; i++) {
      if (current.length <= 4) break;
      const prev = current[(i - 1 + current.length) % current.length];
      const curr = current[i];
      const next = current[(i + 1) % current.length];
      const vx = next.x - prev.x;
      const vy = next.y - prev.y;
      const segLen = Math.hypot(vx, vy);
      if (segLen < 0.02) {
        current.splice(i, 1);
        changed = true;
        break;
      }
      const cross = Math.abs((curr.x - prev.x) * vy - (curr.y - prev.y) * vx);
      const perpDist = cross / segLen;
      if (perpDist <= toleranceM) {
        current.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return current;
}

export function normalizeMetreWinding(
  pts: TriagePoint2D[],
  wantPositiveSignedArea: boolean
): TriagePoint2D[] {
  const area = computeSignedAreaM2(pts);
  if ((wantPositiveSignedArea && area < 0) || (!wantPositiveSignedArea && area > 0)) {
    return [...pts].reverse();
  }
  return pts;
}

export function convertLatLngRingsToNormalizedMetres(ringsLatLng: LatLng[][]): {
  rings: TriagePoint2D[][];
  areaM2: number;
  originLatLng: LatLng;
  boundsM: { minX: number; minY: number; maxX: number; maxY: number; widthM: number; heightM: number };
} {
  if (ringsLatLng.length === 0 || ringsLatLng[0].length < 3) {
    throw new Error('Outline must contain at least 3 vertices.');
  }

  const originLatLng = computeLatLngCentroid(ringsLatLng[0]);
  const projectedOuter = simplifyNearColinearMetreRing(
    stripClosedDuplicateVertex(ringsLatLng[0], 1e-7).map((p) =>
      projectLatLngToMetres(p, originLatLng)
    )
  );
  const orientedOuter = normalizeMetreWinding(projectedOuter, true);

  const projectedHoles = ringsLatLng
    .slice(1)
    .map((hole) =>
      normalizeMetreWinding(
        simplifyNearColinearMetreRing(
          stripClosedDuplicateVertex(hole, 1e-7).map((p) =>
            projectLatLngToMetres(p, originLatLng)
          )
        ),
        false
      )
    )
    .filter((h) => h.length >= 3);

  const xs = orientedOuter.map((p) => p.x);
  const ys = orientedOuter.map((p) => p.y);
  const rawMinX = Math.min(...xs);
  const rawMinY = Math.min(...ys);
  const rawMaxX = Math.max(...xs);
  const rawMaxY = Math.max(...ys);

  const shift = (pt: TriagePoint2D): TriagePoint2D => ({
    x: +(pt.x - rawMinX).toFixed(3),
    y: +(pt.y - rawMinY).toFixed(3)
  });

  const rings = [orientedOuter.map(shift), ...projectedHoles.map((h) => h.map(shift))];
  const areaM2 = computePolygonAreaM2FromRings(rings);

  return {
    rings,
    areaM2,
    originLatLng,
    boundsM: {
      minX: rawMinX,
      minY: rawMinY,
      maxX: rawMaxX,
      maxY: rawMaxY,
      widthM: +(rawMaxX - rawMinX).toFixed(2),
      heightM: +(rawMaxY - rawMinY).toFixed(2)
    }
  };
}

export function classifyOutlineCandidates(
  features: LinzOutlineFeature[],
  pin: LatLng
): ClassifiedOutlineCandidate[] {
  if (features.length === 0) return [];

  const enriched = features.map((feat) => {
    const distanceFromPinM = +haversineDistanceM(feat.centroid, pin).toFixed(1);
    const { rings, areaM2 } = convertLatLngRingsToNormalizedMetres(feat.ringsLatLng);
    const outer = rings[0];
    const edgeLengthsM = outer.map((pt, idx) => {
      const next = outer[(idx + 1) % outer.length];
      return +Math.hypot(next.x - pt.x, next.y - pt.y).toFixed(2);
    });
    const perimeterM = +edgeLengthsM.reduce((a, b) => a + b, 0).toFixed(2);
    // Main roof score balances closeness to target pin and footprint size
    const areaScore = Math.min(260, areaM2);
    const proximityBonus = Math.max(0, 140 - distanceFromPinM * 4.5);
    const primaryScore = areaScore + proximityBonus;

    return {
      ...feat,
      areaM2: areaM2 > 0 ? areaM2 : feat.areaM2,
      distanceFromPinM,
      perimeterM,
      edgeLengthsM,
      primaryScore
    };
  });

  enriched.sort((a, b) => b.primaryScore - a.primaryScore);
  const bestPrimaryId = enriched[0]?.id;

  return enriched.map((item) => {
    const isPrimary = item.id === bestPrimaryId;
    const isGarageSized = item.areaM2 >= 18 && item.distanceFromPinM <= 45;
    const role = isPrimary
      ? 'primary_main'
      : isGarageSized
      ? 'secondary_garage'
      : 'outbuilding';

    const label =
      role === 'primary_main'
        ? 'Likely Main Roof'
        : role === 'secondary_garage'
        ? 'Likely Garage / Sleepout'
        : 'Outbuilding / Shed';

    const confidenceNote = isPrimary
      ? `${item.distanceFromPinM}m from pin · ${item.areaM2.toFixed(0)} m² footprint`
      : `${item.distanceFromPinM}m from pin · ${item.areaM2.toFixed(0)} m² secondary footprint`;

    const { primaryScore: _score, ...candidate } = item;
    return {
      ...candidate,
      role,
      label,
      confidenceNote
    };
  });
}

function buildTypologyEdgeTypesAndSkeleton(
  outer: TriagePoint2D[],
  typology: AerialTypologyTemplate,
  ridgeHintLocal?: { from: TriagePoint2D; to: TriagePoint2D } | null
): {
  edges: Array<{ type: TriageEdgeType; eaveHeightM?: number }>;
  skeleton: EnvelopeIntentBody['skeleton'];
} {
  const n = outer.length;
  if (n < 3) return { edges: [], skeleton: [] };

  const edgeVecs = outer.map((pt, idx) => {
    const next = outer[(idx + 1) % n];
    const dx = next.x - pt.x;
    const dy = next.y - pt.y;
    const len = Math.hypot(dx, dy) || 1;
    return { dx, dy, len, ux: dx / len, uy: dy / len };
  });

  if (typology === 'hipped' || typology === 'envelope_only') {
    return {
      edges: outer.map(() => ({
        type: typology === 'hipped' ? 'eave' : 'unclassified'
      })),
      skeleton: []
    };
  }

  if (typology === 'gable') {
    let axis = { ux: 1, uy: 0 };
    if (ridgeHintLocal) {
      const rx = ridgeHintLocal.to.x - ridgeHintLocal.from.x;
      const ry = ridgeHintLocal.to.y - ridgeHintLocal.from.y;
      const rLen = Math.hypot(rx, ry);
      if (rLen > 0.3) axis = { ux: rx / rLen, uy: ry / rLen };
    } else if (n === 4) {
      const len02 = (edgeVecs[0].len + edgeVecs[2].len) / 2;
      const len13 = (edgeVecs[1].len + edgeVecs[3].len) / 2;
      const e = len02 >= len13 ? edgeVecs[0] : edgeVecs[1];
      axis = { ux: e.ux, uy: e.uy };
    } else {
      const longest = [...edgeVecs].sort((a, b) => b.len - a.len)[0];
      axis = { ux: longest.ux, uy: longest.uy };
    }

    const edges = edgeVecs.map((e) => {
      const parallelDot = Math.abs(e.ux * axis.ux + e.uy * axis.uy);
      return {
        type: (parallelDot >= 0.7 ? 'eave' : 'gable') as TriageEdgeType
      };
    });

    const skeleton: EnvelopeIntentBody['skeleton'] = ridgeHintLocal
      ? [
          {
            type: 'ridge',
            from: ridgeHintLocal.from,
            to: ridgeHintLocal.to,
            confidence: 0.75,
            source: 'labeled'
          }
        ]
      : [];

    return { edges, skeleton };
  }

  // Mono-pitch: longest edge becomes low eave, opposite nearly parallel edge becomes apron/high edge, cheeks are gable/verge
  const longestIdx = edgeVecs.reduce(
    (best, cur, idx, arr) => (cur.len > arr[best].len ? idx : best),
    0
  );
  const lowAxis = edgeVecs[longestIdx];
  let oppositeIdx = -1;
  let bestOppScore = -Infinity;
  edgeVecs.forEach((e, idx) => {
    if (idx === longestIdx) return;
    const antiDot = -(e.ux * lowAxis.ux + e.uy * lowAxis.uy);
    if (antiDot > 0.5 && e.len * antiDot > bestOppScore) {
      bestOppScore = e.len * antiDot;
      oppositeIdx = idx;
    }
  });

  const edges: Array<{ type: TriageEdgeType }> = edgeVecs.map((_, idx) => {
    if (idx === longestIdx) return { type: 'eave' };
    if (idx === oppositeIdx) return { type: 'apron' };
    return { type: 'gable' };
  });

  return { edges, skeleton: [] };
}

export function extractOutlineVintageSummary(
  candidates: Array<{ captureFrom?: string | null; captureTo?: string | null; lastModified?: string | null }>
): { label: string | null; potentiallyStale: boolean } {
  const dates = candidates
    .map((c) => c.captureTo || c.captureFrom || c.lastModified)
    .filter((d): d is string => Boolean(d && d.trim()));
  if (dates.length === 0) return { label: null, potentiallyStale: true };

  const years = dates
    .map((d) => {
      const m = d.match(/(19|20)\d{2}/);
      return m ? Number(m[0]) : null;
    })
    .filter((y): y is number => y !== null);

  const latestYear = years.length > 0 ? Math.max(...years) : null;
  const currentYear = new Date().getFullYear();
  const potentiallyStale = latestYear !== null ? currentYear - latestYear >= 4 : true;
  return {
    label: dates[0],
    potentiallyStale
  };
}

export function buildAerialEnvelopeIntent(options: BuildAerialEnvelopeOptions): EnvelopeIntent {
  const {
    selectedCandidates,
    primaryCandidateId,
    customTraceLatLng,
    ridgeHintLatLng,
    centerLatLng,
    address,
    pitchDeg,
    typology,
    windZone,
    profileFamily,
    eaveHeightM = 2.7,
    ventedRidge = 'none',
    imageryAttribution
  } = options;

  const usingCustomTrace = Boolean(customTraceLatLng && customTraceLatLng.length >= 3);
  const orderedCandidates = [...selectedCandidates].sort((a, b) => {
    if (a.id === primaryCandidateId) return -1;
    if (b.id === primaryCandidateId) return 1;
    return b.areaM2 - a.areaM2;
  });

  if (!usingCustomTrace && orderedCandidates.length === 0) {
    throw new Error('Select at least one building outline or trace a roof footprint.');
  }

  const bodies: EnvelopeIntentBody[] = [];
  const selectedIds: string[] = [];
  let totalFootprintM2 = 0;

  if (usingCustomTrace && customTraceLatLng) {
    const converted = convertLatLngRingsToNormalizedMetres([customTraceLatLng]);
    const localRidge = ridgeHintLatLng
      ? {
          from: (() => {
            const p = projectLatLngToMetres(ridgeHintLatLng.from, converted.originLatLng);
            return {
              x: +(p.x - converted.boundsM.minX).toFixed(3),
              y: +(p.y - converted.boundsM.minY).toFixed(3)
            };
          })(),
          to: (() => {
            const p = projectLatLngToMetres(ridgeHintLatLng.to, converted.originLatLng);
            return {
              x: +(p.x - converted.boundsM.minX).toFixed(3),
              y: +(p.y - converted.boundsM.minY).toFixed(3)
            };
          })()
        }
      : null;

    const { edges, skeleton } = buildTypologyEdgeTypesAndSkeleton(
      converted.rings[0],
      typology,
      localRidge
    );
    bodies.push({
      id: 'aerial-custom-1',
      label: 'Traced Main Roof',
      included: true,
      outline: converted.rings[0],
      holes: converted.rings.slice(1),
      edges: edges.map((e) =>
        e.type === 'eave' ? { ...e, eaveHeightM } : e
      ),
      skeleton,
      pitchDeg,
      areaM2: converted.areaM2,
      confidence: 0.72
    });
    selectedIds.push('manual-trace');
    totalFootprintM2 += converted.areaM2;
  } else {
    orderedCandidates.forEach((cand, idx) => {
      const converted = convertLatLngRingsToNormalizedMetres(cand.ringsLatLng);
      const localRidge =
        idx === 0 && ridgeHintLatLng
          ? {
              from: (() => {
                const p = projectLatLngToMetres(ridgeHintLatLng.from, converted.originLatLng);
                return {
                  x: +(p.x - converted.boundsM.minX).toFixed(3),
                  y: +(p.y - converted.boundsM.minY).toFixed(3)
                };
              })(),
              to: (() => {
                const p = projectLatLngToMetres(ridgeHintLatLng.to, converted.originLatLng);
                return {
                  x: +(p.x - converted.boundsM.minX).toFixed(3),
                  y: +(p.y - converted.boundsM.minY).toFixed(3)
                };
              })()
            }
          : null;

      const { edges, skeleton } = buildTypologyEdgeTypesAndSkeleton(
        converted.rings[0],
        typology,
        localRidge
      );

      bodies.push({
        id: `aerial-${cand.id}`,
        label: idx === 0 ? 'Main Roof (LINZ)' : cand.label || `Secondary Roof ${idx + 1}`,
        candidateId: cand.id,
        included: true,
        outline: converted.rings[0],
        holes: converted.rings.slice(1),
        edges: edges.map((e) =>
          e.type === 'eave' ? { ...e, eaveHeightM } : e
        ),
        skeleton,
        pitchDeg,
        areaM2: converted.areaM2,
        confidence: 0.84
      });
      selectedIds.push(cand.id);
      totalFootprintM2 += converted.areaM2;
    });
  }

  const vintage = extractOutlineVintageSummary(orderedCandidates);
  const warnings: string[] = [
    `Pitch assumed (${pitchDeg}°) — confirm on site or from architectural plans.`
  ];
  if (usingCustomTrace) {
    warnings.push('Manual aerial trace used — verify edge lengths on site.');
  } else if (vintage.potentiallyStale) {
    warnings.push(
      vintage.label
        ? `LINZ outline capture (${vintage.label}) may predate recent alterations — verify against aerial.`
        : 'LINZ outline vintage unavailable — verify footprint visually against current aerial.'
    );
  }
  if (typology === 'envelope_only') {
    warnings.push('Envelope footprint only — assign eaves, barges, and ridges inside ExactRoofing.');
  }

  return {
    fixtureId: `linz-aerial-${selectedIds[0] || 'site'}`,
    scope: 'roof_takeoff',
    intakeSource: 'linz_aerial',
    aerialProvenance: {
      ...(address ? { address } : {}),
      centerLatLng,
      selectedOutlineIds: selectedIds,
      outlineSource: usingCustomTrace ? 'manual_trace' : 'linz_layer_101290',
      imageryAttribution,
      outlineVintage: vintage.label,
      pitchAssumed: true,
      typology,
      footprintAreaM2: +totalFootprintM2.toFixed(1),
      capturedAt: new Date().toISOString()
    },
    scale: '1:100',
    scaleSource: 'user',
    units: 'm',
    north: 'up',
    profileFamily,
    windZone,
    ventedRidge,
    eaveHeightM,
    pitchDeg,
    confidence: usingCustomTrace ? 0.72 : 0.84,
    confidenceTier: 'medium',
    warnings,
    bodies,
    flashingHints: [],
    openings: [],
    evidence: [
      {
        page: 1,
        text: `LINZ Aerial Intake (${usingCustomTrace ? 'Manual Trace' : 'Layer 101290'} · ${totalFootprintM2.toFixed(1)} m² footprint · ${pitchDeg}° assumed pitch)`
      }
    ],
    blockers: []
  };
}

export function compareAerialVsPlanArea(
  aerialFootprintM2: number,
  planAreaM2: number,
  assumedPitchDeg = 22.5
): AerialVsPlanComparison {
  const cosPitch = Math.max(0.4, Math.cos((assumedPitchDeg * Math.PI) / 180));
  const aerialPitchAdjustedM2 = +(aerialFootprintM2 / cosPitch).toFixed(1);
  const deltaM2 = +(planAreaM2 - aerialPitchAdjustedM2).toFixed(1);
  const denom = Math.max(1, planAreaM2);
  const deltaPct = +((Math.abs(deltaM2) / denom) * 100).toFixed(1);

  const severity =
    deltaPct <= 8 ? 'match' : deltaPct <= 18 ? 'minor_diff' : 'major_mismatch';

  const summary =
    severity === 'match'
      ? `Aerial estimate (${aerialPitchAdjustedM2} m² sloped) aligns within ${deltaPct}% of existing model (${planAreaM2.toFixed(1)} m²).`
      : `Plan/Takeoff (${planAreaM2.toFixed(1)} m²) differs by ${deltaM2 > 0 ? '+' : ''}${deltaM2} m² (${deltaPct}%) from pitch-adjusted aerial (${aerialPitchAdjustedM2} m²). Confirm garage/veranda scope before overwriting.`;

  return {
    aerialFootprintM2: +aerialFootprintM2.toFixed(1),
    aerialPitchAdjustedM2,
    planAreaM2: +planAreaM2.toFixed(1),
    deltaM2,
    deltaPct,
    severity,
    summary
  };
}
