/**
 * Wall cladding take-off and priced quote rows.
 *
 * One engine feeds the elevation screen, the 3D wall and the order pack, so
 * sheet counts, lengths, flashings, battens, cavity and fixings always agree.
 */

import type { SpreadsheetRow, SpreadsheetSection } from '../types/crm';
import type { WallFacet, WallPlan } from '../types/exactRoofing';
import type {
  WallFlashingLm,
  WallProfileTakeoffSummary,
  WallTakeoffResult,
  WallFaceTakeoff
} from '../types/wallTakeoff';
import type { WallProfile } from '../types/wallProfiles';
import {
  analyzeWallPlanTopology,
  computeWallFacetMetrics,
  getWallCladdingMeta,
  getWallFacetKind
} from './wallCladdingEngine';
import { resolveWallProfileForFacet } from './wallProfileLibrary';
import { computeWallSheetLayout } from './wallSheetLayout';

const UNDERLAY_NET_COVER_M2 = 65;
const FIXINGS_PER_BOX = 500;
const BATTEN_FIXINGS_PER_LM = 6;

function emptyFlashings(): WallFlashingLm {
  return {
    baseLm: 0,
    headLm: 0,
    cornerLm: 0,
    jambLm: 0,
    openingHeadLm: 0,
    parapetCopingLm: 0,
    totalLm: 0
  };
}

function addFlashings(a: WallFlashingLm, b: WallFlashingLm): WallFlashingLm {
  const out: WallFlashingLm = {
    baseLm: +(a.baseLm + b.baseLm).toFixed(3),
    headLm: +(a.headLm + b.headLm).toFixed(3),
    cornerLm: +(a.cornerLm + b.cornerLm).toFixed(3),
    jambLm: +(a.jambLm + b.jambLm).toFixed(3),
    openingHeadLm: +(a.openingHeadLm + b.openingHeadLm).toFixed(3),
    parapetCopingLm: +(a.parapetCopingLm + b.parapetCopingLm).toFixed(3),
    totalLm: 0
  };
  out.totalLm = +(
    out.baseLm +
    out.headLm +
    out.cornerLm +
    out.jambLm +
    out.openingHeadLm +
    out.parapetCopingLm
  ).toFixed(3);
  return out;
}

/** Flashing runs for one wall face, in lineal metres. */
export function computeWallFaceFlashings(facet: WallFacet): WallFlashingLm {
  if (facet.claddingType === 'none') return emptyFlashings();
  const L = Math.max(0, facet.lengthM);
  const H = Math.max(0, facet.heightM);
  const openings = facet.openings || [];

  // Base flashing stops at door and garage thresholds.
  const thresholds = openings.filter((o) => o.sillHeightM <= 0.035);
  const thresholdWidth = thresholds.reduce((s, o) => s + Math.max(0, o.widthM), 0);
  const baseLm = Math.max(0, L - thresholdWidth);

  // Each face supplies half a corner at each end; two faces make one corner.
  const cornerLm = H;

  const jambLm = openings.reduce((s, o) => s + Math.max(0, o.heightM) * 2, 0);
  const openingHeadLm = openings.reduce((s, o) => s + Math.max(0, o.widthM), 0);
  const parapetCopingLm =
    facet.kind === 'parapet' && facet.hasCopingFlashing !== false ? L : 0;

  const out: WallFlashingLm = {
    baseLm: +baseLm.toFixed(3),
    headLm: +L.toFixed(3),
    cornerLm: +cornerLm.toFixed(3),
    jambLm: +jambLm.toFixed(3),
    openingHeadLm: +openingHeadLm.toFixed(3),
    parapetCopingLm: +parapetCopingLm.toFixed(3),
    totalLm: 0
  };
  out.totalLm = +(
    out.baseLm +
    out.headLm +
    out.cornerLm +
    out.jambLm +
    out.openingHeadLm +
    out.parapetCopingLm
  ).toFixed(3);
  return out;
}

/** Batten runs for one face, in lineal metres. */
export function computeWallFaceBattens(facet: WallFacet, profile: WallProfile): number {
  const L = Math.max(0, facet.lengthM);
  const H = Math.max(0, facet.heightM);
  const spacing = Math.max(0.15, profile.battenCentresMm / 1000);
  if (L < 0.05 || H < 0.05) return 0;
  if (profile.direction !== 'vertical') {
    const runs = Math.floor(L / spacing) + 1;
    return +(runs * H).toFixed(3);
  }
  const rows = Math.floor(H / spacing) + 1;
  return +(rows * L).toFixed(3);
}

