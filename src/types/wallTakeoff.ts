import type { WallFacetKind, WallCladdingType } from './exactRoofing';

/** Layout and take-off result shapes shared by the wall engine, order pack and quote. */

export interface WallLayoutPiece {
  id: string;
  faceId: string;
  faceCode: string;
  profileId: string;
  /** Course row (horizontal cladding) or column index (vertical cladding). */
  courseIndex: number;
  /** Band extent across the face, metres (the board or sheet width). */
  bandStartM: number;
  bandEndM: number;
  /** Extent along the run, metres (u for horizontal, v for vertical). */
  runStartM: number;
  runEndM: number;
  /** Cut length of this piece, metres. */
  lengthM: number;
  /** Source stock sheet length, mm. */
  stockLengthMm: number;
  isOffcut: boolean;
  offcutFromFaceCode?: string;
  /** Source parent sheet number in the shared pool. */
  sourceSheetNumber?: number;
  /** Source parent sheet colour, used by the 3D sheet view. */
  sourceSheetColor?: string;
}

export interface WallSheetOrderLine {
  lengthMm: number;
  count: number;
}

export interface WallFaceLayout {
  faceId: string;
  faceCode: string;
  profileId: string;
  profileName: string;
  direction: 'horizontal' | 'vertical';
  clothWidthMm: number;
  grossAreaM2: number;
  netAreaM2: number;
  pieces: WallLayoutPiece[];
  sheetOrder: WallSheetOrderLine[];
  sheetCount: number;
  orderedLm: number;
  netLm: number;
  offcutLm: number;
  reusedOffcutLm: number;
  wastePercent: number;
}

export interface WallProfileLayoutSummary {
  profileId: string;
  profileName: string;
  faceCodes: string[];
  sheetOrder: WallSheetOrderLine[];
  sheetCount: number;
  orderedLm: number;
  netLm: number;
  offcutLm: number;
  reusedOffcutLm: number;
  wastePercent: number;
  netAreaM2: number;
}

export interface WallLayoutResult {
  faces: WallFaceLayout[];
  profileSummaries: WallProfileLayoutSummary[];
  totals: {
    faces: number;
    netAreaM2: number;
    sheetCount: number;
    orderedLm: number;
    netLm: number;
    offcutLm: number;
    reusedOffcutLm: number;
    wastePercent: number;
  };
}

export interface WallFlashingLm {
  baseLm: number;
  headLm: number;
  cornerLm: number;
  jambLm: number;
  openingHeadLm: number;
  parapetCopingLm: number;
  totalLm: number;
}

export interface WallFaceTakeoff {
  faceId: string;
  faceCode: string;
  name: string;
  kind: WallFacetKind;
  claddingType: WallCladdingType;
  profileId: string;
  profileName: string;
  lengthM: number;
  heightM: number;
  bottomZ: number;
  topZ: number;
  grossAreaM2: number;
  openingsAreaM2: number;
  netAreaM2: number;
  sheetCount: number;
  orderedLm: number;
  sheetOrder: WallSheetOrderLine[];
  offcutLm: number;
  reusedOffcutLm: number;
  wastePercent: number;
  flashings: WallFlashingLm;
  battensLm: number;
  cavityM2: number;
  underlayM2: number;
  fixingsCount: number;
  battenFixingsCount: number;
}

export interface WallProfileTakeoffSummary {
  profileId: string;
  profileName: string;
  supplier: string;
  category: string;
  finish: string;
  colourName: string;
  faceCodes: string[];
  netAreaM2: number;
  sheetCount: number;
  orderedLm: number;
  orderedAreaM2: number;
  sheetOrder: WallSheetOrderLine[];
  offcutLm: number;
  reusedOffcutLm: number;
  wastePercent: number;
  flashings: WallFlashingLm;
  battensLm: number;
  cavityM2: number;
  underlayM2: number;
  underlayRolls: number;
  fixingsCount: number;
  battenFixingsCount: number;
  fixingsBoxes: number;
  pricePerLm: number;
  flashingRatePerLm: number;
  battenRatePerLm: number;
  cavityRatePerM2: number;
}

export interface WallTakeoffResult {
  faces: WallFaceTakeoff[];
  profileSummaries: WallProfileTakeoffSummary[];
  layout: WallLayoutResult;
  totals: {
    faces: number;
    grossAreaM2: number;
    openingsAreaM2: number;
    netAreaM2: number;
    sheetCount: number;
    orderedLm: number;
    offcutLm: number;
    reusedOffcutLm: number;
    wastePercent: number;
    flashings: WallFlashingLm;
    battensLm: number;
    cavityM2: number;
    underlayM2: number;
    underlayRolls: number;
    fixingsCount: number;
    battenFixingsCount: number;
    fixingsBoxes: number;
  };
}
