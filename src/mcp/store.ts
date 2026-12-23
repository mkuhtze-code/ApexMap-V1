import crypto from 'crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { INITIAL_PROJECTS, INITIAL_QUOTES } from '../data/initialData';
import type { JobWorkflowStage, Project, Quote } from '../types/crm';
import type {
  Database,
  JobActivityLogRow,
  JobInvoiceRow,
  JobLayoutPlanRow,
  JobPurchaseOrderRow,
  JobQuoteVersionInsert,
  JobQuoteVersionRow,
  JobSalesOrderRow,
  JobSiteSurveyRow,
  ProjectRow
} from '../types/database';
import {
  mergeJobQuoteVersions,
  quoteToJobQuoteVersionRow
} from '../lib/jobQuoteVersions';
import { resolveProjectJobData, stage2StatusAfterWrite } from '../lib/jobPlansAndOrders';
import { mirrorJobStage2ToJob } from '../server/jobPlansAndOrdersStore';
import {
  resolveProjectStage3Data,
  stage3StatusAfterWrite
} from '../lib/jobActivityInvoicesSurveys';
import { mirrorJobStage3ToJob } from '../server/jobStage3Store';
import type { ExactRoofModelSnapshot } from '../types/exactRoofing';
import {
  McpError,
  type McpAuditRecord,
  type McpToolResponse
} from './types';

function deepClone<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

function stableStringify(val: unknown): string {
  if (val === null || val === undefined) return String(val);
  if (typeof val !== 'object') return JSON.stringify(val);
  if (Array.isArray(val)) return `[${val.map((item) => stableStringify(item)).join(',')}]`;
  const obj = val as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(',')}}`;
}

export function hashArguments(args: unknown): string {
  return crypto.createHash('sha256').update(stableStringify(args)).digest('hex');
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value
  );
}

function projectToMetadata(
  project: Project,
  embeddedQuotes?: Quote[]
): Record<string, unknown> {
  const {
    id: _id,
    projectNumber: _pn,
    title: _title,
    clientName: _cn,
    siteAddress: _sa,
    jobStage: _js,
    status: _st,
    driveFolderId: _dfi,
    roofAreaM2: _ram,
    createdBy: _cb,
    quoteRevisionStatus: _qrs,
    layoutPlanRevisionStatus: _lprs,
    salesOrdersRevisionStatus: _sors,
    purchaseOrdersRevisionStatus: _pors,
    activityLogRevisionStatus: _alrs,
    invoicesRevisionStatus: _irs,
    siteSurveyRevisionStatus: _ssrs,
    ...rest
  } = project;
  return {
    ...rest,
    ...(embeddedQuotes ? { quotes: embeddedQuotes } : {})
  } as Record<string, unknown>;
}

function mapRowToProject(row: ProjectRow): {
  project: Project;
  embeddedQuotes: Quote[];
  updatedAt: string;
} {
  const meta = (row.metadata || {}) as Partial<Project> & { quotes?: Quote[] };
  const embeddedQuotes = Array.isArray(meta.quotes) ? meta.quotes : [];
  const { quotes: _q, ...projectMeta } = meta;

  const project: Project = {
    ...projectMeta,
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
    startDate: projectMeta.startDate || row.created_at.slice(0, 10),
    targetCompletionDate: projectMeta.targetCompletionDate || row.created_at.slice(0, 10),
    progressPercent: Number(projectMeta.progressPercent) || 0,
    status: row.status,
    jobStage: row.stage as JobWorkflowStage,
    milestones: Array.isArray(projectMeta.milestones) ? projectMeta.milestones : [],
    variations: Array.isArray(projectMeta.variations) ? projectMeta.variations : [],
    photos: Array.isArray(projectMeta.photos) ? projectMeta.photos : [],
    ps3Status: projectMeta.ps3Status || 'pending',
    driveFolderId: row.drive_folder_id || projectMeta.driveFolderId,
    driveFolderUrl: row.drive_folder_id
      ? `https://drive.google.com/drive/folders/${row.drive_folder_id}`
      : projectMeta.driveFolderUrl,
    createdBy: row.created_by || projectMeta.createdBy
  };

  return {
    project,
    embeddedQuotes,
    updatedAt: row.updated_at || row.created_at
  };
}

export interface StoredJobRecord {
  project: Project;
  updatedAt: string;
  source: 'supabase' | 'workspace';
}

