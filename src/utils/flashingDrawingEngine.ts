/**
 * Variobend-Grade Flashing Technical Drawing Engine
 * 
 * Separates model geometry from screen presentation.
 * Provides precision vector math, intelligent collision-free dimension placement,
 * real circular angular arcs, and viewport transformations.
 */

import { FlashingSegment } from '../types/crm';

export interface Point2D {
  x: number;
  y: number;
}

export interface ProfileBoundingBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

export interface LegDimensionAnnotation {
  segIndex: number;
  lengthMm: number;
  p1: Point2D;
  p2: Point2D;
  midpoint: Point2D;
  unitVec: Point2D;
  normalVec: Point2D;
  // Dimension line
  dimP1: Point2D;
  dimP2: Point2D;
  // Extension / witness lines
  witness1Start: Point2D;
  witness1End: Point2D;
  witness2Start: Point2D;
  witness2End: Point2D;
  // Label text anchor & orientation
  textAnchor: Point2D;
  textAngleDeg: number;
  isShortSegment: boolean;
  isExterior: boolean;
  side: 'left' | 'right';
  tick1P1: Point2D;
  tick1P2: Point2D;
  tick2P1: Point2D;
  tick2P2: Point2D;
  arrowLeaderPath?: string;
  // Variobend zoom-aware inline dimension properties
  visible: boolean;
  screenLengthPx: number;
  badgeWidthPx: number;
  badgeHeightPx: number;
}

export interface BendAngleAnnotation {
  bendIndex: number; // 0-indexed vertex 1 to N-1
  vertex: Point2D;
  pPrev: Point2D;
  pNext: Point2D;
  interiorAngleDeg: number;
  bendAngleDeg: number;
  turnDirection: -1 | 1;
  arcPath: string;
  arcRadius: number;
  startPt: Point2D;
  endPt: Point2D;
  labelPos: Point2D;
  isAcute: boolean;
  visible: boolean;
}

export interface ViewTransform {
  x: number;
  y: number;
  w: number;
  h: number;
  zoomPercent: number;
}

// -------------------------------------------------------------
// VECTOR MATH HELPERS
// -------------------------------------------------------------

export function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function normalize(v: Point2D): Point2D {
  const len = Math.hypot(v.x, v.y);
  if (len < 1e-9) return { x: 1, y: 0 };
  return { x: v.x / len, y: v.y / len };
}

export function dot(a: Point2D, b: Point2D): number {
  return a.x * b.x + a.y * b.y;
}

export function cross(a: Point2D, b: Point2D): number {
  return a.x * b.y - a.y * b.x;
}

/**
 * Calculates distance from a point to a line segment AB.
 */
export function pointToSegmentDist(p: Point2D, a: Point2D, b: Point2D): number {
  const ab = { x: b.x - a.x, y: b.y - a.y };
  const l2 = ab.x * ab.x + ab.y * ab.y;
  if (l2 < 1e-9) return dist(p, a);
  let t = ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / l2;
  t = Math.max(0, Math.min(1, t));
  const proj = { x: a.x + t * ab.x, y: a.y + t * ab.y };
  return dist(p, proj);
}

/**
 * Checks whether two line segments (P1-P2) and (P3-P4) intersect.
 */
export function segmentsIntersect(p1: Point2D, p2: Point2D, p3: Point2D, p4: Point2D): boolean {
  function ccw(a: Point2D, b: Point2D, c: Point2D): boolean {
    return (c.y - a.y) * (b.x - a.x) > (b.y - a.y) * (c.x - a.x);
  }
  return ccw(p1, p3, p4) !== ccw(p2, p3, p4) && ccw(p1, p2, p3) !== ccw(p1, p2, p4);
}

// -------------------------------------------------------------
// BOUNDING BOX & VIEWPORT CALCULATION
// -------------------------------------------------------------

export function calculateProfileBounds(points: Point2D[], paddingFraction: number = 0.15): ProfileBoundingBox {
  if (!points.length) {
    return { minX: 0, maxX: 100, minY: 0, maxY: 100, width: 100, height: 100, centerX: 50, centerY: 50 };
  }
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const rawW = Math.max(20, maxX - minX);
  const rawH = Math.max(20, maxY - minY);
  const padX = rawW * paddingFraction;
  const padY = rawH * paddingFraction;

  return {
    minX: minX - padX,
    maxX: maxX + padX,
    minY: minY - padY,
    maxY: maxY + padY,
    width: rawW + 2 * padX,
    height: rawH + 2 * padY,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2
  };
}

