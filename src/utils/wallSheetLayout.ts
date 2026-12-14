/**
 * Wall sheet layout, per face and per profile.
 *
 * Horizontal cladding is cut into courses (rows) of course height; vertical
 * long-run cladding is cut into columns of cover width. Openings split a run
 * into pieces. Pieces are packed into stock sheets, and off-cuts from one face
 * are reused on the next face of the same profile where the length allows.
 *
 * The same layout feeds the wall elevation screen, the 3D wall seams and the
 * take-off, so the picture, the layout and the order always agree.
 */

import type { WallFacet } from '../types/exactRoofing';
import type { WallProfile } from '../types/wallProfiles';
import type {
  WallFaceLayout,
  WallLayoutPiece,
  WallLayoutResult,
  WallProfileLayoutSummary,
  WallSheetOrderLine
} from '../types/wallTakeoff';
import { resolveWallProfileForFacet } from './wallProfileLibrary';

const EPS = 0.01;
const MIN_OFFCUT_MM = 300;
const OFFTAKE_KEY = 'wall-cladding-default';

interface ClampedOpening {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function clampOpenings(facet: WallFacet): ClampedOpening[] {
  const L = Math.max(0, facet.lengthM);
  const H = Math.max(0, facet.heightM);
  return (facet.openings || [])
    .map((o) => {
      const u0 = clamp(o.distFromStartM, 0, L);
      const u1 = clamp(o.distFromStartM + o.widthM, 0, L);
      const v0 = clamp(o.sillHeightM, 0, H);
      const v1 = clamp(o.sillHeightM + o.heightM, 0, H);
      return { u0, u1, v0, v1 };
    })
    .filter((o) => o.u1 - o.u0 > 0.02 && o.v1 - o.v0 > 0.02);
}

/** Subtract cut intervals from [start, end] and return the solid spans. */
function solidSpans(
  start: number,
  end: number,
  cuts: Array<[number, number]>
): Array<[number, number]> {
  if (end - start < 0.03) return [];
  const clean = cuts
    .map(([a, b]) => [Math.max(start, Math.min(end, a)), Math.max(start, Math.min(end, b))] as [number, number])
    .filter(([a, b]) => b - a > 0.005)
    .sort((a, b) => a[0] - b[0]);
  const spans: Array<[number, number]> = [];
  let cursor = start;
  clean.forEach(([a, b]) => {
    if (a - cursor >= 0.03) spans.push([cursor, a]);
    cursor = Math.max(cursor, b);
  });
  if (end - cursor >= 0.03) spans.push([cursor, end]);
  return spans;
}

interface RawPiece {
  faceId: string;
  faceCode: string;
  profileId: string;
  courseIndex: number;
  bandStartM: number;
  bandEndM: number;
  runStartM: number;
  runEndM: number;
  lengthM: number;
}

function buildFacePieces(
  facet: WallFacet,
  profile: WallProfile,
  faceId: string
): RawPiece[] {
  const L = Math.max(0, facet.lengthM);
  const H = Math.max(0, facet.heightM);
  if (L < 0.05 || H < 0.05) return [];
  const openings = clampOpenings(facet);
  const pieces: RawPiece[] = [];
  const horizontal = profile.direction !== 'vertical';

  if (horizontal) {
    const courseH = Math.max(0.05, profile.courseHeightMm / 1000);
    const rows = Math.max(1, Math.ceil(H / courseH - 1e-6));
    for (let r = 0; r < rows; r++) {
      const vA = +(r * courseH).toFixed(4);
      const vB = +Math.min(H, (r + 1) * courseH).toFixed(4);
      const cuts = openings
        .filter((o) => o.v1 > vA + EPS && o.v0 < vB - EPS)
        .map((o) => [o.u0, o.u1] as [number, number]);
      solidSpans(0, L, cuts).forEach(([uA, uB]) => {
        pieces.push({
          faceId,
          faceCode: facet.code,
          profileId: profile.id,
          courseIndex: r,
          bandStartM: vA,
          bandEndM: vB,
          runStartM: +uA.toFixed(4),
          runEndM: +uB.toFixed(4),
          lengthM: +(uB - uA).toFixed(4)
        });
      });
    }
  } else {
    const colW = Math.max(0.05, profile.coverWidthMm / 1000);
    const cols = Math.max(1, Math.ceil(L / colW - 1e-6));
    for (let c = 0; c < cols; c++) {
      const uA = +(c * colW).toFixed(4);
      const uB = +Math.min(L, (c + 1) * colW).toFixed(4);
      const cuts = openings
        .filter((o) => o.u1 > uA + EPS && o.u0 < uB - EPS)
        .map((o) => [o.v0, o.v1] as [number, number]);
      solidSpans(0, H, cuts).forEach(([vA, vB]) => {
        pieces.push({
          faceId,
          faceCode: facet.code,
          profileId: profile.id,
          courseIndex: c,
          bandStartM: uA,
          bandEndM: uB,
          runStartM: +vA.toFixed(4),
          runEndM: +vB.toFixed(4),
          lengthM: +(vB - vA).toFixed(4)
        });
      });
    }
  }
  return pieces;
}

interface PoolOffcut {
  lengthMm: number;
  remainingMm: number;
  fromFaceCode: string;
}

interface ProfilePackState {
  pool: PoolOffcut[];
  sheetOrder: Map<number, number>;
  sheetCount: number;
  orderedLm: number;
  offcutLm: number;
  reusedOffcutLm: number;
}

function stockChoices(profile: WallProfile): number[] {
  const list = (profile.stockLengthsMm || [])
    .map((n) => Math.round(Number(n)))
    .filter((n) => Number.isFinite(n) && n >= 300);
  if (list.length === 0) return [4800];
  return Array.from(new Set(list)).sort((a, b) => a - b);
}

/** Split a long run into stock-length chunks so each piece fits one sheet. */
function splitToStock(piece: RawPiece, maxStockMm: number): RawPiece[] {
  const maxM = maxStockMm / 1000;
  if (piece.lengthM <= maxM + 1e-6) return [piece];
  const out: RawPiece[] = [];
  let remaining = piece.lengthM;
  let runStart = piece.runStartM;
  let idx = 0;
  while (remaining > 1e-6) {
    const len = Math.min(maxM, remaining);
    out.push({
      ...piece,
      runStartM: +runStart.toFixed(4),
      runEndM: +(runStart + len).toFixed(4),
      lengthM: +len.toFixed(4),
      courseIndex: piece.courseIndex * 1000 + idx
    });
    runStart += len;
    remaining -= len;
    idx += 1;
  }
  return out;
}

export function computeWallSheetLayout(
  facets: WallFacet[],
  profileById?: (facet: WallFacet) => WallProfile
): WallLayoutResult {
  const profileStates = new Map<string, ProfilePackState>();
  const profileMeta = new Map<string, WallProfile>();
  const faceLayouts: WallFaceLayout[] = [];

  (facets || []).forEach((facet) => {
    const profile = profileById ? profileById(facet) : resolveWallProfileForFacet(facet);
    profileMeta.set(profile.id, profile);
    let state = profileStates.get(profile.id);
    if (!state) {
      state = {
        pool: [],
        sheetOrder: new Map(),
        sheetCount: 0,
        orderedLm: 0,
        offcutLm: 0,
        reusedOffcutLm: 0
      };
      profileStates.set(profile.id, state);
    }

    const grossAreaM2 = +(facet.lengthM * facet.heightM).toFixed(3);
    const rawPieces = buildFacePieces(facet, profile, facet.id);
    const choices = stockChoices(profile);
    const maxStock = choices[choices.length - 1];

    const facePieces: WallLayoutPiece[] = [];
    const faceSheetOrder = new Map<number, number>();
    let faceSheetCount = 0;
    let faceOrderedLm = 0;
    let faceNetLm = 0;
    let faceOffcutLm = 0;
    let faceReusedLm = 0;

    rawPieces.forEach((raw) => {
      splitToStock(raw, maxStock).forEach((piece) => {
        const lengthMm = Math.ceil(piece.lengthM * 1000);
        const netM = piece.lengthM;
        faceNetLm += netM;

        // 1. Reuse the smallest fitting off-cut from an earlier face.
        let reusedIdx = -1;
        let reusedRem = Infinity;
        state!.pool.forEach((entry, idx) => {
          if (entry.remainingMm >= lengthMm && entry.remainingMm < reusedRem) {
            reusedRem = entry.remainingMm;
            reusedIdx = idx;
          }
        });

        if (reusedIdx >= 0) {
          const entry = state!.pool[reusedIdx];
          facePieces.push({
            id: `wl-${facet.id}-${facePieces.length + 1}`,
            faceId: facet.id,
            faceCode: facet.code,
            profileId: profile.id,
            courseIndex: piece.courseIndex,
            bandStartM: piece.bandStartM,
            bandEndM: piece.bandEndM,
            runStartM: piece.runStartM,
            runEndM: piece.runEndM,
            lengthM: piece.lengthM,
            stockLengthMm: entry.lengthMm,
            isOffcut: true,
            offcutFromFaceCode: entry.fromFaceCode
          });
          faceReusedLm += netM;
          faceOffcutLm += Math.max(0, entry.remainingMm - lengthMm) / 1000;
          entry.remainingMm -= lengthMm;
          const remainInPool = state!.pool[reusedIdx];
          if (remainInPool.remainingMm < MIN_OFFCUT_MM) state!.pool.splice(reusedIdx, 1);
          return;
        }

        // 2. Open a new stock sheet: the shortest stock that fits the piece.
        const stock = choices.find((s) => s >= lengthMm) || maxStock;
        faceSheetCount += 1;
        faceOrderedLm += stock / 1000;
        faceSheetOrder.set(stock, (faceSheetOrder.get(stock) || 0) + 1);
        facePieces.push({
          id: `wl-${facet.id}-${facePieces.length + 1}`,
          faceId: facet.id,
          faceCode: facet.code,
          profileId: profile.id,
          courseIndex: piece.courseIndex,
          bandStartM: piece.bandStartM,
          bandEndM: piece.bandEndM,
          runStartM: piece.runStartM,
          runEndM: piece.runEndM,
          lengthM: piece.lengthM,
          stockLengthMm: stock,
          isOffcut: false
        });
        const offcutMm = stock - lengthMm;
        faceOffcutLm += offcutMm / 1000;
        if (offcutMm >= MIN_OFFCUT_MM) {
          state!.pool.push({
            lengthMm: stock,
            remainingMm: offcutMm,
            fromFaceCode: facet.code
          });
        }
      });
    });

    state.sheetCount += faceSheetCount;
    state.orderedLm += faceOrderedLm;
    state.offcutLm += faceOffcutLm;
    state.reusedOffcutLm += faceReusedLm;
    faceSheetOrder.forEach((count, lengthMm) => {
      state!.sheetOrder.set(lengthMm, (state!.sheetOrder.get(lengthMm) || 0) + count);
    });

    const faceOrder: WallSheetOrderLine[] = Array.from(faceSheetOrder.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([lengthMm, count]) => ({ lengthMm, count }));

    const netLm = +faceNetLm.toFixed(3);
    const orderedLm = +faceOrderedLm.toFixed(3);
    const netAreaM2 = +faceNetLm.toFixed(3);

    faceLayouts.push({
      faceId: facet.id,
      faceCode: facet.code,
      profileId: profile.id,
      profileName: profile.name,
      direction: profile.direction,
      clothWidthMm:
        profile.direction !== 'vertical' ? profile.courseHeightMm : profile.coverWidthMm,
      grossAreaM2,
      netAreaM2,
      pieces: facePieces,
      sheetOrder: faceOrder,
      sheetCount: faceSheetCount,
      orderedLm,
      netLm,
      offcutLm: +faceOffcutLm.toFixed(3),
      reusedOffcutLm: +faceReusedLm.toFixed(3),
      wastePercent: orderedLm > 0 ? +(((orderedLm - netLm) / orderedLm) * 100).toFixed(2) : 0
    });
  });

  const profileSummaries: WallProfileLayoutSummary[] = [];
  profileStates.forEach((state, profileId) => {
    const profile = profileMeta.get(profileId);
    const facesForProfile = faceLayouts.filter((f) => f.profileId === profileId);
    const orderedLm = +state.orderedLm.toFixed(3);
    const netLm = +facesForProfile.reduce((s, f) => s + f.netLm, 0).toFixed(3);
    const sheetOrder: WallSheetOrderLine[] = Array.from(state.sheetOrder.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([lengthMm, count]) => ({ lengthMm, count }));
    profileSummaries.push({
      profileId,
      profileName: profile?.name || profileId,
      faceCodes: facesForProfile.map((f) => f.faceCode),
      sheetOrder,
      sheetCount: state.sheetCount,
      orderedLm,
      netLm,
      offcutLm: +state.offcutLm.toFixed(3),
      reusedOffcutLm: +state.reusedOffcutLm.toFixed(3),
      wastePercent: orderedLm > 0 ? +(((orderedLm - netLm) / orderedLm) * 100).toFixed(2) : 0,
      netAreaM2: +facesForProfile.reduce((s, f) => s + f.netAreaM2, 0).toFixed(3)
    });
  });

  const orderedLm = +profileSummaries.reduce((s, p) => s + p.orderedLm, 0).toFixed(3);
  const netLm = +profileSummaries.reduce((s, p) => s + p.netLm, 0).toFixed(3);

  return {
    faces: faceLayouts,
    profileSummaries,
    totals: {
      faces: faceLayouts.length,
      netAreaM2: +faceLayouts.reduce((s, f) => s + f.netAreaM2, 0).toFixed(3),
      sheetCount: profileSummaries.reduce((s, p) => s + p.sheetCount, 0),
      orderedLm,
      netLm,
      offcutLm: +profileSummaries.reduce((s, p) => s + p.offcutLm, 0).toFixed(3),
      reusedOffcutLm: +profileSummaries.reduce((s, p) => s + p.reusedOffcutLm, 0).toFixed(3),
      wastePercent: orderedLm > 0 ? +(((orderedLm - netLm) / orderedLm) * 100).toFixed(2) : 0
    }
  };
}

export { OFFTAKE_KEY };
