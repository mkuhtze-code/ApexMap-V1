/**
 * Flashing drawing controlled set.
 *
 * Every drawing is generated from the saved flashing profile geometry
 * (segments and millimetre lengths). There is no second geometry copy.
 * Sign-off is stored per preset in browser storage with who, when, comment
 * and the geometry signature. A geometry change makes the old sign-off stale,
 * so the drawing goes back to "not reviewed" until it is approved again.
 */
import type { FlashingProfile } from '../types/crm';
import { segmentsToGeometryPoints } from './flashingDrawingEngine';

export const FLASHING_DRAWING_SIGNOFFS_STORAGE_KEY = 'apexmap.flashingDrawingSignOffs.v1';
export const OPEN_FLASHING_DRAWINGS_EVENT = 'archtech-open-flashing-drawings';

export type FlashingDrawingStatus = 'not reviewed' | 'approved' | 'rejected';

export interface FlashingDrawingSignOff {
  profileId: string;
  status: 'approved' | 'rejected';
  comment: string;
  reviewedBy: string;
  reviewedAt: string;
  geometrySignature: string;
}

export type FlashingDrawingSignOffMap = Record<string, FlashingDrawingSignOff>;

export interface FlashingDrawingReview {
  status: FlashingDrawingStatus;
  signOff?: FlashingDrawingSignOff;
  comment: string;
  reviewedBy: string;
  reviewedAt: string;
  /** True when an earlier sign-off exists but the profile geometry has changed. */
  geometryChanged: boolean;
}

export interface FlashingDrawingDecision {
  status: 'approved' | 'rejected';
  comment?: string;
  reviewedBy: string;
  reviewedAt?: string | Date;
}

export const FLASHING_DRAWING_PLACEHOLDER_TEXT = 'Drawing awaiting sign-off';

export interface FlashingDrawingPoint {
  x: number;
  y: number;
}

export interface FlashingDrawingDimension {
  segIndex: number;
  label: string;
  lengthMm: number;
  text: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  labelX: number;
  labelY: number;
  labelAngleDeg: number;
  isShort: boolean;
}

export interface FlashingDrawingBendLabel {
  vertexIndex: number;
  angleDeg: number;
  x: number;
  y: number;
  text: string;
}

export interface FlashingDrawingModel {
  profileId: string;
  code: string;
  title: string;
  category: string;
  description: string;
  scaleDenominator: number;
  scaleLabel: string;
  viewBoxWidth: number;
  viewBoxHeight: number;
  profileWidthMm: number;
  profileHeightMm: number;
  points: FlashingDrawingPoint[];
  outlinePath: string;
  dimensions: FlashingDrawingDimension[];
  bends: FlashingDrawingBendLabel[];
  developedBlankWidthMm: number | null;
  girthTier: string;
  material: string;
  notes: string;
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/** Small printable code for a preset or profile. Derived from the id. */
export function flashingDrawingCode(profile: Pick<FlashingProfile, 'id'>): string {
  const raw = String(profile.id || 'flashing')
    .trim()
    .replace(/^preset[-_]/i, '')
    .replace(/^custom[-_]/i, '');
  const code = raw
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((part) => part.toUpperCase())
    .join('-');
  return code || 'FLASHING';
}

/** Stable geometry signature from the profile segments (lengths, bends, kinds). */
export function flashingGeometrySignature(profile: FlashingProfile): string {
  const geometry = (profile.segments || []).map((segment) => ({
    lengthMm: round(Number(segment.lengthMm) || 0, 3),
    angleDeg: round(Number(segment.angleDeg) || 0, 3),
    turnDirection: segment.turnDirection === -1 ? -1 : 1,
    kind: segment.kind || 'leg',
    hemGapMm: segment.hemGapMm === undefined ? null : round(Number(segment.hemGapMm) || 0, 3),
    taper: segment.taper
      ? {
          startWidthMm: round(Number(segment.taper.startWidthMm) || 0, 3),
          endWidthMm: round(Number(segment.taper.endWidthMm) || 0, 3)
        }
      : null
  }));
  const points = Array.isArray(profile.geometryPointsMm)
    ? profile.geometryPointsMm.map((point) => ({
        x: round(Number(point.x) || 0, 3),
        y: round(Number(point.y) || 0, 3)
      }))
    : null;
  const text = JSON.stringify({ geometry, points });
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `fg-${hash.toString(16).padStart(8, '0')}`;
}

export function emptyFlashingDrawingSignOffs(): FlashingDrawingSignOffMap {
  return {};
}

export function loadFlashingDrawingSignOffs(
  storage?: Pick<Storage, 'getItem'> | null
): FlashingDrawingSignOffMap {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    const raw = store?.getItem(FLASHING_DRAWING_SIGNOFFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: FlashingDrawingSignOffMap = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
      const row = value as Record<string, unknown>;
      if (row.status !== 'approved' && row.status !== 'rejected') continue;
      result[key] = {
        profileId: typeof row.profileId === 'string' ? row.profileId : key,
        status: row.status,
        comment: typeof row.comment === 'string' ? row.comment : '',
        reviewedBy: typeof row.reviewedBy === 'string' ? row.reviewedBy : '',
        reviewedAt: typeof row.reviewedAt === 'string' ? row.reviewedAt : '',
        geometrySignature: typeof row.geometrySignature === 'string' ? row.geometrySignature : ''
      };
    }
    return result;
  } catch {
    return {};
  }
}

