import type { WallCladdingType } from './exactRoofing';

/**
 * Wall cladding profile library.
 *
 * One profile holds every number the 3D wall, the sheet layout and the wall
 * take-off need. Profiles live in the shared pricing catalogue row, in a new
 * optional `wallProfiles` field, so no database migration is needed.
 */

export type WallProfileCategory =
  | 'horizontal_weatherboard'
  | 'longrun_tray'
  | 'extruded_aluminium'
  | 'panel'
  | 'other';

export type WallProfileFinish = 'powder_coat' | 'anodised' | 'paint';

export type WallCladdingDirection = 'horizontal' | 'vertical';

export interface WallProfile {
  id: string;
  name: string;
  supplier: string;
  category: WallProfileCategory;
  /** Legacy cladding type used for colour fallback and older screens. */
  claddingType: WallCladdingType;
  /** Horizontal boards/courses or vertical long-run sheets. */
  direction: WallCladdingDirection;
  /** Effective cover of one board (horizontal) or sheet (vertical), mm. */
  coverWidthMm: number;
  /** Sheet or board thickness, mm. */
  sheetThicknessMm: number;
  /** Board course height for horizontal cladding, mm. */
  courseHeightMm: number;
  /** Rib or board face step depth, mm. */
  ribHeightMm: number;
  /** Rib centres for tray profiles, mm (0 when not ribbed). */
  ribCentresMm: number;
  /** Stock lengths the supplier offers, mm. */
  stockLengthsMm: number[];
  /** End lap between sheets on the same course, mm. */
  endLapMm: number;
  finish: WallProfileFinish;
  colourName: string;
  colourHex: string;
  roughness: number;
  metalness: number;
  /** Cavity depth behind the battens, mm. */
  cavityDepthMm: number;
  battenWidthMm: number;
  battenDepthMm: number;
  battenCentresMm: number;
  underlay: boolean;
  fixingsPerM2: number;
  /** Flashing girths, mm. */
  cornerFlashingMm: number;
  baseFlashingMm: number;
  headFlashingMm: number;
  jambFlashingMm: number;
  /** Supplier cost rates used by the quote (NZD). */
  pricePerLm: number;
  flashingRatePerLm: number;
  battenRatePerLm: number;
  cavityRatePerM2: number;
  wasteAllowancePercent: number;
  note?: string;
  /** True for starter profiles the owner has not confirmed yet. */
  isSample?: boolean;
  updatedAt?: string;
}

export const WALL_PROFILE_CATEGORY_LABELS: Record<WallProfileCategory, string> = {
  horizontal_weatherboard: 'Horizontal Weatherboard',
  longrun_tray: 'Long-Run Metal Tray',
  extruded_aluminium: 'Extruded Aluminium Cladding',
  panel: 'Panel / Sheet',
  other: 'Other'
};

export const WALL_PROFILE_FINISH_LABELS: Record<WallProfileFinish, string> = {
  powder_coat: 'Powder Coat',
  anodised: 'Anodised',
  paint: 'Paint'
};

export const WALL_PROFILE_FINISH_OPTIONS: WallProfileFinish[] = [
  'powder_coat',
  'anodised',
  'paint'
];

export const WALL_PROFILE_CATEGORY_OPTIONS: WallProfileCategory[] = [
  'horizontal_weatherboard',
  'longrun_tray',
  'extruded_aluminium',
  'panel',
  'other'
];

/** Owner-agreed New Zealand starting values. Every one is editable in the app. */
export const NZ_WALL_CLADDING_DEFAULTS = {
  weatherboardCoverMm: 150,
  weatherboardThicknessMm: 18,
  weatherboardStockLengthsMm: [4800],
  cavityDepthMm: 20,
  battenWidthMm: 45,
  battenDepthMm: 20,
  battenCentresMm: 600
} as const;

export const DEFAULT_WALL_PROFILE_ID = 'wp-nz-weatherboard-150';

function stamp(): string {
  return new Date().toISOString();
}