export function buildWallTakeoff(
  wallPlan: WallPlan | null | undefined,
  profileById?: (facet: WallFacet) => WallProfile
): WallTakeoffResult {
  const facets = wallPlan?.facets || [];
  const resolve =
    profileById || ((f: WallFacet) => resolveWallProfileForFacet(f));
  const layout = computeWallSheetLayout(facets, resolve);
  const topology = analyzeWallPlanTopology(facets);

  const faces: WallFaceTakeoff[] = [];
  facets.forEach((facet) => {
    const profile = resolve(facet);
    const metrics = computeWallFacetMetrics(facet);
    const faceLayout = layout.faces.find((f) => f.faceId === facet.id);
    const flashings = computeWallFaceFlashings(facet);
    const battensLm = computeWallFaceBattens(facet, profile);
    const netArea = metrics.netCladdingAreaM2;
    faces.push({
      faceId: facet.id,
      faceCode: facet.code,
      name: facet.name || `Wall ${facet.code}`,
      kind: getWallFacetKind(facet),
      claddingType: facet.claddingType,
      profileId: profile.id,
      profileName: profile.name,
      lengthM: facet.lengthM,
      heightM: facet.heightM,
      bottomZ: facet.bottomZ,
      topZ: facet.topZ,
      grossAreaM2: metrics.grossAreaM2,
      openingsAreaM2: metrics.openingsAreaM2,
      netAreaM2: netArea,
      sheetCount: faceLayout?.sheetCount || 0,
      orderedLm: faceLayout?.orderedLm || 0,
      sheetOrder: faceLayout?.sheetOrder || [],
      offcutLm: faceLayout?.offcutLm || 0,
      reusedOffcutLm: faceLayout?.reusedOffcutLm || 0,
      wastePercent: faceLayout?.wastePercent || 0,
      flashings,
      battensLm,
      cavityM2: +netArea.toFixed(3),
      underlayM2: profile.underlay ? +netArea.toFixed(3) : 0,
      fixingsCount: Math.ceil(netArea * Math.max(0, profile.fixingsPerM2)),
      battenFixingsCount: Math.ceil(battensLm * BATTEN_FIXINGS_PER_LM)
    });
  });

  const profileSummaries: WallProfileTakeoffSummary[] = layout.profileSummaries.map((sum) => {
    const profile = resolve(
      facets.find((f) => f.profileId === sum.profileId) ||
        facets.find((f) => resolve(f).id === sum.profileId) ||
        facets[0]
    ) as WallProfile;
    const faceRows = faces.filter((f) => f.profileId === sum.profileId);
    const flashings = faceRows.reduce((acc, f) => addFlashings(acc, f.flashings), emptyFlashings());
    const battensLm = +faceRows.reduce((s, f) => s + f.battensLm, 0).toFixed(3);
    const cavityM2 = +faceRows.reduce((s, f) => s + f.cavityM2, 0).toFixed(3);
    const underlayM2 = +faceRows.reduce((s, f) => s + f.underlayM2, 0).toFixed(3);
    const fixingsCount = faceRows.reduce((s, f) => s + f.fixingsCount, 0);
    const battenFixingsCount = faceRows.reduce((s, f) => s + f.battenFixingsCount, 0);
    const orderedAreaM2 = +(
      sum.sheetOrder.reduce((s, line) => s + (line.lengthMm / 1000) * line.count, 0) *
      (profile.coverWidthMm / 1000)
    ).toFixed(3);

    return {
      profileId: sum.profileId,
      profileName: profile?.name || sum.profileName,
      supplier: profile?.supplier || '',
      category: profile?.category || 'other',
      finish: profile?.finish || 'paint',
      colourName: profile?.colourName || '',
      faceCodes: sum.faceCodes,
      netAreaM2: sum.netAreaM2,
      sheetCount: sum.sheetCount,
      orderedLm: sum.orderedLm,
      orderedAreaM2,
      sheetOrder: sum.sheetOrder,
      offcutLm: sum.offcutLm,
      reusedOffcutLm: sum.reusedOffcutLm,
      wastePercent: sum.wastePercent,
      flashings,
      battensLm,
      cavityM2,
      underlayM2,
      underlayRolls: underlayM2 > 0 ? Math.max(1, Math.ceil(underlayM2 / UNDERLAY_NET_COVER_M2)) : 0,
      fixingsCount,
      battenFixingsCount,
      fixingsBoxes:
        fixingsCount + battenFixingsCount > 0
          ? Math.max(1, Math.ceil((fixingsCount + battenFixingsCount) / FIXINGS_PER_BOX))
          : 0,
      pricePerLm: profile?.pricePerLm || 0,
      flashingRatePerLm: profile?.flashingRatePerLm || 0,
      battenRatePerLm: profile?.battenRatePerLm || 0,
      cavityRatePerM2: profile?.cavityRatePerM2 || 0
    };
  });

  const totalsFlashings = faces.reduce(
    (acc, f) => addFlashings(acc, f.flashings),
    emptyFlashings()
  );
  const netAreaM2 = +faces.reduce((s, f) => s + f.netAreaM2, 0).toFixed(3);
  const orderedLm = +faces.reduce((s, f) => s + f.orderedLm, 0).toFixed(3);
  const offcutLm = +faces.reduce((s, f) => s + f.offcutLm, 0).toFixed(3);
  const reusedOffcutLm = +faces.reduce((s, f) => s + f.reusedOffcutLm, 0).toFixed(3);

  return {
    faces,
    profileSummaries,
    layout,
    totals: {
      faces: faces.length,
      grossAreaM2: +faces.reduce((s, f) => s + f.grossAreaM2, 0).toFixed(3),
      openingsAreaM2: +faces.reduce((s, f) => s + f.openingsAreaM2, 0).toFixed(3),
      netAreaM2,
      sheetCount: faces.reduce((s, f) => s + f.sheetCount, 0),
      orderedLm,
      offcutLm,
      reusedOffcutLm,
      wastePercent:
        orderedLm > 0 ? +(((orderedLm - netAreaM2) / orderedLm) * 100).toFixed(2) : 0,
      flashings: totalsFlashings,
      battensLm: +faces.reduce((s, f) => s + f.battensLm, 0).toFixed(3),
      cavityM2: +faces.reduce((s, f) => s + f.cavityM2, 0).toFixed(3),
      underlayM2: +faces.reduce((s, f) => s + f.underlayM2, 0).toFixed(3),
      underlayRolls: (() => {
        const m2 = faces.reduce((s, f) => s + f.underlayM2, 0);
        return m2 > 0 ? Math.max(1, Math.ceil(m2 / UNDERLAY_NET_COVER_M2)) : 0;
      })(),
      fixingsCount: faces.reduce((s, f) => s + f.fixingsCount, 0),
      battenFixingsCount: faces.reduce((s, f) => s + f.battenFixingsCount, 0),
      fixingsBoxes: (() => {
        const n = faces.reduce((s, f) => s + f.fixingsCount + f.battenFixingsCount, 0);
        return n > 0 ? Math.max(1, Math.ceil(n / FIXINGS_PER_BOX)) : 0;
      })()
    }
  };
}

