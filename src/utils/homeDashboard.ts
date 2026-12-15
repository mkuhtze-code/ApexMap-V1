import type { CompanySettings } from '../lib/companySettings';
import { getToolSettings } from '../lib/toolSettings';
import type { Project, Quote, QuoteStatus } from '../types/crm';
import { jobStatusLabel, type JobCosting } from './jobCosting';
import { buildJobCostReport } from './jobCostReport';
import { roundCostNZD } from './materialOrderCost';
import { purchaseOrderAllReceived, purchaseOrderTotals } from './purchaseOrders';
import { evaluateQuoteFollowUp, toIsoDay } from './quoteFollowUp';
import {
  approvedVariationEditions,
  approvedVariationSummary,
  variationLabel,
  variationSubtotalExGst
} from './variations';

export type HomeSource = 'stored' | 'device' | 'demo';

export type HomeRowKind = 'job' | 'quote' | 'po' | 'sales_order' | 'variation' | 'invoice';

export interface HomeRow {
  key: string;
  kind: HomeRowKind;
  projectId?: string;
  quoteId?: string;
  title: string;
  subtitle: string;
  detail: string;
  date?: string;
  days?: number;
  valueExGst?: number;
  gpPercent?: number;
  minimumGpPercent?: number;
  tone?: 'normal' | 'warning' | 'danger';
}

export interface HomeCardBase {
  meaning: string;
  empty: string;
  count: number;
  rows: HomeRow[];
}

export interface HomeValueCard extends HomeCardBase {
  valueExGst: number;
}

export interface HomePeriodCard extends HomeValueCard {
  previousValueExGst: number;
  previousCount: number;
  comparison: string;
  percent?: number | null;
  previousPercent?: number | null;
}

export interface HomeStageGroup {
  key: 'sent' | 'viewed';
  label: string;
  count: number;
  valueExGst: number;
  rows: HomeRow[];
}

export interface HomePipelineCard extends HomeValueCard {
  stages: HomeStageGroup[];
}

export interface HomeFollowUpsCard extends HomeCardBase {
  today: { count: number; rows: HomeRow[] };
  thisWeek: { count: number; rows: HomeRow[] };
}

export interface HomeBelowMinimumCard extends HomeCardBase {
  minimumGpPercent: number;
}

export interface HomeGpTrendMonth {
  key: string;
  label: string;
  year: number;
  gpExGst: number;
  gpPercent: number | null;
  jobCount: number;
  barPercent: number;
  negative: boolean;
}

export interface HomeGpTrend {
  meaning: string;
  empty: string;
  hasActivity: boolean;
  months: HomeGpTrendMonth[];
}

export interface HomeQuoteFactsSummary {
  missing: number;
  fillable: number;
  unfillable: number;
}

export interface HomeDashboard {
  asAt: string;
  today: string;
  source: HomeSource;
  gstPercent: number;
  minimumGpPercent: number;
  notes: string[];
  quoteFacts?: HomeQuoteFactsSummary;
  pipeline: HomePipelineCard;
  won: HomePeriodCard;
  invoiced: HomePeriodCard;
  grossProfit: HomePeriodCard;
  onSiteThisWeek: HomeCardBase;
  startingSoon: HomeCardBase;
  overdue: HomeCardBase;
  belowMinimumGp: HomeBelowMinimumCard;
  quotesWaiting: HomeValueCard;
  followUps: HomeFollowUpsCard;
  posAwaiting: HomeValueCard;
  posLate: HomeValueCard;
  salesAwaiting: HomeValueCard;
  variationsApproved: HomeValueCard;
  gpTrend: HomeGpTrend;
}

export interface BuildHomeDashboardInput {
  projects: Project[];
  quotes: Quote[];
  settings?: Partial<CompanySettings> | null;
  now?: string;
  source?: HomeSource;
  notes?: string[];
  quoteFacts?: HomeQuoteFactsSummary;
}

const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec'
];

const OPEN_QUOTE_STATUSES: QuoteStatus[] = ['sent', 'viewed', 'viewed_by_client'];

function dayOf(value?: string | null): string {
  return toIsoDay(value) || '';
}

function addDays(day: string, delta: number): string {
  const ms = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(ms)) return day;
  const date = new Date(ms);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

