/**
 * offcutEngine.ts — legacy long-run planner API.
 *
 * This file is a thin compatibility adapter. All sheet layout and offcut
 * reuse decisions now come from the one shared engine in
 * `src/utils/offcutPlan/engine.ts`. Only the legacy face-to-column geometry
 * and result shape are kept here for the long-run planner screen.
 */

import { DEFAULT_ROOF_SHEET_SPEC } from '../constants/roofSheetSpec';
import { planOffcuts, pieceExtent, type PiecePoly, type OffcutNeedInput } from '../utils/offcutPlan/engine';
import type { OffcutConfig } from '../types/offcutPlan';

export type Pt = { u: number; v: number };
export type Dir = 'LTR' | 'RTL';

export interface Config {
  coverWidth: number;
  profileSymmetric: boolean;
  eaveOverhang: number;
  lengthStep: number;
  minOrderLength: number;
  maxOrderLength: number;
  minOffcutArea: number;
  minOffcutDim: number;
  lookahead: boolean;
  capToLongestRun?: boolean;
}

export const DEFAULTS: Config = {
  coverWidth: DEFAULT_ROOF_SHEET_SPEC.coverWidth,
  profileSymmetric: false,
  eaveOverhang: DEFAULT_ROOF_SHEET_SPEC.overhang,
  lengthStep: 0.1,
  minOrderLength: 0.6,
  maxOrderLength: 12,
  minOffcutArea: 0.05,
  minOffcutDim: 0.15,
  lookahead: true,
  capToLongestRun: true
};

export interface FaceInput {
  id: string;
  polygon: Pt[];
  allowedDirs?: Dir[];
}

type Piece = PiecePoly;
const EPS = 1e-6;

function vRange(poly: Pt[], x: number): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    if (x < Math.min(p.u, q.u) - EPS || x > Math.max(p.u, q.u) + EPS) continue;
    if (Math.abs(q.u - p.u) < EPS) {
      lo = Math.min(lo, p.v, q.v);
      hi = Math.max(hi, p.v, q.v);
    } else {
      const v = p.v + ((x - p.u) / (q.u - p.u)) * (q.v - p.v);
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  }
  return [lo, hi];
}

function isConvex(poly: Pt[]): boolean {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const c = poly[(i + 2) % poly.length];
    const z = (b.u - a.u) * (c.v - b.v) - (b.v - a.v) * (c.u - b.u);
    if (Math.abs(z) < EPS) continue;
    if (sign === 0) sign = Math.sign(z);
    else if (Math.sign(z) !== sign) return false;
  }
  return true;
}

function area(p: Piece): number {
  const us = [
    p.u0,
    p.u1,
    ...p.bot.map((q) => q.u),
    ...p.top.map((q) => q.u)
  ]
    .filter((u) => u >= p.u0 - EPS && u <= p.u1 + EPS)
    .sort((a, b) => a - b);
  const ev = (line: Pt[], u: number) => {
    if (line.length === 0) return 0;
    if (u <= line[0].u) return line[0].v;
    for (let i = 1; i < line.length; i++) {
      if (u <= line[i].u + EPS) {
        const a = line[i - 1];
        const b = line[i];
        const d = b.u - a.u;
        return d < EPS ? b.v : a.v + ((b.v - a.v) * (u - a.u)) / d;
      }
    }
    return line[line.length - 1].v;
  };
  let A = 0;
  for (let i = 1; i < us.length; i++) {
    const t0 = Math.max(0, ev(p.top, us[i - 1]) - ev(p.bot, us[i - 1]));
    const t1 = Math.max(0, ev(p.top, us[i]) - ev(p.bot, us[i]));
    A += ((t0 + t1) / 2) * (us[i] - us[i - 1]);
  }
  return A;
}

export interface Need {
  id: string;
  faceId: string;
  col: number;
  dir: Dir;
  a: number;
  b: number;
  piece: Piece;
  ext: number;
  area: number;
}

