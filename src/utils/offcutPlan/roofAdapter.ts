import { DEFAULT_ROOF_SHEET_SPEC } from '../../constants/roofSheetSpec';
/**
 * Roof adapter for the shared offcut plan engine.
 *
 * Geometry and the cut list still come from exactRoofingEngine. This adapter
 * takes each required piece from the generated layout and re-assigns where it
 * is cut from, using the shared pool. It returns a LayoutResult with the same
 * shape, plus an offcutPlan summary for the screens.
 */

import type {
  CutPiece,
  LayoutResult,
  ParentSheet,
  RoofPlane,
  SheetOrderMode,
  SheetSpec
} from '../../types/exactRoofing';
import type {
  OffcutConfig,
  OffcutHipRole,
  OffcutLayAttempt,
  OffcutPlanChainLink,
  OffcutPlanInstallStep,
  OffcutPlanSummary,
  OffcutSiteOverride
} from '../../types/offcutPlan';
import {
  OFFCUT_ENGINE_VERSION,
  buildFaceColumnPiece,
  newSheetPiece,
  pieceExtent,
  pieceMaxThickness,
  pieceMinThickness,
  planOffcuts,
  type OffcutNeedInput,
  type PiecePoly
} from './engine';
import {
  OFFCUT_FLASHING_NOTICE,
  OFFCUT_PLAN_LIMITS,
  describeLayRule,
  resolveProfileRule,
  validateLayAttempt
} from './config';
import { buildOffcutSections } from './offcutSections';
import { resolveOffcutPriority } from './settings';
import { findLongestFacePlane } from '../exactRoofingEngine';

export interface RoofOffcutAdapterOptions {
  sheetOrderMode: SheetOrderMode;
  config: OffcutConfig;
  profileKey?: string;
  materialKey?: string;
  gaugeKey?: string;
  /** Per-job site choice. It can override the default offcuts-first order. */
  siteOverride?: OffcutSiteOverride;
  /** Requested lay start, used to flag or refuse mid-face starts and back-lay. */
  layAttempt?: OffcutLayAttempt;
}

function rectPiece(lengthMm: number, widthMm: number): PiecePoly {
  return newSheetPiece(lengthMm, widthMm);
}

function pieceFromLayout(
  basePoly: RoofPlane['developedPolygon'],
  colIndex: number,
  coverWidthMm: number,
  pieceWidthMm: number,
  pieceLengthMm: number,
  overhangMm: number,
  underlapSide: 'left' | 'right',
  allowDerived = true
): PiecePoly {
  if (allowDerived && basePoly && basePoly.length >= 3 && pieceWidthMm > 1) {
    const derived = buildFaceColumnPiece(
      basePoly.map((p) => ({ x: p.x, y: p.y })),
      colIndex,
      coverWidthMm,
      pieceWidthMm,
      overhangMm,
      underlapSide
    );
    const ext = pieceExtent(derived);
    // Use the true clipped shape only when it agrees with the cut list length.
    if (Math.abs(ext - pieceLengthMm) <= Math.max(60, pieceLengthMm * 0.06)) {
      return derived;
    }
  }
  return rectPiece(pieceLengthMm, pieceWidthMm);
}

export function hasOffcutEngineGeometry(base: LayoutResult, planes: RoofPlane[]): boolean {
  if (!base.pieces || base.pieces.length === 0) return false;
  const ids = new Set((base.effectivePlanes && base.effectivePlanes.length > 0 ? base.effectivePlanes : planes).map((p) => p.id));
  return base.pieces.every((pc) => ids.has(pc.targetPlaneId));
}

