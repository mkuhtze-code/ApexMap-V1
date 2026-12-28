import { FlashingProfile, OnsiteMaterialOrder, Project } from '../types/crm';
import {
  AssignableRoofLine,
  LayoutResult,
  RoofFlashingAssignment,
  RoofLineFlashingKind
} from '../types/exactRoofing';
import {
  calculateFlashingEngineering,
  DEFAULT_ARCHITECTURAL_PROFILES,
  resolveMaterialKeyFromName,
  summarizeFlashingProfileBends
} from './sheetMetalGeometry';
import type { FlashingOrderLine } from '../components/FlashingWorkshop';
import type { ShopPackOrderLineInput } from './flashingShopPackPdf';

export const FLASHING_LIBRARY_STORAGE_KEY = 'archtech_flashing_library';
export const FLASHING_ORDER_STORAGE_KEY = 'archtech_flashing_orders';

export function getMergedFlashingLibrary(project?: Project): FlashingProfile[] {
  let stored: FlashingProfile[] = [];
  try {
    const raw = localStorage.getItem(FLASHING_LIBRARY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) stored = parsed;
    }
  } catch {
    // ignore storage errors
  }

  const baseList = stored.length > 0 ? stored : DEFAULT_ARCHITECTURAL_PROFILES;
  const projectProfiles = project?.flashingProfiles || [];

  const byId = new Map<string, FlashingProfile>();
  // Project profiles take priority if edited most recently, then stored library, then defaults
  [...projectProfiles, ...baseList, ...DEFAULT_ARCHITECTURAL_PROFILES].forEach((profile) => {
    if (!byId.has(profile.id)) {
      byId.set(profile.id, profile);
    }
  });

  return Array.from(byId.values());
}

