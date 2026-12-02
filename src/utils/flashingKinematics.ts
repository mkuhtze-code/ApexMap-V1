/**
 * Anchored Kinematics, Taper Schema & Paint Single-Source-of-Truth for Flashings
 *
 * Design guarantees:
 * 1. Vertex 0 (start of leg 1) is the kinematic anchor in world space.
 * 2. Editing leg `i` length translates ONLY vertices `i+1..n` purely along leg `i`'s unit direction;
 *    all bend angles and vertices `0..i` stay unchanged.
 * 3. Editing bend `i` angle or turn direction rotates ONLY subchain `i+2..n` rigidly around
 *    bend vertex `i+1`; vertices `0..i+1` (legs `0..i`) never move or torque in world space.
 * 4. Paint side canonicalizes cleanly to `'outside' | 'inside'` and 2D/3D normals align identically.
 * 5. Unified per-segment taper schema `{ startWidthMm, endWidthMm } | null` with explicit validation.
 */

import {
  CanonicalPaintSide,
  FlashingProfile,
  FlashingSegment,
  FlashingSegmentKind,
  PaintSide,
  SegmentTaper
} from '../types/crm';

export interface KinematicPoint2D {
  x: number;
  y: number;
}

export const DEFAULT_PROFILE_ORIGIN: KinematicPoint2D = { x: 50, y: 150 };
export const MIN_LEG_WIDTH_MM = 5;
export const MAX_LEG_WIDTH_MM = 3000;

/**
 * Single source of truth for paint side normalization.
 * Maps legacy 'left' -> 'outside' and 'right' -> 'inside'.
 */
export function normalizePaintSide(side?: PaintSide | null): CanonicalPaintSide {
  return side === 'inside' || side === 'right' ? 'inside' : 'outside';
}

/**
 * Returns the start-end width (mm) for a flashing segment, reconciling unified `taper` and `lengthMm`.
 */
export function getSegmentStartWidthMm(seg: Pick<FlashingSegment, 'lengthMm' | 'taper'>): number {
  const raw = seg.taper ? seg.taper.startWidthMm : seg.lengthMm;
  return Number.isFinite(raw) ? Number(raw) : Number(seg.lengthMm) || 0;
}

/**
 * Returns the far/end width (mm) for a flashing segment, reading canonical `taper` or legacy `endLengthMm`.
 */
export function getSegmentEndWidthMm(
  seg: Pick<FlashingSegment, 'lengthMm' | 'taper' | 'endLengthMm'>
): number {
  if (seg.taper && Number.isFinite(seg.taper.endWidthMm)) {
    return Number(seg.taper.endWidthMm);
  }
  if (typeof seg.endLengthMm === 'number' && Number.isFinite(seg.endLengthMm)) {
    return Number(seg.endLengthMm);
  }
  return Number(seg.lengthMm) || 0;
}

/**
 * Returns true if the segment has differing start and end widths (>= 0.5mm).
 */
export function isSegmentTapered(
  seg: Pick<FlashingSegment, 'lengthMm' | 'taper' | 'endLengthMm'>
): boolean {
  const start = getSegmentStartWidthMm(seg);
  const end = getSegmentEndWidthMm(seg);
  return Math.abs(start - end) >= 0.5;
}

export interface TaperValidationResult {
  valid: boolean;
  error?: string;
}

/**
 * Explicit inline validation for segment taper widths — never silently clamps invalid values.
 */
export function validateSegmentTaper(
  taper: SegmentTaper | null | undefined,
  minMm: number = MIN_LEG_WIDTH_MM,
  maxMm: number = MAX_LEG_WIDTH_MM
): TaperValidationResult {
  if (!taper) return { valid: true };
  if (!Number.isFinite(taper.startWidthMm) || !Number.isFinite(taper.endWidthMm)) {
    return { valid: false, error: 'Start and end widths must be valid numbers.' };
  }
  if (taper.startWidthMm <= 0 || taper.endWidthMm <= 0) {
    return { valid: false, error: 'Taper start and end widths must both be greater than 0 mm.' };
  }
  if (taper.startWidthMm < minMm || taper.endWidthMm < minMm) {
    return { valid: false, error: `Minimum taper width is ${minMm} mm.` };
  }
  if (taper.startWidthMm > maxMm || taper.endWidthMm > maxMm) {
    return { valid: false, error: `Maximum leg width is ${maxMm} mm.` };
  }
  return { valid: true };
}

