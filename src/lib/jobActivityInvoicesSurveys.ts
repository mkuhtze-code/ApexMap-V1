/**
 * Stage 3 of moving job data out of projects.metadata.
 *
 * Job activity log, invoices/progress claims and site survey/measure records
 * move into one additive table each. The old metadata keys stay in place
 * during the move. Reads prefer table rows and fall back to the blob. Writes
 * keep both in step. A job that only has blob data reads as
 * "revision unknown".
 */
import type {
  ActivityLogItem,
  JobDataRevisionStatus,
  Project,
  ProjectInvoice,
  SiteMeasureRecord
} from '../types/crm';
import type {
  JobActivityLogInsert,
  JobActivityLogRow,
  JobInvoiceInsert,
  JobInvoiceRow,
  JobSiteSurveyInsert,
  JobSiteSurveyRow,
  ProjectRow
} from '../types/database';

export const JOB_ACTIVITY_LOG_TABLE = 'job_activity_log';
export const JOB_INVOICES_TABLE = 'job_invoices';
export const JOB_SITE_SURVEYS_TABLE = 'job_site_surveys';

export type SiteSurveySourceKey = 'siteSurvey' | 'siteMeasures';

export interface SiteSurveyEntry {
  recordId: string;
  sourceKey: SiteSurveySourceKey;
  record: SiteMeasureRecord;
}

export interface ResolvedJobActivity {
  entries: ActivityLogItem[];
  tableEntries: ActivityLogItem[];
  tableCount: number;
  blobOnlyEntryIds: string[];
  revisionStatus: JobDataRevisionStatus;
  blobOnly: boolean;
}

export interface ResolvedJobInvoices {
  invoices: ProjectInvoice[];
  tableInvoices: ProjectInvoice[];
  tableCount: number;
  blobOnlyInvoiceIds: string[];
  revisionStatus: JobDataRevisionStatus;
  blobOnly: boolean;
}

export interface ResolvedJobSiteSurveys {
  entries: SiteSurveyEntry[];
  survey?: SiteMeasureRecord;
  measures: SiteMeasureRecord[];
  tableEntries: SiteSurveyEntry[];
  tableCount: number;
  blobOnlyRecordIds: string[];
  revisionStatus: JobDataRevisionStatus;
  blobOnly: boolean;
}

export interface ResolvedProjectStage3Data {
  project: Project;
  activityLogRevisionStatus?: JobDataRevisionStatus;
  invoicesRevisionStatus?: JobDataRevisionStatus;
  siteSurveyRevisionStatus?: JobDataRevisionStatus;
  activity: ResolvedJobActivity;
  invoices: ResolvedJobInvoices;
  siteSurveys: ResolvedJobSiteSurveys;
}

export interface Stage3TableRows {
  activityRows?: JobActivityLogRow[];
  invoiceRows?: JobInvoiceRow[];
  surveyRows?: JobSiteSurveyRow[];
}

export interface JobActivityBackfillPlan {
  inserts: JobActivityLogInsert[];
  blobEntryCount: number;
  alreadyPresent: number;
  projectsWithBlobEntries: number;
}

export interface JobInvoiceBackfillPlan {
  inserts: JobInvoiceInsert[];
  blobInvoiceCount: number;
  alreadyPresent: number;
  projectsWithBlobInvoices: number;
}

export interface JobSiteSurveyBackfillPlan {
  inserts: JobSiteSurveyInsert[];
  blobRecordCount: number;
  alreadyPresent: number;
  projectsWithBlobRecords: number;
}

