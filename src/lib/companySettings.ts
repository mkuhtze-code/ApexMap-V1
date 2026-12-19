import {
  CoilMaterial,
  ExposureZone,
  JobWorkflowStage,
  OnsiteMaterialOrder,
  ProjectCategory,
  RoofingProfile,
  SiteScheduleEvent,
  WindZone
} from '../types/crm';
import { AppRoleName } from '../types/database';
import {
  CommercialSettings,
  DEFAULT_COMMERCIAL_SETTINGS,
  normalizeCommercialSettings
} from './commercial';
import { canManageCompanySettings, STAGE_ORDER } from './authority';
import {
  DEFAULT_PROPOSAL_PREFERENCES,
  milestonePercentTotal,
  normalizeProposalPreferences,
  ProposalPreferences
} from './proposalPreferences';
import { isSupabaseConfigured, supabase } from './supabase';
import { UserPreferences } from './userPreferences';
import { DEFAULT_SUPPLIERS, normalizeSuppliers, Supplier, supplierBranchNames } from './suppliers';
import {
  DEFAULT_TOOL_SETTINGS,
  normalizeToolSettings,
  ToolSettings,
  validateToolSettings
} from './toolSettings';

export const COMPANY_SETTINGS_STORAGE_KEY = 'archtech_company_settings_v1';
export const COMPANY_SETTINGS_EVENT = 'archtech-company-settings-updated';

export type WorkingDayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export type ScheduleCalendarViewMode = 'week_grid' | 'crew_lanes' | 'list';

export type DefaultProfileFamily = 'Standing Seam' | 'Corrugate' | 'Trapezoidal';

export interface CompanyJobTypeOption {
  id: string;
  label: string;
  category: ProjectCategory;
  isReRoof?: boolean;
  active: boolean;
}

export interface CompanyDeliveryMethod {
  id: string;
  label: string;
  enabled: boolean;
  orderUrgency: OnsiteMaterialOrder['urgency'];
  carrierHint: string;
  defaultLeadDays: number;
  requiresCraneBooking: boolean;
  requiresAccessNote: boolean;
}

export interface CompanyScheduleEventTypeOption {
  id: SiteScheduleEvent['type'];
  label: string;
  active: boolean;
}

export interface BusinessBankAccount {
  accountName: string;
  bankName: string;
  branch: string;
  accountNumber: string;
  suffix: string;
  paymentReference: string;
}

/** Business details printed on quotes, proposals, orders and PDFs. Blank fields stay hidden. */
export interface BusinessDetails {
  legalName: string;
  nzbn: string;
  gstNumber: string;
  address: string;
  phone: string;
  email: string;
  /** Custom logo data URL or link. Blank keeps the existing Archtech logo. */
  logoUrl: string;
  bankAccount: BusinessBankAccount;
  paymentTerms: string;
}

export const DEFAULT_PAYMENT_TERMS =
  'Payment due on the dates shown in the payment schedule.';

export const DEFAULT_BUSINESS_DETAILS: BusinessDetails = {
  legalName: '',
  nzbn: '',
  gstNumber: '',
  address: '',
  phone: '',
  email: '',
  logoUrl: '',
  bankAccount: {
    accountName: '',
    bankName: '',
    branch: '',
    accountNumber: '',
    suffix: '',
    paymentReference: ''
  },
  paymentTerms: DEFAULT_PAYMENT_TERMS
};

export interface CompanySettings {
  version: number;
  updatedAt: string;
  /** Additive JSON section. Missing values load with safe defaults. */
  businessDetails: BusinessDetails;
  companyProfile: {
    tradeName: string;
    lbpSupervisorName: string;
    lbpNumber: string;
    warrantyYears: number;
    regionsServed: string[];
    defaultRegion: string;
    defaultWindZone: WindZone;
    defaultExposureZone: ExposureZone;
  };
  jobsPipeline: {
    jobTypes: CompanyJobTypeOption[];
    defaultStageOnCreate: JobWorkflowStage;
    visibleBoardColumns: JobWorkflowStage[];
  };
  schedule: {
    workingDays: Record<WorkingDayKey, boolean>;
    dayStart: string;
    dayEnd: string;
    defaultDurationHours: number;
    defaultBufferHours: number;
    defaultView: ScheduleCalendarViewMode;
    crewLabels: string[];
    eventTypes: CompanyScheduleEventTypeOption[];
  };
  rollForming: {
    defaultLeadDays: number;
    maxRunLengthM: number;
    workshopLocation: string;
    coilHandlingNotesDefault: string;
    bookingOffsetDays: number;
    requireRollFormDateBeforeOrderLock: boolean;
  };
  delivery: {
    methods: CompanyDeliveryMethod[];
    defaultMethodId: string;
    defaultSiteAccessNote: string;
  };
  catalogueDefaults: {
    defaultProfile: RoofingProfile;
    defaultMaterial: CoilMaterial;
    defaultSupplier: string;
    /** Colour names offered in job and quote colour pickers. */
    colours: string[];
  };
  /** Suppliers and their branches, lead days and freight. */
  supplierRegister: Supplier[];
  geometryDefaults: {
    defaultPitchDeg: number;
    pitchUnit: 'deg' | 'slope_ratio';
    defaultProfileFamily: DefaultProfileFamily;
    warnStrictE2Pitch: boolean;
  };
  siteDefaults: {
    includeEdgeProtectionDefault: boolean;
    weatherTightSequenceNote: string;
  };
  commercial: CommercialSettings;
  /** Default inclusions, exclusions, payment milestones and terms for proposals. */
  proposal: ProposalPreferences;
  /** Additive per-tool defaults. Missing values load with safe defaults. */
  toolSettings: ToolSettings;
}

