/**
 * Idempotent backfill for stage 1 of the job data move.
 *
 * Copies projects.metadata.quotes into public.job_quote_versions. Existing
 * rows are left alone (same conflict rule as migration 019). The old blob is
 * never changed or deleted by this script.
 *
 * Run with the server database environment set:
 *   npx tsx scripts/backfillJobQuoteVersions.ts
 * Add --dry-run to preview counts without writing.
 */
import type { JobQuoteVersionInsert, JobQuoteVersionRow, ProjectRow } from '../src/types/database';
import {
  planQuoteVersionBackfill
} from '../src/lib/jobQuoteVersions';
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
  const [projectsRes, versionsRes] = await Promise.all([
    admin.from('projects').select('*'),
    loose.from('job_quote_versions').select('*')
  ]);
  if (projectsRes.error) throw new Error(projectsRes.error.message);
  if (versionsRes.error) {
    throw new Error(
      'job_quote_versions is not ready. Run supabase/migrations/019_job_quote_versions.sql first.'
    );
  }
  const projectRows = (projectsRes.data || []) as unknown as ProjectRow[];
  const existingRows = (versionsRes.data || []) as unknown as JobQuoteVersionRow[];
  const plan = planQuoteVersionBackfill(projectRows, existingRows);
  console.log(
    `Scanned ${plan.scannedProjects} jobs (${plan.projectsWithBlobQuotes} with blob quotes), ` +
      `${plan.blobQuoteCount} blob quote versions, ${plan.alreadyPresent} already in the table, ` +
      `${plan.inserts.length} to copy.`
  );
  if (dryRun || plan.inserts.length === 0) {
    console.log(dryRun ? 'Dry run: nothing written.' : 'Nothing to copy. Run is idempotent.');
    return;
  }
  let inserted = 0;
  let failed = 0;
  for (const row of plan.inserts as JobQuoteVersionInsert[]) {
    const { error } = await loose.from('job_quote_versions').upsert(row, {
      onConflict: 'job_id,quote_id',
      ignoreDuplicates: true
    });
    if (error) failed += 1;
    else inserted += 1;
  }
  console.log(`Backfill done: ${inserted} inserted, ${failed} failed.`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
