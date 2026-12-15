import type { Lead, Project, Quote } from '../types/crm';
import type { OperationPulse } from '../ops/signals';
import { resolveJobWorkflowStage } from '../ops/signals';
import { evaluateQuoteFollowUp, toIsoDay } from './quoteFollowUp';
import { approvedVariationSummary } from './variations';

export type DashboardPeriod = 'this_month' | 'last_30_days' | 'this_quarter' | 'this_year';

export const DASHBOARD_PERIOD_LABELS: Record<DashboardPeriod, string> = {
  this_month: 'This month',
  last_30_days: 'Last 30 days',
  this_quarter: 'This quarter',
  this_year: 'This year'
};

export interface DashboardQuoteRow {
  id: string;
  quoteNumber: string;
  clientName: string;
  siteAddress: string;
  amountExGst: number;
  status: Quote['status'];
  followUpDueDate?: string;
  daysOverdue?: number;
  nextAction?: string;
  /** Quoted GP ex GST, set on GP booked rows. */
  gpExGst?: number;
}

export interface DashboardJobRow {
  id: string;
  projectNumber: string;
  clientName: string;
  siteAddress: string;
  valueExGst: number;
  stage: string;
  nextActionLabel?: string;
}

export interface DashboardLeadRow {
  id: string;
  clientName: string;
  projectAddress: string;
  estimatedValueExGst: number;
  stage: string;
  nextFollowUpDate?: string;
}

export interface DashboardFollowUpRow {
  kind: 'quote' | 'job' | 'lead';
  id: string;
  label: string;
  detail: string;
  amountExGst?: number;
  nextAction: string;
}

export interface DashboardReport {
  asAt: string;
  period: DashboardPeriod;
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  pipeline: {
    valueExGst: number;
    openQuoteCount: number;
    openLeadCount: number;
    quoteRows: DashboardQuoteRow[];
    leadRows: DashboardLeadRow[];
  };
  quotesOut: {
    count: number;
    valueExGst: number;
    waitingCount: number;
    rows: DashboardQuoteRow[];
  };
  won: {
    count: number;
    valueExGst: number;
    rows: DashboardQuoteRow[];
  };
  gpBooked: {
    valueExGst: number;
    knownCostCount: number;
    missingCostCount: number;
    rows: DashboardQuoteRow[];
  };
  gpForecast: {
    valueExGst: number;
    inHandExGst: number;
    pipelineWeightedExGst: number;
    pipelineUnweightedExGst: number;
    winRateUsed: number | null;
    activeJobCount: number;
    openQuoteCount: number;
  };
  jobsInProgress: {
    count: number;
    valueExGst: number;
    rows: DashboardJobRow[];
  };
  followUps: {
    total: number;
    quoteCount: number;
    jobCount: number;
    leadCount: number;
    rows: DashboardFollowUpRow[];
  };
  winRate: {
    accepted: number;
    declined: number;
    decisions: number;
    rate: number | null;
    missingDecisionDateCount: number;
  };
  daysToAccept: {
    averageDays: number | null;
    acceptedCount: number;
    missingDateCount: number;
  };
}

export interface DashboardReportInput {
  quotes: Quote[];
  projects: Project[];
  leads?: Lead[];
  pulse?: OperationPulse | null;
  now?: string;
  period?: DashboardPeriod;
}

function money(value: number): number {
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
}

function dayOf(value?: string | null): string | null {
  return toIsoDay(value);
}