export const SUPPLIER_BRANCH_OPTIONS: string[] = [
  'The Roofing Store (Albany)',
  'The Roofing Store (East Tamaki)',
  'The Roofing Store (Highbrook)',
  'The Roofing Store (Hamilton)'
];

export const ORDER_URGENCY_OPTIONS: OnsiteMaterialOrder['urgency'][] = [
  'Standard Delivery',
  'Urgent Same-Day HIAB',
  'Foreman Branch Collection'
];

export const WORKING_DAY_LABELS: { key: WorkingDayKey; shortLabel: string; dayIndex: number }[] = [
  { key: 'mon', shortLabel: 'Mon', dayIndex: 1 },
  { key: 'tue', shortLabel: 'Tue', dayIndex: 2 },
  { key: 'wed', shortLabel: 'Wed', dayIndex: 3 },
  { key: 'thu', shortLabel: 'Thu', dayIndex: 4 },
  { key: 'fri', shortLabel: 'Fri', dayIndex: 5 },
  { key: 'sat', shortLabel: 'Sat', dayIndex: 6 },
  { key: 'sun', shortLabel: 'Sun', dayIndex: 0 }
];

/*
 * Note on remaining static constants outside this pass:
 * - ClientPortal.tsx still carries static warranty brochure copy where not overridden by quote notes.
 * - src/data/initialData.ts keeps static seed automation email copy for initial boot.
 * - LinzAerialModal.tsx keeps per-typology template pitches (skillion/gable/hip/dutch) for aerial seeding.
 */