export function fitProfileToView(
  points: Point2D[],
  viewportWidth: number,
  viewportHeight: number,
  paddingFraction: number = 0.22
): ViewTransform {
  const bounds = calculateProfileBounds(points, paddingFraction);
  const safeVpW = Math.max(240, viewportWidth);
  const safeVpH = Math.max(240, viewportHeight);

  // Compute aspect ratio fit
  const scaleX = safeVpW / bounds.width;
  const scaleY = safeVpH / bounds.height;
  const fitScale = Math.min(scaleX, scaleY);

  const viewBoxW = safeVpW / fitScale;
  const viewBoxH = safeVpH / fitScale;

  const viewBoxX = bounds.centerX - viewBoxW / 2;
  const viewBoxY = bounds.centerY - viewBoxH / 2;

  // Zoom percent is relative to nominal 1:1 model unit
  const zoomPercent = Math.round(fitScale * 100);

  return {
    x: viewBoxX,
    y: viewBoxY,
    w: viewBoxW,
    h: viewBoxH,
    zoomPercent
  };
}

export function fitSegmentToView(
  p1: Point2D,
  p2: Point2D,
  viewportWidth: number,
  viewportHeight: number
): ViewTransform {
  const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  const len = Math.max(30, dist(p1, p2));
  const span = len * 2.8;

  const safeVpW = Math.max(240, viewportWidth);
  const safeVpH = Math.max(240, viewportHeight);
  const aspect = safeVpW / safeVpH;

  const viewBoxW = aspect >= 1 ? span * aspect : span;
  const viewBoxH = aspect >= 1 ? span : span / aspect;

  return {
    x: mid.x - viewBoxW / 2,
    y: mid.y - viewBoxH / 2,
    w: viewBoxW,
    h: viewBoxH,
    zoomPercent: Math.round((safeVpW / viewBoxW) * 100)
  };
}

// -------------------------------------------------------------
// TECHNICAL DIMENSIONING ENGINE (VARIOBEND PARALLEL WITNESS LINES)
// -------------------------------------------------------------

/**
 * Computes crisp, non-colliding dimension lines for all profile segments.
 * 
 * @param points Profile vertices in model coordinates
 * @param segments Profile segment definitions (with lengthMm, etc.)
 * @param modelUnitsPerScreenPixel Ratio of viewBox.width / canvasClientWidth
 */
