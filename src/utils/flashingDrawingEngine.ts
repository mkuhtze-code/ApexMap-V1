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

export interface CrushFoldGlyph {
  bendIndex: number;
  segIndexIn: number;
  segIndexOut: number;
  vertex: Point2D;
  startVertex: Point2D;
  endVertex: Point2D;
  loopPath: string;
  labelPos: Point2D;
  interiorAngleDeg: number;
  isClosedCrush: boolean; // true for 0°..2° or crush_fold/closed_hem, false for 1°..8° tight open
  gapMm: number;
}

export interface DisplaySegment2D {
  segIndex: number;
  p1: Point2D;
  p2: Point2D;
  midpoint: Point2D;
  unitVec: Point2D;
  normalVec: Point2D;
  lengthMm: number;
  isCrushedReturn: boolean;
  isTightOpenReturn: boolean;
}

export interface DisplayProfileGeometry {
  displayPath: string;
  displaySegments: DisplaySegment2D[];
  displayVertices: Point2D[];
  crushGlyphs: CrushFoldGlyph[];
  paintSidePath: string;
  paintLabelPt: Point2D | null;
  paintTargetPt: Point2D | null;
}

export interface ViewTransform {
  x: number;
  y: number;
  w: number;
  h: number;
  zoomPercent: number;
}

export type FlashingScaleMode = 'fit' | '1:2' | '1:5' | '1:10';

/** CSS reference display density: 96 CSS px per inch = 3.779527559 px/mm at true 1:1 */
export const CSS_PX_PER_MM = 96 / 25.4;

export interface ScaleBarSpec {
  scaleMode: FlashingScaleMode;
  lengthMm: number;
  widthPx: number;
  label: string;
  ratioLabel: string;
  mmPerPx: number;
  isCalibratedFixed: boolean;
}