export function createDefaultWallProfiles(): WallProfile[] {
  const d = NZ_WALL_CLADDING_DEFAULTS;
  return [
    {
      id: DEFAULT_WALL_PROFILE_ID,
      name: 'NZ Weatherboard 150 (default)',
      supplier: 'Standard NZ',
      category: 'horizontal_weatherboard',
      claddingType: 'weatherboard',
      direction: 'horizontal',
      coverWidthMm: d.weatherboardCoverMm,
      sheetThicknessMm: d.weatherboardThicknessMm,
      courseHeightMm: d.weatherboardCoverMm,
      ribHeightMm: 12,
      ribCentresMm: 0,
      stockLengthsMm: [...d.weatherboardStockLengthsMm],
      endLapMm: 50,
      finish: 'paint',
      colourName: 'Warm White',
      colourHex: '#e7e2d6',
      roughness: 0.72,
      metalness: 0.03,
      cavityDepthMm: d.cavityDepthMm,
      battenWidthMm: d.battenWidthMm,
      battenDepthMm: d.battenDepthMm,
      battenCentresMm: d.battenCentresMm,
      underlay: true,
      fixingsPerM2: 14,
      cornerFlashingMm: 100,
      baseFlashingMm: 100,
      headFlashingMm: 100,
      jambFlashingMm: 80,
      pricePerLm: 14.5,
      flashingRatePerLm: 18,
      battenRatePerLm: 4.2,
      cavityRatePerM2: 6.5,
      wasteAllowancePercent: 5,
      note: 'Default when the job is roof only. Values are standard NZ starting points and can be edited.',
      updatedAt: stamp()
    },
    {
      id: 'wp-sample-linea-150',
      name: 'Bevel Weatherboard 150 (sample)',
      supplier: 'Sample supplier',
      category: 'horizontal_weatherboard',
      claddingType: 'weatherboard',
      direction: 'horizontal',
      coverWidthMm: 150,
      sheetThicknessMm: 18,
      courseHeightMm: 150,
      ribHeightMm: 16,
      ribCentresMm: 0,
      stockLengthsMm: [4800, 5400],
      endLapMm: 50,
      finish: 'paint',
      colourName: 'Jasper',
      colourHex: '#3f4a46',
      roughness: 0.74,
      metalness: 0.03,
      cavityDepthMm: d.cavityDepthMm,
      battenWidthMm: d.battenWidthMm,
      battenDepthMm: d.battenDepthMm,
      battenCentresMm: d.battenCentresMm,
      underlay: true,
      fixingsPerM2: 14,
      cornerFlashingMm: 90,
      baseFlashingMm: 90,
      headFlashingMm: 90,
      jambFlashingMm: 80,
      pricePerLm: 26,
      flashingRatePerLm: 20,
      battenRatePerLm: 4.2,
      cavityRatePerM2: 6.5,
      wasteAllowancePercent: 5,
      note: 'Starter sample. Replace with the owner supplier price file.',
      isSample: true,
      updatedAt: stamp()
    },
    {
      id: 'wp-sample-tray-corrugate-762',
      name: 'Long-Run Corrugate Tray 762 (sample)',
      supplier: 'Sample supplier',
      category: 'longrun_tray',
      claddingType: 'profiled_metal',
      direction: 'vertical',
      coverWidthMm: 762,
      sheetThicknessMm: 0.55,
      courseHeightMm: 762,
      ribHeightMm: 16.5,
      ribCentresMm: 76.2,
      stockLengthsMm: [3000, 4800, 6000],
      endLapMm: 150,
      finish: 'powder_coat',
      colourName: 'FlaxPod',
      colourHex: '#3b3f3e',
      roughness: 0.36,
      metalness: 0.55,
      cavityDepthMm: d.cavityDepthMm,
      battenWidthMm: d.battenWidthMm,
      battenDepthMm: d.battenDepthMm,
      battenCentresMm: d.battenCentresMm,
      underlay: true,
      fixingsPerM2: 8.5,
      cornerFlashingMm: 100,
      baseFlashingMm: 100,
      headFlashingMm: 100,
      jambFlashingMm: 80,
      pricePerLm: 24,
      flashingRatePerLm: 24,
      battenRatePerLm: 4.2,
      cavityRatePerM2: 6.5,
      wasteAllowancePercent: 3,
      note: 'Starter sample. Replace with the owner supplier price file.',
      isSample: true,
      updatedAt: stamp()
    },
    {
      id: 'wp-sample-tray-trapezoidal-760',
      name: 'Long-Run Trapezoidal Tray 760 (sample)',
      supplier: 'Sample supplier',
      category: 'longrun_tray',
      claddingType: 'profiled_metal',
      direction: 'vertical',
      coverWidthMm: 760,
      sheetThicknessMm: 0.55,
      courseHeightMm: 760,
      ribHeightMm: 27,
      ribCentresMm: 152,
      stockLengthsMm: [3000, 4800, 6000],
      endLapMm: 150,
      finish: 'powder_coat',
      colourName: 'FlaxPod',
      colourHex: '#3b3f3e',
      roughness: 0.36,
      metalness: 0.55,
      cavityDepthMm: d.cavityDepthMm,
      battenWidthMm: d.battenWidthMm,
      battenDepthMm: d.battenDepthMm,
      battenCentresMm: 900,
      underlay: true,
      fixingsPerM2: 6.5,
      cornerFlashingMm: 100,
      baseFlashingMm: 100,
      headFlashingMm: 100,
      jambFlashingMm: 80,
      pricePerLm: 28,
      flashingRatePerLm: 24,
      battenRatePerLm: 4.2,
      cavityRatePerM2: 6.5,
      wasteAllowancePercent: 3,
      note: 'Starter sample. Replace with the owner supplier price file.',
      isSample: true,
      updatedAt: stamp()
    },
    {
      id: 'wp-sample-sculptform',
      name: 'Sculptform Extruded Aluminium (sample)',
      supplier: 'Sculptform',
      category: 'extruded_aluminium',
      claddingType: 'profiled_metal',
      direction: 'horizontal',
      coverWidthMm: 100,
      sheetThicknessMm: 2,
      courseHeightMm: 100,
      ribHeightMm: 38,
      ribCentresMm: 0,
      stockLengthsMm: [4800, 6000],
      endLapMm: 0,
      finish: 'anodised',
      colourName: 'Clear Anodised',
      colourHex: '#b9bec1',
      roughness: 0.3,
      metalness: 0.82,
      cavityDepthMm: d.cavityDepthMm,
      battenWidthMm: d.battenWidthMm,
      battenDepthMm: d.battenDepthMm,
      battenCentresMm: d.battenCentresMm,
      underlay: true,
      fixingsPerM2: 10,
      cornerFlashingMm: 100,
      baseFlashingMm: 100,
      headFlashingMm: 100,
      jambFlashingMm: 80,
      pricePerLm: 48,
      flashingRatePerLm: 36,
      battenRatePerLm: 4.2,
      cavityRatePerM2: 6.5,
      wasteAllowancePercent: 7,
      note: 'Sample only. Load the Sculptform supplier file to set real cover, depth and price.',
      isSample: true,
      updatedAt: stamp()
    },
    {
      id: 'wp-sample-nuwall',
      name: 'Nu-Wall Interlocking Aluminium (sample)',
      supplier: 'Nu-Wall',
      category: 'extruded_aluminium',
      claddingType: 'profiled_metal',
      direction: 'horizontal',
      coverWidthMm: 150,
      sheetThicknessMm: 1.6,
      courseHeightMm: 150,
      ribHeightMm: 28,
      ribCentresMm: 0,
      stockLengthsMm: [4800, 6000],
      endLapMm: 0,
      finish: 'powder_coat',
      colourName: 'Slate Grey',
      colourHex: '#565b60',
      roughness: 0.42,
      metalness: 0.62,
      cavityDepthMm: d.cavityDepthMm,
      battenWidthMm: d.battenWidthMm,
      battenDepthMm: d.battenDepthMm,
      battenCentresMm: d.battenCentresMm,
      underlay: true,
      fixingsPerM2: 9,
      cornerFlashingMm: 100,
      baseFlashingMm: 100,
      headFlashingMm: 100,
      jambFlashingMm: 80,
      pricePerLm: 42,
      flashingRatePerLm: 34,
      battenRatePerLm: 4.2,
      cavityRatePerM2: 6.5,
      wasteAllowancePercent: 7,
      note: 'Sample only. Load the Nu-Wall supplier file to set real cover, depth and price.',
      isSample: true,
      updatedAt: stamp()
    }
  ];
}