export function computeLegDimensions(
  points: Point2D[],
  segments: FlashingSegment[],
  modelUnitsPerScreenPixel: number = 1.0,
  selectedSegIndex: number | null = null
): LegDimensionAnnotation[] {
  if (points.length < 2) return [];

  const annotations: LegDimensionAnnotation[] = [];
  const u = Math.max(0.001, modelUnitsPerScreenPixel);

  // Desired screen-space dimensions in pixels converted to model units:
  const baseOffsetModel = 22 * u; // 22px offset from profile leg
  const witnessOverhangModel = 3.5 * u; // 3.5px witness tick overhang
  const witnessGapModel = 3.0 * u; // 3px gap from profile outline
  const tickHalfLenModel = 4.5 * u; // 45-degree architectural slash length
  const shortSegmentThresholdModel = 42 * u; // Below 42px on screen, treat as short

  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i];
    const p2 = points[i + 1];
    const legLen = dist(p1, p2);
    if (legLen < 1e-4) continue;

    const seg = segments[i];
    const lengthMm = seg?.lengthMm || Math.round(legLen);

    const unitVec = { x: (p2.x - p1.x) / legLen, y: (p2.y - p1.y) / legLen };
    // Left-hand normal (-y, x)
    const leftNormal = { x: -unitVec.y, y: unitVec.x };
    const rightNormal = { x: unitVec.y, y: -unitVec.x };

    const midpoint = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };

    // Determine optimal side (left vs right) by testing clearance against all OTHER segments
    let leftClearance = Infinity;
    let rightClearance = Infinity;

    const testOffset = baseOffsetModel * 1.5;
    const testPtLeft = { x: midpoint.x + leftNormal.x * testOffset, y: midpoint.y + leftNormal.y * testOffset };
    const testPtRight = { x: midpoint.x + rightNormal.x * testOffset, y: midpoint.y + rightNormal.y * testOffset };

    for (let j = 0; j < points.length - 1; j++) {
      if (j === i || j === i - 1 || j === i + 1) continue; // Skip adjacent legs
      const q1 = points[j];
      const q2 = points[j + 1];
      const dL = pointToSegmentDist(testPtLeft, q1, q2);
      const dR = pointToSegmentDist(testPtRight, q1, q2);
      if (dL < leftClearance) leftClearance = dL;
      if (dR < rightClearance) rightClearance = dR;
    }

    // Default to leftNormal unless rightNormal has substantially better clearance
    const chosenSide: 'left' | 'right' = rightClearance > leftClearance + 5 * u ? 'right' : 'left';
    const normal = chosenSide === 'left' ? leftNormal : rightNormal;

    const offsetDist = baseOffsetModel;
    const isShort = legLen < shortSegmentThresholdModel;

    // Witness line 1 (at P1)
    const witness1Start = {
      x: p1.x + normal.x * witnessGapModel,
      y: p1.y + normal.y * witnessGapModel
    };
    const witness1End = {
      x: p1.x + normal.x * (offsetDist + witnessOverhangModel),
      y: p1.y + normal.y * (offsetDist + witnessOverhangModel)
    };

    // Witness line 2 (at P2)
    const witness2Start = {
      x: p2.x + normal.x * witnessGapModel,
      y: p2.y + normal.y * witnessGapModel
    };
    const witness2End = {
      x: p2.x + normal.x * (offsetDist + witnessOverhangModel),
      y: p2.y + normal.y * (offsetDist + witnessOverhangModel)
    };

    // Dimension line endpoints
    const dimP1 = { x: p1.x + normal.x * offsetDist, y: p1.y + normal.y * offsetDist };
    const dimP2 = { x: p2.x + normal.x * offsetDist, y: p2.y + normal.y * offsetDist };

    // Architectural 45-degree slash ticks at witness-dimension intersection
    // Slash vector is (unitVec + normal) normalized
    const slashDir = normalize({ x: unitVec.x + normal.x, y: unitVec.y + normal.y });
    const tick1P1 = { x: dimP1.x - slashDir.x * tickHalfLenModel, y: dimP1.y - slashDir.y * tickHalfLenModel };
    const tick1P2 = { x: dimP1.x + slashDir.x * tickHalfLenModel, y: dimP1.y + slashDir.y * tickHalfLenModel };

    const tick2P1 = { x: dimP2.x - slashDir.x * tickHalfLenModel, y: dimP2.y - slashDir.y * tickHalfLenModel };
    const tick2P2 = { x: dimP2.x + slashDir.x * tickHalfLenModel, y: dimP2.y + slashDir.y * tickHalfLenModel };

    // Orientation angle for text: parallel to the segment, but flipped so it is never upside down
    let angleRad = Math.atan2(unitVec.y, unitVec.x);
    let angleDeg = (angleRad * 180) / Math.PI;
    if (angleDeg > 90) angleDeg -= 180;
    else if (angleDeg < -90) angleDeg += 180;

    let textAnchor: Point2D;
    let isExterior = false;
    let arrowLeaderPath: string | undefined = undefined;

    if (!isShort) {
      // Normal leg: place text centered along the dimension line
      textAnchor = {
        x: (dimP1.x + dimP2.x) / 2,
        y: (dimP1.y + dimP2.y) / 2
      };
    } else {
      // Short segment (e.g. 12mm hem, 15mm drip, 20mm return):
      // Place label just outside P2 along the extension of the dimension line to avoid crowding
      isExterior = true;
      const exteriorOffset = 18 * u;
      textAnchor = {
        x: dimP2.x + unitVec.x * exteriorOffset,
        y: dimP2.y + unitVec.y * exteriorOffset
      };
      // Leader line connecting dimension line to exterior text
      arrowLeaderPath = `M ${dimP2.x} ${dimP2.y} L ${textAnchor.x} ${textAnchor.y}`;
    }

    // Variobend Inline Dimension Sizing & Dynamic Zoom Visibility
    // In screen pixels, calculate the actual visible span of the leg
    const screenLengthPx = legLen / u;
    const badgeWidthPx = Math.max(34, String(lengthMm).length * 8 + 16);
    const badgeHeightPx = 18;
    // Clearance needed from each vertex so the badge never overlaps adjacent corners
    const minRequiredScreenPx = badgeWidthPx + 12;
    // Visible if the leg is long enough in screen pixels, or if explicitly selected
    const isVisibleByZoom = screenLengthPx >= minRequiredScreenPx;
    const isSelected = selectedSegIndex === i;
    const visible = isVisibleByZoom || isSelected;

    annotations.push({
      segIndex: i,
      lengthMm,
      p1,
      p2,
      midpoint,
      unitVec,
      normalVec: normal,
      dimP1,
      dimP2,
      witness1Start,
      witness1End,
      witness2Start,
      witness2End,
      textAnchor,
      textAngleDeg: angleDeg,
      isShortSegment: isShort,
      isExterior,
      side: chosenSide,
      tick1P1,
      tick1P2,
      tick2P1,
      tick2P2,
      arrowLeaderPath,
      visible,
      screenLengthPx,
      badgeWidthPx,
      badgeHeightPx
    });
  }

  return annotations;
}