export function buildNeeds(faces: FaceInput[], dirs: Record<string, Dir>, cfg: Config, warnings: string[]): Need[] {
  const W = cfg.coverWidth;
  const needs: Need[] = [];
  for (const f of faces) {
    if (!isConvex(f.polygon)) warnings.push(`Face ${f.id} is not convex — split it at valleys/notches first.`);
    const us = f.polygon.map((p) => p.u);
    const vs = f.polygon.map((p) => p.v);
    const minU = Math.min(...us);
    const maxU = Math.max(...us);
    const eaveV = Math.min(...vs);
    const dir = dirs[f.id];
    const cols: [number, number][] = [];
    if (dir === 'LTR') for (let a = minU; a < maxU - EPS; a += W) cols.push([a, Math.min(a + W, maxU)]);
    else for (let b = maxU; b > minU + EPS; b -= W) cols.push([Math.max(b - W, minU), b]);
    cols.forEach(([a, b], k) => {
      const cw = b - a;
      const xs = [a, b, ...f.polygon.map((p) => p.u).filter((u) => u > a + EPS && u < b - EPS)].sort((m, n) => m - n);
      const bot: Pt[] = [];
      const top: Pt[] = [];
      for (const x of xs) {
        const [lo, hi] = vRange(f.polygon, x);
        bot.push({ u: x - a, v: lo - (Math.abs(lo - eaveV) < EPS ? cfg.eaveOverhang : 0) });
        top.push({ u: x - a, v: hi });
      }
      let piece: Piece = { u0: 0, u1: cw, bot, top, ribL: a > minU + EPS, ribR: b < maxU - EPS };
      if (dir === 'RTL') {
        // Physical orientation of an RTL face: 180 degree turn about column centre.
        const f180 = (q: Pt): Pt => ({ u: cw - q.u, v: -q.v });
        piece = {
          u0: cw - piece.u1,
          u1: cw - piece.u0,
          bot: piece.top.map(f180).reverse(),
          top: piece.bot.map(f180).reverse(),
          ribL: piece.ribR,
          ribR: piece.ribL
        };
      }
      if (!piece.ribL && piece.ribR) {
        const s = W - cw;
        piece = {
          ...piece,
          u0: piece.u0 + s,
          u1: piece.u1 + s,
          bot: piece.bot.map((q) => ({ u: q.u + s, v: q.v })),
          top: piece.top.map((q) => ({ u: q.u + s, v: q.v }))
        };
      }
      const e = pieceExtent(piece);
      if (e > cfg.maxOrderLength) warnings.push(`${f.id} col ${k}: needs ${e.toFixed(2)} m > max ${cfg.maxOrderLength} m — add an end-lap split.`);
      if (cw < 0.1) warnings.push(`${f.id} col ${k}: sliver ${Math.round(cw * 1000)} mm wide — consider shifting the start.`);
      needs.push({ id: `${f.id}#${k}`, faceId: f.id, col: k, dir, a, b, piece, ext: e, area: area(piece) });
    });
  }
  return needs;
}

export interface Placement {
  needId: string;
  faceId: string;
  col: number;
  sheetId: number;
  poly: Pt[];
  fromOffcut: boolean;
  rotated: boolean;
}
export interface Sheet {
  id: number;
  length: number;
  width: number;
  placements: Placement[];
  leftovers: Pt[][];
}

