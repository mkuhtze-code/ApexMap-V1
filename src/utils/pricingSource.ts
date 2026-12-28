/**
 * One pricing source for roofing rates.
 *
 * The master price book is the first source. A price-book row holds the
 * curated cost and sell rate for a known product. The modular matrix is the
 * fallback for combinations the book does not list.
 *
 * Both the measured BOM quote path and the SystemKit bill path call these
 * functions, so a tray or flashing cannot have two different base rates.
 */

import { INITIAL_PRICING_CATALOGUE } from '../data/pricingCatalogue';
import { getPriceBookRuntime } from './priceBookGate';
import type {
  AccessDifficulty,
  CoilMaterial,
  FlashingGirthTier,
  FlashingType,
  LabourMatrixRule,
  MasterPricingCatalogue,
  RoofingProfile
} from '../types/crm';
import {
  MODULAR_TRAY_PROFILES,
  calculateDynamicFlashingRate,
  calculateDynamicTrayRate
} from './pricingMatrix';

export type UnitRateSource = 'price-book' | 'matrix';

export interface UnitRate {
  costNZD: number;
  sellNZD: number;
  source: UnitRateSource;
  basis: string;
  linearFactor: number;
  slitWidthMm: number;
}

export interface LabourRate {
  costPerM2: number;
  baseRatePerM2: number;
  pitchFactor: number;
  accessFactor: number;
  pitchBand: 'lowPitch3to10' | 'standardPitch11to25' | 'steepPitch26to35' | 'extremePitchOver35';
  accessBand: 'singleStorey' | 'twoStorey' | 'threeStoreyOrCliff';
  ruleId: string;
  profile: RoofingProfile;
}

function round2(value: number): number {
  return Math.round((value + 1e-9) * 100) / 100;
}

/** Screens read the shared price book loaded by the app, not a second list. */
function sharedCatalogue(): MasterPricingCatalogue {
  return getPriceBookRuntime().catalogue ?? INITIAL_PRICING_CATALOGUE;
}

function trayGeometry(profile: RoofingProfile, panMm: number) {
  const def = MODULAR_TRAY_PROFILES.find((p) => p.profile === profile) || MODULAR_TRAY_PROFILES[0];
  const pan = panMm > 0 ? panMm : def.defaultPanSizeMm;
  return {
    def,
    pan,
    slitWidthMm: pan + def.upstandAllowanceMm,
    linearFactor: 1000 / pan
  };
}

/**
 * Cost and sell rate per linear metre for a tray.
 * Price-book rows are scaled by blank width, so a pan change keeps the same
 * coil and forming economics. Unknown profile/material pairs use the matrix.
 */
export function resolveTrayUnitRate(
  profile: RoofingProfile,
  material: CoilMaterial,
  panMm: number,
  catalogue: MasterPricingCatalogue = sharedCatalogue()
): UnitRate {
  const { def, pan, slitWidthMm, linearFactor } = trayGeometry(profile, panMm);

  const bookItem = catalogue.priceBook.find(
    (item) =>
      item.category === 'Roll-Formed Profiles' &&
      item.profile === profile &&
      item.material === material
  );
  const baseline = catalogue.profileMaterialPrices.find(
    (item) => item.profile === profile && item.material === material
  );

  if (bookItem) {
    const basePan = baseline?.defaultPanWidthMm || def.defaultPanSizeMm;
    const baseSlit = basePan + def.upstandAllowanceMm;
    const scale = slitWidthMm / baseSlit;
    return {
      costNZD: round2(bookItem.costPriceNZD * scale),
      sellNZD: round2(bookItem.sellPriceNZD * scale),
      source: 'price-book',
      basis: `${bookItem.itemCode} ${basePan} mm book rate × ${slitWidthMm}/${baseSlit} blank`,
      linearFactor,
      slitWidthMm
    };
  }

  const matrix = calculateDynamicTrayRate(profile, material, pan);
  return {
    costNZD: matrix.ratePerLm,
    sellNZD: round2(matrix.ratePerLm * 1.3),
    source: 'matrix',
    basis: `matrix coil + forming at ${slitWidthMm} mm blank`,
    linearFactor,
    slitWidthMm
  };
}

/**
 * Cost and sell rate per linear metre for a folded flashing.
 * The price book price includes three standard folds. Extra folds and the
 * ventilated-ridge adder follow the matrix rules.
 */