export function getDefaults(): CompanySettings {
  return {
    version: 1,
    updatedAt: '2026-01-01T00:00:00.000Z',
    businessDetails: {
      ...DEFAULT_BUSINESS_DETAILS,
      bankAccount: { ...DEFAULT_BUSINESS_DETAILS.bankAccount }
    },
    companyProfile: {
      tradeName: 'Archtech Roofing',
      lbpSupervisorName: 'Marcus Kuhtze',
      lbpNumber: 'BP134821',
      warrantyYears: 10,
      regionsServed: [
        'Auckland',
        'Waikato / Hamilton',
        'Bay of Plenty / Tauranga',
        'Northland / Matakana',
        'Queenstown / Wanaka',
        'Wellington'
      ],
      defaultRegion: 'Auckland',
      defaultWindZone: 'High',
      defaultExposureZone: 'Zone C (Medium)'
    },
    jobsPipeline: {
      jobTypes: [
        {
          id: 'new_roof',
          label: 'New roof',
          category: 'New Residential Build',
          isReRoof: false,
          active: true
        },
        {
          id: 're_roof',
          label: 'Re-roof',
          category: 'Residential Re-Roof',
          isReRoof: true,
          active: true
        },
        {
          id: 'cladding',
          label: 'Cladding',
          category: 'Architectural Bespoke',
          isReRoof: false,
          active: true
        },
        {
          id: 'commercial',
          label: 'Commercial',
          category: 'Commercial / Industrial',
          isReRoof: false,
          active: false
        },
        {
          id: 'repair',
          label: 'Repair / other',
          category: 'Repairs & Maintenance',
          isReRoof: false,
          active: true
        }
      ],
      defaultStageOnCreate: 'enquiry_measure',
      visibleBoardColumns: [...STAGE_ORDER]
    },
    schedule: {
      workingDays: {
        mon: true,
        tue: true,
        wed: true,
        thu: true,
        fri: true,
        sat: false,
        sun: false
      },
      dayStart: '07:00',
      dayEnd: '17:00',
      defaultDurationHours: 4,
      defaultBufferHours: 1,
      defaultView: 'week_grid',
      crewLabels: ['Crew Alpha (Seaming)', 'Crew Bravo (Re-Roof)', 'Workshop Rollformer'],
      eventTypes: [
        { id: 'Rollforming Start', label: 'Rollforming Start', active: true },
        { id: 'HIAB Crane Delivery', label: 'HIAB Crane Delivery', active: true },
        { id: 'Scaffold Inspection', label: 'Scaffold Inspection', active: true },
        { id: 'Underlay Dry-In', label: 'Underlay Dry-In', active: true },
        { id: 'Council Inspection', label: 'Council Inspection', active: true },
        { id: 'PS3 Handover', label: 'PS3 Handover', active: true }
      ]
    },
    rollForming: {
      defaultLeadDays: 3,
      maxRunLengthM: 12.5,
      workshopLocation: 'Albany Rollforming Bay',
      coilHandlingNotesDefault:
        'Keep strippable film intact until clip-down. Unload full-length trays with spreader bar.',
      bookingOffsetDays: 2,
      requireRollFormDateBeforeOrderLock: false
    },
    delivery: {
      methods: [
        {
          id: 'standard_truck',
          label: 'Standard Truck Delivery',
          enabled: true,
          orderUrgency: 'Standard Delivery',
          carrierHint: 'TRS Flatbed Logistics',
          defaultLeadDays: 2,
          requiresCraneBooking: false,
          requiresAccessNote: false
        },
        {
          id: 'hiab',
          label: 'HIAB Crane Truck',
          enabled: true,
          orderUrgency: 'Urgent Same-Day HIAB',
          carrierHint: 'Specialist HIAB Crane Carrier',
          defaultLeadDays: 1,
          requiresCraneBooking: true,
          requiresAccessNote: true
        },
        {
          id: 'crane_lift',
          label: 'Dedicated Crane Lift',
          enabled: true,
          orderUrgency: 'Urgent Same-Day HIAB',
          carrierHint: 'Mobile Crane + Traffic Management',
          defaultLeadDays: 2,
          requiresCraneBooking: true,
          requiresAccessNote: true
        },
        {
          id: 'customer_collect',
          label: 'Foreman Branch Collection',
          enabled: true,
          orderUrgency: 'Foreman Branch Collection',
          carrierHint: 'Branch Pickup / Ute Rack',
          defaultLeadDays: 0,
          requiresCraneBooking: false,
          requiresAccessNote: false
        },
        {
          id: 'other',
          label: 'Barge / Remote Freight',
          enabled: false,
          orderUrgency: 'Standard Delivery',
          carrierHint: 'Island / Rural Freight',
          defaultLeadDays: 4,
          requiresCraneBooking: false,
          requiresAccessNote: true
        }
      ],
      defaultMethodId: 'standard_truck',
      defaultSiteAccessNote:
        'Clear 4.2m driveway width and overhead wire clearance verified before tray unload.'
    },
    catalogueDefaults: {
      defaultProfile: 'Archtech Super Seam 38mm',
      defaultMaterial: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
      defaultSupplier: 'The Roofing Store (Albany)',
      colours: [
        'FlaxPod',
        'Ebony',
        'Ironsand',
        'Grey Friars',
        'Titania',
        'Sandstone Grey',
        'Karaka',
        'Gull Grey',
        'New Denim Blue',
        'Weathered Zinc'
      ]
    },
    supplierRegister: DEFAULT_SUPPLIERS.map((s) => ({ ...s, branches: s.branches.map((b) => ({ ...b })) })),
    geometryDefaults: {
      defaultPitchDeg: 22.5,
      pitchUnit: 'deg',
      defaultProfileFamily: 'Standing Seam',
      warnStrictE2Pitch: true
    },
    siteDefaults: {
      includeEdgeProtectionDefault: true,
      weatherTightSequenceNote:
        'Dry-in synthetic underlay and flashings prior to tray clip-down; seal lap zones daily.'
    },
    commercial: { ...DEFAULT_COMMERCIAL_SETTINGS },
    proposal: {
      ...DEFAULT_PROPOSAL_PREFERENCES,
      inclusions: [...DEFAULT_PROPOSAL_PREFERENCES.inclusions],
      exclusions: [...DEFAULT_PROPOSAL_PREFERENCES.exclusions],
      paymentMilestones: DEFAULT_PROPOSAL_PREFERENCES.paymentMilestones.map((m) => ({ ...m }))
    },
    toolSettings: {
      ...DEFAULT_TOOL_SETTINGS,
      quoting: { ...DEFAULT_TOOL_SETTINGS.quoting },
      takeoff: { ...DEFAULT_TOOL_SETTINGS.takeoff },
      ordering: { ...DEFAULT_TOOL_SETTINGS.ordering },
      crm: {
        ...DEFAULT_TOOL_SETTINGS.crm,
        sources: [...DEFAULT_TOOL_SETTINGS.crm.sources]
      },
      numbering: { ...DEFAULT_TOOL_SETTINGS.numbering },
      offcut: {
        ...DEFAULT_TOOL_SETTINGS.offcut,
        profiles: Object.fromEntries(
          Object.entries(DEFAULT_TOOL_SETTINGS.offcut.profiles).map(([key, rule]) => [
            key,
            { ...rule, stockLengthsMm: [...(rule.stockLengthsMm || [])] }
          ])
        )
      }
    }
  };
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Array<infer U>
    ? Array<U>
    : T[K] extends Record<string, unknown>
    ? DeepPartial<T[K]>
    : T[K];
};

function cleanSettingString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