export function buildRoofOffcutLayout(
  base: LayoutResult,
  planes: RoofPlane[],
  sheetSpec: SheetSpec,
  options: RoofOffcutAdapterOptions
): LayoutResult {
  const coverWidthMm = Math.round((sheetSpec.coverWidth || DEFAULT_ROOF_SHEET_SPEC.coverWidth) * 1000);
  const maxLengthMm = Math.round((sheetSpec.maxLength || DEFAULT_ROOF_SHEET_SPEC.maxLength) * 1000);
  const effectivePlanes =
    base.effectivePlanes && base.effectivePlanes.length > 0 ? base.effectivePlanes : planes;
  const planeById = new Map<string, RoofPlane>();
  effectivePlanes.forEach((p) => planeById.set(p.id, p));
  const sectionByPlane = new Map(base.sections.map((s) => [s.planeId, s]));
  const profileKey = options.profileKey || 'corrugate_762';
  const rule = resolveProfileRule(options.config, profileKey);
  const layRule = rule.layRule === 'hidden_fixing' ? 'hidden_fixing' : 'long_run';
  const backLayAllowed = layRule === 'hidden_fixing' ? false : rule.backLayAllowed !== false;
  const layRuleReason = describeLayRule(layRule, profileKey, backLayAllowed);
  const layCheck = validateLayAttempt(layRule, options.layAttempt, profileKey, backLayAllowed);
  const layWarnings = layCheck.warning ? [layCheck.warning] : [];
  // The offcut pool uses the profile values on top of the company defaults.
  const effectiveConfig: OffcutConfig = {
    ...options.config,
    kerfMm: rule.kerfMm ?? options.config.kerfMm,
    minKeepLengthMm: rule.minKeepLengthMm ?? options.config.minKeepLengthMm ?? options.config.minKeepMm,
    minKeepWidthMm: rule.minKeepWidthMm ?? options.config.minKeepWidthMm ?? options.config.minKeepMm
  };
  const overhangMm = effectiveConfig.overhangMm;
  const stockLengthsMm = rule.stockLengthsMm || [];
  const symmetric = rule.symmetric === true;

  const needs: OffcutNeedInput[] = [];
  const templateByNeed = new Map<string, CutPiece>();
  const planeOrder = new Map<string, number>();
  effectivePlanes.forEach((p, i) => planeOrder.set(p.id, i));

  const piecesByPlane = new Map<string, CutPiece[]>();
  base.pieces.forEach((pc) => {
    const list = piecesByPlane.get(pc.targetPlaneId) || [];
    list.push(pc);
    piecesByPlane.set(pc.targetPlaneId, list);
  });

  // Lay direction shown on screen: columns flow from the entry hip to the exit
  // hip. Entry corner comes from the install sequence that the layout already
  // uses, so the plan walks faces the same way a roofer lays them.
  const pointDist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.hypot(b.x - a.x, b.y - a.y);
  const entryAtU0ByPlane = new Map<string, boolean>();
  const coverWidthM = sheetSpec.coverWidth || DEFAULT_ROOF_SHEET_SPEC.coverWidth;
  effectivePlanes.forEach((p) => {
    const p0 = p.planPolygon?.[0];
    const p1 = p.planPolygon?.[1];
    const sec = sectionByPlane.get(p.id);
    let entryAtU0 = true;
    if (sec?.entryCorner && p0 && p1) {
      entryAtU0 = pointDist(sec.entryCorner, p0) <= pointDist(sec.entryCorner, p1);
    }
    entryAtU0ByPlane.set(p.id, entryAtU0);
    void coverWidthM;
  });

  const layDirectionByPlane = new Map<string, 'LTR' | 'RTL'>();
  const midUByPlane = new Map<string, number>();
  const entryAtU0Final = new Map<string, boolean>();
  effectivePlanes.forEach((p) => {
    const entryAtU0 = entryAtU0ByPlane.get(p.id) ?? true;
    entryAtU0Final.set(p.id, entryAtU0);
    // Lay direction comes from the face layout, not from the opposite-hip chain roles.
    layDirectionByPlane.set(p.id, sectionByPlane.get(p.id)?.layDirection ?? 'LTR');
    const xs = (p.developedPolygon || []).map((q) => q.x);
    if (xs.length > 0) {
      midUByPlane.set(p.id, (Math.min(...xs) + Math.max(...xs)) / 2);
    }
  });

  base.pieces.forEach((pc, idx) => {
    const plane = planeById.get(pc.targetPlaneId);
    if (!plane) return;
    const colIndex = pc.colIndex && pc.colIndex > 0 ? Math.floor(pc.colIndex) : idx + 1;
    const pieceWidthMm = Math.max(1, Math.round((pc.width || sheetSpec.coverWidth || DEFAULT_ROOF_SHEET_SPEC.coverWidth) * 1000));
    const pieceLengthMm = Math.max(1, Math.round((pc.length || 0) * 1000));
    const underlapSide = plane.underlapSide === 'right' ? 'right' : 'left';
    const direction = underlapSide === 'right' ? 'RTL' : 'LTR';
    const poly = pieceFromLayout(
      plane.developedPolygon,
      colIndex,
      coverWidthMm,
      pieceWidthMm,
      pieceLengthMm,
      overhangMm,
      underlapSide,
      !pc.splitFromRun
    );
    const needId = `${plane.code || plane.id}-${colIndex}-${idx}`;
    const section = sectionByPlane.get(plane.id);
    const faceName = section?.name || plane.name || plane.code || plane.id;
    const faceCode = section?.code || plane.code || plane.id;
    // Hip side: a tapered piece on the entry half is the entry hip; on the exit
    // half it is the exit hip. A square piece is face body.
    const taper = pieceMaxThickness(poly) - pieceMinThickness(poly);
    const isRake = taper > 60;
    const xs = (plane.developedPolygon || []).map((q) => q.x);
    const uMinFace = xs.length > 0 ? Math.min(...xs) : 0;
    const uMidPiece = uMinFace + (colIndex - 0.5) * coverWidthM;
    const midU = midUByPlane.get(plane.id) ?? uMidPiece;
    const entryAtU0 = entryAtU0Final.get(plane.id) ?? true;
    const onEntryHalf = entryAtU0 ? uMidPiece <= midU : uMidPiece > midU;
    const hipRole: OffcutHipRole = !isRake ? 'body' : onEntryHalf ? 'entry' : 'exit';
    // Material, gauge and profile must match. Direction and lap edge are checked
    // by the rib edges in the polygon fit (and by the turn rule for symmetric sheets).
    const poolKey = [
      options.materialKey || 'default-material',
      options.gaugeKey || 'default-gauge',
      profileKey
    ].join('|');
    needs.push({
      id: needId,
      faceId: plane.id,
      faceCode,
      faceName,
      faceColor: section?.color || plane.color || '#2563eb',
      faceSequence: section?.sequenceIndex ?? planeOrder.get(plane.id) ?? 0,
      colIndex,
      polygon: poly,
      drawing: poly,
      direction: layDirectionByPlane.get(plane.id) ?? direction,
      poolKey,
      groupKey: `${plane.levelId || 'level'}|${Math.round((plane.slopeLength || 0) * 1000)}`,
      hipRole,
      template: undefined
    });
    templateByNeed.set(needId, pc);
  });

  // Install order across the roof: face sequence first, then columns in the shown
  // lay direction. This replaces the old longest-piece-first work order.
  const faceOrder: string[] = [];
  const faceSeq = new Map<string, number>();
  needs.forEach((n) => {
    if (!faceSeq.has(n.faceId)) {
      faceOrder.push(n.faceId);
      faceSeq.set(n.faceId, n.faceSequence);
    }
  });
  faceOrder.sort((a, b) => (faceSeq.get(a) ?? 0) - (faceSeq.get(b) ?? 0));
  let installCounter = 0;
  faceOrder.forEach((fid) => {
    const dir = layDirectionByPlane.get(fid) ?? 'LTR';
    const list = needs
      .filter((n) => n.faceId === fid)
      .sort((a, b) =>
        dir === 'LTR' ? a.colIndex - b.colIndex : b.colIndex - a.colIndex || a.id.localeCompare(b.id)
      );
    list.forEach((n) => {
      n.installOrder = installCounter++;
    });
  });

  const priorityInfo = resolveOffcutPriority(effectiveConfig, options.siteOverride);
  const baseOptions = {
    coverWidthMm,
    maxLengthMm,
    config: effectiveConfig,
    profileKey: options.profileKey,
    materialKey: options.materialKey,
    stockLengthsMm,
    symmetric,
    practicalStepMm: 10
  };
  // Build a small set of deterministic length strategies from the cut list
  // (formed per level/slope, one formed length for the job, and exact lengths).
  // Keep the plan with the fewest sheets first, then the least bought length,
  // then the fewest distinct sheet lengths (simplest site cuts).
  const flattened = needs.map((n) => ({ ...n, groupKey: 'roof' }));
  const strategies: Array<{ needs: OffcutNeedInput[]; mode: SheetOrderMode }> = [
    { needs, mode: 'practical' },
    { needs: flattened, mode: 'practical' }
  ];
  if (options.sheetOrderMode === 'optimized') {
    strategies.push({ needs: flattened, mode: 'optimized' });
  } else {
    strategies.push({ needs: flattened, mode: 'optimized' });
  }
  const seen = new Set<string>();
  let result: ReturnType<typeof planOffcuts> | null = null;
  let bestScore: [number, number, number] | null = null;
  for (const strat of strategies) {
    const mode = strat.mode;
    const groupSig = strat.needs === needs ? 'grouped' : 'flat';
    const key = `${mode}|${groupSig}`;
    if (seen.has(key)) continue;
    seen.add(key);
    let candidate: ReturnType<typeof planOffcuts>;
    try {
      candidate = planOffcuts(strat.needs, { ...baseOptions, sheetOrderMode: mode });
    } catch {
      continue;
    }
    const distinctLengths = new Set(candidate.sheets.map((s) => s.lengthMm)).size;
    const score: [number, number, number] = [
      candidate.sheets.length,
      candidate.totalOrderedMm,
      distinctLengths
    ];
    const better =
      !bestScore ||
      score[0] < bestScore[0] ||
      (score[0] === bestScore[0] && score[1] < bestScore[1] - 0.5) ||
      (score[0] === bestScore[0] &&
        Math.abs(score[1] - bestScore[1]) <= 0.5 &&
        score[2] < bestScore[2]);
    if (better && candidate.balance.ok) {
      result = candidate;
      bestScore = score;
    }
  }
  if (!result) {
    result = planOffcuts(needs, { ...baseOptions, sheetOrderMode: options.sheetOrderMode });
  }

  // ---- project to LayoutResult ----
  const parents: ParentSheet[] = [];
  const cutPieces: CutPiece[] = [];
  const placedByParent = new Map<string, typeof result.pieces>();
  result.pieces.forEach((p) => {
    const list = placedByParent.get(p.parentSheetId) || [];
    list.push(p);
    placedByParent.set(p.parentSheetId, list);
  });

  for (const sh of result.sheets) {
    const placedList = placedByParent.get(sh.id) || [];
    const parentPieces: CutPiece[] = placedList.map((p) => {
      const template = templateByNeed.get(p.need.id);
      const plane = planeById.get(p.need.faceId);
      const orientation: CutPiece['orientation'] = p.rotated ? 'flipped180' : 'normal';
      const cp: CutPiece = {
        id: `pc-${p.need.id}`,
        parentSheetId: sh.id,
        length: +(p.lengthMm / 1000).toFixed(3),
        width: +(p.widthMm / 1000).toFixed(3),
        cutFrom: +(p.cutFromMm / 1000).toFixed(3),
        orientation,
        targetPlaneId: p.need.faceId,
        placement: {
          origin: { x: +(p.cutFromMm / 1000).toFixed(3), y: 0 },
          rotation: p.rotated ? 180 : 0,
          flipped: p.rotated
        },
        underlapSide: plane?.underlapSide || 'left',
        facetName: p.need.faceName,
        colIndex: p.need.colIndex,
        minV: template?.minV,
        maxV: template?.maxV,
        splitFromAssetId: template?.splitFromAssetId,
        note: p.note
      };
      cutPieces.push(cp);
      return cp;
    });
    const remainingArea = Math.max(0, sh.orderedAreaMm2 - sh.usedAreaMm2);
    parents.push({
      id: sh.id,
      sheetNumber: sh.sheetNumber,
      length: +(sh.lengthMm / 1000).toFixed(3),
      color: sh.color,
      pieces: parentPieces,
      remaining: +(remainingArea / Math.max(1, sh.widthMm) / 1000).toFixed(3),
      utilization: sh.orderedAreaMm2 > 0 ? +(sh.usedAreaMm2 / sh.orderedAreaMm2).toFixed(4) : 0
    });
  }
  parents.sort((a, b) => a.sheetNumber - b.sheetNumber);

  const pieceCountByPlane = new Map<string, number>();
  const reusedByPlane = new Map<string, number>();
  cutPieces.forEach((pc) => {
    pieceCountByPlane.set(pc.targetPlaneId, (pieceCountByPlane.get(pc.targetPlaneId) || 0) + 1);
    if (pc.orientation === 'flipped180') {
      reusedByPlane.set(pc.targetPlaneId, (reusedByPlane.get(pc.targetPlaneId) || 0) + 1);
    }
  });
  // Pieces placed from a kept offcut without a rotation are still reuse.
  const reusedIds = new Set(result.pieces.filter((p) => p.fromOffcut).map((p) => p.need.id));
  const reusedCountByPlane = new Map<string, number>();
  result.pieces.forEach((p) => {
    if (reusedIds.has(p.need.id)) {
      reusedCountByPlane.set(p.need.faceId, (reusedCountByPlane.get(p.need.faceId) || 0) + 1);
    }
  });
  const keptByPlane = new Map<string, number>();
  result.offcuts.forEach((o) => {
    if (o.outcome !== 'scrap') {
      keptByPlane.set(o.faceCode, (keptByPlane.get(o.faceCode) || 0) + 1);
    }
  });

  // Hip chain: the exit-hip offcut carries to the entry (opposite) hip of the
  // NEXT face in install order, face to face. Only forward consecutive links
  // are chain links. Wrap-around reuse on the last face stays as same-day reuse.
  const codeByFace = new Map(base.sections.map((s) => [s.planeId, s.code]));
  const nameByFace = new Map(base.sections.map((s) => [s.planeId, s.name]));
  const seqByFace = new Map(base.sections.map((s) => [s.planeId, s.sequenceIndex ?? 0]));
  const chainMap = new Map<string, OffcutPlanChainLink>();
  for (const p of result.pieces) {
    if (!p.fromOffcut || !p.chainLabel || !p.sourceFaceId || !p.sourceHipRole || !p.need.hipRole) continue;
    if (
      p.sourceHipRole !== 'exit' ||
      p.need.hipRole !== 'entry' ||
      p.sourceFaceId === p.need.faceId
    ) {
      continue;
    }
    const srcSeq = seqByFace.get(p.sourceFaceId);
    const tgtSeq = seqByFace.get(p.need.faceId);
    if (srcSeq === undefined || tgtSeq === undefined || tgtSeq !== srcSeq + 1) {
      // Same-day wrap reuse (last face to first, or first to last) is not a chain link.
      continue;
    }
    const srcCode = p.sourceFaceCode || codeByFace.get(p.sourceFaceId) || p.sourceFaceId;
    const tgtCode = p.need.faceCode;
    const label = p.chainLabel;
    const key = `${p.sourceFaceId}|${p.need.faceId}|${p.sourceHipRole}|${p.need.hipRole}`;
    let link = chainMap.get(key);
    if (!link) {
      link = {
        sourceFaceId: p.sourceFaceId,
        sourceFaceCode: srcCode,
        sourceFaceName: nameByFace.get(p.sourceFaceId) || srcCode,
        targetFaceId: p.need.faceId,
        targetFaceCode: tgtCode,
        targetFaceName: p.need.faceName,
        sourceHipRole: p.sourceHipRole as 'entry' | 'exit',
        targetHipRole: p.need.hipRole as 'entry' | 'exit',
        pieceCount: 0,
        reusedCount: 0,
        pieces: [],
        label
      };
      chainMap.set(key, link);
    }
    link.pieceCount += 1;
    link.reusedCount += 1;
    link.pieces.push({
      sourceColumn: p.sourceColIndex ?? 0,
      sourceHipRole: p.sourceHipRole,
      targetColumn: p.need.colIndex,
      targetHipRole: p.need.hipRole,
      sourceSheetNumber: p.parentSheetNumber,
      targetSheetNumber: p.parentSheetNumber,
      lengthMm: p.lengthMm,
      rotated: p.rotated,
      label
    });
  }
  const chainLinks = [...chainMap.values()].sort(
    (a, b) =>
      (seqByFace.get(a.sourceFaceId) ?? 0) - (seqByFace.get(b.sourceFaceId) ?? 0) ||
      (seqByFace.get(a.targetFaceId) ?? 0) - (seqByFace.get(b.targetFaceId) ?? 0) ||
      a.sourceFaceCode.localeCompare(b.sourceFaceCode)
  );

  const sections = base.sections.map((s) => {
    const outLink = chainLinks.find(
      (l) => l.sourceFaceId === s.planeId && l.sourceHipRole === 'exit' && l.targetHipRole === 'entry'
    );
    const inLink = chainLinks.find(
      (l) => l.targetFaceId === s.planeId && l.targetHipRole === 'entry' && l.sourceHipRole === 'exit'
    );
    const pairingNote =
      outLink && inLink
        ? `Starts on its first hip (${inLink.sourceFaceCode} offcuts) · exit hip offcuts → ${outLink.targetFaceCode} opposite hip`
        : outLink
        ? `Hip offcuts carry to ${outLink.targetFaceCode} opposite hip`
        : inLink
        ? `Installs ${inLink.sourceFaceCode} offcuts on its first hip`
        : s.pairingNote;
    return {
      ...s,
      sheetCount: pieceCountByPlane.get(s.planeId) ?? s.sheetCount,
      offcutsReused: reusedCountByPlane.get(s.planeId) ?? 0,
      offcutsProduced: keptByPlane.get(s.code) ?? s.offcutsProduced ?? 0,
      pairingNote
    };
  });

  const totalOrderedMetres = +(result.totalOrderedMm / 1000).toFixed(3);
  const totalOrderedArea = +result.sheets
    .reduce((sum, sh) => sum + (sh.lengthMm * sh.widthMm) / 1_000_000, 0)
    .toFixed(3);
  const roofArea = +(result.roofAreaMm2 / 1_000_000).toFixed(3);
  // True waste is scrap plus kerf only. Kept offcuts, including spares held
  // for later, are not waste. Spares are reported separately.
  const wasteAreaM2 = +((result.balance.scrapAreaMm2 + result.balance.kerfAreaMm2) / 1_000_000).toFixed(3);
  const scrapAreaM2 = +(result.balance.scrapAreaMm2 / 1_000_000).toFixed(3);
  const wastePercent =
    totalOrderedArea > 0 ? +((wasteAreaM2 / totalOrderedArea) * 100).toFixed(1) : 0;
  const spareOffcuts = result.offcuts.filter((o) => o.keepDecision === 'spare');
  const keptSpareLm = +(spareOffcuts.reduce((sum, o) => sum + o.lengthMm, 0) / 1000).toFixed(3);
  const keptSpareAreaM2 = +(spareOffcuts.reduce((sum, o) => sum + o.areaMm2, 0) / 1_000_000).toFixed(3);
  const savedMetres = +(result.pieces.reduce((sum, p) => {
    // One sheet per piece when no offcut reuse is allowed.
    const own = Math.ceil(pieceExtent(p.need.polygon) / 10) * 10;
    return sum + own;
  }, 0) / 1000 - totalOrderedMetres).toFixed(3);
  const savedSafe = Math.max(0, savedMetres);
  const oldRate =
    base.savedMetres > 0 && base.dollarValueSavedNZD > 0
      ? base.dollarValueSavedNZD / base.savedMetres
      : 21.5;
  const totalOffcutsReused = result.reusedPieceCount;

  const placementMap = effectivePlanes.map((plane) => {
    const list = result.pieces
      .filter((p) => p.need.faceId === plane.id)
      .map((p) => {
        const sh = result.sheets.find((s) => s.id === p.parentSheetId);
        return {
          pieceId: `pc-${p.need.id}`,
          parentId: p.parentSheetId,
          parentSheetNumber: p.parentSheetNumber,
          length: +(p.lengthMm / 1000).toFixed(3),
          isOffcut: p.fromOffcut,
          orientation: (p.rotated ? 'flipped180' : 'normal') as CutPiece['orientation'],
          note: p.note,
          color: sh?.color || '#2563eb'
        };
      });
    return {
      planeId: plane.id,
      planeName: plane.name,
      pieces: list
    };
  });

  const orderedSections = [...base.sections].sort(
    (a, b) => (a.sequenceIndex ?? 0) - (b.sequenceIndex ?? 0)
  );
  const defaultStart = findLongestFacePlane(effectivePlanes);
  const actualStartId = orderedSections[0]?.planeId;
  const startOverridden = Boolean(defaultStart && actualStartId && defaultStart.id !== actualStartId);
  const suppliedReason = options.siteOverride?.reason?.trim();
  const siteOverrideRequested = Boolean(
    options.siteOverride &&
      (options.siteOverride.priority === 'site_first' ||
        options.siteOverride.startFaceId ||
        options.siteOverride.accessSide ||
        options.siteOverride.weather ||
        options.siteOverride.wind)
  );
  const startReason = startOverridden
    ? suppliedReason || `Start face ${orderedSections[0]?.code || ''} chosen for site conditions.`
    : undefined;
  const overrideReason =
    priorityInfo.reason ||
    (siteOverrideRequested || startOverridden
      ? suppliedReason || 'Site conditions override the default offcuts-first order.'
      : undefined);
  const installSequence: OffcutPlanInstallStep[] = orderedSections.map((s, idx) => {
    const entryAtU0 = entryAtU0Final.get(s.planeId) ?? true;
    const layDirection = s.layDirection ?? (entryAtU0 ? 'LTR' : 'RTL');
    const dirLabel = layDirection === 'LTR' ? 'L→R' : 'R→L';
    const entryLink = chainLinks.find(
      (l) => l.targetFaceId === s.planeId && l.targetHipRole === 'entry' && l.sourceHipRole === 'exit'
    );
    const exitLink = chainLinks.find(
      (l) => l.sourceFaceId === s.planeId && l.sourceHipRole === 'exit' && l.targetHipRole === 'entry'
    );
    const layNote =
      layRule === 'hidden_fixing'
        ? `Start at the first sheet on one end. Lay one direction ${dirLabel} across the face. The first sheet sets the line for the whole face.`
        : `Back-lay from a full sheet part way along is allowed. Lay one direction ${dirLabel} across the face.`;
    const note =
      idx === 0
        ? `Start face. ${layNote}${
            exitLink ? ` Exit hip offcuts → ${exitLink.targetFaceCode} opposite hip.` : ''
          }`
        : `${layNote}${
            entryLink ? ` ${entryLink.sourceFaceCode} offcuts go to the opposite hip.` : ''
          }${
            exitLink ? ` Exit hip offcuts → ${exitLink.targetFaceCode} opposite hip.` : ''
          }`;
    return {
      sequence: idx + 1,
      faceId: s.planeId,
      faceCode: s.code,
      faceName: s.name,
      color: s.color,
      layDirection,
      startSide: layDirection === 'LTR' ? 'left' : 'right',
      layRule,
      startAtFirstSheet: layRule === 'hidden_fixing',
      backLayAllowed,
      pieceCount: pieceCountByPlane.get(s.planeId) ?? s.sheetCount,
      entryHipFrom: entryLink?.sourceFaceCode,
      exitHipTo: exitLink?.targetFaceCode,
      note
    };
  });

  const offcutPlan: OffcutPlanSummary = {
    mode: 'engine',
    engineVersion: OFFCUT_ENGINE_VERSION,
    sheetOrderMode: options.sheetOrderMode,
    priority: priorityInfo.priority,
    overrideReason,
    startReason,
    profileKey,
    layRule,
    layRuleReason,
    layWarnings,
    sheetsUsed: result.sheets.length,
    sheetsWithoutReuse: base.parents.length,
    sheetsSaved: base.parents.length - result.sheets.length,
    wastePercent,
    wasteAreaM2,
    roofAreaM2: roofArea,
    orderedAreaM2: totalOrderedArea,
    reusedPieceCount: result.reusedPieceCount,
    keptOffcutCount: result.keptOffcutCount,
    keptForNextFaceCount: result.keptForNextFaceCount,
    keptForSameDayCount: result.keptForSameDayCount,
    keptSpareCount: result.keptSpareCount,
    keptSpareLm,
    keptSpareAreaM2,
    scrapCount: result.scrapCount,
    scrapAreaM2,
    sheets: result.sheets,
    offcuts: result.offcuts,
    balance: result.balance,
    sheetColorByFace: result.sheets.reduce((acc, sh) => {
      sh.pieces.forEach((pc) => {
        if (pc.faceId) acc[pc.faceId] = sh.color;
      });
      return acc;
    }, {} as Record<string, string>),
    flashingNotice: OFFCUT_FLASHING_NOTICE,
    limits: [...OFFCUT_PLAN_LIMITS, ...layWarnings, ...result.warnings],
    installSequence,
    chainLinks,
    offcutSections: [],
    startFaceCode: orderedSections[0]?.code
  };
  offcutPlan.offcutSections = buildOffcutSections(offcutPlan, {
    planes: effectivePlanes,
    coverWidthMm
  });

  const merged: LayoutResult = {
    ...base,
    sheetOrderMode: options.sheetOrderMode,
    parents,
    pieces: cutPieces,
    sections,
    wastePercent,
    keptSpareCount: result.keptSpareCount,
    keptSpareLm,
    keptSpareAreaM2,
    totalOrderedArea,
    totalRoofArea: roofArea,
    totalOrderedMetres,
    totalOffcutsReused,
    savedMetres: savedSafe,
    dollarValueSavedNZD: +(savedSafe * oldRate).toFixed(2),
    placementMap,
    offcutPlan
  };
  return merged;
}

