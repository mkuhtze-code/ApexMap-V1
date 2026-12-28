import { INITIAL_PRICING_CATALOGUE } from '../data/pricingCatalogue';
import { getPriceBookRuntime } from './priceBookGate';
import {
  MODULAR_RAINWATER_PRODUCTS,
  calculateDynamicRainwaterRate,
} from './pricingMatrix';
import { resolveLabourCostRate, resolvePriceBookItemRate } from './pricingSource';
import type {
  KitAssumption,
  KitCompareOp,
  KitDriver,
  KitException,
  KitFactKey,
  KitLine,
  KitQuestion,
  KitResolution,
  KitSection,
  KitWhen,
  ResolvedKitLine,
  RoofFacts,
  SkippedKitLine,
  SystemKit,
} from '../types/systemKit';
import type { LabourMatrixRule, MasterPricingCatalogue } from '../types/crm';

const FACT_LABEL: Record<KitFactKey, string> = {
  roofAreaM2: 'Roof area',
  pitchDeg: 'Pitch',
  ridgeLm: 'Ridge length',
  hipLm: 'Hip length',
  valleyLm: 'Valley length',
  bargeLm: 'Barge length',
  eaveLm: 'Eaves length',
  abutmentLm: 'Wall abutment length',
  penetrationCount: 'Penetration count',
  outletCount: 'Outlet count',
  storeys: 'Storey count',
};

const OP_SYMBOL: Record<KitCompareOp, string> = {
  gt: '>',
  gte: '≥',
  lt: '<',
};

function round2(value: number): number {
  // 1e-9 absorbs binary drift such as 26.564999999999998, which must round to 26.57.
  return Math.round((value + 1e-9) * 100) / 100;
}