export function saveProfileToSharedFlashingLibrary(
  profile: FlashingProfile
): 'saved' | 'updated' | 'storage-error' {
  try {
    const raw = localStorage.getItem(FLASHING_LIBRARY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    const current: FlashingProfile[] =
      Array.isArray(parsed) && parsed.length > 0 ? parsed : [...DEFAULT_ARCHITECTURAL_PROFILES];

    const existingIdx = current.findIndex(
      (p) => p.id === profile.id || p.name.trim().toLowerCase() === profile.name.trim().toLowerCase()
    );

    const next =
      existingIdx >= 0
        ? current.map((p, idx) => (idx === existingIdx ? profile : p))
        : [profile, ...current];

    localStorage.setItem(FLASHING_LIBRARY_STORAGE_KEY, JSON.stringify(next));
    return existingIdx >= 0 ? 'updated' : 'saved';
  } catch {
    return 'storage-error';
  }
}

export function getFlashingKindDisplayLabel(kind: RoofLineFlashingKind): string {
  switch (kind) {
    case 'barge':
    case 'dormer_barge':
      return 'Barge / Gable Verge';
    case 'ridge':
    case 'dormer_ridge':
      return 'Ridge Cap';
    case 'hip':
      return 'Hip Cap';
    case 'valley':
    case 'dormer_valley':
      return 'Internal Valley';
    case 'eave':
      return 'Eave Drip / Gutter Starter';
    case 'apron':
    case 'dormer_apron':
      return 'Apron / Abutment';
    default:
      return 'Roof Flashing';
  }
}

export function getDefaultMitreNotes(kind: RoofLineFlashingKind): string {
  switch (kind) {
    case 'barge':
    case 'dormer_barge':
      return '45° Apex Mitre · Eaves Stop-End Turn Down';
    case 'ridge':
    case 'dormer_ridge':
      return '150mm Over-Lap · Scallop/Soft Edge Wings';
    case 'hip':
      return 'Hip Mitre Join · 150mm Lap';
    case 'valley':
    case 'dormer_valley':
      return 'Valley Apex Mitre · Bird-Beak Gutter Splay';
    case 'eave':
      return 'Square Cut · Under-Fascia Return';
    case 'apron':
    case 'dormer_apron':
      return 'End Stop Cleat · 150mm Wall Upstand';
    default:
      return 'Cut to Exact Roofing slope measure';
  }
}

export function findMatchingCategoryRank(
  profileCategory: string | undefined,
  targetCategory: AssignableRoofLine['suggestedCategory']
): number {
  if (!profileCategory) return 2;
  if (profileCategory === targetCategory) return 0;
  if (
    targetCategory === 'Barge & Edge' &&
    (profileCategory.includes('Barge') || profileCategory.includes('Parapet'))
  ) {
    return 1;
  }
  if (targetCategory === 'Ridge & Hip' && profileCategory.includes('Ridge')) {
    return 1;
  }
  if (targetCategory === 'Valley & Gutter' && profileCategory.includes('Valley')) {
    return 1;
  }
  if (targetCategory === 'Apron & Abutment' && profileCategory.includes('Apron')) {
    return 1;
  }
  return 2;
}

const KNOWN_PRODUCT_CODE_BY_PRESET_ID: Record<string, string> = {
  'preset-apron-kick': 'FL-APR-150',
  'preset-parapet-capping': 'FL-PAR-280',
  'preset-barge-roll': 'FL-BRG-120',
  'preset-ventilated-ridge': 'FL-RDG-V140',
  'preset-valley-gutter': 'FL-VAL-150',
  'preset-window-head': 'FL-WHD-075',
  'preset-standing-seam-soaker': 'FL-APR-SS175',
  'preset-penetration-back-tray': 'FL-PEN-TRAY',
  'preset-eave-drip-starter': 'FL-EAV-DRP',
  'preset-saddle-collar': 'FL-PEN-COL'
};

/**
 * Deterministic commercial-neutral flashing product code (e.g. FL-RDG-V140 or UNCODED-RIDGE).
 */
export function resolveFlashingProductCode(params: {
  profileId?: string;
  flashingKind: RoofLineFlashingKind;
  explicitCode?: string;
  blankWidthMm?: number;
}): string {
  const cleanExplicit = params.explicitCode?.trim();
  if (cleanExplicit) return cleanExplicit.toUpperCase();
  if (params.profileId && KNOWN_PRODUCT_CODE_BY_PRESET_ID[params.profileId]) {
    return KNOWN_PRODUCT_CODE_BY_PRESET_ID[params.profileId];
  }
  if (params.profileId && params.profileId.startsWith('preset-')) {
    const slug = params.profileId.replace(/^preset-/, '').toUpperCase().slice(0, 12);
    return `FL-${slug}`;
  }
  const kindToken = params.flashingKind.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
  return `UNCODED-${kindToken}`;
}

export function extractAssignmentFlashingSpecs(
  profile: Pick<FlashingProfile, 'id' | 'segments' | 'thicknessMm' | 'developedBlankWidthMm' | 'developedLengthMm' | 'girthTier'>,
  flashingKind: RoofLineFlashingKind
) {
  const summary = summarizeFlashingProfileBends(profile.segments || [], profile.thicknessMm || 0.55);
  const blankWidthMm = Math.round(
    profile.developedBlankWidthMm ||
      profile.developedLengthMm ||
      summary.developedBlankWidthMm ||
      (profile.segments || []).reduce((s, seg) => s + (Number(seg.lengthMm) || 0), 0) ||
      350
  );
  return {
    productCode: resolveFlashingProductCode({
      profileId: profile.id,
      flashingKind,
      blankWidthMm
    }),
    developedBlankWidthMm: blankWidthMm,
    girthTier: profile.girthTier || summary.girthTier,
    bendCount: summary.bendCount,
    keyAnglesDeg: summary.keyAnglesDeg,
    hasHemCrush: summary.hasHemCrush
  };
}

export interface GroupedFlashingScheduleItem {
  groupKey: string;
  productCode: string;
  profileId: string;
  profileName: string;
  flashingKind: RoofLineFlashingKind;
  girthMm: number;
  girthTier: string;
  bendCount: number;
  keyAnglesDeg: number[];
  hasHemCrush: boolean;
  pieceLengthMm: number;
  pieceLengthLm: number;
  quantity: number;
  totalLinearMetres: number;
  colorName: string;
  lineLabels: string[];
  notes: string;
  coverMm?: number;
  shopNotes?: string;
  ruleId?: string;
  source?: 'rule' | 'user';
}

/**
 * Groups flashing assignments by product code + profile + exact stick length (mm) + colour
 * for clean yard ordering & contractor fabrication schedules.
 */
export function groupFlashingScheduleLines(
  assignments: RoofFlashingAssignment[],
  libraryProfiles: FlashingProfile[] = [],
  defaultColor = 'FlaxPod'
): GroupedFlashingScheduleItem[] {
  const profileById = new Map<string, FlashingProfile>();
  libraryProfiles.forEach((p) => profileById.set(p.id, p));

  const map = new Map<string, GroupedFlashingScheduleItem>();

  assignments.forEach((assign) => {
    const matched = profileById.get(assign.profileId);
    const derived = matched
      ? extractAssignmentFlashingSpecs(matched, assign.flashingKind)
      : {
          productCode: resolveFlashingProductCode({
            profileId: assign.profileId,
            flashingKind: assign.flashingKind,
            explicitCode: assign.productCode,
            blankWidthMm: assign.developedBlankWidthMm
          }),
          developedBlankWidthMm: Math.round(assign.developedBlankWidthMm || 350),
          girthTier: assign.girthTier || '301-450mm',
          bendCount: assign.bendCount ?? 0,
          keyAnglesDeg: assign.keyAnglesDeg ?? [],
          hasHemCrush: Boolean(assign.hasHemCrush)
        };

    const productCode = assign.productCode || derived.productCode;
    const girthMm = Math.round(assign.developedBlankWidthMm || derived.developedBlankWidthMm || 350);
    const bendCount = assign.bendCount ?? derived.bendCount;
    const keyAnglesDeg = assign.keyAnglesDeg && assign.keyAnglesDeg.length > 0 ? assign.keyAnglesDeg : derived.keyAnglesDeg;
    const hasHemCrush = assign.hasHemCrush ?? derived.hasHemCrush;
    const pieceLengthMm = assign.pieceLengthMm || Math.max(100, Math.round(assign.pieceLengthLm * 1000));
    const pieceLengthLm = +(pieceLengthMm / 1000).toFixed(3);
    const colorName = (assign.colorName || defaultColor).trim();
    const coverMm = assign.coverMm;
    const shopNotes = assign.shopNotes;
    const sourceKey = assign.source || '';

    const groupKey = `${productCode}::${assign.profileId}::${coverMm ?? 0}::${pieceLengthMm}::${colorName.toLowerCase()}::${sourceKey}`;
    const existing = map.get(groupKey);
    const qty = Math.max(1, Math.round(assign.quantity || 1));
    const lineLm = +(qty * pieceLengthLm).toFixed(3);

    if (existing) {
      existing.quantity += qty;
      existing.totalLinearMetres = +(existing.quantity * existing.pieceLengthLm).toFixed(3);
      if (!existing.lineLabels.includes(assign.lineLabel)) {
        existing.lineLabels.push(assign.lineLabel);
      }
      if (assign.notes && !existing.notes.includes(assign.notes)) {
        existing.notes = existing.notes ? `${existing.notes}; ${assign.notes}` : assign.notes;
      }
      if (shopNotes && !existing.shopNotes?.includes(shopNotes)) {
        existing.shopNotes = existing.shopNotes ? `${existing.shopNotes}; ${shopNotes}` : shopNotes;
      }
    } else {
      map.set(groupKey, {
        groupKey,
        productCode,
        profileId: assign.profileId,
        profileName: assign.profileName,
        flashingKind: assign.flashingKind,
        girthMm,
        girthTier: assign.girthTier || derived.girthTier,
        bendCount,
        keyAnglesDeg,
        hasHemCrush,
        pieceLengthMm,
        pieceLengthLm,
        quantity: qty,
        totalLinearMetres: lineLm,
        colorName,
        lineLabels: [assign.lineLabel],
        notes: assign.notes || getDefaultMitreNotes(assign.flashingKind),
        ...(coverMm !== undefined ? { coverMm } : {}),
        ...(shopNotes ? { shopNotes } : {}),
        ...(assign.ruleId ? { ruleId: assign.ruleId } : {}),
        ...(assign.source ? { source: assign.source } : {})
      });
    }
  });

  return Array.from(map.values()).sort((a, b) =>
    a.productCode.localeCompare(b.productCode) || b.pieceLengthMm - a.pieceLengthMm
  );
}

export function pushAssignmentsToFlashingWorkshop(
  assignments: RoofFlashingAssignment[],
  project?: Project
): { pushedCount: number; orderLines: FlashingOrderLine[] } {
  if (assignments.length === 0) return { pushedCount: 0, orderLines: [] };

  let existing: FlashingOrderLine[] = [];
  try {
    const raw = localStorage.getItem(FLASHING_ORDER_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) existing = parsed;
    }
  } catch {
    existing = [];
  }

  const orderLines: FlashingOrderLine[] = assignments.map((item, idx) => ({
    id: `ord-er-${Date.now()}-${idx}`,
    projectId: project?.id,
    projectName: project ? `${project.projectNumber} · ${project.title}` : 'Exact Roofing Plan',
    profileId: item.profileId,
    profileName: `[${item.lineLabel}] ${item.profileName}`,
    quantity: item.quantity,
    pieceLengthLm: item.pieceLengthLm,
    totalLinearMetres: item.totalLinearMetres,
    girthTier: (item.girthTier as any) || '301-450mm',
    developedBlankWidthMm: item.developedBlankWidthMm || 350,
    notes: `Slope Run: ${item.trueSlopeLengthM.toFixed(2)} m · Finish: ${item.colorName || project?.colorName || 'FlaxPod'}${item.notes ? ` · ${item.notes}` : ''}`,
    createdAt: new Date().toISOString(),
    status: 'Ready for production'
  }));

  localStorage.setItem(FLASHING_ORDER_STORAGE_KEY, JSON.stringify([...orderLines, ...existing]));
  return { pushedCount: orderLines.length, orderLines };
}