/**
 * Migrates any legacy `endLengthMm` field on segments into canonical `taper: SegmentTaper | null`,
 * preserving all segment metadata cleanly for persistence and engineering math.
 */
export function normalizeFlashingSegments(segments: FlashingSegment[]): FlashingSegment[] {
  return segments.map((seg) => {
    const startW = seg.taper
      ? Number(seg.taper.startWidthMm)
      : Number(seg.lengthMm) || 10;
    const hasLegacyEnd =
      typeof seg.endLengthMm === 'number' && Number.isFinite(seg.endLengthMm);
    const endW = seg.taper
      ? Number(seg.taper.endWidthMm)
      : hasLegacyEnd
      ? Number(seg.endLengthMm)
      : startW;
    const hasTaper = Boolean(seg.taper) || Math.abs(startW - endW) >= 0.5;

    const normalized: FlashingSegment = {
      id: seg.id,
      lengthMm: startW,
      angleDeg: Number.isFinite(seg.angleDeg) ? seg.angleDeg : 90,
      turnDirection: seg.turnDirection === -1 ? -1 : 1,
      kind: seg.kind || 'leg',
      ...(typeof seg.hemGapMm === 'number' ? { hemGapMm: seg.hemGapMm } : {}),
      ...(seg.locked ? { locked: true } : {}),
      taper: hasTaper ? { startWidthMm: startW, endWidthMm: endW } : null
    };
    return normalized;
  });
}

/**
 * Extracts initial heading angle (degrees, math Y-up convention) from the first leg.
 */
export function extractStartHeadingDeg(points: KinematicPoint2D[], fallback: number = 0): number {
  if (points.length < 2) return fallback;
  const dx = points[1].x - points[0].x;
  const dy = points[1].y - points[0].y;
  if (Math.hypot(dx, dy) < 1e-6) return fallback;
  return (Math.atan2(-dy, dx) * 180) / Math.PI;
}

/**
 * Builds anchored 2D polyline vertices (SVG Y-down coordinates) from vertex 0 outward.
 */
export function buildAnchoredProfilePoints(
  segments: FlashingSegment[],
  origin: KinematicPoint2D = DEFAULT_PROFILE_ORIGIN,
  startHeadingDeg: number = 0,
  useEndWidths: boolean = false
): KinematicPoint2D[] {
  const pts: KinematicPoint2D[] = [{ x: origin.x, y: origin.y }];
  let x = origin.x;
  let y = origin.y;
  let heading = startHeadingDeg;

  segments.forEach((seg, i) => {
    const rawLen = useEndWidths ? getSegmentEndWidthMm(seg) : getSegmentStartWidthMm(seg);
    const len = Math.max(1, rawLen);
    const rad = (heading * Math.PI) / 180;
    x = x + Math.cos(rad) * len;
    y = y - Math.sin(rad) * len;
    pts.push({ x, y });

    if (i < segments.length - 1) {
      const interior = typeof seg.angleDeg === 'number' && Number.isFinite(seg.angleDeg) ? seg.angleDeg : 90;
      const turn = 180 - interior;
      heading = heading + turn * (seg.turnDirection === -1 ? -1 : 1);
    }
  });

  return pts;
}

export interface KinematicEditResult {
  segments: FlashingSegment[];
  points: KinematicPoint2D[];
  blockedByLock?: boolean;
  reason?: string;
}

/**
 * Changes the length of segment `segIndex` with strict anchored kinematics:
 * - Vertices `0..segIndex` remain bit-identical in world space.
 * - Vertices `segIndex+1..n` translate purely along segment `segIndex` unit vector.
 * - All bend angles remain unchanged.
 */