function normalizeBusinessDetails(
  raw: unknown,
  base: BusinessDetails = DEFAULT_BUSINESS_DETAILS
): BusinessDetails {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<BusinessDetails>;
  const bankSrc = (
    src.bankAccount && typeof src.bankAccount === 'object' ? src.bankAccount : {}
  ) as Partial<BusinessBankAccount>;
  return {
    legalName: cleanSettingString(src.legalName, base.legalName),
    nzbn: cleanSettingString(src.nzbn, base.nzbn),
    gstNumber: cleanSettingString(src.gstNumber, base.gstNumber),
    address: cleanSettingString(src.address, base.address),
    phone: cleanSettingString(src.phone, base.phone),
    email: cleanSettingString(src.email, base.email),
    logoUrl: cleanSettingString(src.logoUrl, base.logoUrl),
    bankAccount: {
      accountName: cleanSettingString(bankSrc.accountName, base.bankAccount.accountName),
      bankName: cleanSettingString(bankSrc.bankName, base.bankAccount.bankName),
      branch: cleanSettingString(bankSrc.branch, base.bankAccount.branch),
      accountNumber: cleanSettingString(bankSrc.accountNumber, base.bankAccount.accountNumber),
      suffix: cleanSettingString(bankSrc.suffix, base.bankAccount.suffix),
      paymentReference: cleanSettingString(
        bankSrc.paymentReference,
        base.bankAccount.paymentReference
      )
    },
    paymentTerms: cleanSettingString(src.paymentTerms, base.paymentTerms)
  };
}

function mergeSections(base: CompanySettings, raw: Record<string, unknown>): CompanySettings {
  const bd = raw.businessDetails;
  const cp = (raw.companyProfile || {}) as Partial<CompanySettings['companyProfile']>;
  const jp = (raw.jobsPipeline || {}) as Partial<CompanySettings['jobsPipeline']>;
  const sc = (raw.schedule || {}) as Partial<CompanySettings['schedule']>;
  const rf = (raw.rollForming || {}) as Partial<CompanySettings['rollForming']>;
  const dl = (raw.delivery || {}) as Partial<CompanySettings['delivery']>;
  const cd = (raw.catalogueDefaults || {}) as Partial<CompanySettings['catalogueDefaults']>;
  const gd = (raw.geometryDefaults || {}) as Partial<CompanySettings['geometryDefaults']>;
  const sd = (raw.siteDefaults || {}) as Partial<CompanySettings['siteDefaults']>;
  const cm = (raw.commercial || {}) as Partial<CommercialSettings>;
  const pp = (raw.proposal || {}) as Partial<ProposalPreferences>;
  const nextColours =
    Array.isArray(cd.colours) && cd.colours.length > 0
      ? Array.from(
          new Set(
            cd.colours
              .map((colour) => String(colour).trim())
              .filter(Boolean)
          )
        )
      : base.catalogueDefaults.colours;

  const nextJobTypes =
    Array.isArray(jp.jobTypes) && jp.jobTypes.length > 0
      ? jp.jobTypes.map((jt) => ({
          id: String(jt.id || `type_${Math.random().toString(36).slice(2, 6)}`),
          label: String(jt.label || 'Custom Job'),
          category: (jt.category || 'Architectural Bespoke') as ProjectCategory,
          isReRoof: Boolean(jt.isReRoof),
          active: jt.active !== false
        }))
      : base.jobsPipeline.jobTypes;

  const nextVisibleColumns =
    Array.isArray(jp.visibleBoardColumns)
      ? jp.visibleBoardColumns.filter((col): col is JobWorkflowStage =>
          STAGE_ORDER.includes(col)
        )
      : base.jobsPipeline.visibleBoardColumns;

  const nextMethods =
    Array.isArray(dl.methods) && dl.methods.length > 0
      ? dl.methods.map((m) => ({
          id: String(m.id || `method_${Math.random().toString(36).slice(2, 6)}`),
          label: String(m.label || 'Delivery'),
          enabled: m.enabled !== false,
          orderUrgency: ORDER_URGENCY_OPTIONS.includes(m.orderUrgency)
            ? m.orderUrgency
            : 'Standard Delivery',
          carrierHint: String(m.carrierHint || ''),
          defaultLeadDays: Number.isFinite(Number(m.defaultLeadDays))
            ? Math.max(0, Number(m.defaultLeadDays))
            : 2,
          requiresCraneBooking: Boolean(m.requiresCraneBooking),
          requiresAccessNote: Boolean(m.requiresAccessNote)
        }))
      : base.delivery.methods;

  const nextEventTypes =
    Array.isArray(sc.eventTypes) && sc.eventTypes.length > 0
      ? sc.eventTypes.map((et) => ({
          id: et.id,
          label: String(et.label || et.id),
          active: et.active !== false
        }))
      : base.schedule.eventTypes;

  const nextRegions =
    Array.isArray(cp.regionsServed) && cp.regionsServed.length > 0
      ? cp.regionsServed.map((r) => String(r).trim()).filter(Boolean)
      : base.companyProfile.regionsServed;

  const nextCrewLabels =
    Array.isArray(sc.crewLabels)
      ? sc.crewLabels.map((c) => String(c).trim()).filter(Boolean)
      : base.schedule.crewLabels;

  return {
    version: typeof raw.version === 'number' ? raw.version : base.version,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : base.updatedAt,
    businessDetails: normalizeBusinessDetails(bd, base.businessDetails),
    companyProfile: {
      ...base.companyProfile,
      ...cp,
      tradeName:
        typeof cp.tradeName === 'string' ? cp.tradeName : base.companyProfile.tradeName,
      warrantyYears: Number.isFinite(Number(cp.warrantyYears))
        ? Number(cp.warrantyYears)
        : base.companyProfile.warrantyYears,
      regionsServed: nextRegions
    },
    jobsPipeline: {
      ...base.jobsPipeline,
      ...jp,
      jobTypes: nextJobTypes,
      visibleBoardColumns:
        nextVisibleColumns.length > 0
          ? nextVisibleColumns
          : (jp.visibleBoardColumns as JobWorkflowStage[]) ?? base.jobsPipeline.visibleBoardColumns
    },
    schedule: {
      ...base.schedule,
      ...sc,
      workingDays: {
        ...base.schedule.workingDays,
        ...(sc.workingDays || {})
      },
      defaultDurationHours: Number.isFinite(Number(sc.defaultDurationHours))
        ? Number(sc.defaultDurationHours)
        : base.schedule.defaultDurationHours,
      defaultBufferHours: Number.isFinite(Number(sc.defaultBufferHours))
        ? Number(sc.defaultBufferHours)
        : base.schedule.defaultBufferHours,
      defaultView:
        sc.defaultView === 'crew_lanes' || sc.defaultView === 'list' || sc.defaultView === 'week_grid'
          ? sc.defaultView
          : base.schedule.defaultView,
      crewLabels: nextCrewLabels,
      eventTypes: nextEventTypes
    },
    rollForming: {
      ...base.rollForming,
      ...rf,
      defaultLeadDays: Number.isFinite(Number(rf.defaultLeadDays))
        ? Number(rf.defaultLeadDays)
        : base.rollForming.defaultLeadDays,
      maxRunLengthM: Number.isFinite(Number(rf.maxRunLengthM))
        ? Number(rf.maxRunLengthM)
        : base.rollForming.maxRunLengthM,
      bookingOffsetDays: Number.isFinite(Number(rf.bookingOffsetDays))
        ? Number(rf.bookingOffsetDays)
        : base.rollForming.bookingOffsetDays,
      requireRollFormDateBeforeOrderLock:
        typeof rf.requireRollFormDateBeforeOrderLock === 'boolean'
          ? rf.requireRollFormDateBeforeOrderLock
          : base.rollForming.requireRollFormDateBeforeOrderLock
    },
    delivery: {
      ...base.delivery,
      ...dl,
      methods: nextMethods,
      defaultMethodId:
        typeof dl.defaultMethodId === 'string' && dl.defaultMethodId
          ? dl.defaultMethodId
          : base.delivery.defaultMethodId
    },
    catalogueDefaults: {
      ...base.catalogueDefaults,
      ...cd,
      defaultSupplier:
        typeof cd.defaultSupplier === 'string' && cd.defaultSupplier.trim()
          ? cd.defaultSupplier.trim()
          : base.catalogueDefaults.defaultSupplier,
      colours: nextColours
    },
    supplierRegister: normalizeSuppliers(
      Array.isArray(raw.supplierRegister) ? raw.supplierRegister : base.supplierRegister
    ),
    geometryDefaults: {
      ...base.geometryDefaults,
      ...gd,
      defaultPitchDeg: Number.isFinite(Number(gd.defaultPitchDeg))
        ? Number(gd.defaultPitchDeg)
        : base.geometryDefaults.defaultPitchDeg,
      pitchUnit:
        gd.pitchUnit === 'slope_ratio' || gd.pitchUnit === 'deg'
          ? gd.pitchUnit
          : base.geometryDefaults.pitchUnit
    },
    siteDefaults: {
      ...base.siteDefaults,
      ...sd
    },
    commercial: normalizeCommercialSettings({ ...base.commercial, ...cm }),
    proposal: normalizeProposalPreferences(pp, base.proposal),
    toolSettings: normalizeToolSettings(raw.toolSettings)
  };
}

