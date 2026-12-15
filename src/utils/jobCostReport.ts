import type { CompanySettings } from '../lib/companySettings';
import type { Project, Quote } from '../types/crm';
import {
  computeJobCosting,
  jobStatusLabel,
  resolveAcceptedQuote,
  type JobCosting
} from './jobCosting';
import { roundCostNZD } from './materialOrderCost';
import { approvedVariationSummary } from './variations';

export interface JobCostReportFilters {
  from?: string;
  to?: string;
  client?: string;
  status?: Project['status'] | 'all' | '';
}

export interface NormalizedJobCostReportFilters {
  from: string;
  to: string;
  client: string;
  status: string;
}

export interface JobCostReportRow {
  project: Project;
  costing: JobCosting;
  activityDates: string[];
}

export interface JobCostReportTotals {
  jobCount: number;
  sellExGst: number;
  quoteSellExGst: number;
  materialsCostExGst: number;
  labourCostExGst: number;
  subcontractCostExGst: number;
  otherCostExGst: number;
  costSoFarExGst: number;
  forecastCostToFinishExGst: number;
  forecastTotalCostExGst: number;
  gpSoFarExGst: number;
  forecastGpExGst: number;
  forecastGpPercent: number;
  quoteGpExGst: number;
  gpVarianceExGst: number;
  belowMinimumCount: number;
}

export interface JobCostReportResult {
  rows: JobCostReportRow[];
  totals: JobCostReportTotals;
  filters: NormalizedJobCostReportFilters;
  clients: string[];
  generatedAt: string;
}

function dayOf(value?: string | null): string {
  if (!value) return '';
  const text = String(value).trim();
  if (!text) return '';
  return text.slice(0, 10);
}

function inRange(day: string, from: string, to: string): boolean {
  if (!day) return false;
  if (from && day < from) return false;
  if (to && day > to) return false;
  return true;
}

function activityDatesFor(project: Project, costing: JobCosting, quotes: Quote[]): string[] {
  const dates = new Set<string>();
  const quote = resolveAcceptedQuote(project, quotes);
  if (quote) {
    const accepted =
      dayOf(quote.acceptedBy?.timestamp) ||
      dayOf(quote.signedAt) ||
      dayOf(quote.issueDate) ||
      dayOf(quote.createdAt);
    if (accepted) dates.add(accepted);
  }
  for (const variation of approvedVariationSummary(project).records) {
    const approved =
      dayOf(variation.approvedAt) || dayOf(variation.sentAt) || dayOf(variation.requestedAt);
    if (approved) dates.add(approved);
  }
  const start = dayOf(project.startDate);
  if (start) dates.add(start);
  for (const line of costing.costLines) {
    const day = dayOf(line.date);
    if (day) dates.add(day);
  }
  return Array.from(dates).sort();
}

function normalizeFilters(filters?: JobCostReportFilters): NormalizedJobCostReportFilters {
  return {
    from: dayOf(filters?.from),
    to: dayOf(filters?.to),
    client: (filters?.client || '').trim(),
    status: filters?.status && filters.status !== 'all' ? filters.status : ''
  };
}

function emptyTotals(): JobCostReportTotals {
  return {
    jobCount: 0,
    sellExGst: 0,
    quoteSellExGst: 0,
    materialsCostExGst: 0,
    labourCostExGst: 0,
    subcontractCostExGst: 0,
    otherCostExGst: 0,
    costSoFarExGst: 0,
    forecastCostToFinishExGst: 0,
    forecastTotalCostExGst: 0,
    gpSoFarExGst: 0,
    forecastGpExGst: 0,
    forecastGpPercent: 0,
    quoteGpExGst: 0,
    gpVarianceExGst: 0,
    belowMinimumCount: 0
  };
}

/**
 * One cost and GP source for both the job screen and the report.
 * Every row uses the full job costing, so a job row always matches the job screen.
 * A date range selects jobs with quote, variation, start or cost activity in that range.
 */
