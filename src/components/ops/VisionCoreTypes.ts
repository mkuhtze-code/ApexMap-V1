import { JobSignal, LeadSignal } from '../../ops/signals';

export type FieldSpotlightFilter =
  | 'all'
  | 'blocked'
  | 'commercial'
  | 'schedule'
  | 'enquiries';

export type SelectedFieldEntity =
  | { kind: 'job'; signal: JobSignal }
  | { kind: 'lead'; leadSignal: LeadSignal };

export interface PortfolioMetrics {
  totalContractNZD: number;
  totalAreaM2: number;
  avgPitchDeg: number;
  avgProgressPct: number;
  readyGates: number;
  totalGates: number;
  fleetReadinessPct: number;
  onSchedulePct: number;
  geoReady: number;
  flshReady: number;
  ordReady: number;
  qtReady: number;
  openLeadsCount: number;
  openLeadValueNZD: number;
  totalConflicts: number;
}