export function normalizeCompanySettings(
  input: unknown,
  base: CompanySettings = getDefaults()
): CompanySettings {
  if (!input || typeof input !== 'object') {
    return base;
  }
  return mergeSections(base, input as Record<string, unknown>);
}

function isValidTimeHHMM(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function validateCompanySettings(settings: CompanySettings): {
  ok: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  if (!settings.companyProfile.tradeName.trim()) {
    errors.push('Company trade name is required.');
  }

  if (!settings.businessDetails) {
    errors.push('Business details are missing.');
  } else {
    const bd = settings.businessDetails;
    const email = bd.email.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.push('Business email must be a valid email address.');
    }
    const nzbnDigits = bd.nzbn.replace(/[\s-]/g, '');
    if (nzbnDigits && !/^\d{13}$/.test(nzbnDigits)) {
      errors.push('NZBN must be 13 digits.');
    }
    const logo = bd.logoUrl.trim();
    if (logo) {
      const isImageData = /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,/i.test(logo);
      const isImageUrl = /^https?:\/\//i.test(logo) || logo.startsWith('/');
      if (!isImageData && !isImageUrl) {
        errors.push('Logo must be a PNG, JPG, SVG or WebP image, or an https link.');
      }
      if (isImageData && logo.length > 200000) {
        errors.push('Logo is too large. Use an image under 150 KB.');
      }
    }
  }
  if (
    !Number.isFinite(settings.companyProfile.warrantyYears) ||
    settings.companyProfile.warrantyYears < 1 ||
    settings.companyProfile.warrantyYears > 50
  ) {
    errors.push('Workmanship warranty years must be between 1 and 50.');
  }

  const activeJobTypes = settings.jobsPipeline.jobTypes.filter((jt) => jt.active);
  if (activeJobTypes.length === 0) {
    errors.push('Keep at least one active job type enabled.');
  }
  if (settings.jobsPipeline.visibleBoardColumns.length === 0) {
    errors.push('Select at least one visible board column.');
  }

  const workingCount = Object.values(settings.schedule.workingDays).filter(Boolean).length;
  if (workingCount === 0) {
    errors.push('Enable at least one working day in Schedule settings.');
  }
  if (!isValidTimeHHMM(settings.schedule.dayStart) || !isValidTimeHHMM(settings.schedule.dayEnd)) {
    errors.push('Working day start and end times must be valid HH:MM values.');
  } else if (settings.schedule.dayStart >= settings.schedule.dayEnd) {
    errors.push('Working day end time must be later than start time.');
  }
  if (
    !Number.isFinite(settings.schedule.defaultDurationHours) ||
    settings.schedule.defaultDurationHours <= 0
  ) {
    errors.push('Default schedule block duration must be greater than 0 hours.');
  }

  if (
    !Number.isFinite(settings.rollForming.defaultLeadDays) ||
    settings.rollForming.defaultLeadDays < 0 ||
    settings.rollForming.defaultLeadDays > 60
  ) {
    errors.push('Roll-forming lead time must be between 0 and 60 days.');
  }
  if (
    !Number.isFinite(settings.rollForming.maxRunLengthM) ||
    settings.rollForming.maxRunLengthM < 2 ||
    settings.rollForming.maxRunLengthM > 40
  ) {
    errors.push('Max practical tray run length must be between 2m and 40m.');
  }

  const enabledDeliveryMethods = settings.delivery.methods.filter((m) => m.enabled);
  if (enabledDeliveryMethods.length === 0) {
    errors.push('Enable at least one delivery method.');
  } else if (!enabledDeliveryMethods.some((m) => m.id === settings.delivery.defaultMethodId)) {
    errors.push('Default delivery method must be one of the enabled delivery methods.');
  }

  if (
    !Number.isFinite(settings.geometryDefaults.defaultPitchDeg) ||
    settings.geometryDefaults.defaultPitchDeg < 1 ||
    settings.geometryDefaults.defaultPitchDeg > 65
  ) {
    errors.push('Company default pitch must be between 1° and 65°.');
  }

  const branchNames = new Set<string>();
  settings.supplierRegister.forEach((supplier) => {
    if (!supplier.name.trim()) {
      errors.push('Every supplier needs a name.');
    }
    supplier.branches.forEach((branch) => {
      const key = branch.name.trim().toLowerCase();
      if (!key) {
        errors.push(`Supplier "${supplier.name || 'Unnamed'}" has a branch without a name.`);
      } else if (branchNames.has(key)) {
        errors.push(`Branch name "${branch.name}" is used more than once.`);
      } else {
        branchNames.add(key);
      }
      if (!Number.isFinite(branch.leadTimeDays) || branch.leadTimeDays < 0 || branch.leadTimeDays > 365) {
        errors.push(`Lead time for "${branch.name || 'branch'}" must be between 0 and 365 days.`);
      }
      if (!Number.isFinite(branch.freightNZD) || branch.freightNZD < 0) {
        errors.push(`Freight for "${branch.name || 'branch'}" cannot be negative.`);
      }
    });
  });
  if (!settings.catalogueDefaults.colours.some((colour) => colour.trim())) {
    errors.push('Keep at least one colour in the company colour list.');
  }

  if (settings.proposal) {
    const milestoneTotal = milestonePercentTotal(settings.proposal.paymentMilestones);
    if (Math.abs(milestoneTotal - 100) > 0.01) {
      errors.push(
        `Proposal payment milestones must add up to 100%. They currently add up to ${milestoneTotal}%.`
      );
    }
  }

  errors.push(...validateToolSettings(settings.toolSettings));

  if (!settings.commercial) {
    errors.push('Commercial settings are missing.');
  } else {
    const c = settings.commercial;
    if (!Number.isFinite(c.gstPercent) || c.gstPercent < 0 || c.gstPercent > 50) {
      errors.push('GST rate must be between 0% and 50%.');
    }
    if (!Number.isFinite(c.quoteValidityDays) || c.quoteValidityDays < 1 || c.quoteValidityDays > 365) {
      errors.push('Quote validity must be between 1 and 365 days.');
    }
    if (!c.quoteNumberPrefix.trim()) {
      errors.push('Quote number prefix is required.');
    }
    if (!Number.isFinite(c.quoteNumberNext) || c.quoteNumberNext < 1) {
      errors.push('Next quote number must be 1 or higher.');
    }
    if (!Number.isFinite(c.defaultMarkupPercent) || c.defaultMarkupPercent < 0 || c.defaultMarkupPercent > 300) {
      errors.push('Default markup must be between 0% and 300%.');
    }
    if (!Number.isFinite(c.defaultMarginPercent) || c.defaultMarginPercent < 0 || c.defaultMarginPercent >= 100) {
      errors.push('Default margin must be between 0% and 99%.');
    }
    if (!Number.isFinite(c.depositPercent) || c.depositPercent < 0 || c.depositPercent > 100) {
      errors.push('Deposit must be between 0% and 100%.');
    }
  }

  return {
    ok: errors.length === 0,
    errors
  };
}

