/**
 * Layered wall assembly and real cladding profile geometry.
 *
 * Depth convention (local z of a wall facet group): z = 0 is the roof plane
 * footprint edge (the facet line), and +z runs INWARD into the building.
 * Every wall layer therefore sits inside the drawn roof footprint, with the
 * same small roof sheet overhang (WALL_SHEET_OVERHANG_M) past the outer wall
 * skin on every face.
 *
 * Layers, from outside in: cladding profile (board steps or tray ribs),
 * backing sheet, underlay, drained cavity with battens, then the structural
 * core. The same profile numbers drive the take-off, so the picture matches
 * the order.
 */

import type { WallCladdingRegion, WallFacet } from '../../../types/exactRoofing';
import type { WallProfile } from '../../../types/wallProfiles';
import { NZ_WALL_CLADDING_DEFAULTS } from '../../../types/wallProfiles';

/** Roof sheet overhang from the roof plane edge to the outer wall skin (m). */
export const WALL_SHEET_OVERHANG_M = 0.05;

/** Profile detail depth: tray rib height, or board thickness for boards. */
export function wallProfileDetailDepth(profile: WallProfile, cladT: number): number {
  if (profile.direction === 'vertical') {
    return Math.max(0.004, Math.min(0.06, (profile.ribHeightMm || 16) / 1000));
  }
  return Math.max(0.004, cladT);
}

export interface WallAssembly {
  totalT: number;
  coreT: number;
  cavityT: number;
  battenT: number;
  cladT: number;
  /** Roof sheet overhang from the roof plane edge to the outermost wall skin. */
  overhang: number;
  /** Profile detail depth: board thickness (horizontal) or rib height (vertical). */
  detailDepth: number;
  /** Depth of the outermost wall skin (rib top or board face), from the roof edge. */
  zSkin: number;
  /** Outer face of the cladding backing sheet. */
  zCladFace: number;
  /** Inner face of the cladding backing sheet = front of the drained cavity. */
  zCladBack: number;
  /** Front face of the cavity battens (the underlay sits just in front of this). */
  zBattenFront: number;
  /** Front face of the structural core (cavity side). */
  zCoreFront: number;
  /** Back face of the structural core (deepest, inside the building). */
  zBack: number;
  backingT: number;
  underlayT: number;
}

export interface DetailBox {
  w: number;
  h: number;
  d: number;
  x: number;
  y: number;
  z: number;
  /**
   * Set instead of a plain rectangle when the piece is cut by a gable rake.
   * Polygon points are in face-local (u along the face, v up) metres, the
   * extrusion starts at z and runs d inward.
   */
  poly?: Array<{ u: number; v: number }>;
}

const EPS = 0.004;

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

/**
 * Local top height (metres above facet.bottomZ) at distance u along the face.
 * Returns null when the face has no raked top. Mirrors the rake rule the wall
 * core uses so cladding, battens and underlay all share one roofline.
 */
function rakedTopFn(facet: WallFacet): ((u: number) => number) | null {
  if (!facet.roofProfile || facet.roofProfile.length < 2) return null;
  if (facet.heightSource !== 'roof') return null;
  if (facet.kind === 'parapet' || facet.kind === 'wing' || facet.kind === 'secondary') return null;
  const L = facet.lengthM;
  const pts = facet.roofProfile
    .map((p) => ({
      u: clamp(p.distM, 0, L),
      v: Math.max(0.25, p.topZ - facet.bottomZ)
    }))
    .sort((a, b) => a.u - b.u);
  return (u: number) => {
    if (u <= pts[0].u) return pts[0].v;
    if (u >= pts[pts.length - 1].u) return pts[pts.length - 1].v;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i];
      const b = pts[i + 1];
      if (u >= a.u && u <= b.u && b.u - a.u > 1e-6) {
        return a.v + ((b.v - a.v) * (u - a.u)) / (b.u - a.u);
      }
    }
    return pts[pts.length - 1].v;
  };
}

/**
 * Clips a horizontal band [a..b] x [vy0..vy1] against the rake. Returns null
 * when the band is fully below the rake (plain rectangle), [] when it is fully
 * above it, or the trimmed polygon(s) when the rake cuts through it.
 */
