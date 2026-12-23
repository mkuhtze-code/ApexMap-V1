/**
 * Server-side loader for the home dashboard.
 *
 * Reads saved projects (with their embedded POs, sales orders, variations,
 * time records and cost entries), quote facts from quotes_meta and company
 * settings. The home screen never receives raw records or recomputes a report;
 * it only renders the compact dashboard returned by buildHomeDashboard.
 */
import type { CompanySettings } from '../lib/companySettings';
import type { CrewRecord } from '../lib/teamTypes';
import type { Project, ProjectVariation, Quote, QuoteStatus } from '../types/crm';
import type {
  ClientQuoteRow,
  JobActivityLogRow,
  JobInvoiceRow,
  JobLayoutPlanRow,
  JobPurchaseOrderRow,
  JobQuoteVersionRow,
  JobSalesOrderRow,
  JobSiteSurveyRow,
  ProjectRow,
  QuoteMetaRow
} from '../types/database';
import { mergeJobQuoteVersions } from '../lib/jobQuoteVersions';
import { resolveProjectJobData } from '../lib/jobPlansAndOrders';
import { resolveProjectStage3Data } from '../lib/jobActivityInvoicesSurveys';
import type { ClientVariationView } from '../utils/variationPayload';
import { collectStoredQuotes } from './quoteFactsBackfill';
import { getServerSupabaseAdmin } from './serverSupabase';

export interface StoredHomeDashboardData {
  projects: Project[];
  quotes: Quote[];
  settings?: Partial<CompanySettings>;
  notes: string[];
  crews: CrewRecord[];
  quoteMetaRows: QuoteMetaRow[];
  storedQuotes: Quote[];
}

type MetadataWithQuotes = Partial<Project> & { quotes?: Quote[] };

/** Map a saved projects row, including embedded MCP quotes, into a Project. */
export function mapProjectRowForDashboard(row: ProjectRow): {
  project: Project;
  embeddedQuotes: Quote[];
} {
  const meta = (row.metadata || {}) as MetadataWithQuotes;
  const embeddedQuotes = Array.isArray(meta.quotes) ? meta.quotes : [];
  const { quotes: _quotes, ...projectMeta } = meta;
  const createdDay =
    typeof row.created_at === 'string' ? row.created_at.slice(0, 10) : '';
  const project: Project = {
    ...(projectMeta as Partial<Project>),
    id: row.id,
    projectNumber: row.project_number,
    title: row.name,
    clientName: row.client_name,
    clientEmail: projectMeta.clientEmail || '',
    architect: projectMeta.architect || 'Direct Architectural Specification',
    headContractor: projectMeta.headContractor || 'Main Contractor TBC',
    siteAddress: row.site_address,
    region: projectMeta.region || 'New Zealand',
    roofAreaM2: Number(row.roof_area_m2) || projectMeta.roofAreaM2 || 0,
    profile: projectMeta.profile || 'Archtech Super Seam 38mm',
    material: projectMeta.material || 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
    colorName: projectMeta.colorName || 'FlaxPod',
    windZone: projectMeta.windZone || 'High',
    exposureZone: projectMeta.exposureZone || 'Zone C (Medium)',
    contractValueNZD: Number(projectMeta.contractValueNZD) || 0,
    startDate: projectMeta.startDate || createdDay,
    targetCompletionDate: projectMeta.targetCompletionDate || createdDay,
    progressPercent: Number(projectMeta.progressPercent) || 0,
    status: (row.status || projectMeta.status || 'pre_construction') as Project['status'],
    jobStage: (row.stage || projectMeta.jobStage || 'enquiry_measure') as Project['jobStage'],
    milestones: Array.isArray(projectMeta.milestones) ? projectMeta.milestones : [],
    variations: Array.isArray(projectMeta.variations) ? projectMeta.variations : [],
    photos: Array.isArray(projectMeta.photos) ? projectMeta.photos : [],
    ps3Status: projectMeta.ps3Status || 'pending',
    driveFolderId: row.drive_folder_id || projectMeta.driveFolderId,
    driveFolderUrl: row.drive_folder_id
      ? `https://drive.google.com/drive/folders/${row.drive_folder_id}`
      : projectMeta.driveFolderUrl,
    assignedProfileId: row.assigned_profile_id || projectMeta.assignedProfileId,
    assignedCrewId: row.assigned_crew_id || projectMeta.assignedCrewId,
    createdBy: row.created_by || projectMeta.createdBy
  };
  return { project, embeddedQuotes };
}

