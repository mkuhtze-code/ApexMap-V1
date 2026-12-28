import type {
  EnvelopeIntent,
  EnvelopeIntentBody,
  TriageEdgeType,
  TriagePoint2D,
  TriageSkeletonType
} from '../planTriage/types';
import type { EdgeType, RoofOutline, SkeletonLine } from '../types/exactRoofing';
import {
  buildFacesFromClassification,
  createRoofLevel,
  generateSkeletonLines,
  isPointInPolygon
} from '../utils/exactRoofingEngine';
import type {
  AerialSeedPreview,
  AerialSeedPreviewEdge,
  AerialSeedPreviewSegment,
  AerialSeedRefinement,
  AerialTypologyTemplate,
  AerialVsPlanComparison,
  BuildAerialEnvelopeOptions,
  ClassifiedOutlineCandidate,
  LatLng,
  LinzOutlineFeature
} from './types';
import type { SuburbProfile } from './learningTypes';

export const WEBMERCATOR_TILE_SIZE = 256;
const EARTH_RADIUS_M = 6371008.8;
const MAX_MERCATOR_LAT = 85.05112878;

// NZGD2000 / GRS80 ellipsoid constants for EPSG:2193 (NZTM2000)
const GRS80_A = 6378137.0;
const GRS80_F = 1 / 298.257222101;
const NZTM_K0 = 0.9996;
const NZTM_FE = 1600000.0;
const NZTM_FN = 10000000.0;
const NZTM_LON0_RAD = (173 * Math.PI) / 180;

export function isValidWgs84Coord(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function isValidNzWgs84Coord(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -48.5 &&
    lat <= -33 &&
    lng >= 165 &&
    lng <= 179.99
  );
}

export function isLikelyNztm2000Pair(
  easting: number,
  northing: number,
  crsHint?: string | null
): boolean {
  if (!Number.isFinite(easting) || !Number.isFinite(northing)) return false;
  const maxNorthing = crsHint && /2193|nztm/i.test(crsHint) ? 10_050_000 : 6_350_000;
  return (
    easting >= 1_000_000 &&
    easting <= 2_200_000 &&
    northing >= 4_650_000 &&
    northing <= maxNorthing
  );
}

/**
 * Exact LINZ NZTM2000 (EPSG:2193 on GRS80/NZGD2000) -> WGS84 LatLng inverse projection (<1 mm).
 */
export function nztm2000ToWgs84(easting: number, northing: number): LatLng {
  if (!Number.isFinite(easting) || !Number.isFinite(northing)) {
    throw new Error(`Invalid NZTM2000 coordinates: (${easting}, ${northing})`);
  }
  const a = GRS80_A;
  const f = GRS80_F;
  const b = a * (1 - f);
  const e2 = 2 * f - f * f;
  const n = (a - b) / (a + b);
  const n2 = n * n;
  const n3 = n2 * n;
  const n4 = n2 * n2;

  const G =
    a *
    (1 - n) *
    (1 - n2) *
    (1 + (9 * n2) / 4 + (225 * n4) / 64) *
    (Math.PI / 180);

  const NPrime = northing - NZTM_FN;
  const EPrime = easting - NZTM_FE;

  // Inverse meridional arc using footpoint latitude expansion (phi0 = 0 -> M0 = 0)
  const m = NPrime / NZTM_K0;
  const sigma = (m * Math.PI) / (180 * G);
  const phiPrime =
    sigma +
    ((3 * n) / 2 - (27 * n3) / 32) * Math.sin(2 * sigma) +
    ((21 * n2) / 16 - (55 * n4) / 32) * Math.sin(4 * sigma) +
    ((151 * n3) / 96) * Math.sin(6 * sigma) +
    ((1097 * n4) / 512) * Math.sin(8 * sigma);

  const sinPhi = Math.sin(phiPrime);
  const cosPhi = Math.cos(phiPrime);
  const tanPhi = Math.tan(phiPrime);
  const sin2Phi = sinPhi * sinPhi;

  const rho = (a * (1 - e2)) / Math.pow(1 - e2 * sin2Phi, 1.5);
  const nu = a / Math.sqrt(1 - e2 * sin2Phi);
  const psi = nu / rho;
  const psi2 = psi * psi;
  const psi3 = psi2 * psi;
  const psi4 = psi3 * psi;
  const t = tanPhi;
  const t2 = t * t;
  const t4 = t2 * t2;
  const t6 = t4 * t2;

  const x = EPrime / (NZTM_K0 * nu);
  const x2 = x * x;
  const x3 = x2 * x;
  const x5 = x3 * x2;
  const x7 = x5 * x2;

  const latRad =
    phiPrime -
    ((t * EPrime) / (NZTM_K0 * rho)) * (x / 2) +
    ((t * EPrime) / (NZTM_K0 * rho)) *
      (x3 / 24) *
      (-4 * psi2 + 9 * psi * (1 - t2) + 12 * t2) -
    ((t * EPrime) / (NZTM_K0 * rho)) *
      (x5 / 720) *
      (8 * psi4 * (11 - 24 * t2) -
        12 * psi3 * (21 - 71 * t2) +
        15 * psi2 * (15 - 98 * t2 + 15 * t4) +
        180 * psi * (5 * t2 - 3 * t4) +
        360 * t4) +
    ((t * EPrime) / (NZTM_K0 * rho)) *
      (x7 / 40320) *
      (1385 + 3633 * t2 + 4095 * t4 + 1575 * t6);

  const secPhi = 1 / cosPhi;
  const lonRad =
    NZTM_LON0_RAD +
    x * secPhi -
    (x3 / 6) * secPhi * (psi + 2 * t2) +
    (x5 / 120) * secPhi * (-4 * psi3 * (1 - 6 * t2) + psi2 * (9 - 68 * t2) + 72 * psi * t2 + 24 * t4) -
    (x7 / 5040) * secPhi * (61 + 662 * t2 + 1320 * t4 + 720 * t6);

  return {
    lat: (latRad * 180) / Math.PI,
    lng: (lonRad * 180) / Math.PI
  };
}

export function assertValidWgs84Coord(pt: LatLng, context = 'geometry'): LatLng {
  if (!pt || !isValidWgs84Coord(pt.lat, pt.lng)) {
    const msg = `[LINZ CRS Guard:${context}] Refusing non-WGS84 coordinate (raw NZTM or out-of-range): lat=${String(
      pt?.lat
    )}, lng=${String(pt?.lng)}`;
    console.error(msg);
    throw new Error(msg);
  }
  return pt;
}

export function assertValidWgs84Rings(ringsLatLng: LatLng[][], context = 'geometry'): LatLng[][] {
  if (!Array.isArray(ringsLatLng) || ringsLatLng.length === 0) {
    throw new Error(`[LINZ CRS Guard:${context}] Rings must be a non-empty array.`);
  }
  for (let rIdx = 0; rIdx < ringsLatLng.length; rIdx++) {
    const ring = ringsLatLng[rIdx];
    if (!Array.isArray(ring)) {
      throw new Error(`[LINZ CRS Guard:${context}] Ring ${rIdx} is not an array.`);
    }
    for (let vIdx = 0; vIdx < ring.length; vIdx++) {
      assertValidWgs84Coord(ring[vIdx], `${context}[ring=${rIdx},pt=${vIdx}]`);
    }
  }
  return ringsLatLng;
}