// -------------------------------------------------------------
// TECHNICAL ANGULAR DIMENSIONING (VARIOBEND REAL BEND ARCS)
// -------------------------------------------------------------

/**
 * Computes precision circular angular arcs centered on bend vertices.
 * Follows professional sheet-metal CAD conventions:
 * Displays the fold/bend angle along a genuine circular arc inside the acute/interior corner.
 */
export function computeBendAngleAnnotations(
  points: Point2D[],
  segments: FlashingSegment[],
  modelUnitsPerScreenPixel: number = 1.0,
  selectedBendIndex: number | null = null
): BendAngleAnnotation[] {
  if (points.length < 3) return [];

  const annotations: BendAngleAnnotation[] = [];
  const u = Math.max(0.001, modelUnitsPerScreenPixel);
  const arcRadiusModel = 18 * u; // 18px arc radius in screen space

  for (let i = 1; i < points.length - 1; i++) {
    const pPrev = points[i - 1];
    const vertex = points[i];
    const pNext = points[i + 1];

    // Rays from vertex to adjacent points
    const v1 = { x: pPrev.x - vertex.x, y: pPrev.y - vertex.y };
    const v2 = { x: pNext.x - vertex.x, y: pNext.y - vertex.y };

    const l1 = Math.hypot(v1.x, v1.y);
    const l2 = Math.hypot(v2.x, v2.y);
    if (l1 < 1e-4 || l2 < 1e-4) continue;

    const u1 = { x: v1.x / l1, y: v1.y / l1 };
    const u2 = { x: v2.x / l2, y: v2.y / l2 };

    // Interior corner angle in degrees
    const dotVal = Math.max(-1, Math.min(1, dot(u1, u2)));
    const interiorAngleRad = Math.acos(dotVal);
    const interiorAngleDeg = Math.round((interiorAngleRad * 180) / Math.PI);

    // Turn / bend angle (how much the brake press bends the sheet from flat: 180 - interior)
    const seg = segments[i - 1];
    const storedInterior = seg?.angleDeg !== undefined ? seg.angleDeg : interiorAngleDeg;
    const bendAngleDeg = Math.abs(180 - storedInterior);

    // Turn direction: cross product of (vertex - pPrev) and (pNext - vertex)
    const inVec = { x: vertex.x - pPrev.x, y: vertex.y - pPrev.y };
    const outVec = { x: pNext.x - vertex.x, y: pNext.y - vertex.y };
    const cp = cross(inVec, outVec);
    const turnDirection: -1 | 1 = cp < 0 ? -1 : 1;

    // Clamp arc radius so it does not exceed 35% of the shorter adjacent leg
    const maxAllowedRadius = Math.min(l1, l2) * 0.42;
    const effectiveRadius = Math.max(8 * u, Math.min(arcRadiusModel, maxAllowedRadius));

    // Start point on ray 1 and end point on ray 2
    const startPt = { x: vertex.x + u1.x * effectiveRadius, y: vertex.y + u1.y * effectiveRadius };
    const endPt = { x: vertex.x + u2.x * effectiveRadius, y: vertex.y + u2.y * effectiveRadius };

    // Angle bisector for placing the label inside the corner (fallback perpendicular when vectors oppose 180 deg)
    const bisectorRaw = { x: u1.x + u2.x, y: u1.y + u2.y };
    const bisectorLen = Math.hypot(bisectorRaw.x, bisectorRaw.y);
    const bisector =
      bisectorLen > 1e-4 ? { x: bisectorRaw.x / bisectorLen, y: bisectorRaw.y / bisectorLen } : { x: -u1.y, y: u1.x };

    const isCrushOrHem =
      storedInterior <= 5 ||
      interiorAngleDeg <= 5 ||
      seg?.kind === 'closed_hem' ||
      seg?.kind === 'crush_fold' ||
      seg?.kind === 'open_hem' ||
      seg?.kind === 'hem';

    let arcPath: string;
    let effectiveStartPt = startPt;
    let effectiveEndPt = endPt;
    let labelPos: Point2D;

    if (isCrushOrHem) {
      // Draw a clean visible semicircular teardrop hem loop around the fold tangent instead of a 0-length arc
      const hemR = Math.max(5 * u, Math.min(9 * u, Math.min(l1, l2) * 0.35));
      const perpDir = cp >= 0 ? { x: -u1.y, y: u1.x } : { x: u1.y, y: -u1.x };
      const topPt = { x: vertex.x + u1.x * hemR + perpDir.x * (hemR * 0.5), y: vertex.y + u1.y * hemR + perpDir.y * (hemR * 0.5) };
      const botPt = { x: vertex.x + u1.x * hemR - perpDir.x * (hemR * 0.5), y: vertex.y + u1.y * hemR - perpDir.y * (hemR * 0.5) };
      effectiveStartPt = topPt;
      effectiveEndPt = botPt;
      arcPath = `M ${topPt.x} ${topPt.y} A ${hemR} ${hemR} 0 1 ${cp >= 0 ? 0 : 1} ${botPt.x} ${botPt.y}`;
      const outDir = { x: -u1.x, y: -u1.y };
      labelPos = {
        x: vertex.x + outDir.x * (hemR + 14 * u),
        y: vertex.y + outDir.y * (hemR + 14 * u)
      };
    } else {
      // Determine sweep flag for SVG Arc
      const sweepCp = cross(u1, u2);
      const sweepFlag = sweepCp > 0 ? 1 : 0;
      const isLargeArc = interiorAngleDeg > 180 ? 1 : 0;

      arcPath = `M ${startPt.x} ${startPt.y} A ${effectiveRadius} ${effectiveRadius} 0 ${isLargeArc} ${sweepFlag} ${endPt.x} ${endPt.y}`;

      // Label position: placed along bisector just outside the arc
      const labelDistance = effectiveRadius + 11 * u;
      labelPos = {
        x: vertex.x + bisector.x * labelDistance,
        y: vertex.y + bisector.y * labelDistance
      };
    }

    // Zoom-level visibility: hide if adjacent legs in screen pixels are too cramped (< 22px)
    const minAdjScreenPx = Math.min(l1, l2) / u;
    const isBendSelected = selectedBendIndex === i - 1;
    const visible = minAdjScreenPx >= 20 || isBendSelected;

    annotations.push({
      bendIndex: i - 1,
      vertex,
      pPrev,
      pNext,
      interiorAngleDeg: storedInterior,
      bendAngleDeg,
      turnDirection,
      arcPath,
      arcRadius: effectiveRadius,
      startPt: effectiveStartPt,
      endPt: effectiveEndPt,
      labelPos,
      isAcute: storedInterior < 90,
      visible
    });
  }

  return annotations;
}

