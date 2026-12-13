import {
  buildLeadSignal,
  JobSignal,
  LeadSignal,
  OperationPulse
} from './signals';
import { Lead, Project, Quote } from '../types/crm';
import { CompanySettings } from '../lib/companySettings';

export type OpsFieldFilter =
  | 'all'
  | 'blocked'
  | 'time'
  | 'logistics'
  | 'commercial'
  | 'leads';

export type OpsProbeView =
  | 'status_board'
  | 'leads'
  | 'schedule'
  | 'site_visit';

export interface OpsFieldModelInput {
  pulse: OperationPulse;
  leads: Lead[];
  projects: Project[];
  quotes: Quote[];
  companySettings?: CompanySettings;
  filter: OpsFieldFilter;
  query: string;
  nowIso?: string;
}

export interface OpsFieldFilterCounts {
  all: number;
  blocked: number;
  time: number;
  logistics: number;
  commercial: number;
  leads: number;
}

export interface OpsSummaryMetrics {
  blockedJobs: number;
  overdueScheduleCount: number;
  conflictsTotal: number;
  completenessBlockersTotal: number;
  quotesAwaiting: number;
  quotesAwaitingValueNZD: number;
  dueThisWeek: number;
  rollFormDueCount: number;
  siteThisWeekCount: number;
  openLeadsCount: number;
}

export interface OpsFieldLanes {
  blocked: JobSignal[];
  dueLogistics: JobSignal[];
  quotes: JobSignal[];
  active: JobSignal[];
}

export interface OpsFieldModel {
  filterCounts: OpsFieldFilterCounts;
  summary: OpsSummaryMetrics;
  lanes: OpsFieldLanes;
  priorityEntities: JobSignal[];
  activeEntities: JobSignal[];
  allMatchingEntities: JobSignal[];
  checkpoints: {
    overdue: JobSignal[];
    rollFormDue: JobSignal[];
    craneAndDelivery: JobSignal[];
    siteThisWeek: JobSignal[];
  };
  linkedLeadByJobId: Map<string, LeadSignal>;
  unlinkedLeads: LeadSignal[];
  matchingLeads: LeadSignal[];
}

export function computeOpsSummaryMetrics(
  pulse: OperationPulse,
  leads: Lead[]
): OpsSummaryMetrics {
  const conflictsTotal = pulse.signals.reduce(
    (sum, s) => sum + s.geometryConflictCount + s.flashingConflictCount,
    0
  );
  const completenessBlockersTotal = pulse.signals.reduce(
    (sum, s) => sum + s.completenessBlockerCount,
    0
  );
  const quotesAwaitingValueNZD = pulse.buckets.commercial.reduce(
    (sum, s) => sum + (s.contractValueNZD || 0),
    0
  );
  const dueThisWeekIds = new Set<string>([
    ...pulse.buckets.siteThisWeek.map((s) => s.jobId),
    ...pulse.buckets.rollFormDue.map((s) => s.jobId)
  ]);
  const openLeadsCount = leads.filter(
    (l) => l.stage !== 'won' && l.stage !== 'lost'
  ).length;

  return {
    blockedJobs: pulse.totals.blocked,
    overdueScheduleCount: pulse.totals.overdueSchedule,
    conflictsTotal,
    completenessBlockersTotal,
    quotesAwaiting: pulse.buckets.commercial.length,
    quotesAwaitingValueNZD,
    dueThisWeek: dueThisWeekIds.size,
    rollFormDueCount: pulse.totals.rollFormDue,
    siteThisWeekCount: pulse.totals.siteThisWeek,
    openLeadsCount
  };
}

function conflictScore(signal: JobSignal): number {
  return (
    signal.geometryConflictCount * 3 +
    signal.flashingConflictCount * 2 +
    signal.completenessBlockerCount
  );
}

