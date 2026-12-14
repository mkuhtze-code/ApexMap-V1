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
}

const EPS = 0.004;

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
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
  if (horizontal) {
    const courseH = Math.max(0.04, (profile.courseHeightMm || profile.coverWidthMm) / 1000);
    const visibleH = Math.max(0.02, courseH - Math.min(0.012, courseH * 0.09));
    const boardDepth = Math.max(0.004, cladT);
    let v = v0;
    let guard = 0;
    while (v < v1 - 0.01 && guard < 500) {
      guard += 1;
      const top = Math.min(v1, v + courseH);
      const cuts = openings
        .filter((o) => o.v1 > v + EPS && o.v0 < top - EPS)
        .map((o) => [o.u0, o.u1] as [number, number]);
      spansExcluding(u0, u1, cuts).forEach(([a, b]) => {
        if (b - a < 0.05) return;
        boxes.push({
          w: +(b - a).toFixed(4),
          h: +Math.min(visibleH, top - v).toFixed(4),
          d: boardDepth,
          x: +((a + b) / 2).toFixed(4),
          y: +(v + Math.min(visibleH, top - v) / 2).toFixed(4),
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
    spansExcluding(v0, v1, cuts).forEach(([a, b]) => {
      if (b - a < 0.05) return;
      boxes.push({
        w: ribW,
        h: +(b - a).toFixed(4),
        d: ribH,
        x: +u.toFixed(4),
        y: +((a + b) / 2).toFixed(4),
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

  if (profile.direction !== 'vertical') {
    for (let u = u0 + spacing * 0.5; u < u1 - 0.01; u += spacing) {
      const cuts = openings
        .filter((o) => o.u1 > u - width / 2 && o.u0 < u + width / 2)
        .map((o) => [o.v0, o.v1] as [number, number]);
      spansExcluding(v0, v1, cuts).forEach(([a, b]) => {
        if (b - a < 0.05) return;
        boxes.push({
          w: width,
          h: +(b - a).toFixed(4),
          d: depth,
          x: +u.toFixed(4),
          y: +((a + b) / 2).toFixed(4),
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