export function applyLegLengthChange(
  segments: FlashingSegment[],
  currentPoints: KinematicPoint2D[],
  segIndex: number,
  newLengthMm: number,
  options?: {
    respectLock?: boolean;
    startHeadingDeg?: number;
    origin?: KinematicPoint2D;
  }
): KinematicEditResult {
  if (segIndex < 0 || segIndex >= segments.length) {
    return { segments, points: currentPoints };
  }

  const targetSeg = segments[segIndex];
  if (options?.respectLock !== false && targetSeg.locked) {
    return {
      segments,
      points: currentPoints,
      blockedByLock: true,
      reason: `Leg ${segIndex + 1} is locked. Unlock it to change its length.`
    };
  }

  const safeLength = Math.max(1, Math.min(MAX_LEG_WIDTH_MM, newLengthMm));
  const origin = currentPoints[0] || options?.origin || DEFAULT_PROFILE_ORIGIN;
  const startHeading = extractStartHeadingDeg(currentPoints, options?.startHeadingDeg ?? 0);

  const basePoints =
    currentPoints.length === segments.length + 1
      ? currentPoints.map((p) => ({ x: p.x, y: p.y }))
      : buildAnchoredProfilePoints(segments, origin, startHeading);

  const pA = basePoints[segIndex];
  const pB = basePoints[segIndex + 1];
  const dxOld = pB.x - pA.x;
  const dyOld = pB.y - pA.y;
  const oldDist = Math.hypot(dxOld, dyOld);

  // Determine exact unit vector along leg `segIndex`
  let ux = 1;
  let uy = 0;
  if (oldDist > 1e-6) {
    ux = dxOld / oldDist;
    uy = dyOld / oldDist;
  } else {
    const reconstructed = buildAnchoredProfilePoints(segments, origin, startHeading);
    const rA = reconstructed[segIndex];
    const rB = reconstructed[segIndex + 1];
    const rd = Math.hypot(rB.x - rA.x, rB.y - rA.y);
    if (rd > 1e-6) {
      ux = (rB.x - rA.x) / rd;
      uy = (rB.y - rA.y) / rd;
    }
  }

  const newPB = { x: pA.x + ux * safeLength, y: pA.y + uy * safeLength };
  const shiftX = newPB.x - pB.x;
  const shiftY = newPB.y - pB.y;

  const nextPoints = basePoints.map((pt, idx) => {
    if (idx <= segIndex) return { x: pt.x, y: pt.y }; // 0..segIndex strictly anchored
    if (idx === segIndex + 1) return newPB;
    return { x: pt.x + shiftX, y: pt.y + shiftY }; // segIndex+2..n pure translation
  });

  const nextSegments = segments.map((seg, idx) => {
    if (idx !== segIndex) return seg;
    const prevTaper = seg.taper;
    const updated: FlashingSegment = {
      ...seg,
      lengthMm: safeLength,
      endLengthMm: undefined
    };
    if (prevTaper) {
      updated.taper = {
        startWidthMm: safeLength,
        endWidthMm: prevTaper.endWidthMm
      };
    }
    return updated;
  });

  return { segments: nextSegments, points: nextPoints };
}

/**
 * Changes the bend angle and/or turn direction at bend `bendIndex` (connecting leg `bendIndex`
 * and leg `bendIndex+1` at vertex `bendIndex+1`) with strict anchored kinematics:
 * - Vertices `0..bendIndex+1` (legs `0..bendIndex` AND the bend pivot vertex itself) remain
 *   completely fixed in world space.
 * - Subchain vertices `bendIndex+2..n` rotate rigidly around pivot vertex `bendIndex+1`.
 */