export function buildJobCostReport(
  projects: Project[],
  quotes: Quote[],
  settings: Partial<CompanySettings> | null | undefined,
  filters?: JobCostReportFilters,
  nowIso: string = new Date().toISOString()
): JobCostReportResult {
  const normalized = normalizeFilters(filters);
  const clientLower = normalized.client.toLowerCase();
  const allRows: JobCostReportRow[] = [];
  const clientSet = new Set<string>();

  for (const project of projects || []) {
    const costing = computeJobCosting(project, quotes, settings);
    const hasData = costing.sellExGst > 0 || costing.costSoFarExGst > 0 || costing.costLines.length > 0;
    if (!hasData) continue;
    const activityDates = activityDatesFor(project, costing, quotes);
    clientSet.add(project.clientName);
    allRows.push({ project, costing, activityDates });
  }

  const clients = Array.from(clientSet).sort((a, b) => a.localeCompare(b));
  const hasDateFilter = Boolean(normalized.from || normalized.to);

  const rows = allRows
    .filter((row) => {
      if (
        clientLower &&
        clientLower !== 'all' &&
        !row.costing.clientName.toLowerCase().includes(clientLower)
      ) {
        return false;
      }
      if (normalized.status && row.costing.status !== normalized.status) return false;
      if (hasDateFilter) {
        const hit = row.activityDates.some((day) => inRange(day, normalized.from, normalized.to));
        if (!hit) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const clientDiff = a.costing.clientName.localeCompare(b.costing.clientName);
      if (clientDiff !== 0) return clientDiff;
      return a.costing.projectNumber.localeCompare(b.costing.projectNumber);
    });

  const totals = emptyTotals();
  for (const row of rows) {
    const c = row.costing;
    totals.jobCount += 1;
    totals.sellExGst += c.sellExGst;
    totals.quoteSellExGst += c.quoteSellExGst;
    totals.materialsCostExGst += c.materialsCostExGst;
    totals.labourCostExGst += c.labourCostExGst;
    totals.subcontractCostExGst += c.subcontractCostExGst;
    totals.otherCostExGst += c.otherCostExGst;
    totals.costSoFarExGst += c.costSoFarExGst;
    totals.forecastCostToFinishExGst += c.forecastCostToFinishExGst;
    totals.forecastTotalCostExGst += c.forecastTotalCostExGst;
    totals.gpSoFarExGst += c.gpSoFarExGst;
    totals.forecastGpExGst += c.forecastGpExGst;
    totals.quoteGpExGst += c.quoteGpExGst;
    totals.gpVarianceExGst += c.gpVarianceExGst;
    if (c.belowMinimumGp) totals.belowMinimumCount += 1;
  }
  const totalKeys: Array<keyof JobCostReportTotals> = [
    'sellExGst',
    'quoteSellExGst',
    'materialsCostExGst',
    'labourCostExGst',
    'subcontractCostExGst',
    'otherCostExGst',
    'costSoFarExGst',
    'forecastCostToFinishExGst',
    'forecastTotalCostExGst',
    'gpSoFarExGst',
    'forecastGpExGst',
    'quoteGpExGst',
    'gpVarianceExGst'
  ];
  for (const key of totalKeys) {
    totals[key] = roundCostNZD(totals[key]);
  }
  totals.forecastGpPercent =
    totals.sellExGst > 0 ? Math.round((totals.forecastGpExGst / totals.sellExGst) * 1000) / 10 : 0;

  return { rows, totals, filters: normalized, clients, generatedAt: nowIso };
}

export function describeReportFilters(filters: NormalizedJobCostReportFilters): string {
  const parts: string[] = [];
  if (filters.from || filters.to) {
    const from = filters.from || 'First date';
    const to = filters.to || 'Latest date';
    parts.push(`${from} to ${to}`);
  } else {
    parts.push('All dates');
  }
  parts.push(
    filters.client && filters.client !== 'all' ? `Client: ${filters.client}` : 'All clients'
  );
  if (filters.status) {
    parts.push(`Status: ${jobStatusLabel(filters.status as Project['status'])}`);
  } else {
    parts.push('All statuses');
  }
  return parts.join(' · ');
}