export function saveFlashingDrawingSignOffs(
  signOffs: FlashingDrawingSignOffMap,
  storage?: Pick<Storage, 'setItem'> | null
): boolean {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store) return false;
    store.setItem(FLASHING_DRAWING_SIGNOFFS_STORAGE_KEY, JSON.stringify(signOffs));
    return true;
  } catch {
    return false;
  }
}

/** Current review state. A sign-off for older geometry counts as not reviewed. */
export function reviewFlashingDrawing(
  profile: FlashingProfile,
  signOffs: FlashingDrawingSignOffMap
): FlashingDrawingReview {
  const signOff = signOffs?.[profile.id];
  if (!signOff) {
    return {
      status: 'not reviewed',
      comment: '',
      reviewedBy: '',
      reviewedAt: '',
      geometryChanged: false
    };
  }
  const currentSignature = flashingGeometrySignature(profile);
  if (signOff.geometrySignature !== currentSignature) {
    return {
      status: 'not reviewed',
      signOff,
      comment: signOff.comment,
      reviewedBy: signOff.reviewedBy,
      reviewedAt: signOff.reviewedAt,
      geometryChanged: true
    };
  }
  return {
    status: signOff.status,
    signOff,
    comment: signOff.comment,
    reviewedBy: signOff.reviewedBy,
    reviewedAt: signOff.reviewedAt,
    geometryChanged: false
  };
}

/** Add an approve or reject decision for the current profile geometry. */
export function recordFlashingDrawingDecision(
  profile: FlashingProfile,
  signOffs: FlashingDrawingSignOffMap,
  decision: FlashingDrawingDecision
): FlashingDrawingSignOffMap {
  const reviewedAt =
    decision.reviewedAt instanceof Date
      ? decision.reviewedAt.toISOString()
      : typeof decision.reviewedAt === 'string' && decision.reviewedAt
      ? decision.reviewedAt
      : new Date().toISOString();
  return {
    ...(signOffs || {}),
    [profile.id]: {
      profileId: profile.id,
      status: decision.status,
      comment: (decision.comment || '').trim(),
      reviewedBy: decision.reviewedBy || 'Owner',
      reviewedAt,
      geometrySignature: flashingGeometrySignature(profile)
    }
  };
}

export function countDrawingsAwaitingSignOff(
  profiles: FlashingProfile[],
  signOffs: FlashingDrawingSignOffMap
): number {
  return (profiles || []).filter(
    (profile) => reviewFlashingDrawing(profile, signOffs).status !== 'approved'
  ).length;
}

/** Text used by the schedule and PDF when a drawing is not approved. */
export function flashingDrawingPlaceholder(
  profile: Pick<FlashingProfile, 'id' | 'name'>
): {
  code: string;
  title: string;
  text: string;
  line: string;
} {
  const code = flashingDrawingCode(profile);
  return {
    code,
    title: profile.name,
    text: FLASHING_DRAWING_PLACEHOLDER_TEXT,
    line: `${code} · ${FLASHING_DRAWING_PLACEHOLDER_TEXT}`
  };
}

function profilePoints(profile: FlashingProfile): FlashingDrawingPoint[] {
  if (
    Array.isArray(profile.geometryPointsMm) &&
    profile.geometryPointsMm.length === (profile.segments?.length || 0) + 1
  ) {
    return profile.geometryPointsMm.map((point) => ({ x: point.x, y: point.y }));
  }
  return segmentsToGeometryPoints(profile.segments || [], { x: 0, y: 0 }).map((point) => ({
    x: point.x,
    y: point.y
  }));
}

function normalizeAngleDeg(angle: number): number {
  let next = angle;
  while (next > 180) next -= 360;
  while (next <= -180) next += 360;
  return next;
}

