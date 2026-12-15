import { PDFDocument, PDFPage, StandardFonts, rgb } from 'pdf-lib';
import type { Project } from '../types/crm';
import type {
  CutPiece,
  LayoutResult,
  OrderPack,
  ParentSheet,
  RoofFlashingAssignment,
  RoofPlane,
  RoofBomSummary
} from '../types/exactRoofing';
import type { LongRunFlashingItem, RoofFacet, LongRunSheetItem } from '../types/longrun';
import type { BusinessDocumentBrand } from '../lib/businessDetails';
import {
  drawPdfBrandFooter,
  embedPdfBrandLogo,
  type EmbeddedPdfLogo
} from './pdfBranding';

type PdfFont = Awaited<ReturnType<PDFDocument['embedFont']>>;
type PdfColor = ReturnType<typeof rgb>;
type Pt = { x: number; y: number };

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 36;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const HEADER_TOP = PAGE_H - 30;
const HEADER_H = 58;
const CONTENT_TOP = HEADER_TOP - HEADER_H - 16;
const BOTTOM_LIMIT = 54;

const INK = rgb(0.04, 0.07, 0.11);
const BODY = rgb(0.09, 0.12, 0.16);
const MUTED = rgb(0.34, 0.39, 0.45);
const WHITE = rgb(1, 1, 1);
const LIGHT_BLUE = rgb(0.68, 0.82, 0.96);
const RULE = rgb(0.76, 0.8, 0.84);
const ZEBRA = rgb(0.96, 0.97, 0.98);
const BOX_FILL = rgb(0.965, 0.973, 0.982);
const WARN_FILL = rgb(0.99, 0.965, 0.9);
const WARN_BORDER = rgb(0.72, 0.48, 0.1);

const PALETTE = ['#2563eb', '#16a34a', '#d97706', '#dc2626', '#7c3aed', '#0891b2', '#be185d', '#4d7c0f'];

export interface CrewJobPackPdfParams {
  project: Project;
  bom?: RoofBomSummary | null;
  orderPack?: OrderPack | null;
  longRunFacets?: RoofFacet[] | null;
  longRunFlashings?: LongRunFlashingItem[] | null;
  generatedBy?: string;
  /** Business details and logo printed in the pack header and footer. */
  brand?: BusinessDocumentBrand | null;
}

interface PlanPolygon {
  id: string;
  code: string;
  name: string;
  color: string;
  pitchDeg: number;
  areaM2: number;
  eaveWidthM: number;
  slopeLengthM: number;
  orderedSheetLengthM?: number;
  sheetCount: number;
  points: Pt[];
}

interface ExactPieceRow {
  sheet: string;
  cutMm: number;
  parentMm: number;
  type: string;
  orientation: string;
  note: string;
}

interface LongRunSheetRow {
  sheetNumber: string;
  orderLengthMm: number;
  cutLengthMm: number;
  topCut: string;
  bottomCut: string;
  offcut: string;
  notes: string;
}

interface PlaneLayout {
  id: string;
  code: string;
  name: string;
  color: string;
  pitchDeg: number;
  eaveWidthM: number;
  slopeLengthM: number;
  orderedSheetLengthM?: number;
  areaM2: number;
  sheetCount: number;
  notes: string;
  exactPieces: ExactPieceRow[];
  longRunSheets: LongRunSheetRow[];
}

interface ParentCutRow {
  sheetNumber: string;
  orderedMm: number;
  utilization: number;
  pieces: {
    plane: string;
    cutMm: number;
    type: string;
    orientation: string;
    note: string;
  }[];
}

interface PackSheetRow {
  code: string;
  description: string;
  qty: number;
  lengthMm: number;
  totalLm: number;
  faces: string;
  cutDetails: string;
  notes: string;
}

interface BomGroupRow {
  lengthMm: number;
  count: number;
  totalLm: number;
  targetCodes: string;
  cutDetails: string;
}

interface LongRunCutRow extends LongRunSheetRow {
  plane: string;
}

interface FlashingRow {
  code: string;
  description: string;
  qty: number;
  unit: string;
  lengthMm: number;
  totalLm: number;
  girthMm: number;
  color: string;
  notes: string;
}

export interface CrewJobPackData {
  projectNumber: string;
  projectTitle: string;
  clientName: string;
  siteAddress: string;
  profile: string;
  material: string;
  colorName: string;
  generatedBy: string;
  generatedAt: string;
  brand?: BusinessDocumentBrand | null;
  totalAreaM2: number;
  totalSheets: number;
  totalOrderedLm: number;
  offcutsReused: number;
  wastePercent: number;
  savedOffcutLm: number;
  flashingSticks: number;
  flashingTotalLm: number;
  planPolygons: PlanPolygon[];
  planeLayouts: PlaneLayout[];
  cutListParents: ParentCutRow[];
  cutListSheets: PackSheetRow[];
  cutListBomGroups: BomGroupRow[];
  longRunCutRows: LongRunCutRow[];
  flashings: FlashingRow[];
  warnings: string[];
}

function num(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function safePdfText(value?: string | null): string {
  if (!value) return '';
  return String(value)
    .replace(/→/g, '->')
    .replace(/←/g, '<-')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/✓/g, 'OK')
    .replace(/×/g, 'x')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[—–]/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ');
}