function readFact(facts: RoofFacts, key: KitFactKey): number | undefined {
  const value = facts[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function compare(value: number, op: KitCompareOp, target: number): boolean {
  switch (op) {
    case 'gt': return value > target;
    case 'gte': return value >= target;
    case 'lt': return value < target;
  }
}

interface DriverResult {
  qty: number | null;
  missing?: KitFactKey;
  formula: string;
}

function resolveDriver(driver: KitDriver, facts: RoofFacts, kit: SystemKit): DriverResult {
  switch (driver) {
    case 'roofAreaM2':
      return { qty: facts.roofAreaM2, formula: `area ${facts.roofAreaM2} m²` };

    case 'trayLm': {
      const pan = facts.panWidthMm ?? kit.panWidthMm;
      const qty = facts.roofAreaM2 * (1000 / pan);
      return { qty, formula: `area ${facts.roofAreaM2} m² ÷ ${pan} mm pan → ${round2(qty)} lm` };
    }

    case 'ridgeLm':
    case 'hipLm':
    case 'valleyLm':
    case 'bargeLm':
    case 'eaveLm':
    case 'abutmentLm': {
      const value = readFact(facts, driver);
      if (value === undefined) {
        return { qty: null, missing: driver, formula: `${FACT_LABEL[driver]} not given` };
      }
      return { qty: value, formula: `${FACT_LABEL[driver]} ${value} lm` };
    }

    case 'ridgeHipLm': {
      const ridge = readFact(facts, 'ridgeLm');
      const hip = readFact(facts, 'hipLm');
      if (ridge === undefined) return { qty: null, missing: 'ridgeLm', formula: 'ridge + hip' };
      if (hip === undefined) return { qty: null, missing: 'hipLm', formula: 'ridge + hip' };
      return { qty: ridge + hip, formula: `ridge ${ridge} + hip ${hip} = ${round2(ridge + hip)} lm` };
    }

    case 'flashingLm': {
      const keys: KitFactKey[] = [
        'ridgeLm', 'hipLm', 'valleyLm', 'bargeLm', 'eaveLm', 'abutmentLm',
      ];
      let sum = 0;
      for (const key of keys) {
        const value = readFact(facts, key);
        if (value === undefined) {
          return { qty: null, missing: key, formula: 'sum of all flashing lengths' };
        }
        sum += value;
      }
      return { qty: sum, formula: `flashing total ${round2(sum)} lm` };
    }

    case 'penetrationCount': {
      const value = readFact(facts, 'penetrationCount');
      if (value === undefined) {
        return { qty: null, missing: 'penetrationCount', formula: 'penetration count not given' };
      }
      return { qty: value, formula: `${value} penetrations` };
    }

    case 'outletCount': {
      const value = readFact(facts, 'outletCount');
      if (value === undefined) {
        return { qty: null, missing: 'outletCount', formula: 'outlet count not given' };
      }
      return { qty: value, formula: `${value} outlets` };
    }

    case 'downpipeLm': {
      const outlets = readFact(facts, 'outletCount');
      if (outlets === undefined) {
        return { qty: null, missing: 'outletCount', formula: 'outlets × storeys × 3 m' };
      }
      const qty = outlets * facts.storeys * 3;
      return {
        qty,
        formula: `${outlets} outlets × ${facts.storeys} storeys × 3 m = ${round2(qty)} lm`,
      };
    }

    case 'job':
      return { qty: 1, formula: 'per job' };
  }
}

interface ConditionResult {
  fire: boolean;
  missing?: KitFactKey;
  actual?: number;
}

function evaluateWhen(
  when: KitWhen | undefined,
  facts: RoofFacts,
  driverQty: number
): ConditionResult {
  if (!when) return { fire: true };

  if (when.subject === 'driver') {
    return { fire: compare(driverQty, when.op, when.value), actual: driverQty };
  }

  const actual = readFact(facts, when.subject);
  if (actual === undefined) return { fire: false, missing: when.subject };
  return { fire: compare(actual, when.op, when.value), actual };
}

function whenText(when: KitWhen): string {
  if (when.subject === 'driver') return `driver ${OP_SYMBOL[when.op]} ${when.value}`;
  return `${FACT_LABEL[when.subject]} ${OP_SYMBOL[when.op]} ${when.value}`;
}

function accessDifficultyForStoreys(storeys: number) {
  if (storeys === 1) return 'Single Storey Easy' as const;
  if (storeys === 2) return 'Two Storey Standard' as const;
  return 'Three Storey / Cliffside / Complex' as const;
}

type PriceResult =
  | { ok: true; unit: string; rateNZD: number; costNZD: number }
  | { ok: false; message: string };

function priceItem(
  itemCode: string,
  kit: SystemKit,
  facts: RoofFacts,
  catalogue: MasterPricingCatalogue
): PriceResult {
  const bookItem = catalogue.priceBook.find((item) => item.itemCode === itemCode);
  if (bookItem) {
    const resolved = resolvePriceBookItemRate(itemCode, catalogue);
    return {
      ok: true,
      unit: resolved?.unit || bookItem.unit,
      rateNZD: resolved?.rateNZD ?? bookItem.sellPriceNZD,
      costNZD: resolved?.costNZD ?? bookItem.costPriceNZD
    };
  }

  const product = MODULAR_RAINWATER_PRODUCTS.find((entry) => entry.code === itemCode);
  if (!product) {
    return {
      ok: false,
      message: `${itemCode} was not found in the price book or the rainwater catalogue.`,
    };
  }

  const calc = calculateDynamicRainwaterRate(itemCode, facts.material ?? kit.material);
  // The rainwater matrix rate is the sell rate. Its cost follows the same
  // 72% material share used by the smart scope engine.
  return {
    ok: true,
    unit: calc.unit,
    rateNZD: calc.ratePerUnit,
    costNZD: round2(calc.ratePerUnit * 0.72)
  };
}

function findLabourRule(
  kit: SystemKit,
  catalogue: MasterPricingCatalogue
): LabourMatrixRule | undefined {
  return catalogue.labourMatrixRules.find(
    (rule) => rule.profile === kit.profile && rule.application === 'Roofing'
  );
}

/**
 * Build the bill for one roof from one kit.
 * Deterministic: the same facts and the same kit always give the same lines.
 * Missing facts become questions. They never become guesses.
 */
export function resolveSystemKit(
  kit: SystemKit,
  facts: RoofFacts,
  catalogue: MasterPricingCatalogue =
    getPriceBookRuntime().catalogue ?? INITIAL_PRICING_CATALOGUE
): KitResolution {
  if (!Number.isFinite(facts.roofAreaM2) || facts.roofAreaM2 <= 0) {
    throw new Error('RoofFacts.roofAreaM2 must be a positive number.');
  }
  if (!Number.isFinite(facts.pitchDeg)) {
    throw new Error('RoofFacts.pitchDeg must be a number.');
  }
  if (!Number.isInteger(facts.storeys) || facts.storeys < 1) {
    throw new Error('RoofFacts.storeys must be a whole number of 1 or more.');
  }

  const lines: ResolvedKitLine[] = [];
  const skippedLines: SkippedKitLine[] = [];
  const exceptions: KitException[] = [];
  const assumptions: KitAssumption[] = [];
  const missingFacts = new Map<KitFactKey, Set<string>>();
  const labourRule = findLabourRule(kit, catalogue);

  const noteMissing = (fact: KitFactKey, ruleId: string) => {
    const set = missingFacts.get(fact) ?? new Set<string>();
    set.add(ruleId);
    missingFacts.set(fact, set);
  };

  if (facts.pitchDeg < kit.minPitchDeg) {
    exceptions.push({
      ruleId: 'KIT-PITCH',
      severity: 'stop',
      message:
        `Pitch ${facts.pitchDeg} ° is below the ${kit.name} minimum of ${kit.minPitchDeg} °. ` +
        'Change the roof system or increase the pitch before this quote goes out.',
    });
  }

  if (facts.panWidthMm !== undefined && facts.panWidthMm !== kit.panWidthMm) {
    exceptions.push({
      ruleId: 'KIT-PAN',
      severity: 'check',
      message:
        `Roof facts say ${facts.panWidthMm} mm pan, but this kit is priced at ` +
        `${kit.panWidthMm} mm. Add a priced variant for the other pan width.`,
    });
  }

  if (facts.material !== undefined && facts.material !== kit.material) {
    exceptions.push({
      ruleId: 'KIT-MATERIAL',
      severity: 'check',
      message:
        `Roof facts say ${facts.material}, but this kit is priced for ${kit.material}. ` +
        'Add a priced variant for the other material.',
    });
  }

  for (const line of kit.lines) {
    if (line.multipliers?.length && !labourRule) {
      const message = `No labour matrix rule for ${kit.profile} in Roofing.`;
      exceptions.push({ ruleId: line.id, severity: 'stop', message });
      skippedLines.push({ ruleId: line.id, description: line.description, reason: message });
      continue;
    }

    const driver = resolveDriver(line.driver, facts, kit);

    if (driver.qty === null) {
      if (driver.missing) noteMissing(driver.missing, line.id);
      skippedLines.push({
        ruleId: line.id,
        description: line.description,
        reason: driver.missing
          ? `${FACT_LABEL[driver.missing]} is not given`
          : 'Driver quantity is not available',
      });
      continue;
    }

    const driverQty = driver.qty;
    const condition = evaluateWhen(line.when, facts, driverQty);

    if (condition.missing) {
      noteMissing(condition.missing, line.id);
      skippedLines.push({
        ruleId: line.id,
        description: line.description,
        reason: `${FACT_LABEL[condition.missing]} is not given`,
      });
      continue;
    }

    if (!condition.fire) {
      skippedLines.push({
        ruleId: line.id,
        description: line.description,
        reason: `${whenText(line.when!)} is false (value ${condition.actual ?? 'n/a'})`,
      });
      continue;
    }

    const price = priceItem(line.itemCode, kit, facts, catalogue);
    if (!price.ok) {
      exceptions.push({ ruleId: line.id, severity: 'stop', message: price.message });
      skippedLines.push({
        ruleId: line.id,
        description: line.description,
        reason: price.message,
      });
      continue;
    }

    let rateNZD = price.rateNZD;
    let unitCostNZD = price.costNZD;
    const labourParts: string[] = [];
    if (line.multipliers?.length && labourRule) {
      const labour = resolveLabourCostRate(
        kit.profile,
        facts.pitchDeg,
        accessDifficultyForStoreys(facts.storeys),
        'Roofing',
        catalogue
      );
      if (line.multipliers.includes('pitch')) {
        rateNZD *= labour.pitchFactor;
        unitCostNZD *= labour.pitchFactor;
        labourParts.push(`pitch ${facts.pitchDeg} ° × ${labour.pitchFactor}`);
      }
      if (line.multipliers.includes('access')) {
        rateNZD *= labour.accessFactor;
        unitCostNZD *= labour.accessFactor;
        labourParts.push(`${facts.storeys} storey × ${labour.accessFactor}`);
      }
      rateNZD = round2(rateNZD);
      unitCostNZD = round2(unitCostNZD);
    }

    const factor = line.factor ?? 1;
    const divisor = line.divisor ?? 1;
    const wastePercent = line.wastePercent ?? 0;
    const netQty = (driverQty * factor) / divisor;
    const withWaste = netQty * (1 + wastePercent / 100);
    const quantity = line.roundUpToWhole
      ? Math.ceil(withWaste - 1e-9)
      : round2(withWaste);

    if (quantity <= 0) {
      skippedLines.push({
        ruleId: line.id,
        description: line.description,
        reason: 'Zero quantity after the driver and waste',
      });
      continue;
    }

    const formulaParts = [driver.formula];
    if (factor !== 1) formulaParts.push(`× ${factor}`);
    if (divisor !== 1) formulaParts.push(`÷ ${divisor}`);
    if (wastePercent > 0) formulaParts.push(`+ ${wastePercent}% waste`);
    if (labourParts.length > 0) {
      formulaParts.push(`× $${price.rateNZD.toFixed(2)} base`);
      for (const part of labourParts) formulaParts.push(`× ${part}`);
    }
    formulaParts.push(`= ${quantity} ${price.unit}`);

    lines.push({
      ruleId: line.id,
      section: line.section,
      itemCode: line.itemCode,
      basis: line.basis,
      description: line.description,
      driver: line.driver,
      driverQty: round2(driverQty),
      quantity,
      unit: price.unit,
      rateNZD,
      unitCostNZD,
      totalNZD: round2(quantity * rateNZD),
      costNZD: round2(quantity * unitCostNZD),
      formula: formulaParts.join(' '),
    });

    if (line.basis.kind === 'assumption') {
      assumptions.push({
        ruleId: line.id,
        description: line.description,
        note: line.basis.note,
      });
    }
  }

  const questions: KitQuestion[] = [...missingFacts.entries()].map(([fact, ruleIds]) => ({
    fact,
    message: `${FACT_LABEL[fact]} is not given. These lines need it: ${[...ruleIds].join(', ')}.`,
  }));

  const subtotalsBySection: Record<KitSection, number> = {
    'Roof envelope': 0,
    Flashings: 0,
    Rainwater: 0,
    Labour: 0,
    Logistics: 0,
  };
  for (const line of lines) {
    subtotalsBySection[line.section] = round2(
      subtotalsBySection[line.section] + line.totalNZD
    );
  }

  return {
    kitId: kit.id,
    kitName: kit.name,
    kitVersion: kit.version,
    rulesVersion: kit.rulesVersion,
    lines,
    skippedLines,
    questions,
    exceptions,
    assumptions,
    subtotalsBySection,
    subtotalNZD: round2(
      Object.values(subtotalsBySection).reduce((sum, value) => sum + value, 0)
    ),
  };
}