export function resolveFlashingUnitRate(
  type: FlashingType,
  material: CoilMaterial,
  girthTier: FlashingGirthTier,
  foldsCount: number = 3,
  catalogue: MasterPricingCatalogue = sharedCatalogue()
): UnitRate {
  const extraFolds = Math.max(0, foldsCount - 3);
  const specialisedAdder = type === 'Ridge Cap Vent' || type === 'Custom Internal Box Gutter' ? 5.5 : 0;

  const bookItem = catalogue.priceBook.find(
    (item) =>
      item.category === 'Folded Flashings' &&
      item.girthTier === girthTier &&
      item.material === material
  );

  if (bookItem) {
    return {
      costNZD: round2(bookItem.costPriceNZD + extraFolds * 3.5),
      sellNZD: round2(bookItem.sellPriceNZD + extraFolds * 3.5 + specialisedAdder),
      source: 'price-book',
      basis: `${bookItem.itemCode} ${girthTier} book rate${extraFolds > 0 ? ` + ${extraFolds} extra fold${extraFolds === 1 ? '' : 's'}` : ''}`,
      linearFactor: 1,
      slitWidthMm: 0
    };
  }

  const matrix = calculateDynamicFlashingRate(type, material, girthTier, foldsCount);
  return {
    costNZD: matrix.ratePerLm,
    sellNZD: round2(matrix.ratePerLm * 1.32),
    source: 'matrix',
    basis: `matrix coil + bending at ${girthTier}${extraFolds > 0 ? ` + ${extraFolds} extra fold${extraFolds === 1 ? '' : 's'}` : ''}`,
    linearFactor: 1,
    slitWidthMm: 0
  };
}

function pitchBand(pitchDeg: number): LabourRate['pitchBand'] {
  if (pitchDeg <= 10) return 'lowPitch3to10';
  if (pitchDeg <= 25) return 'standardPitch11to25';
  if (pitchDeg <= 35) return 'steepPitch26to35';
  return 'extremePitchOver35';
}

function accessBand(access: AccessDifficulty): LabourRate['accessBand'] {
  if (access === 'Single Storey Easy') return 'singleStorey';
  if (access === 'Two Storey Standard') return 'twoStorey';
  return 'threeStoreyOrCliff';
}

function findLabourRule(
  profile: RoofingProfile,
  application: LabourMatrixRule['application'],
  catalogue: MasterPricingCatalogue
): LabourMatrixRule {
  return (
    catalogue.labourMatrixRules.find(
      (rule) => rule.profile === profile && rule.application === application
    ) ||
    catalogue.labourMatrixRules.find((rule) => rule.application === application) ||
    catalogue.labourMatrixRules[0]
  );
}

/**
 * Labour cost per square metre from the labour matrix.
 * Pitch and access factors are both applied. The same rule is used by the
 * SystemKit resolver, so the measured quote and the kit bill agree.
 */
export function resolveLabourCostRate(
  profile: RoofingProfile,
  pitchDeg: number,
  access: AccessDifficulty = 'Single Storey Easy',
  application: LabourMatrixRule['application'] = 'Roofing',
  catalogue: MasterPricingCatalogue = sharedCatalogue()
): LabourRate {
  const rule = findLabourRule(profile, application, catalogue);
  const pitchKey = pitchBand(pitchDeg);
  const accessKey = accessBand(access);
  const pitchFactor = rule.pitchFactors[pitchKey];
  const accessFactor = rule.accessFactors[accessKey];

  return {
    costPerM2: round2(rule.baseRatePerM2 * pitchFactor * accessFactor),
    baseRatePerM2: rule.baseRatePerM2,
    pitchFactor,
    accessFactor,
    pitchBand: pitchKey,
    accessBand: accessKey,
    ruleId: rule.id,
    profile: rule.profile
  };
}
/** Resolve a price-book item to a sell rate without a second calculation path. */
export function resolvePriceBookItemRate(
  itemCode: string,
  catalogue: MasterPricingCatalogue = sharedCatalogue()
): { unit: string; rateNZD: number; costNZD: number; source: UnitRateSource } | null {
  const item = catalogue.priceBook.find((entry) => entry.itemCode === itemCode);
  if (!item) return null;

  if (item.category === 'Roll-Formed Profiles' && item.profile && item.material) {
    const baseline = catalogue.profileMaterialPrices.find(
      (entry) => entry.profile === item.profile && entry.material === item.material
    );
    const panMm = baseline?.defaultPanWidthMm || 450;
    const resolved = resolveTrayUnitRate(item.profile, item.material, panMm, catalogue);
    return {
      unit: item.unit,
      rateNZD: resolved.sellNZD,
      costNZD: resolved.costNZD,
      source: resolved.source
    };
  }

  if (item.category === 'Folded Flashings' && item.girthTier && item.material) {
    const resolved = resolveFlashingUnitRate(
      'Apron / Abutment Flashing',
      item.material,
      item.girthTier,
      3,
      catalogue
    );
    return {
      unit: item.unit,
      rateNZD: resolved.sellNZD,
      costNZD: resolved.costNZD,
      source: resolved.source
    };
  }

  return {
    unit: item.unit,
    rateNZD: item.sellPriceNZD,
    costNZD: item.costPriceNZD,
    source: 'price-book'
  };
}