/** Fill missing or bad fields with safe starting values. */
export function normaliseWallProfile(input: Partial<WallProfile>): WallProfile {
  const base = createDefaultWallProfiles()[0];
  const num = (v: unknown, fallback: number, min = 0): number => {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) && n >= min ? n : fallback;
  };
  const category: WallProfileCategory = WALL_PROFILE_CATEGORY_OPTIONS.includes(
    input.category as WallProfileCategory
  )
    ? (input.category as WallProfileCategory)
    : base.category;
  const finish: WallProfileFinish = WALL_PROFILE_FINISH_OPTIONS.includes(
    input.finish as WallProfileFinish
  )
    ? (input.finish as WallProfileFinish)
    : base.finish;
  const direction: WallCladdingDirection =
    input.direction === 'vertical' || input.direction === 'horizontal'
      ? input.direction
      : category === 'longrun_tray'
      ? 'vertical'
      : 'horizontal';
  const stockIn = Array.isArray(input.stockLengthsMm) ? input.stockLengthsMm : [];
  const stockLengthsMm = stockIn
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n) && n >= 300)
    .map((n) => Math.round(n));
  const cover = num(input.coverWidthMm, base.coverWidthMm, 20);
  // A metal tray with no rib data still needs a real corrugation pitch so the
  // 3D shows ribs and the take-off is sensible.
  const isTray = category === 'longrun_tray';
  const ribH = num(input.ribHeightMm, 0);
  const ribC = num(input.ribCentresMm, 0);
  return {
    id: String(input.id || `wp-${Date.now().toString(36)}`),
    name: String(input.name || 'New Wall Profile').trim(),
    supplier: String(input.supplier || '').trim(),
    category,
    claddingType:
      input.claddingType ||
      (category === 'horizontal_weatherboard'
        ? 'weatherboard'
        : category === 'panel'
        ? 'fibre_cement'
        : 'profiled_metal'),
    direction,
    coverWidthMm: cover,
    sheetThicknessMm: num(input.sheetThicknessMm, base.sheetThicknessMm, 0.1),
    courseHeightMm: num(input.courseHeightMm, direction === 'horizontal' ? cover : cover, 20),
    ribHeightMm: ribH > 0 ? ribH : isTray ? 16 : 0,
    ribCentresMm: ribC > 0 ? ribC : isTray ? 76 : 0,
    stockLengthsMm: stockLengthsMm.length > 0 ? stockLengthsMm : [...base.stockLengthsMm],
    endLapMm: num(input.endLapMm, 0),
    finish,
    colourName: String(input.colourName || base.colourName),
    colourHex: /^#[0-9a-fA-F]{6}$/.test(String(input.colourHex || ''))
      ? String(input.colourHex)
      : base.colourHex,
    roughness: Math.min(1, num(input.roughness, base.roughness)),
    metalness: Math.min(1, num(input.metalness, base.metalness)),
    cavityDepthMm: num(input.cavityDepthMm, NZ_WALL_CLADDING_DEFAULTS.cavityDepthMm),
    battenWidthMm: num(input.battenWidthMm, NZ_WALL_CLADDING_DEFAULTS.battenWidthMm),
    battenDepthMm: num(input.battenDepthMm, NZ_WALL_CLADDING_DEFAULTS.battenDepthMm),
    battenCentresMm: num(input.battenCentresMm, NZ_WALL_CLADDING_DEFAULTS.battenCentresMm, 100),
    underlay: input.underlay !== false,
    fixingsPerM2: num(input.fixingsPerM2, 10),
    cornerFlashingMm: num(input.cornerFlashingMm, 100),
    baseFlashingMm: num(input.baseFlashingMm, 100),
    headFlashingMm: num(input.headFlashingMm, 100),
    jambFlashingMm: num(input.jambFlashingMm, 80),
    pricePerLm: num(input.pricePerLm, 0),
    flashingRatePerLm: num(input.flashingRatePerLm, 0),
    battenRatePerLm: num(input.battenRatePerLm, 0),
    cavityRatePerM2: num(input.cavityRatePerM2, 0),
    wasteAllowancePercent: num(input.wasteAllowancePercent, 5),
    note: input.note ? String(input.note) : undefined,
    isSample: Boolean(input.isSample),
    updatedAt: input.updatedAt || new Date().toISOString()
  };
}
