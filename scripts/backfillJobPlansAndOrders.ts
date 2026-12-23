/**
 * Idempotent backfill for stage 2 of the job data move.
 *
 * Copies projects.metadata.roofPlanModel, salesOrders and materialOrders into
 * public.job_layout_plans, public.job_sales_orders and
 * public.job_purchase_orders. Existing rows are left alone (same conflict
 * rules as migration 020). The old blob keys are never changed or deleted by
 * this script.
 *
 * Run with the server database environment set:
 *   npx tsx scripts/backfillJobPlansAndOrders.ts
 * Add --dry-run to preview counts without writing.
 */
import type {
  JobLayoutPlanInsert,
  JobLayoutPlanRow,
  JobPurchaseOrderInsert,
  JobPurchaseOrderRow,
  JobSalesOrderInsert,
  JobSalesOrderRow,
  ProjectRow
} from '../src/types/database';
import { planJobDataBackfill } from '../src/lib/jobPlansAndOrders';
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
  const [projectsRes, layoutRes, salesRes, purchaseRes] = await Promise.all([
    admin.from('projects').select('*'),
    loose.from('job_layout_plans').select('*'),
    loose.from('job_sales_orders').select('*'),
    loose.from('job_purchase_orders').select('*')
  ]);
  if (projectsRes.error) throw new Error(projectsRes.error.message);
  if (layoutRes.error || salesRes.error || purchaseRes.error) {
    throw new Error(
      'Stage 2 tables are not ready. Run supabase/migrations/020_job_plans_and_orders.sql first.'
    );
  }
  const projectRows = (projectsRes.data || []) as unknown as ProjectRow[];
  const plan = planJobDataBackfill(projectRows, {
    layoutRows: (layoutRes.data || []) as unknown as JobLayoutPlanRow[],
    salesOrderRows: (salesRes.data || []) as unknown as JobSalesOrderRow[],
    purchaseOrderRows: (purchaseRes.data || []) as unknown as JobPurchaseOrderRow[]
  });

  console.log(
    `Scanned ${plan.scannedProjects} jobs. ` +
      `Layout plans: ${plan.layoutPlans.blobPlanCount} in blob (${plan.layoutPlans.projectsWithBlobPlans} jobs), ` +
      `${plan.layoutPlans.alreadyPresent} already in table, ${plan.layoutPlans.inserts.length} to copy. ` +
      `Sales orders: ${plan.salesOrders.blobOrderCount} in blob (${plan.salesOrders.projectsWithBlobOrders} jobs), ` +
      `${plan.salesOrders.alreadyPresent} already in table, ${plan.salesOrders.inserts.length} to copy. ` +
      `Purchase orders: ${plan.purchaseOrders.blobOrderCount} in blob (${plan.purchaseOrders.projectsWithBlobOrders} jobs), ` +
      `${plan.purchaseOrders.alreadyPresent} already in table, ${plan.purchaseOrders.inserts.length} to copy.`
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
    rows: Array<
      JobLayoutPlanInsert | JobSalesOrderInsert | JobPurchaseOrderInsert
    >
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

  await copy(
    'job_layout_plans',
    'job_id,plan_id,revision',
    plan.layoutPlans.inserts
  );
  await copy(
    'job_sales_orders',
    'job_id,order_id',
    plan.salesOrders.inserts
  );
  await copy(
    'job_purchase_orders',
    'job_id,order_id',
    plan.purchaseOrders.inserts
  );

  console.log(`Backfill done: ${inserted} inserted, ${failed} failed.`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