/** A fallback layout carries a plain marker so the screens can show it. */
export function markOffcutFallback(base: LayoutResult, reason: string): LayoutResult {
  const summary: OffcutPlanSummary = {
    mode: 'fallback',
    fallbackReason: reason,
    engineVersion: OFFCUT_ENGINE_VERSION,
    sheetOrderMode: base.sheetOrderMode || 'practical',
    sheetsUsed: base.parents.length,
    sheetsWithoutReuse: base.parents.length,
    sheetsSaved: 0,
    wastePercent: base.wastePercent,
    roofAreaM2: base.totalRoofArea,
    orderedAreaM2: base.totalOrderedArea,
    reusedPieceCount: base.totalOffcutsReused,
    keptOffcutCount: 0,
    scrapCount: 0,
    sheets: [],
    offcuts: [],
    balance: {
      orderedAreaMm2: 0,
      usedAreaMm2: 0,
      keptAreaMm2: 0,
      scrapAreaMm2: 0,
      kerfAreaMm2: 0,
      ok: true,
      driftMm2: 0
    },
    sheetColorByFace: {},
    flashingNotice: OFFCUT_FLASHING_NOTICE,
    limits: [...OFFCUT_PLAN_LIMITS],
    installSequence: [],
    chainLinks: [],
    offcutSections: []
  };
  return { ...base, offcutPlan: summary };
}
