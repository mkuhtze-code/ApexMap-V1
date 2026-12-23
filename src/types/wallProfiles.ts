import type { WallCladdingType } from './exactRoofing';
import type { OffcutLayRule } from './offcutPlan';

/**
 * Supplier and profile library.
 *
 * One library serves roof and wall profiles. It lives in the shared pricing
 * catalogue row (optional `wallProfiles` and `profileSuppliers` fields), so no
 * database migration is needed. Every value is editable in the app.
 */

export type WallProfileCategory =
  | 'horizontal_weatherboard'
  | 'longrun_tray'
  | 'extruded_aluminium'
  | 'panel'
  | 'other';

export type WallProfileFinish = 'powder_coat' | 'anodised' | 'paint';

export type WallCladdingDirection = 'horizontal' | 'vertical';

export type ProfileApplication = 'roof' | 'wall' | 'both';

export type RoofProfileFamilyKey = 'corrugate' | 'trapezoidal' | 'standing_seam';

/** A supplier the owner buys profiles from. Contact details are plain text. */
export interface SupplierContact {
  id: string;
  name: string;
  contactName: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  /** True for the starter supplier rows. They stay editable. */
  isDefault?: boolean;
  updatedAt?: string;
}

export interface WallProfile {
  id: string;
  name: string;
  supplier: string;
  /** Link to the supplier record in the library. */
  supplierId?: string;
  category: WallProfileCategory;
  /** Roof, wall, or both. One profile record can serve both. */
  application: ProfileApplication;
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
  /** Stock or coil lengths the supplier offers, mm. Empty = form to cut length. */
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
  /** True for the built-in default profiles. They stay editable. */
  isDefault?: boolean;
  updatedAt?: string;

  // ---- Roof lay and offcut values read by the shared engine ----
  /** Which job roof family this profile serves, when used on a roof. */
  roofFamily?: RoofProfileFamilyKey;
  /** Plain hidden-fixing switch. On = first full sheet at one end, one way, no back-lay. */
  hiddenFixing: boolean;
  /** Lay rule stored on the profile record. Kept in step with hiddenFixing. */
  layRule: OffcutLayRule;
  /** Whether back-lay from a full sheet is allowed. Always false when hidden fixing is on. */
  backLayAllowed: boolean;
  /** Whether a remnant may be turned 180 degrees. */
  turn180Allowed: boolean;
  /** Saw or shear kerf per cut, mm. */
  kerfMm: number;
  /** Smallest kept offcut length, mm. */
  minKeepLengthMm: number;
  /** Smallest kept offcut width, mm. */
  minKeepWidthMm: number;
  /** Price book rows linked to this profile. */
  priceBookItemIds?: string[];
}

