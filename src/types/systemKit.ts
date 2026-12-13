import type { CoilMaterial, RoofingProfile } from './crm';

/**
 * A SystemKit is the bill-of-materials rule set for one roof system.
 * Every line says what drives the quantity and when it applies.
 * Rates stay in the price book. The kit only decides composition.
 */

export type KitSection =
  | 'Roof envelope'
  | 'Flashings'
  | 'Rainwater'
  | 'Labour'
  | 'Logistics';

export type KitFactKey =
  | 'roofAreaM2'
  | 'pitchDeg'
  | 'ridgeLm'
  | 'hipLm'
  | 'valleyLm'
  | 'bargeLm'
  | 'eaveLm'
  | 'abutmentLm'
  | 'penetrationCount'
  | 'outletCount'
  | 'storeys';

/** The measured value that sets the line quantity. */
export type KitDriver =
  | 'roofAreaM2'
  | 'trayLm'
  | 'ridgeLm'
  | 'hipLm'
  | 'valleyLm'
  | 'bargeLm'
  | 'eaveLm'
  | 'abutmentLm'
  | 'ridgeHipLm'
  | 'flashingLm'
  | 'penetrationCount'
  | 'outletCount'
  | 'downpipeLm'
  | 'job';

export type KitCompareOp = 'gt' | 'gte' | 'lt';

/** A line fires only when this is true. `driver` reads the resolved quantity. */
export interface KitWhen {
  subject: KitFactKey | 'driver';
  op: KitCompareOp;
  value: number;
}

/** Price multipliers taken from the labour matrix rule for the kit profile. */
export type LabourMultiplier = 'pitch' | 'access';

/** How the quantity was derived. Assumptions are flagged in the bill. */
export type KitBasis =
  | { kind: 'measured' }
  | { kind: 'fixed' }
  | { kind: 'assumption'; note: string };

export interface KitLine {
  /** Stable rule id, for example SS38-08. */
  id: string;
  section: KitSection;
  description: string;
  driver: KitDriver;
  /** Driver units per priced unit. Default 1. */
  factor?: number;
  /** Driver units per pack or length. Default 1. */
  divisor?: number;
  wastePercent?: number;
  /** Round up to a whole pack, box, roll or length. */
  roundUpToWhole?: boolean;
  when?: KitWhen;
  /** Price book item code, or rainwater product code. */
  itemCode: string;
  basis: KitBasis;
  multipliers?: LabourMultiplier[];
  note?: string;
}

export interface SystemKit {
  id: string;
  version: string;
  name: string;
  profile: RoofingProfile;
  material: CoilMaterial;
  panWidthMm: number;
  minPitchDeg: number;
  /** Date of the rule set, not of the rates. */
  rulesVersion: string;
  lines: KitLine[];
}

/** What the takeoff and the intake know about one roof. */
export interface RoofFacts {
  roofAreaM2: number;
  pitchDeg: number;
  storeys: number;
  ridgeLm?: number;
  hipLm?: number;
  valleyLm?: number;
  bargeLm?: number;
  eaveLm?: number;
  abutmentLm?: number;
  penetrationCount?: number;
  outletCount?: number;
  panWidthMm?: number;
  material?: CoilMaterial;
}

export interface ResolvedKitLine {
  ruleId: string;
  section: KitSection;
  itemCode: string;
  basis: KitBasis;
  description: string;
  driver: KitDriver;
  driverQty: number;
  quantity: number;
  unit: string;
  rateNZD: number;
  unitCostNZD: number;
  totalNZD: number;
  costNZD: number;
  formula: string;
}

export interface KitQuestion {
  fact: KitFactKey;
  message: string;
}

export interface KitException {
  ruleId: string;
  severity: 'stop' | 'check';
  message: string;
}

export interface KitAssumption {
  ruleId: string;
  description: string;
  note: string;
}

export interface SkippedKitLine {
  ruleId: string;
  description: string;
  reason: string;
}

export interface KitResolution {
  kitId: string;
  kitName: string;
  kitVersion: string;
  rulesVersion: string;
  lines: ResolvedKitLine[];
  skippedLines: SkippedKitLine[];
  questions: KitQuestion[];
  exceptions: KitException[];
  assumptions: KitAssumption[];
  subtotalsBySection: Record<KitSection, number>;
  subtotalNZD: number;
}