export function buildCombinedRoofingMaterialOrder(params: {
  project?: Project;
  orderedBy: string;
  supplier: OnsiteMaterialOrder['supplier'];
  urgency: OnsiteMaterialOrder['urgency'];
  assignments: RoofFlashingAssignment[];
  layout: LayoutResult | null;
  includeSheets: boolean;
  includeFlashings: boolean;
}): OnsiteMaterialOrder {
  const {
    project,
    orderedBy,
    supplier,
    urgency,
    assignments,
    layout,
    includeSheets,
    includeFlashings
  } = params;

  const items: OnsiteMaterialOrder['items'] = [];
  const profileColor = project?.colorName || 'FlaxPod';
  const roofProfileName = project?.profile || 'TRS Corrugate 0.55mm';

  if (includeSheets && layout && layout.parents.length > 0) {
    const sheetLengthBuckets = new Map<number, number>();
    layout.parents.forEach((parent) => {
      const len = +parent.length.toFixed(2);
      sheetLengthBuckets.set(len, (sheetLengthBuckets.get(len) || 0) + 1);
    });

    Array.from(sheetLengthBuckets.entries())
      .sort((a, b) => b[0] - a[0])
      .forEach(([lenM, qty], idx) => {
        items.push({
          id: `sheet-ord-${idx + 1}-${Date.now()}`,
          itemDescription: `${roofProfileName} · ${profileColor} · ${lenM.toFixed(2)} m Parent Sheets (${layout.totalRoofArea.toFixed(1)} m² roof / ${layout.savedMetres} m offcut savings)`,
          category: 'Long-Run Sheets',
          quantity: qty,
          unit: `${lenM.toFixed(2)} m sheets`
        });
      });
  }

  if (includeFlashings && assignments.length > 0) {
    assignments.forEach((fl, idx) => {
      const code = resolveFlashingProductCode({
        profileId: fl.profileId,
        flashingKind: fl.flashingKind,
        explicitCode: fl.productCode,
        blankWidthMm: fl.developedBlankWidthMm
      });
      items.push({
        id: `fl-ord-${idx + 1}-${Date.now()}`,
        itemDescription: `[${code}] ${fl.profileName} (${fl.girthTier || 'Custom'}${fl.bendCount ? ` · ${fl.bendCount}b` : ''}${fl.hasHemCrush ? ' · Hem/Crush' : ''}) · ${fl.lineLabel} · ${fl.pieceLengthLm.toFixed(2)} m sticks · ${fl.colorName || profileColor}${fl.notes ? ` · ${fl.notes}` : ''}`,
        category: 'Flashings',
        quantity: fl.quantity,
        unit: `${fl.pieceLengthLm.toFixed(2)} m sticks`
      });
    });
  }

  return {
    id: `ord-er-${Date.now()}`,
    orderNumber: `ER-${Math.floor(1000 + Math.random() * 9000)}`,
    projectId: project?.id || 'exact-roofing-standalone',
    projectNumber: project?.projectNumber || 'ER-PLAN',
    orderedBy: orderedBy || 'Roofing Lead',
    supplier,
    orderDate: new Date().toISOString().split('T')[0],
    urgency,
    items,
    deliverySiteAddress: project?.siteAddress || 'Site Delivery (Exact Roofing)',
    status: 'Draft',
    deliveryEta: urgency === 'Urgent Same-Day HIAB' ? 'Same Day HIAB' : '2 business days'
  };
}