export function sortJobEntitiesDeterministically(signals: JobSignal[]): JobSignal[] {
  return signals.slice().sort((a, b) => {
    const aBlocked = a.severity === 'blocked' ? 1 : 0;
    const bBlocked = b.severity === 'blocked' ? 1 : 0;
    if (aBlocked !== bBlocked) return bBlocked - aBlocked;

    const aOverdue = a.timeSeverity === 'overdue' ? 1 : 0;
    const bOverdue = b.timeSeverity === 'overdue' ? 1 : 0;
    if (aOverdue !== bOverdue) return bOverdue - aOverdue;

    const cDiff = conflictScore(b) - conflictScore(a);
    if (cDiff !== 0) return cDiff;

    const aDueSoon = a.timeSeverity === 'due_soon' ? 1 : 0;
    const bDueSoon = b.timeSeverity === 'due_soon' ? 1 : 0;
    if (aDueSoon !== bDueSoon) return bDueSoon - aDueSoon;

    const sevRank = (s: JobSignal['severity']) =>
      s === 'blocked' ? 0 : s === 'attention' ? 1 : 2;
    const sDiff = sevRank(a.severity) - sevRank(b.severity);
    if (sDiff !== 0) return sDiff;

    if (a.isInMotion !== b.isInMotion) return a.isInMotion ? -1 : 1;

    return a.projectNumber.localeCompare(b.projectNumber);
  });
}

function matchesJobQuery(s: JobSignal, q: string): boolean {
  if (!q) return true;
  return (
    (s.address || '').toLowerCase().includes(q) ||
    s.title.toLowerCase().includes(q) ||
    s.projectNumber.toLowerCase().includes(q) ||
    (s.clientName || '').toLowerCase().includes(q) ||
    s.profile.toLowerCase().includes(q) ||
    (s.deliveryLabel || '').toLowerCase().includes(q)
  );
}

function matchesLeadQuery(l: LeadSignal, q: string): boolean {
  if (!q) return true;
  return (
    (l.address || '').toLowerCase().includes(q) ||
    l.clientName.toLowerCase().includes(q) ||
    l.stageLabel.toLowerCase().includes(q) ||
    (l.linkedJobNumber || '').toLowerCase().includes(q)
  );
}

