/**
 * Server-side mirror for stage 1 quote versions.
 *
 * The client-quote flow writes its snapshot and quote facts through the server.
 * This helper also writes the full quote version to job_quote_versions and
 * keeps the old projects.metadata.quotes blob in step. Both writes are best
 * effort: a missing table must not stop the client quote flow, and the blob
 * fallback keeps the job readable.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Quote } from '../types/crm';
import type {
  Database,
  JobQuoteVersionInsert,
  JobQuoteVersionRow,
  ProjectRow
} from '../types/database';
import {
  extractBlobQuotes,
  quoteToJobQuoteVersionRow,
  upsertBlobQuote
} from '../lib/jobQuoteVersions';

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value
  );
}

export async function mirrorQuoteVersionToJob(
  db: SupabaseClient<Database> | null,
  jobId: string | undefined,
  quote: Quote | undefined
): Promise<{ rowSaved: boolean; blobSaved: boolean }> {
  if (!db || !jobId || !isUuid(jobId) || !quote?.id || !quote.quoteNumber) {
    return { rowSaved: false, blobSaved: false };
  }
  const quoteForJob: Quote = { ...quote, projectId: jobId };
  let rowSaved = false;
  let blobSaved = false;

  try {
    const { error } = await db
      .from('job_quote_versions')
      .upsert(quoteToJobQuoteVersionRow(jobId, quoteForJob) as JobQuoteVersionInsert, {
        onConflict: 'job_id,quote_id'
      });
    rowSaved = !error;
  } catch {
    // Old blob still receives the quote below.
  }

  try {
    const { data } = await db
      .from('projects')
      .select('*')
      .eq('id', jobId)
      .maybeSingle();
    const row = data as ProjectRow | null;
    if (row) {
      const existingMeta =
        row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
          ? row.metadata
          : {};
      const quotes = upsertBlobQuote(extractBlobQuotes(existingMeta), quoteForJob);
      const { error } = await db
        .from('projects')
        .update({ metadata: { ...existingMeta, quotes } })
        .eq('id', jobId);
      blobSaved = !error;
    }
  } catch {
    // The table row still holds the quote version.
  }

  return { rowSaved, blobSaved };
}

/** Read rows for a job from the new table, falling back to nothing on error. */
export async function readJobQuoteVersionRows(
  db: SupabaseClient<Database> | null,
  jobId: string
): Promise<JobQuoteVersionRow[]> {
  if (!db || !isUuid(jobId)) return [];
  try {
    const { data, error } = await db
      .from('job_quote_versions')
      .select('*')
      .eq('job_id', jobId);
    if (error || !Array.isArray(data)) return [];
    return data as JobQuoteVersionRow[];
  } catch {
    return [];
  }
}