export function applyBendAngleChange(
  segments: FlashingSegment[],
  currentPoints: KinematicPoint2D[],
  bendIndex: number,
  newInteriorAngleDeg: number,
  options?: {
    turnDirection?: -1 | 1;
    kind?: FlashingSegmentKind;
    startHeadingDeg?: number;
    origin?: KinematicPoint2D;
  }
): KinematicEditResult {
  if (bendIndex < 0 || bendIndex >= segments.length - 1) {
    return { segments, points: currentPoints };
  }

  const clampedAngle = Math.max(0, Math.min(179, newInteriorAngleDeg));
  const targetSeg = segments[bendIndex];
  const oldInterior = typeof targetSeg.angleDeg === 'number' ? targetSeg.angleDeg : 90;
  const oldDir: -1 | 1 = targetSeg.turnDirection === -1 ? -1 : 1;
  const newDir: -1 | 1 = options?.turnDirection ?? oldDir;

  const origin = currentPoints[0] || options?.origin || DEFAULT_PROFILE_ORIGIN;
  const startHeading = extractStartHeadingDeg(currentPoints, options?.startHeadingDeg ?? 0);

  const basePoints =
    currentPoints.length === segments.length + 1
      ? currentPoints.map((p) => ({ x: p.x, y: p.y }))
      : buildAnchoredProfilePoints(segments, origin, startHeading);

  // Heading rotation delta around pivot vertex `bendIndex + 1`:
  // Old turn = (180 - oldInterior) * oldDir; New turn = (180 - clampedAngle) * newDir
  const oldTurnDeg = (180 - oldInterior) * oldDir;
  const newTurnDeg = (180 - clampedAngle) * newDir;
  const deltaRad = ((newTurnDeg - oldTurnDeg) * Math.PI) / 180;
  const cosD = Math.cos(deltaRad);
  const sinD = Math.sin(deltaRad);

  const pivotIdx = bendIndex + 1;
  const pivot = basePoints[pivotIdx];

  const nextPoints = basePoints.map((pt, idx) => {
    if (idx <= pivotIdx) {
      return { x: pt.x, y: pt.y }; // 0..bendIndex+1 stay fixed in world space
    }
    const vx = pt.x - pivot.x;
    const vy = pt.y - pivot.y;
    // Rotate in SVG Y-down space corresponding to +deltaRad heading change in math Y-up space
    return {
      x: pivot.x + vx * cosD + vy * sinD,
      y: pivot.y - vx * sinD + vy * cosD
    };
  });

  const nextSegments = segments.map((seg, idx) => {
    if (idx !== bendIndex) return seg;
    const nextKind =
      options?.kind ??
      (clampedAngle <= 2 && seg.kind === 'leg' ? 'crush_fold' : seg.kind);
    return {
      ...seg,
      angleDeg: clampedAngle,
      turnDirection: newDir,
      kind: nextKind
    };
  });

  return { segments: nextSegments, points: nextPoints };
}

/**
 * Flips UP/DOWN turn direction at bend `bendIndex` around pivot vertex `bendIndex + 1`
 * without rotating legs `0..bendIndex`.
 */
export function applyBendTurnDirectionChange(
  segments: FlashingSegment[],
  currentPoints: KinematicPoint2D[],
  bendIndex: number,
  nextTurnDirection?: -1 | 1
): KinematicEditResult {
  if (bendIndex < 0 || bendIndex >= segments.length - 1) {
    return { segments, points: currentPoints };
  }
  const seg = segments[bendIndex];
  const resolvedDir: -1 | 1 =
    nextTurnDirection ?? (seg.turnDirection === -1 ? 1 : -1);
  return applyBendAngleChange(
    segments,
    currentPoints,
    bendIndex,
    seg.angleDeg ?? 90,
    { turnDirection: resolvedDir }
  );
}

/**
 * Sets or clears canonical per-segment taper on leg `segIndex`, returning updated segments and start/end points.
 */
export function applyLegTaperChange(
  segments: FlashingSegment[],
  currentPoints: KinematicPoint2D[],
  segIndex: number,
  taper: SegmentTaper | null
): KinematicEditResult & { validationError?: string } {
  if (segIndex < 0 || segIndex >= segments.length) {
    return { segments, points: currentPoints };
  }
  if (segments[segIndex]?.locked) {
    return {
      segments,
      points: currentPoints,
      blockedByLock: true,
      reason: `Leg ${segIndex + 1} is locked. Unlock it to change taper dimensions.`
    };
  }
  if (taper) {
    const check = validateSegmentTaper(taper);
    if (!check.valid) {
      return {
        segments,
        points: currentPoints,
        validationError: check.error
      };
    }
  }

  const nextSegments = segments.map((seg, idx) => {
    if (idx !== segIndex) return seg;
    if (!taper) {
      return {
        ...seg,
        taper: null,
        endLengthMm: undefined
      };
    }
    return {
      ...seg,
      lengthMm: taper.startWidthMm,
      taper: {
        startWidthMm: taper.startWidthMm,
        endWidthMm: taper.endWidthMm
      },
      endLengthMm: undefined
    };
  });

  // Update start points if startWidthMm changed
  if (taper && Math.abs(taper.startWidthMm - segments[segIndex].lengthMm) > 1e-4) {
    const res = applyLegLengthChange(
      nextSegments,
      currentPoints,
      segIndex,
      taper.startWidthMm,
      { respectLock: false }
    );
    return { segments: res.segments, points: res.points };
  }

  return { segments: nextSegments, points: currentPoints };
}

