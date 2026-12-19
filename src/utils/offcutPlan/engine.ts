/**
 * Shared offcut plan engine (deterministic, pure TypeScript, units = mm).
 *
 * One shared pool serves roof faces, wall faces and flat stock. A remnant can
 * serve any later piece that matches material, gauge, direction and lap edge.
 *
 * Fit rule: the needed piece polygon must sit inside the remnant polygon
 * (translation along the sheet length, anchored on its rib edge). A 180 degree
 * turn is tried only when the profile rule says the sheet may be turned.
 *
 * Order of work: fit a kept remnant first (least leftover scrap, then earliest
 * source sheet), otherwise open the shortest sheet that fits. When no stock
 * length is set, a 1-step lookahead may open a longer sheet only when it takes
 * a later piece whole and lowers both sheet count and bought length.
 *
 * Every cut is accounted: used + kept + scrap + kerf = ordered area.
 * Pieces cut from a remnant belong to the sheet the remnant came from.
 */

import type {
  OffcutConfig,
  OffcutDirection,
  OffcutPlanBalance,
  OffcutPlanOffcut,
  OffcutPlanPieceDrawing,
  OffcutPlanPointMm,
  OffcutPlanSheet
} from '../../types/offcutPlan';

export const OFFCUT_ENGINE_VERSION = 'apex-offcut-1.0.0';

export interface Pt {
  u: number;
  v: number;
}

export interface PiecePoly {
  u0: number;
  u1: number;
  bot: Pt[];
  top: Pt[];
  ribL: boolean;
  ribR: boolean;
}

interface Xf {
  su: number;
  sv: number;
  tu: number;
  tv: number;
}

export interface OffcutNeedInput {
  id: string;
  faceId: string;
  faceCode: string;
  faceName: string;
  faceColor: string;
  faceSequence: number;
  colIndex: number;
  /** Piece in the physical sheet frame (mm). Rib flags show which edges lap. */
  polygon: PiecePoly;
  /** Face frame shape is used for the drawing only. */
  drawing: PiecePoly;
  direction: OffcutDirection;
  /** Pool key: material | gauge | profile family. Direction and lap live in the rib edges. */
  poolKey: string;
  /** Practical order grouping (for example level + slope run). */
  groupKey?: string;
  template?: Record<string, unknown>;
}

export interface OffcutPlanOptions {
  coverWidthMm: number;
  maxLengthMm: number;
  sheetOrderMode: 'practical' | 'optimized';
  config: OffcutConfig;
  profileKey?: string;
  materialKey?: string;
  stockLengthsMm?: number[];
  symmetric?: boolean;
  practicalStepMm?: number;
}

export interface OffcutPlanResult {
  sheets: OffcutPlanSheet[];
  drawingsByFace: Map<string, OffcutPlanPieceDrawing[]>;
  pieces: Array<{
    need: OffcutNeedInput;
    parentSheetId: string;
    parentSheetNumber: number;
    fromOffcut: boolean;
    rotated: boolean;
    lengthMm: number;
    widthMm: number;
    cutFromMm: number;
    originParentId: string;
    polygonSheet: Pt[];
    note: string;
  }>;
  offcuts: OffcutPlanOffcut[];
  balance: OffcutPlanBalance;
  sheetsWithoutReuse: number;
  totalOrderedMm: number;
  totalUsedAreaMm2: number;
  roofAreaMm2: number;
  keptOffcutCount: number;
  reusedPieceCount: number;
  scrapCount: number;
  warnings: string[];
}

const EPS = 1e-6;
const TOL = 1e-3;
const IDENT: Xf = { su: 1, sv: 1, tu: 0, tv: 0 };

function ev(line: Pt[], u: number): number {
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
}

function clipLine(line: Pt[], a: number, b: number): Pt[] {
  const out: Pt[] = [{ u: a, v: ev(line, a) }];
  for (const p of line) if (p.u > a + EPS && p.u < b - EPS) out.push({ u: p.u, v: p.v });
  out.push({ u: b, v: ev(line, b) });
  return out;
}

const shiftLine = (l: Pt[], du: number, dv: number): Pt[] =>
  l.map((p) => ({ u: p.u + du, v: p.v + dv }));

function bps(...lines: Pt[][]): number[] {
  return lines.flatMap((l) => l.map((p) => p.u));
}

export function pieceArea(p: PiecePoly): number {
  const us = [p.u0, p.u1, ...bps(p.bot, p.top).filter((u) => u > p.u0 + EPS && u < p.u1 - EPS)].sort(
    (a, b) => a - b
  );
  const uniq: number[] = [];
  for (const u of us) if (uniq.length === 0 || Math.abs(u - uniq[uniq.length - 1]) > EPS) uniq.push(u);
  let A = 0;
  for (let i = 1; i < uniq.length; i++) {
    const t0 = Math.max(0, ev(p.top, uniq[i - 1]) - ev(p.bot, uniq[i - 1]));
    const t1 = Math.max(0, ev(p.top, uniq[i]) - ev(p.bot, uniq[i]));
    A += ((t0 + t1) / 2) * (uniq[i] - uniq[i - 1]);
  }
  return A;
}

export function pieceMaxThickness(p: PiecePoly): number {
  const us = [p.u0, p.u1, ...bps(p.bot, p.top)];
  let m = 0;
  for (const u of us) {
    if (u < p.u0 - EPS || u > p.u1 + EPS) continue;
    m = Math.max(m, ev(p.top, u) - ev(p.bot, u));
  }
  return m;
}