function clipBandToRake(params: {
  a: number;
  b: number;
  vy0: number;
  vy1: number;
  top: (u: number) => number;
  rakePoints: number[];
}): Array<Array<{ u: number; v: number }>> | null {
  const { a, b, vy0, vy1, top, rakePoints } = params;
  if (b - a < 0.02 || vy1 - vy0 < 0.004) return [];
  const samples = [a, ...rakePoints.filter((u) => u > a + 1e-4 && u < b - 1e-4), b].sort(
    (x, y) => x - y
  );
  const breaks = new Set<number>(samples);
  for (let i = 0; i < samples.length - 1; i += 1) {
    const s0 = samples[i];
    const s1 = samples[i + 1];
    if (s1 - s0 < 1e-5) continue;
    const t0 = top(s0);
    const t1 = top(s1);
    [vy0, vy1].forEach((level) => {
      if ((t0 - level) * (t1 - level) < 0) {
        const ratio = (level - t0) / (t1 - t0);
        breaks.add(s0 + (s1 - s0) * ratio);
      }
    });
  }
  const us = Array.from(breaks).sort((x, y) => x - y);
  const topAt = (u: number) => Math.min(vy1, top(u));
  // Every breakpoint is above the band top: plain rectangle.
  if (us.every((u) => topAt(u) >= vy1 - 1e-4)) return null;

  const polys: Array<Array<{ u: number; v: number }>> = [];
  let run: number[] = [];
  const flushRun = () => {
    const first = run[0];
    const last = run[run.length - 1];
    if (run.length >= 2 && last - first > 0.03) {
      const pts: Array<{ u: number; v: number }> = [
        { u: first, v: vy0 },
        { u: last, v: vy0 }
      ];
      for (let i = run.length - 1; i >= 0; i -= 1) {
        const u = run[i];
        const v = Math.max(vy0, topAt(u));
        const prev = pts[pts.length - 1];
        if (Math.abs(prev.u - u) < 1e-4 && Math.abs(prev.v - v) < 1e-4) continue;
        pts.push({ u, v });
      }
      if (pts.length >= 3) polys.push(pts);
    }
    run = [];
  };
  for (let i = 0; i < us.length - 1; i += 1) {
    const u0 = us[i];
    const u1 = us[i + 1];
    const mid = (u0 + u1) / 2;
    const valid = topAt(mid) - vy0 > 0.006;
    if (valid) {
      if (run.length === 0) {
        run.push(u0, u1);
      } else {
        run.push(u1);
      }
    } else {
      flushRun();
    }
  }
  flushRun();
  return polys;
}

/**
 * Polygon for a narrow vertical piece (tray rib or vertical batten) that is
 * cut by the rake. The top edge follows the rake line exactly, so the gable
 * reads as one clean cut instead of a stair of flat-topped pieces.
 * Returns null when the piece is fully above the rake or still a plain
 * rectangle below it.
 */
function verticalRakePolygon(params: {
  u: number;
  halfW: number;
  v0: number;
  v1: number;
  top: (u: number) => number;
  lengthM: number;
}): { poly: Array<{ u: number; v: number }> } | null {
  const { u, halfW, v0, v1, top, lengthM } = params;
  const uL = clamp(u - halfW, 0, lengthM);
  const uR = clamp(u + halfW, 0, lengthM);
  if (uR - uL < 0.002) return null;
  const tL = Math.min(v1, top(uL));
  const tR = Math.min(v1, top(uR));
  const tMax = Math.max(tL, tR);
  if (tMax <= v0 + 0.02) return null;
  if (tL >= v1 - 1e-4 && tR >= v1 - 1e-4) return null;
  const pts: Array<{ u: number; v: number }> = [];
  const push = (pu: number, pv: number) => {
    const vv = +(Math.max(v0, Math.min(v1, pv))).toFixed(4);
    const uu = +pu.toFixed(4);
    const last = pts[pts.length - 1];
    if (last && Math.abs(last.u - uu) < 0.003 && Math.abs(last.v - vv) < 0.003) return;
    pts.push({ u: uu, v: vv });
  };
  push(uL, v0);
  push(uR, v0);
  if (tR > v0 + 0.004) push(uR, tR);
  if (tL > v0 + 0.004) push(uL, tL);
  if (pts.length >= 3) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (Math.abs(first.u - last.u) < 0.003 && Math.abs(first.v - last.v) < 0.003) pts.pop();
  }
  if (pts.length < 3) return null;
  return { poly: pts };
}

