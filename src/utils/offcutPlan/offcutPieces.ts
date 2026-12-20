/**
 * Plain rows for the real offcut pieces in an offcut plan.
 *
 * Every row comes from the engine output only. A reused row is the cut piece
 * that was placed on a face from a kept offcut on its source sheet. A spare row
 * is a kept offcut that was never used on this roof. Scrap is not an offcut
 * piece and is not listed here.
 */

import type {
  OffcutHipRole,
  OffcutPlanPointMm,
  OffcutPlanPieceDrawing,
  OffcutPlanSummary
} from '../../types/offcutPlan';

export interface OffcutPieceView {
  /** Offcut record id (offcut-12). */
  id: string;
  outcome: 'reused' | 'spare';
  reused: boolean;
  keptSpare: boolean;
  sourceSheetId: string;
  sourceSheetNumber: number;
  sourceSheetColor: string;
  sourceFaceId?: string;
  sourceFaceCode: string;
  sourceRow?: number;
  sourceHipRole?: OffcutHipRole;
  destinationFaceId?: string;
  destinationFaceCode?: string;
  destinationRow?: number;
  destinationHipRole?: OffcutHipRole;
  /** Size of the piece as used (reused) or kept (spare), in mm. */
  lengthMm: number;
  widthMm: number;
  /** True shape from the nesting output, in sheet-local mm. */
  polygonMm: OffcutPlanPointMm[];
  rotated: boolean;
  chainLabel?: string;
  targetPieceId?: string;
  /** Plain line: "5462 x 760 mm from Sheet 3 -> Face 1D row 2". */
  label: string;
  /** Where it was cut, and whether it was turned or kept spare. */
  detail: string;
}

function roundMm(n: number): number {
  return Math.round(n);
}

export function buildOffcutPieceViews(plan: OffcutPlanSummary | null | undefined): OffcutPieceView[] {
  if (!plan || plan.mode !== 'engine') return [];
  const sheetColor = new Map<number, string>();
  const drawingByPieceId = new Map<string, OffcutPlanPieceDrawing>();
  const drawingByOffcutId = new Map<string, OffcutPlanPieceDrawing>();
  for (const sheet of plan.sheets || []) {
    sheetColor.set(sheet.sheetNumber, sheet.color);
    for (const piece of sheet.pieces || []) {
      drawingByPieceId.set(piece.pieceId, piece);
      if (piece.sourceOffcutId) drawingByOffcutId.set(piece.sourceOffcutId, piece);
    }
  }

  const seqByFace = new Map<string, number>();
  (plan.installSequence || []).forEach((step, index) => {
    seqByFace.set(step.faceId, step.sequence || index + 1);
  });
  const seqOf = (faceId?: string) =>
    faceId && seqByFace.has(faceId) ? seqByFace.get(faceId)! : Number.MAX_SAFE_INTEGER;

  const views: OffcutPieceView[] = [];
  for (const o of plan.offcuts || []) {
    if (o.outcome !== 'reused' && o.outcome !== 'kept') continue;
    const color = sheetColor.get(o.sourceSheetNumber) || '#2563eb';
    const sourceCode = o.faceCode || o.usedOnFaceCode || o.id;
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
      const destFaceId = o.usedOnFaceId || drawing?.faceId;
      const destFaceCode = o.usedOnFaceCode || drawing?.faceCode || '?';
      const destRow = o.usedOnRow ?? o.usedOnColIndex ?? drawing?.colIndex;
      const lengthMm = drawing?.lengthMm ?? o.usedOnLengthMm ?? o.lengthMm;
      const widthMm = drawing?.widthMm ?? o.usedOnWidthMm ?? o.widthMm;
      const polygonMm =
        drawing?.polygonMm && drawing.polygonMm.length >= 3 ? drawing.polygonMm : o.polygonMm;
      const sourceRow = o.sourceColIndex;
      const rotated = drawing?.rotated ?? false;
      const rowText = destRow ? ` row ${destRow}` : '';
      views.push({
        id: o.id,
        outcome: 'reused',
        reused: true,
        keptSpare: false,
        sourceSheetId: o.sourceSheetId,
        sourceSheetNumber: o.sourceSheetNumber,
        sourceSheetColor: color,
        sourceFaceId: o.sourceFaceId,
        sourceFaceCode: sourceCode,
        sourceRow,
        sourceHipRole: o.sourceHipRole,
        destinationFaceId: destFaceId,
        destinationFaceCode: destFaceCode,
        destinationRow: destRow,
        destinationHipRole: o.usedOnHipRole,
        lengthMm,
        widthMm,
        polygonMm,
        rotated,
        chainLabel: o.chainLabel || drawing?.chainLabel,
        targetPieceId: o.usedOnPieceId || drawing?.pieceId,
        label: `${roundMm(lengthMm)} x ${roundMm(widthMm)} mm from Sheet ${o.sourceSheetNumber} -> Face ${destFaceCode}${rowText}`,
        detail: `Cut on Face ${sourceCode}${sourceRow ? ` row ${sourceRow}` : ''}${
          rotated ? ' · turned 180°' : ''
        } · reused on this roof`
      });
    } else {
      views.push({
        id: o.id,
        outcome: 'spare',
        reused: false,
        keptSpare: true,
        sourceSheetId: o.sourceSheetId,
        sourceSheetNumber: o.sourceSheetNumber,
        sourceSheetColor: color,
        sourceFaceId: o.sourceFaceId,
        sourceFaceCode: sourceCode,
        sourceRow: o.sourceColIndex,
        sourceHipRole: o.sourceHipRole,
        lengthMm: o.lengthMm,
        widthMm: o.widthMm,
        polygonMm: o.polygonMm,
        rotated: false,
        label: `${roundMm(o.lengthMm)} x ${roundMm(o.widthMm)} mm from Sheet ${o.sourceSheetNumber} · kept spare`,
        detail: `Cut on Face ${sourceCode}${o.sourceColIndex ? ` row ${o.sourceColIndex}` : ''} · not used on this roof`
      });
    }
  }

  // Reused pieces in roof install order (target face, then row). Spares follow
  // in source face order so the list stays in one plain walk.
  const orderOf = (v: OffcutPieceView): number => {
    if (v.reused) {
      return seqOf(v.destinationFaceId) * 1_000_000 + (v.destinationRow ?? 0) * 1000;
    }
    return 900_000_000 + seqOf(v.sourceFaceId) * 1_000_000 + (v.sourceRow ?? 0) * 1000;
  };
  const idNum = (id: string) => Number(id.replace(/[^0-9]/g, '')) || 0;
  views.sort(
    (a, b) =>
      orderOf(a) - orderOf(b) ||
      a.sourceSheetNumber - b.sourceSheetNumber ||
      idNum(a.id) - idNum(b.id)
  );
  return views;
}

/** Pieces reused on a face, and pieces cut on a face (reused elsewhere or spare). */
export function offcutPiecesForFace(
  views: OffcutPieceView[],
  faceId: string | null | undefined
): { used: OffcutPieceView[]; produced: OffcutPieceView[] } {
  if (!faceId) return { used: [], produced: [] };
  return {
    used: views.filter((v) => v.reused && v.destinationFaceId === faceId),
    produced: views.filter((v) => v.sourceFaceId === faceId)
  };
}

