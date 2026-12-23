/**
 * Wall sheet layout, per face and per profile.
 *
 * Horizontal cladding is cut into courses (rows) of course height; vertical
 * long-run cladding is cut into columns of cover width. Openings split a run
 * into pieces.
 *
 * Sheet assignment and offcut reuse now go through the shared offcut plan
 * engine (src/utils/offcutPlan/engine.ts). Wall pieces join the same pool as
 * roof faces and flat stock. The pool separates material, gauge and profile,
 * so a wall offcut only serves a matching wall face.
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
import { planOffcuts, type OffcutNeedInput } from './offcutPlan/engine';
import { getCachedOffcutConfig } from './offcutPlan/settings';

const EPS = 0.01;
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
  const profileMeta = new Map<string, WallProfile>();
  const faceLayouts: WallFaceLayout[] = [];
  const offcutCfg = getCachedOffcutConfig();

  interface PlacedMeta {
    raw: RawPiece;
    needId: string;
    clothWidthMm: number;
    profile: WallProfile;
    faceIndex: number;
    pieceIndex: number;
  }
  const needs: OffcutNeedInput[] = [];
  const placedOrder: PlacedMeta[] = [];
  const faceCount = Math.max(1, (facets || []).length);
  const faceSheetOrders = new Map<string, Map<number, number>>();
  const faceSheetCounts = new Map<string, number>();
  const faceOffcutLm = new Map<string, number>();
  const faceReusedLm = new Map<string, number>();
  const faceNetLm = new Map<string, number>();

  (facets || []).forEach((facet, faceIndex) => {
    const profile = profileById ? profileById(facet) : resolveWallProfileForFacet(facet);
    profileMeta.set(profile.id, profile);
    const grossAreaM2 = +(facet.lengthM * facet.heightM).toFixed(3);
    faceSheetOrders.set(facet.id, new Map());
    faceSheetCounts.set(facet.id, 0);
    faceOffcutLm.set(facet.id, 0);
    faceReusedLm.set(facet.id, 0);
    faceNetLm.set(facet.id, 0);

    const rawPieces = buildFacePieces(facet, profile, facet.id);
    const choices = stockChoices(profile);
    const maxStock = choices[choices.length - 1];
    const clothWidthMm = Math.max(
      50,
      Math.round(
        profile.direction !== 'vertical' ? profile.courseHeightMm : profile.coverWidthMm
      )
    );
    let pieceIndex = 0;

    rawPieces.forEach((raw) => {
      splitToStock(raw, maxStock).forEach((piece) => {
        const lengthMm = Math.ceil(piece.lengthM * 1000);
        const needId = `wall-${faceIndex}-${pieceIndex++}`;
        const poly = {
          u0: 0,
          u1: clothWidthMm,
          bot: [
            { u: 0, v: 0 },
            { u: clothWidthMm, v: 0 }
          ],
          top: [
            { u: 0, v: lengthMm },
            { u: clothWidthMm, v: lengthMm }
          ],
          ribL: false,
          ribR: false
        };
        needs.push({
          id: needId,
          faceId: facet.id,
          faceCode: facet.code,
          faceName: facet.name || facet.code,
          faceColor: '#0d9488',
          faceSequence: faceIndex / faceCount,
          colIndex: pieceIndex,
          polygon: poly,
          drawing: poly,
          direction: 'LTR',
          poolKey: `wall|${profile.id}|${clothWidthMm}`,
          groupKey: profile.id
        });
        placedOrder.push({
          raw: piece,
          needId,
          clothWidthMm,
          profile,
          faceIndex,
          pieceIndex
        });
      });
    });
  });

  // One engine, one pool rule. Each cloth width is a separate sheet width, so
  // the engine runs per cloth width with the profile stock lengths. Every
  // wall face of that profile shares the same pool.
  const groups = new Map<string, { widthMm: number; profileId: string; needs: OffcutNeedInput[] }>();
  needs.forEach((n) => {
    const widthMm = Math.round(n.polygon.u1 - n.polygon.u0);
    const key = `${n.poolKey}|${widthMm}`;
    let g = groups.get(key);
    if (!g) {
      g = { widthMm, profileId: '', needs: [] };
      groups.set(key, g);
    }
    g.needs.push(n);
  });
  const allPieces: Array<ReturnType<typeof planOffcuts>['pieces'][number]> = [];
  const allSheets: Array<ReturnType<typeof planOffcuts>['sheets'][number]> = [];
  let sheetOffset = 0;
  groups.forEach((g) => {
    const meta = placedOrder.find((m) => m.needId === g.needs[0].id);
    const profile = meta?.profile;
    const stock = profile ? stockChoices(profile) : [4800];
    const sub = planOffcuts(g.needs, {
      coverWidthMm: g.widthMm,
      maxLengthMm: stock[stock.length - 1],
      sheetOrderMode: 'practical',
      config: {
        ...offcutCfg,
        kerfMm: profile?.kerfMm ?? 0,
        minKeepLengthMm: profile?.minKeepLengthMm ?? offcutCfg.minKeepLengthMm ?? offcutCfg.minKeepMm,
        minKeepWidthMm: profile?.minKeepWidthMm ?? offcutCfg.minKeepWidthMm ?? offcutCfg.minKeepMm
      },
      symmetric: profile?.turn180Allowed === true,
      stockLengthsMm: stock
    });
    sub.pieces.forEach((p) => allPieces.push(p));
    sub.sheets.forEach((s) => {
      allSheets.push({
        ...s,
        id: `w-${sheetOffset + s.sheetNumber}`,
        sheetNumber: sheetOffset + s.sheetNumber
      });
    });
    // Re-key pieces so parent ids point at the renumbered sheets.
    const base = sheetOffset;
    sub.pieces.forEach((p) => {
      const oldId = p.parentSheetId;
      const oldNum = p.parentSheetNumber;
      const mappedId = `w-${base + oldNum}`;
      p.parentSheetId = mappedId;
      p.parentSheetNumber = base + oldNum;
      p.originParentId = `w-${base + Number(oldId.replace(/\D+/g, ''))}`;
    });
    sub.sheets.forEach((s) => {
      const mapped = allSheets.find((x) => x.sheetNumber === base + s.sheetNumber);
      if (mapped) {
        mapped.pieces = s.pieces;
        mapped.offcuts = s.offcuts;
      }
    });
    sheetOffset += sub.sheets.length;
  });

  const placedById = new Map(allPieces.map((p) => [p.need.id, p]));
  const sheetById = new Map(allSheets.map((s) => [s.id, s]));

  // Group pieces by face for the output.
  const byFace = new Map<string, RawPiece[]>();
  placedOrder.forEach((meta) => {
    const list = byFace.get(meta.raw.faceId) || [];
    list.push(meta.raw);
    byFace.set(meta.raw.faceId, list);
  });

  (facets || []).forEach((facet, faceIndex) => {
    const profile = profileById ? profileById(facet) : resolveWallProfileForFacet(facet);
    const metaForFace = placedOrder.filter((m) => m.raw.faceId === facet.id);
    const grossAreaM2 = +(facet.lengthM * facet.heightM).toFixed(3);
    const facePieces: WallLayoutPiece[] = [];
    const sheetOrderMap = faceSheetOrders.get(facet.id)!;
    let faceSheetCount = faceSheetCounts.get(facet.id)!;
    let faceNetLm = 0;
    let faceOffcutLm = 0;
    let faceReusedLm = 0;

    metaForFace.forEach((meta) => {
      const placed = placedById.get(meta.needId);
      if (!placed) return;
      const raw = meta.raw;
      const sheet = sheetById.get(placed.parentSheetId);
      const lengthM = raw.lengthM;
      faceNetLm += lengthM;
      if (placed.fromOffcut) {
        faceReusedLm += lengthM;
        faceOffcutLm += Math.max(0, (sheet ? sheet.orderedAreaMm2 / Math.max(1, sheet.widthMm) : 0) - placed.lengthMm) / 1000;
      } else {
        // Open a stock sheet for this piece: shortest profile stock that fits.
        const choices = stockChoices(profile);
        const lenMm = Math.ceil(lengthM * 1000);
        const stock = choices.find((s) => s >= lenMm) || choices[choices.length - 1];
        faceSheetCount += 1;
        sheetOrderMap.set(stock, (sheetOrderMap.get(stock) || 0) + 1);
        faceOffcutLm += Math.max(0, stock - lenMm) / 1000;
      }
      const sourceNeedPiece = allPieces.find((p) => p.originParentId === placed.originParentId);
      const sourceFace = sourceNeedPiece?.need.faceCode || facet.code;
      facePieces.push({
        id: `wl-${facet.id}-${facePieces.length + 1}`,
        faceId: facet.id,
        faceCode: facet.code,
        profileId: profile.id,
        courseIndex: raw.courseIndex,
        bandStartM: raw.bandStartM,
        bandEndM: raw.bandEndM,
        runStartM: raw.runStartM,
        runEndM: raw.runEndM,
        lengthM,
        stockLengthMm: placed.fromOffcut ? Math.round(placed.lengthMm) : Math.ceil(lengthM * 1000),
        isOffcut: placed.fromOffcut,
        offcutFromFaceCode: placed.fromOffcut ? sourceFace : undefined,
        sourceSheetNumber: placed.parentSheetNumber,
        sourceSheetColor: sheet?.color
      });
    });

    const faceOrder: WallSheetOrderLine[] = Array.from(sheetOrderMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([lengthMm, count]) => ({ lengthMm, count }));
    const netLm = +faceNetLm.toFixed(3);
    const orderedLm = +faceOrder.reduce((s, l) => s + (l.lengthMm / 1000) * l.count, 0).toFixed(3);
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
  profileMeta.forEach((profile, profileId) => {
    const facesForProfile = faceLayouts.filter((f) => f.profileId === profileId);
    const sheetOrderMap = new Map<number, number>();
    facesForProfile.forEach((f) =>
      f.sheetOrder.forEach((l) => sheetOrderMap.set(l.lengthMm, (sheetOrderMap.get(l.lengthMm) || 0) + l.count))
    );
    const sheetOrder: WallSheetOrderLine[] = Array.from(sheetOrderMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([lengthMm, count]) => ({ lengthMm, count }));
    const orderedLm = +facesForProfile.reduce((s, f) => s + f.orderedLm, 0).toFixed(3);
    const netLm = +facesForProfile.reduce((s, f) => s + f.netLm, 0).toFixed(3);
    profileSummaries.push({
      profileId,
      profileName: profile?.name || profileId,
      faceCodes: facesForProfile.map((f) => f.faceCode),
      sheetOrder,
      sheetCount: facesForProfile.reduce((s, f) => s + f.sheetCount, 0),
      orderedLm,
      netLm,
      offcutLm: +facesForProfile.reduce((s, f) => s + f.offcutLm, 0).toFixed(3),
      reusedOffcutLm: +facesForProfile.reduce((s, f) => s + f.reusedOffcutLm, 0).toFixed(3),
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
