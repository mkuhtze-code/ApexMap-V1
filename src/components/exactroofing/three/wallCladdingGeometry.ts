/**
 * Layered wall assembly and real cladding profile geometry.
 *
 * Layers, from inside out: structural core, drained cavity with battens,
 * underlay, then the cladding profile with its real board steps or tray ribs.
 * The same numbers drive the take-off, so the picture matches the order.
 */

import type { WallCladdingRegion, WallFacet } from '../../../types/exactRoofing';
import type { WallProfile } from '../../../types/wallProfiles';
import { NZ_WALL_CLADDING_DEFAULTS } from '../../../types/wallProfiles';

export interface WallAssembly {
  totalT: number;
  coreT: number;
  cavityT: number;
  battenT: number;
  cladT: number;
  /** z of the inner face (back of the core). */
  zBack: number;
  /** z of the cavity face of the core (start of the battens). */
  zCoreFront: number;
  /** z where the cladding starts (front of the battens). */
  zCladBase: number;
  /** z of the outer cladding face. */
  zOuter: number;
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
   * extrusion starts at z and runs d outward.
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
  const eps = 0.004;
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

/** Resolve the layer thicknesses for a profile inside a nominal wall depth. */
export function getWallAssembly(profile: WallProfile, nominalT = 0.14): WallAssembly {
  const cavityT = Math.max(0, (profile.cavityDepthMm || NZ_WALL_CLADDING_DEFAULTS.cavityDepthMm) / 1000);
  const battenT = Math.max(0, (profile.battenDepthMm || NZ_WALL_CLADDING_DEFAULTS.battenDepthMm) / 1000);
  const cladT = Math.max(0.004, (profile.sheetThicknessMm || 18) / 1000);
  const totalT = Math.max(0.06, nominalT);
  const coreT = Math.max(0.03, totalT - cavityT - battenT - cladT);
  const zBack = -totalT / 2;
  const zCoreFront = zBack + coreT;
  const zCladBase = zCoreFront + cavityT + battenT;
  return {
    totalT,
    coreT,
    cavityT,
    battenT,
    cladT,
    zBack,
    zCoreFront,
    zCladBase,
    zOuter: zCladBase + cladT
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
 * z outward.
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
  const bandZ = +(assembly.zCladBase + 0.002).toFixed(4);

  if (horizontal) {
    const courseH = Math.max(0.04, (profile.courseHeightMm || profile.coverWidthMm) / 1000);
    const visibleH = Math.max(0.02, courseH - Math.min(0.012, courseH * 0.09));
    const boardDepth = Math.max(0.004, cladT);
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
                z: bandZ,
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
          z: +(assembly.zCladBase + 0.002 + boardDepth / 2).toFixed(4)
        });
      });
      v = top;
    }
    return boxes;
  }

  const cover = Math.max(0.05, profile.coverWidthMm / 1000);
  const ribW = Math.max(0.02, Math.min(0.06, (profile.ribCentresMm || 76) / 1000 / 1.6));
  const ribH = Math.max(0.004, Math.min(0.06, (profile.ribHeightMm || 16) / 1000));
  const centres = Math.max(0.03, (profile.ribCentresMm || cover * 1000) / 1000);
  const firstU = u0 + Math.min(centres, cover) * 0.5;
  let guard = 0;
  for (let u = firstU; u < u1 - 0.01 && guard < 400; u += centres) {
    guard += 1;
    const cuts = openings
      .filter((o) => o.u1 > u - ribW / 2 && o.u0 < u + ribW / 2)
      .map((o) => [o.v0, o.v1] as [number, number]);
    const rakedLimit = topFn
      ? Math.min(topFn(Math.max(0, u - ribW / 2)), topFn(Math.min(facet.lengthM, u + ribW / 2))) - 0.002
      : Infinity;
    spansExcluding(v0, v1, cuts).forEach(([a, b]) => {
      const topV = Math.min(b, rakedLimit);
      if (topV - a < 0.05) return;
      boxes.push({
        w: ribW,
        h: +(topV - a).toFixed(4),
        d: ribH,
        x: +u.toFixed(4),
        y: +((a + topV) / 2).toFixed(4),
        z: +(assembly.zOuter + ribH / 2 - 0.001).toFixed(4)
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
  const z = +(assembly.zCoreFront + depth / 2).toFixed(4);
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
      const rakedLimit = topFn ? topFn(u) - 0.004 : Infinity;
      spansExcluding(v0, v1, cuts).forEach(([a, b]) => {
        const topV = Math.min(b, rakedLimit);
        if (topV - a < 0.05) return;
        boxes.push({
          w: width,
          h: +(topV - a).toFixed(4),
          d: depth,
          x: +u.toFixed(4),
          y: +((a + topV) / 2).toFixed(4),
          z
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
              z: +(assembly.zCoreFront).toFixed(4),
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
        z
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
