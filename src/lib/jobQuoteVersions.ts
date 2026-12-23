/**
 * Stage 1 of moving job data out of projects.metadata.
 *
 * Quote versions are the first table. New rows live in job_quote_versions,
 * while the old metadata.quotes blob stays in place during the move. Reads
 * prefer the table row and fall back to the blob. Writes keep both in step.
 */
import type { Project, Quote, QuoteRevisionStatus } from '../types/crm';
import type {
  JobQuoteVersionInsert,
  JobQuoteVersionRow,
  ProjectRow
} from '../types/database';

export const JOB_QUOTE_VERSIONS_TABLE = 'job_quote_versions';

export interface ResolvedJobQuoteVersions {
  quotes: Quote[];
  tableQuotes: Quote[];
  blobQuotes: Quote[];
  tableCount: number;
  blobOnlyQuoteIds: string[];
  revisionStatus: QuoteRevisionStatus;
  blobOnly: boolean;
}

export interface QuoteVersionBackfillPlan {
  inserts: JobQuoteVersionInsert[];
  scannedProjects: number;
  blobQuoteCount: number;
  alreadyPresent: number;
  projectsWithBlobQuotes: number;
}

function asQuoteRecord(value: unknown): Quote | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const quote = value as Partial<Quote>;
  if (!quote.id && !quote.quoteNumber) return null;
  return value as Quote;
}

/** Read full quote versions embedded in a projects.metadata object. */
export function extractBlobQuotes(metadata: unknown): Quote[] {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return [];
  const raw = (metadata as { quotes?: unknown }).quotes;
  if (!Array.isArray(raw)) return [];
  return raw.map(asQuoteRecord).filter((quote): quote is Quote => quote !== null);
}

/** Read full quote versions left on a mapped Project (legacy blob shape). */
export function extractProjectBlobQuotes(project: Project | null | undefined): Quote[] {
  if (!project || typeof project !== 'object') return [];
  const record = project as unknown as { quotes?: unknown; metadata?: unknown };
  if (record.quotes !== undefined) return extractBlobQuotes({ quotes: record.quotes });
  return extractBlobQuotes(record.metadata);
}

export function quoteVersionKey(jobId: string, quoteId: string): string {
  return `${jobId}|${quoteId}`;
}

export function quoteToJobQuoteVersionRow(
  jobId: string,
  quote: Quote
): JobQuoteVersionInsert {
  const versionNumber = Number(quote.version);
  const total = Number(quote.totalNZD);
  return {
    job_id: jobId,
    quote_id: quote.id,
    quote_number: quote.quoteNumber,
    base_quote_number: quote.baseQuoteNumber ?? null,
    version: Number.isFinite(versionNumber) && versionNumber >= 1 ? Math.round(versionNumber) : 1,
    status: quote.status || 'draft',
    total_nzd: Number.isFinite(total) ? total : 0,
    payload: { ...quote, projectId: jobId } as unknown as Record<string, unknown>
  };
}

/** Turn a job_quote_versions row back into the app Quote shape. */
export function jobQuoteVersionRowToQuote(row: JobQuoteVersionRow): Quote {
  const payload = asQuoteRecord(row.payload) || ({} as Quote);
  const versionNumber = Number(row.version);
  const total = Number(payload.totalNZD);
  const rowTotal = Number(row.total_nzd);
  return {
    ...payload,
    id: payload.id || row.quote_id,
    projectId: payload.projectId || row.job_id,
    quoteNumber: payload.quoteNumber || row.quote_number,
    ...(payload.baseQuoteNumber || row.base_quote_number
      ? { baseQuoteNumber: payload.baseQuoteNumber || row.base_quote_number || undefined }
      : {}),
    version: Number.isFinite(versionNumber) && versionNumber >= 1 ? versionNumber : payload.version || 1,
    status: payload.status || (row.status as Quote['status']) || 'draft',
    totalNZD: Number.isFinite(total) ? total : Number.isFinite(rowTotal) ? rowTotal : 0
  };
}

/**
 * Table rows first; blob quotes fill gaps until the move is verified.
 * A job with no table rows and blob quotes is flagged "revision unknown".
 */
export function mergeJobQuoteVersions(
  jobId: string,
  tableRows: JobQuoteVersionRow[],
  blobQuotes: Quote[]
): ResolvedJobQuoteVersions {
  const safeRows = Array.isArray(tableRows) ? tableRows : [];
  const tableQuotes = safeRows.map(jobQuoteVersionRowToQuote);
  const tableIds = new Set(tableQuotes.map((quote) => quote.id));
  const blobExtras = (Array.isArray(blobQuotes) ? blobQuotes : [])
    .map(asQuoteRecord)
    .filter((quote): quote is Quote => quote !== null)
    .filter((quote) => !quote.id || !tableIds.has(quote.id))
    .map((quote) => ({ ...quote, projectId: quote.projectId || jobId }));
  const blobOnly = safeRows.length === 0 && blobExtras.length > 0;
  const revisionStatus: QuoteRevisionStatus =
    blobOnly || blobExtras.length > 0 ? 'revision unknown' : 'known';
  return {
    quotes: [...tableQuotes, ...blobExtras],
    tableQuotes,
    blobQuotes: blobExtras,
    tableCount: safeRows.length,
    blobOnlyQuoteIds: blobExtras.map((quote) => quote.id),
    revisionStatus,
    blobOnly
  };
}

