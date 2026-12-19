/**
 * Shared offcut plan types. One pool serves roof faces, wall faces and flat stock.
 * All engine geometry and areas use millimetres / square millimetres.
 */

export type OffcutDirection = 'LTR' | 'RTL';

export interface OffcutProfileRule {
  /** True when a remnant may be turned 180 degrees (for example corrugate). */
  symmetric?: boolean;
  /** Stock lengths this profile is bought or formed in. Empty = form to cut length. */
  stockLengthsMm?: number[];
  /** Optional lap edge for this profile. Defaults to the face lap edge. */
  lapEdgeMm?: number;
}

export interface OffcutConfig {
  /** Master switch. False keeps today's sheet assignment and shows a fallback note. */
  enabled: boolean;
  /** Smallest remnant kept for reuse (mm). Smaller remnants are scrap. */
  minKeepMm: number;
  /** Saw or shear kerf per cut (mm). */
  kerfMm: number;
  /** Default end lap (mm) used when a sheet spec has no lap. */
  endLapMm: number;
  /** Default eave overhang (mm) used when a sheet spec has no overhang. */
  overhangMm: number;
  /** Per-profile rules keyed by profile id or family name. */
  profiles: Record<string, OffcutProfileRule>;
}

export interface OffcutPlanPointMm {
  u: number;
  v: number;
}

export interface OffcutPlanRect {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

/** One cut piece drawn on a parent sheet, in sheet-local millimetres. */
export interface OffcutPlanPieceDrawing {
  pieceId: string;
  faceId: string;
  faceCode: string;
  faceName: string;
  color: string;
  polygonMm: OffcutPlanPointMm[];
  bbox: OffcutPlanRect;
  /** Column index of the piece on its face, when known. */
  colIndex?: number;
  lengthMm: number;
  widthMm: number;
  fromOffcut: boolean;
  rotated: boolean;
  sourceSheetId: string;
  sourceSheetNumber: number;
  note: string;
}

export type OffcutOutcome = 'kept' | 'reused' | 'scrap';

export interface OffcutPlanOffcut {
  id: string;
  outcome: OffcutOutcome;
  sourceSheetId: string;
  sourceSheetNumber: number;
  faceCode: string;
  materialKey: string;
  polygonMm: OffcutPlanPointMm[];
  bbox: OffcutPlanRect;
  lengthMm: number;
  widthMm: number;
  areaMm2: number;
  reason: string;
  usedOn?: string;
}

export interface OffcutPlanSheet {
  id: string;
  sheetNumber: number;
  lengthMm: number;
  widthMm: number;
  color: string;
  pieces: OffcutPlanPieceDrawing[];
  offcuts: OffcutPlanOffcut[];
  usedAreaMm2: number;
  keptAreaMm2: number;
  scrapAreaMm2: number;
  kerfAreaMm2: number;
  orderedAreaMm2: number;
}

export interface OffcutPlanBalance {
  orderedAreaMm2: number;
  usedAreaMm2: number;
  keptAreaMm2: number;
  scrapAreaMm2: number;
  kerfAreaMm2: number;
  ok: boolean;
  driftMm2: number;
}

export interface OffcutPlanSummary {
  mode: 'engine' | 'fallback';
  fallbackReason?: string;
  engineVersion: string;
  sheetOrderMode: 'practical' | 'optimized';
  sheetsUsed: number;
  sheetsWithoutReuse: number;
  sheetsSaved: number;
  wastePercent: number;
  roofAreaM2: number;
  orderedAreaM2: number;
  reusedPieceCount: number;
  keptOffcutCount: number;
  scrapCount: number;
  sheets: OffcutPlanSheet[];
  offcuts: OffcutPlanOffcut[];
  balance: OffcutPlanBalance;
  sheetColorByFace: Record<string, string>;
  flashingNotice: string;
  limits: string[];
}