/**
 * UI-safe guard for rendering polygons/pins: logs an error and omits any ring containing
 * NZTM-scale or non-finite coordinates so raw projected coordinates are never silently drawn.
 */
export function sanitizeWgs84RingsForRender(
  ringsLatLng: LatLng[][] | null | undefined,
  context = 'render'
): LatLng[][] {
  if (!Array.isArray(ringsLatLng)) return [];
  const valid: LatLng[][] = [];
  for (let rIdx = 0; rIdx < ringsLatLng.length; rIdx++) {
    const ring = ringsLatLng[rIdx];
    if (!Array.isArray(ring) || ring.length < 3) continue;
    const bad = ring.find((pt) => !pt || !isValidWgs84Coord(pt.lat, pt.lng));
    if (bad) {
      console.error(
        `[LINZ CRS Guard:${context}] Refusing to render ring ${rIdx} with invalid/NZTM coordinate:`,
        bad
      );
      continue;
    }
    valid.push(ring);
  }
  return valid;
}

/**
 * Normalizes one coordinate pair from GeoJSON/WFS into WGS84 LatLng.
 * Supports WGS84 [lng, lat] (CRS:84) or [lat, lng], and converts EPSG:2193 NZTM2000 once.
 */
export function normalizeCoordinatePairToWgs84(
  pair: unknown,
  crsHint?: string | null
): { coord: LatLng | null; convertedFromNztm: boolean; rejected: boolean } {
  if (!Array.isArray(pair) || pair.length < 2) {
    return { coord: null, convertedFromNztm: false, rejected: true };
  }
  const a = Number(pair[0]);
  const b = Number(pair[1]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    return { coord: null, convertedFromNztm: false, rejected: true };
  }

  // Standard GeoJSON CRS:84 [lng, lat]
  if (isValidNzWgs84Coord(b, a)) {
    return { coord: { lat: b, lng: a }, convertedFromNztm: false, rejected: false };
  }
  // Swapped [lat, lng] WGS84 (EPSG:4326 axis order)
  if (isValidNzWgs84Coord(a, b)) {
    return { coord: { lat: a, lng: b }, convertedFromNztm: false, rejected: false };
  }

  // Fallback: EPSG:2193 NZTM2000 [easting, northing] -> WGS84 once
  if (isLikelyNztm2000Pair(a, b, crsHint)) {
    const converted = nztm2000ToWgs84(a, b);
    return { coord: converted, convertedFromNztm: true, rejected: false };
  }
  if (isLikelyNztm2000Pair(b, a, crsHint)) {
    const converted = nztm2000ToWgs84(b, a);
    return { coord: converted, convertedFromNztm: true, rejected: false };
  }

  return { coord: null, convertedFromNztm: false, rejected: true };
}

export function parseLinzRingsToWgs84(
  coords: unknown,
  crsHint?: string | null
): { rings: LatLng[][]; convertedFromNztmCount: number; rejectedCount: number } {
  if (!Array.isArray(coords)) {
    return { rings: [], convertedFromNztmCount: 0, rejectedCount: 0 };
  }
  let convertedFromNztmCount = 0;
  let rejectedCount = 0;

  const rings: LatLng[][] = [];
  for (const rawRing of coords) {
    if (!Array.isArray(rawRing)) continue;
    const pts: LatLng[] = [];
    for (const pair of rawRing) {
      const res = normalizeCoordinatePairToWgs84(pair, crsHint);
      if (res.convertedFromNztm) convertedFromNztmCount++;
      if (res.rejected) rejectedCount++;
      if (res.coord) pts.push(res.coord);
    }
    if (pts.length >= 3) rings.push(pts);
  }
  return { rings, convertedFromNztmCount, rejectedCount };
}

export function clampLat(lat: number): number {
  return Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
}

export function latLngToWorldPx(lat: number, lng: number, zoom: number): { x: number; y: number } {
  assertValidWgs84Coord({ lat, lng }, 'latLngToWorldPx');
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
  assertValidWgs84Coord({ lat, lng: 0 }, 'metersPerPixelAtLat');
  return (156543.03392 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom);
}

export interface WebMercatorTileRef {
  key: string;
  x: number;
  y: number;
  left: number;
  top: number;
}

export interface WebMercatorViewport {
  center: LatLng;
  zoom: number;
  width: number;
  height: number;
  centerWorldPx: { x: number; y: number };
  topLeftWorldPx: { x: number; y: number };
  tiles: WebMercatorTileRef[];
  mPerPx: number;
  latLngToViewportPx: (coord: LatLng) => { x: number; y: number };
  viewportPxToLatLng: (vx: number, vy: number) => LatLng;
}

/**
 * Canonical WebMercator (EPSG:3857) display viewport used identically by
 * Live Aerial (LinzAerialModal) and Admin Gold Preview (GoldSiteSvgPreview)
 * so tile images and SVG vectors always share exact 1:1 world pixels.
 */