/**
 * Snaps a candidate point relative to an anchor vertex either strictly orthogonally (0/90/180/270°)
 * or at 45° architectural increments within a tolerance.
 */
export function orthoSnapPoint(
  anchor: Point2D,
  target: Point2D,
  mode: 'ortho90' | 'angle45' = 'angle45',
  snapThresholdDeg: number = 10
): Point2D {
  const dx = target.x - anchor.x;
  const dy = target.y - anchor.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return target;

  const angleRad = Math.atan2(-dy, dx);
  const angleDeg = (angleRad * 180) / Math.PI;
  const step = mode === 'ortho90' ? 90 : 45;
  const nearest = Math.round(angleDeg / step) * step;
  const delta = Math.abs((((angleDeg - nearest) % 360) + 540) % 360 - 180);

  if (mode === 'ortho90' || delta <= snapThresholdDeg) {
    const snappedRad = (nearest * Math.PI) / 180;
    return {
      x: anchor.x + Math.cos(snappedRad) * len,
      y: anchor.y - Math.sin(snappedRad) * len
    };
  }
  return target;
}

/**
 * Converts a segment array to SVG-space points (mm coordinates, origin top-left oriented).
 */
export function segmentsToGeometryPoints(
  segments: FlashingSegment[],
  origin: Point2D = { x: 50, y: 150 },
  startHeadingDeg: number = 0
): Point2D[] {
  const pts: Point2D[] = [{ ...origin }];
  let x = origin.x;
  let y = origin.y;
  let heading = startHeadingDeg;

  segments.forEach((seg, i) => {
    const len = Math.max(1, seg.lengthMm);
    const rad = (heading * Math.PI) / 180;
    x = x + Math.cos(rad) * len;
    y = y - Math.sin(rad) * len;
    pts.push({ x, y });

    if (i < segments.length - 1) {
      const interior = seg.angleDeg !== undefined ? seg.angleDeg : 90;
      const turn = 180 - interior;
      heading = heading + turn * (seg.turnDirection === -1 ? -1 : 1);
    }
  });

  return pts;
}

