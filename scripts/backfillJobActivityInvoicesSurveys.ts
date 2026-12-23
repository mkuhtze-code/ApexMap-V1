/**
 * Idempotent backfill for stage 3 of the job data move.
 *
 * Copies projects.metadata.activityFeed, invoices, siteSurvey and siteMeasures
 * into public.job_activity_log, public.job_invoices and
 * public.job_site_surveys. Existing rows are left alone (same conflict rules
 * as migration 021). The old blob keys are never changed or deleted by this
 * script.
 *
 * Run with the server database environment set:
 *   npx tsx scripts/backfillJobActivityInvoicesSurveys.ts
 * Add --dry-run to preview counts without writing.
 */
import type {
  JobActivityLogInsert,
  JobActivityLogRow,
  JobInvoiceInsert,
  JobInvoiceRow,
  JobSiteSurveyInsert,
  JobSiteSurveyRow,
  ProjectRow
} from '../src/types/database';
import { planStage3Backfill } from '../src/lib/jobActivityInvoicesSurveys';
import { getServerSupabaseAdmin } from '../src/server/serverSupabase';

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const admin = getServerSupabaseAdmin();
  if (!admin) {
    throw new Error(
      'Supabase server credentials are not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.'
    );
  }
  const loose = admin as unknown as { from: (table: string) => any };
  const [projectsRes, activityRes, invoicesRes, surveysRes] = await Promise.all([
    admin.from('projects').select('*'),
    loose.from('job_activity_log').select('*'),
    loose.from('job_invoices').select('*'),
    loose.from('job_site_surveys').select('*')
  ]);
  if (projectsRes.error) throw new Error(projectsRes.error.message);
  if (activityRes.error || invoicesRes.error || surveysRes.error) {
    throw new Error(
      'Stage 3 tables are not ready. Run supabase/migrations/021_job_activity_invoices_surveys.sql first.'
    );
  }
  const projectRows = (projectsRes.data || []) as unknown as ProjectRow[];
  const plan = planStage3Backfill(projectRows, {
    activityRows: (activityRes.data || []) as unknown as JobActivityLogRow[],
    invoiceRows: (invoicesRes.data || []) as unknown as JobInvoiceRow[],
    surveyRows: (surveysRes.data || []) as unknown as JobSiteSurveyRow[]
  });

  console.log(
    `Scanned ${plan.scannedProjects} jobs. ` +
      `Activity: ${plan.activity.blobEntryCount} in blob (${plan.activity.projectsWithBlobEntries} jobs), ` +
      `${plan.activity.alreadyPresent} already in table, ${plan.activity.inserts.length} to copy. ` +
      `Invoices: ${plan.invoices.blobInvoiceCount} in blob (${plan.invoices.projectsWithBlobInvoices} jobs), ` +
      `${plan.invoices.alreadyPresent} already in table, ${plan.invoices.inserts.length} to copy. ` +
      `Site surveys: ${plan.siteSurveys.blobRecordCount} in blob (${plan.siteSurveys.projectsWithBlobRecords} jobs), ` +
      `${plan.siteSurveys.alreadyPresent} already in table, ${plan.siteSurveys.inserts.length} to copy.`
  );

  if (dryRun || plan.inserts.length === 0) {
    console.log(dryRun ? 'Dry run: nothing written.' : 'Nothing to copy. Run is idempotent.');
    return;
  }

  let inserted = 0;
  let failed = 0;
  const copy = async (
    table: string,
    conflict: string,
    rows: Array<JobActivityLogInsert | JobInvoiceInsert | JobSiteSurveyInsert>
  ) => {
    for (const row of rows) {
      const { error } = await loose.from(table).upsert(row, {
        onConflict: conflict,
        ignoreDuplicates: true
      });
      if (error) failed += 1;
      else inserted += 1;
    }
  };

  await copy('job_activity_log', 'job_id,entry_id', plan.activity.inserts);
  await copy('job_invoices', 'job_id,invoice_id', plan.invoices.inserts);
  await copy('job_site_surveys', 'job_id,record_id', plan.siteSurveys.inserts);

  console.log(`Backfill done: ${inserted} inserted, ${failed} failed.`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