export function computeWebMercatorViewport(params: {
  center: LatLng;
  zoom: number;
  width: number;
  height: number;
}): WebMercatorViewport {
  const { center, zoom } = params;
  const width = Math.max(120, params.width);
  const height = Math.max(120, params.height);
  assertValidWgs84Coord(center, 'computeWebMercatorViewport.center');

  const centerWorldPx = latLngToWorldPx(center.lat, center.lng, zoom);
  const topLeftWorldPx = {
    x: centerWorldPx.x - width / 2,
    y: centerWorldPx.y - height / 2
  };

  const maxIndex = 1 << zoom;
  const minTileX = Math.floor(topLeftWorldPx.x / WEBMERCATOR_TILE_SIZE);
  const maxTileX = Math.floor((topLeftWorldPx.x + width) / WEBMERCATOR_TILE_SIZE);
  const minTileY = Math.floor(topLeftWorldPx.y / WEBMERCATOR_TILE_SIZE);
  const maxTileY = Math.floor((topLeftWorldPx.y + height) / WEBMERCATOR_TILE_SIZE);

  const tiles: WebMercatorTileRef[] = [];
  for (let tx = minTileX; tx <= maxTileX; tx++) {
    for (let ty = minTileY; ty <= maxTileY; ty++) {
      if (tx < 0 || ty < 0 || tx >= maxIndex || ty >= maxIndex) continue;
      tiles.push({
        key: `${zoom}-${tx}-${ty}`,
        x: tx,
        y: ty,
        left: tx * WEBMERCATOR_TILE_SIZE - topLeftWorldPx.x,
        top: ty * WEBMERCATOR_TILE_SIZE - topLeftWorldPx.y
      });
    }
  }

  return {
    center,
    zoom,
    width,
    height,
    centerWorldPx,
    topLeftWorldPx,
    tiles,
    mPerPx: metersPerPixelAtLat(center.lat, zoom),
    latLngToViewportPx: (coord: LatLng) => {
      const world = latLngToWorldPx(coord.lat, coord.lng, zoom);
      return {
        x: world.x - topLeftWorldPx.x,
        y: world.y - topLeftWorldPx.y
      };
    },
    viewportPxToLatLng: (vx: number, vy: number) =>
      worldPxToLatLng(topLeftWorldPx.x + vx, topLeftWorldPx.y + vy, zoom)
  };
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

/**
 * Inverse of convertLatLngRingsToNormalizedMetres for projecting deterministic
 * local-metre skeleton lines & edges accurately back onto the aerial LatLng viewport.
 */
export function localMetreToLatLng(
  pt: TriagePoint2D,
  origin: LatLng,
  boundsM: { minX: number; minY: number }
): LatLng {
  const { mPerDegLat, mPerDegLng } = metersPerDegreeAtLat(origin.lat);
  return {
    lat: origin.lat - (pt.y + boundsM.minY) / mPerDegLat,
    lng: origin.lng + (pt.x + boundsM.minX) / mPerDegLng
  };
}

export function stripClosedDuplicateVertex<
  T extends { x?: number; y?: number; lat?: number; lng?: number }
>(ring: T[], eps = 1e-6): T[] {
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
  assertValidWgs84Rings(ringsLatLng, 'computeLatLngRingsAreaM2');
  const origin = computeLatLngCentroid(ringsLatLng[0]);
  const metreRings = ringsLatLng.map((ring) =>
    stripClosedDuplicateVertex(ring, 1e-7).map((p) => projectLatLngToMetres(p, origin))
  );
  return computePolygonAreaM2FromRings(metreRings);
}

export function computeLatLngCentroid(pts: LatLng[]): LatLng {
  if (pts.length === 0) return { lat: -36.8485, lng: 174.7633 };
  const cleaned = stripClosedDuplicateVertex(pts, 1e-7);
  for (let i = 0; i < cleaned.length; i++) {
    assertValidWgs84Coord(cleaned[i], 'computeLatLngCentroid');
  }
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

  const current = [...cleaned];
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
  assertValidWgs84Rings(ringsLatLng, 'convertLatLngRingsToNormalizedMetres');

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

function scoreOutlineCandidate(params: {
  distanceFromPinM: number;
  areaM2: number;
  compactness: number;
  use?: string | null;
}): number {
  const { distanceFromPinM, areaM2, compactness, use } = params;

  // 1. Proximity decay from target address/pin
  let distanceScore: number;
  if (distanceFromPinM <= 15) {
    distanceScore = 220 - distanceFromPinM * 3;
  } else if (distanceFromPinM <= 45) {
    distanceScore = 175 - (distanceFromPinM - 15) * 4;
  } else if (distanceFromPinM <= 95) {
    distanceScore = 55 - (distanceFromPinM - 45) * 2.9;
  } else {
    distanceScore = -90 - (distanceFromPinM - 95) * 1.5;
  }

  // 2. Residential footprint band (boost NZ house footprints 65-360 m2; demote sheds & mega-slabs)
  let areaBandScore: number;
  if (areaM2 < 15) {
    areaBandScore = -165;
  } else if (areaM2 < 24) {
    areaBandScore = -25;
  } else if (areaM2 < 65) {
    areaBandScore = 70;
  } else if (areaM2 <= 360) {
    areaBandScore = 165;
  } else if (areaM2 <= 550) {
    areaBandScore = 85;
  } else {
    areaBandScore = -145;
  }

  // 3. Compactness & shape sanity (4*pi*A / P^2)
  const compactnessBonus =
    compactness >= 0.35 && compactness <= 0.96
      ? 32
      : compactness < 0.22
      ? -55
      : 10;

  // 4. Optional LINZ building use tag modifier
  const useLower = (use || '').toLowerCase();
  let useBonus = 0;
  if (/(commercial|industrial|warehouse|retail|factory|school|hospital)/.test(useLower)) {
    useBonus = -120;
  } else if (/(residential|dwelling|house|home)/.test(useLower)) {
    useBonus = 30;
  }

  return +(distanceScore + areaBandScore + compactnessBonus + useBonus).toFixed(2);
}

function computeProfileBiasModifier(
  params: { distanceFromPinM: number; areaM2: number },
  activeProfile?: SuburbProfile | null
): number {
  if (!activeProfile || !activeProfile.overrideUseInRanking) return 0;

  const { distanceFromPinM, areaM2 } = params;
  const locked = activeProfile.lockedMainAreaBand;
  const bandMin =
    locked && locked.minM2 > 0
      ? locked.minM2
      : activeProfile.mainRoofArea.p25 > 0
      ? activeProfile.mainRoofArea.p25 * 0.85
      : 65;
  const bandMax =
    locked && locked.maxM2 > bandMin
      ? locked.maxM2
      : activeProfile.mainRoofArea.p75 > bandMin
      ? activeProfile.mainRoofArea.p75 * 1.15
      : 360;

  let bias = 0;

  // Main-roof area prior vs regional stock
  if (areaM2 >= bandMin && areaM2 <= bandMax) {
    bias += 34;
    // Extra precision bonus near regional median (p50)
    if (
      activeProfile.mainRoofArea.p50 > 0 &&
      Math.abs(areaM2 - activeProfile.mainRoofArea.p50) <= activeProfile.mainRoofArea.p50 * 0.22
    ) {
      bias += 12;
    }
  } else if (locked && (areaM2 < locked.minM2 || areaM2 > locked.maxM2)) {
    bias -= 30;
  } else if (areaM2 < bandMin * 0.72 || areaM2 > bandMax * 1.35) {
    bias -= 18;
  }

  // Secondary/garage separation distance awareness
  const typicalSepP75 =
    activeProfile.typicalSeparationM.p75 > 0 ? activeProfile.typicalSeparationM.p75 : 30;
  if (areaM2 >= 18 && areaM2 < bandMin * 0.7 && distanceFromPinM > typicalSepP75 + 12) {
    bias -= 16;
  }

  return bias;
}

/**
 * Deterministically ranks LINZ building outlines around the target pin and caps
 * noisy neighborhood dumps to top 5 residential candidates by default.
 */
export function classifyOutlineCandidates(
  features: LinzOutlineFeature[],
  pin: LatLng,
  options?: { maxCandidates?: number; activeProfile?: SuburbProfile | null }
): ClassifiedOutlineCandidate[] {
  if (features.length === 0) return [];
  const maxCandidates = options?.maxCandidates ?? 5;
  const activeProfile = options?.activeProfile ?? null;

  const enriched = features.map((feat) => {
    const distanceFromPinM = +haversineDistanceM(feat.centroid, pin).toFixed(1);
    const { rings, areaM2: netAreaM2 } = convertLatLngRingsToNormalizedMetres(feat.ringsLatLng);
    const areaM2 = netAreaM2 > 0 ? netAreaM2 : feat.areaM2;
    const outer = rings[0];
    const edgeLengthsM = outer.map((pt, idx) => {
      const next = outer[(idx + 1) % outer.length];
      return +Math.hypot(next.x - pt.x, next.y - pt.y).toFixed(2);
    });
    const perimeterM = +edgeLengthsM.reduce((a, b) => a + b, 0).toFixed(2);
    const compactness = +Math.min(
      1,
      Math.max(0, (4 * Math.PI * areaM2) / Math.max(1, perimeterM * perimeterM))
    ).toFixed(3);

    const baseScore = scoreOutlineCandidate({
      distanceFromPinM,
      areaM2,
      compactness,
      use: feat.use
    });
    const profileBias = computeProfileBiasModifier({ distanceFromPinM, areaM2 }, activeProfile);
    const rankScore = +(baseScore + profileBias).toFixed(2);

    return {
      ...feat,
      areaM2,
      distanceFromPinM,
      perimeterM,
      edgeLengthsM,
      compactness,
      rankScore
    };
  });

  enriched.sort((a, b) => b.rankScore - a.rankScore);
  const capped = Number.isFinite(maxCandidates)
    ? enriched.slice(0, Math.max(1, maxCandidates))
    : enriched;

  const bestPrimaryId = capped[0]?.id;

  return capped.map((item, idx) => {
    const isPrimary = item.id === bestPrimaryId;
    const isGarageSized = item.areaM2 >= 18 && item.areaM2 <= 120 && item.distanceFromPinM <= 55;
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
      ? `${item.distanceFromPinM} m from pin · ${item.areaM2.toFixed(0)} m² footprint`
      : `${item.distanceFromPinM} m from pin · ${item.areaM2.toFixed(0)} m² secondary footprint`;

    return {
      ...item,
      rank: idx + 1,
      role,
      label,
      confidenceNote
    };
  });
}

// ---------------------------------------------------------------------------
// Deterministic Typology Rules & Seed Geometry Helpers (Zero AI / LLM)
// ---------------------------------------------------------------------------

function cross2D(prev: TriagePoint2D, curr: TriagePoint2D, next: TriagePoint2D): number {
  return (curr.x - prev.x) * (next.y - curr.y) - (curr.y - prev.y) * (next.x - curr.x);
}

export function detectReflexVertexIndices(outer: TriagePoint2D[]): number[] {
  const n = outer.length;
  if (n < 4) return [];
  const oriented = normalizeMetreWinding(outer, true);
  const indices: number[] = [];
  for (let i = 0; i < oriented.length; i++) {
    const prev = oriented[(i - 1 + oriented.length) % oriented.length];
    const curr = oriented[i];
    const next = oriented[(i + 1) % oriented.length];
    if (cross2D(prev, curr, next) < -0.05) {
      indices.push(i);
    }
  }
  return indices;
}

function pointToSegmentDistance(pt: TriagePoint2D, a: TriagePoint2D, b: TriagePoint2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) return Math.hypot(pt.x - a.x, pt.y - a.y);
  const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
  return Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy));
}