/**
 * Toggles lock state on leg `segIndex`.
 */
export function toggleLegLock(
  segments: FlashingSegment[],
  segIndex: number
): FlashingSegment[] {
  return segments.map((seg, idx) =>
    idx === segIndex ? { ...seg, locked: !seg.locked } : seg
  );
}

/**
 * Appends a new leg at the end of the chain (anchored from vertex `0`).
 */
export function addLegToChain(
  segments: FlashingSegment[],
  currentPoints: KinematicPoint2D[],
  options?: {
    lengthMm?: number;
    prevBendAngleDeg?: number;
    prevTurnDirection?: -1 | 1;
    kind?: FlashingSegmentKind;
  }
): KinematicEditResult {
  const newLength = Math.max(5, Math.min(MAX_LEG_WIDTH_MM, options?.lengthMm ?? 50));
  const origin = currentPoints[0] || DEFAULT_PROFILE_ORIGIN;
  const startHeading = extractStartHeadingDeg(currentPoints, 0);

  if (segments.length === 0) {
    const seg: FlashingSegment = {
      id: `seg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      lengthMm: newLength,
      angleDeg: 90,
      turnDirection: 1,
      kind: options?.kind || 'leg',
      taper: null
    };
    const nextSegs = [seg];
    return {
      segments: nextSegs,
      points: buildAnchoredProfilePoints(nextSegs, origin, startHeading)
    };
  }

  const nextSegments = segments.map((s, idx) => {
    if (idx === segments.length - 1) {
      return {
        ...s,
        angleDeg: options?.prevBendAngleDeg ?? (typeof s.angleDeg === 'number' ? s.angleDeg : 90),
        turnDirection: options?.prevTurnDirection ?? (s.turnDirection === -1 ? -1 : 1)
      };
    }
    return s;
  });

  nextSegments.push({
    id: `seg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    lengthMm: newLength,
    angleDeg: 90,
    turnDirection: 1,
    kind: options?.kind || 'leg',
    taper: null
  });

  return {
    segments: nextSegments,
    points: buildAnchoredProfilePoints(nextSegments, origin, startHeading)
  };
}

/**
 * Computes unit paint face normal in BOTH 2D SVG Y-down coordinates AND 3D Three.js Y-up coordinates
 * for a given segment vector `(p1 -> p2 in SVG Y-down)` and `paintSide`.
 * Used by both 2D/3D engines and automated tests to guarantee 2D/3D paint agreement.
 */
export function computePaintNormalsForSegment(
  svgP1: KinematicPoint2D,
  svgP2: KinematicPoint2D,
  paintSide: PaintSide
): {
  canonicalSide: CanonicalPaintSide;
  svgNormal: KinematicPoint2D;
  threeNormal: KinematicPoint2D;
} {
  const canonicalSide = normalizePaintSide(paintSide);
  const dx = svgP2.x - svgP1.x;
  const dy = svgP2.y - svgP1.y;
  const len = Math.max(1e-6, Math.hypot(dx, dy));
  const ux = dx / len;
  const uy = dy / len;
  const sign = canonicalSide === 'outside' ? 1 : -1;

  // In SVG Y-down: base 'outside' normal = (-uy, ux)
  const svgNormal = { x: -uy * sign, y: ux * sign };
  // Mapped to 3D Y-up (where y_3d = -y_svg), that exact same physical vector is (svgNormal.x, -svgNormal.y)
  const threeNormal = { x: svgNormal.x, y: -svgNormal.y };

  return { canonicalSide, svgNormal, threeNormal };
}

/**
 * Serializes a FlashingProfile into canonical clean fields (persisting only 'outside' | 'inside'
 * paintSide and unified per-segment `taper` without legacy `endLengthMm`).
 */
export function canonicalizeProfileForSave(profile: FlashingProfile): FlashingProfile {
  const segments = normalizeFlashingSegments(profile.segments || []);
  return {
    ...profile,
    paintSide: normalizePaintSide(profile.paintSide),
    segments
  };
}