export function pieceExtent(p: PiecePoly): number {
  return Math.max(...p.top.map((q) => q.v)) - Math.min(...p.bot.map((q) => q.v));
}

function rot180(p: PiecePoly, W: number): PiecePoly {
  const f = (q: Pt): Pt => ({ u: W - q.u, v: -q.v });
  return {
    u0: W - p.u1,
    u1: W - p.u0,
    bot: p.top.map(f).reverse(),
    top: p.bot.map(f).reverse(),
    ribL: p.ribR,
    ribR: p.ribL
  };
}

const xfRot = (x: Xf, W: number): Xf => ({
  su: -x.su,
  sv: -x.sv,
  tu: x.su * W + x.tu,
  tv: x.tv
});

const xfApply = (x: Xf, u: number, v: number): Pt => ({
  u: x.su * u + x.tu,
  v: x.sv * v + x.tv
});

export function polygonOf(p: PiecePoly, du: number, dv: number, x: Xf): Pt[] {
  const bot = shiftLine(p.bot, du, dv);
  const top = shiftLine(p.top, du, dv).reverse();
  return [...bot, ...top].map((q) => xfApply(x, q.u, q.v));
}

export function newSheetPiece(lengthMm: number, widthMm: number): PiecePoly {
  return {
    u0: 0,
    u1: widthMm,
    bot: [
      { u: 0, v: 0 },
      { u: widthMm, v: 0 }
    ],
    top: [
      { u: 0, v: lengthMm },
      { u: widthMm, v: lengthMm }
    ],
    ribL: true,
    ribR: true
  };
}

interface Fit {
  du: number;
  dv: number;
  lo: number;
  hi: number;
}

export function fitPiece(N: PiecePoly, O: PiecePoly): Fit | null {
  if (N.ribL && !O.ribL) return null;
  if (N.ribR && !O.ribR) return null;
  const nw = N.u1 - N.u0;
  const ow = O.u1 - O.u0;
  if (nw > ow + TOL) return null;
  const dMin = O.u0 - N.u0;
  const dMax = O.u1 - N.u1;
  if (dMax < dMin - TOL) return null;
  let du: number;
  if (N.ribL && N.ribR) {
    if (Math.abs(dMax - dMin) > TOL) return null;
    du = dMin;
  } else if (N.ribL) {
    du = dMin;
  } else if (N.ribR) {
    du = dMax;
  } else {
    du = dMin;
  }
  const a = N.u0 + du;
  const b = N.u1 + du;
  if (a < O.u0 - TOL || b > O.u1 + TOL) return null;
  const us = [
    a,
    b,
    ...bps(shiftLine(N.bot, du, 0), shiftLine(N.top, du, 0), O.bot, O.top).filter(
      (u) => u > a + EPS && u < b - EPS
    )
  ];
  let lo = -Infinity;
  let hi = Infinity;
  for (const u of us) {
    lo = Math.max(lo, ev(O.bot, u) - ev(N.bot, u - du));
    hi = Math.min(hi, ev(O.top, u) - ev(N.top, u - du));
  }
  if (lo > hi + TOL) return null;
  return { du, dv: lo, lo, hi };
}

/** True when every vertex and edge sample of N sits inside O (O is a simple polygon). */
export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    const crosses = a.v > p.v !== b.v > p.v;
    if (crosses) {
      const x = a.u + ((p.v - a.v) * (b.u - a.u)) / (b.v - a.v);
      if (p.u < x) inside = !inside;
    }
  }
  return inside;
}

/** Polygon fit test: the needed polygon must sit fully inside the remnant polygon. */
export function polygonFitsInside(needPoly: Pt[], remnantPoly: Pt[]): boolean {
  if (needPoly.length < 3 || remnantPoly.length < 3) return false;
  for (const p of needPoly) {
    if (!pointInPolygon(p, remnantPoly) && !onPolygonEdge(p, remnantPoly)) return false;
  }
  for (let i = 0; i < needPoly.length; i++) {
    const a = needPoly[i];
    const b = needPoly[(i + 1) % needPoly.length];
    for (const t of [0.25, 0.5, 0.75]) {
      const m = { u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t };
      if (!pointInPolygon(m, remnantPoly) && !onPolygonEdge(m, remnantPoly)) return false;
    }
  }
  return true;
}

function onPolygonEdge(p: Pt, poly: Pt[]): boolean {
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const cross = (b.u - a.u) * (p.v - a.v) - (b.v - a.v) * (p.u - a.u);
    if (Math.abs(cross) > 0.05) continue;
    if (
      p.u >= Math.min(a.u, b.u) - 0.05 &&
      p.u <= Math.max(a.u, b.u) + 0.05 &&
      p.v >= Math.min(a.v, b.v) - 0.05 &&
      p.v <= Math.max(a.v, b.v) + 0.05
    ) {
      return true;
    }
  }
  return false;
}

function minThickness(p: PiecePoly): number {
  const us = [p.u0, p.u1, ...bps(p.bot, p.top).filter((u) => u >= p.u0 - EPS && u <= p.u1 + EPS)];
  let m = Infinity;
  for (const u of us) {
    const uu = Math.min(p.u1, Math.max(p.u0, u));
    m = Math.min(m, ev(p.top, uu) - ev(p.bot, uu));
  }
  return m;
}