export interface FlashingOrderRollupItem {
  rollupKey: string;
  profileId: string;
  profileName: string;
  material: string;
  colorName: string;
  blankWidthMm: number;
  startBlankWidthMm?: number;
  endBlankWidthMm?: number;
  isTapered?: boolean;
  girthTier: string;
  recommendedSlitWidthMm: number;
  totalPieces: number;
  totalLinearMetres: number;
  estimatedWeightKg: number;
  stickBreakdown: string[];
}

export function summarizeWorkshopOrderRollup(
  items: Array<{
    profileId: string;
    profileName: string;
    material?: string;
    colorName?: string;
    developedBlankWidthMm?: number;
    girthTier?: string;
    quantity: number;
    pieceLengthLm: number;
    totalLinearMetres: number;
  }>,
  libraryProfiles: FlashingProfile[] = []
): FlashingOrderRollupItem[] {
  const SLIT_WIDTHS = [100, 150, 200, 250, 300, 350, 400, 450, 500, 600, 750, 900, 1200];
  const profileMap = new Map(libraryProfiles.map((p) => [p.id, p]));
  const map = new Map<string, FlashingOrderRollupItem & { pieceLengths: Map<string, number> }>();

  items.forEach((item) => {
    const profile = profileMap.get(item.profileId);
    const matName = (item.material || profile?.material || '0.55mm ColorCote Vitor+').trim();
    const legs = (profile?.segments || []).map((s, idx) => ({
      id: s.id || `l-${idx}`,
      lengthMm: s.lengthMm,
      taper: s.taper ?? null,
      endLengthMm: s.endLengthMm,
      interiorAngleDeg: idx < (profile?.segments?.length || 0) - 1 ? s.angleDeg : undefined,
      turnDirection: s.turnDirection,
      kind: (s.kind === 'hem' ? 'open_hem' : s.kind) as any,
      hemGapMm: s.hemGapMm
    }));
    const matKey = profile?.materialKey || resolveMaterialKeyFromName(matName, profile?.thicknessMm);
    const eng =
      legs.length > 0
        ? calculateFlashingEngineering(legs, matKey, Math.max(0.5, item.pieceLengthLm || 3.0), 1, {
            paintSide: profile?.paintSide,
            endTreatments: profile?.endTreatments
          })
        : null;

    const blankWidthMm = Math.round(
      item.developedBlankWidthMm ||
        eng?.developedBlankWidthMm ||
        profile?.developedBlankWidthMm ||
        profile?.developedLengthMm ||
        profile?.segments?.reduce((s, seg) => s + seg.lengthMm, 0) ||
        300
    );
    const isTapered = Boolean(eng?.isTapered || profile?.taper?.enabled);
    const startBlankWidthMm = isTapered
      ? Math.round(eng?.startBlankWidthMm ?? profile?.taper?.startBlankWidthMm ?? blankWidthMm)
      : blankWidthMm;
    const endBlankWidthMm = isTapered
      ? Math.round(eng?.endBlankWidthMm ?? profile?.taper?.endBlankWidthMm ?? blankWidthMm)
      : blankWidthMm;
    const avgBlankWidthMm = (startBlankWidthMm + endBlankWidthMm) / 2;

    const material = matName;
    const colorName = (item.colorName || profile?.colorName || 'FlaxPod').trim();
    const girthTier =
      item.girthTier ||
      eng?.girthTier ||
      profile?.girthTier ||
      (blankWidthMm <= 300 ? '151-300mm' : '301-450mm');
    const slitMm = SLIT_WIDTHS.find((w) => w >= blankWidthMm) || 1200;
    const thicknessMm =
      profile?.thicknessMm ||
      eng?.materialSpec.thicknessMm ||
      (material.includes('0.75') ? 0.75 : 0.55);
    const density = material.toLowerCase().includes('alu')
      ? 2.7
      : material.toLowerCase().includes('copper')
      ? 8.96
      : 7.85;
    const lm = Number(item.totalLinearMetres) || item.quantity * item.pieceLengthLm;
    const weightKg = ((avgBlankWidthMm / 1000) * lm * 10000 * (thicknessMm / 10) * density) / 1000;

    const key = `${item.profileId}::${colorName.toLowerCase()}::${material.toLowerCase()}::${blankWidthMm}`;
    const lenLabel = `${Number(item.pieceLengthLm).toFixed(2)} m`;
    const existing = map.get(key);
    if (existing) {
      existing.totalPieces += item.quantity;
      existing.totalLinearMetres = Math.round((existing.totalLinearMetres + lm) * 100) / 100;
      existing.estimatedWeightKg = Math.round((existing.estimatedWeightKg + weightKg) * 10) / 10;
      existing.pieceLengths.set(lenLabel, (existing.pieceLengths.get(lenLabel) || 0) + item.quantity);
    } else {
      const pieceLengths = new Map<string, number>();
      pieceLengths.set(lenLabel, item.quantity);
      map.set(key, {
        rollupKey: key,
        profileId: item.profileId,
        profileName: profile?.name || item.profileName,
        material,
        colorName,
        blankWidthMm,
        ...(isTapered ? { isTapered, startBlankWidthMm, endBlankWidthMm } : {}),
        girthTier,
        recommendedSlitWidthMm: slitMm,
        totalPieces: item.quantity,
        totalLinearMetres: Math.round(lm * 100) / 100,
        estimatedWeightKg: Math.round(weightKg * 10) / 10,
        stickBreakdown: [],
        pieceLengths
      });
    }
  });

  return Array.from(map.values())
    .map(({ pieceLengths, ...rest }) => ({
      ...rest,
      stickBreakdown: Array.from(pieceLengths.entries()).map(([len, qty]) => `${qty} × ${len}`)
    }))
    .sort((a, b) => b.totalLinearMetres - a.totalLinearMetres);
}