function isPointSafelyInsidePolygon(
  pt: TriagePoint2D,
  outer: TriagePoint2D[],
  minWallClearanceM = 0.25
): boolean {
  if (!isPointInPolygon(pt, outer)) return false;
  for (let i = 0; i < outer.length; i++) {
    const a = outer[i];
    const b = outer[(i + 1) % outer.length];
    if (pointToSegmentDistance(pt, a, b) < minWallClearanceM) {
      return false;
    }
  }
  return true;
}

/**
 * Deterministically splits an L-shaped / reflex footprint along its primary reflex corner
 * into two clean non-overlapping polygons (Main Wing + Secondary Wing).
 * Returns null if the polygon is convex or does not admit a clean valid split.
 */
export function splitReflexPolygonIntoWings(
  outer: TriagePoint2D[]
): [TriagePoint2D[], TriagePoint2D[]] | null {
  const oriented = normalizeMetreWinding(outer, true);
  const n = oriented.length;
  if (n < 6) return null;

  const reflexIndices = detectReflexVertexIndices(oriented);
  if (reflexIndices.length === 0) return null;

  const rIdx = reflexIndices[0];
  const prevIdx = (rIdx - 1 + n) % n;
  const nextIdx = (rIdx + 1) % n;
  const rPt = oriented[rIdx];
  const prevPt = oriented[prevIdx];
  const nextPt = oriented[nextIdx];

  const tryCutAlongRay = (dirX: number, dirY: number) => {
    const dLen = Math.hypot(dirX, dirY);
    if (dLen < 1e-4) return null;
    const ux = dirX / dLen;
    const uy = dirY / dLen;

    let bestHit: {
      edgeIdx: number;
      pt: TriagePoint2D;
      t: number;
    } | null = null;

    for (let eIdx = 0; eIdx < n; eIdx++) {
      // Skip edges directly incident to reflex corner
      if (eIdx === prevIdx || eIdx === rIdx) continue;
      const a = oriented[eIdx];
      const b = oriented[(eIdx + 1) % n];
      const sx = b.x - a.x;
      const sy = b.y - a.y;
      const denom = ux * sy - uy * sx;
      if (Math.abs(denom) < 1e-6) continue;
      const qpx = a.x - rPt.x;
      const qpy = a.y - rPt.y;
      const t = (qpx * sy - qpy * sx) / denom;
      const u = (qpx * uy - qpy * ux) / denom;
      if (t > 0.25 && u >= -1e-4 && u <= 1 + 1e-4) {
        if (!bestHit || t < bestHit.t) {
          bestHit = {
            edgeIdx: eIdx,
            pt: {
              x: +(rPt.x + t * ux).toFixed(3),
              y: +(rPt.y + t * uy).toFixed(3)
            },
            t
          };
        }
      }
    }

    if (!bestHit) return null;
    const hitNextIdx = (bestHit.edgeIdx + 1) % n;

    // Build Wing A: rPt -> ... -> edgeIdx -> hitPt
    const wingA: TriagePoint2D[] = [rPt];
    let cursor = nextIdx;
    let guard = 0;
    while (cursor !== hitNextIdx && guard++ < n + 2) {
      wingA.push(oriented[cursor]);
      cursor = (cursor + 1) % n;
    }
    const lastA = wingA[wingA.length - 1];
    if (Math.hypot(lastA.x - bestHit.pt.x, lastA.y - bestHit.pt.y) > 0.05) {
      wingA.push(bestHit.pt);
    }

    // Build Wing B: hitPt -> hitNextIdx -> ... -> rPt
    const wingB: TriagePoint2D[] = [bestHit.pt];
    cursor = hitNextIdx;
    guard = 0;
    while (cursor !== rIdx && guard++ < n + 2) {
      wingB.push(oriented[cursor]);
      cursor = (cursor + 1) % n;
    }
    const lastB = wingB[wingB.length - 1];
    if (Math.hypot(lastB.x - rPt.x, lastB.y - rPt.y) > 0.05) {
      wingB.push(rPt);
    }

    const cleanA = normalizeMetreWinding(simplifyNearColinearMetreRing(wingA, 0.04), true);
    const cleanB = normalizeMetreWinding(simplifyNearColinearMetreRing(wingB, 0.04), true);
    if (cleanA.length < 3 || cleanB.length < 3) return null;

    const totalOrig = Math.abs(computeSignedAreaM2(oriented));
    const areaA = Math.abs(computeSignedAreaM2(cleanA));
    const areaB = Math.abs(computeSignedAreaM2(cleanB));
    if (areaA < 4 || areaB < 4) return null;
    if (Math.abs(areaA + areaB - totalOrig) > Math.max(1.5, totalOrig * 0.03)) {
      return null;
    }

    // Prefer the split that leaves largest primary wing first and more rectangular shapes
    const primaryFirst: [TriagePoint2D[], TriagePoint2D[]] =
      areaA >= areaB ? [cleanA, cleanB] : [cleanB, cleanA];
    const minArea = Math.min(areaA, areaB);
    return { pair: primaryFirst, balanceScore: minArea / Math.max(1, totalOrig) };
  };

  // Candidate cut 1: continue incoming edge (prev -> rPt) forward across polygon
  const cut1 = tryCutAlongRay(rPt.x - prevPt.x, rPt.y - prevPt.y);
  // Candidate cut 2: continue outgoing edge (next -> rPt) backward across polygon
  const cut2 = tryCutAlongRay(rPt.x - nextPt.x, rPt.y - nextPt.y);

  if (!cut1 && !cut2) return null;
  if (cut1 && !cut2) return cut1.pair;
  if (!cut1 && cut2) return cut2.pair;
  return cut1!.balanceScore >= cut2!.balanceScore ? cut1!.pair : cut2!.pair;
}