export const WALL_PROFILE_CATEGORY_LABELS: Record<WallProfileCategory, string> = {
  horizontal_weatherboard: 'Horizontal Weatherboard',
  longrun_tray: 'Long-Run Metal Roof / Tray',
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

export const PROFILE_APPLICATION_OPTIONS: ProfileApplication[] = ['roof', 'wall', 'both'];

export const PROFILE_APPLICATION_LABELS: Record<ProfileApplication, string> = {
  roof: 'Roof',
  wall: 'Wall',
  both: 'Roof and wall'
};

export const ROOF_FAMILY_OPTIONS: RoofProfileFamilyKey[] = [
  'corrugate',
  'trapezoidal',
  'standing_seam'
];

export const ROOF_FAMILY_LABELS: Record<RoofProfileFamilyKey, string> = {
  corrugate: 'Corrugate',
  trapezoidal: 'Trapezoidal',
  standing_seam: 'Standing seam / tray'
};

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
export const DEFAULT_ROOF_PROFILE_IDS = {
  corrugate: 'rp-default-corrugate',
  standing_seam: 'rp-default-standing-seam',
  trapezoidal: 'rp-default-trapezoidal'
} as const;

export const DEFAULT_PROFILE_SUPPLIERS: SupplierContact[] = [
  {
    id: 'sup-standard-nz',
    name: 'Standard NZ',
    contactName: '',
    phone: '',
    email: '',
    address: '',
    notes: 'Starter supplier for the default profiles. Edit it or add your own supplier.',
    isDefault: true
  },
  {
    id: 'sup-sample',
    name: 'Sample supplier',
    contactName: '',
    phone: '',
    email: '',
    address: '',
    notes: 'Starter sample supplier. Replace with your supplier details.',
    isDefault: true
  }
];

function stamp(): string {
  return new Date().toISOString();
}

export function createDefaultWallProfiles(): WallProfile[] {
  const d = NZ_WALL_CLADDING_DEFAULTS;
  const now = stamp();
  return [
    {
      id: DEFAULT_WALL_PROFILE_ID,
      name: 'NZ Weatherboard 150 (default)',
      supplier: 'Standard NZ',
      supplierId: 'sup-standard-nz',
      category: 'horizontal_weatherboard',
      application: 'wall',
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
      isDefault: true,
      hiddenFixing: false,
      layRule: 'long_run',
      backLayAllowed: true,
      turn180Allowed: false,
      kerfMm: 0,
      minKeepLengthMm: 300,
      minKeepWidthMm: 300,
      priceBookItemIds: [],
      updatedAt: now
    },
    {
      id: 'wp-sample-tray-corrugate-762',
      name: 'Long-Run Corrugate Tray 762 (sample)',
      supplier: 'Sample supplier',
      supplierId: 'sup-sample',
      category: 'longrun_tray',
      application: 'both',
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
      hiddenFixing: false,
      layRule: 'long_run',
      backLayAllowed: true,
      turn180Allowed: true,
      kerfMm: 0,
      minKeepLengthMm: 300,
      minKeepWidthMm: 300,
      priceBookItemIds: [],
      updatedAt: now
    },
    {
      id: DEFAULT_ROOF_PROFILE_IDS.corrugate,
      name: 'Corrugate 762 (default)',
      supplier: 'Standard NZ',
      supplierId: 'sup-standard-nz',
      category: 'longrun_tray',
      application: 'both',
      claddingType: 'profiled_metal',
      direction: 'vertical',
      coverWidthMm: 762,
      sheetThicknessMm: 0.55,
      courseHeightMm: 762,
      ribHeightMm: 16.5,
      ribCentresMm: 76.2,
      stockLengthsMm: [],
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
      note: 'Default corrugate roof profile. Formed to cut length until you add stock or coil lengths.',
      isDefault: true,
      roofFamily: 'corrugate',
      hiddenFixing: false,
      layRule: 'long_run',
      backLayAllowed: true,
      turn180Allowed: true,
      kerfMm: 3,
      minKeepLengthMm: 300,
      minKeepWidthMm: 300,
      priceBookItemIds: [],
      updatedAt: now
    },
    {
      id: DEFAULT_ROOF_PROFILE_IDS.standing_seam,
      name: 'Standing Seam 38mm (default)',
      supplier: 'Standard NZ',
      supplierId: 'sup-standard-nz',
      category: 'longrun_tray',
      application: 'both',
      claddingType: 'profiled_metal',
      direction: 'vertical',
      coverWidthMm: 762,
      sheetThicknessMm: 0.55,
      courseHeightMm: 762,
      ribHeightMm: 38,
      ribCentresMm: 450,
      stockLengthsMm: [],
      endLapMm: 150,
      finish: 'powder_coat',
      colourName: 'Vitor+ Slate',
      colourHex: '#4d5358',
      roughness: 0.34,
      metalness: 0.58,
      cavityDepthMm: d.cavityDepthMm,
      battenWidthMm: d.battenWidthMm,
      battenDepthMm: d.battenDepthMm,
      battenCentresMm: d.battenCentresMm,
      underlay: true,
      fixingsPerM2: 6,
      cornerFlashingMm: 100,
      baseFlashingMm: 100,
      headFlashingMm: 100,
      jambFlashingMm: 80,
      pricePerLm: 34.5,
      flashingRatePerLm: 24,
      battenRatePerLm: 4.2,
      cavityRatePerM2: 6.5,
      wasteAllowancePercent: 3,
      note: 'Default hidden-fixing tray profile. First full sheet at one end, one direction, no back-lay.',
      isDefault: true,
      roofFamily: 'standing_seam',
      hiddenFixing: true,
      layRule: 'hidden_fixing',
      backLayAllowed: false,
      turn180Allowed: false,
      kerfMm: 3,
      minKeepLengthMm: 300,
      minKeepWidthMm: 300,
      priceBookItemIds: [],
      updatedAt: now
    },
    {
      id: DEFAULT_ROOF_PROFILE_IDS.trapezoidal,
      name: 'Trapezoidal 5-Rib (default)',
      supplier: 'Standard NZ',
      supplierId: 'sup-standard-nz',
      category: 'longrun_tray',
      application: 'both',
      claddingType: 'profiled_metal',
      direction: 'vertical',
      coverWidthMm: 762,
      sheetThicknessMm: 0.55,
      courseHeightMm: 762,
      ribHeightMm: 27,
      ribCentresMm: 152,
      stockLengthsMm: [],
      endLapMm: 150,
      finish: 'powder_coat',
      colourName: 'Gull Grey',
      colourHex: '#b6b4aa',
      roughness: 0.4,
      metalness: 0.5,
      cavityDepthMm: d.cavityDepthMm,
      battenWidthMm: d.battenWidthMm,
      battenDepthMm: d.battenDepthMm,
      battenCentresMm: d.battenCentresMm,
      underlay: true,
      fixingsPerM2: 8,
      cornerFlashingMm: 100,
      baseFlashingMm: 100,
      headFlashingMm: 100,
      jambFlashingMm: 80,
      pricePerLm: 28.5,
      flashingRatePerLm: 24,
      battenRatePerLm: 4.2,
      cavityRatePerM2: 6.5,
      wasteAllowancePercent: 3,
      note: 'Default long-run trapezoidal roof profile. Back-lay from a full sheet is allowed.',
      isDefault: true,
      roofFamily: 'trapezoidal',
      hiddenFixing: false,
      layRule: 'long_run',
      backLayAllowed: true,
      turn180Allowed: false,
      kerfMm: 3,
      minKeepLengthMm: 300,
      minKeepWidthMm: 300,
      priceBookItemIds: [],
      updatedAt: now
    }
  ];
}

export function normaliseSupplierContact(input: Partial<SupplierContact>): SupplierContact {
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const name = text(input.name) || 'New Supplier';
  const clean = (v: string) => v.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase();
  return {
    id: text(input.id) || `sup-${clean(name)}-${Date.now().toString(36)}`,
    name,
    contactName: text(input.contactName),
    phone: text(input.phone),
    email: text(input.email),
    address: text(input.address),
    notes: text(input.notes),
    isDefault: Boolean(input.isDefault),
    updatedAt: input.updatedAt || new Date().toISOString()
  };
}

/** Fill missing or bad fields with safe starting values. */
export function normaliseWallProfile(input: Partial<WallProfile>): WallProfile {
  const base = createDefaultWallProfiles()[0];
  const num = (v: unknown, fallback: number, min = 0, max = Number.POSITIVE_INFINITY): number => {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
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
  const stockLengthsMm = Array.from(
    new Set(
      stockIn
        .map((n) => Number(n))
        .filter((n) => Number.isFinite(n) && n >= 300 && n <= 20000)
        .map((n) => Math.round(n))
    )
  ).sort((a, b) => a - b);
  const cover = num(input.coverWidthMm, base.coverWidthMm, 20);
  const isTray = category === 'longrun_tray';
  const ribH = num(input.ribHeightMm, 0);
  const ribC = num(input.ribCentresMm, 0);
  const roofFamily: RoofProfileFamilyKey | undefined = ROOF_FAMILY_OPTIONS.includes(
    input.roofFamily as RoofProfileFamilyKey
  )
    ? (input.roofFamily as RoofProfileFamilyKey)
    : undefined;
  const application: ProfileApplication = PROFILE_APPLICATION_OPTIONS.includes(
    input.application as ProfileApplication
  )
    ? (input.application as ProfileApplication)
    : roofFamily
    ? 'both'
    : category === 'longrun_tray'
    ? 'both'
    : 'wall';
  const supplierName = String(input.supplier || '').trim();
  const matchedSupplier = DEFAULT_PROFILE_SUPPLIERS.find(
    (s) => s.name.toLowerCase() === supplierName.toLowerCase()
  );
  const supplierId = input.supplierId
    ? String(input.supplierId)
    : matchedSupplier?.id;
  // Hidden fixing is the plain owner switch. Lay rule and back-lay follow it.
  const hiddenFixing =
    typeof input.hiddenFixing === 'boolean'
      ? input.hiddenFixing
      : input.layRule === 'hidden_fixing';
  const layRule: OffcutLayRule = hiddenFixing ? 'hidden_fixing' : 'long_run';
  const backLayAllowed = hiddenFixing
    ? false
    : typeof input.backLayAllowed === 'boolean'
    ? input.backLayAllowed
    : true;
  const kerfRaw = num(input.kerfMm, base.kerfMm, 0, 30);
  const kerfMm = Math.round(kerfRaw * 10) / 10;
  const minKeepLengthMm = Math.round(num(input.minKeepLengthMm, 300, 0, 2000));
  const minKeepWidthMm = Math.round(num(input.minKeepWidthMm, 300, 0, 2000));
  const priceBookItemIds = Array.isArray(input.priceBookItemIds)
    ? Array.from(new Set(input.priceBookItemIds.map((v) => String(v).trim()).filter(Boolean)))
    : [];
  return {
    id: String(input.id || `wp-${Date.now().toString(36)}`),
    name: String(input.name || 'New Profile').trim(),
    supplier: supplierName,
    ...(supplierId ? { supplierId } : {}),
    category,
    application,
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
    stockLengthsMm,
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
    isSample: Boolean(input.isSample) || undefined,
    isDefault: Boolean(input.isDefault) || undefined,
    updatedAt: input.updatedAt || new Date().toISOString(),
    ...(roofFamily ? { roofFamily } : {}),
    hiddenFixing,
    layRule,
    backLayAllowed,
    turn180Allowed: hiddenFixing
      ? false
      : typeof input.turn180Allowed === 'boolean'
      ? input.turn180Allowed
      : false,
    kerfMm,
    minKeepLengthMm,
    minKeepWidthMm,
    ...(priceBookItemIds.length > 0 ? { priceBookItemIds } : {})
  };
}
