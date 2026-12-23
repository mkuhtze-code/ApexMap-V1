/**
 * Shared offcut plan types. One pool serves roof faces, wall faces and flat stock.
 * All engine geometry and areas use millimetres / square millimetres.
 */

export type OffcutDirection = 'LTR' | 'RTL';

/** Profile lay rule: hidden fixing must start at the first sheet; long-run may back-lay. */
export type OffcutLayRule = 'hidden_fixing' | 'long_run';

/** A requested way to start a face. */
export type OffcutLayAttempt = 'first_sheet' | 'mid_face' | 'back_lay';

/** Offcuts-first is the default. Site-first lets access, weather, wind or the start face win for one job. */
export type OffcutPriority = 'offcuts_first' | 'site_first';

/** Per-job site choice that can override the default offcuts-first order. */
export interface OffcutSiteOverride {
  /** Site-first lets the chosen start, access, weather or wind override offcut order. */
  priority?: OffcutPriority;
  /** Start face chosen for this job. */
  startFaceId?: string;
  /** Start face code, used when saved plane ids change on a rerun. */
  startFaceCode?: string;
  /** Start face name text, used as a fallback when the code is not set. */
  startFaceName?: string;
  /** Where sheets can reach the roof safely, for example "west scaffold". */
  accessSide?: string;
  /** Weather reason for the site choice. */
  weather?: string;
  /** Wind reason for the site choice. */
  wind?: string;
  /** Plain reason for overriding the default order. Recorded on the plan. */
  reason: string;
  /** Leading-hand install order for this job, by face code or face id. */
  faceOrder?: string[];
  /** Leading-hand lay direction per face, keyed by face code or face id, when the profile allows it. */
  layDirectionByFace?: Record<string, 'LTR' | 'RTL'>;
}

/** Which hip side of a face a piece sits on. Tapered hip pieces only. */
export type OffcutHipRole = 'entry' | 'exit' | 'body';

export interface OffcutProfileRule {
  /** Lay rule for this profile. Hidden fixing starts at the first sheet; long-run may back-lay. */
  layRule?: OffcutLayRule;
  /** True when a remnant may be turned 180 degrees (for example corrugate). */
  symmetric?: boolean;
  /** Stock or coil lengths this profile is bought or formed in. Empty = form to cut length. */
  stockLengthsMm?: number[];
  /** Optional lap edge for this profile. Defaults to the face lap edge. */
  lapEdgeMm?: number;
  /** Whether back-lay from a full sheet is allowed. Hidden fixing is always false. */
  backLayAllowed?: boolean;
  /** Saw or shear kerf per cut for this profile, mm. */
  kerfMm?: number;
  /** Smallest kept offcut length for this profile, mm. */
  minKeepLengthMm?: number;
  /** Smallest kept offcut width for this profile, mm. */
  minKeepWidthMm?: number;
}

export interface OffcutConfig {
  /** Master switch. False keeps today's sheet assignment and shows a fallback note. */
  enabled: boolean;
  /** Priority order for sheet picks. Default is offcuts first. */
  priority: OffcutPriority;
  /** Smallest remnant kept for reuse (mm) in both length and width. Default 300 mm. */
  minKeepMm: number;
  /** Smallest kept length, mm. Falls back to minKeepMm when not set. */
  minKeepLengthMm?: number;
  /** Smallest kept width, mm. Falls back to minKeepMm when not set. */
  minKeepWidthMm?: number;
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
  /** Offcut record this reused piece was cut from, when known. */
  sourceOffcutId?: string;
  note: string;
  /** Hip side on the face that owns this piece. */
  hipRole?: OffcutHipRole;
  /** Matching mark for an offcut carried across a hip to the next face. */
  chainLabel?: string;
}

export type OffcutOutcome = 'kept' | 'reused' | 'scrap';

/** Why an offcut was kept, or that it was scrapped below the minimum size. */
export type OffcutKeepDecision = 'next_face' | 'same_day' | 'spare' | 'scrap';