/**
 * Priced wall quote rows, through the same spreadsheet section and row shape
 * the roof BOM uses. Prices come from the wall profile library.
 */
export function buildWallQuoteRows(params: {
  takeoff: WallTakeoffResult;
  sectionId: string;
  markupPercent?: number;
}): SpreadsheetRow[] {
  const { takeoff, sectionId, markupPercent = 18 } = params;
  const mult = 1 + markupPercent / 100;
  const rows: SpreadsheetRow[] = [];
  const seen = new Set<string>();
  const push = (row: SpreadsheetRow) => {
    let id = row.id;
    let suffix = 2;
    while (seen.has(id)) id = `${row.id}-${suffix++}`;
    seen.add(id);
    rows.push({ ...row, id, sectionId });
  };
  const round2 = (n: number) => +n.toFixed(2);

  takeoff.profileSummaries.forEach((sum, idx) => {
    const slug = sum.profileName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    if (sum.orderedLm > 0) {
      const unitCost = round2(sum.pricePerLm);
      push({
        id: `wall-clad-${slug}-${idx}`,
        sectionId,
        itemCode: `WALL-${sum.profileId.toUpperCase()}`,
        description: `${sum.profileName} · ${sum.finish.replace('_', ' ')} · ${sum.colourName} · ${sum.sheetCount} sheets [faces ${sum.faceCodes.join(', ')}]`,
        category: 'Wall Cladding',
        quantity: sum.orderedLm,
        unit: 'lm',
        wastagePercent: 0,
        unitCostNZD: unitCost,
        markupPercent,
        unitSellNZD: round2(unitCost * mult),
        totalNZD: round2(sum.orderedLm * unitCost * mult),
        supplier: sum.supplier,
        notes: sum.sheetOrder
          .map((s) => `${s.count} × ${s.lengthMm} mm`)
          .join(', ') +
          ` · ${sum.wastePercent.toFixed(1)}% waste · ${sum.offcutLm.toFixed(1)} m off-cuts (${sum.reusedOffcutLm.toFixed(1)} m reused)`
      });
    }
    if (sum.flashings.totalLm > 0 && sum.flashingRatePerLm > 0) {
      const unitCost = round2(sum.flashingRatePerLm);
      push({
        id: `wall-flash-${slug}-${idx}`,
        sectionId,
        itemCode: 'WALL-FLASH-SET',
        description: `Wall flashings · ${sum.profileName} · base, head, corner, jamb${sum.flashings.parapetCopingLm > 0 ? ', parapet coping' : ''}`,
        category: 'Flashings',
        quantity: sum.flashings.totalLm,
        unit: 'lm',
        wastagePercent: 0,
        unitCostNZD: unitCost,
        markupPercent,
        unitSellNZD: round2(unitCost * mult),
        totalNZD: round2(sum.flashings.totalLm * unitCost * mult),
        supplier: sum.supplier,
        notes: `Base ${sum.flashings.baseLm.toFixed(1)} m · head ${sum.flashings.headLm.toFixed(1)} m · corner ${sum.flashings.cornerLm.toFixed(1)} m · jamb ${sum.flashings.jambLm.toFixed(1)} m · opening head ${sum.flashings.openingHeadLm.toFixed(1)} m`
      });
    }
    if (sum.battensLm > 0 && sum.battenRatePerLm > 0) {
      const unitCost = round2(sum.battenRatePerLm);
      push({
        id: `wall-batten-${slug}-${idx}`,
        sectionId,
        itemCode: 'WALL-BATTEN',
        description: `Cavity battens 45 × 20 (${sum.profileName})`,
        category: 'Wall Cladding',
        quantity: sum.battensLm,
        unit: 'lm',
        wastagePercent: 0,
        unitCostNZD: unitCost,
        markupPercent,
        unitSellNZD: round2(unitCost * mult),
        totalNZD: round2(sum.battensLm * unitCost * mult),
        supplier: sum.supplier
      });
    }
    if (sum.cavityM2 > 0 && sum.cavityRatePerM2 > 0) {
      const unitCost = round2(sum.cavityRatePerM2);
      push({
        id: `wall-cavity-${slug}-${idx}`,
        sectionId,
        itemCode: 'WALL-CAVITY',
        description: `Drained cavity + underlay to ${sum.profileName}`,
        category: 'Underlay',
        quantity: sum.cavityM2,
        unit: 'm²',
        wastagePercent: 0,
        unitCostNZD: unitCost,
        markupPercent,
        unitSellNZD: round2(unitCost * mult),
        totalNZD: round2(sum.cavityM2 * unitCost * mult),
        supplier: sum.supplier
      });
    }
    if (sum.fixingsBoxes > 0) {
      const unitCost = round2(148);
      push({
        id: `wall-fix-${slug}-${idx}`,
        sectionId,
        itemCode: 'WALL-FIX-500',
        description: `Wall cladding fixings, screws and batten fasteners (500 per box)`,
        category: 'Hardware',
        quantity: sum.fixingsBoxes,
        unit: 'boxes',
        wastagePercent: 0,
        unitCostNZD: unitCost,
        markupPercent,
        unitSellNZD: round2(unitCost * mult),
        totalNZD: round2(sum.fixingsBoxes * unitCost * mult),
        supplier: sum.supplier,
        notes: `${sum.fixingsCount} cladding + ${sum.battenFixingsCount} batten fixings`
      });
    }
  });

  return rows;
}

export function buildWallQuoteSection(takeoff: WallTakeoffResult): SpreadsheetSection {
  return {
    id: 'sec-apex-walls',
    title: `Wall Cladding (${takeoff.totals.netAreaM2.toFixed(1)} m² · ${takeoff.totals.sheetCount} sheets)`,
    colorTag: '#14b8a6',
    sectionType: 'wall_cladding',
    totalM2: takeoff.totals.netAreaM2
  };
}

export function wallCladdingLabel(facet: WallFacet): string {
  return getWallCladdingMeta(facet.claddingType).label;
}