function daysBetween(fromDay: string, toDay: string): number {
  const fromMs = Date.parse(`${fromDay}T00:00:00Z`);
  const toMs = Date.parse(`${toDay}T00:00:00Z`);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) return 0;
  return Math.round((toMs - fromMs) / 86400000);
}

function monthEndOf(day: string): string {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const last = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  return last;
}

function monthKeyOf(day: string): string {
  return day.slice(0, 7);
}

function monthStartForKey(key: string): string {
  return `${key}-01`;
}

function addMonthsToKey(key: string, delta: number): string {
  const year = Number(key.slice(0, 4));
  const month = Number(key.slice(5, 7));
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function weekRangeOf(today: string): { start: string; end: string } {
  const ms = Date.parse(`${today}T00:00:00Z`);
  const date = new Date(ms);
  const dow = date.getUTCDay();
  const offset = (dow + 6) % 7;
  const start = addDays(today, -offset);
  const end = addDays(start, 6);
  return { start, end };
}

function formatDayLabel(day: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return day || '';
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const date = Number(day.slice(8, 10));
  return `${date} ${MONTH_LABELS[month - 1] || ''} ${year}`.trim();
}

function moneyText(value: number): string {
  const rounded = Math.round(Number.isFinite(value) ? value : 0);
  const sign = rounded < 0 ? '-' : '';
  const grouped = String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}$${grouped}`;
}

function compareToLastMonth(current: number, previous: number, noneText: string): string {
  const diff = roundCostNZD(current - previous);
  if (current === 0 && previous === 0) return noneText;
  if (current === 0) return `Nothing this month; last month was ${moneyText(previous)}.`;
  if (diff > 0) return `Up ${moneyText(diff)} on last month.`;
  if (diff < 0) return `Down ${moneyText(Math.abs(diff))} on last month.`;
  return 'Same as last month.';
}

function quoteStatusLabel(status: QuoteStatus): string {
  switch (status) {
    case 'sent':
      return 'Sent';
    case 'viewed':
    case 'viewed_by_client':
      return 'Viewed';
    case 'accepted':
      return 'Accepted';
    case 'declined':
      return 'Declined';
    case 'expired':
      return 'Expired';
    case 'superseded':
      return 'Superseded';
    case 'cancelled':
      return 'Cancelled';
    default:
      return 'Draft';
  }
}

function quoteDecisionDay(quote: Quote): string {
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
  return '';
}

function quoteSentDay(quote: Quote): string {
  const audit = quote.auditTrail || [];
  return (
    dayOf(quote.sentAt) ||
    dayOf(quote.issueDate) ||
    dayOf(audit.find((entry) => entry.action === 'sent')?.timestamp) ||
    dayOf(quote.createdAt)
  );
}

function isOpenQuote(quote: Quote): boolean {
  return OPEN_QUOTE_STATUSES.includes(quote.status);
}

function approvedVariationValue(project: Project | undefined, gstPercent: number): number {
  if (!project) return 0;
  return approvedVariationSummary(project, gstPercent).totals.subtotalExGst;
}

function quoteSellExGst(quote: Quote, project: Project | undefined, gstPercent: number): number {
  return roundCostNZD((Number(quote.subtotalNZD) || 0) + approvedVariationValue(project, gstPercent));
}

/** One accepted quote per job or base quote, latest decision wins. */
function latestAcceptedByJob(quotes: Quote[]): Quote[] {
  const byKey = new Map<string, Quote>();
  for (const quote of quotes) {
    if (quote.status !== 'accepted') continue;
    const key = quote.projectId || quote.baseQuoteNumber || quote.quoteNumber;
    const current = byKey.get(key);
    if (!current) {
      byKey.set(key, quote);
      continue;
    }
    const currentDay = quoteDecisionDay(current) || current.createdAt || '';
    const nextDay = quoteDecisionDay(quote) || quote.createdAt || '';
    if (nextDay >= currentDay) byKey.set(key, quote);
  }
  return Array.from(byKey.values());
}

function isActiveJob(project: Project): boolean {
  return project.status !== 'completed' && project.jobStage !== 'completed';
}

function jobSubtitle(project: Project): string {
  return [project.clientName, project.siteAddress].filter(Boolean).join(' · ');
}

function quoteSubtitle(quote: Quote, project: Project | undefined): string {
  const client = quote.clientName || project?.clientName || '';
  const site = quote.siteAddress || project?.siteAddress || '';
  return [client, site].filter(Boolean).join(' · ');
}

function quoteRow(
  quote: Quote,
  project: Project | undefined,
  gstPercent: number,
  today: string,
  options?: { includeFollowUp?: boolean }
): HomeRow {
  const sentDay = quoteSentDay(quote);
  const daysWaiting = sentDay ? Math.max(0, daysBetween(sentDay, today)) : 0;
  const valueExGst = quoteSellExGst(quote, project, gstPercent);
  const parts: string[] = [quoteStatusLabel(quote.status)];
  if (sentDay) {
    parts.push(daysWaiting === 0 ? 'Sent today' : `${daysWaiting} day${daysWaiting === 1 ? '' : 's'} waiting`);
  } else {
    parts.push('No send date');
  }
  if (options?.includeFollowUp) {
    const followUp = evaluateQuoteFollowUp(quote, `${today}T12:00:00Z`);
    if (followUp.dueDate) {
      if (followUp.needsFollowUp && followUp.daysOverdue > 0) {
        parts.push(`follow-up overdue ${followUp.daysOverdue}d`);
      } else if (followUp.dueToday) {
        parts.push('follow-up due today');
      } else if (followUp.dueDate > today) {
        parts.push(`follow-up ${formatDayLabel(followUp.dueDate)}`);
      }
    }
  }
  return {
    key: `quote-${quote.id}`,
    kind: 'quote',
    ...(quote.projectId ? { projectId: quote.projectId } : {}),
    quoteId: quote.id,
    title: quote.quoteNumber,
    subtitle: quoteSubtitle(quote, project),
    detail: parts.join(' · '),
    ...(sentDay ? { date: sentDay } : {}),
    days: daysWaiting,
    valueExGst
  };
}

function projectRow(
  project: Project,
  detail: string,
  keyPart: string,
  extras?: Partial<HomeRow>
): HomeRow {
  return {
    key: `job-${project.id}-${keyPart}`,
    kind: 'job',
    projectId: project.id,
    title: project.projectNumber,
    subtitle: jobSubtitle(project),
    detail,
    ...extras
  };
}

function poRow(
  project: Project,
  order: NonNullable<Project['materialOrders']>[number],
  gstPercent: number,
  today: string
): HomeRow {
  const requiredBy = dayOf(order.requiredByDate);
  const daysLate = requiredBy && requiredBy < today ? daysBetween(requiredBy, today) : 0;
  const parts: string[] = [order.supplier || 'Supplier', order.status];
  if (requiredBy) {
    parts.push(
      daysLate > 0
        ? `needed ${formatDayLabel(requiredBy)} · ${daysLate} day${daysLate === 1 ? '' : 's'} late`
        : `needed ${formatDayLabel(requiredBy)}`
    );
  } else {
    parts.push('no required-by date');
  }
  return {
    key: `po-${order.id}`,
    kind: 'po',
    projectId: project.id,
    title: order.orderNumber || 'PO draft',
    subtitle: jobSubtitle(project),
    detail: parts.join(' · '),
    ...(requiredBy ? { date: requiredBy } : {}),
    ...(daysLate > 0 ? { days: daysLate } : {}),
    valueExGst: purchaseOrderTotals(order, gstPercent).subtotalExGst,
    ...(daysLate > 0 ? { tone: 'warning' as const } : {})
  };
}

function isPoAwaitingReceipt(order: NonNullable<Project['materialOrders']>[number]): boolean {
  if (purchaseOrderAllReceived(order)) return false;
  return (
    order.status === 'Sent' ||
    order.status === 'Part received' ||
    order.status === 'Dispatched / In Transit' ||
    order.status === 'Sent to The Roofing Store'
  );
}

function gpRowFromCosting(costing: JobCosting, project: Project): HomeRow {
  return {
    key: `gp-${project.id}`,
    kind: 'job',
    projectId: project.id,
    title: costing.projectNumber,
    subtitle: jobSubtitle(project),
    detail: `${jobStatusLabel(costing.status)} · sell ${moneyText(costing.sellExGst)} · cost so far ${moneyText(costing.costSoFarExGst)}`,
    valueExGst: costing.forecastGpExGst,
    gpPercent: costing.forecastGpPercent,
    minimumGpPercent: costing.minimumGpPercent,
    tone: costing.belowMinimumGp
      ? 'warning'
      : costing.forecastGpExGst < 0
        ? 'danger'
        : 'normal'
  };
}

/**
 * Morning home numbers, built on the server from stored records.
 * Cost and gross profit use the same job cost report source as the job screen,
 * so the two screens can never disagree.
 */
export function buildHomeDashboard({
  projects,
  quotes,
  settings,
  now,
  source = 'stored',
  notes = [],
  quoteFacts
}: BuildHomeDashboardInput): HomeDashboard {
  const asAt = now || new Date().toISOString();
  const today = dayOf(asAt) || new Date().toISOString().slice(0, 10);
  const tools = getToolSettings(settings);
  const gstPercent =
    settings?.toolSettings?.quoting?.gstEnabled === false
      ? 0
      : Number.isFinite(Number(settings?.commercial?.gstPercent))
        ? Number(settings?.commercial?.gstPercent)
        : 15;
  const minimumGpPercent = tools.quoting.minimumGpPercent;
  const projectList = projects || [];
  const quoteList = quotes || [];
  const projectById = new Map(projectList.map((project) => [project.id, project]));

  const currentMonthKey = monthKeyOf(today);
  const currentMonthStart = monthStartForKey(currentMonthKey);
  const currentMonthEnd = monthEndOf(currentMonthStart);
  const previousMonthKey = addMonthsToKey(currentMonthKey, -1);
  const previousMonthStart = monthStartForKey(previousMonthKey);
  const previousMonthEnd = monthEndOf(previousMonthStart);
  const week = weekRangeOf(today);

  // ---------------------------------------------------------------- money top
  const openQuotes = quoteList.filter(isOpenQuote);
  const openQuoteRows = openQuotes
    .map((quote) => quoteRow(quote, quote.projectId ? projectById.get(quote.projectId) : undefined, gstPercent, today))
    .sort((a, b) => (b.days || 0) - (a.days || 0));
  const sentRows = openQuoteRows.filter((row) => {
    const quote = openQuotes.find((item) => item.id === row.quoteId);
    return quote?.status === 'sent';
  });
  const viewedRows = openQuoteRows.filter((row) => {
    const quote = openQuotes.find((item) => item.id === row.quoteId);
    return quote?.status === 'viewed' || quote?.status === 'viewed_by_client';
  });
  const sumRows = (rows: HomeRow[]): number =>
    roundCostNZD(rows.reduce((sum, row) => sum + (row.valueExGst || 0), 0));
  const pipelineValue = sumRows(openQuoteRows);

  const acceptedQuotes = latestAcceptedByJob(quoteList);
  const wonInMonth = (start: string, end: string): Quote[] =>
    acceptedQuotes.filter((quote) => {
      const decisionDay = quoteDecisionDay(quote);
      return Boolean(decisionDay && decisionDay >= start && decisionDay <= end);
    });
  const thisMonthWon = wonInMonth(currentMonthStart, currentMonthEnd);
  const lastMonthWon = wonInMonth(previousMonthStart, previousMonthEnd);
  const wonRows: HomeRow[] = thisMonthWon
    .map((quote) => {
      const project = quote.projectId ? projectById.get(quote.projectId) : undefined;
      const decisionDay = quoteDecisionDay(quote);
      return {
        ...quoteRow(quote, project, gstPercent, today),
        key: `won-${quote.id}`,
        detail: `Accepted ${formatDayLabel(decisionDay)} · ${quoteStatusLabel(quote.status)}`,
        date: decisionDay
      };
    })
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const wonValue = sumRows(wonRows);
  const lastMonthWonValue = roundCostNZD(
    lastMonthWon.reduce((sum, quote) => {
      const project = quote.projectId ? projectById.get(quote.projectId) : undefined;
      return sum + quoteSellExGst(quote, project, gstPercent);
    }, 0)
  );

  // Invoices issued this month and last month, ex GST (amountNZD).
  interface InvoiceHit {
    row: HomeRow;
    amount: number;
  }
  const invoiceHits = (start: string, end: string): InvoiceHit[] => {
    const hits: InvoiceHit[] = [];
    for (const project of projectList) {
      for (const invoice of project.invoices || []) {
        if (invoice.status === 'draft') continue;
        const issuedDay = dayOf(invoice.dateIssued);
        if (!issuedDay || issuedDay < start || issuedDay > end) continue;
        const amount = Number(invoice.amountNZD);
        if (!Number.isFinite(amount)) continue;
        const statusText =
          invoice.status === 'paid'
            ? 'Paid'
            : invoice.status === 'overdue'
              ? 'Overdue'
              : 'Issued';
        hits.push({
          amount: roundCostNZD(amount),
          row: {
            key: `invoice-${invoice.id}`,
            kind: 'invoice',
            projectId: project.id,
            title: invoice.invoiceNumber || 'Invoice',
            subtitle: `${project.projectNumber} · ${project.clientName}`,
            detail: `${invoice.claimStage || 'Progress claim'} · ${statusText}`,
            date: issuedDay,
            valueExGst: roundCostNZD(amount)
          }
        });
      }
    }
    return hits.sort((a, b) => String(b.row.date || '').localeCompare(String(a.row.date || '')));
  };
  const thisMonthInvoices = invoiceHits(currentMonthStart, currentMonthEnd);
  const lastMonthInvoices = invoiceHits(previousMonthStart, previousMonthEnd);
  const invoicedRows = thisMonthInvoices.map((hit) => hit.row);
  const invoicedValue = roundCostNZD(thisMonthInvoices.reduce((sum, hit) => sum + hit.amount, 0));
  const lastMonthInvoicedValue = roundCostNZD(
    lastMonthInvoices.reduce((sum, hit) => sum + hit.amount, 0)
  );

  // Gross profit this month: same report and range as the Job Cost Report.
  const thisMonthReport = buildJobCostReport(
    projectList,
    quoteList,
    settings,
    { from: currentMonthStart, to: currentMonthEnd },
    asAt
  );
  const lastMonthReport = buildJobCostReport(
    projectList,
    quoteList,
    settings,
    { from: previousMonthStart, to: previousMonthEnd },
    asAt
  );
  const grossProfitValue = thisMonthReport.totals.forecastGpExGst;
  const grossProfitPercent =
    thisMonthReport.totals.sellExGst > 0 ? thisMonthReport.totals.forecastGpPercent : null;
  const lastMonthGrossProfitValue = lastMonthReport.totals.forecastGpExGst;
  const lastMonthGrossProfitPercent =
    lastMonthReport.totals.sellExGst > 0 ? lastMonthReport.totals.forecastGpPercent : null;
  const grossProfitRows = thisMonthReport.rows
    .map((row) => gpRowFromCosting(row.costing, row.project))
    .sort((a, b) => (a.gpPercent || 0) - (b.gpPercent || 0));

  // ------------------------------------------------------------- work in hand
  const onSiteRows: HomeRow[] = [];
  const startingSoonRows: HomeRow[] = [];
  const overdueRows: HomeRow[] = [];
  const fourteenDaysOut = addDays(today, 14);

  for (const project of projectList) {
    if (!isActiveJob(project)) continue;
    const inProgressNow =
      project.status === 'in_progress' ||
      project.status === 'snagging' ||
      project.jobStage === 'active_onsite' ||
      project.jobStage === 'qa_snagging';
    const siteDates = [
      dayOf(project.installStartDate),
      dayOf(project.deliveryDate),
      ...(project.fieldSchedule || []).map((event) => dayOf(event.date))
    ]
      .filter(Boolean)
      .sort();
    const thisWeekDate = siteDates.find((day) => day >= week.start && day <= week.end);
    if (inProgressNow || thisWeekDate) {
      const detailParts: string[] = [jobStatusLabel(project.status)];
      if (thisWeekDate) detailParts.push(`site ${formatDayLabel(thisWeekDate)}`);
      onSiteRows.push(
        projectRow(project, detailParts.join(' · '), 'onsite', {
          ...(thisWeekDate ? { date: thisWeekDate } : {})
        })
      );
    }

    const startDay = dayOf(project.installStartDate) || dayOf(project.startDate);
    if (startDay && startDay >= today && startDay <= fourteenDaysOut) {
      startingSoonRows.push(
        projectRow(
          project,
          `${dayOf(project.installStartDate) ? 'Install starts' : 'Job starts'} ${formatDayLabel(startDay)} · ${jobStatusLabel(project.status)}`,
          'starting',
          { date: startDay }
        )
      );
    }

    const dueDay = dayOf(project.targetCompletionDate) || dayOf(project.estimatedCompletionDate);
    if (dueDay && dueDay < today) {
      const daysLate = daysBetween(dueDay, today);
      overdueRows.push(
        projectRow(
          project,
          `Target was ${formatDayLabel(dueDay)} · ${daysLate} day${daysLate === 1 ? '' : 's'} late`,
          'overdue',
          { date: dueDay, days: daysLate, tone: 'warning' }
        )
      );
    }
  }
  onSiteRows.sort((a, b) =>
    String(a.date || '9999').localeCompare(String(b.date || '9999')) ||
    a.title.localeCompare(b.title)
  );
  startingSoonRows.sort(
    (a, b) =>
      String(a.date || '').localeCompare(String(b.date || '')) || a.title.localeCompare(b.title)
  );
  overdueRows.sort((a, b) => (b.days || 0) - (a.days || 0) || a.title.localeCompare(b.title));

  const allCostReport = buildJobCostReport(projectList, quoteList, settings, undefined, asAt);
  const belowMinimumRows = allCostReport.rows
    .filter((row) => row.costing.belowMinimumGp)
    .map((row) => ({
      ...gpRowFromCosting(row.costing, row.project),
      key: `below-${row.project.id}`,
      detail: `Forecast GP ${row.costing.forecastGpPercent}% is under the ${row.costing.minimumGpPercent}% minimum · sell ${moneyText(row.costing.sellExGst)}`
    }))
    .sort((a, b) => (a.gpPercent || 0) - (b.gpPercent || 0));

  // ------------------------------------------------------- quotes & follow-ups
  const openNoReply = openQuotes.filter((quote) => (quote.clientReplies?.length || 0) === 0);
  const waitingRows = openNoReply
    .map((quote) =>
      quoteRow(
        quote,
        quote.projectId ? projectById.get(quote.projectId) : undefined,
        gstPercent,
        today,
        { includeFollowUp: true }
      )
    )
    .sort((a, b) => (b.days || 0) - (a.days || 0));
  const waitingValue = sumRows(waitingRows);

  const followUpTodayRows: HomeRow[] = [];
  const followUpWeekRows: HomeRow[] = [];
  for (const quote of openNoReply) {
    const state = evaluateQuoteFollowUp(quote, `${today}T12:00:00Z`, tools.crm.followUpDays);
    if (!state.dueDate) continue;
    if (state.dueDate === today) {
      const row = quoteRow(
        quote,
        quote.projectId ? projectById.get(quote.projectId) : undefined,
        gstPercent,
        today
      );
      followUpTodayRows.push({
        ...row,
        key: `followup-today-${quote.id}`,
        detail: `Due today · ${state.nextAction}`
      });
    } else if (state.dueDate > today && state.dueDate <= week.end) {
      const row = quoteRow(
        quote,
        quote.projectId ? projectById.get(quote.projectId) : undefined,
        gstPercent,
        today
      );
      followUpWeekRows.push({
        ...row,
        key: `followup-week-${quote.id}`,
        date: state.dueDate,
        detail: `Due ${formatDayLabel(state.dueDate)} · ${state.nextAction}`
      });
    }
  }
  followUpWeekRows.sort((a, b) =>
    String(a.date || '').localeCompare(String(b.date || '')) ||
    a.title.localeCompare(b.title)
  );

  // --------------------------------------------------------------- purchasing
  const awaitingPoRows: HomeRow[] = [];
  const latePoRows: HomeRow[] = [];
  for (const project of projectList) {
    for (const order of project.materialOrders || []) {
      if (!isPoAwaitingReceipt(order)) continue;
      const row = poRow(project, order, gstPercent, today);
      awaitingPoRows.push(row);
      if (row.date && row.date < today) latePoRows.push(row);
    }
  }
  awaitingPoRows.sort((a, b) =>
    String(a.date || '9999').localeCompare(String(b.date || '9999')) ||
    a.title.localeCompare(b.title)
  );
  latePoRows.sort((a, b) =>
    String(a.date || '').localeCompare(String(b.date || '')) || a.title.localeCompare(b.title)
  );
  const awaitingPoValue = sumRows(awaitingPoRows);
  const latePoValue = sumRows(latePoRows);

  // -------------------------------------------------------------------- sales
  const salesAwaitingRows: HomeRow[] = [];
  for (const project of projectList) {
    for (const order of project.salesOrders || []) {
      if (order.status !== 'sent') continue;
      const sentDay = dayOf(order.sentAt) || dayOf(order.orderDate);
      const daysWaiting = sentDay ? Math.max(0, daysBetween(sentDay, today)) : 0;
      salesAwaitingRows.push({
        key: `so-${order.id}`,
        kind: 'sales_order',
        projectId: project.id,
        title: order.orderNumber || 'Sales order',
        subtitle: `${order.clientName || project.clientName} · ${order.siteAddress || project.siteAddress}`,
        detail: `Sent ${sentDay ? formatDayLabel(sentDay) : 'date not set'} · ${daysWaiting} day${daysWaiting === 1 ? '' : 's'} waiting`,
        ...(sentDay ? { date: sentDay } : {}),
        days: daysWaiting,
        valueExGst: roundCostNZD(Number(order.subtotalNZD) || 0)
      });
    }
  }
  salesAwaitingRows.sort((a, b) => (b.days || 0) - (a.days || 0) || a.title.localeCompare(b.title));
  const salesAwaitingValue = sumRows(salesAwaitingRows);

  const approvedVariationRows: HomeRow[] = [];
  for (const project of projectList) {
    for (const variation of approvedVariationEditions(project.variations || [])) {
      const approvedDay = dayOf(variation.approvedAt) || dayOf(variation.updatedAt);
      if (!approvedDay || monthKeyOf(approvedDay) !== currentMonthKey) continue;
      approvedVariationRows.push({
        key: `variation-${variation.id}`,
        kind: 'variation',
        projectId: project.id,
        title: variationLabel(variation),
        subtitle: jobSubtitle(project),
        detail: `${variation.title || 'Variation'} · approved ${formatDayLabel(approvedDay)}`,
        date: approvedDay,
        valueExGst: variationSubtotalExGst(variation)
      });
    }
  }
  approvedVariationRows.sort((a, b) =>
    String(b.date || '').localeCompare(String(a.date || '')) || a.title.localeCompare(b.title)
  );
  const approvedVariationValueTotal = sumRows(approvedVariationRows);

  // ------------------------------------------------------------------ GP trend
  const trendMonthsRaw: Array<Omit<HomeGpTrendMonth, 'barPercent' | 'negative'>> = [];
  for (let offset = 5; offset >= 0; offset -= 1) {
    const key = addMonthsToKey(currentMonthKey, -offset);
    const start = monthStartForKey(key);
    const end = monthEndOf(start);
    const report = buildJobCostReport(
      projectList,
      quoteList,
      settings,
      { from: start, to: end },
      asAt
    );
    const gpExGst = report.totals.forecastGpExGst;
    trendMonthsRaw.push({
      key,
      label: MONTH_LABELS[Number(key.slice(5, 7)) - 1] || key,
      year: Number(key.slice(0, 4)),
      gpExGst,
      gpPercent: report.totals.sellExGst > 0 ? report.totals.forecastGpPercent : null,
      jobCount: report.totals.jobCount
    });
  }
  const maxAbsGp = Math.max(0, ...trendMonthsRaw.map((month) => Math.abs(month.gpExGst)));
  const trendMonths: HomeGpTrendMonth[] = trendMonthsRaw.map((month) => ({
    ...month,
    barPercent: maxAbsGp > 0 ? Math.round((Math.abs(month.gpExGst) / maxAbsGp) * 100) : 0,
    negative: month.gpExGst < 0
  }));
  const trendHasActivity = trendMonths.some((month) => month.jobCount > 0 || month.gpExGst !== 0);

  return {
    asAt,
    today,
    source,
    gstPercent,
    minimumGpPercent,
    notes,
    ...(quoteFacts ? { quoteFacts } : {}),
    pipeline: {
      meaning: 'Quotes sent or viewed and not answered yet, ex GST.',
      empty: 'No quotes are out. Send a quote from a job.',
      count: openQuoteRows.length,
      valueExGst: pipelineValue,
      rows: openQuoteRows,
      stages: [
        {
          key: 'sent',
          label: 'Sent',
          count: sentRows.length,
          valueExGst: sumRows(sentRows),
          rows: sentRows
        },
        {
          key: 'viewed',
          label: 'Viewed',
          count: viewedRows.length,
          valueExGst: sumRows(viewedRows),
          rows: viewedRows
        }
      ]
    },
    won: {
      meaning: 'Quotes accepted this month, ex GST.',
      empty: 'No wins this month. Follow up quotes waiting on clients.',
      count: wonRows.length,
      valueExGst: wonValue,
      previousValueExGst: lastMonthWonValue,
      previousCount: lastMonthWon.length,
      comparison: compareToLastMonth(wonValue, lastMonthWonValue, 'No wins this month or last month.'),
      rows: wonRows
    },
    invoiced: {
      meaning: 'Invoices issued this month, ex GST.',
      empty: 'No invoices this month. Raise one from a job.',
      count: invoicedRows.length,
      valueExGst: invoicedValue,
      previousValueExGst: lastMonthInvoicedValue,
      previousCount: lastMonthInvoices.length,
      comparison: compareToLastMonth(
        invoicedValue,
        lastMonthInvoicedValue,
        'No invoices this month or last month.'
      ),
      rows: invoicedRows
    },
    grossProfit: {
      meaning: 'Forecast gross profit on this month\u2019s jobs, ex GST.',
      empty: 'No job activity this month. Accept a quote or record a cost.',
      count: thisMonthReport.totals.jobCount,
      valueExGst: grossProfitValue,
      percent: grossProfitPercent,
      previousValueExGst: lastMonthGrossProfitValue,
      previousPercent: lastMonthGrossProfitPercent,
      previousCount: lastMonthReport.totals.jobCount,
      comparison: compareToLastMonth(
        grossProfitValue,
        lastMonthGrossProfitValue,
        'No job activity this month or last month.'
      ),
      rows: grossProfitRows
    },
    onSiteThisWeek: {
      meaning: 'Jobs in progress or on site this week.',
      empty: 'No jobs on site this week. Schedule install dates on a job.',
      count: onSiteRows.length,
      rows: onSiteRows
    },
    startingSoon: {
      meaning: 'Jobs starting in the next 14 days.',
      empty: 'No jobs start in 14 days. Set start dates on upcoming jobs.',
      count: startingSoonRows.length,
      rows: startingSoonRows
    },
    overdue: {
      meaning: 'Jobs past their target completion date.',
      empty: 'No jobs overdue. Keep target dates up to date.',
      count: overdueRows.length,
      rows: overdueRows
    },
    belowMinimumGp: {
      meaning: 'Jobs below the minimum GP % in settings.',
      empty: 'No jobs below minimum GP. Keep recording costs.',
      count: belowMinimumRows.length,
      minimumGpPercent,
      rows: belowMinimumRows
    },
    quotesWaiting: {
      meaning: 'Quotes sent with no client reply yet.',
      empty: 'No quotes waiting on a client. Send a quote from a job.',
      count: waitingRows.length,
      valueExGst: waitingValue,
      rows: waitingRows
    },
    followUps: {
      meaning: 'Waiting quotes with a follow-up due today or this week.',
      empty: 'No follow-ups due. Set follow-up dates on waiting quotes.',
      count: followUpTodayRows.length + followUpWeekRows.length,
      rows: [...followUpTodayRows, ...followUpWeekRows],
      today: { count: followUpTodayRows.length, rows: followUpTodayRows },
      thisWeek: { count: followUpWeekRows.length, rows: followUpWeekRows }
    },
    posAwaiting: {
      meaning: 'Sent purchase orders not fully received.',
      empty: "No POs waiting for goods. Send a PO from a job's Order stage.",
      count: awaitingPoRows.length,
      valueExGst: awaitingPoValue,
      rows: awaitingPoRows
    },
    posLate: {
      meaning: 'Open POs past their required-by date.',
      empty: 'No POs past required-by date. Set one when you send a PO.',
      count: latePoRows.length,
      valueExGst: latePoValue,
      rows: latePoRows
    },
    salesAwaiting: {
      meaning: 'Sent sales orders not yet accepted.',
      empty: 'No sales orders waiting. Create one from an accepted quote.',
      count: salesAwaitingRows.length,
      valueExGst: salesAwaitingValue,
      rows: salesAwaitingRows
    },
    variationsApproved: {
      meaning: 'Variations approved this month, ex GST.',
      empty: 'No variations approved this month. Send one when scope changes.',
      count: approvedVariationRows.length,
      valueExGst: approvedVariationValueTotal,
      rows: approvedVariationRows
    },
    gpTrend: {
      meaning: 'Forecast gross profit by month, ex GST.',
      empty: 'No job activity in 6 months. Accept a quote or record a cost.',
      hasActivity: trendHasActivity,
      months: trendMonths
    }
  };
}