export interface OffcutPlanOffcut {
  id: string;
  outcome: OffcutOutcome;
  /** Explicit keep decision for the plan. Scrap pieces say 'scrap'. */
  keepDecision?: OffcutKeepDecision;
  /** Plain reason for the keep decision. */
  keepReason?: string;
  /** Where a spare is held, for example "Face 3B (exit hip)". */
  heldAt?: string;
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
  sourceFaceId?: string;
  sourceHipRole?: OffcutHipRole;
  sourceColIndex?: number;
  chainLabel?: string;
  usedOnFaceId?: string;
  usedOnFaceCode?: string;
  usedOnHipRole?: OffcutHipRole;
  /** Column index of the piece on the target face (row = piece position across the face). */
  usedOnColIndex?: number;
  /** Same as usedOnColIndex, named for the plain row shown on screen. */
  usedOnRow?: number;
  /** Target cut piece drawn on the source sheet. */
  usedOnPieceId?: string;
  /** Size of the piece actually cut from this offcut at the destination. */
  usedOnLengthMm?: number;
  usedOnWidthMm?: number;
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

export interface OffcutPlanInstallStep {
  sequence: number;
  faceId: string;
  faceCode: string;
  faceName: string;
  color: string;
  /** Column flow on screen: left to right or right to left. */
  layDirection: 'LTR' | 'RTL';
  /** Plain name of the side where laying starts. */
  startSide: 'left' | 'right';
  /** Profile lay rule used for this face. */
  layRule?: OffcutLayRule;
  /** True when this face must start at the first sheet on one end. */
  startAtFirstSheet?: boolean;
  /** True when back-lay from a full sheet part way along is allowed. */
  backLayAllowed?: boolean;
  pieceCount: number;
  /** Face that supplies the offcuts for this face's first hip, when known. */
  entryHipFrom?: string;
  /** Face that receives this face's exit hip offcuts, when known. */
  exitHipTo?: string;
  note: string;
}

export interface OffcutPlanChainPiece {
  sourceColumn: number;
  sourceHipRole: OffcutHipRole;
  targetColumn: number;
  targetHipRole: OffcutHipRole;
  sourceSheetNumber: number;
  targetSheetNumber: number;
  lengthMm: number;
  rotated: boolean;
  label: string;
}

export interface OffcutPlanChainLink {
  sourceFaceId: string;
  sourceFaceCode: string;
  sourceFaceName: string;
  targetFaceId: string;
  targetFaceCode: string;
  targetFaceName: string;
  sourceHipRole: 'entry' | 'exit';
  targetHipRole: 'entry' | 'exit';
  pieceCount: number;
  reusedCount: number;
  pieces: OffcutPlanChainPiece[];
  label: string;
}

export type OffcutSectionKind = 'mother' | 'hip' | 'face_run' | 'sheet' | 'spare';

/**
 * One colour-coded block on the roof. A mother section is a face's fresh sheet
 * run. A hip / face_run / sheet section is a group of reused offcuts sent to a
 * destination face. A spare section is kept and not placed on the roof.
 */
export interface OffcutPlanSection {
  id: string;
  kind: OffcutSectionKind;
  label: string;
  /** Stable mother id: face:<faceId> or sheet:<sheetNumber>. */
  motherId: string;
  motherType: 'face' | 'sheet';
  motherCode: string;
  /** The mother's existing roof colour. All blocks from this mother use it. */
  motherColor: string;
  sourceFaceId?: string;
  sourceFaceCode?: string;
  sourceFaceName?: string;
  sourceHipRole?: OffcutHipRole;
  sourceSheetNumbers: number[];
  destinationFaceId?: string;
  destinationFaceCode?: string;
  destinationHipRole?: OffcutHipRole;
  /** Real destination rows on the destination face (1-based column positions). */
  rowStart?: number;
  rowEnd?: number;
  pieceCount: number;
  reusedCount: number;
  spareCount: number;
  maxLengthMm: number;
  minLengthMm?: number;
  maxWidthMm?: number;
  totalLengthMm: number;
  offcutIds: string[];
  /** Why the pieces in this block were kept. */
  keepDecision?: OffcutKeepDecision;
  /** Individual sizes of kept spares, so each spare shows its own length and width. */
  sparePieces?: Array<{
    id: string;
    lengthMm: number;
    widthMm: number;
    heldAt?: string;
  }>;
  /** Real destination block outline on the plan, in metres. */
  planPolygon?: Array<{ x: number; y: number }>;
}


export interface OffcutPlanSummary {
  mode: 'engine' | 'fallback';
  fallbackReason?: string;
  engineVersion: string;
  sheetOrderMode: 'practical' | 'optimized';
  /** Effective priority used for this plan. */
  priority?: OffcutPriority;
  /** Plain reason when site conditions override the default offcuts-first order. */
  overrideReason?: string;
  /** Plain reason when the start face is not the longest face. */
  startReason?: string;
  /** Profile key used for the lay rule. */
  profileKey?: string;
  /** Profile lay rule used for this plan. */
  layRule?: OffcutLayRule;
  /** Plain reason for the profile lay rule. */
  layRuleReason?: string;
  /** Warnings when a requested lay attempt is refused. */
  layWarnings?: string[];
  sheetsUsed: number;
  sheetsWithoutReuse: number;
  sheetsSaved: number;
  /** True waste only: scrap plus kerf. Kept spares are not waste. */
  wastePercent: number;
  /** True waste area in m2 (scrap + kerf). */
  wasteAreaM2?: number;
  roofAreaM2: number;
  orderedAreaM2: number;
  reusedPieceCount: number;
  /** Kept pieces that are not used on this roof (spares). */
  keptOffcutCount: number;
  /** Offcuts kept for the next face in the install chain. */
  keptForNextFaceCount?: number;
  /** Offcuts kept for same-day reuse, not on the next face. */
  keptForSameDayCount?: number;
  /** Offcuts held as spares. Spares are kept, not waste. */
  keptSpareCount?: number;
  /** Total length of kept spares, metres. */
  keptSpareLm?: number;
  /** Total area of kept spares, m2. */
  keptSpareAreaM2?: number;
  scrapCount: number;
  /** Scrap area in m2, separate from kept spares. */
  scrapAreaM2?: number;
  sheets: OffcutPlanSheet[];
  offcuts: OffcutPlanOffcut[];
  balance: OffcutPlanBalance;
  sheetColorByFace: Record<string, string>;
  flashingNotice: string;
  limits: string[];
  /** Face order with lay direction, starting face first. */
  installSequence?: OffcutPlanInstallStep[];
  /** Hip offcut carries between faces, in install order. */
  chainLinks?: OffcutPlanChainLink[];
  /** Colour-coded mother blocks and the offcut blocks cut from them. */
  offcutSections?: OffcutPlanSection[];
  startFaceCode?: string;
}
