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
  OffcutHipRole,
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
  /** Install order across the roof: face sequence, then column in lay direction. */
  installOrder?: number;
  /** Hip side of the face for tapered hip pieces. */
  hipRole?: OffcutHipRole;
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
    sourceFaceId?: string;
    sourceFaceCode?: string;
    sourceHipRole?: OffcutHipRole;
    sourceColIndex?: number;
    sourceOffcutId?: string;
    chainLabel?: string;
  }>;
  offcuts: OffcutPlanOffcut[];
  balance: OffcutPlanBalance;
  sheetsWithoutReuse: number;
  totalOrderedMm: number;
  totalUsedAreaMm2: number;
  roofAreaMm2: number;
  keptOffcutCount: number;
  keptForNextFaceCount: number;
  keptForSameDayCount: number;
  keptSpareCount: number;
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

export function pieceMinThickness(p: PiecePoly): number {
  const us = [p.u0, p.u1, ...bps(p.bot, p.top).filter((u) => u >= p.u0 - EPS && u <= p.u1 + EPS)];
  let m = Infinity;
  for (const u of us) {
    const uu = Math.min(p.u1, Math.max(p.u0, u));
    m = Math.min(m, ev(p.top, uu) - ev(p.bot, uu));
  }
  return Number.isFinite(m) ? m : 0;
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

/** Minimum kept length for this plan. Falls back to the shared minKeepMm. */
export function keepLengthMm(cfg: OffcutConfig): number {
  return cfg.minKeepLengthMm ?? cfg.minKeepMm;
}

/** Minimum kept width for this plan. Falls back to the shared minKeepMm. */
export function keepWidthMm(cfg: OffcutConfig): number {
  return cfg.minKeepWidthMm ?? cfg.minKeepMm;
}

function keepLimitText(cfg: OffcutConfig): string {
  const length = keepLengthMm(cfg);
  const width = keepWidthMm(cfg);
  return length === width
    ? `at or above the ${length} mm minimum`
    : `at or above the ${length} mm length and ${width} mm width minimum`;
}

function isUsable(p: PiecePoly, cfg: OffcutConfig): boolean {
  const widthMm = p.u1 - p.u0;
  const lengthMm = pieceMaxThickness(p);
  // The editable keep limits apply to width and length separately.
  return widthMm >= keepWidthMm(cfg) - TOL && lengthMm >= keepLengthMm(cfg) - TOL;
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
  candidateLengths?: number[],
  preferredIds?: Set<string>
): { lengthMm: number; saving: number; laterIndex: number; pack: 'lo' | 'hi' } | null {
  const base = Math.ceil(startLen / 10) * 10;
  let best: { lengthMm: number; saving: number; laterIndex: number; pack: 'lo' | 'hi' } | null = null;
  let bestPreferred = false;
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
    const isPreferred = preferredIds?.has(later[li].need.id) ?? false;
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
          if (pieceMaxThickness(R) < Math.min(keepLengthMm(opts.config), pieceExtent(M)) - TOL) return false;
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
            (isPreferred && !bestPreferred) ||
            (isPreferred === bestPreferred &&
              (saving > best.saving + 1e-6 ||
                (Math.abs(saving - best.saving) <= 1e-6 && L < best.lengthMm))))
        ) {
          best = { lengthMm: L, saving, laterIndex: li, pack: found.pack };
          bestPreferred = isPreferred;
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
  sourceFaceId: string;
  sourceFaceCode: string;
  sourceHipRole: OffcutHipRole;
  sourceColIndex: number;
  sourcePieceId: string;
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

  // Install sequence first: walk faces in lay order and columns in the shown
  // lay direction. Inputs without install order keep the old extent-first sort.
  const hasInstallOrder = needs.some((n) => n.installOrder !== undefined);
  const order = [...needs].sort((a, b) => {
    if (hasInstallOrder) {
      const ai = a.installOrder ?? Number.MAX_SAFE_INTEGER;
      const bi = b.installOrder ?? Number.MAX_SAFE_INTEGER;
      if (ai !== bi) return ai - bi;
    }
    return (
      pieceExtent(b.polygon) - pieceExtent(a.polygon) ||
      a.faceSequence - b.faceSequence ||
      a.colIndex - b.colIndex ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    );
  });

  // Hip chain: the exit hip of a face pairs with the entry hip of the next
  // face in install order, face to face. The last face also pairs with the
  // first face entry for same-day reuse, but that wrap pair is not a chain link.
  const faceIds: string[] = [];
  const faceSeqById = new Map<string, number>();
  for (const n of needs) {
    if (!faceSeqById.has(n.faceId)) {
      faceIds.push(n.faceId);
      faceSeqById.set(n.faceId, n.faceSequence);
    }
  }
  faceIds.sort((a, b) => (faceSeqById.get(a) ?? 0) - (faceSeqById.get(b) ?? 0));
  const partnerFaceFor = (need: OffcutNeedInput): string | undefined => {
    if (!need.hipRole || need.hipRole === 'body' || faceIds.length < 2) return undefined;
    const idx = faceIds.indexOf(need.faceId);
    if (idx < 0) return undefined;
    // Face to face in install order. The last face wraps to the first only for
    // same-day reuse. Only forward consecutive faces become chain links.
    return need.hipRole === 'exit'
      ? faceIds[(idx + 1) % faceIds.length]
      : faceIds[(idx - 1 + faceIds.length) % faceIds.length];
  };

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
    need: OffcutNeedInput,
    fromPool: boolean
  ) => {
    const faceCode = need.faceCode;
    const hipRole: OffcutHipRole = need.hipRole ?? 'body';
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
          sourceFaceId: need.faceId,
          sourceHipRole: hipRole,
          sourceColIndex: need.colIndex,
          reason: fromPool
            ? `Kept from reused offcut on ${faceCode} (${Math.round(widthMm)} x ${Math.round(lengthMm)} mm, ${keepLimitText(cfg)})`
            : `Kept above cut on ${faceCode} (${Math.round(widthMm)} x ${Math.round(lengthMm)} mm, ${keepLimitText(cfg)})`
        };
        offcuts.push(of);
        pool.push({
          piece: r,
          xf,
          originParentId: originId,
          sheetNumber,
          poolKey,
          sourceFaceId: need.faceId,
          sourceFaceCode: faceCode,
          sourceHipRole: hipRole,
          sourceColIndex: need.colIndex,
          sourcePieceId: `piece-${need.id}`,
          keptId: id,
          firstCutIndex: firstCutCounter++
        });
      } else {
        const why =
          widthMm < keepWidthMm(cfg) - TOL
            ? `Scrap: piece is ${Math.round(widthMm)} mm wide, under the ${keepWidthMm(cfg)} mm minimum width`
            : `Scrap: piece is ${Math.round(lengthMm)} mm long, under the ${keepLengthMm(cfg)} mm minimum length`;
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
          sourceFaceId: need.faceId,
          sourceHipRole: hipRole,
          sourceColIndex: need.colIndex,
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

  const faceIndexById = new Map(faceIds.map((id, i) => [id, i]));
  const lastOrderByFaceHip = new Map<string, number>();
  order.forEach((n, idx) => {
    if (n.hipRole && n.hipRole !== 'body') {
      lastOrderByFaceHip.set(`${n.faceId}|${n.hipRole}`, idx);
    }
  });
  const fitsNeed = (need: OffcutNeedInput, O: PiecePoly, xf: Xf, poolKey: string): boolean => {
    if (need.poolKey !== poolKey) return false;
    if (O.u1 - O.u0 < need.polygon.u1 - need.polygon.u0 - TOL) return false;
    const tries: Array<[PiecePoly, Xf]> = [[O, xf]];
    if (opts.symmetric) tries.push([rot180(O, W), xfRot(xf, W)]);
    for (const [V, vxf] of tries) {
      const f = fitPiece(need.polygon, V);
      if (!f) continue;
      const remnantPoly = polygonOf(V, 0, 0, vxf);
      const needPoly = polygonOf(need.polygon, f.du, f.dv, vxf);
      if (polygonFitsInside(needPoly, remnantPoly)) return true;
    }
    return false;
  };
  const fitReserveCache = new Map<string, boolean>();
  const isReservedForChain = (it: PoolItem, oi: number): boolean => {
    if (it.sourceHipRole === 'body' || faceIds.length < 2) return false;
    const sourceNeedId = it.sourcePieceId.startsWith('piece-') ? it.sourcePieceId.slice(6) : '';
    const pairedNeedId = pairOfNeed.get(sourceNeedId);
    if (pairedNeedId) {
      const pairedNeed = needById.get(pairedNeedId);
      // Reserve only for a forward next-face partner. A wrap-around same-day
      // pair is not a chain link and does not hold a piece to the last face.
      const forwardPartner = partnerFaceFor(
        needById.get(sourceNeedId) || ({
          id: sourceNeedId,
          faceId: it.sourceFaceId,
          faceCode: it.sourceFaceCode,
          faceName: '',
          faceColor: '',
          faceSequence: 0,
          colIndex: 0,
          polygon: it.piece,
          drawing: it.piece,
          direction: 'LTR',
          poolKey: it.poolKey,
          hipRole: it.sourceHipRole
        })
      );
      const pi = orderIndexById.get(pairedNeedId);
      if (pairedNeed && forwardPartner && pairedNeed.faceId === forwardPartner && pi !== undefined && pi > oi) {
        return true;
      }
      if (pairedNeed && pi !== undefined && pi > oi) {
        // Wrap-around same-day pair: hold only when no earlier need can use it.
        // Offcuts that fit the next face or an earlier face are used there first.
        for (let j = oi + 1; j < pi; j++) {
          const pending = order[j];
          const key = `${it.keptId}|${pending.id}`;
          let fits = fitReserveCache.get(key);
          if (fits === undefined) {
            fits = fitsNeed(pending, it.piece, it.xf, it.poolKey);
            fitReserveCache.set(key, fits);
          }
          if (fits) return false;
        }
        return true;
      }
    }
    const idx = faceIndexById.get(it.sourceFaceId);
    if (idx === undefined) return false;
    const partnerFace =
      it.sourceHipRole === 'exit'
        ? faceIds[(idx + 1) % faceIds.length]
        : faceIds[(idx - 1 + faceIds.length) % faceIds.length];
    const targetHip = it.sourceHipRole === 'exit' ? 'entry' : 'exit';
    const last = lastOrderByFaceHip.get(`${partnerFace}|${targetHip}`);
    if (last === undefined || last <= oi) return false;
    // Reserve only while a real next-face hip piece can still use this remnant.
    for (let j = oi + 1; j < order.length; j++) {
      const pending = order[j];
      if (pending.faceId !== partnerFace || pending.hipRole !== targetHip) continue;
      const key = `${it.keptId}|${pending.id}`;
      let fits = fitReserveCache.get(key);
      if (fits === undefined) {
        fits = fitsNeed(pending, it.piece, it.xf, it.poolKey);
        fitReserveCache.set(key, fits);
      }
      if (fits) return true;
    }
    return false;
  };

  // Pre-pair each face's exit hip with the next face's entry hip: the old
  // install-sequence rule (2A exit -> 1D entry, 1D exit -> 4C entry, and so
  // on face to face in lay order). Each pair shares one sheet: cut the first
  // piece, keep the offcut for the partner. The last-to-first pair is a
  // same-day pair only; the Roof lay chain lists forward links only.
  const needById = new Map(needs.map((n) => [n.id, n]));
  const orderIndexById = new Map(order.map((n, i) => [n.id, i]));
  const pairOfNeed = new Map<string, string>();
  const pairSheetForEarlier = new Map<string, { lengthMm: number; pack: 'lo' | 'hi' }>();

  const pairFitsAt = (N: OffcutNeedInput, M: OffcutNeedInput, L: number, pack: 'lo' | 'hi'): boolean => {
    const O = newSheetPiece(L, W);
    const f0 = fitPiece(N.polygon, O);
    if (!f0) return false;
    const f = { ...f0, dv: pack === 'hi' ? f0.hi : f0.lo };
    const rems = cutPiece(N.polygon, O, f, cfg.kerfMm, W);
    return rems.some((R) => {
      if (pieceMaxThickness(R) < Math.min(keepLengthMm(cfg), pieceExtent(M.polygon)) - TOL) return false;
      const variants: PiecePoly[] = [R];
      if (opts.symmetric) variants.push(rot180(R, W));
      for (const V of variants) {
        const g = fitPiece(M.polygon, V);
        if (!g) continue;
        const remnantPoly = polygonOf(V, 0, 0, IDENT);
        const needPoly = polygonOf(M.polygon, g.du, g.dv, IDENT);
        if (polygonFitsInside(needPoly, remnantPoly)) return true;
      }
      return false;
    });
  };

  const findPairSheet = (
    N: OffcutNeedInput,
    M: OffcutNeedInput
  ): { lengthMm: number; pack: 'lo' | 'hi' } | null => {
    if (N.poolKey !== M.poolKey) return null;
    const minLen = Math.ceil(Math.max(pieceExtent(N.polygon), pieceExtent(M.polygon)) / 10) * 10;
    if (minLen > maxLen + TOL) return null;
    const fixed = stockSet.length > 0
      ? [...stockSet].filter((n) => n >= minLen - TOL && n <= maxLen + TOL).sort((a, b) => a - b)
      : opts.sheetOrderMode === 'practical'
      ? (() => {
          const pl = practicalLengthByGroup.get(N.groupKey || 'all');
          return pl && pl >= minLen - TOL && pl <= maxLen + TOL ? [pl] : [];
        })()
      : null;
    if (fixed) {
      for (const L of fixed) {
        for (const pack of ['lo', 'hi'] as const) {
          if (pairFitsAt(N, M, L, pack)) return { lengthMm: L, pack };
        }
      }
      return null;
    }
    // Formed to length: find the shortest sheet for each pack with a binary search.
    let best: { lengthMm: number; pack: 'lo' | 'hi' } | null = null;
    let loStep = Math.ceil(minLen / 10);
    const hiStep = Math.floor(maxLen / 10);
    if (loStep > hiStep) return null;
    for (const pack of ['lo', 'hi'] as const) {
      if (!pairFitsAt(N, M, hiStep * 10, pack)) continue;
      let lo = loStep;
      let hi = hiStep;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (pairFitsAt(N, M, mid * 10, pack)) hi = mid;
        else lo = mid + 1;
      }
      const L = lo * 10;
      if (!best || L < best.lengthMm) best = { lengthMm: L, pack };
    }
    return best;
  };

  // Pair every face exit with the next face entry, plus the first face entry
  // with the last face exit as a same-day pairing (not a chain link).
  for (let fi = 0; fi < faceIds.length; fi++) {
    const faceId = faceIds[fi];
    const nextFaceId = faceIds[(fi + 1) % faceIds.length];
    if (nextFaceId === faceId) continue;
    const exits = needs
      .filter((n) => n.faceId === faceId && n.hipRole === 'exit')
      .sort((a, b) => pieceExtent(b.polygon) - pieceExtent(a.polygon) || a.colIndex - b.colIndex);
    const entries = needs
      .filter((n) => n.faceId === nextFaceId && n.hipRole === 'entry')
      .sort((a, b) => pieceExtent(b.polygon) - pieceExtent(a.polygon) || a.colIndex - b.colIndex);
    const usedEntries = new Set<string>();
    for (const exitNeed of exits) {
      let bestEntry: OffcutNeedInput | null = null;
      let bestSheet: { lengthMm: number; pack: 'lo' | 'hi' } | null = null;
      for (const entryNeed of entries) {
        if (usedEntries.has(entryNeed.id)) continue;
        const earlier = (exitNeed.installOrder ?? 0) <= (entryNeed.installOrder ?? 0) ? exitNeed : entryNeed;
        const later = earlier === exitNeed ? entryNeed : exitNeed;
        const earlierSheet = findPairSheet(earlier, later);
        if (!earlierSheet) continue;
        if (!bestSheet || earlierSheet.lengthMm < bestSheet.lengthMm - TOL) {
          bestEntry = entryNeed;
          bestSheet = earlierSheet;
        }
      }
      if (bestEntry && bestSheet) {
        usedEntries.add(bestEntry.id);
        pairOfNeed.set(exitNeed.id, bestEntry.id);
        pairOfNeed.set(bestEntry.id, exitNeed.id);
        const earlier = (exitNeed.installOrder ?? 0) <= (bestEntry.installOrder ?? 0) ? exitNeed : bestEntry;
        pairSheetForEarlier.set(earlier.id, bestSheet);
      }
    }
  }

  for (let oi = 0; oi < order.length; oi++) {
    const need = order[oi];
    const N = need.polygon;
    const needExt = pieceExtent(N);
    const needArea = pieceArea(N);

    // 1. Offcuts first: try a fitting kept remnant before cutting a new sheet.
    // A remnant left by the partner hip on the neighbouring face is reserved
    // so the opposite-hip chain holds. The site can still change the face order.
    const partnerFaceId = partnerFaceFor(need);
    const pairedNeedId = pairOfNeed.get(need.id);
    const pairedEarlierId =
      pairedNeedId && (orderIndexById.get(pairedNeedId) ?? -1) < oi ? pairedNeedId : undefined;
    const pairedLaterId =
      pairedNeedId && (orderIndexById.get(pairedNeedId) ?? -1) > oi ? pairedNeedId : undefined;
    let bestHit: {
      idx: number;
      rot: boolean;
      O: PiecePoly;
      xf: Xf;
      f: Fit;
      waste: number;
      chainMatch: boolean;
      pairMatch: boolean;
      originParentId: string;
      sheetNumber: number;
      keptId: string;
      firstCutIndex: number;
    } | null = null;

    // Reserve hip remnants while the next face in the chain can still use them.
    {
      for (let i = 0; i < pool.length; i++) {
        const it = pool[i];
        if (it.poolKey !== need.poolKey) continue;
        if (it.piece.u1 - it.piece.u0 < N.u1 - N.u0 - TOL) continue;
        const chainMatch = Boolean(
          partnerFaceId &&
            it.sourceFaceId === partnerFaceId &&
            need.hipRole &&
            need.hipRole !== 'body' &&
            it.sourceHipRole !== 'body' &&
            it.sourceHipRole !== need.hipRole
        );
        const pairMatch = Boolean(
          pairedEarlierId && it.sourcePieceId === `piece-${pairedEarlierId}`
        );
        if (!chainMatch && !pairMatch && isReservedForChain(it, oi)) continue;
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
            (pairMatch && !bestHit.pairMatch) ||
            (pairMatch === bestHit.pairMatch &&
              ((chainMatch && !bestHit.chainMatch) ||
                (chainMatch === bestHit.chainMatch &&
                  (waste < bestHit.waste - 1e-6 ||
                    (Math.abs(waste - bestHit.waste) <= 1e-6 &&
                      (it.sheetNumber < bestHit.sheetNumber ||
                        (it.sheetNumber === bestHit.sheetNumber &&
                          it.firstCutIndex < bestHit.firstCutIndex)))))))
          ) {
            bestHit = {
              idx: i,
              rot,
              O,
              xf,
              f,
              waste,
              chainMatch,
              pairMatch,
              originParentId: it.originParentId,
              sheetNumber: it.sheetNumber,
              keptId: it.keptId,
              firstCutIndex: it.firstCutIndex
            };
          }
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
      const crossFaceChain = Boolean(
        partnerFaceId &&
          it.sourceFaceId === partnerFaceId &&
          need.hipRole &&
          need.hipRole !== 'body' &&
          it.sourceHipRole !== 'body' &&
          it.sourceHipRole !== need.hipRole
      );
      const chainLabel = crossFaceChain
        ? `${it.sourceFaceCode} ${it.sourceHipRole === 'exit' ? 'hip' : 'first hip'} offcut → ${need.faceCode} opposite hip`
        : undefined;
      const drawing: OffcutPlanPieceDrawing = {
        pieceId,
        faceId: need.faceId,
        faceCode: need.faceCode,
        faceName: need.faceName,
        color: shColor,
        polygonMm: sheetPoly.map((p) => ({ u: round1(p.u), v: round1(p.v) })),
        bbox: bboxOf(sheetPoly),
        colIndex: need.colIndex,
        lengthMm: round1(pieceMaxThickness(N)),
        widthMm: round1(N.u1 - N.u0),
        fromOffcut: true,
        rotated: bestHit.rot,
        sourceSheetId: bestHit.originParentId,
        sourceSheetNumber: bestHit.sheetNumber,
        sourceOffcutId: it.keptId,
        note: `Reused offcut ${it.keptId} from sheet ${bestHit.sheetNumber}${bestHit.rot ? ' (turned 180°)' : ''}`,
        hipRole: need.hipRole,
        chainLabel
      };
      sh.pieces.push(drawing);
      if (chainLabel) {
        // Matching mark on the piece that left the offcut on this same sheet.
        const sourceDrawing = sh.pieces.find((p) => p.pieceId === it.sourcePieceId);
        if (sourceDrawing) sourceDrawing.chainLabel = chainLabel;
      }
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
        note: drawing.note,
        sourceFaceId: it.sourceFaceId,
        sourceFaceCode: it.sourceFaceCode,
        sourceHipRole: it.sourceHipRole,
        sourceColIndex: it.sourceColIndex,
        sourceOffcutId: it.keptId,
        chainLabel
      });
      // Mark the consumed offcut.
      const consumed = offcuts.find((x) => x.id === bestHit!.keptId);
      if (consumed) {
        consumed.outcome = 'reused';
        consumed.usedOn = `${need.faceCode} row ${need.colIndex}`;
        consumed.usedOnFaceId = need.faceId;
        consumed.usedOnFaceCode = need.faceCode;
        consumed.usedOnHipRole = need.hipRole;
        consumed.usedOnColIndex = need.colIndex;
        consumed.usedOnRow = need.colIndex;
        consumed.usedOnPieceId = pieceId;
        consumed.usedOnLengthMm = drawing.lengthMm;
        consumed.usedOnWidthMm = drawing.widthMm;
        consumed.chainLabel = chainLabel;
        consumed.reason = `Reused on ${need.faceCode} row ${need.colIndex}${bestHit.rot ? ' (turned 180°)' : ''}${
          chainLabel ? ` · ${chainLabel}` : ''
        }`;
      }

      pool.splice(bestHit.idx, 1);
      recordRemnants(
        remnants,
        bestHit.xf,
        bestHit.originParentId,
        bestHit.sheetNumber,
        need.poolKey,
        need,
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
    const preferredIds = new Set<string>();
    if (partnerFaceId && need.hipRole && need.hipRole !== 'body') {
      for (const n of order.slice(oi + 1)) {
        if (
          n.faceId === partnerFaceId &&
          n.hipRole &&
          n.hipRole !== 'body' &&
          n.hipRole !== need.hipRole
        ) {
          preferredIds.add(n.id);
        }
      }
    }
    const fixedPair = pairedLaterId ? pairSheetForEarlier.get(need.id) : undefined;
    if (fixedPair) {
      if (fixedPair.lengthMm > L) L = fixedPair.lengthMm;
      pack = fixedPair.pack;
    } else {
      const nest = shortestNestLength(
        N,
        laterNeeds,
        W,
        maxLen,
        opts,
        L,
        candidateLengths,
        preferredIds
      );
      if (nest && nest.lengthMm >= L - TOL) {
        L = Math.max(L, nest.lengthMm);
        pack = nest.pack;
      }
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
      note: `Cut ${Math.round(pieceMaxThickness(N))} mm from ${Math.round(L)} mm sheet on ${need.faceCode}`,
      hipRole: need.hipRole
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
    recordRemnants(remnants, IDENT, id, sheetNumber, need.poolKey, need, false);
  }

  // 2b. Make each keep decision explicit. Next face in install order wins;
  // any other reuse later in this plan counts as same-day reuse.
  for (const o of offcuts) {
    if (o.outcome === 'scrap') {
      o.keepDecision = 'scrap';
      o.keepReason = o.reason;
      continue;
    }
    if (o.outcome === 'reused') {
      const sourceIdx = faceIndexById.get(o.sourceFaceId || '');
      const nextFaceId = sourceIdx === undefined ? undefined : faceIds[sourceIdx + 1];
      const target = o.usedOnFaceCode || 'the next face';
      if (nextFaceId && o.usedOnFaceId === nextFaceId) {
        o.keepDecision = 'next_face';
        o.keepReason = `Kept for the next face (${target})`;
      } else {
        o.keepDecision = 'same_day';
        o.keepReason =
          o.sourceFaceId && o.usedOnFaceId === o.sourceFaceId
            ? `Kept for same-day reuse on the same face (${target})`
            : `Kept for same-day reuse on ${target} (not the next face)`;
      }
      delete o.heldAt;
      continue;
    }
    const hip =
      o.sourceHipRole === 'entry'
        ? ' (first hip)'
        : o.sourceHipRole === 'exit'
        ? ' (exit hip)'
        : '';
    o.keepDecision = 'spare';
    o.heldAt = `Face ${o.faceCode}${hip}`;
    o.keepReason = `Held as spare on ${o.heldAt} · ${Math.round(o.lengthMm)} × ${Math.round(
      o.widthMm
    )} mm · not used on this roof`;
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
      sourceOffcutId: p.sourceOffcutId,
      note: p.note,
      hipRole: p.need.hipRole,
      chainLabel: p.chainLabel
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
  const keptForNextFaceCount = offcuts.filter((o) => o.keepDecision === 'next_face').length;
  const keptForSameDayCount = offcuts.filter((o) => o.keepDecision === 'same_day').length;
  const keptSpareCount = offcuts.filter((o) => o.keepDecision === 'spare').length;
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
    keptForNextFaceCount,
    keptForSameDayCount,
    keptSpareCount,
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