function mapEngineEdgeTypeToTriage(type: EdgeType): TriageEdgeType {
  switch (type) {
    case 'outline':
      return 'eave';
    case 'verge':
    case 'rake':
      return 'gable';
    case 'wall':
      return 'wall';
    case 'apron':
    case 'ridge':
      return 'apron';
    default:
      return 'unclassified';
  }
}

function classifyEdgesForTypology(
  outer: TriagePoint2D[],
  typology: AerialTypologyTemplate,
  options?: {
    ridgeHintLocal?: { from: TriagePoint2D; to: TriagePoint2D } | null;
    lowEdgeIndex?: number;
  }
): EdgeType[] {
  const n = outer.length;
  if (n < 3) return [];

  if (typology === 'envelope_only') {
    return outer.map(() => 'unclassified');
  }

  if (typology === 'hipped' || typology === 'l_shape_hip') {
    return outer.map(() => 'outline');
  }

  const edgeVecs = outer.map((pt, idx) => {
    const next = outer[(idx + 1) % n];
    const dx = next.x - pt.x;
    const dy = next.y - pt.y;
    const len = Math.hypot(dx, dy) || 1;
    return { dx, dy, len, ux: dx / len, uy: dy / len };
  });

  if (typology === 'mono') {
    const longestIdx =
      options?.lowEdgeIndex !== undefined &&
      options.lowEdgeIndex >= 0 &&
      options.lowEdgeIndex < n
        ? options.lowEdgeIndex
        : edgeVecs.reduce((best, cur, idx, arr) => (cur.len > arr[best].len ? idx : best), 0);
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
    return edgeVecs.map((_, idx) => {
      if (idx === longestIdx) return 'outline';
      if (idx === oppositeIdx) return 'apron';
      return 'verge';
    });
  }

  // L-Shape Gable / T-Shape Villa: mark convex-to-convex wing end-caps as gable ('verge'),
  // while keeping edges touching reflex corners and main long sidewalls as eaves ('outline').
  if (typology === 'l_shape_gable' || typology === 't_shape') {
    const reflexSet = new Set(detectReflexVertexIndices(outer));
    if (reflexSet.size > 0) {
      const candidateEndCaps = edgeVecs
        .map((e, idx) => {
          const nextIdx = (idx + 1) % n;
          const touchesReflex = reflexSet.has(idx) || reflexSet.has(nextIdx);
          const prevEdge = edgeVecs[(idx - 1 + n) % n];
          const nextEdge = edgeVecs[nextIdx];
          const adjacentMeanLen = (prevEdge.len + nextEdge.len) / 2;
          return {
            idx,
            touchesReflex,
            len: e.len,
            shorterThanSides: e.len <= adjacentMeanLen * 1.05
          };
        })
        .filter((c) => !c.touchesReflex && c.shorterThanSides)
        .sort((a, b) => a.len - b.len);

      // L-shape gets up to 2 wing end-caps; T-shape gets up to 3 wing end-caps
      const maxGables = typology === 't_shape' ? 3 : 2;
      const selectedGables = new Set(
        candidateEndCaps.slice(0, maxGables).map((c) => c.idx)
      );
      if (selectedGables.size > 0 && n - selectedGables.size >= 2) {
        return edgeVecs.map((_, idx) => (selectedGables.has(idx) ? 'verge' : 'outline'));
      }
    }
  }

  // Simple Gable (and rectangular fallback for l_shape_gable / t_shape)
  let axis = { ux: 1, uy: 0 };
  if (options?.ridgeHintLocal) {
    const rx = options.ridgeHintLocal.to.x - options.ridgeHintLocal.from.x;
    const ry = options.ridgeHintLocal.to.y - options.ridgeHintLocal.from.y;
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

  const edges: EdgeType[] = edgeVecs.map((e) => {
    const parallelDot = Math.abs(e.ux * axis.ux + e.uy * axis.uy);
    return parallelDot >= 0.7 ? 'outline' : 'verge';
  });

  // Safety guarantee: never produce zero eaves
  if (edges.filter((t) => t === 'outline').length < 1) {
    const topTwo = [...edgeVecs]
      .map((e, idx) => ({ idx, len: e.len }))
      .sort((a, b) => b.len - a.len)
      .slice(0, 2)
      .map((item) => item.idx);
    const keep = new Set(topTwo);
    return edgeVecs.map((_, idx) => (keep.has(idx) ? 'outline' : 'verge'));
  }

  return edges;
}

function applyRidgeNudgeToSkeleton(
  skeleton: EnvelopeIntentBody['skeleton'],
  outer: TriagePoint2D[],
  ridgeOffsetM: number
): EnvelopeIntentBody['skeleton'] {
  if (Math.abs(ridgeOffsetM) < 0.02 || skeleton.length === 0) return skeleton;

  const ridgeLines = skeleton.filter((s) => s.type === 'ridge');
  if (ridgeLines.length === 0) return skeleton;

  // Use primary (longest) ridge direction for consistent perpendicular nudge
  const primaryRidge = [...ridgeLines].sort(
    (a, b) =>
      Math.hypot(b.to.x - b.from.x, b.to.y - b.from.y) -
      Math.hypot(a.to.x - a.from.x, a.to.y - a.from.y)
  )[0];
  const rdx = primaryRidge.to.x - primaryRidge.from.x;
  const rdy = primaryRidge.to.y - primaryRidge.from.y;
  const rLen = Math.hypot(rdx, rdy) || 1;
  // Normal pointing perpendicular to ridge (oriented consistently so +offset nudges North/West)
  let nx = -rdy / rLen;
  let ny = rdx / rLen;
  if (ny > 0 || (Math.abs(ny) < 1e-4 && nx > 0)) {
    nx = -nx;
    ny = -ny;
  }

  // Record original ridge endpoints -> shifted endpoints so connected hips/valleys snap cleanly
  const movedEndpointMap: Array<{ oldPt: TriagePoint2D; newPt: TriagePoint2D }> = [];

  const nudged = skeleton.map((seg) => {
    if (seg.type !== 'ridge') return seg;
    const candFrom = {
      x: +(seg.from.x + nx * ridgeOffsetM).toFixed(3),
      y: +(seg.from.y + ny * ridgeOffsetM).toFixed(3)
    };
    const candTo = {
      x: +(seg.to.x + nx * ridgeOffsetM).toFixed(3),
      y: +(seg.to.y + ny * ridgeOffsetM).toFixed(3)
    };
    const mid = { x: (candFrom.x + candTo.x) / 2, y: (candFrom.y + candTo.y) / 2 };
    if (!isPointSafelyInsidePolygon(mid, outer, 0.35)) {
      return seg;
    }
    movedEndpointMap.push({ oldPt: seg.from, newPt: candFrom });
    movedEndpointMap.push({ oldPt: seg.to, newPt: candTo });
    return {
      ...seg,
      from: candFrom,
      to: candTo
    };
  });

  if (movedEndpointMap.length === 0) return skeleton;

  const snapIfMoved = (pt: TriagePoint2D): TriagePoint2D => {
    const hit = movedEndpointMap.find(
      (m) => Math.hypot(m.oldPt.x - pt.x, m.oldPt.y - pt.y) < 0.08
    );
    return hit ? hit.newPt : pt;
  };

  return nudged.map((seg) => {
    if (seg.type === 'ridge') return seg;
    return {
      ...seg,
      from: snapIfMoved(seg.from),
      to: snapIfMoved(seg.to)
    };
  });
}

export interface ResolvedMetreBodySeed {
  outline: TriagePoint2D[];
  holes: TriagePoint2D[][];
  edges: Array<{ type: TriageEdgeType; eaveHeightM?: number }>;
  skeleton: EnvelopeIntentBody['skeleton'];
  planeCount: number;
  pitchedAreaM2: number;
  footprintAreaM2: number;
}

/**
 * Deterministically converts a metre-space polygon + typology template + pitch
 * into classified edges, straight-skeleton ridges/hips/valleys, and plane metrics.
 */
export function resolveTypologySeedForMetreBody(params: {
  outline: TriagePoint2D[];
  holes?: TriagePoint2D[][];
  typology: AerialTypologyTemplate;
  pitchDeg: number;
  eaveHeightM?: number;
  ridgeHintLocal?: { from: TriagePoint2D; to: TriagePoint2D } | null;
  ridgeOffsetM?: number;
  lowEdgeIndex?: number;
  levelId?: string;
}): ResolvedMetreBodySeed {
  const hasExplicitEaveHeight =
    typeof params.eaveHeightM === 'number' && Number.isFinite(params.eaveHeightM);
  const {
    outline,
    holes = [],
    typology,
    pitchDeg,
    eaveHeightM = 2.7,
    ridgeHintLocal,
    ridgeOffsetM = 0,
    lowEdgeIndex,
    levelId = 'level-1'
  } = params;

  const footprintAreaM2 = computePolygonAreaM2FromRings([outline, ...holes]);
  const cosPitch = Math.max(0.35, Math.cos((pitchDeg * Math.PI) / 180));
  const fallbackPitchedAreaM2 = +(footprintAreaM2 / cosPitch).toFixed(2);

  const engineEdgeTypes = classifyEdgesForTypology(outline, typology, {
    ridgeHintLocal,
    lowEdgeIndex
  });

  const triageEdges = engineEdgeTypes.map((et) => {
    const mapped = mapEngineEdgeTypeToTriage(et);
    return mapped === 'eave' && hasExplicitEaveHeight ? { type: mapped, eaveHeightM } : { type: mapped };
  });

  if (typology === 'envelope_only') {
    return {
      outline,
      holes,
      edges: triageEdges,
      skeleton: [],
      planeCount: 0,
      pitchedAreaM2: fallbackPitchedAreaM2,
      footprintAreaM2
    };
  }

  // Mono-pitch has 1 clean sloped plane and no interior ridge/hip/valley skeleton
  if (typology === 'mono') {
    return {
      outline,
      holes,
      edges: triageEdges,
      skeleton: [],
      planeCount: 1,
      pitchedAreaM2: fallbackPitchedAreaM2,
      footprintAreaM2
    };
  }

  // Explicit user ridge hint on simple 4-vertex gable keeps exact user ridge vector
  if (typology === 'gable' && ridgeHintLocal && outline.length === 4) {
    const baseSkel: EnvelopeIntentBody['skeleton'] = [
      {
        type: 'ridge',
        from: ridgeHintLocal.from,
        to: ridgeHintLocal.to,
        confidence: 0.85,
        source: 'labeled'
      }
    ];
    const skeleton = applyRidgeNudgeToSkeleton(baseSkel, outline, ridgeOffsetM);
    return {
      outline,
      holes,
      edges: triageEdges,
      skeleton,
      planeCount: 2,
      pitchedAreaM2: fallbackPitchedAreaM2,
      footprintAreaM2
    };
  }

  // Run deterministic wavefront straight skeleton + face builder from ExactRoofing engine
  try {
    const baseLevel = createRoofLevel(1, 'Seed', eaveHeightM, outline, engineEdgeTypes);
    const engineOutline: RoofOutline = {
      ...baseLevel.outline,
      levelId,
      holes: holes.map((hRing, hIdx) => ({
        id: `${levelId}-hole-${hIdx + 1}`,
        points: hRing.map((p) => ({ x: p.x, y: p.y })),
        edges: hRing.map((p, eIdx) => {
          const next = hRing[(eIdx + 1) % hRing.length];
          return {
            id: `edge-${levelId}-hole-${hIdx + 1}-${eIdx + 1}`,
            from: { x: p.x, y: p.y },
            to: { x: next.x, y: next.y },
            type: 'outline' as EdgeType,
            eaveHeightM,
            levelId
          };
        })
      }))
    };

    const solvedLines: SkeletonLine[] = generateSkeletonLines(engineOutline);
    let skeleton: EnvelopeIntentBody['skeleton'] = solvedLines
      .filter(
        (s): s is SkeletonLine & { suggestedType: TriageSkeletonType } =>
          s.suggestedType === 'ridge' ||
          s.suggestedType === 'hip' ||
          s.suggestedType === 'valley'
      )
      .map((s) => ({
        type: s.suggestedType,
        from: { x: +s.from.x.toFixed(3), y: +s.from.y.toFixed(3) },
        to: { x: +s.to.x.toFixed(3), y: +s.to.y.toFixed(3) },
        confidence: 0.86,
        source: 'geometric' as const
      }));

    if (typology === 'gable' && ridgeHintLocal && skeleton.length === 0) {
      skeleton = [
        {
          type: 'ridge',
          from: ridgeHintLocal.from,
          to: ridgeHintLocal.to,
          confidence: 0.8,
          source: 'labeled'
        }
      ];
    }

    skeleton = applyRidgeNudgeToSkeleton(skeleton, outline, ridgeOffsetM);

    const engineSkel: SkeletonLine[] = skeleton.map((s, idx) => ({
      id: `seed-skel-${idx + 1}`,
      from: { x: s.from.x, y: s.from.y },
      to: { x: s.to.x, y: s.to.y },
      suggestedType: s.type,
      levelId
    }));

    const builtFaces = buildFacesFromClassification(
      [
        {
          ...baseLevel,
          id: levelId,
          outline: engineOutline,
          skeleton: engineSkel
        }
      ],
      [],
      pitchDeg
    );

    const planeCount =
      builtFaces.planes.length > 0
        ? builtFaces.planes.length
        : Math.max(2, engineEdgeTypes.filter((t) => t === 'outline').length);

    return {
      outline,
      holes,
      edges: triageEdges,
      skeleton,
      planeCount,
      pitchedAreaM2: fallbackPitchedAreaM2,
      footprintAreaM2
    };
  } catch {
    return {
      outline,
      holes,
      edges: triageEdges,
      skeleton: [],
      planeCount: Math.max(2, engineEdgeTypes.filter((t) => t === 'outline').length),
      pitchedAreaM2: fallbackPitchedAreaM2,
      footprintAreaM2
    };
  }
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

interface PreparedBodyWithGeo {
  body: EnvelopeIntentBody;
  originLatLng: LatLng;
  boundsM: { minX: number; minY: number };
  planeCount: number;
  pitchedAreaM2: number;
  hasReflexCorners: boolean;
  hasDetectedVoids: boolean;
}

function projectCustomVoidsToMetreHoles(
  customVoidsLatLng: LatLng[][] | undefined,
  outerMetre: TriagePoint2D[],
  originLatLng: LatLng,
  boundsM: { minX: number; minY: number }
): TriagePoint2D[][] {
  if (!customVoidsLatLng || customVoidsLatLng.length === 0) return [];
  const holes: TriagePoint2D[][] = [];
  for (const ring of customVoidsLatLng) {
    if (ring.length < 3) continue;
    const projected = normalizeMetreWinding(
      simplifyNearColinearMetreRing(
        stripClosedDuplicateVertex(ring, 1e-7).map((p) => {
          const m = projectLatLngToMetres(p, originLatLng);
          return {
            x: +(m.x - boundsM.minX).toFixed(3),
            y: +(m.y - boundsM.minY).toFixed(3)
          };
        })
      ),
      false
    );
    if (projected.length < 3) continue;
    const centroid = {
      x: projected.reduce((s, p) => s + p.x, 0) / projected.length,
      y: projected.reduce((s, p) => s + p.y, 0) / projected.length
    };
    if (isPointInPolygon(centroid, outerMetre)) {
      holes.push(projected);
    }
  }
  return holes;
}

function buildPreparedBodies(options: BuildAerialEnvelopeOptions): {
  prepared: PreparedBodyWithGeo[];
  orderedCandidates: ClassifiedOutlineCandidate[];
  usingCustomTrace: boolean;
} {
  const {
    selectedCandidates,
    primaryCandidateId,
    customTraceLatLng,
    ridgeHintLatLng,
    pitchDeg,
    typology,
    eaveHeightM = 2.7,
    refinement
  } = options;

  const usingCustomTrace = Boolean(customTraceLatLng && customTraceLatLng.length >= 3);
  const orderedCandidates = [...selectedCandidates].sort((a, b) => {
    if (a.id === primaryCandidateId) return -1;
    if (b.id === primaryCandidateId) return 1;
    return b.areaM2 - a.areaM2;
  });

  const ridgeOffsetM = refinement?.ridgeOffsetM ?? 0;
  const splitWing = Boolean(refinement?.splitWing);
  const ignoreVoids = Boolean(refinement?.ignoreVoids);
  const customVoidsLatLng = refinement?.customVoidsLatLng;
  const lowEdgeIndex = refinement?.lowEdgeIndex;

  const solveRingsEntry = (params: {
    id: string;
    label: string;
    candidateId?: string;
    ringsLatLng: LatLng[][];
    confidence: number;
    allowRidgeHint: boolean;
  }): PreparedBodyWithGeo[] => {
    const converted = convertLatLngRingsToNormalizedMetres(params.ringsLatLng);
    const detectedHoles = converted.rings.slice(1);
    const customHoles = projectCustomVoidsToMetreHoles(
      customVoidsLatLng,
      converted.rings[0],
      converted.originLatLng,
      converted.boundsM
    );
    const activeHoles = ignoreVoids ? customHoles : [...detectedHoles, ...customHoles];
    const hasDetectedVoids = detectedHoles.length > 0 || customHoles.length > 0;
    const reflexList = detectReflexVertexIndices(converted.rings[0]);
    const hasReflexCorners = reflexList.length > 0;

    const localRidge =
      params.allowRidgeHint && ridgeHintLatLng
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

    if (splitWing && hasReflexCorners && typology !== 'envelope_only') {
      const wings = splitReflexPolygonIntoWings(converted.rings[0]);
      if (wings) {
        const wingTypology: AerialTypologyTemplate =
          typology === 'l_shape_hip' || typology === 'hipped'
            ? 'hipped'
            : typology === 'mono'
            ? 'mono'
            : 'gable';

        return wings.map((wingPts, wingIdx) => {
          const wingHoles = activeHoles.filter((h) => {
            const c = {
              x: h.reduce((s, p) => s + p.x, 0) / h.length,
              y: h.reduce((s, p) => s + p.y, 0) / h.length
            };
            return isPointInPolygon(c, wingPts);
          });
          const resolved = resolveTypologySeedForMetreBody({
            outline: wingPts,
            holes: wingHoles,
            typology: wingTypology,
            pitchDeg,
            eaveHeightM,
            ridgeHintLocal: wingIdx === 0 ? localRidge : null,
            ridgeOffsetM: wingIdx === 0 ? ridgeOffsetM : 0,
            lowEdgeIndex: wingIdx === 0 ? lowEdgeIndex : undefined,
            levelId: `level-wing-${wingIdx + 1}`
          });
          return {
            body: {
              id: `${params.id}-wing-${wingIdx + 1}`,
              label: wingIdx === 0 ? `${params.label} · Wing A` : `${params.label} · Wing B`,
              candidateId: params.candidateId,
              included: true,
              outline: resolved.outline,
              holes: resolved.holes,
              edges: resolved.edges,
              skeleton: resolved.skeleton,
              pitchDeg,
              areaM2: resolved.footprintAreaM2,
              confidence: params.confidence
            },
            originLatLng: converted.originLatLng,
            boundsM: converted.boundsM,
            planeCount: resolved.planeCount,
            pitchedAreaM2: resolved.pitchedAreaM2,
            hasReflexCorners,
            hasDetectedVoids
          };
        });
      }
    }

    const resolved = resolveTypologySeedForMetreBody({
      outline: converted.rings[0],
      holes: activeHoles,
      typology,
      pitchDeg,
      eaveHeightM,
      ridgeHintLocal: localRidge,
      ridgeOffsetM,
      lowEdgeIndex,
      levelId: params.id
    });

    return [
      {
        body: {
          id: params.id,
          label: params.label,
          candidateId: params.candidateId,
          included: true,
          outline: resolved.outline,
          holes: resolved.holes,
          edges: resolved.edges,
          skeleton: resolved.skeleton,
          pitchDeg,
          areaM2: resolved.footprintAreaM2,
          confidence: params.confidence
        },
        originLatLng: converted.originLatLng,
        boundsM: converted.boundsM,
        planeCount: resolved.planeCount,
        pitchedAreaM2: resolved.pitchedAreaM2,
        hasReflexCorners,
        hasDetectedVoids
      }
    ];
  };

  if (usingCustomTrace && customTraceLatLng) {
    return {
      prepared: solveRingsEntry({
        id: 'aerial-custom-1',
        label: 'Traced Main Roof',
        ringsLatLng: [customTraceLatLng],
        confidence: 0.72,
        allowRidgeHint: true
      }),
      orderedCandidates,
      usingCustomTrace: true
    };
  }

  const prepared: PreparedBodyWithGeo[] = [];
  orderedCandidates.forEach((cand, idx) => {
    const entries = solveRingsEntry({
      id: `aerial-${cand.id}`,
      label: idx === 0 ? 'Main Roof (LINZ)' : cand.label || `Secondary Roof ${idx + 1}`,
      candidateId: cand.id,
      ringsLatLng: cand.ringsLatLng,
      confidence: 0.84,
      allowRidgeHint: idx === 0
    });
    prepared.push(...entries);
  });

  return {
    prepared,
    orderedCandidates,
    usingCustomTrace: false
  };
}

/**
 * Generates live LatLng vector overlays (ridges, hips, valleys, eave/gable edges)
 * and Footprint vs Pitched m2 KPIs directly inside LinzAerialModal using the same
 * deterministic geometry rules that feed ExactRoofing.
 */
export function computeAerialSeedPreview(
  options: Omit<
    BuildAerialEnvelopeOptions,
    'windZone' | 'profileFamily' | 'imageryAttribution' | 'centerLatLng'
  >
): AerialSeedPreview {
  const hasTrace = Boolean(options.customTraceLatLng && options.customTraceLatLng.length >= 3);
  if (!hasTrace && options.selectedCandidates.length === 0) {
    return {
      segments: [],
      edges: [],
      footprintAreaM2: 0,
      pitchedSurfaceAreaM2: 0,
      planeCount: 0,
      bodyCount: 0,
      hasReflexCorners: false,
      hasDetectedVoids: false
    };
  }

  const { prepared } = buildPreparedBodies({
    ...options,
    centerLatLng: { lat: -36.8585, lng: 174.7633 },
    windZone: 'M',
    profileFamily: 'corrugate',
    imageryAttribution: 'LINZ'
  });

  const segments: AerialSeedPreviewSegment[] = [];
  const edges: AerialSeedPreviewEdge[] = [];
  let footprintAreaM2 = 0;
  let pitchedSurfaceAreaM2 = 0;
  let planeCount = 0;
  let hasReflexCorners = false;
  let hasDetectedVoids = false;

  prepared.forEach((entry) => {
    footprintAreaM2 += entry.body.areaM2 ?? 0;
    pitchedSurfaceAreaM2 += entry.pitchedAreaM2;
    planeCount += entry.planeCount;
    if (entry.hasReflexCorners) hasReflexCorners = true;
    if (entry.hasDetectedVoids) hasDetectedVoids = true;

    entry.body.skeleton.forEach((seg) => {
      segments.push({
        type: seg.type,
        from: localMetreToLatLng(seg.from, entry.originLatLng, entry.boundsM),
        to: localMetreToLatLng(seg.to, entry.originLatLng, entry.boundsM)
      });
    });

    const pts = entry.body.outline;
    pts.forEach((pt, idx) => {
      const next = pts[(idx + 1) % pts.length];
      edges.push({
        type: entry.body.edges[idx]?.type ?? 'unclassified',
        from: localMetreToLatLng(pt, entry.originLatLng, entry.boundsM),
        to: localMetreToLatLng(next, entry.originLatLng, entry.boundsM)
      });
    });
  });

  return {
    segments,
    edges,
    footprintAreaM2: +footprintAreaM2.toFixed(1),
    pitchedSurfaceAreaM2: +pitchedSurfaceAreaM2.toFixed(1),
    planeCount,
    bodyCount: prepared.length,
    hasReflexCorners,
    hasDetectedVoids
  };
}

export function buildAerialEnvelopeIntent(options: BuildAerialEnvelopeOptions): EnvelopeIntent {
  const {
    centerLatLng,
    address,
    pitchDeg,
    typology,
    windZone,
    profileFamily,
    eaveHeightM = 2.7,
    ventedRidge = 'none',
    searchRadiusM,
    imageryAttribution
  } = options;

  const { prepared, orderedCandidates, usingCustomTrace } = buildPreparedBodies(options);

  if (prepared.length === 0) {
    throw new Error('Select at least one building outline or trace a roof footprint.');
  }

  const bodies = prepared.map((p) => p.body);
  const selectedIds = usingCustomTrace
    ? ['manual-trace']
    : orderedCandidates.map((c) => c.id);
  const totalFootprintM2 = bodies.reduce((s, b) => s + (b.areaM2 ?? 0), 0);
  const totalPitchedM2 = prepared.reduce((s, p) => s + p.pitchedAreaM2, 0);

  const vintage = extractOutlineVintageSummary(orderedCandidates);
  const warnings: string[] = [
    `Pitch assumed (${pitchDeg} °) — confirm on site or from architectural plans. Not survey accurate.`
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
      assumedPitchDeg: pitchDeg,
      typology,
      footprintAreaM2: +totalFootprintM2.toFixed(1),
      pitchedSurfaceAreaM2: +totalPitchedM2.toFixed(1),
      ...(searchRadiusM !== undefined ? { searchRadiusM } : {}),
      baselineBodies: bodies.map((b) => ({
        id: b.id,
        ...(b.candidateId ? { candidateId: b.candidateId } : {}),
        ...(b.label ? { label: b.label } : {}),
        outline: b.outline.map((pt) => ({ x: pt.x, y: pt.y })),
        holes: b.holes.map((h) => h.map((pt) => ({ x: pt.x, y: pt.y })))
      })),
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
        text: `LINZ Aerial Intake (${usingCustomTrace ? 'Manual Trace' : 'Layer 101290'} · ${totalFootprintM2.toFixed(1)} m² footprint · ${totalPitchedM2.toFixed(1)} m² pitched @ ${pitchDeg} ° assumed)`
      }
    ],
    blockers: []
  };
}