export function buildOpsFieldModel({
  pulse,
  leads,
  projects,
  quotes,
  companySettings,
  filter,
  query,
  nowIso
}: OpsFieldModelInput): OpsFieldModel {
  const q = query.trim().toLowerCase();

  const signalByJobId = new Map<string, JobSignal>();
  pulse.signals.forEach((s) => signalByJobId.set(s.jobId, s));

  const leadSignals = leads
    .filter((lead) => lead.stage !== 'won' && lead.stage !== 'lost')
    .map((lead) =>
      buildLeadSignal(lead, projects, {
        quotes,
        linkedSignalsByJobId: signalByJobId,
        companySettings,
        nowIso
      })
    );

  const linkedLeadByJobId = new Map<string, LeadSignal>();
  leadSignals.forEach((ls) => {
    if (ls.linkedJobId && !linkedLeadByJobId.has(ls.linkedJobId)) {
      linkedLeadByJobId.set(ls.linkedJobId, ls);
    }
  });

  const dueThisWeekIds = new Set<string>([
    ...pulse.buckets.rollFormDue.map((s) => s.jobId),
    ...pulse.buckets.siteThisWeek.map((s) => s.jobId)
  ]);
  const timeIds = new Set<string>([
    ...pulse.buckets.overdueSchedule.map((s) => s.jobId),
    ...pulse.buckets.rollFormDue.map((s) => s.jobId),
    ...pulse.buckets.siteThisWeek.map((s) => s.jobId),
    ...pulse.buckets.siteUpcoming.map((s) => s.jobId)
  ]);
  const logisticsIds = new Set<string>([
    ...pulse.buckets.logisticsAttention.map((s) => s.jobId),
    ...pulse.signals
      .filter((s) => Boolean(s.deliveryMethodId) || s.logisticsFlags.missingDeliveryMethod)
      .map((s) => s.jobId)
  ]);
  const commercialIds = new Set<string>(
    pulse.buckets.commercial.map((s) => s.jobId)
  );
  const leadLinkedJobIds = new Set<string>(Array.from(linkedLeadByJobId.keys()));

  const filterCounts: OpsFieldFilterCounts = {
    all: pulse.totals.jobs,
    blocked: pulse.totals.blocked,
    time: timeIds.size,
    logistics: logisticsIds.size,
    commercial: commercialIds.size,
    leads: leadSignals.length
  };

  const summary = computeOpsSummaryMetrics(pulse, leads);

  const matchesFilter = (s: JobSignal): boolean => {
    switch (filter) {
      case 'blocked':
        return s.severity === 'blocked' || s.timeSeverity === 'overdue';
      case 'time':
        return timeIds.has(s.jobId);
      case 'logistics':
        return logisticsIds.has(s.jobId);
      case 'commercial':
        return commercialIds.has(s.jobId);
      case 'leads':
        return leadLinkedJobIds.has(s.jobId);
      case 'all':
      default:
        return true;
    }
  };

  const allMatchingEntities = sortJobEntitiesDeterministically(
    pulse.signals.filter((s) => matchesFilter(s) && matchesJobQuery(s, q))
  );

  // Left priority column: blocked + overdue checkpoints
  const priorityEntities = allMatchingEntities.filter(
    (s) => s.severity === 'blocked' || s.timeSeverity === 'overdue'
  );
  const priorityIds = new Set(priorityEntities.map((s) => s.jobId));

  // Centre living grid: non-priority matching entities in 'all', or full filtered set when a narrow filter is picked
  const activeEntities =
    filter === 'all' || filter === 'blocked'
      ? allMatchingEntities.filter((s) => !priorityIds.has(s.jobId))
      : allMatchingEntities;

  // Deterministic single-surface lane partitioning (zero duplicate jobs across lanes)
  const dueOrLogisticsIds = new Set<string>([
    ...dueThisWeekIds,
    ...pulse.buckets.logisticsAttention.map((s) => s.jobId)
  ]);
  const lanes: OpsFieldLanes = {
    blocked: [],
    dueLogistics: [],
    quotes: [],
    active: []
  };
  allMatchingEntities.forEach((sig) => {
    if (sig.severity === 'blocked' || sig.timeSeverity === 'overdue') {
      lanes.blocked.push(sig);
    } else if (
      dueOrLogisticsIds.has(sig.jobId) ||
      sig.timeSeverity === 'due_soon'
    ) {
      lanes.dueLogistics.push(sig);
    } else if (commercialIds.has(sig.jobId)) {
      lanes.quotes.push(sig);
    } else {
      lanes.active.push(sig);
    }
  });

  const checkpoints = {
    overdue: pulse.buckets.overdueSchedule.filter((s) => matchesJobQuery(s, q)),
    rollFormDue: pulse.buckets.rollFormDue.filter((s) => matchesJobQuery(s, q)),
    craneAndDelivery: pulse.buckets.logisticsAttention.filter((s) =>
      matchesJobQuery(s, q)
    ),
    siteThisWeek: pulse.buckets.siteThisWeek.filter((s) => matchesJobQuery(s, q))
  };

  const matchingLeads = leadSignals
    .filter((l) => matchesLeadQuery(l, q))
    .slice()
    .sort((a, b) => {
      const rank = (s: LeadSignal['severity']) =>
        s === 'blocked' ? 0 : s === 'attention' ? 1 : 2;
      const rDiff = rank(a.severity) - rank(b.severity);
      if (rDiff !== 0) return rDiff;
      if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
      return b.daysOverdue - a.daysOverdue;
    });

  const unlinkedLeads = matchingLeads.filter((l) => !l.linkedJobId);

  return {
    filterCounts,
    summary,
    lanes,
    priorityEntities,
    activeEntities,
    allMatchingEntities,
    checkpoints,
    linkedLeadByJobId,
    unlinkedLeads,
    matchingLeads
  };
}