export interface ComputeLegDimensionsOptions {
  compact?: boolean;
  viewportWidthPx?: number;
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

/**
 * Determines whether a bend (between segment b and segment b+1) is a 0° crush fold
 * or a tight near-zero open bend (1°–8°).
 */
export function classifyTightBend(
  pPrev: Point2D,
  vertex: Point2D,
  pNext: Point2D,
  segIn?: FlashingSegment,
  segOut?: FlashingSegment,
  isLastBend: boolean = false
): {
  mode: 'none' | 'crush' | 'tight_open';
  interiorAngleDeg: number;
  turnDirection: -1 | 1;
} {
  const vIn = { x: vertex.x - pPrev.x, y: vertex.y - pPrev.y };
  const vOut = { x: pNext.x - vertex.x, y: pNext.y - vertex.y };
  const lIn = Math.hypot(vIn.x, vIn.y);
  const lOut = Math.hypot(vOut.x, vOut.y);

  let geomInterior = 90;
  if (lIn > 1e-4 && lOut > 1e-4) {
    const u1 = { x: -vIn.x / lIn, y: -vIn.y / lIn };
    const u2 = { x: vOut.x / lOut, y: vOut.y / lOut };
    const d = Math.max(-1, Math.min(1, dot(u1, u2)));
    geomInterior = Math.round((Math.acos(d) * 180) / Math.PI);
  }

  const storedInterior =
    typeof segIn?.angleDeg === 'number' ? Math.max(0, Math.min(179, segIn.angleDeg)) : geomInterior;

  const cp = cross(vIn, vOut);
  const turnDirection: -1 | 1 =
    segIn?.turnDirection === -1 || segIn?.turnDirection === 1
      ? segIn.turnDirection
      : cp < 0
      ? -1
      : 1;

  const isExplicitCrushKind =
    segIn?.kind === 'crush_fold' ||
    segIn?.kind === 'closed_hem' ||
    (isLastBend && (segOut?.kind === 'crush_fold' || segOut?.kind === 'closed_hem'));

  const isExplicitOpenHem =
    segIn?.kind === 'open_hem' || (isLastBend && segOut?.kind === 'open_hem');

  if (storedInterior <= 2 || geomInterior <= 2 || (isExplicitCrushKind && storedInterior <= 10)) {
    return {
      mode: 'crush',
      interiorAngleDeg: storedInterior <= 2 ? storedInterior : 0,
      turnDirection
    };
  }

  if (storedInterior <= 8 || geomInterior <= 8 || (isExplicitOpenHem && storedInterior <= 14)) {
    return {
      mode: 'tight_open',
      interiorAngleDeg: storedInterior,
      turnDirection
    };
  }

  return {
    mode: 'none',
    interiorAngleDeg: storedInterior,
    turnDirection
  };
}

/**
 * Builds screen-readable display geometry for 2D CAD presentation while keeping underlying
 * engineering points mathematically pure:
 * - 0° crush / closed folds render as Variobend paper-clip hairpin loops + separated parallel legs.
 * - 1°–8° tight open bends render with clean separated parallel legs so strokes never merge.
 * - Painted face offset wraps smoothly around corners and paper-clip loops without breaks.
 */
export function buildDisplayProfileGeometry(
  points: Point2D[],
  segments: FlashingSegment[],
  modelUnitsPerScreenPixel: number = 1.0,
  paintSide: 'outside' | 'inside' | 'left' | 'right' = 'outside'
): DisplayProfileGeometry {
  if (points.length < 2) {
    return {
      displayPath: '',
      displaySegments: [],
      displayVertices: points.map((p) => ({ ...p })),
      crushGlyphs: [],
      paintSidePath: '',
      paintLabelPt: null,
      paintTargetPt: null
    };
  }

  const u = Math.max(0.02, modelUnitsPerScreenPixel);
  const crushGap = 9.0 * u; // 9px center-to-center screen separation for 0° crush fold
  const tightOpenGap = 7.0 * u; // 7px minimum screen separation for 1°-8° open bends
  const normalizedPaintSide = paintSide === 'inside' || paintSide === 'right' ? 'inside' : 'outside';
  const paintSign = normalizedPaintSide === 'outside' ? 1 : -1;
  const paintOffsetMm = paintSign * 3.2 * u;

  // Track cumulative translation per vertex caused by parallel separation at crush / tight bends
  const segStartPts: Point2D[] = [];
  const segEndPts: Point2D[] = [];
  const crushGlyphs: CrushFoldGlyph[] = [];
  let cumShift: Point2D = { x: 0, y: 0 };

  for (let i = 0; i < points.length - 1; i++) {
    const p1 = { x: points[i].x + cumShift.x, y: points[i].y + cumShift.y };
    const p2 = { x: points[i + 1].x + cumShift.x, y: points[i + 1].y + cumShift.y };
    segStartPts.push(p1);
    segEndPts.push(p2);

    if (i < points.length - 2) {
      const pPrev = points[i];
      const vtx = points[i + 1];
      const pNext = points[i + 2];
      const isLastBend = i === points.length - 3;
      const cls = classifyTightBend(pPrev, vtx, pNext, segments[i], segments[i + 1], isLastBend);

      if (cls.mode !== 'none') {
        const lIn = Math.max(1e-4, dist(pPrev, vtx));
        const lOut = Math.max(1e-4, dist(vtx, pNext));
        const dirIn = { x: (vtx.x - pPrev.x) / lIn, y: (vtx.y - pPrev.y) / lIn };

        // Fold side normal in SVG coords (+Y down, turnDirection +1 = math CCW / screen up when going right)
        const foldNormal = {
          x: cls.turnDirection * dirIn.y,
          y: -cls.turnDirection * dirIn.x
        };

        let requiredGap = 0;
        if (cls.mode === 'crush') {
          requiredGap = crushGap;
        } else {
          // For 1°-8° open bends, check if natural opening at the shorter leg tip is already >= tightOpenGap
          const angleRad = (Math.max(1, cls.interiorAngleDeg) * Math.PI) / 180;
          const naturalTipGap = Math.sin(angleRad) * Math.min(lIn, lOut);
          requiredGap = naturalTipGap < tightOpenGap ? tightOpenGap - naturalTipGap * 0.35 : 0;
        }

        if (requiredGap > 0) {
          cumShift = {
            x: cumShift.x + foldNormal.x * requiredGap,
            y: cumShift.y + foldNormal.y * requiredGap
          };
        }
      }
    }
  }

  // Construct continuous display path & crisp paper-clip glyphs at each tight bend
  const pathCmds: string[] = [];
  const displaySegments: DisplaySegment2D[] = [];
  const trimStartDist = new Array<number>(points.length - 1).fill(0);
  const trimEndDist = new Array<number>(points.length - 1).fill(0);

  interface BendVisualConnector {
    bendIndex: number;
    mode: 'crush' | 'tight_open';
    inEnd: Point2D;
    outStart: Point2D;
    arcPath: string;
    loopCenter: Point2D;
    rx: number;
    ry: number;
    sweepFlag: 0 | 1;
    foldNormal: Point2D;
    dirIn: Point2D;
    interiorAngleDeg: number;
    gapMm: number;
  }

  const connectors = new Map<number, BendVisualConnector>();

  for (let i = 0; i < points.length - 2; i++) {
    const startA = segStartPts[i];
    const endA = segEndPts[i];
    const startB = {
      x: points[i + 1].x + (segStartPts[i + 1].x - points[i + 1].x),
      y: points[i + 1].y + (segStartPts[i + 1].y - points[i + 1].y)
    };
    const gapMm = dist(endA, startB);
    const isLastBend = i === points.length - 3;
    const cls = classifyTightBend(
      points[i],
      points[i + 1],
      points[i + 2],
      segments[i],
      segments[i + 1],
      isLastBend
    );

    if (cls.mode !== 'none' && gapMm > 0.05) {
      const lenA = Math.max(1e-4, dist(startA, endA));
      const lenB = Math.max(1e-4, dist(segStartPts[i + 1], segEndPts[i + 1]));
      const dirIn = { x: (endA.x - startA.x) / lenA, y: (endA.y - startA.y) / lenA };
      const foldNormal = {
        x: cls.turnDirection * dirIn.y,
        y: -cls.turnDirection * dirIn.x
      };
      const ry = gapMm / 2;
      const maxSetback = Math.min(lenA, lenB) * 0.36;
      const rx = cls.mode === 'crush' ? Math.max(0.5, Math.min(ry, maxSetback)) : Math.max(0.4, Math.min(ry * 0.7, maxSetback));

      trimEndDist[i] = rx;
      trimStartDist[i + 1] = rx;

      const inEnd = { x: endA.x - dirIn.x * rx, y: endA.y - dirIn.y * rx };
      const dirOut = normalize({
        x: segEndPts[i + 1].x - startB.x,
        y: segEndPts[i + 1].y - startB.y
      });
      const outStart = { x: startB.x + dirOut.x * rx, y: startB.y + dirOut.y * rx };
      const loopCenter = { x: (inEnd.x + outStart.x) / 2, y: (inEnd.y + outStart.y) / 2 };

      // Determine SVG arc sweep flag from dirIn -> foldNormal
      const arcCross = cross(dirIn, foldNormal);
      const sweepFlag: 0 | 1 = arcCross >= 0 ? 1 : 0;

      // Rotated elliptical arc aligned with dirIn so paper-clip loop is always smooth regardless of leg angle
      const angleDeg = (Math.atan2(dirIn.y, dirIn.x) * 180) / Math.PI;
      const loopPath =
        cls.mode === 'crush'
          ? `M ${inEnd.x} ${inEnd.y} A ${rx} ${ry} ${angleDeg.toFixed(2)} 0 ${sweepFlag} ${outStart.x} ${outStart.y}`
          : `M ${inEnd.x} ${inEnd.y} A ${rx} ${ry} ${angleDeg.toFixed(2)} 0 ${sweepFlag} ${outStart.x} ${outStart.y}`;

      const labelPos = {
        x: (endA.x + startB.x) / 2 + dirIn.x * (14 * u),
        y: (endA.y + startB.y) / 2 + dirIn.y * (14 * u)
      };

      connectors.set(i, {
        bendIndex: i,
        mode: cls.mode,
        inEnd,
        outStart,
        arcPath: loopPath,
        loopCenter,
        rx,
        ry,
        sweepFlag,
        foldNormal,
        dirIn,
        interiorAngleDeg: cls.interiorAngleDeg,
        gapMm
      });

      crushGlyphs.push({
        bendIndex: i,
        segIndexIn: i,
        segIndexOut: i + 1,
        vertex: { x: (endA.x + startB.x) / 2, y: (endA.y + startB.y) / 2 },
        startVertex: endA,
        endVertex: startB,
        loopPath,
        labelPos,
        interiorAngleDeg: cls.interiorAngleDeg,
        isClosedCrush: cls.mode === 'crush',
        gapMm
      });
    }
  }

  for (let i = 0; i < points.length - 1; i++) {
    const rawP1 = segStartPts[i];
    const rawP2 = segEndPts[i];
    const len = Math.max(1e-4, dist(rawP1, rawP2));
    const unitVec = { x: (rawP2.x - rawP1.x) / len, y: (rawP2.y - rawP1.y) / len };
    const normalVec = { x: -unitVec.y, y: unitVec.x };

    const p1 =
      trimStartDist[i] > 0
        ? { x: rawP1.x + unitVec.x * trimStartDist[i], y: rawP1.y + unitVec.y * trimStartDist[i] }
        : rawP1;
    const p2 =
      trimEndDist[i] > 0
        ? { x: rawP2.x - unitVec.x * trimEndDist[i], y: rawP2.y - unitVec.y * trimEndDist[i] }
        : rawP2;

    if (i === 0) {
      pathCmds.push(`M ${p1.x} ${p1.y}`);
    } else if (!connectors.has(i - 1)) {
      pathCmds.push(`L ${p1.x} ${p1.y}`);
    }
    pathCmds.push(`L ${p2.x} ${p2.y}`);

    const conn = connectors.get(i);
    if (conn) {
      const segAngleDeg = (Math.atan2(conn.dirIn.y, conn.dirIn.x) * 180) / Math.PI;
      pathCmds.push(
        `A ${conn.rx} ${conn.ry} ${segAngleDeg.toFixed(2)} 0 ${conn.sweepFlag} ${conn.outStart.x} ${conn.outStart.y}`
      );
    }

    const prevConn = connectors.get(i - 1);
    displaySegments.push({
      segIndex: i,
      p1: rawP1,
      p2: rawP2,
      midpoint: { x: (rawP1.x + rawP2.x) / 2, y: (rawP1.y + rawP2.y) / 2 },
      unitVec,
      normalVec,
      lengthMm: segments[i]?.lengthMm || Math.round(len),
      isCrushedReturn: prevConn?.mode === 'crush',
      isTightOpenReturn: prevConn?.mode === 'tight_open'
    });
  }

  // Build smooth unbroken paint-side offset path along displaySegments + connectors
  const paintCmds: string[] = [];
  for (let i = 0; i < displaySegments.length; i++) {
    const seg = displaySegments[i];
    const startOff = {
      x: seg.p1.x + seg.unitVec.x * trimStartDist[i] + seg.normalVec.x * paintOffsetMm,
      y: seg.p1.y + seg.unitVec.y * trimStartDist[i] + seg.normalVec.y * paintOffsetMm
    };
    const endOff = {
      x: seg.p2.x - seg.unitVec.x * trimEndDist[i] + seg.normalVec.x * paintOffsetMm,
      y: seg.p2.y - seg.unitVec.y * trimEndDist[i] + seg.normalVec.y * paintOffsetMm
    };

    if (i === 0) {
      paintCmds.push(`M ${startOff.x} ${startOff.y}`);
    } else {
      const prevConn = connectors.get(i - 1);
      if (prevConn) {
        // Wrap smoothly around the paper-clip loop on either its outside (+ry) or inside (-ry)
        const prevNormal = displaySegments[i - 1].normalVec;
        const paintSideMatchesFoldOutside = dot(
          { x: prevNormal.x * paintSign, y: prevNormal.y * paintSign },
          prevConn.foldNormal
        ) < 0;
        const absOff = Math.abs(paintOffsetMm);
        const outerRx = paintSideMatchesFoldOutside
          ? prevConn.rx + absOff
          : Math.max(0.4, prevConn.rx - absOff);
        const outerRy = paintSideMatchesFoldOutside
          ? prevConn.ry + absOff
          : Math.max(0.4, prevConn.ry - absOff);
        const segAngleDeg = (Math.atan2(prevConn.dirIn.y, prevConn.dirIn.x) * 180) / Math.PI;
        paintCmds.push(
          `A ${outerRx} ${outerRy} ${segAngleDeg.toFixed(2)} 0 ${prevConn.sweepFlag} ${startOff.x} ${startOff.y}`
        );
      } else {
        // Standard corner miter / join
        paintCmds.push(`L ${startOff.x} ${startOff.y}`);
      }
    }
    paintCmds.push(`L ${endOff.x} ${endOff.y}`);
  }

  // Place explicit "PAINT" callout on the longest segment (away from any crushed flap)
  let longestIdx = 0;
  let longestLen = -1;
  for (let i = 0; i < displaySegments.length; i++) {
    const seg = displaySegments[i];
    const len = dist(seg.p1, seg.p2) * (seg.isCrushedReturn ? 0.45 : 1);
    if (len > longestLen) {
      longestLen = len;
      longestIdx = i;
    }
  }
  const anchorSeg = displaySegments[longestIdx];
  const targetPt = anchorSeg
    ? {
        x: anchorSeg.midpoint.x + anchorSeg.normalVec.x * paintOffsetMm,
        y: anchorSeg.midpoint.y + anchorSeg.normalVec.y * paintOffsetMm
      }
    : null;
  const labelPt = anchorSeg
    ? {
        x: anchorSeg.midpoint.x + anchorSeg.normalVec.x * (paintSign * 22 * u),
        y: anchorSeg.midpoint.y + anchorSeg.normalVec.y * (paintSign * 22 * u)
      }
    : null;

  const displayVertices: Point2D[] = [segStartPts[0]];
  for (let i = 0; i < segEndPts.length; i++) {
    displayVertices.push(segEndPts[i]);
  }

  return {
    displayPath: pathCmds.join(' '),
    displaySegments,
    displayVertices,
    crushGlyphs,
    paintSidePath: paintCmds.join(' '),
    paintLabelPt: labelPt,
    paintTargetPt: targetPt
  };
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

/**
 * Returns numeric denominator N for fixed workshop scale 1:N, or null for 'fit'.
 */
export function parseFixedScaleDenominator(scaleMode: FlashingScaleMode): number | null {
  if (scaleMode === '1:2') return 2;
  if (scaleMode === '1:5') return 5;
  if (scaleMode === '1:10') return 10;
  return null;
}

/**
 * Computes model units (mm) per CSS screen pixel for a given fixed workshop scale mode.
 * At 1:N, 1 mm on the flashing renders as (1 / N) real mm on screen = (CSS_PX_PER_MM / N) px.
 */
export function getFixedScaleModelUnitsPerPx(scaleMode: Exclude<FlashingScaleMode, 'fit'>): number {
  const denom = parseFixedScaleDenominator(scaleMode) || 5;
  return denom / CSS_PX_PER_MM;
}

/**
 * Computes an SVG ViewTransform locked to a workshop scale ('1:2', '1:5', '1:10').
 * When `preserveCenter` is passed (for example while editing leg lengths/angles),
 * the scale ratio stays strictly locked and the viewport center does not jump/reframe.
 */
export function computeFixedScaleView(params: {
  scaleMode: Exclude<FlashingScaleMode, 'fit'>;
  points: Point2D[];
  viewportWidth: number;
  viewportHeight: number;
  preserveCenter?: Point2D | null;
}): ViewTransform {
  const safeVpW = Math.max(200, params.viewportWidth);
  const safeVpH = Math.max(180, params.viewportHeight);
  const mmPerPx = getFixedScaleModelUnitsPerPx(params.scaleMode);
  const w = safeVpW * mmPerPx;
  const h = safeVpH * mmPerPx;

  let cx = 0;
  let cy = 0;
  if (params.preserveCenter && Number.isFinite(params.preserveCenter.x) && Number.isFinite(params.preserveCenter.y)) {
    cx = params.preserveCenter.x;
    cy = params.preserveCenter.y;
  } else {
    const bounds = calculateProfileBounds(params.points, 0.15);
    cx = bounds.centerX;
    cy = bounds.centerY;
  }

  return {
    x: cx - w / 2,
    y: cy - h / 2,
    w,
    h,
    zoomPercent: Math.round((1 / mmPerPx) * 100)
  };
}

/**
 * Computes a workshop scale bar readout.
 * Fixed scales (1:2, 1:5, 1:10) anchor a calibrated 100 mm reference bar.
 * Fit mode selects a clean engineering step (10/20/50/100/200/500 mm) near 80 px.
 */
export function computeScaleBarSpec(
  scaleMode: FlashingScaleMode,
  modelUnitsPerScreenPixel: number
): ScaleBarSpec {
  const mmPerPx = Math.max(0.02, modelUnitsPerScreenPixel);
  const approxRatio = Math.max(0.1, mmPerPx * CSS_PX_PER_MM);
  const ratioLabel =
    scaleMode !== 'fit'
      ? scaleMode
      : approxRatio >= 10
      ? `~1:${Math.round(approxRatio)}`
      : `~1:${approxRatio.toFixed(1)}`;

  if (scaleMode !== 'fit') {
    const lengthMm = 100;
    return {
      scaleMode,
      lengthMm,
      widthPx: lengthMm / mmPerPx,
      label: `${lengthMm} mm`,
      ratioLabel,
      mmPerPx,
      isCalibratedFixed: true
    };
  }

  const targetMm = mmPerPx * 84;
  const steps = [10, 20, 25, 50, 100, 150, 200, 250, 500, 1000];
  let best = 100;
  let bestDiff = Infinity;
  for (const s of steps) {
    const d = Math.abs(s - targetMm);
    if (d < bestDiff) {
      bestDiff = d;
      best = s;
    }
  }
  return {
    scaleMode,
    lengthMm: best,
    widthPx: best / mmPerPx,
    label: `${best} mm`,
    ratioLabel,
    mmPerPx,
    isCalibratedFixed: false
  };
}

// -------------------------------------------------------------
// TECHNICAL DIMENSIONING ENGINE (VARIOBEND PARALLEL WITNESS LINES)
// -------------------------------------------------------------

/**
 * Computes crisp, non-colliding dimension lines for all profile segments.
 * Uses displayGeometry when provided so doubled-back crush legs and tight folds
 * place their dimensions cleanly on the separated visual side.
 */
export function computeLegDimensions(
  points: Point2D[],
  segments: FlashingSegment[],
  modelUnitsPerScreenPixel: number = 1.0,
  selectedSegIndex: number | null = null,
  displayGeometry?: DisplayProfileGeometry,
  options?: ComputeLegDimensionsOptions
): LegDimensionAnnotation[] {
  if (points.length < 2) return [];

  const annotations: LegDimensionAnnotation[] = [];
  const u = Math.max(0.001, modelUnitsPerScreenPixel);
  const isCompact = Boolean(options?.compact || (options?.viewportWidthPx && options.viewportWidthPx <= 480));

  // Desired screen-space dimensions in pixels converted to model units:
  const baseOffsetModel = (isCompact ? 18 : 22) * u; // slightly tighter on compact mobile viewports
  const witnessOverhangModel = 3.5 * u; // 3.5px witness tick overhang
  const witnessGapModel = 3.0 * u; // 3px gap from profile outline
  const tickHalfLenModel = 4.5 * u; // 45-degree architectural slash length
  const shortSegmentThresholdModel = (isCompact ? 38 : 42) * u; // Below threshold on screen, treat as short

  const dispSegs = displayGeometry?.displaySegments;
  const segCount = dispSegs && dispSegs.length === points.length - 1 ? dispSegs.length : points.length - 1;

  for (let i = 0; i < segCount; i++) {
    const p1 = dispSegs ? dispSegs[i].p1 : points[i];
    const p2 = dispSegs ? dispSegs[i].p2 : points[i + 1];
    const legLen = dist(p1, p2);
    if (legLen < 1e-4) continue;

    const seg = segments[i];
    const lengthMm = seg?.lengthMm || Math.round(legLen);

    const unitVec = { x: (p2.x - p1.x) / legLen, y: (p2.y - p1.y) / legLen };
    // Left-hand normal (-y, x)
    const leftNormal = { x: -unitVec.y, y: unitVec.x };
    const rightNormal = { x: unitVec.y, y: -unitVec.x };

    const midpoint = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };

    // Determine optimal side (left vs right) by testing clearance against all OTHER display segments
    // (including adjacent segments when a tight/crush fold brings them parallel!)
    let leftClearance = Infinity;
    let rightClearance = Infinity;

    const testOffset = baseOffsetModel * 1.4;
    const testPtLeft = { x: midpoint.x + leftNormal.x * testOffset, y: midpoint.y + leftNormal.y * testOffset };
    const testPtRight = { x: midpoint.x + rightNormal.x * testOffset, y: midpoint.y + rightNormal.y * testOffset };

    for (let j = 0; j < segCount; j++) {
      if (j === i) continue;
      const q1 = dispSegs ? dispSegs[j].p1 : points[j];
      const q2 = dispSegs ? dispSegs[j].p2 : points[j + 1];
      // Skip immediate perpendicular neighbors unless parallel/tight fold
      if (j === i - 1 || j === i + 1) {
        const qVec = normalize({ x: q2.x - q1.x, y: q2.y - q1.y });
        if (Math.abs(dot(unitVec, qVec)) < 0.85) continue;
      }
      const dL = pointToSegmentDist(testPtLeft, q1, q2);
      const dR = pointToSegmentDist(testPtRight, q1, q2);
      if (dL < leftClearance) leftClearance = dL;
      if (dR < rightClearance) rightClearance = dR;
    }

    // Default to leftNormal unless rightNormal has substantially better clearance
    const chosenSide: 'left' | 'right' = rightClearance > leftClearance + 2 * u ? 'right' : 'left';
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
    const slashDir = normalize({ x: unitVec.x + normal.x, y: unitVec.y + normal.y });
    const tick1P1 = { x: dimP1.x - slashDir.x * tickHalfLenModel, y: dimP1.y - slashDir.y * tickHalfLenModel };
    const tick1P2 = { x: dimP1.x + slashDir.x * tickHalfLenModel, y: dimP1.y + slashDir.y * tickHalfLenModel };

    const tick2P1 = { x: dimP2.x - slashDir.x * tickHalfLenModel, y: dimP2.y - slashDir.y * tickHalfLenModel };
    const tick2P2 = { x: dimP2.x + slashDir.x * tickHalfLenModel, y: dimP2.y + slashDir.y * tickHalfLenModel };

    // Orientation angle for text: parallel to the segment, but flipped so it is never upside down
    const angleRad = Math.atan2(unitVec.y, unitVec.x);
    let angleDeg = (angleRad * 180) / Math.PI;
    if (angleDeg > 90) angleDeg -= 180;
    else if (angleDeg < -90) angleDeg += 180;

    let textAnchor: Point2D;
    let isExterior = false;
    let arrowLeaderPath: string | undefined = undefined;

    if (!isShort) {
      textAnchor = {
        x: (dimP1.x + dimP2.x) / 2,
        y: (dimP1.y + dimP2.y) / 2
      };
    } else {
      // Short segment (e.g. 12mm crush/hem, 15mm drip): offset cleanly onto exterior dimension side
      isExterior = true;
      const exteriorOffset = 16 * u;
      textAnchor = {
        x: (dimP1.x + dimP2.x) / 2 + normal.x * exteriorOffset,
        y: (dimP1.y + dimP2.y) / 2 + normal.y * exteriorOffset
      };
      const dimMid = { x: (dimP1.x + dimP2.x) / 2, y: (dimP1.y + dimP2.y) / 2 };
      arrowLeaderPath = `M ${dimMid.x} ${dimMid.y} L ${textAnchor.x} ${textAnchor.y}`;
    }

    const screenLengthPx = legLen / u;
    const badgeWidthPx = Math.max(38, String(lengthMm).length * 8 + 16);
    const badgeHeightPx = 18;
    const minRequiredScreenPx = badgeWidthPx + 10;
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

  // Screen-space collision tightening pass: keep visible badges from overlapping on dense or compact viewports
  const padPx = isCompact ? 5 : 7;
  const placedBoxes: { cx: number; cy: number; hw: number; hh: number; segIndex: number }[] = [];

  // Process selected leg first, then longer legs, so critical dims claim prime spots
  const priorityOrder = [...annotations].sort((a, b) => {
    const aSel = selectedSegIndex === a.segIndex ? 1 : 0;
    const bSel = selectedSegIndex === b.segIndex ? 1 : 0;
    if (aSel !== bSel) return bSel - aSel;
    return b.lengthMm - a.lengthMm;
  });

  const boxesOverlap = (
    a: { cx: number; cy: number; hw: number; hh: number },
    b: { cx: number; cy: number; hw: number; hh: number }
  ) =>
    Math.abs(a.cx - b.cx) < a.hw + b.hw + padPx && Math.abs(a.cy - b.cy) < a.hh + b.hh + padPx;

  for (const dim of priorityOrder) {
    if (!dim.visible) continue;
    const hw = dim.badgeWidthPx / 2;
    const hh = dim.badgeHeightPx / 2;
    let cx = dim.textAnchor.x / u;
    let cy = dim.textAnchor.y / u;

    const collides = (x: number, y: number) =>
      placedBoxes.some((other) => boxesOverlap({ cx: x, cy: y, hw, hh }, other));

    if (collides(cx, cy)) {
      const nudgeCandidates = [
        { dx: dim.normalVec.x * 20, dy: dim.normalVec.y * 20 },
        { dx: -dim.normalVec.x * 22, dy: -dim.normalVec.y * 22 },
        { dx: dim.normalVec.x * 36, dy: dim.normalVec.y * 36 },
        { dx: dim.unitVec.x * 24, dy: dim.unitVec.y * 24 },
        { dx: -dim.unitVec.x * 24, dy: -dim.unitVec.y * 24 }
      ];
      let resolved = false;
      for (const cand of nudgeCandidates) {
        const nx = cx + cand.dx;
        const ny = cy + cand.dy;
        if (!collides(nx, ny)) {
          cx = nx;
          cy = ny;
          dim.textAnchor = { x: cx * u, y: cy * u };
          const dimMid = {
            x: (dim.dimP1.x + dim.dimP2.x) / 2,
            y: (dim.dimP1.y + dim.dimP2.y) / 2
          };
          dim.arrowLeaderPath = `M ${dimMid.x} ${dimMid.y} L ${dim.textAnchor.x} ${dim.textAnchor.y}`;
          resolved = true;
          break;
        }
      }
      if (!resolved && selectedSegIndex !== dim.segIndex && dim.screenLengthPx < 52) {
        dim.visible = false;
        continue;
      }
    }

    placedBoxes.push({ cx, cy, hw, hh, segIndex: dim.segIndex });
  }

  return annotations;
}

// -------------------------------------------------------------
// TECHNICAL ANGULAR DIMENSIONING (VARIOBEND REAL BEND ARCS)
// -------------------------------------------------------------

/**
 * Computes precision circular angular arcs centered on bend vertices.
 * For 0° crush folds and 1°–8° tight open bends, aligns arc/label with the separated
 * Variobend paper-clip glyph so bend callouts never collapse or vanish.
 */
export function computeBendAngleAnnotations(
  points: Point2D[],
  segments: FlashingSegment[],
  modelUnitsPerScreenPixel: number = 1.0,
  selectedBendIndex: number | null = null,
  displayGeometry?: DisplayProfileGeometry
): BendAngleAnnotation[] {
  if (points.length < 3) return [];

  const annotations: BendAngleAnnotation[] = [];
  const u = Math.max(0.001, modelUnitsPerScreenPixel);
  const arcRadiusModel = 18 * u; // 18px arc radius in screen space
  const glyphByBend = new Map<number, CrushFoldGlyph>();
  displayGeometry?.crushGlyphs.forEach((g) => glyphByBend.set(g.bendIndex, g));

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

    const seg = segments[i - 1];
    const segNext = segments[i];
    const isLastBend = i === points.length - 2;
    const cls = classifyTightBend(pPrev, vertex, pNext, seg, segNext, isLastBend);
    const storedInterior =
      cls.mode === 'crush'
        ? cls.interiorAngleDeg
        : seg?.angleDeg !== undefined
        ? seg.angleDeg
        : interiorAngleDeg;
    const bendAngleDeg = Math.abs(180 - storedInterior);

    const inVec = { x: vertex.x - pPrev.x, y: vertex.y - pPrev.y };
    const outVec = { x: pNext.x - vertex.x, y: pNext.y - vertex.y };
    const cp = cross(inVec, outVec);
    const turnDirection: -1 | 1 = cls.turnDirection;

    const maxAllowedRadius = Math.min(l1, l2) * 0.42;
    const effectiveRadius = Math.max(8 * u, Math.min(arcRadiusModel, maxAllowedRadius));

    const startPt = { x: vertex.x + u1.x * effectiveRadius, y: vertex.y + u1.y * effectiveRadius };
    const endPt = { x: vertex.x + u2.x * effectiveRadius, y: vertex.y + u2.y * effectiveRadius };

    const bisectorRaw = { x: u1.x + u2.x, y: u1.y + u2.y };
    const bisectorLen = Math.hypot(bisectorRaw.x, bisectorRaw.y);
    const bisector =
      bisectorLen > 1e-4
        ? { x: bisectorRaw.x / bisectorLen, y: bisectorRaw.y / bisectorLen }
        : { x: -u1.y, y: u1.x };

    const isCrushOrTight = cls.mode !== 'none' || storedInterior <= 8;
    const glyph = glyphByBend.get(i - 1);

    let arcPath: string;
    let effectiveStartPt = startPt;
    let effectiveEndPt = endPt;
    let labelPos: Point2D;
    let effectiveVertex = vertex;

    if (isCrushOrTight && glyph) {
      effectiveVertex = glyph.vertex;
      effectiveStartPt = glyph.startVertex;
      effectiveEndPt = glyph.endVertex;
      arcPath = glyph.loopPath;
      labelPos = glyph.labelPos;
    } else if (isCrushOrTight) {
      const hemR = Math.max(5 * u, Math.min(9 * u, Math.min(l1, l2) * 0.35));
      const perpDir = cp >= 0 ? { x: -u1.y, y: u1.x } : { x: u1.y, y: -u1.x };
      const topPt = {
        x: vertex.x + u1.x * hemR + perpDir.x * (hemR * 0.5),
        y: vertex.y + u1.y * hemR + perpDir.y * (hemR * 0.5)
      };
      const botPt = {
        x: vertex.x + u1.x * hemR - perpDir.x * (hemR * 0.5),
        y: vertex.y + u1.y * hemR - perpDir.y * (hemR * 0.5)
      };
      effectiveStartPt = topPt;
      effectiveEndPt = botPt;
      arcPath = `M ${topPt.x} ${topPt.y} A ${hemR} ${hemR} 0 1 ${cp >= 0 ? 0 : 1} ${botPt.x} ${botPt.y}`;
      const outDir = { x: -u1.x, y: -u1.y };
      labelPos = {
        x: vertex.x + outDir.x * (hemR + 14 * u),
        y: vertex.y + outDir.y * (hemR + 14 * u)
      };
    } else {
      const dispVertex = displayGeometry?.displaySegments[i - 1]?.p2 || vertex;
      effectiveVertex = dispVertex;
      const dStart = { x: dispVertex.x + u1.x * effectiveRadius, y: dispVertex.y + u1.y * effectiveRadius };
      const dEnd = { x: dispVertex.x + u2.x * effectiveRadius, y: dispVertex.y + u2.y * effectiveRadius };
      effectiveStartPt = dStart;
      effectiveEndPt = dEnd;

      const sweepCp = cross(u1, u2);
      const sweepFlag = sweepCp > 0 ? 1 : 0;
      const isLargeArc = interiorAngleDeg > 180 ? 1 : 0;

      arcPath = `M ${dStart.x} ${dStart.y} A ${effectiveRadius} ${effectiveRadius} 0 ${isLargeArc} ${sweepFlag} ${dEnd.x} ${dEnd.y}`;

      const labelDistance = effectiveRadius + 12 * u;
      labelPos = {
        x: dispVertex.x + bisector.x * labelDistance,
        y: dispVertex.y + bisector.y * labelDistance
      };
    }

    const minAdjScreenPx = Math.min(l1, l2) / u;
    const isBendSelected = selectedBendIndex === i - 1;
    // Always keep crush folds / tight bends legible even when zoomed out
    const visible = minAdjScreenPx >= 16 || isBendSelected || isCrushOrTight;

    annotations.push({
      bendIndex: i - 1,
      vertex: effectiveVertex,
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

  // Resolve screen-space collisions between bend angle badges on dense/small profiles
  const placedBendBoxes: { cx: number; cy: number; hw: number; hh: number }[] = [];
  for (const bend of annotations) {
    if (!bend.visible) continue;
    const isCrush = bend.interiorAngleDeg <= 2;
    const hw = (isCrush ? 56 : 34) / 2;
    const hh = 8;
    const cx = bend.labelPos.x / u;
    const cy = bend.labelPos.y / u;
    const collides = (x: number, y: number) =>
      placedBendBoxes.some(
        (b) => Math.abs(b.cx - x) < b.hw + hw + 4 && Math.abs(b.cy - y) < b.hh + hh + 4
      );
    if (collides(cx, cy)) {
      const dir = normalize({
        x: bend.labelPos.x - bend.vertex.x,
        y: bend.labelPos.y - bend.vertex.y
      });
      const shiftedX = (cx + dir.x * 16) * u;
      const shiftedY = (cy + dir.y * 16) * u;
      if (!collides(shiftedX / u, shiftedY / u)) {
        bend.labelPos = { x: shiftedX, y: shiftedY };
      } else if (selectedBendIndex !== bend.bendIndex && !isCrush) {
        bend.visible = false;
        continue;
      }
    }
    placedBendBoxes.push({
      cx: bend.labelPos.x / u,
      cy: bend.labelPos.y / u,
      hw,
      hh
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