export interface StoredQuoteRecord {
  quote: Quote;
  updatedAt: string;
}

interface IdempotencyEntry {
  argsHash: string;
  response: McpToolResponse<unknown>;
  createdAt: string;
}

export interface McpStoreOptions {
  seedInitialData?: boolean;
  supabaseClient?: SupabaseClient<Database> | null;
}

export function createServerSupabaseAdminClient(): SupabaseClient<Database> | null {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !serviceKey || url.startsWith('MY_') || serviceKey.startsWith('MY_')) {
    return null;
  }
  return createClient<Database>(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}

export class McpStore {
  private readonly jobs = new Map<string, StoredJobRecord>();
  private readonly quotes = new Map<string, StoredQuoteRecord>();
  private readonly idempotency = new Map<string, IdempotencyEntry>();
  private readonly auditLog: McpAuditRecord[] = [];
  private readonly linzCandidateCache = new Map<string, import('../linzAerial/types').LinzOutlineFeature>();
  private readonly supabaseClient: SupabaseClient<Database> | null;

  constructor(options?: McpStoreOptions) {
    this.supabaseClient = options?.supabaseClient ?? null;
    if (options?.seedInitialData !== false) {
      this.seedDemoWorkspace();
    }
  }

  private seedDemoWorkspace(): void {
    const initialProjects = deepClone(INITIAL_PROJECTS);
    for (const p of initialProjects) {
      const snap = p.roofPlanModel as ExactRoofModelSnapshot | undefined;
      const updatedAt =
        snap?.lastUpdatedAt ||
        (p.startDate ? `${p.startDate}T00:00:00.000Z` : new Date().toISOString());
      this.jobs.set(p.id, {
        project: p,
        updatedAt,
        source: 'workspace'
      });
    }

    const initialQuotes = deepClone(INITIAL_QUOTES);
    for (const q of initialQuotes) {
      const latestAudit = q.auditTrail?.[0]?.timestamp;
      const updatedAt =
        latestAudit ||
        (q.issueDate ? `${q.issueDate}T00:00:00.000Z` : undefined) ||
        (q.createdAt ? `${q.createdAt}T00:00:00.000Z` : new Date().toISOString());
      this.quotes.set(q.id, {
        quote: q,
        updatedAt
      });
    }
  }

  private nextMonotonicTimestamp(prevIso?: string): string {
    const nowMs = Date.now();
    const prevMs = prevIso ? Date.parse(prevIso) : 0;
    const nextMs = Number.isFinite(prevMs) && prevMs >= nowMs ? prevMs + 1 : nowMs;
    return new Date(nextMs).toISOString();
  }

  cacheLinzOutlines(outlines: import('../linzAerial/types').LinzOutlineFeature[]): void {
    for (const outline of outlines) {
      this.linzCandidateCache.set(outline.id, deepClone(outline));
    }
  }

  getCachedLinzOutline(outlineId: string): import('../linzAerial/types').LinzOutlineFeature | null {
    const hit = this.linzCandidateCache.get(outlineId);
    return hit ? deepClone(hit) : null;
  }