const KNOWN_QUOTE_STATUSES = new Set<string>([
  'draft',
  'sent',
  'viewed',
  'viewed_by_client',
  'expired',
  'accepted',
  'declined',
  'superseded',
  'cancelled'
]);

function metaNumber(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function metaText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/**
 * Turn quotes_meta rows into Quote records for costing and pipeline.
 * A row without the facts it needs is left out and counted, never guessed.
 */
export function quotesFromMetaRows(rows: QuoteMetaRow[]): {
  quotes: Quote[];
  missingOpenFacts: number;
  missingAcceptedFacts: number;
} {
  const quotes: Quote[] = [];
  let missingOpenFacts = 0;
  let missingAcceptedFacts = 0;

  for (const row of rows || []) {
    const status = String(row.status || '').trim();
    if (!KNOWN_QUOTE_STATUSES.has(status)) continue;
    const subtotal = metaNumber(row.subtotal_ex_gst);
    const cost = metaNumber(row.cost_ex_gst);
    const isOpen = status === 'sent' || status === 'viewed' || status === 'viewed_by_client';
    const isAccepted = status === 'accepted';
    if (!isOpen && !isAccepted) continue;

    if (isAccepted && (subtotal === undefined || cost === undefined)) {
      missingAcceptedFacts += 1;
      continue;
    }
    if (isOpen && subtotal === undefined) {
      missingOpenFacts += 1;
      continue;
    }

    const replyCount = Math.max(0, Math.round(Number(row.client_reply_count) || 0));
    const clientReplies = Array.from({ length: replyCount }, (_, index) => ({
      id: `meta-reply-${row.id}-${index + 1}`,
      kind: 'question' as const,
      message: '',
      createdAt: row.updated_at || row.created_at || '',
      version: Math.max(1, Number(row.version) || 1)
    }));
    const decidedAt = metaText(row.decided_at);
    const quoteNumber = row.quote_number;
    const baseQuoteNumber =
      metaText(row.base_quote_number) || quoteNumber.replace(/-v\d+.*$/i, '');
    const quote = {
      id: metaText(row.quote_id) || `meta-${row.id}`,
      ...(row.project_id ? { projectId: row.project_id } : {}),
      quoteNumber,
      baseQuoteNumber,
      version: Number(row.version) || 1,
      status: status as QuoteStatus,
      clientName: metaText(row.client_name) || '',
      siteAddress: metaText(row.site_address) || '',
      subtotalNZD: subtotal,
      ...(cost !== undefined ? { costTotalNZD: cost } : {}),
      totalNZD: Number(row.total) || 0,
      createdAt: row.created_at || row.updated_at || '',
      ...(metaText(row.issue_date) ? { issueDate: metaText(row.issue_date) } : {}),
      ...(metaText(row.sent_at) ? { sentAt: metaText(row.sent_at) } : {}),
      ...(isAccepted && decidedAt
        ? {
            acceptedBy: {
              name: metaText(row.client_name) || '',
              email: '',
              timestamp: decidedAt
            },
            signedAt: decidedAt.slice(0, 10)
          }
        : {}),
      ...(metaNumber(row.follow_up_days) !== undefined
        ? { followUpDays: metaNumber(row.follow_up_days) }
        : {}),
      ...(metaText(row.follow_up_due_date)
        ? { followUpDueDate: metaText(row.follow_up_due_date) }
        : {}),
      ...(metaText(row.next_action) ? { nextAction: metaText(row.next_action) } : {}),
      ...(metaText(row.last_contact_at) ? { lastContactAt: metaText(row.last_contact_at) } : {}),
      ...(clientReplies.length > 0 ? { clientReplies } : {})
    } as unknown as Quote;
    quotes.push(quote);
  }

  return { quotes, missingOpenFacts, missingAcceptedFacts };
}

/** Company settings needed for costing: GST and tool settings. */
export function settingsFromCompanyRow(
  row: { settings?: Record<string, unknown> | null } | null | undefined
): Partial<CompanySettings> | undefined {
  const raw = row?.settings;
  if (!raw || typeof raw !== 'object') return undefined;
  const commercial = (raw as { commercial?: { gstPercent?: unknown } }).commercial;
  const gstNumber = Number(commercial?.gstPercent);
  const gstPercent = Number.isFinite(gstNumber) ? gstNumber : 15;
  const toolSettings = (raw as { toolSettings?: unknown }).toolSettings;
  return {
    commercial: { gstPercent } as CompanySettings['commercial'],
    ...(toolSettings && typeof toolSettings === 'object'
      ? { toolSettings: toolSettings as CompanySettings['toolSettings'] }
      : {})
  } as Partial<CompanySettings>;
}

function mapCrewRow(row: Record<string, unknown>): CrewRecord {
  return {
    id: typeof row.id === 'string' ? row.id : '',
    name: typeof row.name === 'string' ? row.name : 'Crew',
    memberIds: Array.isArray(row.member_ids)
      ? row.member_ids.filter((id): id is string => typeof id === 'string')
      : [],
    isActive: row.is_active !== false,
    createdAt: typeof row.created_at === 'string' ? row.created_at : ''
  };
}

export interface StoredVariationDecisionRow {
  variation_id?: string | null;
  payload?: unknown;
  status?: string | null;
  approved_at?: string | null;
  declined_at?: string | null;
  updated_at?: string | null;
}

/**
 * Client decisions live in client_variations as soon as the client signs.
 * Overlay approved or declined editions onto the job so the morning home sees
 * a signed variation before any staff device has synced.
 */
export function applyStoredVariationDecisions(
  projects: Project[],
  rows: StoredVariationDecisionRow[]
): Project[] {
  if (!rows || rows.length === 0) return projects;
  const decisionById = new Map<string, Partial<ProjectVariation>>();
  for (const row of rows) {
    const payload = row.payload as { variation?: ClientVariationView } | null | undefined;
    const variation = payload?.variation;
    if (!variation || !variation.id) continue;
    if (variation.status !== 'approved' && variation.status !== 'declined') continue;
    decisionById.set(variation.id, {
      status: variation.status,
      ...(variation.viewedAt ? { viewedAt: variation.viewedAt } : {}),
      ...(variation.approvedAt ? { approvedAt: variation.approvedAt } : {}),
      ...(variation.approvedBy ? { approvedBy: variation.approvedBy } : {}),
      ...(variation.declinedAt ? { declinedAt: variation.declinedAt } : {}),
      ...(variation.declinedByName ? { declinedByName: variation.declinedByName } : {}),
      ...(variation.declinedByEmail ? { declinedByEmail: variation.declinedByEmail } : {}),
      ...(variation.declinedReason ? { declinedReason: variation.declinedReason } : {}),
      ...(variation.declinedIpAddress ? { declinedIpAddress: variation.declinedIpAddress } : {})
    });
  }
  if (decisionById.size === 0) return projects;

  let projectsChanged = false;
  const nextProjects = projects.map((project) => {
    let changed = false;
    const variations = (project.variations || []).map((variation) => {
      const decision = decisionById.get(variation.id);
      if (!decision) return variation;
      const next = { ...variation, ...decision };
      if (
        variation.status === next.status &&
        variation.approvedAt === next.approvedAt &&
        variation.declinedAt === next.declinedAt &&
        variation.approvedBy?.name === next.approvedBy?.name &&
        variation.approvedBy?.approvedAt === next.approvedBy?.approvedAt
      ) {
        return variation;
      }
      changed = true;
      return next;
    });
    if (!changed) return project;
    projectsChanged = true;
    return { ...project, variations };
  });
  return projectsChanged ? nextProjects : projects;
}

/**
 * Merge full quotes embedded in project metadata (MCP writes) with the quote
 * facts projection. A full embedded quote wins for the same job and number.
 */
export function mergeDashboardQuotes(
  embeddedQuotes: Quote[],
  metaQuotes: Quote[]
): Quote[] {
  const embeddedNumbers = new Set(
    embeddedQuotes
      .filter((quote) => quote.projectId && quote.quoteNumber)
      .map((quote) => `${quote.projectId}|${quote.quoteNumber}`)
  );
  const byId = new Map<string, Quote>();
  for (const quote of embeddedQuotes) byId.set(quote.id, quote);
  for (const quote of metaQuotes) {
    const numberKey = `${quote.projectId || ''}|${quote.quoteNumber}`;
    if (quote.projectId && embeddedNumbers.has(numberKey)) continue;
    if (!byId.has(quote.id)) byId.set(quote.id, quote);
  }
  return Array.from(byId.values());
}

/** Load saved records and quote facts for the server-built home dashboard. */
export async function loadStoredHomeDashboardData(): Promise<StoredHomeDashboardData | null> {
  const admin = getServerSupabaseAdmin();
  if (!admin) return null;
  const loose = admin as unknown as { from: (table: string) => any };

  const [
    projectsRes,
    metaRes,
    settingsRes,
    variationsRes,
    crewsRes,
    clientQuotesRes,
    quoteVersionsRes,
    layoutPlansRes,
    salesOrdersRes,
    purchaseOrdersRes,
    activityLogRes,
    invoicesRes,
    siteSurveysRes
  ] = await Promise.all([
    admin.from('projects').select('*'),
    admin.from('quotes_meta').select('*'),
    admin.from('company_settings').select('*').eq('id', 'default').maybeSingle(),
    loose
      .from('client_variations')
      .select('variation_id, payload, status, approved_at, declined_at, updated_at, superseded_at')
      .limit(2000),
    loose.from('crews').select('*'),
    loose.from('client_quotes').select('quote_id, payload'),
    loose.from('job_quote_versions').select('*'),
    loose.from('job_layout_plans').select('*'),
    loose.from('job_sales_orders').select('*'),
    loose.from('job_purchase_orders').select('*'),
    loose.from('job_activity_log').select('*'),
    loose.from('job_invoices').select('*'),
    loose.from('job_site_surveys').select('*')
  ]);

  if (projectsRes.error) {
    throw new Error('Saved jobs could not be loaded from the server.');
  }

  const projectRows = (projectsRes.data || []) as unknown as ProjectRow[];
  const quoteVersionRows =
    !quoteVersionsRes?.error && Array.isArray(quoteVersionsRes?.data)
      ? (quoteVersionsRes.data as JobQuoteVersionRow[])
      : [];
  const versionRowsByJob = new Map<string, JobQuoteVersionRow[]>();
  for (const versionRow of quoteVersionRows) {
    const list = versionRowsByJob.get(versionRow.job_id) || [];
    list.push(versionRow);
    versionRowsByJob.set(versionRow.job_id, list);
  }
  const groupByJob = <T extends { job_id: string }>(rows: unknown): Map<string, T[]> => {
    const map = new Map<string, T[]>();
    if (!Array.isArray(rows)) return map;
    for (const row of rows as T[]) {
      const list = map.get(row.job_id) || [];
      list.push(row);
      map.set(row.job_id, list);
    }
    return map;
  };
  const layoutRowsByJob = groupByJob<JobLayoutPlanRow>(
    !layoutPlansRes?.error ? layoutPlansRes?.data : []
  );
  const salesRowsByJob = groupByJob<JobSalesOrderRow>(
    !salesOrdersRes?.error ? salesOrdersRes?.data : []
  );
  const purchaseRowsByJob = groupByJob<JobPurchaseOrderRow>(
    !purchaseOrdersRes?.error ? purchaseOrdersRes?.data : []
  );
  const activityRowsByJob = groupByJob<JobActivityLogRow>(
    !activityLogRes?.error ? activityLogRes?.data : []
  );
  const invoiceRowsByJob = groupByJob<JobInvoiceRow>(
    !invoicesRes?.error ? invoicesRes?.data : []
  );
  const surveyRowsByJob = groupByJob<JobSiteSurveyRow>(
    !siteSurveysRes?.error ? siteSurveysRes?.data : []
  );
  const embeddedQuotes: Quote[] = [];
  let projects: Project[] = projectRows.map((row): Project => {
    const mapped = mapProjectRowForDashboard(row);
    const resolved = mergeJobQuoteVersions(
      row.id,
      versionRowsByJob.get(row.id) || [],
      mapped.embeddedQuotes
    );
    embeddedQuotes.push(...resolved.quotes);
    const stage2 = resolveProjectJobData(
      { ...mapped.project, quoteRevisionStatus: resolved.revisionStatus },
      {
        layoutRows: layoutRowsByJob.get(row.id) || [],
        salesOrderRows: salesRowsByJob.get(row.id) || [],
        purchaseOrderRows: purchaseRowsByJob.get(row.id) || []
      }
    );
    return resolveProjectStage3Data(stage2.project, {
      activityRows: activityRowsByJob.get(row.id) || [],
      invoiceRows: invoiceRowsByJob.get(row.id) || [],
      surveyRows: surveyRowsByJob.get(row.id) || []
    }).project;
  });

  if (!variationsRes?.error && Array.isArray(variationsRes?.data)) {
    projects = applyStoredVariationDecisions(
      projects,
      variationsRes.data as StoredVariationDecisionRow[]
    );
  }

  const metaRows = metaRes.error ? [] : ((metaRes.data || []) as unknown as QuoteMetaRow[]);
  const meta = quotesFromMetaRows(metaRows);
  const quotes = mergeDashboardQuotes(embeddedQuotes, meta.quotes);
  const settings = settingsFromCompanyRow(
    (settingsRes?.data || null) as { settings?: Record<string, unknown> | null } | null
  );

  const notes: string[] = [];
  if (meta.missingOpenFacts > 0) {
    notes.push(
      `${meta.missingOpenFacts} sent quote${meta.missingOpenFacts === 1 ? '' : 's'} have no sell value saved on the server. A $0 may be missing data, not a real zero.`
    );
  }
  if (meta.missingAcceptedFacts > 0) {
    notes.push(
      `${meta.missingAcceptedFacts} accepted quote${meta.missingAcceptedFacts === 1 ? '' : 's'} have no sell or cost saved on the server. Gross profit may be missing data, not a real zero.`
    );
  }
  const unknownInvoiceJobs = projects.filter(
    (project) =>
      project.invoicesRevisionStatus === 'revision unknown' &&
      (project.invoices?.length || 0) > 0
  ).length;
  if (unknownInvoiceJobs > 0) {
    notes.push(
      `${unknownInvoiceJobs} job${unknownInvoiceJobs === 1 ? '' : 's'} still show invoices from the job blob only. Their invoice revision is unknown until the stage 3 backfill runs.`
    );
  }

  const crews =
    !crewsRes?.error && Array.isArray(crewsRes?.data)
      ? (crewsRes.data as Record<string, unknown>[]).map(mapCrewRow).filter((crew) => crew.id)
      : [];
  const clientQuoteRows =
    !clientQuotesRes?.error && Array.isArray(clientQuotesRes?.data)
      ? (clientQuotesRes.data as ClientQuoteRow[])
      : [];
  const storedQuotes = collectStoredQuotes(projectRows, clientQuoteRows, embeddedQuotes);

  return {
    projects,
    quotes,
    settings,
    notes,
    crews,
    quoteMetaRows: metaRows,
    storedQuotes
  };
}