export interface FlashingCutListExportParams {
  projectNumber?: string;
  projectTitle?: string;
  clientName?: string;
  siteAddress?: string;
  generatedBy?: string;
  profiles: FlashingProfile[];
  lines: ShopPackOrderLineInput[];
}

function escapeCsvCell(value: string | number | boolean | undefined | null): string {
  const str = String(value ?? '').replace(/\$/g, '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exports a commercial-neutral Fabricator CNC / Brake Cut-List CSV (strictly zero $ pricing).
 */
export function exportFlashingCutListCsv(params: FlashingCutListExportParams): string {
  const profileMap = new Map(params.profiles.map((p) => [p.id, p]));
  const headers = [
    'Product Code',
    'Profile Name',
    'Color',
    'Material',
    'Gauge mm',
    'Paint Side',
    'Tapered',
    'Blank Start mm',
    'Blank End mm',
    'Coil Slit mm',
    'Girth Tier',
    'Qty',
    'Stick Length m',
    'Total lm',
    'Est Mass kg',
    'Left End',
    'Right End',
    'Optimal Fold Seq',
    'Bend Schedule',
    'Run Notes'
  ];
  const rows: string[] = [headers.map(escapeCsvCell).join(',')];

  params.lines.forEach((line) => {
    const prof = profileMap.get(line.profileId);
    const matName = line.material || prof?.material || '0.55mm ColorCote Vitor+';
    const matKey = prof?.materialKey || resolveMaterialKeyFromName(matName, prof?.thicknessMm);
    const legs = (prof?.segments || []).map((s, idx) => ({
      id: s.id || `l-${idx}`,
      lengthMm: s.lengthMm,
      taper: s.taper ?? null,
      endLengthMm: s.endLengthMm,
      interiorAngleDeg: idx < (prof?.segments?.length || 0) - 1 ? s.angleDeg : undefined,
      turnDirection: s.turnDirection,
      kind: (s.kind === 'hem' ? 'open_hem' : s.kind) as any,
      hemGapMm: s.hemGapMm
    }));
    const eng =
      legs.length > 0
        ? calculateFlashingEngineering(legs, matKey, Math.max(0.5, line.pieceLengthLm || 3.0), line.quantity || 1, {
            paintSide: prof?.paintSide,
            endTreatments: prof?.endTreatments
          })
        : null;

    const code =
      line.productCode ||
      resolveFlashingProductCode({
        profileId: line.profileId,
        flashingKind: 'apron',
        blankWidthMm: line.developedBlankWidthMm || eng?.developedBlankWidthMm
      });
    const startBlank = eng?.startBlankWidthMm ?? line.developedBlankWidthMm ?? 300;
    const endBlank = eng?.endBlankWidthMm ?? startBlank;
    const bendScheduleStr = eng
      ? eng.bendSteps
          .map(
            (st) =>
              `F${st.recommendedFoldOrder}(#${st.stepNumber}):${st.bendDirection} ${st.bendAngleDeg}deg @${
                st.endStopPositionMm !== undefined && st.endStopPositionMm !== st.stopPositionMm
                  ? `${st.stopPositionMm}/${st.endStopPositionMm}`
                  : st.stopPositionMm
              } mm`
          )
          .join(' | ')
      : '';

    const cells = [
      code,
      prof?.name || line.profileName,
      line.colorName || prof?.colorName || 'FlaxPod',
      matName,
      eng?.materialSpec.thicknessMm ?? prof?.thicknessMm ?? 0.55,
      (prof?.paintSide === 'inside' || prof?.paintSide === 'right' ? 'Inside' : 'Outside'),
      eng?.isTapered ? 'Yes' : 'No',
      startBlank,
      endBlank,
      eng?.recommendedSlitWidthMm ?? 350,
      line.girthTier || eng?.girthTier || '301-450mm',
      line.quantity,
      Number(line.pieceLengthLm).toFixed(2),
      Number(line.totalLinearMetres).toFixed(2),
      eng?.totalWeightKg ?? 0,
      line.leftEndTreatment || prof?.endTreatments?.left?.type || 'square',
      line.rightEndTreatment || prof?.endTreatments?.right?.type || 'square',
      eng?.optimalFoldSequence.map((s) => `#${s}`).join(' -> ') || '',
      bendScheduleStr,
      line.notes || ''
    ];
    rows.push(cells.map(escapeCsvCell).join(','));
  });

  return rows.join('\n');
}

/**
 * Exports a commercial-neutral structured Fabricator Cut-List JSON payload (strictly zero $ pricing)
 * with complete bend schedules, optimal fold sequence, and taper end geometry for CNC brake import.
 */
export function exportFlashingCutListJson(params: FlashingCutListExportParams): string {
  const profileMap = new Map(params.profiles.map((p) => [p.id, p]));
  const rollup = summarizeWorkshopOrderRollup(params.lines, params.profiles);

  const fabricationLines = params.lines.map((line) => {
    const prof = profileMap.get(line.profileId);
    const matName = line.material || prof?.material || '0.55mm ColorCote Vitor+';
    const matKey = prof?.materialKey || resolveMaterialKeyFromName(matName, prof?.thicknessMm);
    const legs = (prof?.segments || []).map((s, idx) => ({
      id: s.id || `l-${idx}`,
      lengthMm: s.lengthMm,
      taper: s.taper ?? null,
      endLengthMm: s.endLengthMm,
      interiorAngleDeg: idx < (prof?.segments?.length || 0) - 1 ? s.angleDeg : undefined,
      turnDirection: s.turnDirection,
      kind: (s.kind === 'hem' ? 'open_hem' : s.kind) as any,
      hemGapMm: s.hemGapMm
    }));
    const eng =
      legs.length > 0
        ? calculateFlashingEngineering(legs, matKey, Math.max(0.5, line.pieceLengthLm || 3.0), line.quantity || 1, {
            paintSide: prof?.paintSide,
            endTreatments: prof?.endTreatments
          })
        : null;

    const code =
      line.productCode ||
      resolveFlashingProductCode({
        profileId: line.profileId,
        flashingKind: 'apron',
        blankWidthMm: line.developedBlankWidthMm || eng?.developedBlankWidthMm
      });

    return {
      productCode: code,
      profileId: line.profileId,
      profileName: prof?.name || line.profileName,
      colorName: line.colorName || prof?.colorName || 'FlaxPod',
      material: matName,
      thicknessMm: eng?.materialSpec.thicknessMm ?? prof?.thicknessMm ?? 0.55,
      paintSide: prof?.paintSide === 'inside' || prof?.paintSide === 'right' ? 'inside' : 'outside',
      quantity: line.quantity,
      pieceLengthLm: Number(line.pieceLengthLm),
      totalLinearMetres: Number(line.totalLinearMetres),
      girthTier: line.girthTier || eng?.girthTier || '301-450mm',
      isTapered: Boolean(eng?.isTapered),
      startBlankWidthMm: eng?.startBlankWidthMm ?? line.developedBlankWidthMm ?? 300,
      endBlankWidthMm: eng?.endBlankWidthMm ?? line.developedBlankWidthMm ?? 300,
      recommendedSlitWidthMm: eng?.recommendedSlitWidthMm ?? 350,
      estimatedWeightKg: eng?.totalWeightKg ?? 0,
      leftEndTreatment: line.leftEndTreatment || prof?.endTreatments?.left?.type || 'square',
      rightEndTreatment: line.rightEndTreatment || prof?.endTreatments?.right?.type || 'square',
      optimalFoldSequence: eng?.optimalFoldSequence ?? [],
      legs: prof?.segments || [],
      bendSteps: eng?.bendSteps ?? [],
      notes: (line.notes || '').replace(/\$/g, '')
    };
  });

  return JSON.stringify(
    {
      schemaVersion: 'apexmap.flashing-cutlist.v1',
      commercialNeutral: true,
      exportedAt: new Date().toISOString(),
      project: {
        projectNumber: params.projectNumber || 'CUSTOM',
        projectTitle: (params.projectTitle || 'Architectural Flashing Pack').replace(/\$/g, ''),
        clientName: (params.clientName || 'N/A').replace(/\$/g, ''),
        siteAddress: (params.siteAddress || 'Workshop Pickup').replace(/\$/g, ''),
        generatedBy: params.generatedBy || 'Detailer'
      },
      totals: {
        uniqueCoilSpecs: rollup.length,
        totalPieces: rollup.reduce((s, r) => s + r.totalPieces, 0),
        totalLinearMetres: +rollup.reduce((s, r) => s + r.totalLinearMetres, 0).toFixed(2),
        estimatedWeightKg: +rollup.reduce((s, r) => s + r.estimatedWeightKg, 0).toFixed(1)
      },
      coilRollup: rollup,
      fabricationLines
    },
    null,
    2
  );
}