function startOfPeriod(period: DashboardPeriod, today: string): string {
  const date = new Date(`${today}T00:00:00Z`);
  if (period === 'last_30_days') {
    date.setUTCDate(date.getUTCDate() - 29);
    return date.toISOString().slice(0, 10);
  }
  if (period === 'this_quarter') {
    const month = date.getUTCMonth();
    date.setUTCMonth(month - (month % 3), 1);
    return date.toISOString().slice(0, 10);
  }
  if (period === 'this_year') {
    return `${date.getUTCFullYear()}-01-01`;
  }
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

function inPeriod(value: string | null, start: string, end: string): boolean {
  return Boolean(value && value >= start && value <= end);
}

function quoteDecisionDate(quote: Quote): string | null {
  const audit = quote.auditTrail || [];
  if (quote.status === 'accepted') {
    return (
      dayOf(quote.acceptedBy?.timestamp) ||
      dayOf(quote.signedAt) ||
      dayOf(audit.find((entry) => entry.action === 'accepted')?.timestamp)
    );
  }
  if (quote.status === 'declined') {
    return dayOf(audit.find((entry) => entry.action === 'declined')?.timestamp);
  }
  return null;
}

function quoteSentBase(quote: Quote): string | null {
  return (
    dayOf(quote.sentAt) ||
    dayOf(quote.issueDate) ||
    dayOf((quote.auditTrail || []).find((entry) => entry.action === 'sent')?.timestamp)
  );
}

function isOpenQuote(quote: Quote): boolean {
  return quote.status === 'sent' || quote.status === 'viewed' || quote.status === 'viewed_by_client';
}

function approvedVariationValue(project?: Project): number {
  if (!project) return 0;
  // Uses the latest approved edition of each variation, never double-counts versions.
  return approvedVariationSummary(project).totals.subtotalExGst;
}

function quoteSellExGst(quote: Quote, project?: Project): number {
  return money((Number(quote.subtotalNZD) || 0) + approvedVariationValue(project));
}

function quoteGpExGst(quote: Quote, project?: Project): number | null {
  const cost = Number(quote.costTotalNZD);
  if (!Number.isFinite(cost)) return null;
  return money(quoteSellExGst(quote, project) - cost);
}

function quoteRow(quote: Quote, project?: Project): DashboardQuoteRow {
  return {
    id: quote.id,
    quoteNumber: quote.quoteNumber,
    clientName: quote.clientName,
    siteAddress: quote.siteAddress,
    amountExGst: quoteSellExGst(quote, project),
    status: quote.status
  };
}

function jobRow(project: Project, nextActionLabel?: string): DashboardJobRow {
  return {
    id: project.id,
    projectNumber: project.projectNumber,
    clientName: project.clientName,
    siteAddress: project.siteAddress,
    valueExGst: money(Number(project.contractValueNZD) || 0),
    stage: resolveJobWorkflowStage(project),
    nextActionLabel
  };
}

function leadRow(lead: Lead): DashboardLeadRow {
  return {
    id: lead.id,
    clientName: lead.clientName,
    projectAddress: lead.projectAddress,
    estimatedValueExGst: money(Number(lead.estimatedValueNZD) || 0),
    stage: lead.stage,
    nextFollowUpDate: lead.nextFollowUpDate
  };
}

/**
 * One accepted quote per job/base quote. Later accepted versions replace earlier
 * ones so a job is never counted twice.
 */
function latestAcceptedByJob(quotes: Quote[]): Quote[] {
  const byKey = new Map<string, Quote>();
  quotes
    .filter((quote) => quote.status === 'accepted')
    .forEach((quote) => {
      const key = quote.projectId || quote.baseQuoteNumber || quote.quoteNumber;
      const current = byKey.get(key);
      if (!current) {
        byKey.set(key, quote);
        return;
      }
      const currentDate = quoteDecisionDate(current) || current.createdAt || '';
      const nextDate = quoteDecisionDate(quote) || quote.createdAt || '';
      if (nextDate >= currentDate) byKey.set(key, quote);
    });
  return Array.from(byKey.values());
}

export function buildDashboardReport({
  quotes,
  projects,
  leads = [],
  pulse,
  now,
  period = 'this_month'
}: DashboardReportInput): DashboardReport {
  const asAt = now || new Date().toISOString();
  const today = dayOf(asAt) || new Date().toISOString().slice(0, 10);
  const periodStart = startOfPeriod(period, today);
  const periodEnd = today;
  const projectById = new Map(projects.map((project) => [project.id, project]));
  const quoteProject = (quote: Quote) => (quote.projectId ? projectById.get(quote.projectId) : undefined);

  const openQuotes = quotes.filter(isOpenQuote);
  const openQuoteRows = openQuotes.map((quote) => {
    const followUp = evaluateQuoteFollowUp(quote, asAt);
    return {
      ...quoteRow(quote, quoteProject(quote)),
      ...(followUp.dueDate ? { followUpDueDate: followUp.dueDate } : {}),
      daysOverdue: followUp.daysOverdue,
      nextAction: followUp.nextAction
    };
  });
  const openQuoteValue = openQuoteRows.reduce((sum, row) => sum + row.amountExGst, 0);

  const linkedLeadIds = new Set<string>();
  quotes.forEach((quote) => {
    if (quote.leadId) linkedLeadIds.add(quote.leadId);
  });
  projects.forEach((project) => {
    if (project.leadId) linkedLeadIds.add(project.leadId);
  });
  const openLeads = leads.filter(
    (lead) => lead.stage !== 'won' && lead.stage !== 'lost' && !linkedLeadIds.has(lead.id)
  );
  const openLeadRows = openLeads.map(leadRow);
  const openLeadValue = openLeadRows.reduce((sum, row) => sum + row.estimatedValueExGst, 0);

  const waitingRows = openQuotes
    .map((quote) => ({
      quote,
      followUp: evaluateQuoteFollowUp(quote, asAt)
    }))
    .filter((entry) => entry.followUp.needsFollowUp);

  const acceptedQuotes = latestAcceptedByJob(quotes);
  const wonQuotes = acceptedQuotes.filter((quote) =>
    inPeriod(quoteDecisionDate(quote), periodStart, periodEnd)
  );
  const wonRows = wonQuotes.map((quote) => quoteRow(quote, quoteProject(quote)));
  const wonValue = wonRows.reduce((sum, row) => sum + row.amountExGst, 0);

  const gpBookedRows: DashboardQuoteRow[] = [];
  let gpBooked = 0;
  let gpKnownCostCount = 0;
  let gpMissingCostCount = 0;
  wonQuotes.forEach((quote) => {
    const project = quoteProject(quote);
    const gp = quoteGpExGst(quote, project);
    if (gp === null) {
      gpMissingCostCount += 1;
      return;
    }
    gpKnownCostCount += 1;
    gpBooked += gp;
    gpBookedRows.push({ ...quoteRow(quote, project), gpExGst: gp });
  });

  const activeAccepted = acceptedQuotes.filter((quote) => {
    const project = quoteProject(quote);
    if (!project) return true;
    return resolveJobWorkflowStage(project) !== 'completed';
  });
  const inHand = activeAccepted.reduce((sum, quote) => {
    const gp = quoteGpExGst(quote, quoteProject(quote));
    return sum + (gp === null ? 0 : gp);
  }, 0);

  const openQuoteGp = openQuotes.reduce((sum, quote) => {
    const gp = quoteGpExGst(quote, quoteProject(quote));
    return sum + (gp === null ? 0 : gp);
  }, 0);

  const decisionQuotes = quotes.filter(
    (quote) => quote.status === 'accepted' || quote.status === 'declined'
  );
  const decisionInPeriod = decisionQuotes.filter((quote) =>
    inPeriod(quoteDecisionDate(quote), periodStart, periodEnd)
  );
  const acceptedDecisions = decisionInPeriod.filter((quote) => quote.status === 'accepted').length;
  const declinedDecisions = decisionInPeriod.filter((quote) => quote.status === 'declined').length;
  const decisions = acceptedDecisions + declinedDecisions;
  const winRate = decisions > 0 ? acceptedDecisions / decisions : null;
  const missingDecisionDateCount = decisionQuotes.filter(
    (quote) => !quoteDecisionDate(quote)
  ).length;

  const pipelineWeighted = winRate === null ? 0 : openQuoteGp * winRate;
  const gpForecast = inHand + (winRate === null ? openQuoteGp : pipelineWeighted);

  const jobsInProgress = projects.filter((project) => {
    const stage = resolveJobWorkflowStage(project);
    return (
      stage === 'active_onsite' ||
      stage === 'qa_snagging' ||
      project.status === 'in_progress' ||
      project.status === 'snagging'
    );
  });
  const jobRows = jobsInProgress.map((project) => jobRow(project));
  const jobsValue = jobRows.reduce((sum, row) => sum + row.valueExGst, 0);

  const followUpRows: DashboardFollowUpRow[] = waitingRows.map(({ quote, followUp }) => ({
    kind: 'quote',
    id: quote.id,
    label: quote.quoteNumber,
    detail: `${quote.clientName} · ${quote.siteAddress}`,
    amountExGst: quoteSellExGst(quote, quoteProject(quote)),
    nextAction: followUp.nextAction
  }));

  const overdueJobs = (pulse?.signals || []).filter(
    (signal) => signal.timeSeverity === 'overdue' && signal.stage !== 'completed'
  );
  overdueJobs.forEach((signal) => {
    followUpRows.push({
      kind: 'job',
      id: signal.jobId,
      label: signal.projectNumber,
      detail: `${signal.clientName || 'Job'} · ${signal.address || signal.title}`,
      amountExGst: money(signal.contractValueNZD || 0),
      nextAction: signal.timeSummaryLabel || signal.nextAction.label
    });
  });

  const overdueLeads = openLeads.filter(
    (lead) => Boolean(lead.nextFollowUpDate) && lead.nextFollowUpDate <= today
  );
  overdueLeads.forEach((lead) => {
    followUpRows.push({
      kind: 'lead',
      id: lead.id,
      label: lead.clientName,
      detail: lead.projectAddress,
      amountExGst: money(Number(lead.estimatedValueNZD) || 0),
      nextAction: `Follow up ${lead.nextFollowUpDate}`
    });
  });

  const acceptedWithDates = wonQuotes
    .map((quote) => {
      const decision = quoteDecisionDate(quote);
      const base = quoteSentBase(quote);
      if (!decision || !base) return null;
      const days = Math.round(
        (Date.parse(`${decision}T00:00:00Z`) - Date.parse(`${base}T00:00:00Z`)) / 86400000
      );
      return Number.isFinite(days) ? Math.max(0, days) : null;
    })
    .filter((days): days is number => days !== null);
  const averageDays =
    acceptedWithDates.length > 0
      ? Math.round(
          (acceptedWithDates.reduce((sum, days) => sum + days, 0) / acceptedWithDates.length) * 10
        ) / 10
      : null;

  return {
    asAt,
    period,
    periodLabel: DASHBOARD_PERIOD_LABELS[period],
    periodStart,
    periodEnd,
    pipeline: {
      valueExGst: money(openQuoteValue + openLeadValue),
      openQuoteCount: openQuotes.length,
      openLeadCount: openLeads.length,
      quoteRows: openQuoteRows,
      leadRows: openLeadRows
    },
    quotesOut: {
      count: openQuotes.length,
      valueExGst: money(openQuoteValue),
      waitingCount: waitingRows.length,
      rows: openQuoteRows
    },
    won: {
      count: wonRows.length,
      valueExGst: money(wonValue),
      rows: wonRows
    },
    gpBooked: {
      valueExGst: money(gpBooked),
      knownCostCount: gpKnownCostCount,
      missingCostCount: gpMissingCostCount,
      rows: gpBookedRows
    },
    gpForecast: {
      valueExGst: money(gpForecast),
      inHandExGst: money(inHand),
      pipelineWeightedExGst: money(pipelineWeighted),
      pipelineUnweightedExGst: money(openQuoteGp),
      winRateUsed: winRate,
      activeJobCount: activeAccepted.length,
      openQuoteCount: openQuotes.length
    },
    jobsInProgress: {
      count: jobRows.length,
      valueExGst: money(jobsValue),
      rows: jobRows
    },
    followUps: {
      total: followUpRows.length,
      quoteCount: waitingRows.length,
      jobCount: overdueJobs.length,
      leadCount: overdueLeads.length,
      rows: followUpRows
    },
    winRate: {
      accepted: acceptedDecisions,
      declined: declinedDecisions,
      decisions,
      rate: winRate,
      missingDecisionDateCount
    },
    daysToAccept: {
      averageDays,
      acceptedCount: wonQuotes.length,
      missingDateCount: wonQuotes.length - acceptedWithDates.length
    }
  };
}

/** Compact money for the headline row: $0, $1.2k, $482k, $1.2m. */
export function formatCompactNZD(value: number): string {
  const amount = Number.isFinite(value) ? value : 0;
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(amount);
  if (abs >= 1_000_000) {
    const millions = abs / 1_000_000;
    return `${sign}$${millions >= 10 ? Math.round(millions) : millions.toFixed(1).replace(/\.0$/, '')}m`;
  }
  if (abs >= 1_000) {
    const thousands = abs / 1_000;
    return `${sign}$${thousands >= 10 ? Math.round(thousands) : thousands.toFixed(1).replace(/\.0$/, '')}k`;
  }
  return `${sign}$${Math.round(abs)}`;
}