/** Merge incoming quote versions by id, with the first source winning. */
export function mergeQuoteVersionsById(
  current: Quote[],
  incoming: Quote[],
  preferIncoming = true
): Quote[] {
  const byId = new Map<string, Quote>();
  for (const quote of current) {
    if (quote?.id) byId.set(quote.id, quote);
  }
  for (const quote of incoming) {
    if (!quote?.id) continue;
    if (!byId.has(quote.id) || preferIncoming) byId.set(quote.id, quote);
  }
  return Array.from(byId.values());
}

/** Add or replace one full quote version in the legacy blob array. */
export function upsertBlobQuote(existing: Quote[], quote: Quote): Quote[] {
  const next = existing.filter((item) => item.id !== quote.id);
  return [quote, ...next];
}

function backfillRowId(jobId: string, quoteId: string): string {
  // Stable UUID-shaped id so a dry run and a real run match in tests.
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  const input = `${jobId}:${quoteId}`;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = Math.imul(b ^ (code + i), 0x85ebca6b) >>> 0;
  }
  const hex = (value: number) => value.toString(16).padStart(8, '0');
  const raw = `${hex(a)}${hex(b)}${hex(a ^ b)}${hex((a + b) >>> 0)}`;
  return `${raw.slice(0, 8)}-${raw.slice(8, 12)}-4${raw.slice(13, 16)}-8${raw.slice(17, 20)}-${raw.slice(20, 32)}`;
}

function insertKey(row: JobQuoteVersionInsert): string {
  return quoteVersionKey(row.job_id, row.quote_id);
}

/** Copy every blob quote version into the new table shape, skipping existing rows. */
export function planQuoteVersionBackfill(
  projectRows: ProjectRow[],
  existingRows: JobQuoteVersionRow[]
): QuoteVersionBackfillPlan {
  const existingKeys = new Set(
    (existingRows || []).map((row) => quoteVersionKey(row.job_id, row.quote_id))
  );
  const inserts: JobQuoteVersionInsert[] = [];
  let blobQuoteCount = 0;
  let alreadyPresent = 0;
  let projectsWithBlobQuotes = 0;

  for (const projectRow of projectRows || []) {
    if (!projectRow?.id) continue;
    const blobQuotes = extractBlobQuotes(projectRow.metadata);
    if (blobQuotes.length > 0) projectsWithBlobQuotes += 1;
    for (const quote of blobQuotes) {
      if (!quote.id || !quote.quoteNumber) continue;
      blobQuoteCount += 1;
      const key = quoteVersionKey(projectRow.id, quote.id);
      if (existingKeys.has(key)) {
        alreadyPresent += 1;
        continue;
      }
      const row = quoteToJobQuoteVersionRow(projectRow.id, quote);
      row.id = backfillRowId(projectRow.id, quote.id);
      inserts.push(row);
      existingKeys.add(key);
    }
  }

  return {
    inserts,
    scannedProjects: (projectRows || []).length,
    blobQuoteCount,
    alreadyPresent,
    projectsWithBlobQuotes
  };
}

/** In-memory apply with the same conflict rule as the SQL migration. */
export function applyQuoteVersionBackfillToMemory(
  projectRows: ProjectRow[],
  existingRows: JobQuoteVersionRow[],
  nowIso: string = new Date().toISOString()
): { rows: JobQuoteVersionRow[]; inserted: number; skipped: number } {
  const plan = planQuoteVersionBackfill(projectRows, existingRows);
  const existingKeys = new Set(
    existingRows.map((row) => quoteVersionKey(row.job_id, row.quote_id))
  );
  const rows = [...existingRows];
  let inserted = 0;
  let skipped = 0;
  for (const insert of plan.inserts) {
    const key = insertKey(insert);
    if (existingKeys.has(key)) {
      skipped += 1;
      continue;
    }
    rows.push({
      id: insert.id || backfillRowId(insert.job_id, insert.quote_id),
      job_id: insert.job_id,
      quote_id: insert.quote_id,
      quote_number: insert.quote_number,
      base_quote_number: insert.base_quote_number ?? null,
      version: insert.version ?? 1,
      status: insert.status ?? 'draft',
      total_nzd: insert.total_nzd ?? 0,
      payload: insert.payload,
      created_at: insert.created_at || nowIso,
      updated_at: insert.updated_at || nowIso
    });
    existingKeys.add(key);
    inserted += 1;
  }
  return { rows, inserted, skipped };
}