/** Resolve the layer depths for a profile inside a nominal wall depth. */
export function getWallAssembly(profile: WallProfile, nominalT = 0.14): WallAssembly {
  const cavityT = Math.max(0, (profile.cavityDepthMm || NZ_WALL_CLADDING_DEFAULTS.cavityDepthMm) / 1000);
  const battenT = Math.max(0, (profile.battenDepthMm || NZ_WALL_CLADDING_DEFAULTS.battenDepthMm) / 1000);
  const cladT = Math.max(0.004, (profile.sheetThicknessMm || 18) / 1000);
  const totalT = Math.max(0.06, nominalT);
  const coreT = Math.max(0.03, totalT - cavityT - battenT - cladT);
  const overhang = WALL_SHEET_OVERHANG_M;
  const detailDepth = wallProfileDetailDepth(profile, cladT);
  const backingT = Math.max(0.0015, Math.min(0.003, cladT * 0.5));
  const underlayT = Math.min(0.004, Math.max(0.001, cavityT));
  const zSkin = overhang;
  const zCladFace = zSkin + detailDepth;
  const zCladBack = zCladFace + backingT;
  const zBattenFront = zCladBack + cavityT;
  const zCoreFront = zBattenFront + battenT;
  const zBack = zCoreFront + coreT;
  return {
    totalT,
    coreT,
    cavityT,
    battenT,
    cladT,
    overhang,
    detailDepth,
    zSkin: +zSkin.toFixed(4),
    zCladFace: +zCladFace.toFixed(4),
    zCladBack: +zCladBack.toFixed(4),
    zBattenFront: +zBattenFront.toFixed(4),
    zCoreFront: +zCoreFront.toFixed(4),
    zBack: +zBack.toFixed(4),
    backingT: +backingT.toFixed(4),
    underlayT: +underlayT.toFixed(4)
  };
}

function sanitizedOpenings(facet: WallFacet): Array<{ u0: number; u1: number; v0: number; v1: number }> {
  const L = Math.max(0, facet.lengthM);
  const H = Math.max(0, facet.heightM);
  return (facet.openings || [])
    .map((o) => ({
      u0: clamp(o.distFromStartM, 0, L),
      u1: clamp(o.distFromStartM + o.widthM, 0, L),
      v0: clamp(o.sillHeightM, 0, H),
      v1: clamp(o.sillHeightM + o.heightM, 0, H)
    }))
    .filter((o) => o.u1 - o.u0 > 0.02 && o.v1 - o.v0 > 0.02);
}

function spansExcluding(
  start: number,
  end: number,
  cuts: Array<[number, number]>
): Array<[number, number]> {
  if (end - start < 0.02) return [];
  const clean = cuts
    .map(([a, b]) => [Math.max(start, Math.min(end, a)), Math.max(start, Math.min(end, b))] as [number, number])
    .filter(([a, b]) => b - a > EPS)
    .sort((a, b) => a[0] - b[0]);
  const spans: Array<[number, number]> = [];
  let cursor = start;
  clean.forEach(([a, b]) => {
    if (a - cursor >= 0.02) spans.push([cursor, a]);
    cursor = Math.max(cursor, b);
  });
  if (end - cursor >= 0.02) spans.push([cursor, end]);
  return spans;
}

/**
 * Board steps (horizontal cladding) or tray ribs (vertical cladding) for one
 * region of one face. Boxes are in face-local space: x along the face, y up,
 * z inward from the roof plane edge (the outermost skin is `assembly.zSkin`).
 */