export function readCachedCompanySettings(): CompanySettings {
  const defaults = getDefaults();
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(COMPANY_SETTINGS_STORAGE_KEY);
    if (!raw) return defaults;
    return normalizeCompanySettings(JSON.parse(raw), defaults);
  } catch {
    return defaults;
  }
}

function writeCachedCompanySettings(settings: CompanySettings): void {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(COMPANY_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage quota errors cleanly
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent(COMPANY_SETTINGS_EVENT, { detail: settings }));
    } catch {
      // ignore custom event failure in constrained environments
    }
  }
}

export async function loadCompanySettings(opts?: {
  hasSupabaseSession?: boolean;
}): Promise<{
  settings: CompanySettings;
  source: 'supabase' | 'local';
  error?: string;
}> {
  const local = readCachedCompanySettings();
  const canTrySupabase = isSupabaseConfigured && supabase && opts?.hasSupabaseSession !== false;
  if (!canTrySupabase || !supabase) {
    return { settings: local, source: 'local' };
  }

  try {
    const { data, error } = await supabase
      .from('company_settings')
      .select('version, settings, updated_at')
      .eq('id', 'default')
      .maybeSingle();

    if (error) {
      return { settings: local, source: 'local', error: error.message };
    }

    if (data && data.settings && typeof data.settings === 'object') {
      const merged = normalizeCompanySettings(
        {
          ...(data.settings as Record<string, unknown>),
          version: data.version ?? 1,
          updatedAt: data.updated_at || new Date().toISOString()
        },
        getDefaults()
      );
      writeCachedCompanySettings(merged);
      return { settings: merged, source: 'supabase' };
    }

    return { settings: local, source: 'local' };
  } catch (err) {
    return {
      settings: local,
      source: 'local',
      error: err instanceof Error ? err.message : 'Unable to load company settings.'
    };
  }
}