/**
 * Build the clean profile section drawing model from the profile geometry.
 * Units are millimetres. Dimensions are labelled for every leg.
 */
export function buildFlashingDrawingModel(profile: FlashingProfile): FlashingDrawingModel {
  const rawPoints = profilePoints(profile);
  const minX = Math.min(...rawPoints.map((p) => p.x));
  const maxX = Math.max(...rawPoints.map((p) => p.x));
  const minY = Math.min(...rawPoints.map((p) => p.y));
  const maxY = Math.max(...rawPoints.map((p) => p.y));
  const rawW = Math.max(1, maxX - minX);
  const rawH = Math.max(1, maxY - minY);
  const longest = Math.max(rawW, rawH);
  const scaleDenominator = longest <= 500 ? 2 : 5;
  const pad = 72;
  const viewBoxWidth = Math.max(280, round(rawW + pad * 2, 1));
  const viewBoxHeight = Math.max(190, round(rawH + pad * 2, 1));
  const offsetX = (viewBoxWidth - rawW) / 2 - minX;
  const offsetY = (viewBoxHeight - rawH) / 2 + maxY;
  const points: FlashingDrawingPoint[] = rawPoints.map((point) => ({
    x: round(point.x + offsetX, 2),
    y: round(offsetY - point.y, 2)
  }));
  const centroid = {
    x: points.reduce((sum, p) => sum + p.x, 0) / Math.max(1, points.length),
    y: points.reduce((sum, p) => sum + p.y, 0) / Math.max(1, points.length)
  };

  const outlinePath = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`)
    .join(' ');

  const dimensions: FlashingDrawingDimension[] = [];
  const segments = profile.segments || [];
  for (let i = 0; i < segments.length; i += 1) {
    const p1 = points[i];
    const p2 = points[i + 1];
    if (!p1 || !p2) continue;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const screenLen = Math.hypot(dx, dy) || 1;
    let nx = -dy / screenLen;
    let ny = dx / screenLen;
    const midX = (p1.x + p2.x) / 2;
    const midY = (p1.y + p2.y) / 2;
    // Put dimensions on the outside of the section, away from the centroid.
    if ((midX - centroid.x) * nx + (midY - centroid.y) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    const lengthMm = round(Number(segments[i].lengthMm) || 0, 1);
    const isShort = lengthMm < 35;
    const offset = isShort ? 28 : 18;
    const x1 = round(p1.x + nx * offset, 2);
    const y1 = round(p1.y + ny * offset, 2);
    const x2 = round(p2.x + nx * offset, 2);
    const y2 = round(p2.y + ny * offset, 2);
    const leader = isShort ? 12 : 3;
    const labelX = round(midX + nx * (offset + leader), 2);
    const labelY = round(midY + ny * (offset + leader), 2);
    let labelAngleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (labelAngleDeg > 90 || labelAngleDeg < -90) labelAngleDeg += 180;
    dimensions.push({
      segIndex: i,
      label: `L${i + 1}`,
      lengthMm,
      text: `${lengthMm} mm`,
      x1,
      y1,
      x2,
      y2,
      labelX,
      labelY,
      labelAngleDeg: round(normalizeAngleDeg(labelAngleDeg), 1),
      isShort
    });
  }

  const bends: FlashingDrawingBendLabel[] = [];
  for (let i = 1; i < points.length - 1; i += 1) {
    const vertex = points[i];
    const angle = round(Number(segments[i - 1]?.angleDeg) || 0, 0);
    if (angle <= 0 || angle >= 180) continue;
    const vx = vertex.x - centroid.x;
    const vy = vertex.y - centroid.y;
    const len = Math.hypot(vx, vy) || 1;
    bends.push({
      vertexIndex: i,
      angleDeg: angle,
      x: round(vertex.x + (vx / len) * 18, 2),
      y: round(vertex.y + (vy / len) * 18, 2),
      text: `${angle} °`
    });
  }

  return {
    profileId: profile.id,
    code: flashingDrawingCode(profile),
    title: profile.name,
    category: profile.category || 'Flashing',
    description: profile.notes || '',
    scaleDenominator,
    scaleLabel: `1:${scaleDenominator}`,
    viewBoxWidth,
    viewBoxHeight,
    profileWidthMm: round(rawW, 1),
    profileHeightMm: round(rawH, 1),
    points,
    outlinePath,
    dimensions,
    bends,
    developedBlankWidthMm: profile.developedBlankWidthMm ?? null,
    girthTier: profile.girthTier || '—',
    material: profile.material || '—',
    notes: profile.notes || ''
  };
}