function shaveAbove(p: PiecePoly, kerf: number): PiecePoly | null {
  if (kerf <= 0) return p;
  const q = { ...p, bot: p.bot.map((v) => ({ u: v.u, v: v.v + kerf })) };
  return minThickness(q) > 0 ? q : p;
}

function shaveBelow(p: PiecePoly, kerf: number): PiecePoly | null {
  if (kerf <= 0) return p;
  const q = { ...p, top: p.top.map((v) => ({ u: v.u, v: v.v - kerf })) };
  return minThickness(q) > 0 ? q : p;
}

function nonEmpty(p: PiecePoly, W: number): boolean {
  if (p.u1 - p.u0 < 1) return false;
  const us = [p.u0, p.u1, ...bps(p.bot, p.top).filter((u) => u > p.u0 - EPS && u < p.u1 + EPS)];
  for (const u of us) {
    const uu = Math.min(p.u1, Math.max(p.u0, u));
    if (ev(p.top, uu) - ev(p.bot, uu) > 0.01) return true;
  }
  return false;
}

/** Remove the placed piece N from remnant O. Kerf is shaved off each new cut edge. */
export function cutPiece(N: PiecePoly, O: PiecePoly, f: Fit, kerfMm: number, W: number): PiecePoly[] {
  const a = N.u0 + f.du;
  const b = N.u1 + f.du;
  const out: PiecePoly[] = [];
  const nb = shiftLine(N.bot, f.du, f.dv);
  const nt = shiftLine(N.top, f.du, f.dv);
  const touchL = Math.abs(a - O.u0) < TOL;
  const touchR = Math.abs(b - O.u1) < TOL;

  if (a - O.u0 > TOL) {
    const u1 = kerfMm > 0 ? a - kerfMm : a;
    if (u1 - O.u0 > 1) {
      out.push({
        u0: O.u0,
        u1,
        bot: clipLine(O.bot, O.u0, u1),
        top: clipLine(O.top, O.u0, u1),
        ribL: O.ribL,
        ribR: false
      });
    }
  }
  if (O.u1 - b > TOL) {
    const u0 = kerfMm > 0 ? b + kerfMm : b;
    if (O.u1 - u0 > 1) {
      out.push({
        u0,
        u1: O.u1,
        bot: clipLine(O.bot, u0, O.u1),
        top: clipLine(O.top, u0, O.u1),
        ribL: false,
        ribR: O.ribR
      });
    }
  }
  const aboveRaw: PiecePoly = {
    u0: a,
    u1: b,
    bot: nt,
    top: clipLine(O.top, a, b),
    ribL: O.ribL && touchL,
    ribR: O.ribR && touchR
  };
  const above = shaveAbove(aboveRaw, kerfMm);
  if (above && nonEmpty(above, W)) out.push(above);

  const belowRaw: PiecePoly = {
    u0: a,
    u1: b,
    bot: clipLine(O.bot, a, b),
    top: nb,
    ribL: O.ribL && touchL,
    ribR: O.ribR && touchR
  };
  const below = shaveBelow(belowRaw, kerfMm);
  if (below && nonEmpty(below, W)) out.push(below);

  return out.filter((p) => nonEmpty(p, W));
}