export async function saveCompanySettings(
  partial: DeepPartial<CompanySettings> | Partial<CompanySettings>,
  opts?: {
    hasSupabaseSession?: boolean;
    actorRole?: AppRoleName;
    updatedBy?: string | null;
  }
): Promise<{
  ok: boolean;
  settings: CompanySettings;
  source: 'supabase' | 'local';
  errors?: string[];
  error?: string;
}> {
  const current = readCachedCompanySettings();

  if (opts?.actorRole && !canManageCompanySettings(opts.actorRole)) {
    return {
      ok: false,
      settings: current,
      source: 'local',
      errors: ['Only Admin users can modify company-wide operational settings.'],
      error: 'Only Admin users can modify company-wide operational settings.'
    };
  }

  const next = normalizeCompanySettings(
    {
      ...partial,
      updatedAt: new Date().toISOString()
    },
    current
  );

  const validation = validateCompanySettings(next);
  if (!validation.ok) {
    return {
      ok: false,
      settings: current,
      source: 'local',
      errors: validation.errors,
      error: validation.errors[0]
    };
  }

  writeCachedCompanySettings(next);

  const canTrySupabase = isSupabaseConfigured && supabase && opts?.hasSupabaseSession === true;
  if (!canTrySupabase || !supabase) {
    return { ok: true, settings: next, source: 'local' };
  }

  try {
    const { error } = await supabase.from('company_settings').upsert(
      {
        id: 'default',
        version: next.version,
        settings: next as unknown as Record<string, unknown>,
        updated_by: opts?.updatedBy || null
      },
      { onConflict: 'id' }
    );

    if (error) {
      return {
        ok: true,
        settings: next,
        source: 'local',
        error: `Saved on this device only. The company copy was not updated: ${error.message}`
      };
    }

    return { ok: true, settings: next, source: 'supabase' };
  } catch (err) {
    return {
      ok: true,
      settings: next,
      source: 'local',
      error: err instanceof Error
        ? `Saved on this device only. The company copy was not updated: ${err.message}`
        : 'Saved on this device only. The company copy was not updated.'
    };
  }
}

// ---------------------------------------------------------------------------
// Consumer Helper Selectors
// ---------------------------------------------------------------------------

export function getBusinessDetails(settings: CompanySettings): BusinessDetails {
  return normalizeBusinessDetails(settings.businessDetails);
}

export function getSupplierBranchNames(settings: CompanySettings): string[] {
  const names = supplierBranchNames(settings.supplierRegister);
  return names.length > 0 ? names : SUPPLIER_BRANCH_OPTIONS;
}