export function buildCladdingDetailBoxes(params: {
  facet: WallFacet;
  region: Pick<WallCladdingRegion, 'uStartM' | 'uEndM' | 'vStartM' | 'vEndM'>;
  profile: WallProfile;
  assembly: WallAssembly;
}): DetailBox[] {
  const { facet, region, profile, assembly } = params;
  const boxes: DetailBox[] = [];
  const openings = sanitizedOpenings(facet);
  const u0 = region.uStartM;
  const u1 = region.uEndM;
  const v0 = region.vStartM;
  const v1 = region.vEndM;
  if (u1 - u0 < 0.05 || v1 - v0 < 0.05) return boxes;

  const horizontal = profile.direction !== 'vertical';
  const cladT = assembly.cladT;
  const topFn = rakedTopFn(facet);
  const rakePoints = topFn
    ? (facet.roofProfile || []).map((p) => clamp(p.distM, 0, facet.lengthM))
    : [];

  if (horizontal) {
    const courseH = Math.max(0.04, (profile.courseHeightMm || profile.coverWidthMm) / 1000);
    const visibleH = Math.max(0.02, courseH - Math.min(0.012, courseH * 0.09));
    const boardDepth = Math.max(0.004, cladT);
    // Outer board face sits on the outermost wall skin; the board runs inward.
    const boardFaceZ = assembly.zSkin;
    let v = v0;
    let guard = 0;
    while (v < v1 - 0.01 && guard < 500) {
      guard += 1;
      const top = Math.min(v1, v + courseH);
      const bandH = Math.min(visibleH, top - v);
      const cuts = openings
        .filter((o) => o.v1 > v + EPS && o.v0 < top - EPS)
        .map((o) => [o.u0, o.u1] as [number, number]);
      spansExcluding(u0, u1, cuts).forEach(([a, b]) => {
        if (b - a < 0.05 || bandH < 0.004) return;
        if (topFn) {
          const clipped = clipBandToRake({ a, b, vy0: v, vy1: v + bandH, top: topFn, rakePoints });
          if (clipped !== null) {
            clipped.forEach((poly) => {
              boxes.push({
                w: +(b - a).toFixed(4),
                h: +bandH.toFixed(4),
                d: boardDepth,
                x: +((a + b) / 2).toFixed(4),
                y: +(v + bandH / 2).toFixed(4),
                z: +boardFaceZ.toFixed(4),
                poly
              });
            });
            return;
          }
        }
        boxes.push({
          w: +(b - a).toFixed(4),
          h: +bandH.toFixed(4),
          d: boardDepth,
          x: +((a + b) / 2).toFixed(4),
          y: +(v + bandH / 2).toFixed(4),
          z: +(boardFaceZ + boardDepth / 2).toFixed(4)
        });
      });
      v = top;
    }
    return boxes;
  }

  const cover = Math.max(0.05, profile.coverWidthMm / 1000);
  const ribW = Math.max(0.02, Math.min(0.06, (profile.ribCentresMm || 76) / 1000 / 1.6));
  const ribH = assembly.detailDepth;
  const centres = Math.max(0.03, (profile.ribCentresMm || cover * 1000) / 1000);
  const ribFaceZ = assembly.zSkin;
  const firstU = u0 + Math.min(centres, cover) * 0.5;
  let guard = 0;
  for (let u = firstU; u < u1 - 0.01 && guard < 400; u += centres) {
    guard += 1;
    const cuts = openings
      .filter((o) => o.u1 > u - ribW / 2 && o.u0 < u + ribW / 2)
      .map((o) => [o.v0, o.v1] as [number, number]);
    spansExcluding(v0, v1, cuts).forEach(([a, b]) => {
      if (topFn) {
        const clipped = verticalRakePolygon({
          u,
          halfW: ribW / 2,
          v0: a,
          v1: b,
          top: topFn,
          lengthM: facet.lengthM
        });
        if (clipped) {
          boxes.push({
            w: ribW,
            h: +(b - a).toFixed(4),
            d: ribH,
            x: +u.toFixed(4),
            y: +((a + b) / 2).toFixed(4),
            z: +ribFaceZ.toFixed(4),
            poly: clipped.poly
          });
          return;
        }
        // Fully above the rake: nothing left of this piece.
        const uL = clamp(u - ribW / 2, 0, facet.lengthM);
        const uR = clamp(u + ribW / 2, 0, facet.lengthM);
        if (Math.min(b, topFn(uL), topFn(uR)) <= a + 0.02) return;
      }
      if (b - a < 0.05) return;
      boxes.push({
        w: ribW,
        h: +(b - a).toFixed(4),
        d: ribH,
        x: +u.toFixed(4),
        y: +((a + b) / 2).toFixed(4),
        z: +(ribFaceZ + ribH / 2).toFixed(4)
      });
    });
  }
  return boxes;
}