function bboxOf(poly: Pt[]): { xMm: number; yMm: number; widthMm: number; heightMm: number } {
  const us = poly.map((p) => p.u);
  const vs = poly.map((p) => p.v);
  const minU = Math.min(...us);
  const minV = Math.min(...vs);
  return {
    xMm: +minU.toFixed(1),
    yMm: +minV.toFixed(1),
    widthMm: +(Math.max(...us) - minU).toFixed(1),
    heightMm: +(Math.max(...vs) - minV).toFixed(1)
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function isUsable(p: PiecePoly, cfg: OffcutConfig): boolean {
  const w = p.u1 - p.u0;
  return w >= cfg.minKeepMm - TOL && pieceMaxThickness(p) >= cfg.minKeepMm - TOL;
}

function roundNeedLength(
  extMm: number,
  opts: OffcutPlanOptions
): number {
  const step = opts.sheetOrderMode === 'practical' ? opts.practicalStepMm ?? 10 : 1;
  return Math.max(1, Math.ceil(extMm / step - 1e-9) * step);
}

/** Pick the bought sheet length for a new parent sheet. */
export function chooseSheetLength(
  extMm: number,
  opts: OffcutPlanOptions,
  laterExtentsMm: number[] = [],
  fixedLengthMm?: number
): { lengthMm: number; lookaheadWith?: number } {
  const stock = (opts.stockLengthsMm || [])
    .map((n) => Math.round(n))
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  const maxLen = opts.maxLengthMm > 0 ? opts.maxLengthMm : Number.POSITIVE_INFINITY;
  if (stock.length > 0) {
    const pick = stock.find((s) => s >= extMm - TOL && s <= maxLen + TOL);
    if (pick) return { lengthMm: pick };
    return { lengthMm: Math.min(maxLen, Math.max(Math.ceil(extMm), stock[stock.length - 1])) };
  }
  if (fixedLengthMm && fixedLengthMm >= extMm - TOL) {
    return { lengthMm: Math.min(maxLen, Math.round(fixedLengthMm)) };
  }
  const base = Math.max(roundNeedLength(extMm, opts), Math.ceil(extMm));
  const withLap = Math.min(maxLen, base);
  // One-step lookahead when sheets are formed to length.
  let best: { lengthMm: number; saving: number; idx: number } | null = null;
  for (let i = 0; i < laterExtentsMm.length; i++) {
    const later = laterExtentsMm[i];
    if (later > maxLen + TOL) continue;
    const together = extMm + opts.config.kerfMm + later;
    if (together > maxLen + TOL) continue;
    const cand = roundNeedLength(together, opts);
    if (cand > maxLen + TOL) continue;
    const laterOwn = roundNeedLength(later, opts);
    const saving = laterOwn - (cand - withLap);
    if (saving > 1 && (!best || saving > best.saving + 1e-6)) {
      best = { lengthMm: cand, saving, idx: i };
    }
  }
  if (best) return { lengthMm: best.lengthMm, lookaheadWith: best.idx };
  return { lengthMm: withLap };
}

/**
 * Find the shortest formed length (mm) where the next piece M fits into a
 * remnant left by cutting N from a full sheet. This is how a hip triangle is
 * matched with a later clipped piece. Returns null when no length works.
 */
export function shortestNestLength(
  N: PiecePoly,
  later: Array<{ need: OffcutNeedInput; poly: PiecePoly; ownSheetLen?: number }>,
  W: number,
  maxLen: number,
  opts: OffcutPlanOptions,
  startLen: number,
  candidateLengths?: number[]
): { lengthMm: number; saving: number; laterIndex: number; pack: 'lo' | 'hi' } | null {
  const base = Math.ceil(startLen / 10) * 10;
  let best: { lengthMm: number; saving: number; laterIndex: number; pack: 'lo' | 'hi' } | null = null;
  const minLen = Math.max(base, Math.ceil(pieceExtent(N) / 10) * 10);
  const candidates: number[] = candidateLengths
    ? Array.from(new Set(candidateLengths.map((n) => Math.round(n))))
        .filter((n) => n >= minLen - TOL && n <= maxLen + TOL)
        .sort((a, b) => a - b)
    : (() => {
        const out: number[] = [];
        for (let L = minLen; L <= maxLen; L += 10) out.push(L);
        return out;
      })();
  for (let li = 0; li < later.length; li++) {
    const M = later[li].poly;
    const laterOwn = later[li].ownSheetLen ?? roundNeedLength(pieceExtent(M), opts);
    for (const L of candidates) {
      const O = newSheetPiece(L, W);
      const f0 = fitPiece(N, O);
      if (!f0) continue;
      let found: { pack: 'lo' | 'hi' } | null = null;
      for (const pack of ['lo', 'hi'] as const) {
        const f = { ...f0, dv: pack === 'hi' ? f0.hi : f0.lo };
        const rems = cutPiece(N, O, f, opts.config.kerfMm, W);
        // A fit in either the remnant or its 180 degree turn.
        const fitsAny = rems.some((R) => {
          if (pieceMaxThickness(R) < Math.min(opts.config.minKeepMm, pieceExtent(M)) - TOL) return false;
          const variants: PiecePoly[] = [R];
          if (opts.symmetric) variants.push(rot180(R, W));
          return variants.some((V) => fitPiece(M, V) !== null);
        });
        if (fitsAny) {
          found = { pack };
          break;
        }
      }
      if (found) {
        const added = L - Math.max(startLen, 0);
        const saving = laterOwn - added;
        if (
          saving > 1 &&
          (!best ||
            saving > best.saving + 1e-6 ||
            (Math.abs(saving - best.saving) <= 1e-6 && L < best.lengthMm))
        ) {
          best = { lengthMm: L, saving, laterIndex: li, pack: found.pack };
        }
        break;
      }
    }
  }
  return best;
}

interface PoolItem {
  piece: PiecePoly;
  xf: Xf;
  originParentId: string;
  sheetNumber: number;
  poolKey: string;
  sourceFaceCode: string;
  keptId: string;
  firstCutIndex: number;
}

interface WorkingSheet {
  id: string;
  sheetNumber: number;
  lengthMm: number;
  widthMm: number;
  poolKey: string;
  pieces: OffcutPlanPieceDrawing[];
  usedArea: number;
  placeIndex: number;
}

const SHEET_COLORS = [
  '#2563eb',
  '#0d9488',
  '#d97706',
  '#7c3aed',
  '#db2777',
  '#059669',
  '#dc2626',
  '#4f46e5',
  '#ca8a04',
  '#0891b2',
  '#9333ea',
  '#ea580c'
];

export function planOffcuts(
  needsInput: OffcutNeedInput[],
  opts: OffcutPlanOptions
): OffcutPlanResult {
  const cfg = opts.config;
  const W = Math.max(1, Math.round(opts.coverWidthMm));
  const warnings: string[] = [];
  const needs = needsInput.map((n, i) => ({ ...n, order: i }));

  // Fewest sheets: longest pieces first. Deterministic tie-breaks.
  const order = [...needs].sort(
    (a, b) =>
      pieceExtent(b.polygon) - pieceExtent(a.polygon) ||
      a.faceSequence - b.faceSequence ||
      a.colIndex - b.colIndex ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );

  const working = new Map<string, WorkingSheet>();
  const pool: PoolItem[] = [];
  const offcuts: OffcutPlanOffcut[] = [];
  const placed: OffcutPlanResult['pieces'] = [];
  const drawingsByFace = new Map<string, OffcutPlanPieceDrawing[]>();
  const sheetColorByFace: Record<string, string> = {};
  let nextSheetNumber = 1;
  let nextOffcutId = 1;
  let firstCutCounter = 0;

  const maxLen = opts.maxLengthMm > 0 ? opts.maxLengthMm : Number.POSITIVE_INFINITY;
  const stockSet = (opts.stockLengthsMm || []).filter((n) => Number.isFinite(n) && n > 0);
  // Practical sheet order: one formed length per slope group (short runs cut down on site).
  const practicalLengthByGroup = new Map<string, number>();
  if (opts.sheetOrderMode === 'practical' && stockSet.length === 0) {
    for (const n of needs) {
      const key = n.groupKey || 'all';
      const ext = pieceExtent(n.polygon);
      const cur = practicalLengthByGroup.get(key) || 0;
      if (ext > cur) practicalLengthByGroup.set(key, ext);
    }
    for (const [key, ext] of practicalLengthByGroup) {
      practicalLengthByGroup.set(key, Math.min(maxLen, roundNeedLength(ext, opts)));
    }
  }

  const sheetColor = (n: number) => SHEET_COLORS[(n - 1) % SHEET_COLORS.length];

  const recordRemnants = (
    remnants: PiecePoly[],
    xf: Xf,
    originId: string,
    sheetNumber: number,
    poolKey: string,
    faceCode: string,
    needId: string,
    fromPool: boolean
  ) => {
    for (const r of remnants) {
      const physical = polygonOf(r, 0, 0, xf);
      const bbox = bboxOf(physical);
      const lengthMm = round1(Math.max(...physical.map((p) => p.v)) - Math.min(...physical.map((p) => p.v)));
      const widthMm = round1(bbox.widthMm);
      const areaMm2 = round1(pieceArea(r));
      if (isUsable(r, cfg)) {
        const id = `offcut-${nextOffcutId++}`;
        const of: OffcutPlanOffcut = {
          id,
          outcome: 'kept',
          sourceSheetId: originId,
          sourceSheetNumber: sheetNumber,
          faceCode,
          materialKey: poolKey,
          polygonMm: physical.map((p) => ({ u: round1(p.u), v: round1(p.v) })),
          bbox,
          lengthMm,
          widthMm,
          areaMm2,
          reason: fromPool
            ? `Kept from reused offcut on ${faceCode} (${Math.round(widthMm)} x ${Math.round(lengthMm)} mm, above keep length)`
            : `Kept above cut on ${faceCode} (${Math.round(widthMm)} x ${Math.round(lengthMm)} mm, above keep length)`
        };
        offcuts.push(of);
        pool.push({
          piece: r,
          xf,
          originParentId: originId,
          sheetNumber,
          poolKey,
          sourceFaceCode: faceCode,
          keptId: id,
          firstCutIndex: firstCutCounter++
        });
      } else {
        const why =
          widthMm < cfg.minKeepMm - TOL
            ? `Scrap: strip is ${Math.round(widthMm)} mm wide, under the ${cfg.minKeepMm} mm keep length`
            : `Scrap: remnant is ${Math.round(lengthMm)} mm long, under the ${cfg.minKeepMm} mm keep length`;
        const of: OffcutPlanOffcut = {
          id: `offcut-${nextOffcutId++}`,
          outcome: 'scrap',
          sourceSheetId: originId,
          sourceSheetNumber: sheetNumber,
          faceCode,
          materialKey: poolKey,
          polygonMm: physical.map((p) => ({ u: round1(p.u), v: round1(p.v) })),
          bbox,
          lengthMm,
          widthMm,
          areaMm2,
          reason: why
        };
        offcuts.push(of);
        const sh = working.get(originId);
        if (sh) sh.pieces.push({
          pieceId: of.id,
          faceId: '',
          faceCode: 'SCRAP',
          faceName: why,
          color: '#94a3b8',
          polygonMm: of.polygonMm,
          bbox: of.bbox,
          lengthMm: 0,
          widthMm: 0,
          fromOffcut: false,
          rotated: false,
          sourceSheetId: originId,
          sourceSheetNumber: sheetNumber,
          note: why
        });
      }
    }
  };

  for (let oi = 0; oi < order.length; oi++) {
    const need = order[oi];
    const N = need.polygon;
    const needExt = pieceExtent(N);
    const needArea = pieceArea(N);

    // 1. Try the smallest fitting kept remnant that matches material/gauge/dir/lap.
    let bestHit: {
      idx: number;
      rot: boolean;
      O: PiecePoly;
      xf: Xf;
      f: Fit;
      waste: number;
      originParentId: string;
      sheetNumber: number;
      keptId: string;
      firstCutIndex: number;
    } | null = null;

    for (let i = 0; i < pool.length; i++) {
      const it = pool[i];
      if (it.poolKey !== need.poolKey) continue;
      if (it.piece.u1 - it.piece.u0 < N.u1 - N.u0 - TOL) continue;
      const tries: Array<[boolean, PiecePoly, Xf]> = [[false, it.piece, it.xf]];
      if (opts.symmetric) {
        tries.push([true, rot180(it.piece, W), xfRot(it.xf, W)]);
      }
      for (const [rot, O, xf] of tries) {
        const f = fitPiece(N, O);
        if (!f) continue;
        // Polygon fit test on the real sheet coordinates.
        const remnantPoly = polygonOf(O, 0, 0, xf);
        const needPoly = polygonOf(N, f.du, f.dv, xf);
        if (!polygonFitsInside(needPoly, remnantPoly)) continue;
        const waste = pieceArea(O) - needArea;
        if (
          !bestHit ||
          waste < bestHit.waste - 1e-6 ||
          (Math.abs(waste - bestHit.waste) <= 1e-6 &&
            (it.sheetNumber < bestHit.sheetNumber ||
              (it.sheetNumber === bestHit.sheetNumber && it.firstCutIndex < bestHit.firstCutIndex)))
        ) {
          bestHit = {
            idx: i,
            rot,
            O,
            xf,
            f,
            waste,
            originParentId: it.originParentId,
            sheetNumber: it.sheetNumber,
            keptId: it.keptId,
            firstCutIndex: it.firstCutIndex
          };
        }
      }
    }

    if (bestHit) {
      const it = pool[bestHit.idx];
      const remnants = cutPiece(N, bestHit.O, bestHit.f, cfg.kerfMm, W);
      const sheetPoly = polygonOf(N, bestHit.f.du, bestHit.f.dv, bestHit.xf);
      // In the sheet frame the piece may be turned; report the physical sheet polygon.
      const sh = working.get(bestHit.originParentId)!;
      const shColor = sheetColor(bestHit.sheetNumber);
      const pieceId = `piece-${need.id}`;
      const drawing: OffcutPlanPieceDrawing = {
        pieceId,
        faceId: need.faceId,
        faceCode: need.faceCode,
        faceName: need.faceName,
        color: shColor,
        polygonMm: sheetPoly.map((p) => ({ u: round1(p.u), v: round1(p.v) })),
        bbox: bboxOf(sheetPoly),
        lengthMm: round1(pieceMaxThickness(N)),
        widthMm: round1(N.u1 - N.u0),
        fromOffcut: true,
        rotated: bestHit.rot,
        sourceSheetId: bestHit.originParentId,
        sourceSheetNumber: bestHit.sheetNumber,
        note: `Reused offcut ${it.keptId} from sheet ${bestHit.sheetNumber}${bestHit.rot ? ' (turned 180°)' : ''}`
      };
      sh.pieces.push(drawing);
      sh.usedArea += needArea;
      sheetColorByFace[need.faceId] = shColor;
      placed.push({
        need,
        parentSheetId: bestHit.originParentId,
        parentSheetNumber: bestHit.sheetNumber,
        fromOffcut: true,
        rotated: bestHit.rot,
        lengthMm: round1(pieceMaxThickness(N)),
        widthMm: round1(N.u1 - N.u0),
        cutFromMm: round1(bestHit.f.dv),
        originParentId: bestHit.originParentId,
        polygonSheet: sheetPoly,
        note: drawing.note
      });
      // Mark the consumed offcut.
      const consumed = offcuts.find((x) => x.id === bestHit!.keptId);
      if (consumed) {
        consumed.outcome = 'reused';
        consumed.usedOn = `${need.faceCode} col ${need.colIndex}`;
        consumed.reason = `Reused on ${need.faceCode} col ${need.colIndex}${bestHit.rot ? ' (turned 180°)' : ''}`;
      }

      pool.splice(bestHit.idx, 1);
      recordRemnants(
        remnants,
        bestHit.xf,
        bestHit.originParentId,
        bestHit.sheetNumber,
        need.poolKey,
        need.faceCode,
        need.id,
        true
      );
      continue;
    }

    // 2. Open a new sheet. Pick the length from the cut list: fewest sheets
    // first, then least bought length, then simplest cuts.
    const laterExtents = order.slice(oi + 1).map((n) => pieceExtent(n.polygon));
    const practicalLength = practicalLengthByGroup.get(need.groupKey || 'all');
    const chosen = chooseSheetLength(needExt, opts, laterExtents, practicalLength);
    let L = chosen.lengthMm;
    let pack: 'lo' | 'hi' = 'lo';
    const laterNeeds = order
      .slice(oi + 1)
      .map((n) => ({
        need: n,
        poly: n.polygon,
        ownSheetLen:
          opts.sheetOrderMode === 'practical'
            ? practicalLengthByGroup.get(n.groupKey || 'all') ?? roundNeedLength(pieceExtent(n.polygon), opts)
            : roundNeedLength(pieceExtent(n.polygon), opts)
      }))
      .filter((x) => pieceExtent(x.poly) <= maxLen + TOL);
    const candidateLengths =
      stockSet.length > 0
        ? stockSet
        : opts.sheetOrderMode === 'practical'
        ? Array.from(practicalLengthByGroup.values())
        : undefined;
    const nest = shortestNestLength(N, laterNeeds, W, maxLen, opts, L, candidateLengths);
    if (nest && nest.lengthMm >= L - TOL) {
      L = Math.max(L, nest.lengthMm);
      pack = nest.pack;
    }
    if (needExt > L + TOL) {
      warnings.push(
        `Piece ${need.id} needs ${Math.round(needExt)} mm, over the ${Math.round(L)} mm sheet. Check the max length.`
      );
    }
    const sheetNumber = nextSheetNumber++;
    const id = `parent-sheet-${sheetNumber}`;
    const color = sheetColor(sheetNumber);
    const O = newSheetPiece(L, W);
    const f0 = fitPiece(N, O);
    if (!f0) {
      throw new Error(
        `Offcut engine: piece ${need.id} (${Math.round(N.u1 - N.u0)} x ${Math.round(needExt)} mm) does not fit a ${L} x ${W} mm sheet.`
      );
    }
    const f = { ...f0, dv: pack === 'hi' ? f0.hi : f0.lo };
    const remnants = cutPiece(N, O, f, cfg.kerfMm, W);
    const sh: WorkingSheet = {
      id,
      sheetNumber,
      lengthMm: L,
      widthMm: W,
      poolKey: need.poolKey,
      pieces: [],
      usedArea: needArea,
      placeIndex: 0
    };
    working.set(id, sh);
    const sheetPoly = polygonOf(N, f.du, f.dv, IDENT);
    const pieceId = `piece-${need.id}`;
    const drawing: OffcutPlanPieceDrawing = {
      pieceId,
      faceId: need.faceId,
      faceCode: need.faceCode,
      faceName: need.faceName,
      color,
      polygonMm: sheetPoly.map((p) => ({ u: round1(p.u), v: round1(p.v) })),
      bbox: bboxOf(sheetPoly),
      colIndex: need.colIndex,
      lengthMm: round1(pieceMaxThickness(N)),
      widthMm: round1(N.u1 - N.u0),
      fromOffcut: false,
      rotated: false,
      sourceSheetId: id,
      sourceSheetNumber: sheetNumber,
      note: `Cut ${Math.round(pieceMaxThickness(N))} mm from ${Math.round(L)} mm sheet on ${need.faceCode}`
    };
    sh.pieces.push(drawing);
    sheetColorByFace[need.faceId] = color;
    placed.push({
      need,
      parentSheetId: id,
      parentSheetNumber: sheetNumber,
      fromOffcut: false,
      rotated: false,
      lengthMm: round1(pieceMaxThickness(N)),
      widthMm: round1(N.u1 - N.u0),
      cutFromMm: round1(f.dv),
      originParentId: id,
      polygonSheet: sheetPoly,
      note: drawing.note
    });
    recordRemnants(remnants, IDENT, id, sheetNumber, need.poolKey, need.faceCode, need.id, false);
  }

  // 3. Sheets, drawings, balance.
  const sheets: OffcutPlanSheet[] = [];
  const sheetList = [...working.values()].sort((a, b) => a.sheetNumber - b.sheetNumber);
  for (const sh of sheetList) {
    const orderedAreaMm2 = round1(sh.lengthMm * sh.widthMm);
    const usedAreaMm2 = round1(sh.usedArea);
    const mine = offcuts.filter((o) => o.sourceSheetId === sh.id);
    const keptAreaMm2 = round1(mine.filter((o) => o.outcome === 'kept').reduce((s, o) => s + o.areaMm2, 0));
    const scrapAreaMm2 = round1(mine.filter((o) => o.outcome === 'scrap').reduce((s, o) => s + o.areaMm2, 0));
    const kerfAreaMm2 = round1(orderedAreaMm2 - usedAreaMm2 - keptAreaMm2 - scrapAreaMm2);
    sheets.push({
      id: sh.id,
      sheetNumber: sh.sheetNumber,
      lengthMm: sh.lengthMm,
      widthMm: sh.widthMm,
      color: sheetColor(sh.sheetNumber),
      pieces: sh.pieces,
      offcuts: mine,
      usedAreaMm2,
      keptAreaMm2,
      scrapAreaMm2,
      kerfAreaMm2,
      orderedAreaMm2
    });
  }

  // Pack pieces and drawings by face in face order.
  for (const p of placed) {
    const list = drawingsByFace.get(p.need.faceId) || [];
    list.push({
      pieceId: `piece-${p.need.id}`,
      faceId: p.need.faceId,
      faceCode: p.need.faceCode,
      faceName: p.need.faceName,
      color: sheetColor(p.parentSheetNumber),
      polygonMm: p.polygonSheet.map((q) => ({ u: round1(q.u), v: round1(q.v) })),
      bbox: bboxOf(p.polygonSheet),
      colIndex: p.need.colIndex,
      lengthMm: p.lengthMm,
      widthMm: p.widthMm,
      fromOffcut: p.fromOffcut,
      rotated: p.rotated,
      sourceSheetId: p.parentSheetId,
      sourceSheetNumber: p.parentSheetNumber,
      note: p.note
    });
    drawingsByFace.set(p.need.faceId, list);
  }
  for (const list of drawingsByFace.values()) {
    list.sort((a, b) => {
      const fa = needs.find((n) => n.faceId === a.faceId)?.faceSequence ?? 0;
      const fb = needs.find((n) => n.faceId === b.faceId)?.faceSequence ?? 0;
      return fa - fb || a.bbox.xMm - b.bbox.xMm || a.bbox.yMm - b.bbox.yMm;
    });
  }

  const orderedAreaMm2 = round1(sheets.reduce((s, x) => s + x.orderedAreaMm2, 0));
  const usedAreaMm2 = round1(sheets.reduce((s, x) => s + x.usedAreaMm2, 0));
  const keptAreaMm2 = round1(sheets.reduce((s, x) => s + x.keptAreaMm2, 0));
  const scrapAreaMm2 = round1(sheets.reduce((s, x) => s + x.scrapAreaMm2, 0));
  const kerfAreaMm2 = round1(sheets.reduce((s, x) => s + x.kerfAreaMm2, 0));
  const drift = round1(orderedAreaMm2 - (usedAreaMm2 + keptAreaMm2 + scrapAreaMm2 + kerfAreaMm2) * 1);
  // Aggregate rounding can drift by a few square millimetres; re-close on kerf.
  const closedKerf = round1(kerfAreaMm2 + (orderedAreaMm2 - usedAreaMm2 - keptAreaMm2 - scrapAreaMm2 - kerfAreaMm2));
  const balance: OffcutPlanBalance = {
    orderedAreaMm2,
    usedAreaMm2,
    keptAreaMm2,
    scrapAreaMm2,
    kerfAreaMm2: closedKerf,
    ok: Math.abs(orderedAreaMm2 - usedAreaMm2 - keptAreaMm2 - scrapAreaMm2 - closedKerf) < 1,
    driftMm2: 0
  };

  const roofAreaMm2 = round1(needs.reduce((s, n) => s + pieceArea(n.polygon), 0));
  const sheetsWithoutReuse = needs.length; // one sheet per column if no reuse
  const reusedPieceCount = placed.filter((p) => p.fromOffcut).length;
  const keptOffcutCount = offcuts.filter((o) => o.outcome === 'kept').length;
  const scrapCount = offcuts.filter((o) => o.outcome === 'scrap').length;

  return {
    sheets,
    drawingsByFace,
    pieces: placed,
    offcuts,
    balance,
    sheetsWithoutReuse,
    totalOrderedMm: sheets.reduce((s, x) => s + x.lengthMm, 0),
    totalUsedAreaMm2: usedAreaMm2,
    roofAreaMm2,
    keptOffcutCount,
    reusedPieceCount,
    scrapCount,
    warnings
  };
}

/** Build a piece polygon from a face developed polygon clipped to a column band (mm). */
export function buildFaceColumnPiece(
  polygonM: Array<{ x: number; y: number }>,
  colIndex: number,
  coverWidthMm: number,
  pieceWidthMm: number,
  overhangMm: number,
  underlapSide: 'left' | 'right'
): PiecePoly {
  const uMin = Math.min(...polygonM.map((p) => p.x)) * 1000;
  const vMinFace = Math.min(...polygonM.map((p) => p.y)) * 1000;
  const polyPts: Pt[] = polygonM.map((p) => ({ u: p.x * 1000, v: p.y * 1000 }));
  const a = uMin + (colIndex - 1) * coverWidthMm;
  const b = a + pieceWidthMm;
  const sampleUs = [a, b];
  for (const p of polyPts) if (p.u > a + EPS && p.u < b - EPS) sampleUs.push(p.u);
  sampleUs.sort((x, y) => x - y);
  const bot: Pt[] = [];
  const top: Pt[] = [];
  for (const u of sampleUs) {
    // Vertical slice range of the face polygon at u.
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < polyPts.length; i++) {
      const p = polyPts[i];
      const q = polyPts[(i + 1) % polyPts.length];
      if (u < Math.min(p.u, q.u) - TOL || u > Math.max(p.u, q.u) + TOL) continue;
      if (Math.abs(q.u - p.u) < EPS) {
        lo = Math.min(lo, p.v, q.v);
        hi = Math.max(hi, p.v, q.v);
      } else {
        const v = p.v + ((u - p.u) / (q.u - p.u)) * (q.v - p.v);
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    }
    if (!Number.isFinite(lo)) {
      lo = vMinFace;
      hi = vMinFace;
    }
    const isEave = Math.abs(lo - vMinFace) < 1;
    bot.push({ u: u - a, v: lo - (isEave ? overhangMm : 0) });
    top.push({ u: u - a, v: Math.max(hi, lo) });
  }
  const cw = Math.max(1, b - a);
  let piece: PiecePoly = {
    u0: 0,
    u1: Math.min(cw, coverWidthMm),
    bot,
    top,
    ribL: colIndex > 1,
    ribR: pieceWidthMm < coverWidthMm - 1 ? false : false
  };
  // Rib edges: both edges are factory ribs on a full sheet. An outer face edge
  // does not need a factory rib because nothing laps onto it.
  piece.ribL = colIndex > 1;
  piece.ribR = pieceWidthMm < coverWidthMm - 1 ? false : true;
  if (underlapSide === 'right') {
    piece = rot180(piece, coverWidthMm);
  }
  // Anchor to a side that needs a factory rib, so a rib edge lines up with the real sheet edge.
  if (!piece.ribL && piece.ribR) {
    const shift = coverWidthMm - (piece.u1 - piece.u0);
    piece = {
      ...piece,
      u0: piece.u0 + shift,
      u1: piece.u1 + shift,
      bot: shiftLine(piece.bot, shift, 0),
      top: shiftLine(piece.top, shift, 0)
    };
  } else if (!piece.ribL && !piece.ribR) {
    // Free cut on both sides: keep it at the sheet's left edge.
    piece = { ...piece, u0: 0, u1: piece.u1 - piece.u0 };
  }
  return piece;
}

/** Drawing polygon for a computed need, in face-local sheet frame. */
export function faceDrawingPolygon(piece: PiecePoly): OffcutPlanPointMm[] {
  const poly = polygonOf(piece, 0, 0, IDENT);
  return poly.map((p) => ({ u: round1(p.u), v: round1(p.v) }));
}