export interface Stage3BackfillPlan {
  activity: JobActivityBackfillPlan;
  invoices: JobInvoiceBackfillPlan;
  siteSurveys: JobSiteSurveyBackfillPlan;
  inserts: Array<JobActivityLogInsert | JobInvoiceInsert | JobSiteSurveyInsert>;
  scannedProjects: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function finiteNumber(value: unknown): number | null {
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function positiveNumber(value: unknown): number | null {
  const num = finiteNumber(value);
  return num !== null && num > 0 ? num : null;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function cleanDate(value: unknown): string | null {
  const text = cleanText(value);
  if (!text) return null;
  const match = text.match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : text;
}

function cleanTimestamp(value: unknown): string | null {
  return cleanText(value) || null;
}

function stableBackfillId(jobId: string, kind: string, itemId: string): string {
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  const input = `${jobId}:${kind}:${itemId}`;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = Math.imul(b ^ (code + i), 0x85ebca6b) >>> 0;
  }
  const hex = (value: number) => value.toString(16).padStart(8, '0');
  const raw = `${hex(a)}${hex(b)}${hex(a ^ b)}${hex((a + b) >>> 0)}`;
  return `${raw.slice(0, 8)}-${raw.slice(8, 12)}-4${raw.slice(13, 16)}-8${raw.slice(17, 20)}-${raw.slice(20, 32)}`;
}

function payloadRecord(value: unknown): Record<string, unknown> {
  return asRecord(value) ? { ...(value as Record<string, unknown>) } : {};
}

/* ------------------------------------------------------------------ */
/* Job activity log                                                   */
/* ------------------------------------------------------------------ */

function asActivityItem(value: unknown): ActivityLogItem | null {
  const record = asRecord(value);
  if (!record) return null;
  if (!cleanText(record.id) && !cleanText(record.title)) return null;
  return record as unknown as ActivityLogItem;
}

export function extractBlobActivity(metadata: unknown): ActivityLogItem[] {
  const meta = asRecord(metadata);
  if (!meta) return [];
  const raw = meta.activityFeed;
  if (!Array.isArray(raw)) return [];
  return raw
    .map(asActivityItem)
    .filter((item): item is ActivityLogItem => item !== null);
}

export function extractProjectBlobActivity(project: Project | null | undefined): ActivityLogItem[] {
  if (!project) return [];
  if (Array.isArray(project.activityFeed)) {
    return project.activityFeed
      .map(asActivityItem)
      .filter((item): item is ActivityLogItem => item !== null);
  }
  return extractBlobActivity(project as unknown as Record<string, unknown>);
}

export function activityItemKey(jobId: string, entryId: string): string {
  return `${jobId}|${entryId}`;
}

export function activityItemToRow(
  jobId: string,
  item: ActivityLogItem,
  opts?: { nowIso?: string }
): JobActivityLogInsert {
  const nowIso = opts?.nowIso || new Date().toISOString();
  const entryId =
    cleanText(item.id) ||
    `${cleanText(item.timestamp) || nowIso}|${cleanText(item.title) || 'activity'}`;
  return {
    job_id: jobId,
    entry_id: entryId,
    type: cleanText(item.type) || 'note',
    title: cleanText(item.title) || 'Activity',
    details: cleanText(item.details) || null,
    author: cleanText(item.author) || null,
    entity_id: cleanText(item.entityId) || jobId,
    entity_type: cleanText(item.entityType) || 'project',
    occurred_at: cleanTimestamp(item.timestamp),
    payload: { ...item, entityId: item.entityId || jobId } as unknown as Record<string, unknown>,
    created_at: item.timestamp || nowIso,
    updated_at: item.timestamp || nowIso
  };
}

export function jobActivityRowToItem(row: JobActivityLogRow): ActivityLogItem {
  const payload = payloadRecord(row.payload) as unknown as Partial<ActivityLogItem>;
  return {
    ...(payload as ActivityLogItem),
    id: cleanText(payload.id) || row.entry_id,
    entityId: cleanText(payload.entityId) || row.entity_id || row.job_id,
    entityType: (cleanText(payload.entityType) || row.entity_type || 'project') as ActivityLogItem['entityType'],
    type: (cleanText(payload.type) || row.type || 'note') as ActivityLogItem['type'],
    title: cleanText(payload.title) || row.title,
    details: cleanText(payload.details) || row.details || '',
    author: cleanText(payload.author) || row.author || '',
    timestamp: cleanText(payload.timestamp) || row.occurred_at || ''
  };
}

function activityTime(item: ActivityLogItem): number {
  const parsed = Date.parse(String(item.timestamp || '').replace(' ', 'T'));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function mergeJobActivity(
  jobId: string,
  tableRows: JobActivityLogRow[],
  blobItems: ActivityLogItem[]
): ResolvedJobActivity {
  const safeRows = Array.isArray(tableRows) ? tableRows.filter(Boolean) : [];
  const tableEntries = safeRows.map(jobActivityRowToItem);
  const tableIds = new Set(tableEntries.map((item) => item.id));
  const blobExtras = (Array.isArray(blobItems) ? blobItems : [])
    .map(asActivityItem)
    .filter((item): item is ActivityLogItem => item !== null)
    .filter((item) => !item.id || !tableIds.has(item.id))
    .map((item) => ({ ...item, entityId: item.entityId || jobId }));
  const blobOnly = safeRows.length === 0 && blobExtras.length > 0;
  const revisionStatus: JobDataRevisionStatus =
    blobOnly || blobExtras.length > 0 ? 'revision unknown' : 'known';
  return {
    entries: [...tableEntries, ...blobExtras].sort((a, b) => activityTime(b) - activityTime(a)),
    tableEntries,
    tableCount: safeRows.length,
    blobOnlyEntryIds: blobExtras.map((item) => item.id),
    revisionStatus,
    blobOnly
  };
}

/* ------------------------------------------------------------------ */
/* Invoices and progress claims                                       */
/* ------------------------------------------------------------------ */

function asInvoice(value: unknown): ProjectInvoice | null {
  const record = asRecord(value);
  if (!record) return null;
  if (!cleanText(record.id) && !cleanText(record.invoiceNumber)) return null;
  return record as unknown as ProjectInvoice;
}

export function extractBlobInvoices(metadata: unknown): ProjectInvoice[] {
  const meta = asRecord(metadata);
  if (!meta) return [];
  const raw = meta.invoices;
  if (!Array.isArray(raw)) return [];
  return raw.map(asInvoice).filter((invoice): invoice is ProjectInvoice => invoice !== null);
}

export function extractProjectBlobInvoices(project: Project | null | undefined): ProjectInvoice[] {
  if (!project) return [];
  if (Array.isArray(project.invoices)) {
    return project.invoices
      .map(asInvoice)
      .filter((invoice): invoice is ProjectInvoice => invoice !== null);
  }
  return extractBlobInvoices(project as unknown as Record<string, unknown>);
}

export function invoiceKey(jobId: string, invoiceId: string): string {
  return `${jobId}|${invoiceId}`;
}

export function invoiceToJobInvoiceRow(
  jobId: string,
  invoice: ProjectInvoice,
  opts?: { nowIso?: string }
): JobInvoiceInsert {
  const nowIso = opts?.nowIso || new Date().toISOString();
  const invoiceId = cleanText(invoice.id) || cleanText(invoice.invoiceNumber);
  const subtotal = finiteNumber(invoice.amountNZD) ?? 0;
  const gst = finiteNumber(invoice.gstNZD) ?? 0;
  const total = finiteNumber(invoice.totalNZD) ?? roundMoney(subtotal + gst);
  const quoteVersion = finiteNumber(invoice.quoteVersion);
  return {
    job_id: jobId,
    invoice_id: invoiceId,
    invoice_number: cleanText(invoice.invoiceNumber) || invoiceId,
    quote_id: cleanText(invoice.quoteId) || null,
    quote_version:
      quoteVersion !== null && quoteVersion >= 1 ? Math.round(quoteVersion) : null,
    claim_stage: cleanText(invoice.claimStage) || null,
    status: cleanText(invoice.status) || 'draft',
    date_issued: cleanDate(invoice.dateIssued),
    due_date: cleanDate(invoice.dueDate),
    paid_at: cleanTimestamp(invoice.paidAt),
    amount_nzd: roundMoney(subtotal),
    gst_nzd: roundMoney(gst),
    total_nzd: roundMoney(total),
    payload: { ...invoice, projectId: invoice.projectId || jobId },
    created_at: cleanDate(invoice.dateIssued) ? `${cleanDate(invoice.dateIssued)}T00:00:00.000Z` : nowIso,
    updated_at: cleanTimestamp(invoice.paidAt) || nowIso
  };
}

export function jobInvoiceRowToInvoice(row: JobInvoiceRow): ProjectInvoice {
  const payload = payloadRecord(row.payload) as unknown as Partial<ProjectInvoice>;
  const storedSubtotal = finiteNumber(payload.amountNZD);
  const storedGst = finiteNumber(payload.gstNZD);
  const storedTotal = finiteNumber(payload.totalNZD);
  const amount = storedSubtotal ?? finiteNumber(row.amount_nzd) ?? 0;
  const gst = storedGst ?? finiteNumber(row.gst_nzd) ?? 0;
  const total = storedTotal ?? finiteNumber(row.total_nzd) ?? roundMoney(amount + gst);
  return {
    ...(payload as ProjectInvoice),
    id: cleanText(payload.id) || row.invoice_id,
    projectId: cleanText(payload.projectId) || row.job_id,
    invoiceNumber: cleanText(payload.invoiceNumber) || row.invoice_number,
    ...(cleanText(payload.quoteId) || row.quote_id
      ? { quoteId: cleanText(payload.quoteId) || row.quote_id || undefined }
      : {}),
    ...(finiteNumber(payload.quoteVersion) !== null || row.quote_version !== null
      ? {
          quoteVersion:
            finiteNumber(payload.quoteVersion) ?? row.quote_version ?? undefined
        }
      : {}),
    dateIssued: cleanText(payload.dateIssued) || row.date_issued || '',
    dueDate: cleanText(payload.dueDate) || row.due_date || '',
    claimStage: cleanText(payload.claimStage) || row.claim_stage || '',
    amountNZD: roundMoney(amount),
    gstNZD: roundMoney(gst),
    totalNZD: roundMoney(total),
    status: (cleanText(payload.status) || row.status || 'draft') as ProjectInvoice['status'],
    ...(cleanText(payload.paidAt) || row.paid_at
      ? { paidAt: cleanText(payload.paidAt) || row.paid_at || undefined }
      : {}),
    progressNotes: cleanText(payload.progressNotes) || '',
    lineItems: Array.isArray(payload.lineItems) ? payload.lineItems : []
  };
}

export function mergeJobInvoices(
  jobId: string,
  tableRows: JobInvoiceRow[],
  blobInvoices: ProjectInvoice[]
): ResolvedJobInvoices {
  const safeRows = Array.isArray(tableRows) ? tableRows.filter(Boolean) : [];
  const tableInvoices = safeRows.map(jobInvoiceRowToInvoice);
  const tableIds = new Set(tableInvoices.map((invoice) => invoice.id));
  const blobExtras = (Array.isArray(blobInvoices) ? blobInvoices : [])
    .map(asInvoice)
    .filter((invoice): invoice is ProjectInvoice => invoice !== null)
    .filter((invoice) => !invoice.id || !tableIds.has(invoice.id))
    .map((invoice) => ({ ...invoice, projectId: invoice.projectId || jobId }));
  const blobOnly = safeRows.length === 0 && blobExtras.length > 0;
  const revisionStatus: JobDataRevisionStatus =
    blobOnly || blobExtras.length > 0 ? 'revision unknown' : 'known';
  return {
    invoices: [...tableInvoices, ...blobExtras],
    tableInvoices,
    tableCount: safeRows.length,
    blobOnlyInvoiceIds: blobExtras.map((invoice) => invoice.id),
    revisionStatus,
    blobOnly
  };
}

/* ------------------------------------------------------------------ */
/* Site survey and site measure records                               */
/* ------------------------------------------------------------------ */

function asSurveyRecord(value: unknown): SiteMeasureRecord | null {
  const record = asRecord(value);
  if (!record) return null;
  if (
    !cleanText(record.id) &&
    !cleanText(record.surveyNumber) &&
    !cleanText(record.date) &&
    !Array.isArray(record.lineItems)
  ) {
    return null;
  }
  return record as unknown as SiteMeasureRecord;
}

export function surveyRecordIdFor(
  record: SiteMeasureRecord,
  sourceKey: SiteSurveySourceKey,
  index = 0
): string {
  return (
    cleanText(record.id) ||
    cleanText(record.surveyNumber) ||
    `${sourceKey}-${index + 1}`
  );
}

export function extractBlobSiteSurveyEntries(metadata: unknown): SiteSurveyEntry[] {
  const meta = asRecord(metadata);
  if (!meta) return [];
  const entries: SiteSurveyEntry[] = [];
  const single = asSurveyRecord(meta.siteSurvey);
  if (single) {
    entries.push({
      recordId: surveyRecordIdFor(single, 'siteSurvey'),
      sourceKey: 'siteSurvey',
      record: single
    });
  }
  const measures = Array.isArray(meta.siteMeasures) ? meta.siteMeasures : [];
  measures.forEach((raw, index) => {
    const record = asSurveyRecord(raw);
    if (!record) return;
    entries.push({
      recordId: surveyRecordIdFor(record, 'siteMeasures', index),
      sourceKey: 'siteMeasures',
      record
    });
  });
  return entries;
}

export function extractProjectBlobSiteSurveyEntries(
  project: Project | null | undefined
): SiteSurveyEntry[] {
  if (!project) return [];
  return extractBlobSiteSurveyEntries(project as unknown as Record<string, unknown>);
}

export function siteSurveyKey(jobId: string, recordId: string): string {
  return `${jobId}|${recordId}`;
}

export function siteSurveyEntryToRow(
  jobId: string,
  entry: SiteSurveyEntry,
  opts?: { nowIso?: string }
): JobSiteSurveyInsert {
  const record = entry.record;
  const nowIso = opts?.nowIso || new Date().toISOString();
  const date = cleanText(record.date) || cleanText(record.dateSurveyed);
  const pitch =
    positiveNumber(record.pitchDeg) ?? positiveNumber(record.roofPitchDegrees) ?? null;
  const panTrayCount = finiteNumber(record.panTrayCount);
  return {
    job_id: jobId,
    record_id: entry.recordId,
    source_key: entry.sourceKey,
    survey_number: cleanText(record.surveyNumber) || entry.recordId,
    status: cleanText(record.status) || 'draft',
    survey_date: cleanDate(date),
    surveyor_name:
      cleanText(record.surveyorName) ||
      cleanText(record.surveyor) ||
      cleanText(record.measuredBy) ||
      null,
    pitch_deg: pitch,
    ridge_length_lm: positiveNumber(record.ridgeLengthLm),
    eaves_length_lm: positiveNumber(record.eavesLengthLm),
    barge_length_lm: positiveNumber(record.bargeLengthLm),
    valley_length_lm: positiveNumber(record.valleyLengthLm),
    pan_tray_count:
      panTrayCount !== null && panTrayCount >= 0 ? Math.round(panTrayCount) : null,
    longest_tray_lm: positiveNumber(record.longestTrayLm),
    moisture_content_percent:
      finiteNumber(record.moistureContentPercent) ??
      finiteNumber(record.substrateMoisturePercent),
    signed_off: typeof record.signedOff === 'boolean' ? record.signedOff : null,
    payload: { ...record, projectId: record.projectId || jobId } as unknown as Record<string, unknown>,
    created_at: cleanTimestamp(record.createdAt) || (date ? `${date.slice(0, 10)}T00:00:00.000Z` : nowIso),
    updated_at: cleanTimestamp(record.updatedAt) || cleanTimestamp(record.createdAt) || nowIso
  };
}

export function jobSiteSurveyRowToEntry(row: JobSiteSurveyRow): SiteSurveyEntry {
  const payload = payloadRecord(row.payload) as unknown as Partial<SiteMeasureRecord>;
  const sourceKey: SiteSurveySourceKey =
    row.source_key === 'siteMeasures' ? 'siteMeasures' : 'siteSurvey';
  const record: SiteMeasureRecord = {
    ...(payload as SiteMeasureRecord),
    id: cleanText(payload.id) || row.record_id,
    projectId: cleanText(payload.projectId) || row.job_id,
    surveyNumber: cleanText(payload.surveyNumber) || row.survey_number,
    status: (cleanText(payload.status) || row.status || 'draft') as SiteMeasureRecord['status'],
    date: cleanText(payload.date) || row.survey_date || '',
    ...(cleanText(payload.dateSurveyed) || row.survey_date
      ? { dateSurveyed: cleanText(payload.dateSurveyed) || row.survey_date || undefined }
      : {}),
    ...(cleanText(payload.surveyorName) ||
    cleanText(payload.surveyor) ||
    row.surveyor_name
      ? {
          surveyorName:
            cleanText(payload.surveyorName) ||
            row.surveyor_name ||
            cleanText(payload.surveyor) ||
            undefined
        }
      : {}),
    ...(finiteNumber(payload.pitchDeg) !== null || finiteNumber(payload.roofPitchDegrees) !== null || row.pitch_deg !== null
      ? {
          pitchDeg:
            finiteNumber(payload.pitchDeg) ?? row.pitch_deg ?? undefined,
          roofPitchDegrees:
            finiteNumber(payload.roofPitchDegrees) ?? finiteNumber(payload.pitchDeg) ?? row.pitch_deg ?? undefined
        }
      : {}),
    ...(finiteNumber(payload.ridgeLengthLm) !== null || row.ridge_length_lm !== null
      ? { ridgeLengthLm: finiteNumber(payload.ridgeLengthLm) ?? row.ridge_length_lm ?? undefined }
      : {}),
    ...(finiteNumber(payload.eavesLengthLm) !== null || row.eaves_length_lm !== null
      ? { eavesLengthLm: finiteNumber(payload.eavesLengthLm) ?? row.eaves_length_lm ?? undefined }
      : {}),
    ...(finiteNumber(payload.bargeLengthLm) !== null || row.barge_length_lm !== null
      ? { bargeLengthLm: finiteNumber(payload.bargeLengthLm) ?? row.barge_length_lm ?? undefined }
      : {}),
    ...(finiteNumber(payload.valleyLengthLm) !== null || row.valley_length_lm !== null
      ? { valleyLengthLm: finiteNumber(payload.valleyLengthLm) ?? row.valley_length_lm ?? undefined }
      : {}),
    ...(finiteNumber(payload.panTrayCount) !== null || row.pan_tray_count !== null
      ? { panTrayCount: finiteNumber(payload.panTrayCount) ?? row.pan_tray_count ?? undefined }
      : {}),
    ...(finiteNumber(payload.longestTrayLm) !== null || row.longest_tray_lm !== null
      ? { longestTrayLm: finiteNumber(payload.longestTrayLm) ?? row.longest_tray_lm ?? undefined }
      : {}),
    ...(finiteNumber(payload.moistureContentPercent) !== null || row.moisture_content_percent !== null
      ? {
          moistureContentPercent:
            finiteNumber(payload.moistureContentPercent) ?? row.moisture_content_percent ?? undefined
        }
      : {}),
    ...(typeof payload.signedOff === 'boolean' || typeof row.signed_off === 'boolean'
      ? { signedOff: typeof payload.signedOff === 'boolean' ? payload.signedOff : row.signed_off ?? undefined }
      : {}),
    lineItems: Array.isArray(payload.lineItems) ? payload.lineItems : []
  };
  return {
    recordId: cleanText(row.record_id) || surveyRecordIdFor(record, sourceKey),
    sourceKey,
    record
  };
}

function surveyTime(entry: SiteSurveyEntry): number {
  const record = entry.record;
  const raw = cleanText(record.updatedAt) || cleanText(record.date) || cleanText(record.dateSurveyed);
  const parsed = Date.parse(raw.replace(' ', 'T'));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function mergeJobSiteSurveys(
  jobId: string,
  tableRows: JobSiteSurveyRow[],
  blobEntries: SiteSurveyEntry[]
): ResolvedJobSiteSurveys {
  const safeRows = Array.isArray(tableRows) ? tableRows.filter(Boolean) : [];
  const tableEntries = safeRows.map(jobSiteSurveyRowToEntry);
  const tableIds = new Set(tableEntries.map((entry) => entry.recordId));
  const blobExtras = (Array.isArray(blobEntries) ? blobEntries : [])
    .filter(Boolean)
    .filter((entry) => !tableIds.has(entry.recordId))
    .map((entry) => ({
      ...entry,
      record: { ...entry.record, projectId: entry.record.projectId || jobId }
    }));
  const merged = [...tableEntries, ...blobExtras];
  const surveyEntries = merged
    .filter((entry) => entry.sourceKey === 'siteSurvey')
    .sort((a, b) => surveyTime(b) - surveyTime(a));
  const measureEntries = merged
    .filter((entry) => entry.sourceKey === 'siteMeasures')
    .sort((a, b) => surveyTime(b) - surveyTime(a));
  const blobOnly = safeRows.length === 0 && blobExtras.length > 0;
  const revisionStatus: JobDataRevisionStatus =
    blobOnly || blobExtras.length > 0 ? 'revision unknown' : 'known';
  return {
    entries: merged,
    survey: surveyEntries[0]?.record,
    measures: measureEntries.map((entry) => entry.record),
    tableEntries,
    tableCount: safeRows.length,
    blobOnlyRecordIds: blobExtras.map((entry) => entry.recordId),
    revisionStatus,
    blobOnly
  };
}

/* ------------------------------------------------------------------ */
/* Project resolve and write rows                                     */
/* ------------------------------------------------------------------ */

export function resolveProjectStage3Data(
  project: Project,
  rows: Stage3TableRows
): ResolvedProjectStage3Data {
  const activity = mergeJobActivity(
    project.id,
    rows.activityRows || [],
    extractProjectBlobActivity(project)
  );
  const invoices = mergeJobInvoices(
    project.id,
    rows.invoiceRows || [],
    extractProjectBlobInvoices(project)
  );
  const siteSurveys = mergeJobSiteSurveys(
    project.id,
    rows.surveyRows || [],
    extractProjectBlobSiteSurveyEntries(project)
  );

  const hasActivity = activity.entries.length > 0;
  const hasInvoices = invoices.invoices.length > 0;
  const hasSurveys = siteSurveys.entries.length > 0;

  const nextProject: Project = {
    ...project,
    ...(hasActivity ? { activityFeed: activity.entries } : {}),
    ...(hasInvoices ? { invoices: invoices.invoices } : {}),
    ...(hasSurveys && siteSurveys.survey ? { siteSurvey: siteSurveys.survey } : {}),
    ...(hasSurveys && siteSurveys.measures.length > 0
      ? { siteMeasures: siteSurveys.measures }
      : {}),
    ...(hasActivity ? { activityLogRevisionStatus: activity.revisionStatus } : {}),
    ...(hasInvoices ? { invoicesRevisionStatus: invoices.revisionStatus } : {}),
    ...(hasSurveys ? { siteSurveyRevisionStatus: siteSurveys.revisionStatus } : {})
  };

  return {
    project: nextProject,
    ...(hasActivity ? { activityLogRevisionStatus: activity.revisionStatus } : {}),
    ...(hasInvoices ? { invoicesRevisionStatus: invoices.revisionStatus } : {}),
    ...(hasSurveys ? { siteSurveyRevisionStatus: siteSurveys.revisionStatus } : {}),
    activity,
    invoices,
    siteSurveys
  };
}

/** Rows to write for a job, keeping the full blob payload in each row. */
export function projectToStage3Rows(
  jobId: string,
  project: Project,
  opts?: { nowIso?: string }
): {
  activityRows: JobActivityLogInsert[];
  invoiceRows: JobInvoiceInsert[];
  surveyRows: JobSiteSurveyInsert[];
} {
  const activityRows = extractProjectBlobActivity(project)
    .filter((item) => cleanText(item.id) || cleanText(item.title))
    .map((item) => activityItemToRow(jobId, item, opts));
  const invoiceRows = extractProjectBlobInvoices(project)
    .filter((invoice) => cleanText(invoice.id) || cleanText(invoice.invoiceNumber))
    .map((invoice) => invoiceToJobInvoiceRow(jobId, invoice, opts));
  const surveyRows = extractProjectBlobSiteSurveyEntries(project).map((entry) =>
    siteSurveyEntryToRow(jobId, entry, opts)
  );
  return { activityRows, invoiceRows, surveyRows };
}

/** Best-effort status after a write: missing table leaves the flag unknown. */
export function stage3StatusAfterWrite(
  project: Project,
  saved: { activity: boolean; invoices: boolean; surveys: boolean }
): Pick<
  Project,
  'activityLogRevisionStatus' | 'invoicesRevisionStatus' | 'siteSurveyRevisionStatus'
> {
  const hasActivity = extractProjectBlobActivity(project).length > 0;
  const hasInvoices = extractProjectBlobInvoices(project).length > 0;
  const hasSurveys = extractProjectBlobSiteSurveyEntries(project).length > 0;
  return {
    ...(hasActivity
      ? {
          activityLogRevisionStatus: (saved.activity
            ? 'known'
            : 'revision unknown') as JobDataRevisionStatus
        }
      : {}),
    ...(hasInvoices
      ? {
          invoicesRevisionStatus: (saved.invoices
            ? 'known'
            : 'revision unknown') as JobDataRevisionStatus
        }
      : {}),
    ...(hasSurveys
      ? {
          siteSurveyRevisionStatus: (saved.surveys
            ? 'known'
            : 'revision unknown') as JobDataRevisionStatus
        }
      : {})
  };
}

/* ------------------------------------------------------------------ */
/* Backfill planning                                                  */
/* ------------------------------------------------------------------ */

function planActivityBackfill(
  projectRows: ProjectRow[],
  existingRows: JobActivityLogRow[]
): JobActivityBackfillPlan {
  const existingKeys = new Set(
    (existingRows || []).map((row) => activityItemKey(row.job_id, row.entry_id))
  );
  const inserts: JobActivityLogInsert[] = [];
  let blobEntryCount = 0;
  let alreadyPresent = 0;
  let projectsWithBlobEntries = 0;
  for (const projectRow of projectRows || []) {
    if (!projectRow?.id) continue;
    const entries = extractBlobActivity(projectRow.metadata);
    if (entries.length > 0) projectsWithBlobEntries += 1;
    for (const item of entries) {
      if (!cleanText(item.id) || !cleanText(item.title)) continue;
      blobEntryCount += 1;
      const key = activityItemKey(projectRow.id, item.id);
      if (existingKeys.has(key)) {
        alreadyPresent += 1;
        continue;
      }
      const row = activityItemToRow(projectRow.id, item);
      row.entry_id = item.id;
      row.id = stableBackfillId(projectRow.id, 'activity', item.id);
      inserts.push(row);
      existingKeys.add(key);
    }
  }
  return { inserts, blobEntryCount, alreadyPresent, projectsWithBlobEntries };
}

function planInvoiceBackfill(
  projectRows: ProjectRow[],
  existingRows: JobInvoiceRow[]
): JobInvoiceBackfillPlan {
  const existingKeys = new Set(
    (existingRows || []).map((row) => invoiceKey(row.job_id, row.invoice_id))
  );
  const inserts: JobInvoiceInsert[] = [];
  let blobInvoiceCount = 0;
  let alreadyPresent = 0;
  let projectsWithBlobInvoices = 0;
  for (const projectRow of projectRows || []) {
    if (!projectRow?.id) continue;
    const invoices = extractBlobInvoices(projectRow.metadata);
    if (invoices.length > 0) projectsWithBlobInvoices += 1;
    for (const invoice of invoices) {
      const invoiceId = cleanText(invoice.id) || cleanText(invoice.invoiceNumber);
      if (!invoiceId || !cleanText(invoice.invoiceNumber)) continue;
      blobInvoiceCount += 1;
      const key = invoiceKey(projectRow.id, invoiceId);
      if (existingKeys.has(key)) {
        alreadyPresent += 1;
        continue;
      }
      const row = invoiceToJobInvoiceRow(projectRow.id, invoice);
      row.invoice_id = invoiceId;
      row.id = stableBackfillId(projectRow.id, 'invoice', invoiceId);
      inserts.push(row);
      existingKeys.add(key);
    }
  }
  return { inserts, blobInvoiceCount, alreadyPresent, projectsWithBlobInvoices };
}

function planSiteSurveyBackfill(
  projectRows: ProjectRow[],
  existingRows: JobSiteSurveyRow[]
): JobSiteSurveyBackfillPlan {
  const existingKeys = new Set(
    (existingRows || []).map((row) => siteSurveyKey(row.job_id, row.record_id))
  );
  const inserts: JobSiteSurveyInsert[] = [];
  let blobRecordCount = 0;
  let alreadyPresent = 0;
  let projectsWithBlobRecords = 0;
  for (const projectRow of projectRows || []) {
    if (!projectRow?.id) continue;
    const entries = extractBlobSiteSurveyEntries(projectRow.metadata);
    if (entries.length > 0) projectsWithBlobRecords += 1;
    for (const entry of entries) {
      if (!entry.recordId) continue;
      blobRecordCount += 1;
      const key = siteSurveyKey(projectRow.id, entry.recordId);
      if (existingKeys.has(key)) {
        alreadyPresent += 1;
        continue;
      }
      const row = siteSurveyEntryToRow(projectRow.id, entry);
      row.record_id = entry.recordId;
      row.id = stableBackfillId(projectRow.id, 'survey', entry.recordId);
      inserts.push(row);
      existingKeys.add(key);
    }
  }
  return { inserts, blobRecordCount, alreadyPresent, projectsWithBlobRecords };
}

export function planStage3Backfill(
  projectRows: ProjectRow[],
  existing: Stage3TableRows
): Stage3BackfillPlan {
  const activity = planActivityBackfill(projectRows, existing.activityRows || []);
  const invoices = planInvoiceBackfill(projectRows, existing.invoiceRows || []);
  const siteSurveys = planSiteSurveyBackfill(projectRows, existing.surveyRows || []);
  return {
    activity,
    invoices,
    siteSurveys,
    inserts: [...activity.inserts, ...invoices.inserts, ...siteSurveys.inserts],
    scannedProjects: (projectRows || []).length
  };
}

function materializeActivityRow(
  insert: JobActivityLogInsert,
  nowIso: string
): JobActivityLogRow {
  return {
    id: insert.id || stableBackfillId(insert.job_id, 'activity', insert.entry_id),
    job_id: insert.job_id,
    entry_id: insert.entry_id,
    type: insert.type ?? 'note',
    title: insert.title,
    details: insert.details ?? null,
    author: insert.author ?? null,
    entity_id: insert.entity_id ?? insert.job_id,
    entity_type: insert.entity_type ?? 'project',
    occurred_at: insert.occurred_at ?? null,
    payload: insert.payload,
    created_at: insert.created_at || nowIso,
    updated_at: insert.updated_at || nowIso
  };
}

function materializeInvoiceRow(
  insert: JobInvoiceInsert,
  nowIso: string
): JobInvoiceRow {
  return {
    id: insert.id || stableBackfillId(insert.job_id, 'invoice', insert.invoice_id),
    job_id: insert.job_id,
    invoice_id: insert.invoice_id,
    invoice_number: insert.invoice_number,
    quote_id: insert.quote_id ?? null,
    quote_version: insert.quote_version ?? null,
    claim_stage: insert.claim_stage ?? null,
    status: insert.status ?? 'draft',
    date_issued: insert.date_issued ?? null,
    due_date: insert.due_date ?? null,
    paid_at: insert.paid_at ?? null,
    amount_nzd: insert.amount_nzd ?? 0,
    gst_nzd: insert.gst_nzd ?? 0,
    total_nzd: insert.total_nzd ?? 0,
    payload: insert.payload,
    created_at: insert.created_at || nowIso,
    updated_at: insert.updated_at || nowIso
  };
}

function materializeSurveyRow(
  insert: JobSiteSurveyInsert,
  nowIso: string
): JobSiteSurveyRow {
  return {
    id: insert.id || stableBackfillId(insert.job_id, 'survey', insert.record_id),
    job_id: insert.job_id,
    record_id: insert.record_id,
    source_key: insert.source_key ?? 'siteSurvey',
    survey_number: insert.survey_number ?? insert.record_id,
    status: insert.status ?? 'draft',
    survey_date: insert.survey_date ?? null,
    surveyor_name: insert.surveyor_name ?? null,
    pitch_deg: insert.pitch_deg ?? null,
    ridge_length_lm: insert.ridge_length_lm ?? null,
    eaves_length_lm: insert.eaves_length_lm ?? null,
    barge_length_lm: insert.barge_length_lm ?? null,
    valley_length_lm: insert.valley_length_lm ?? null,
    pan_tray_count: insert.pan_tray_count ?? null,
    longest_tray_lm: insert.longest_tray_lm ?? null,
    moisture_content_percent: insert.moisture_content_percent ?? null,
    signed_off: insert.signed_off ?? null,
    payload: insert.payload,
    created_at: insert.created_at || nowIso,
    updated_at: insert.updated_at || nowIso
  };
}

/** In-memory apply with the same conflict rules as the SQL migration. */
export function applyStage3BackfillToMemory(
  projectRows: ProjectRow[],
  existing: Stage3TableRows,
  nowIso: string = new Date().toISOString()
): {
  activityRows: JobActivityLogRow[];
  invoiceRows: JobInvoiceRow[];
  surveyRows: JobSiteSurveyRow[];
  inserted: number;
  insertedActivity: number;
  insertedInvoices: number;
  insertedSurveys: number;
  skipped: number;
} {
  const plan = planStage3Backfill(projectRows, existing);
  const activityRows = [...(existing.activityRows || [])];
  const invoiceRows = [...(existing.invoiceRows || [])];
  const surveyRows = [...(existing.surveyRows || [])];
  const activityKeys = new Set(
    activityRows.map((row) => activityItemKey(row.job_id, row.entry_id))
  );
  const invoiceKeys = new Set(
    invoiceRows.map((row) => invoiceKey(row.job_id, row.invoice_id))
  );
  const surveyKeys = new Set(
    surveyRows.map((row) => siteSurveyKey(row.job_id, row.record_id))
  );
  let insertedActivity = 0;
  let insertedInvoices = 0;
  let insertedSurveys = 0;
  let skipped = 0;

  for (const insert of plan.activity.inserts) {
    const key = activityItemKey(insert.job_id, insert.entry_id);
    if (activityKeys.has(key)) {
      skipped += 1;
      continue;
    }
    activityRows.push(materializeActivityRow(insert, nowIso));
    activityKeys.add(key);
    insertedActivity += 1;
  }
  for (const insert of plan.invoices.inserts) {
    const key = invoiceKey(insert.job_id, insert.invoice_id);
    if (invoiceKeys.has(key)) {
      skipped += 1;
      continue;
    }
    invoiceRows.push(materializeInvoiceRow(insert, nowIso));
    invoiceKeys.add(key);
    insertedInvoices += 1;
  }
  for (const insert of plan.siteSurveys.inserts) {
    const key = siteSurveyKey(insert.job_id, insert.record_id);
    if (surveyKeys.has(key)) {
      skipped += 1;
      continue;
    }
    surveyRows.push(materializeSurveyRow(insert, nowIso));
    surveyKeys.add(key);
    insertedSurveys += 1;
  }

  return {
    activityRows,
    invoiceRows,
    surveyRows,
    inserted: insertedActivity + insertedInvoices + insertedSurveys,
    insertedActivity,
    insertedInvoices,
    insertedSurveys,
    skipped
  };
}