export function getActiveJobTypes(settings: CompanySettings): CompanyJobTypeOption[] {
  const active = settings.jobsPipeline.jobTypes.filter((jt) => jt.active);
  return active.length > 0 ? active : getDefaults().jobsPipeline.jobTypes.filter((jt) => jt.active);
}

export function getVisibleBoardStages(settings: CompanySettings): JobWorkflowStage[] {
  const visible = settings.jobsPipeline.visibleBoardColumns.filter((s) => STAGE_ORDER.includes(s));
  return visible.length > 0 ? visible : [...STAGE_ORDER];
}

export function getActiveScheduleEventTypes(
  settings: CompanySettings
): CompanyScheduleEventTypeOption[] {
  const active = settings.schedule.eventTypes.filter((et) => et.active);
  return active.length > 0 ? active : getDefaults().schedule.eventTypes;
}

export function getEnabledDeliveryMethods(settings: CompanySettings): CompanyDeliveryMethod[] {
  const enabled = settings.delivery.methods.filter((m) => m.enabled);
  return enabled.length > 0 ? enabled : getDefaults().delivery.methods.filter((m) => m.enabled);
}

export function getDefaultDeliveryMethod(settings: CompanySettings): CompanyDeliveryMethod {
  const enabled = getEnabledDeliveryMethods(settings);
  return (
    enabled.find((m) => m.id === settings.delivery.defaultMethodId) ||
    enabled[0]
  );
}

export function getDeliveryEtaLabel(
  method: Pick<CompanyDeliveryMethod, 'defaultLeadDays' | 'orderUrgency' | 'label'>
): string {
  if (method.defaultLeadDays <= 0) {
    return method.orderUrgency === 'Foreman Branch Collection'
      ? 'Same Day Collection'
      : 'Same Day';
  }
  if (method.defaultLeadDays === 1) {
    return method.orderUrgency === 'Urgent Same-Day HIAB'
      ? 'Next-Day / Priority HIAB'
      : '1 business day';
  }
  return `${method.defaultLeadDays} business days`;
}

export function resolveCompanyDefaultPitchDeg(
  userPrefs?: Pick<UserPreferences, 'defaultPitchDeg'> | null,
  companySettings?: CompanySettings | null,
  fallback = 22.5
): number {
  const companyPitch = companySettings?.geometryDefaults?.defaultPitchDeg;
  if (
    typeof companyPitch === 'number' &&
    Number.isFinite(companyPitch) &&
    companyPitch >= 1 &&
    companyPitch <= 65
  ) {
    return companyPitch;
  }
  const userPitch = userPrefs?.defaultPitchDeg;
  if (
    typeof userPitch === 'number' &&
    Number.isFinite(userPitch) &&
    userPitch >= 1 &&
    userPitch <= 65
  ) {
    return userPitch;
  }
  return fallback;
}

const LEGACY_DELIVERY_METHOD_ALIASES: Record<string, string> = {
  hiab_crane: 'hiab',
  branch_collect: 'customer_collect',
  crane: 'crane_lift'
};

export function resolveDeliveryMethodById(
  settings: CompanySettings,
  methodId?: string | null
): CompanyDeliveryMethod | undefined {
  if (!methodId) return undefined;
  const normalized = LEGACY_DELIVERY_METHOD_ALIASES[methodId] || methodId;
  return settings.delivery.methods.find((m) => m.id === normalized || m.id === methodId);
}

export function getShortDeliveryLabel(method: Pick<CompanyDeliveryMethod, 'id' | 'label'>): string {
  switch (method.id) {
    case 'hiab':
      return 'HIAB Crane';
    case 'crane_lift':
      return 'Crane Lift';
    case 'standard_truck':
      return 'Truck Delivery';
    case 'customer_collect':
      return 'Branch Collect';
    case 'other':
      return 'Remote Freight';
    default:
      return method.label;
  }
}

/**
 * Shifts a YYYY-MM-DD ISO date by N working days (positive or negative) using
 * company schedule working days. Falls back cleanly if input date is invalid.
 */
export function addBusinessDaysIso(
  isoDate: string,
  businessDaysDelta: number,
  workingDays?: Record<WorkingDayKey, boolean>
): string {
  const clean = (isoDate || '').slice(0, 10);
  const parsed = Date.parse(`${clean}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return clean;

  const workMap = workingDays || getDefaults().schedule.workingDays;
  const hasAnyWorkingDay = Object.values(workMap).some(Boolean);
  const d = new Date(parsed);
  if (businessDaysDelta === 0) return clean;

  const step = businessDaysDelta > 0 ? 1 : -1;
  let remaining = Math.abs(businessDaysDelta);
  let guard = 0;
  while (remaining > 0 && guard < 180) {
    guard++;
    d.setUTCDate(d.getUTCDate() + step);
    if (!hasAnyWorkingDay) {
      remaining--;
      continue;
    }
    const dayIdx = d.getUTCDay();
    const keyMeta = WORKING_DAY_LABELS.find((w) => w.dayIndex === dayIdx);
    if (!keyMeta || workMap[keyMeta.key]) {
      remaining--;
    }
  }
  return d.toISOString().slice(0, 10);
}