  async listJobs(): Promise<StoredJobRecord[]> {
    if (this.supabaseClient) {
      const { data, error } = await this.supabaseClient
        .from('projects')
        .select('*')
        .order('updated_at', { ascending: false });
      if (!error && Array.isArray(data) && data.length > 0) {
        const projectRows = data as ProjectRow[];
        const jobIds = projectRows.map((row) => row.id).filter(isUuid);
        const loose = this.supabaseClient as unknown as {
          from: (table: string) => any;
        };
        const versionRowsByJob = new Map<string, JobQuoteVersionRow[]>();
        const layoutRowsByJob = new Map<string, JobLayoutPlanRow[]>();
        const salesRowsByJob = new Map<string, JobSalesOrderRow[]>();
        const purchaseRowsByJob = new Map<string, JobPurchaseOrderRow[]>();
        const activityRowsByJob = new Map<string, JobActivityLogRow[]>();
        const invoiceRowsByJob = new Map<string, JobInvoiceRow[]>();
        const surveyRowsByJob = new Map<string, JobSiteSurveyRow[]>();
        if (jobIds.length > 0) {
          const collect = async <T extends { job_id: string }>(
            table: string,
            target: Map<string, T[]>
          ) => {
            try {
              const { data, error } = await loose
                .from(table)
                .select('*')
                .in('job_id', jobIds);
              if (!error && Array.isArray(data)) {
                for (const item of data as T[]) {
                  const list = target.get(item.job_id) || [];
                  list.push(item);
                  target.set(item.job_id, list);
                }
              }
            } catch {
              // The table may not exist yet. Fall back to the metadata blob below.
            }
          };
          await Promise.all([
            collect('job_quote_versions', versionRowsByJob),
            collect('job_layout_plans', layoutRowsByJob),
            collect('job_sales_orders', salesRowsByJob),
            collect('job_purchase_orders', purchaseRowsByJob),
            collect('job_activity_log', activityRowsByJob),
            collect('job_invoices', invoiceRowsByJob),
            collect('job_site_surveys', surveyRowsByJob)
          ]);
        }
        const dbRecords: StoredJobRecord[] = [];
        for (const row of projectRows) {
          const mapped = mapRowToProject(row);
          const resolved = mergeJobQuoteVersions(
            row.id,
            versionRowsByJob.get(row.id) || [],
            mapped.embeddedQuotes
          );
          const quoteProject = { ...mapped.project, quoteRevisionStatus: resolved.revisionStatus };
          const stage2 = resolveProjectJobData(quoteProject, {
            layoutRows: layoutRowsByJob.get(row.id) || [],
            salesOrderRows: salesRowsByJob.get(row.id) || [],
            purchaseOrderRows: purchaseRowsByJob.get(row.id) || []
          });
          const stage3 = resolveProjectStage3Data(stage2.project, {
            activityRows: activityRowsByJob.get(row.id) || [],
            invoiceRows: invoiceRowsByJob.get(row.id) || [],
            surveyRows: surveyRowsByJob.get(row.id) || []
          });
          const project = stage3.project;
          const rec: StoredJobRecord = {
            project,
            updatedAt: mapped.updatedAt,
            source: 'supabase'
          };
          this.jobs.set(project.id, rec);
          for (const eq of resolved.quotes) {
            this.quotes.set(eq.id, {
              quote: eq,
              updatedAt: eq.auditTrail?.[0]?.timestamp || mapped.updatedAt
            });
          }
          dbRecords.push(deepClone(rec));
        }
        return dbRecords;
      }
    }

    return Array.from(this.jobs.values())
      .map((r) => deepClone(r))
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }

  async getJob(jobId: string): Promise<StoredJobRecord | null> {
    if (this.supabaseClient && isUuid(jobId)) {
      const { data, error } = await this.supabaseClient
        .from('projects')
        .select('*')
        .eq('id', jobId)
        .maybeSingle();
      if (!error && data) {
        const mapped = mapRowToProject(data as ProjectRow);
        let versionRows: JobQuoteVersionRow[] = [];
        let layoutRows: JobLayoutPlanRow[] = [];
        let salesOrderRows: JobSalesOrderRow[] = [];
        let purchaseOrderRows: JobPurchaseOrderRow[] = [];
        let activityRows: JobActivityLogRow[] = [];
        let invoiceRows: JobInvoiceRow[] = [];
        let surveyRows: JobSiteSurveyRow[] = [];
        const loose = this.supabaseClient as unknown as {
          from: (table: string) => any;
        };
        const readTable = async <T>(table: string): Promise<T[]> => {
          try {
            const { data: tableData, error: tableError } = await loose
              .from(table)
              .select('*')
              .eq('job_id', jobId);
            if (!tableError && Array.isArray(tableData)) return tableData as T[];
          } catch {
            // The table may not exist yet. Fall back to the metadata blob below.
          }
          return [];
        };
        [
          versionRows,
          layoutRows,
          salesOrderRows,
          purchaseOrderRows,
          activityRows,
          invoiceRows,
          surveyRows
        ] = await Promise.all([
          readTable<JobQuoteVersionRow>('job_quote_versions'),
          readTable<JobLayoutPlanRow>('job_layout_plans'),
          readTable<JobSalesOrderRow>('job_sales_orders'),
          readTable<JobPurchaseOrderRow>('job_purchase_orders'),
          readTable<JobActivityLogRow>('job_activity_log'),
          readTable<JobInvoiceRow>('job_invoices'),
          readTable<JobSiteSurveyRow>('job_site_surveys')
        ]);
        const resolved = mergeJobQuoteVersions(jobId, versionRows, mapped.embeddedQuotes);
        const quoteProject = { ...mapped.project, quoteRevisionStatus: resolved.revisionStatus };
        const stage2 = resolveProjectJobData(quoteProject, {
          layoutRows,
          salesOrderRows,
          purchaseOrderRows
        });
        const project = resolveProjectStage3Data(stage2.project, {
          activityRows,
          invoiceRows,
          surveyRows
        }).project;
        const rec: StoredJobRecord = {
          project,
          updatedAt: mapped.updatedAt,
          source: 'supabase'
        };
        this.jobs.set(project.id, rec);
        for (const eq of resolved.quotes) {
          this.quotes.set(eq.id, {
            quote: eq,
            updatedAt: eq.auditTrail?.[0]?.timestamp || mapped.updatedAt
          });
        }
        return deepClone(rec);
      }
    }

    const hit = this.jobs.get(jobId);
    return hit ? deepClone(hit) : null;
  }

