/**
 * Colour-coded offcut sections (blocks) from the real engine plan.
 *
 * A mother block is one face's fresh sheet run. Reused offcuts are grouped by
 * source hip (across faces), by source face run, or by mother sheet when no
 * face is known. Kept spares are grouped by source face and hip. One section
 * is one block on screen, and every block from the same mother shares that
 * mother's existing roof colour.
 *
 * Scrap is not an offcut section and is never listed here.
 */

import type { RoofPlane } from '../../types/exactRoofing';
import { clipPolygonByXRange, developedToPlanPoint } from '../exactRoofingEngine';
import type {
  OffcutKeepDecision,
  OffcutPlanPointMm,
  OffcutPlanSection,
  OffcutPlanSummary,
  OffcutSectionKind
} from '../../types/offcutPlan';

const FALLBACK_MOTHER_COLORS = [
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

const DEFAULT_COVER_WIDTH_MM = 762;

export interface BuildOffcutSectionsOptions {
  planes?: RoofPlane[];
  coverWidthMm?: number;
}

function roundMm(n: number): number {
  return Math.round(Number.isFinite(n) ? n : 0);
}

function unique<T>(list: T[]): T[] {
  return Array.from(new Set(list));
}

/** Real destination block outline, clipped from the face's developed polygon. */
export function offcutSectionPlanPolygon(
  section: OffcutPlanSection,
  plane: RoofPlane | null | undefined,
  coverWidthMm = DEFAULT_COVER_WIDTH_MM
): Array<{ x: number; y: number }> {
  if (section.planPolygon && section.planPolygon.length >= 3) return section.planPolygon;
  if (!plane || !plane.developedPolygon || plane.developedPolygon.length < 3) return [];
  if (section.rowStart == null || section.rowEnd == null) return [];
  if (!plane.planPolygon || plane.planPolygon.length < 2) return [];

  const dev = plane.developedPolygon;
  const xs = dev.map((p) => p.x);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const cw = Math.max(0.1, coverWidthMm / 1000);
  const rowA = Math.max(1, Math.min(section.rowStart, section.rowEnd));
  const rowB = Math.max(rowA, Math.max(section.rowStart, section.rowEnd));
  const x0 = Math.max(minX, minX + (rowA - 1) * cw);
  const x1 = Math.min(maxX, minX + rowB * cw);
  if (x1 <= x0 + 1e-4) return [];

  const clipped = clipPolygonByXRange(dev, x0, x1);
  if (clipped.length < 3) return [];
  const eaveP1 = plane.planPolygon[0];
  const eaveP2 = plane.planPolygon[1];
  const runDir = plane.runDirection || { x: 0, y: 1 };
  return clipped.map((pt) =>
    developedToPlanPoint(pt, eaveP1, eaveP2, plane.pitchDeg || 0, runDir)
  );
}

function attachPlanPolygons(
  sections: OffcutPlanSection[],
  options: BuildOffcutSectionsOptions
): OffcutPlanSection[] {
  const planes = options.planes;
  if (!planes || planes.length === 0) return sections;
  const planeById = new Map(planes.map((p) => [p.id, p]));
  const coverWidthMm = options.coverWidthMm || DEFAULT_COVER_WIDTH_MM;
  return sections.map((section) => {
    if (section.kind === 'mother' || section.kind === 'spare') return section;
    if (section.planPolygon && section.planPolygon.length >= 3) return section;
    const plane = section.destinationFaceId ? planeById.get(section.destinationFaceId) : undefined;
    const polygon = offcutSectionPlanPolygon(section, plane, coverWidthMm);
    return polygon.length >= 3 ? { ...section, planPolygon: polygon } : section;
  });
}

function buildDerivedSections(
  plan: OffcutPlanSummary,
  options: BuildOffcutSectionsOptions
): OffcutPlanSection[] {
  const seq = plan.installSequence || [];
  const seqByFace = new Map<string, number>();
  const faceCodeById = new Map<string, string>();
  const faceNameById = new Map<string, string>();
  const faceIdByCode = new Map<string, string>();
  const existingFaceColor = new Map<string, string>();
  const faceOrder: string[] = [];

  seq.forEach((step, index) => {
    if (!seqByFace.has(step.faceId)) faceOrder.push(step.faceId);
    seqByFace.set(step.faceId, step.sequence || index + 1);
    faceCodeById.set(step.faceId, step.faceCode);
    faceNameById.set(step.faceId, step.faceName);
    faceIdByCode.set(step.faceCode, step.faceId);
    if (step.color) existingFaceColor.set(step.faceId, step.color);
  });

  const sheetColorByNumber = new Map<number, string>();
  const drawingByPieceId = new Map<string, OffcutPlanSummary['sheets'][number]['pieces'][number]>();
  const drawingByOffcutId = new Map<string, OffcutPlanSummary['sheets'][number]['pieces'][number]>();
  const freshByFace = new Map<string, OffcutPlanSummary['sheets'][number]['pieces']>();
  for (const sheet of plan.sheets || []) {
    sheetColorByNumber.set(sheet.sheetNumber, sheet.color);
    for (const piece of sheet.pieces || []) {
      drawingByPieceId.set(piece.pieceId, piece);
      if (piece.sourceOffcutId) drawingByOffcutId.set(piece.sourceOffcutId, piece);
      if (piece.fromOffcut) continue;
      if (seqByFace.has(piece.faceId) || !seq.length) {
        const list = freshByFace.get(piece.faceId) || [];
        list.push(piece);
        freshByFace.set(piece.faceId, list);
        if (!faceCodeById.has(piece.faceId)) faceCodeById.set(piece.faceId, piece.faceCode);
        if (!faceOrder.includes(piece.faceId)) faceOrder.push(piece.faceId);
      }
    }
  }

  // Mother colours: use each face's existing roof colour. Fall back to the
  // palette only when a face has no colour or when two faces share one.
  const usedColors = new Set<string>();
  const faceMotherColor = new Map<string, string>();
  let paletteIndex = 0;
  const nextPaletteColor = () => {
    for (let i = 0; i < FALLBACK_MOTHER_COLORS.length; i++) {
      const c = FALLBACK_MOTHER_COLORS[(paletteIndex + i) % FALLBACK_MOTHER_COLORS.length];
      if (!usedColors.has(c)) {
        paletteIndex = (paletteIndex + i + 1) % FALLBACK_MOTHER_COLORS.length;
        return c;
      }
    }
    return FALLBACK_MOTHER_COLORS[paletteIndex++ % FALLBACK_MOTHER_COLORS.length];
  };
  for (const faceId of faceOrder) {
    const candidate = existingFaceColor.get(faceId);
    const color = candidate && !usedColors.has(candidate) ? candidate : nextPaletteColor();
    usedColors.add(color);
    faceMotherColor.set(faceId, color);
  }
  const colorForFace = (faceId?: string, faceCode?: string) => {
    const id = faceId || (faceCode ? faceIdByCode.get(faceCode) : undefined);
    if (id && faceMotherColor.has(id)) return faceMotherColor.get(id)!;
    const candidate = id ? existingFaceColor.get(id) : undefined;
    const color = candidate && !usedColors.has(candidate) ? candidate : nextPaletteColor();
    usedColors.add(color);
    if (id) faceMotherColor.set(id, color);
    return color;
  };
  const colorForSheet = (sheetNumber: number) =>
    sheetColorByNumber.get(sheetNumber) || FALLBACK_MOTHER_COLORS[0];

  interface Acc {
    key: string;
    kind: OffcutSectionKind;
    label: string;
    motherId: string;
    motherType: 'face' | 'sheet';
    motherCode: string;
    motherColor: string;
    sourceFaceId?: string;
    sourceFaceCode?: string;
    sourceFaceName?: string;
    sourceHipRole?: OffcutPlanSection['sourceHipRole'];
    destinationFaceId?: string;
    destinationFaceCode?: string;
    destinationHipRole?: OffcutPlanSection['destinationHipRole'];
    rows: number[];
    lengths: number[];
    widths: number[];
    sheetNumbers: number[];
    offcutIds: string[];
    reusedCount: number;
    spareCount: number;
    keepDecision?: OffcutKeepDecision;
    sparePieces: Array<{
      id: string;
      lengthMm: number;
      widthMm: number;
      heldAt?: string;
    }>;
  }

  const accs = new Map<string, Acc>();
  const getAcc = (
    key: string,
    init: Omit<
      Acc,
      | 'key'
      | 'rows'
      | 'lengths'
      | 'widths'
      | 'sheetNumbers'
      | 'offcutIds'
      | 'reusedCount'
      | 'spareCount'
      | 'sparePieces'
    >
  ): Acc => {
    let acc = accs.get(key);
    if (!acc) {
      acc = {
        ...init,
        key,
        rows: [],
        lengths: [],
        widths: [],
        sheetNumbers: [],
        offcutIds: [],
        reusedCount: 0,
        spareCount: 0,
        sparePieces: []
      };
      accs.set(key, acc);
    }
    return acc;
  };

  for (const o of plan.offcuts || []) {
    if (o.outcome !== 'reused' && o.outcome !== 'kept') continue;
    const sourceFaceId = o.sourceFaceId || faceIdByCode.get(o.faceCode);
    const sourceCode = o.faceCode || (sourceFaceId ? faceCodeById.get(sourceFaceId) : '') || '?';
    const sourceHipRole = o.sourceHipRole;
    const motherType: 'face' | 'sheet' = sourceFaceId ? 'face' : 'sheet';
    const motherId = sourceFaceId ? `face:${sourceFaceId}` : `sheet:${o.sourceSheetNumber}`;
    const motherCode = sourceFaceId ? sourceCode : `Sheet ${o.sourceSheetNumber}`;
    const motherColor = sourceFaceId
      ? colorForFace(sourceFaceId, sourceCode)
      : colorForSheet(o.sourceSheetNumber);

    if (o.outcome === 'reused') {
      const drawing =
        (o.usedOnPieceId ? drawingByPieceId.get(o.usedOnPieceId) : undefined) ||
        drawingByOffcutId.get(o.id) ||
        (plan.sheets || [])
          .flatMap((s) => s.pieces || [])
          .find(
            (pc) =>
              pc.fromOffcut &&
              pc.faceId === o.usedOnFaceId &&
              pc.colIndex === o.usedOnColIndex &&
              pc.sourceSheetNumber === o.sourceSheetNumber
          );
      const destFaceId = o.usedOnFaceId || drawing?.faceId || faceIdByCode.get(o.usedOnFaceCode || '');
      const destCode =
        o.usedOnFaceCode || drawing?.faceCode || (destFaceId ? faceCodeById.get(destFaceId) : '') || '?';
      const destRow = o.usedOnRow ?? o.usedOnColIndex ?? drawing?.colIndex;
      const destHipRole = o.usedOnHipRole ?? drawing?.hipRole;
      const lengthMm = o.usedOnLengthMm ?? drawing?.lengthMm ?? o.lengthMm;
      const widthMm = o.usedOnWidthMm ?? drawing?.widthMm ?? o.widthMm;

      const isHipSection =
        Boolean(sourceHipRole && sourceHipRole !== 'body') &&
        Boolean(destHipRole && destHipRole !== 'body') &&
        Boolean(sourceFaceId && destFaceId && sourceFaceId !== destFaceId);
      let key: string;
      let kind: OffcutSectionKind;
      let label: string;
      if (isHipSection) {
        key = `hip|${sourceFaceId}|${sourceHipRole}|${destFaceId}|${destHipRole}`;
        kind = 'hip';
        const oppositeHip =
          (sourceHipRole === 'exit' && destHipRole === 'entry') ||
          (sourceHipRole === 'entry' && destHipRole === 'exit');
        const sourcePart = sourceHipRole === 'entry' ? 'first-hip' : 'hip';
        label =
          oppositeHip
            ? `${sourceCode} ${sourcePart} offcuts → ${destCode}`
            : `${sourceCode} ${sourcePart} offcuts → ${destCode} (${destHipRole} hip)`;
      } else if (sourceFaceId && destFaceId) {
        key = `face_run|${sourceFaceId}|${destFaceId}|${destHipRole || 'body'}`;
        kind = 'face_run';
        label = `${sourceCode} face-run offcuts → ${destCode}`;
      } else {
        key = `sheet|${o.sourceSheetNumber}|${destFaceId || '?'}`;
        kind = 'sheet';
        label = `Sheet ${o.sourceSheetNumber} offcuts → ${destCode}`;
      }
      const acc = getAcc(key, {
        kind,
        label,
        motherId,
        motherType,
        motherCode,
        motherColor,
        sourceFaceId,
        sourceFaceCode: sourceCode,
        sourceFaceName: sourceFaceId ? faceNameById.get(sourceFaceId) : undefined,
        sourceHipRole,
        destinationFaceId: destFaceId,
        destinationFaceCode: destCode,
        destinationHipRole: destHipRole
      });
      acc.reusedCount += 1;
      if (!acc.keepDecision && o.keepDecision) acc.keepDecision = o.keepDecision;
      acc.offcutIds.push(o.id);
      acc.sheetNumbers.push(o.sourceSheetNumber);
      if (destRow && destRow >= 1) acc.rows.push(destRow);
      acc.lengths.push(lengthMm);
      acc.widths.push(widthMm);
    } else {
      const key = `spare|${sourceFaceId || `sheet:${o.sourceSheetNumber}`}|${sourceHipRole || 'body'}`;
      const acc = getAcc(key, {
        kind: 'spare',
        label: `${motherCode} kept spares`,
        motherId,
        motherType,
        motherCode,
        motherColor,
        sourceFaceId,
        sourceFaceCode: sourceCode,
        sourceFaceName: sourceFaceId ? faceNameById.get(sourceFaceId) : undefined,
        sourceHipRole
      });
      acc.spareCount += 1;
      acc.keepDecision = 'spare';
      acc.offcutIds.push(o.id);
      acc.sheetNumbers.push(o.sourceSheetNumber);
      acc.lengths.push(o.lengthMm);
      acc.widths.push(o.widthMm);
      acc.sparePieces.push({
        id: o.id,
        lengthMm: o.lengthMm,
        widthMm: o.widthMm,
        heldAt: o.heldAt
      });
    }
  }

  const offcutSections: OffcutPlanSection[] = [];
  for (const acc of accs.values()) {
    const rows = unique(acc.rows).sort((a, b) => a - b);
    const sheetNumbers = unique(acc.sheetNumbers).sort((a, b) => a - b);
    const pieceCount = acc.reusedCount + acc.spareCount;
    offcutSections.push({
      id: acc.key,
      kind: acc.kind,
      label: acc.label,
      motherId: acc.motherId,
      motherType: acc.motherType,
      motherCode: acc.motherCode,
      motherColor: acc.motherColor,
      sourceFaceId: acc.sourceFaceId,
      sourceFaceCode: acc.sourceFaceCode,
      sourceFaceName: acc.sourceFaceName,
      sourceHipRole: acc.sourceHipRole,
      sourceSheetNumbers: sheetNumbers,
      destinationFaceId: acc.destinationFaceId,
      destinationFaceCode: acc.destinationFaceCode,
      destinationHipRole: acc.destinationHipRole,
      rowStart: rows.length ? rows[0] : undefined,
      rowEnd: rows.length ? rows[rows.length - 1] : undefined,
      pieceCount,
      reusedCount: acc.reusedCount,
      spareCount: acc.spareCount,
      maxLengthMm: acc.lengths.length ? Math.max(...acc.lengths) : 0,
      minLengthMm: acc.lengths.length ? Math.min(...acc.lengths) : undefined,
      maxWidthMm: acc.widths.length ? Math.max(...acc.widths) : undefined,
      totalLengthMm: acc.lengths.reduce((sum, n) => sum + n, 0),
      offcutIds: acc.offcutIds,
      keepDecision: acc.keepDecision,
      sparePieces: acc.sparePieces.length ? acc.sparePieces : undefined
    });
  }

  // Mother blocks: fresh sheet runs on each face, in roof install order.
  const motherSections: OffcutPlanSection[] = [];
  for (const faceId of faceOrder) {
    const fresh = freshByFace.get(faceId) || [];
    if (fresh.length === 0) continue;
    const code = faceCodeById.get(faceId) || faceId;
    const rows = fresh
      .map((pc) => pc.colIndex)
      .filter((n): n is number => typeof n === 'number' && n >= 1)
      .sort((a, b) => a - b);
    const lengths = fresh.map((pc) => pc.lengthMm);
    motherSections.push({
      id: `mother:${faceId}`,
      kind: 'mother',
      label: `${code} mother block`,
      motherId: `face:${faceId}`,
      motherType: 'face',
      motherCode: code,
      motherColor: colorForFace(faceId, code),
      sourceFaceId: faceId,
      sourceFaceCode: code,
      sourceFaceName: faceNameById.get(faceId),
      destinationFaceId: faceId,
      destinationFaceCode: code,
      sourceSheetNumbers: unique(fresh.map((pc) => pc.sourceSheetNumber)).sort((a, b) => a - b),
      rowStart: rows.length ? rows[0] : undefined,
      rowEnd: rows.length ? rows[rows.length - 1] : undefined,
      pieceCount: fresh.length,
      reusedCount: 0,
      spareCount: 0,
      maxLengthMm: lengths.length ? Math.max(...lengths) : 0,
      minLengthMm: lengths.length ? Math.min(...lengths) : undefined,
      maxWidthMm: fresh.length ? Math.max(...fresh.map((pc) => pc.widthMm)) : undefined,
      totalLengthMm: lengths.reduce((sum, n) => sum + n, 0),
      offcutIds: []
    });
  }

  const seqOf = (faceId?: string) =>
    faceId && seqByFace.has(faceId) ? seqByFace.get(faceId)! : Number.MAX_SAFE_INTEGER;
  const orderOf = (s: OffcutPlanSection) => {
    if (s.kind === 'spare') {
      return 900_000_000 + seqOf(s.sourceFaceId) * 1_000_000 + (s.rowStart || 0) * 100;
    }
    const faceOrderKey = seqOf(s.destinationFaceId) * 1_000_000;
    if (s.kind === 'mother') return faceOrderKey;
    const kindOrder = s.kind === 'hip' ? 1 : s.kind === 'face_run' ? 2 : 3;
    return faceOrderKey + 10_000 + (s.rowStart || 0) * 10 + kindOrder;
  };
  return [...motherSections, ...offcutSections].sort(
    (a, b) => orderOf(a) - orderOf(b) || a.id.localeCompare(b.id)
  );
}

export function buildOffcutSections(
  plan: OffcutPlanSummary | null | undefined,
  options: BuildOffcutSectionsOptions = {}
): OffcutPlanSection[] {
  if (!plan || plan.mode !== 'engine') return [];
  if (plan.offcutSections && plan.offcutSections.length > 0) {
    return attachPlanPolygons(plan.offcutSections, options);
  }
  return attachPlanPolygons(buildDerivedSections(plan, options), options);
}

/** Sections used on a face, sections cut on a face, and that face's mother block. */
export function offcutSectionsForFace(
  sections: OffcutPlanSection[],
  faceId: string | null | undefined
): { mother?: OffcutPlanSection; used: OffcutPlanSection[]; produced: OffcutPlanSection[] } {
  if (!faceId) return { used: [], produced: [] };
  return {
    mother: sections.find((s) => s.kind === 'mother' && s.sourceFaceId === faceId),
    used: sections.filter(
      (s) => s.kind !== 'mother' && s.kind !== 'spare' && s.destinationFaceId === faceId
    ),
    produced: sections.filter((s) => s.kind !== 'mother' && s.sourceFaceId === faceId)
  };
}

export function offcutSectionSizeText(section: OffcutPlanSection): string {
  const pieces = `${section.pieceCount} ${section.pieceCount === 1 ? 'piece' : 'pieces'}`;
  if (section.kind === 'mother') {
    return `${section.pieceCount} new ${section.pieceCount === 1 ? 'sheet' : 'sheets'} · longest ${roundMm(
      section.maxLengthMm
    )} mm`;
  }
  if (section.kind === 'spare') {
    const sizes = (section.sparePieces || []).map(
      (p) => `${roundMm(p.lengthMm)} × ${roundMm(p.widthMm)} mm`
    );
    if (sizes.length > 0) return `${pieces} · ${sizes.join(', ')}`;
    const length = roundMm(section.maxLengthMm);
    const width = roundMm(section.maxWidthMm || 0);
    return `${pieces} · ${width > 0 ? `${length} × ${width} mm` : `${length} mm`}`;
  }
  return `${pieces} · ${roundMm(section.maxLengthMm)} mm`;
}

export function offcutSectionRowsText(section: OffcutPlanSection): string {
  if (section.rowStart == null) return '';
  const code = section.destinationFaceCode || '?';
  if (section.rowEnd != null && section.rowEnd > section.rowStart) {
    return `Face ${code} rows ${section.rowStart}–${section.rowEnd}`;
  }
  return `Face ${code} row ${section.rowStart}`;
}

export function offcutSectionDetailText(section: OffcutPlanSection): string {
  if (section.kind === 'mother') {
    return `Fresh sheets on Face ${section.destinationFaceCode || '?'} · sets the mother colour`;
  }
  if (section.kind === 'spare') {
    const hip =
      section.sourceHipRole === 'entry'
        ? 'first hip'
        : section.sourceHipRole === 'exit'
        ? 'exit hip'
        : 'face body';
    const held = section.sparePieces?.[0]?.heldAt || `Face ${section.sourceFaceCode || '?'} (${hip})`;
    return `Held on ${held} · kept as spare · not used on this roof`;
  }
  const rows = offcutSectionRowsText(section);
  const cutHip =
    section.sourceHipRole === 'entry'
      ? 'first hip'
      : section.sourceHipRole === 'exit'
      ? 'exit hip'
      : 'face run';
  const keepText =
    section.keepDecision === 'next_face'
      ? ' · kept for next face'
      : section.keepDecision === 'same_day'
      ? ' · kept for same-day reuse'
      : '';
  return `${rows} · cut on Face ${section.sourceFaceCode || '?'} (${cutHip})${keepText}`;
}

/** Small block polygon in mm-like coordinates for a section card preview. */
export function offcutSectionBlockPoints(
  section: OffcutPlanSection
): OffcutPlanPointMm[] {
  if (section.planPolygon && section.planPolygon.length >= 3) {
    const xs = section.planPolygon.map((p) => p.x);
    const ys = section.planPolygon.map((p) => p.y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    return section.planPolygon.map((p) => ({ u: p.x - minX, v: p.y - minY }));
  }
  const width = Math.max(1, section.maxWidthMm || DEFAULT_COVER_WIDTH_MM);
  const length = Math.max(1, section.maxLengthMm || 1);
  return [
    { u: 0, v: 0 },
    { u: length, v: 0 },
    { u: length, v: width },
    { u: 0, v: width }
  ];
}

export type { OffcutSectionKind };