/** Vertical or horizontal cavity battens behind the cladding. */
export function buildBattenBoxes(params: {
  facet: WallFacet;
  region: Pick<WallCladdingRegion, 'uStartM' | 'uEndM' | 'vStartM' | 'vEndM'>;
  profile: WallProfile;
  assembly: WallAssembly;
}): DetailBox[] {
  const { facet, region, profile, assembly } = params;
  const openings = sanitizedOpenings(facet);
  const u0 = region.uStartM;
  const u1 = region.uEndM;
  const v0 = region.vStartM;
  const v1 = region.vEndM;
  const spacing = Math.max(0.2, (profile.battenCentresMm || 600) / 1000);
  const width = Math.max(0.02, (profile.battenWidthMm || 45) / 1000);
  const depth = Math.max(0.005, assembly.battenT || 0.02);
  const battenFrontZ = assembly.zBattenFront;
  const boxes: DetailBox[] = [];
  const topFn = rakedTopFn(facet);
  const rakePoints = topFn
    ? (facet.roofProfile || []).map((p) => clamp(p.distM, 0, facet.lengthM))
    : [];

  if (profile.direction !== 'vertical') {
    for (let u = u0 + spacing * 0.5; u < u1 - 0.01; u += spacing) {
      const cuts = openings
        .filter((o) => o.u1 > u - width / 2 && o.u0 < u + width / 2)
        .map((o) => [o.v0, o.v1] as [number, number]);
      spansExcluding(v0, v1, cuts).forEach(([a, b]) => {
        if (topFn) {
          const clipped = verticalRakePolygon({
            u,
            halfW: width / 2,
            v0: a,
            v1: b,
            top: topFn,
            lengthM: facet.lengthM
          });
          if (clipped) {
            boxes.push({
              w: width,
              h: +(b - a).toFixed(4),
              d: depth,
              x: +u.toFixed(4),
              y: +((a + b) / 2).toFixed(4),
              z: +battenFrontZ.toFixed(4),
              poly: clipped.poly
            });
            return;
          }
          const uL = clamp(u - width / 2, 0, facet.lengthM);
          const uR = clamp(u + width / 2, 0, facet.lengthM);
          if (Math.min(b, topFn(uL), topFn(uR)) <= a + 0.02) return;
        }
        if (b - a < 0.05) return;
        boxes.push({
          w: width,
          h: +(b - a).toFixed(4),
          d: depth,
          x: +u.toFixed(4),
          y: +((a + b) / 2).toFixed(4),
          z: +(battenFrontZ + depth / 2).toFixed(4)
        });
      });
    }
    return boxes;
  }

  for (let v = v0 + spacing * 0.5; v < v1 - 0.01; v += spacing) {
    const cuts = openings
      .filter((o) => o.v1 > v - width / 2 && o.v0 < v + width / 2)
      .map((o) => [o.u0, o.u1] as [number, number]);
    spansExcluding(u0, u1, cuts).forEach(([a, b]) => {
      if (b - a < 0.05) return;
      if (topFn) {
        const clipped = clipBandToRake({
          a,
          b,
          vy0: v - width / 2,
          vy1: v + width / 2,
          top: topFn,
          rakePoints
        });
        if (clipped !== null) {
          clipped.forEach((poly) => {
            boxes.push({
              w: +(b - a).toFixed(4),
              h: width,
              d: depth,
              x: +((a + b) / 2).toFixed(4),
              y: +v.toFixed(4),
              z: +battenFrontZ.toFixed(4),
              poly
            });
          });
          return;
        }
      }
      boxes.push({
        w: +(b - a).toFixed(4),
        h: width,
        d: depth,
        x: +((a + b) / 2).toFixed(4),
        y: +v.toFixed(4),
        z: +(battenFrontZ + depth / 2).toFixed(4)
      });
    });
  }
  return boxes;
}

/** Material colour and finish from the profile. */
export function profileFinishMaterial(profile: WallProfile): {
  color: string;
  roughness: number;
  metalness: number;
  envMapIntensity: number;
} {
  const metal = profile.category === 'longrun_tray' || profile.category === 'extruded_aluminium';
  const finishRough =
    profile.finish === 'anodised' ? 0.26 : profile.finish === 'powder_coat' ? 0.38 : profile.roughness;
  return {
    color: profile.colourHex,
    roughness: Math.max(0.05, Math.min(1, finishRough)),
    metalness: metal ? Math.max(0.35, profile.metalness) : Math.min(0.15, profile.metalness),
    envMapIntensity: metal ? 1.25 : 0.85
  };
}