  async requireJob(jobId: string, expectedUpdatedAt?: string): Promise<StoredJobRecord> {
    const rec = await this.getJob(jobId);
    if (!rec) {
      throw new McpError('not_found', `Job "${jobId}" was not found.`);
    }
    if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== rec.updatedAt) {
      throw new McpError(
        'conflict',
        `Stale job version: expected updatedAt "${expectedUpdatedAt}", current is "${rec.updatedAt}". Re-read the job and retry.`
      );
    }
    return rec;
  }

  async createJob(params: {
    project: Project;
    actorId: string;
  }): Promise<StoredJobRecord> {
    const id = params.project.id || crypto.randomUUID();
    const nowIso = this.nextMonotonicTimestamp();
    const cleanProject: Project = {
      ...deepClone(params.project),
      id,
      createdBy: params.project.createdBy || params.actorId
    };

    if (this.supabaseClient && isUuid(id) && isUuid(params.actorId)) {
      const { data, error } = await this.supabaseClient
        .from('projects')
        .insert({
          id,
          project_number: cleanProject.projectNumber,
          name: cleanProject.title,
          client_name: cleanProject.clientName,
          site_address: cleanProject.siteAddress,
          stage: cleanProject.jobStage || 'enquiry_measure',
          status: cleanProject.status,
          drive_folder_id: cleanProject.driveFolderId || null,
          roof_area_m2: cleanProject.roofAreaM2,
          metadata: projectToMetadata(cleanProject, []),
          created_by: params.actorId
        })
        .select('*')
        .single();

      if (!error && data) {
        const mapped = mapRowToProject(data as ProjectRow);
        const mirrored = await mirrorJobStage2ToJob(this.supabaseClient, id, cleanProject);
        const mirroredStage3 = await mirrorJobStage3ToJob(this.supabaseClient, id, cleanProject);
        const rec: StoredJobRecord = {
          project: {
            ...mapped.project,
            ...stage2StatusAfterWrite(cleanProject, mirrored),
            ...stage3StatusAfterWrite(cleanProject, mirroredStage3)
          },
          updatedAt: mapped.updatedAt,
          source: 'supabase'
        };
        this.jobs.set(rec.project.id, rec);
        return deepClone(rec);
      }
    }

    const rec: StoredJobRecord = {
      project: cleanProject,
      updatedAt: nowIso,
      source: 'workspace'
    };
    this.jobs.set(rec.project.id, rec);
    return deepClone(rec);
  }

  async saveJob(params: {
    project: Project;
    expectedUpdatedAt?: string;
  }): Promise<StoredJobRecord> {
    const existing = this.jobs.get(params.project.id) ?? (await this.getJob(params.project.id));
    if (
      params.expectedUpdatedAt !== undefined &&
      existing &&
      existing.updatedAt !== params.expectedUpdatedAt
    ) {
      throw new McpError(
        'conflict',
        `Concurrent modification conflict on job "${params.project.id}". Expected "${params.expectedUpdatedAt}", current is "${existing.updatedAt}".`
      );
    }

    const cleanProject = deepClone(params.project);
    const embeddedQuotes = Array.from(this.quotes.values())
      .map((r) => r.quote)
      .filter((q) => q.projectId === cleanProject.id);

    if (this.supabaseClient && isUuid(cleanProject.id)) {
      const { data, error } = await this.supabaseClient
        .from('projects')
        .update({
          name: cleanProject.title,
          client_name: cleanProject.clientName,
          site_address: cleanProject.siteAddress,
          stage: cleanProject.jobStage || 'enquiry_measure',
          status: cleanProject.status,
          drive_folder_id: cleanProject.driveFolderId || null,
          roof_area_m2: cleanProject.roofAreaM2,
          metadata: projectToMetadata(cleanProject, embeddedQuotes)
        })
        .eq('id', cleanProject.id)
        .select('*')
        .maybeSingle();

      if (!error && data) {
        const mapped = mapRowToProject(data as ProjectRow);
        const mirrored = await mirrorJobStage2ToJob(this.supabaseClient, cleanProject.id, cleanProject);
        const mirroredStage3 = await mirrorJobStage3ToJob(
          this.supabaseClient,
          cleanProject.id,
          cleanProject
        );
        const rec: StoredJobRecord = {
          project: {
            ...mapped.project,
            ...stage2StatusAfterWrite(cleanProject, mirrored),
            ...stage3StatusAfterWrite(cleanProject, mirroredStage3)
          },
          updatedAt: mapped.updatedAt,
          source: 'supabase'
        };
        this.jobs.set(rec.project.id, rec);
        return deepClone(rec);
      }
    }

    const nextUpdatedAt = this.nextMonotonicTimestamp(existing?.updatedAt);
    const rec: StoredJobRecord = {
      project: cleanProject,
      updatedAt: nextUpdatedAt,
      source: existing?.source ?? 'workspace'
    };
    this.jobs.set(rec.project.id, rec);
    return deepClone(rec);
  }

  async listQuotesForJob(jobId: string): Promise<StoredQuoteRecord[]> {
    // Refresh from Supabase project metadata if available
    await this.getJob(jobId);
    const matches = Array.from(this.quotes.values())
      .filter((r) => r.quote.projectId === jobId)
      .sort((a, b) => (b.quote.version || 1) - (a.quote.version || 1));
    return matches.map((m) => deepClone(m));
  }

  async listAllQuotes(): Promise<StoredQuoteRecord[]> {
    await this.listJobs();
    return Array.from(this.quotes.values()).map((r) => deepClone(r));
  }

  async getQuoteById(quoteId: string): Promise<StoredQuoteRecord | null> {
    const hit = this.quotes.get(quoteId);
    return hit ? deepClone(hit) : null;
  }

  async getActiveQuoteForJob(jobId: string): Promise<StoredQuoteRecord | null> {
    const jobQuotes = await this.listQuotesForJob(jobId);
    if (jobQuotes.length === 0) return null;
    const jobRec = await this.getJob(jobId);
    if (jobRec?.project.currentAcceptedQuoteId) {
      const accepted = jobQuotes.find((r) => r.quote.id === jobRec.project.currentAcceptedQuoteId);
      if (accepted) return accepted;
    }
    const nonSuperseded = jobQuotes.find(
      (r) => r.quote.status !== 'superseded' && r.quote.status !== 'cancelled'
    );
    return nonSuperseded || jobQuotes[0];
  }

  async saveQuote(params: {
    quote: Quote;
    expectedVersion?: number;
    expectedUpdatedAt?: string;
  }): Promise<StoredQuoteRecord> {
    const existing = this.quotes.get(params.quote.id);
    if (params.expectedVersion !== undefined && existing) {
      const actualVersion = existing.quote.version || 1;
      if (actualVersion !== params.expectedVersion) {
        throw new McpError(
          'conflict',
          `Quote version conflict on "${params.quote.id}": expected v${params.expectedVersion}, current is v${actualVersion}.`
        );
      }
    }
    if (params.expectedUpdatedAt !== undefined && existing && existing.updatedAt !== params.expectedUpdatedAt) {
      throw new McpError(
        'conflict',
        `Quote timestamp conflict on "${params.quote.id}": expected "${params.expectedUpdatedAt}", current is "${existing.updatedAt}".`
      );
    }

    const cleanQuote = deepClone(params.quote);
    const updatedAt = this.nextMonotonicTimestamp(existing?.updatedAt);
    const rec: StoredQuoteRecord = { quote: cleanQuote, updatedAt };
    this.quotes.set(cleanQuote.id, rec);

    // Sync to parent job metadata + Supabase quotes_meta if linked
    if (cleanQuote.projectId) {
      const parentJob = await this.getJob(cleanQuote.projectId);
      if (parentJob) {
        // Stage 1: full quote version goes to the new table and the old blob
        // stays in step through saveJob below. A missing table must not stop
        // the quote or the blob write.
        if (this.supabaseClient && isUuid(cleanQuote.projectId)) {
          try {
            const { error: versionError } = await this.supabaseClient
              .from('job_quote_versions')
              .upsert(
                quoteToJobQuoteVersionRow(cleanQuote.projectId, cleanQuote) as JobQuoteVersionInsert,
                { onConflict: 'job_id,quote_id' }
              );
            if (versionError) {
              // Old blob still receives the quote through saveJob.
            }
          } catch {
            // Old blob still receives the quote through saveJob.
          }
        }
        await this.saveJob({ project: parentJob.project });
        if (this.supabaseClient && isUuid(cleanQuote.projectId)) {
          const { data: existingMeta } = await this.supabaseClient
            .from('quotes_meta')
            .select('id')
            .eq('project_id', cleanQuote.projectId)
            .eq('quote_number', cleanQuote.quoteNumber)
            .maybeSingle();

          if (existingMeta?.id) {
            await this.supabaseClient
              .from('quotes_meta')
              .update({
                status: cleanQuote.status,
                version: cleanQuote.version || 1,
                total: Number(cleanQuote.totalNZD) || 0
              })
              .eq('id', existingMeta.id);
          } else {
            await this.supabaseClient.from('quotes_meta').insert({
              project_id: cleanQuote.projectId,
              quote_number: cleanQuote.quoteNumber,
              status: cleanQuote.status,
              version: cleanQuote.version || 1,
              total: Number(cleanQuote.totalNZD) || 0
            });
          }
        }
      }
    }

    return deepClone(rec);
  }

  getIdempotentResponse(
    toolName: string,
    requestId: string,
    argsHash: string
  ): McpToolResponse<unknown> | null {
    const key = `${toolName}:${requestId}`;
    const entry = this.idempotency.get(key);
    if (!entry) return null;
    if (entry.argsHash !== argsHash) {
      throw new McpError(
        'conflict',
        `Idempotency conflict: requestId "${requestId}" was already used for "${toolName}" with different arguments.`
      );
    }
    return deepClone(entry.response);
  }

  storeIdempotentResponse(
    toolName: string,
    requestId: string,
    argsHash: string,
    response: McpToolResponse<unknown>
  ): void {
    const key = `${toolName}:${requestId}`;
    this.idempotency.set(key, {
      argsHash,
      response: deepClone(response),
      createdAt: new Date().toISOString()
    });
  }

  async recordAudit(entry: Omit<McpAuditRecord, 'id' | 'timestamp'>): Promise<McpAuditRecord> {
    const record: McpAuditRecord = {
      ...entry,
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString()
    };
    this.auditLog.unshift(record);
    if (this.auditLog.length > 1000) {
      this.auditLog.length = 1000;
    }

    if (
      this.supabaseClient &&
      entry.jobId &&
      isUuid(entry.jobId) &&
      (isUuid(entry.actorId) || Boolean(entry.apiKeyId))
    ) {
      try {
        await this.supabaseClient.from('events').insert({
          project_id: entry.jobId,
          actor_id: isUuid(entry.actorId) ? entry.actorId : null,
          type: entry.mode === 'read' ? 'mcp_read' : 'mcp_write',
          title: `MCP ${entry.tool}: ${entry.summary}`,
          details: {
            tool: entry.tool,
            mode: entry.mode ?? 'write',
            request_id: entry.requestId,
            actor_name: entry.actorName,
            role: entry.role,
            auth_source: entry.authSource,
            api_key_id: entry.apiKeyId ?? null,
            key_prefix: entry.keyPrefix ?? null,
            ok: entry.ok
          },
          is_client_visible: false
        });
      } catch {
        // Non-fatal if DB audit insert unavailable
      }
    }

    return deepClone(record);
  }

  getAuditLog(): McpAuditRecord[] {
    return this.auditLog.map((r) => deepClone(r));
  }
}

export function createMcpStore(options?: McpStoreOptions): McpStore {
  return new McpStore(options);
}