export interface Plan {
  dirs: Record<string, Dir>;
  sheets: Sheet[];
  needs: Need[];
  orderedLength: number;
  orderedArea: number;
  placedArea: number;
  utilisation: number;
  naiveLength: number;
  savedLength: number;
  reusedPieces: number;
  warnings: string[];
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;
const scalePoly = (poly: Pt[]): Array<{ u: number; v: number }> => poly.map((q) => ({ u: q.u * 1000, v: q.v * 1000 }));
const scalePiece = (p: Piece): Piece => ({
  u0: p.u0 * 1000,
  u1: p.u1 * 1000,
  bot: p.bot.map((q) => ({ u: q.u * 1000, v: q.v * 1000 })),
  top: p.top.map((q) => ({ u: q.u * 1000, v: q.v * 1000 })),
  ribL: p.ribL,
  ribR: p.ribR
});

function sharedConfig(cfg: Config): OffcutConfig {
  const minKeep = Math.max(1, Math.round(cfg.minOffcutDim * 1000));
  return {
    enabled: true,
    priority: 'offcuts_first',
    minKeepMm: minKeep,
    minKeepLengthMm: minKeep,
    minKeepWidthMm: minKeep,
    kerfMm: 0,
    endLapMm: 0,
    overhangMm: 0,
    profiles: {}
  };
}

function solveWith(faces: FaceInput[], dirs: Record<string, Dir>, cfg: Config, record: boolean): Plan {
  const warnings: string[] = [];
  const needs = buildNeeds(faces, dirs, cfg, warnings);
  const faceSeq = new Map<string, number>();
  faces.forEach((f, i) => faceSeq.set(f.id, i));
  const longest = Math.max(...needs.map((n) => n.ext));
  const maxOrder = cfg.capToLongestRun
    ? Math.min(cfg.maxOrderLength, Math.max(cfg.minOrderLength, Math.ceil(longest / cfg.lengthStep - 1e-9) * cfg.lengthStep))
    : cfg.maxOrderLength;
  const canonicalNeeds: OffcutNeedInput[] = needs.map((n) => ({
    id: n.id,
    faceId: n.faceId,
    faceCode: n.faceId,
    faceName: n.faceId,
    faceColor: '#2563eb',
    faceSequence: faceSeq.get(n.faceId) ?? 0,
    colIndex: n.col,
    polygon: scalePiece(n.piece),
    drawing: scalePiece(n.piece),
    direction: n.dir,
    poolKey: 'legacy-material|legacy-gauge|legacy-profile',
    groupKey: n.dir
  }));
  const result = planOffcuts(canonicalNeeds, {
    coverWidthMm: Math.round(cfg.coverWidth * 1000),
    maxLengthMm: Math.max(1, Math.round(maxOrder * 1000)),
    sheetOrderMode: 'practical',
    config: sharedConfig(cfg),
    symmetric: cfg.profileSymmetric,
    practicalStepMm: Math.max(1, Math.round(cfg.lengthStep * 1000))
  });

  const needById = new Map(needs.map((n) => [n.id, n]));
  const sheetIdByCanonical = new Map(result.sheets.map((s) => [s.id, s.sheetNumber]));
  const sheets: Sheet[] = result.sheets.map((s) => ({
    id: s.sheetNumber,
    length: s.lengthMm / 1000,
    width: s.widthMm / 1000,
    placements: [],
    leftovers: s.offcuts
      .filter((o) => o.outcome === 'kept')
      .map((o) => o.polygonMm.map((q) => ({ u: q.u / 1000, v: q.v / 1000 })))
  }));
  const sheetById = new Map(sheets.map((s) => [s.id, s]));
  result.pieces.forEach((p) => {
    const legacyNeed = needById.get(p.need.id);
    if (!legacyNeed) return;
    const sid = sheetIdByCanonical.get(p.parentSheetId);
    const sheet = sid != null ? sheetById.get(sid) : undefined;
    if (!sheet) return;
    sheet.placements.push({
      needId: p.need.id,
      faceId: legacyNeed.faceId,
      col: legacyNeed.col,
      sheetId: sheet.id,
      poly: p.polygonSheet.map((q) => ({ u: q.u / 1000, v: q.v / 1000 })),
      fromOffcut: p.fromOffcut,
      rotated: p.rotated
    });
  });

  const step = (e: number) =>
    Math.min(cfg.maxOrderLength, Math.max(cfg.minOrderLength, Math.ceil(e / cfg.lengthStep - 1e-9) * cfg.lengthStep));
  const naive = needs.reduce((sum, n) => sum + step(n.ext), 0);
  const placedArea = needs.reduce((sum, n) => sum + n.area, 0);
  const orderedLength = result.totalOrderedMm / 1000;
  const orderedArea = orderedLength * cfg.coverWidth;
  return {
    dirs,
    sheets: record ? sheets : [],
    needs,
    orderedLength: round3(orderedLength),
    orderedArea: round3(orderedArea),
    placedArea: round3(placedArea),
    utilisation: round3(orderedArea > 0 ? placedArea / orderedArea : 0),
    naiveLength: round3(naive),
    savedLength: round3(naive - orderedLength),
    reusedPieces: record ? result.reusedPieceCount : 0,
    warnings: [...warnings, ...result.warnings]
  };
}

/** Plan a whole roof. If `fixedDirs` omits a face, laying direction is optimised within allowedDirs. */
export function planRoof(faces: FaceInput[], partial: Partial<Config> = {}, fixedDirs: Record<string, Dir> = {}): Plan {
  const cfg = { ...DEFAULTS, ...partial };
  const free = faces.filter((f) => !fixedDirs[f.id]);
  const options = (f: FaceInput) => f.allowedDirs ?? (['LTR', 'RTL'] as Dir[]);
  let combos: Record<string, Dir>[] = [{ ...fixedDirs }];
  for (const f of free) combos = combos.flatMap((c) => options(f).map((d) => ({ ...c, [f.id]: d })));
  let bestDirs = combos[0];
  let bestScore = Infinity;
  for (const c of combos.length > 64 ? combos.slice(0, 64) : combos) {
    const p = solveWith(faces, c, cfg, false);
    const score = p.orderedLength * 1000 + p.needs.length;
    if (score < bestScore - 1e-9) {
      bestScore = score;
      bestDirs = c;
    }
  }
  return solveWith(faces, bestDirs, cfg, true);
}

/** Standard 4-hip roof (rectangular plan, equal pitch). slope = true ridge to gutter length. */
export function hipRoofFaces(lengthM: number, widthM: number, slope: number): FaceInput[] {
  const ridgeInset = widthM / 2;
  const x0 = ridgeInset;
  const x1 = lengthM - ridgeInset;
  const trunk = [{ u: 0, v: 0 }, { u: lengthM, v: 0 }, { u: x1, v: slope }, { u: x0, v: slope }];
  const end = [{ u: 0, v: 0 }, { u: widthM, v: 0 }, { u: widthM / 2, v: slope }];
  return [
    { id: 'Trunk-S', polygon: trunk },
    { id: 'Trunk-N', polygon: trunk },
    { id: 'End-E', polygon: end },
    { id: 'End-W', polygon: end }
  ];
}