export function compareAerialVsPlanArea(
  aerialFootprintM2: number,
  planAreaM2: number,
  assumedPitchDeg = 25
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
      ? `Aerial estimate (${aerialPitchAdjustedM2} m² sloped) aligns within ${deltaPct}% of architectural plans (${planAreaM2.toFixed(1)} m²).`
      : `Plan/Takeoff (${planAreaM2.toFixed(1)} m²) differs by ${deltaM2 > 0 ? '+' : ''}${deltaM2} m² (${deltaPct}%) from pitch-adjusted aerial (${aerialPitchAdjustedM2} m²). Confirm garage/veranda scope before replacing.`;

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

/**
 * Prevents redundant LINZ Layer 101290 queries on minor pin nudges or pan jitter.
 */
export function shouldRequeryOutlinesOnPinMove(
  lastQueriedPin: LatLng | null | undefined,
  nextPin: LatLng,
  thresholdM = 12
): boolean {
  if (!lastQueriedPin) return true;
  return haversineDistanceM(lastQueriedPin, nextPin) >= thresholdM;
}

/**
 * Validates whether a cached project geocode coordinate can be reused without re-geocoding.
 * Enforces the 30-day Maps Service Specific Terms geospatial caching limit.
 */
export function isProjectGeocodeCacheFresh(
  cache:
    | {
        lat: number;
        lng: number;
        formattedAddress?: string;
        sourceAddressQuery?: string;
        cachedAt?: string;
      }
    | null
    | undefined,
  currentAddress: string,
  maxAgeDays = 30
): boolean {
  if (!cache || !Number.isFinite(cache.lat) || !Number.isFinite(cache.lng) || !cache.cachedAt) {
    return false;
  }
  const cachedMs = Date.parse(cache.cachedAt);
  if (!Number.isFinite(cachedMs)) return false;
  const ageDays = (Date.now() - cachedMs) / (1000 * 60 * 60 * 24);
  if (ageDays < 0 || ageDays > maxAgeDays) return false;

  const norm = (s?: string) => (s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const target = norm(currentAddress);
  if (!target) return true;
  return (
    norm(cache.sourceAddressQuery) === target ||
    norm(cache.formattedAddress) === target ||
    norm(cache.formattedAddress).includes(target) ||
    target.includes(norm(cache.formattedAddress))
  );
}

/**
 * Resolves the clean default primary-only selection from ranked LINZ outline candidates.
 */
export function resolvePrimaryOutlineSelection(candidates: ClassifiedOutlineCandidate[]): {
  primaryId: string | null;
  primaryCandidate: ClassifiedOutlineCandidate | null;
  includedIds: string[];
  nearbyCandidates: ClassifiedOutlineCandidate[];
} {
  if (candidates.length === 0) {
    return {
      primaryId: null,
      primaryCandidate: null,
      includedIds: [],
      nearbyCandidates: []
    };
  }
  const primary = candidates.find((c) => c.role === 'primary_main') || candidates[0];
  return {
    primaryId: primary.id,
    primaryCandidate: primary,
    includedIds: [primary.id],
    nearbyCandidates: candidates.filter((c) => c.id !== primary.id)
  };
}

