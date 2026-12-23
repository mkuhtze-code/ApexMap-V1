/**
 * Server-side mirror for stage 3 job data: activity log, invoices/progress
 * claims and site survey/measure records.
 *
 * Writes keep projects.metadata in step and copy the same payloads into the
 * new additive tables. Every table write is best effort: a missing table must
 * not stop the metadata save, and reads fall back to the blob as
 * "revision unknown".
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Project } from '../types/crm';
import type { Database } from '../types/database';
import { projectToStage3Rows } from '../lib/jobActivityInvoicesSurveys';

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value
  );
}

export interface MirrorJobStage3Result {
  activity: boolean;
  invoices: boolean;
  surveys: boolean;
}

/** Copy one job's activity, invoice and survey blobs into their stage 3 tables. */
export async function mirrorJobStage3ToJob(
  db: SupabaseClient<Database> | null,
  jobId: string | undefined,
  project: Project | undefined | null
): Promise<MirrorJobStage3Result> {
  const result: MirrorJobStage3Result = { activity: true, invoices: true, surveys: true };
  if (!db || !jobId || !isUuid(jobId) || !project) return result;

  const rows = projectToStage3Rows(jobId, project);
  const loose = db as unknown as { from: (table: string) => any };

  for (const row of rows.activityRows) {
    try {
      const { error } = await loose
        .from('job_activity_log')
        .upsert(row, { onConflict: 'job_id,entry_id' });
      if (error) result.activity = false;
    } catch {
      result.activity = false;
    }
  }

  for (const row of rows.invoiceRows) {
    try {
      const { error } = await loose
        .from('job_invoices')
        .upsert(row, { onConflict: 'job_id,invoice_id' });
      if (error) result.invoices = false;
    } catch {
      result.invoices = false;
    }
  }

  for (const row of rows.surveyRows) {
    try {
      const { error } = await loose
        .from('job_site_surveys')
        .upsert(row, { onConflict: 'job_id,record_id' });
      if (error) result.surveys = false;
    } catch {
      result.surveys = false;
    }
  }

  return result;
}