function fitToWidth(text: string, font: PdfFont, size: number, maxWidth: number): string {
  const clean = safePdfText(text).replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (font.widthOfTextAtSize(clean, size) <= maxWidth) return clean;
  let cut = clean;
  while (cut.length > 1 && font.widthOfTextAtSize(`${cut}...`, size) > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut.trimEnd()}...`;
}

function wrapToWidth(text: string, font: PdfFont, size: number, maxWidth: number): string[] {
  const words = safePdfText(text).replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    if (font.widthOfTextAtSize(word, size) <= maxWidth) {
      line = word;
    } else {
      let rest = word;
      while (rest.length > 0) {
        let take = rest.length;
        while (take > 1 && font.widthOfTextAtSize(rest.slice(0, take), size) > maxWidth) take -= 1;
        lines.push(rest.slice(0, take));
        rest = rest.slice(take);
      }
      line = '';
    }
  }
  if (line) lines.push(line);
  return lines;
}

function parseHex(hex?: string): { r: number; g: number; b: number } {
  const match = /^#?([0-9a-f]{6})$/i.exec((hex || '').trim());
  if (!match) return { r: 0.2, g: 0.45, b: 0.8 };
  const value = parseInt(match[1], 16);
  return {
    r: ((value >> 16) & 255) / 255,
    g: ((value >> 8) & 255) / 255,
    b: (value & 255) / 255
  };
}

function lightFill(hex: string): PdfColor {
  const c = parseHex(hex);
  return rgb(c.r * 0.2 + 0.8, c.g * 0.2 + 0.8, c.b * 0.2 + 0.8);
}

function solidColor(hex: string): PdfColor {
  const c = parseHex(hex);
  return rgb(c.r, c.g, c.b);
}

function cutLabel(cut?: string, angleDeg?: number): string {
  const clean = (cut || 'square').replace(/_/g, ' ');
  const angle = num(angleDeg);
  return angle > 0 ? `${clean} ${Math.round(angle)}°` : clean;
}

function mapLongRunSheets(facet?: RoofFacet): LongRunSheetRow[] {
  return (facet?.sheets || []).map((sheet: LongRunSheetItem) => ({
    sheetNumber: sheet.sheetNumber || '-',
    orderLengthMm: Math.round(num(sheet.orderLengthMm)),
    cutLengthMm: Math.round(num(sheet.cutLengthMm)),
    topCut: cutLabel(sheet.topCut, sheet.topAngleDeg),
    bottomCut: cutLabel(sheet.bottomCut, sheet.bottomAngleDeg),
    offcut: sheet.offcutReused
      ? `Reuse ${Math.round(num(sheet.offcutLengthMm))}mm`
      : num(sheet.offcutLengthMm) > 0
        ? `${Math.round(num(sheet.offcutLengthMm))}mm`
        : '-',
    notes: [
      sheet.isFlippedOffcutPiece ? 'Flipped offcut' : '',
      sheet.offcutDestinationNotes || sheet.offcutSourceNotes || '',
      sheet.notes || ''
    ]
      .filter(Boolean)
      .join('; ')
  }));
}

function normalize(value?: string): string {
  return (value || '').trim().toLowerCase();
}

export function collectCrewJobPackData(params: CrewJobPackPdfParams): CrewJobPackData {
  const { project } = params;
  const model = (project.roofPlanModel || {}) as Record<string, any>;
  const snapshot = (model.envelopeSnapshot || {}) as Record<string, any>;
  const snapshotModel = (snapshot.model || {}) as Record<string, any>;

  const layout = (model.layout || snapshotModel.layout || null) as LayoutResult | null;
  const bom = (params.bom || model.bom || snapshot.bom || null) as RoofBomSummary | null;
  const orderPack = (params.orderPack || model.orderPack || snapshot.orderPack || null) as OrderPack | null;

  const rawPlanes = Array.isArray(layout?.effectivePlanes) && layout!.effectivePlanes!.length > 0
    ? layout!.effectivePlanes!
    : Array.isArray(model.planes)
      ? model.planes
      : Array.isArray(snapshotModel.planes)
        ? snapshotModel.planes
        : [];
  const planes = rawPlanes as RoofPlane[];

  const modelFacets = Array.isArray(model.facets) ? (model.facets as RoofFacet[]) : [];
  const projectFacets = Array.isArray(project.roofMapFacets) ? (project.roofMapFacets as RoofFacet[]) : [];
  const facets: RoofFacet[] = projectFacets.length > 0
    ? projectFacets
    : modelFacets.length > 0
      ? modelFacets
      : (params.longRunFacets || []);

  const assignments: RoofFlashingAssignment[] = Array.isArray(model.flashingAssignments)
    ? model.flashingAssignments
    : Array.isArray(bom?.flashingAssignments)
      ? bom!.flashingAssignments
      : [];

  const sectionByPlane = new Map<string, NonNullable<LayoutResult['sections']>[number]>();
  (layout?.sections || []).forEach((section) => sectionByPlane.set(section.planeId, section));

  const matchedFacetIds = new Set<string>();
  const planeLayouts: PlaneLayout[] = [];

  planes.forEach((plane) => {
    const section = sectionByPlane.get(plane.id);
    const placement = layout?.placementMap?.find(
      (entry) => entry.planeId === plane.id || normalize(entry.planeName) === normalize(plane.name)
    );

    const exactPieces: ExactPieceRow[] = [];
    if (placement && placement.pieces.length > 0) {
      placement.pieces.forEach((piece) => {
        const parent = layout?.parents?.find((p) => p.id === piece.parentId);
        exactPieces.push({
          sheet: `P-${String(piece.parentSheetNumber).padStart(2, '0')}`,
          cutMm: Math.round(num(piece.length) * 1000),
          parentMm: Math.round(num(parent?.length) * 1000),
          type: piece.isOffcut ? 'Offcut' : 'Fresh',
          orientation: piece.orientation || 'normal',
          note: piece.note || ''
        });
      });
    } else if (layout?.parents?.length) {
      layout.parents.forEach((parent) => {
        (parent.pieces || []).forEach((piece, idx) => {
          if (piece.targetPlaneId !== plane.id) return;
          exactPieces.push({
            sheet: `P-${String(parent.sheetNumber).padStart(2, '0')}`,
            cutMm: Math.round(num(piece.length) * 1000),
            parentMm: Math.round(num(parent.length) * 1000),
            type: idx === 0 ? 'Primary' : 'Repress',
            orientation: piece.orientation || 'normal',
            note: piece.note || piece.facetName || ''
          });
        });
      });
    }

    const facet = facets.find(
      (f) =>
        f.id === plane.id ||
        (normalize(f.name) && (normalize(f.name) === normalize(plane.name) || normalize(f.name) === normalize(plane.label))) ||
        (f.sheets || []).some((s) => normalize(s.facetId) === normalize(plane.id))
    );
    if (facet) matchedFacetIds.add(facet.id);

    const longRunSheets = mapLongRunSheets(facet);
    const areaM2 = num(plane.area, num(section?.areaM2, num(facet?.eaveWidthMm) * num(facet?.slopeLengthMm) / 1_000_000));

    planeLayouts.push({
      id: plane.id,
      code: plane.code || section?.code || '',
      name: plane.name || plane.label || section?.label || '',
      color: plane.color || section?.color || PALETTE[planeLayouts.length % PALETTE.length],
      pitchDeg: num(plane.pitchDeg, num(facet?.pitchDeg, num(section?.pitchDeg))),
      eaveWidthM: num(plane.eaveWidthM, num(facet?.eaveWidthMm) / 1000 || num(section?.eaveWidthM)),
      slopeLengthM: num(plane.slopeLength, num(facet?.slopeLengthMm) / 1000 || num(section?.slopeLengthM)),
      orderedSheetLengthM: plane.orderedSheetLengthM ?? section?.orderedSheetLengthM,
      areaM2,
      sheetCount: num(section?.sheetCount, num(facet?.sheetCount, placement?.pieces.length || exactPieces.length)),
      notes: [section?.pairingNote || '', plane.pairingSummary || '', plane.receivesSummary || '']
        .filter(Boolean)
        .join('; '),
      exactPieces,
      longRunSheets
    });
  });

  facets.forEach((facet) => {
    if (matchedFacetIds.has(facet.id)) return;
    const color = PALETTE[planeLayouts.length % PALETTE.length];
    const sheets = mapLongRunSheets(facet);
    planeLayouts.push({
      id: facet.id,
      code: (sheets[0]?.sheetNumber || '').split('-')[0] || 'LR',
      name: facet.name || 'Long-run facet',
      color,
      pitchDeg: num(facet.pitchDeg),
      eaveWidthM: num(facet.eaveWidthMm) / 1000,
      slopeLengthM: num(facet.slopeLengthMm) / 1000,
      areaM2: (num(facet.eaveWidthMm) / 1000) * (num(facet.slopeLengthMm) / 1000),
      sheetCount: num(facet.sheetCount, sheets.length),
      notes: facet.laySequenceNotes || '',
      exactPieces: [],
      longRunSheets: sheets
    });
  });

  const planPolygons: PlanPolygon[] = [];
  const addPolygon = (polygon: {
    id: string;
    code: string;
    name: string;
    color: string;
    pitchDeg: number;
    areaM2: number;
    eaveWidthM: number;
    slopeLengthM: number;
    orderedSheetLengthM?: number;
    sheetCount: number;
    rawPoints: Pt[];
  }) => {
    const points = (polygon.rawPoints || [])
      .map((pt) => ({ x: num(pt?.x, NaN), y: num(pt?.y, NaN) }))
      .filter((pt) => Number.isFinite(pt.x) && Number.isFinite(pt.y));
    if (points.length < 3) return;
    planPolygons.push({ ...polygon, points });
  };

  planes.forEach((plane, index) => {
    const entry = planeLayouts.find((l) => l.id === plane.id);
    addPolygon({
      id: plane.id,
      code: plane.code || entry?.code || `P${index + 1}`,
      name: plane.name || plane.label || entry?.name || '',
      color: plane.color || entry?.color || PALETTE[index % PALETTE.length],
      pitchDeg: num(plane.pitchDeg, entry?.pitchDeg ?? 0),
      areaM2: num(plane.area, entry?.areaM2 ?? 0),
      eaveWidthM: num(plane.eaveWidthM, entry?.eaveWidthM ?? 0),
      slopeLengthM: num(plane.slopeLength, entry?.slopeLengthM ?? 0),
      orderedSheetLengthM: entry?.orderedSheetLengthM,
      sheetCount: entry?.sheetCount ?? 0,
      rawPoints: plane.planPolygon || []
    });
  });

  if (planPolygons.length === 0) {
    facets.forEach((facet, index) => {
      addPolygon({
        id: facet.id,
        code: (facet.sheets?.[0]?.sheetNumber || '').split('-')[0] || `F${index + 1}`,
        name: facet.name || 'Long-run facet',
        color: PALETTE[index % PALETTE.length],
        pitchDeg: num(facet.pitchDeg),
        areaM2: (num(facet.eaveWidthMm) / 1000) * (num(facet.slopeLengthMm) / 1000),
        eaveWidthM: num(facet.eaveWidthMm) / 1000,
        slopeLengthM: num(facet.slopeLengthMm) / 1000,
        sheetCount: num(facet.sheetCount, (facet.sheets || []).length),
        rawPoints: facet.plan2dVertices || []
      });
    });
  }

  const planeCodeById = new Map<string, string>();
  planes.forEach((plane) => planeCodeById.set(plane.id, plane.code || plane.name || ''));
  (layout?.sections || []).forEach((section) => {
    if (!planeCodeById.has(section.planeId)) {
      planeCodeById.set(section.planeId, section.code || section.label || section.name || '');
    }
  });

  const cutListParents: ParentCutRow[] = (layout?.parents || []).map((parent: ParentSheet) => ({
    sheetNumber: `P-${String(parent.sheetNumber).padStart(2, '0')}`,
    orderedMm: Math.round(num(parent.length) * 1000),
    utilization: num(parent.utilization),
    pieces: (parent.pieces || []).map((piece: CutPiece, idx: number) => ({
      plane: planeCodeById.get(piece.targetPlaneId) || piece.facetName || '-',
      cutMm: Math.round(num(piece.length) * 1000),
      type: idx === 0 ? 'Primary' : parent.pieces.length > 1 ? 'Repress' : 'Primary',
      orientation: piece.orientation || 'normal',
      note: piece.note || ''
    }))
  }));

  const cutListSheets: PackSheetRow[] = (orderPack?.sheets || []).map((sheet) => ({
    code: sheet.code || '',
    description: sheet.description || '',
    qty: num(sheet.qty),
    lengthMm: Math.round(num(sheet.length_mm)),
    totalLm: num(sheet.total_lm),
    faces: (sheet.faces || []).join(', '),
    cutDetails: (sheet.cut_details || [])
      .map((detail) => `${detail.faceCode || ''}: ${Math.round(num(detail.requiredCutMm))}mm x${num(detail.qty, 1)}`)
      .filter(Boolean)
      .join('; '),
    notes: sheet.notes || ''
  }));

  const cutListBomGroups: BomGroupRow[] = (bom?.sheetGroups || []).map((group) => ({
    lengthMm: Math.round(num(group.lengthMm)),
    count: num(group.count),
    totalLm: num(group.totalLm),
    targetCodes: (group.targetCodes || []).join(', '),
    cutDetails: (group.cutDetails || [])
      .map((detail) => `${detail.faceCode || ''}: ${Math.round(num(detail.requiredCutMm))}mm x${num(detail.qty, 1)}`)
      .filter(Boolean)
      .join('; ')
  }));

  const longRunCutRows: LongRunCutRow[] = [];
  facets.forEach((facet) => {
    mapLongRunSheets(facet).forEach((row) => {
      longRunCutRows.push({ plane: facet.name || 'Facet', ...row });
    });
  });

  let flashings: FlashingRow[] = [];
  if (orderPack?.flashings?.length) {
    flashings = orderPack.flashings.map((fl) => ({
      code: fl.code || '',
      description: fl.description || '',
      qty: num(fl.qty, 1),
      unit: fl.unit || 'sticks',
      lengthMm: Math.round(num(fl.length_mm)),
      totalLm: num(fl.total_lm),
      girthMm: Math.round(num(fl.girth_mm)),
      color: fl.color || project.colorName || '',
      notes: [(fl.line_labels || []).join(', '), fl.notes || '', fl.shop_notes || '']
        .filter(Boolean)
        .join(' - ')
    }));
  } else if (assignments.length) {
    flashings = assignments.map((fl) => ({
      code: fl.productCode || fl.flashingKind || '',
      description: `${fl.lineLabel ? `[${fl.lineLabel}] ` : ''}${fl.profileName || ''}`,
      qty: num(fl.quantity, 1),
      unit: 'pcs',
      lengthMm: Math.round(num(fl.pieceLengthMm, num(fl.pieceLengthLm) * 1000)),
      totalLm: num(fl.totalLinearMetres),
      girthMm: Math.round(num(fl.developedBlankWidthMm, num(fl.coverMm))),
      color: fl.colorName || project.colorName || '',
      notes: [
        fl.girthTier || '',
        num(fl.bendCount) > 0 ? `${num(fl.bendCount)} bends` : '',
        fl.notes || '',
        fl.shopNotes || ''
      ]
        .filter(Boolean)
        .join(' - ')
    }));
  } else if (params.longRunFlashings?.length) {
    flashings = params.longRunFlashings.map((fl) => ({
      code: fl.mark || '',
      description: `${fl.name || ''}${fl.category ? ` (${fl.category})` : ''}`,
      qty: num(fl.quantity, 1),
      unit: 'pcs',
      lengthMm: Math.round(num(fl.standardLengthMm)),
      totalLm: num(fl.totalLengthLm),
      girthMm: Math.round(num(fl.girthMm)),
      color: fl.colorName || project.colorName || '',
      notes: [
        fl.gauge ? `${fl.gauge} gauge` : '',
        `${num(fl.foldsCount)} folds`,
        fl.softEdgeFitted ? 'soft edge' : '',
        fl.foamInfillIncluded ? 'foam infill' : '',
        fl.leftMitre ? `L: ${fl.leftMitre}` : '',
        fl.rightMitre ? `R: ${fl.rightMitre}` : '',
        fl.notes || ''
      ]
        .filter(Boolean)
        .join(', ')
    }));
  }

  const planeAreaSum = planes.reduce((sum, plane) => sum + num(plane.area), 0);
  const facetSheetTotal = facets.reduce((sum, facet) => sum + num(facet.sheetCount, (facet.sheets || []).length), 0);
  const facetOrderedLm =
    facets.reduce(
      (sum, facet) => sum + (facet.sheets || []).reduce((sheetSum, s) => sheetSum + num(s.orderLengthMm) / 1000, 0),
      0
    ) || cutListParents.reduce((sum, parent) => sum + parent.orderedMm / 1000, 0);

  const totalAreaM2 =
    num(orderPack?.totals?.roofAreaM2) ||
    num(bom?.totalRoofAreaM2) ||
    num(project.roofAreaM2) ||
    planeAreaSum;
  const totalSheets =
    num(orderPack?.totals?.totalSheets) ||
    num(bom?.totalSheetsCount) ||
    cutListParents.length ||
    facetSheetTotal;
  const totalOrderedLm =
    num(orderPack?.totals?.totalOrderedLm) ||
    num(bom?.totalOrderedLm) ||
    facetOrderedLm;
  const offcutsReused =
    num(orderPack?.totals?.offcutsReusedCount) ||
    num(bom?.totalOffcutsReused) ||
    num(layout?.totalOffcutsReused);
  const wastePercent = orderPack
    ? num(orderPack.totals.wastePercent)
    : bom
      ? num(bom.wastePercent)
      : num(layout?.wastePercent);
  const savedOffcutLm =
    num(orderPack?.totals?.savedOffcutLm) ||
    num(bom?.savedOffcutLm) ||
    num(layout?.savedMetres);

  const flashingSticks =
    num(orderPack?.totals?.flashingSticks) ||
    num(bom?.totalFlashingSticks) ||
    flashings.reduce((sum, row) => sum + row.qty, 0);
  const flashingTotalLm =
    num(orderPack?.totals?.flashingTotalLm) ||
    num(bom?.totalFlashingLm) ||
    flashings.reduce((sum, row) => sum + row.totalLm, 0);

  const hasModel =
    planes.length > 0 ||
    facets.length > 0 ||
    Boolean(layout) ||
    Boolean(orderPack) ||
    Boolean(bom);
  const hasSheetData = planeLayouts.some(
    (entry) => entry.exactPieces.length > 0 || entry.longRunSheets.length > 0
  );
  const warnings: string[] = [];
  if (!hasModel) warnings.push('No roof model is saved for this job yet.');
  if (planPolygons.length === 0) warnings.push('No roof plan geometry is saved yet.');
  if (!hasSheetData) warnings.push('No sheet cut or long-run layout is saved yet.');
  if (
    cutListParents.length === 0 &&
    cutListSheets.length === 0 &&
    longRunCutRows.length === 0 &&
    cutListBomGroups.length === 0
  ) {
    warnings.push('No cut list is saved yet.');
  }
  if (flashings.length === 0) warnings.push('No flashings are saved yet.');
  if (orderPack?.totals?.areaSanityWarning) warnings.push(orderPack.totals.areaSanityWarning);
  if (bom?.areaSanityWarning) warnings.push(bom.areaSanityWarning);

  return {
    projectNumber: project.projectNumber || 'NO-JOB-NUMBER',
    projectTitle: project.title || 'Untitled job',
    clientName: project.clientName || '',
    siteAddress: project.siteAddress || '',
    profile: project.profile || orderPack?.assumptions?.profile || '',
    material: project.material || orderPack?.assumptions?.material || '',
    colorName: project.colorName || orderPack?.assumptions?.color || '',
    generatedBy: params.generatedBy || 'Crew',
    generatedAt: new Date().toISOString().slice(0, 10),
    brand: params.brand || null,
    totalAreaM2,
    totalSheets,
    totalOrderedLm,
    offcutsReused,
    wastePercent,
    savedOffcutLm,
    flashingSticks,
    flashingTotalLm,
    planPolygons,
    planeLayouts,
    cutListParents,
    cutListSheets,
    cutListBomGroups,
    longRunCutRows,
    flashings,
    warnings
  };
}

class CrewPackWriter {
  doc: PDFDocument;
  fontRegular: PdfFont;
  fontBold: PdfFont;
  data: CrewJobPackData;
  logo: EmbeddedPdfLogo | null;
  page!: PDFPage;
  cursorY = CONTENT_TOP;
  sectionTitle = '';

  constructor(
    doc: PDFDocument,
    fontRegular: PdfFont,
    fontBold: PdfFont,
    data: CrewJobPackData,
    logo: EmbeddedPdfLogo | null = null
  ) {
    this.doc = doc;
    this.fontRegular = fontRegular;
    this.fontBold = fontBold;
    this.data = data;
    this.logo = logo;
  }

  startPage(title: string) {
    this.sectionTitle = title;
    this.page = this.doc.addPage([PAGE_W, PAGE_H]);
    this.drawHeader();
    this.cursorY = CONTENT_TOP;
  }

  drawHeader() {
    const page = this.page;
    const top = HEADER_TOP;
    page.drawRectangle({
      x: MARGIN_X,
      y: top - HEADER_H,
      width: CONTENT_W,
      height: HEADER_H,
      color: INK
    });
    const brand = this.data.brand;
    let leftX = MARGIN_X + 12;
    if (this.logo) {
      const logoH = 24;
      const logoW = Math.min(92, logoH * this.logo.aspectRatio);
      page.drawRectangle({
        x: leftX - 4,
        y: top - 34,
        width: logoW + 8,
        height: logoH + 8,
        color: WHITE
      });
      page.drawImage(this.logo.image, {
        x: leftX,
        y: top - 30,
        width: logoW,
        height: logoH
      });
      leftX += logoW + 14;
    }
    const packKicker = brand ? `${brand.tradingName.toUpperCase()}  |  CREW JOB PACK` : 'CREW JOB PACK';
    page.drawText(fitToWidth(packKicker, this.fontBold, 7.5, 330), {
      x: leftX,
      y: top - 15,
      size: 7.5,
      font: this.fontBold,
      color: LIGHT_BLUE
    });
    page.drawText(fitToWidth(this.sectionTitle, this.fontBold, 13.5, Math.max(130, 389 - leftX)), {
      x: leftX,
      y: top - 36,
      size: 13.5,
      font: this.fontBold,
      color: WHITE
    });

    const right = `${this.data.projectNumber} | ${this.data.generatedAt}`;
    const rightFit = fitToWidth(right, this.fontRegular, 8, 158);
    const rightW = this.fontRegular.widthOfTextAtSize(rightFit, 8);
    page.drawText(rightFit, {
      x: MARGIN_X + CONTENT_W - 12 - rightW,
      y: top - 27,
      size: 8,
      font: this.fontRegular,
      color: WHITE
    });
    const siteFit = fitToWidth(this.data.siteAddress || 'No site address', this.fontRegular, 7.5, 158);
    const siteW = this.fontRegular.widthOfTextAtSize(siteFit, 7.5);
    page.drawText(siteFit, {
      x: MARGIN_X + CONTENT_W - 12 - siteW,
      y: top - 42,
      size: 7.5,
      font: this.fontRegular,
      color: LIGHT_BLUE
    });
  }

  ensure(height: number, continuationTitle = this.sectionTitle) {
    if (this.cursorY - height < BOTTOM_LIMIT) {
      this.startPage(continuationTitle);
    }
  }

  sectionHeading(title: string) {
    this.ensure(28);
    this.page.drawRectangle({
      x: MARGIN_X,
      y: this.cursorY - 20,
      width: CONTENT_W,
      height: 20,
      color: INK
    });
    this.page.drawText(fitToWidth(title, this.fontBold, 9.5, CONTENT_W - 16), {
      x: MARGIN_X + 8,
      y: this.cursorY - 14,
      size: 9.5,
      font: this.fontBold,
      color: WHITE
    });
    this.cursorY -= 28;
  }

  label(text: string) {
    this.ensure(18);
    this.page.drawText(fitToWidth(text, this.fontBold, 8.2, CONTENT_W), {
      x: MARGIN_X,
      y: this.cursorY - 10,
      size: 8.2,
      font: this.fontBold,
      color: INK
    });
    this.cursorY -= 16;
  }

  paragraph(text: string, options?: { size?: number; bold?: boolean; color?: PdfColor }) {
    const size = options?.size ?? 8.4;
    const font = options?.bold ? this.fontBold : this.fontRegular;
    const color = options?.color ?? BODY;
    const lines = wrapToWidth(text, font, size, CONTENT_W);
    if (lines.length === 0) return;
    this.ensure(lines.length * (size + 3));
    lines.forEach((line) => {
      this.ensure(size + 4);
      this.page.drawText(line, {
        x: MARGIN_X,
        y: this.cursorY - size,
        size,
        font,
        color
      });
      this.cursorY -= size + 3;
    });
    this.cursorY -= 3;
  }

  warningBox(lines: string[]) {
    const size = 8;
    const wrapped = lines.flatMap((line) => wrapToWidth(line, this.fontRegular, size, CONTENT_W - 18));
    const height = 16 + wrapped.length * 11;
    this.ensure(height + 4);
    const top = this.cursorY;
    this.page.drawRectangle({
      x: MARGIN_X,
      y: top - height,
      width: CONTENT_W,
      height,
      color: WARN_FILL,
      borderColor: WARN_BORDER,
      borderWidth: 0.8
    });
    wrapped.forEach((line, idx) => {
      this.page.drawText(`- ${line}`, {
        x: MARGIN_X + 8,
        y: top - 14 - idx * 11,
        size,
        font: this.fontRegular,
        color: BODY
      });
    });
    this.cursorY -= height + 8;
  }

  kpiRow(items: { label: string; value: string }[]) {
    this.ensure(62);
    const gap = 8;
    const width = (CONTENT_W - gap * (items.length - 1)) / items.length;
    const top = this.cursorY;
    items.forEach((item, idx) => {
      const x = MARGIN_X + idx * (width + gap);
      this.page.drawRectangle({
        x,
        y: top - 46,
        width,
        height: 46,
        color: BOX_FILL,
        borderColor: RULE,
        borderWidth: 0.7
      });
      this.page.drawText(fitToWidth(item.label, this.fontBold, 6.8, width - 12), {
        x: x + 7,
        y: top - 14,
        size: 6.8,
        font: this.fontBold,
        color: MUTED
      });
      this.page.drawText(fitToWidth(item.value, this.fontBold, 12.5, width - 12), {
        x: x + 7,
        y: top - 34,
        size: 12.5,
        font: this.fontBold,
        color: INK
      });
    });
    this.cursorY -= 56;
  }

  table(headers: string[], widths: number[], rows: string[][], options?: { fontSize?: number; rowHeight?: number }) {
    if (rows.length === 0) return;
    const fontSize = options?.fontSize ?? 7.1;
    const rowHeight = options?.rowHeight ?? 15;
    const headerHeight = 17;
    const continuation = `${this.sectionTitle} (CONTINUED)`;
    const totalWidth = widths.reduce((sum, w) => sum + w, 0);
    const scale = totalWidth > CONTENT_W ? CONTENT_W / totalWidth : 1;
    const usedWidths = widths.map((w) => w * scale);

    const drawHead = () => {
      this.page.drawRectangle({
        x: MARGIN_X,
        y: this.cursorY - headerHeight,
        width: CONTENT_W,
        height: headerHeight,
        color: INK
      });
      let x = MARGIN_X;
      headers.forEach((header, idx) => {
        const w = usedWidths[idx] ?? 0;
        this.page.drawText(fitToWidth(header, this.fontBold, fontSize, w - 7), {
          x: x + 4,
          y: this.cursorY - 12,
          size: fontSize,
          font: this.fontBold,
          color: WHITE
        });
        x += w;
      });
      this.cursorY -= headerHeight;
    };

    this.ensure(headerHeight + rowHeight, continuation);
    drawHead();

    rows.forEach((row, rowIdx) => {
      if (this.cursorY - rowHeight < BOTTOM_LIMIT) {
        this.startPage(continuation);
        drawHead();
      }
      if (rowIdx % 2 === 1) {
        this.page.drawRectangle({
          x: MARGIN_X,
          y: this.cursorY - rowHeight,
          width: CONTENT_W,
          height: rowHeight,
          color: ZEBRA
        });
      }
      this.page.drawLine({
        start: { x: MARGIN_X, y: this.cursorY - rowHeight },
        end: { x: MARGIN_X + CONTENT_W, y: this.cursorY - rowHeight },
        thickness: 0.4,
        color: RULE
      });
      let x = MARGIN_X;
      row.forEach((cell, idx) => {
        const w = usedWidths[idx] ?? 0;
        this.page.drawText(fitToWidth(cell ?? '', this.fontRegular, fontSize, w - 7), {
          x: x + 4,
          y: this.cursorY - rowHeight + 4.7,
          size: fontSize,
          font: this.fontRegular,
          color: BODY
        });
        x += w;
      });
      this.cursorY -= rowHeight;
    });
    this.cursorY -= 8;
  }

  jobSummary() {
    this.paragraph(this.data.projectTitle, { size: 16, bold: true, color: INK });
    const clientBits = [this.data.projectNumber, this.data.clientName].filter(Boolean).join(' | ');
    if (clientBits) this.paragraph(clientBits, { size: 9.2, bold: true, color: BODY });
    if (this.data.siteAddress) this.paragraph(this.data.siteAddress, { size: 8.6, color: MUTED });
    const systemBits = [this.data.profile, this.data.material, this.data.colorName].filter(Boolean).join(' | ');
    if (systemBits) this.paragraph(`Roof system: ${systemBits}`, { size: 8.6, color: BODY });
    this.paragraph(`Prepared: ${this.data.generatedAt} by ${this.data.generatedBy}`, {
      size: 8.2,
      color: MUTED
    });

    this.sectionHeading('KEY FIGURES');
    this.kpiRow([
      { label: 'ROOF AREA', value: `${this.data.totalAreaM2.toFixed(1)} m2` },
      { label: 'SHEETS', value: String(this.data.totalSheets) },
      { label: 'ORDERED', value: `${this.data.totalOrderedLm.toFixed(1)} lm` },
      { label: 'FLASHING STICKS', value: String(this.data.flashingSticks) }
    ]);
    this.paragraph(
      `Offcuts reused: ${this.data.offcutsReused} | Offcut length saved: ${this.data.savedOffcutLm.toFixed(1)} lm | Waste: ${this.data.wastePercent.toFixed(1)}% | Flashing total: ${this.data.flashingTotalLm.toFixed(1)} lm`,
      { size: 8.2, color: BODY }
    );

    this.sectionHeading('CONTENTS');
    this.paragraph('1. Roof plan - saved plane geometry, pitch and area.', { size: 8.5 });
    this.paragraph('2. Sheet and long-run layout per plane - sheet placement, lengths and cuts.', { size: 8.5 });
    this.paragraph('3. Cut list - parent sheet cuts, order pack sheets and long-run cut list.', { size: 8.5 });
    this.paragraph('4. Flashings - folded flashing schedule and notes.', { size: 8.5 });

    this.sectionHeading('DATA CHECK');
    if (this.data.warnings.length === 0) {
      this.paragraph('Roof plan, sheet layout, cut list and flashings all have saved data for this job.', {
        size: 8.4,
        color: BODY
      });
    } else {
      this.paragraph('These items still need data saved in Apex before the pack is complete:', {
        size: 8.4,
        bold: true,
        color: BODY
      });
      this.warningBox(this.data.warnings);
    }
    this.paragraph(
      'Use this pack with the saved roof model. Check sheet lengths and flashings against the approved order before cutting or fixing.',
      { size: 8, color: MUTED }
    );
  }

  roofPlan() {
    this.startPage('1. ROOF PLAN');
    this.paragraph('Plan view from the saved roof model. Not to scale. Dark outlines are roof plane boundaries.', {
      size: 8.2,
      color: MUTED
    });

    const shapes = this.data.planPolygons;
    if (shapes.length === 0) {
      this.paragraph('No roof plan geometry is saved for this job yet.', { size: 8.6, bold: true, color: INK });
      this.paragraph('Open Measure, model the roof and save it to the job to add the roof plan here.', {
        size: 8.2,
        color: MUTED
      });
      return;
    }

    const planH = 310;
    this.ensure(planH + 16);
    const top = this.cursorY;
    this.page.drawRectangle({
      x: MARGIN_X,
      y: top - planH,
      width: CONTENT_W,
      height: planH,
      color: WHITE,
      borderColor: RULE,
      borderWidth: 0.8
    });

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    shapes.forEach((shape) => {
      shape.points.forEach((pt) => {
        minX = Math.min(minX, pt.x);
        minY = Math.min(minY, pt.y);
        maxX = Math.max(maxX, pt.x);
        maxY = Math.max(maxY, pt.y);
      });
    });
    const spanX = Math.max(0.1, maxX - minX);
    const spanY = Math.max(0.1, maxY - minY);
    const pad = 24;
    const scale = Math.min((CONTENT_W - pad * 2) / spanX, (planH - pad * 2) / spanY);
    const drawW = spanX * scale;
    const drawH = spanY * scale;
    const offsetX = (CONTENT_W - drawW) / 2;
    const offsetY = (planH - drawH) / 2;

    shapes.forEach((shape) => {
      const svgPts = shape.points.map((pt) => ({
        x: offsetX + (pt.x - minX) * scale,
        y: offsetY + (maxY - pt.y) * scale
      }));
      const path = `${svgPts.map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`).join(' ')} Z`;
      this.page.drawSvgPath(path, {
        x: MARGIN_X,
        y: top,
        color: lightFill(shape.color),
        borderColor: INK,
        borderWidth: 1.2
      });

      const cx = svgPts.reduce((sum, pt) => sum + pt.x, 0) / svgPts.length;
      const cy = svgPts.reduce((sum, pt) => sum + pt.y, 0) / svgPts.length;
      const label = fitToWidth(
        `${shape.code}  ${shape.pitchDeg.toFixed(1)}°  ${shape.areaM2.toFixed(1)}m2`,
        this.fontBold,
        7.2,
        Math.max(40, drawW - 16)
      );
      const labelW = this.fontBold.widthOfTextAtSize(label, 7.2);
      const lx = MARGIN_X + cx - labelW / 2;
      const ly = top - cy;
      this.page.drawRectangle({
        x: lx - 3,
        y: ly - 3.5,
        width: labelW + 6,
        height: 10.5,
        color: WHITE,
        opacity: 0.88
      });
      this.page.drawText(label, {
        x: lx,
        y: ly - 0.5,
        size: 7.2,
        font: this.fontBold,
        color: INK
      });
    });

    this.cursorY = top - planH - 12;
    this.label('PLANE LEGEND');
    this.table(
      ['Code', 'Plane', 'Pitch', 'Area m2', 'Eave m', 'Slope m', 'Sheets', 'Ordered m'],
      [36, 146, 44, 56, 52, 54, 46, 89.28],
      shapes.map((shape) => [
        shape.code,
        shape.name,
        `${shape.pitchDeg.toFixed(1)}°`,
        shape.areaM2.toFixed(1),
        shape.eaveWidthM.toFixed(2),
        shape.slopeLengthM.toFixed(2),
        String(shape.sheetCount),
        shape.orderedSheetLengthM ? shape.orderedSheetLengthM.toFixed(3) : '-'
      ])
    );
  }

  planeLayouts() {
    this.startPage('2. SHEET & LONG-RUN LAYOUT PER PLANE');
    this.paragraph('Sheet placement and long-run layout for each roof plane. Lengths are in millimetres.', {
      size: 8.2,
      color: MUTED
    });

    if (this.data.planeLayouts.length === 0) {
      this.paragraph('No plane, sheet or long-run layout is saved for this job yet.', {
        size: 8.6,
        bold: true,
        color: INK
      });
      return;
    }

    const continuation = '2. SHEET & LONG-RUN LAYOUT PER PLANE (CONTINUED)';
    this.data.planeLayouts.forEach((entry) => {
      this.ensure(56, continuation);
      this.paragraph(
        `${entry.code ? `Plane ${entry.code}` : 'Plane'}${entry.name ? ` - ${entry.name}` : ''}`,
        { size: 10.2, bold: true, color: INK }
      );
      const meta = [
        `Pitch ${entry.pitchDeg.toFixed(1)}°`,
        `Eave ${entry.eaveWidthM.toFixed(2)} m`,
        `Slope ${entry.slopeLengthM.toFixed(2)} m`,
        `Area ${entry.areaM2.toFixed(1)} m2`,
        `Sheets ${entry.sheetCount}`,
        entry.orderedSheetLengthM ? `Ordered sheet ${entry.orderedSheetLengthM.toFixed(3)} m` : ''
      ]
        .filter(Boolean)
        .join(' | ');
      this.paragraph(meta, { size: 8, color: BODY });
      if (entry.notes) this.paragraph(entry.notes, { size: 7.8, color: MUTED });

      if (entry.exactPieces.length > 0) {
        this.label('Exact sheet placements');
        this.table(
          ['Sheet', 'Cut mm', 'Parent mm', 'Type', 'Turn', 'Note'],
          [46, 52, 56, 44, 62, 263.28],
          entry.exactPieces.map((piece) => [
            piece.sheet,
            String(piece.cutMm),
            piece.parentMm > 0 ? String(piece.parentMm) : '-',
            piece.type,
            piece.orientation,
            piece.note || '-'
          ])
        );
      }

      if (entry.longRunSheets.length > 0) {
        this.label('Long-run sheet layout');
        this.table(
          ['Sheet', 'Order mm', 'Cut mm', 'Top cut', 'Bottom cut', 'Offcut', 'Notes'],
          [46, 50, 48, 72, 72, 66, 169.28],
          entry.longRunSheets.map((sheet) => [
            sheet.sheetNumber,
            String(sheet.orderLengthMm),
            String(sheet.cutLengthMm),
            sheet.topCut,
            sheet.bottomCut,
            sheet.offcut,
            sheet.notes || '-'
          ])
        );
      }

      if (entry.exactPieces.length === 0 && entry.longRunSheets.length === 0) {
        this.paragraph('No sheet layout is saved for this plane yet.', { size: 8, color: MUTED });
      }
      this.cursorY -= 4;
    });
  }

  cutList() {
    this.startPage('3. CUT LIST');
    this.paragraph(
      `Parent sheets: ${this.data.cutListParents.length} | Sheets: ${this.data.totalSheets} | Ordered: ${this.data.totalOrderedLm.toFixed(1)} lm | Offcuts reused: ${this.data.offcutsReused} | Waste: ${this.data.wastePercent.toFixed(1)}%`,
      { size: 8.2, color: BODY }
    );

    const hasAny =
      this.data.cutListParents.length > 0 ||
      this.data.cutListSheets.length > 0 ||
      this.data.longRunCutRows.length > 0 ||
      this.data.cutListBomGroups.length > 0;
    if (!hasAny) {
      this.paragraph('No cut list is saved for this job yet.', { size: 8.6, bold: true, color: INK });
      this.paragraph('Open Take-off & Order after saving a roof model to generate the cut list.', {
        size: 8.2,
        color: MUTED
      });
      return;
    }

    const continuation = '3. CUT LIST (CONTINUED)';

    if (this.data.cutListParents.length > 0) {
      this.label('Parent sheet cut plan');
      const rows: string[][] = [];
      this.data.cutListParents.forEach((parent) => {
        const pieces = parent.pieces.length > 0 ? parent.pieces : [{ plane: '-', cutMm: 0, type: '-', orientation: '-', note: '' }];
        pieces.forEach((piece) => {
          rows.push([
            parent.sheetNumber,
            String(parent.orderedMm),
            parent.utilization.toFixed(0),
            piece.plane,
            String(piece.cutMm),
            piece.type,
            piece.orientation,
            piece.note || '-'
          ]);
        });
      });
      this.table(
        ['Sheet', 'Ordered mm', 'Util %', 'Plane', 'Cut mm', 'Type', 'Turn', 'Note'],
        [44, 56, 40, 40, 48, 50, 60, 185.28],
        rows
      );
    }

    if (this.data.cutListSheets.length > 0) {
      this.label('Order pack sheet schedule and cut details');
      this.table(
        ['Code', 'Description', 'Qty', 'Length mm', 'Total lm', 'Faces', 'Cut details'],
        [48, 132, 28, 48, 42, 56, 169.28],
        this.data.cutListSheets.map((sheet) => [
          sheet.code,
          sheet.description,
          String(sheet.qty),
          String(sheet.lengthMm),
          sheet.totalLm.toFixed(1),
          sheet.faces || '-',
          sheet.cutDetails || sheet.notes || '-'
        ])
      );
    }

    if (this.data.longRunCutRows.length > 0) {
      this.label('Long-run sheet cut list (all facets)');
      this.table(
        ['Plane / facet', 'Sheet', 'Order mm', 'Cut mm', 'Top cut', 'Bottom cut', 'Offcut', 'Notes'],
        [84, 40, 44, 44, 60, 60, 54, 137.28],
        this.data.longRunCutRows.map((row) => [
          row.plane,
          row.sheetNumber,
          String(row.orderLengthMm),
          String(row.cutLengthMm),
          row.topCut,
          row.bottomCut,
          row.offcut,
          row.notes || '-'
        ])
      );
    }

    if (
      this.data.cutListParents.length === 0 &&
      this.data.cutListSheets.length === 0 &&
      this.data.longRunCutRows.length === 0 &&
      this.data.cutListBomGroups.length > 0
    ) {
      this.label('Sheet order groups');
      this.table(
        ['Length mm', 'Qty', 'Total lm', 'Planes', 'Cut details'],
        [60, 40, 52, 96, 275.28],
        this.data.cutListBomGroups.map((group) => [
          String(group.lengthMm),
          String(group.count),
          group.totalLm.toFixed(1),
          group.targetCodes || '-',
          group.cutDetails || '-'
        ])
      );
    }

    if (this.data.cutListParents.length > 0 && this.data.longRunCutRows.length > 0) {
      this.paragraph(
        `Long-run cut list covers ${this.data.longRunCutRows.length} sheets. Parent sheet cut plan covers ${this.data.cutListParents.length} parent sheets.`,
        { size: 7.8, color: MUTED }
      );
    }

    this.ensure(4, continuation);
  }

  flashings() {
    this.startPage('4. FLASHINGS');
    this.paragraph(
      `Flashing lines: ${this.data.flashings.length} | Sticks: ${this.data.flashingSticks} | Total: ${this.data.flashingTotalLm.toFixed(1)} lm`,
      { size: 8.2, color: BODY }
    );

    if (this.data.flashings.length === 0) {
      this.paragraph('No flashings are saved for this job yet.', { size: 8.6, bold: true, color: INK });
      this.paragraph('Assign flashings in Measure or add them in Take-off & Order to include them here.', {
        size: 8.2,
        color: MUTED
      });
      return;
    }

    this.table(
      ['Code', 'Description', 'Qty', 'Length mm', 'Total lm', 'Girth mm', 'Colour', 'Lines / notes'],
      [44, 132, 34, 48, 42, 42, 54, 127.28],
      this.data.flashings.map((row) => [
        row.code,
        row.description,
        `${row.qty} ${row.unit}`,
        String(row.lengthMm),
        row.totalLm.toFixed(1),
        String(row.girthMm),
        row.color,
        row.notes || '-'
      ])
    );
  }

  finish() {
    const pages = this.doc.getPages();
    pages.forEach((page, idx) => {
      page.drawLine({
        start: { x: MARGIN_X, y: 48 },
        end: { x: MARGIN_X + CONTENT_W, y: 48 },
        thickness: 0.6,
        color: RULE
      });
      drawPdfBrandFooter({
        page,
        brand: this.data.brand,
        fontRegular: this.fontRegular,
        fontBold: this.fontBold,
        marginX: MARGIN_X,
        contentWidth: CONTENT_W,
        leftLabel: `${this.data.projectNumber} - Crew job pack - ${this.data.generatedAt}`,
        pageNumberLabel: `Page ${idx + 1} of ${pages.length}`
      });
    });
  }
}

export async function generateCrewJobPackPdf(params: CrewJobPackPdfParams): Promise<Uint8Array> {
  const data = collectCrewJobPackData(params);
  const doc = await PDFDocument.create();
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await embedPdfBrandLogo(doc, params.brand);
  const writer = new CrewPackWriter(doc, fontRegular, fontBold, data, logo);

  writer.startPage('JOB SUMMARY');
  writer.jobSummary();
  writer.roofPlan();
  writer.planeLayouts();
  writer.cutList();
  writer.flashings();
  writer.finish();

  return doc.save();
}
