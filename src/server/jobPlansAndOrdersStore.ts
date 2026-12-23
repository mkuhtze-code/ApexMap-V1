/**
 * Server-side mirror for stage 2 job data: layout plans, sales orders and
 * purchase orders.
 *
 * Writes keep projects.metadata in step and copy the same payloads into the
 * new additive tables. Every table write is best effort: a missing table must
 * not stop the metadata save, and reads fall back to the blob as
 * "revision unknown".
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Project } from '../types/crm';
import type { Database } from '../types/database';
import { projectToStage2Rows } from '../lib/jobPlansAndOrders';

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value
  );
}

export interface MirrorJobStage2Result {
  layout: boolean;
  sales: boolean;
  purchase: boolean;
}

/** Copy one job's plan and order blobs into their stage 2 tables. */
export async function mirrorJobStage2ToJob(
  db: SupabaseClient<Database> | null,
  jobId: string | undefined,
  project: Project | undefined | null
): Promise<MirrorJobStage2Result> {
  const result: MirrorJobStage2Result = { layout: true, sales: true, purchase: true };
  if (!db || !jobId || !isUuid(jobId) || !project) return result;

  const rows = projectToStage2Rows(jobId, project);
  const loose = db as unknown as { from: (table: string) => any };

  for (const row of rows.layoutRows) {
    try {
      const { error } = await loose
        .from('job_layout_plans')
        .upsert(row, { onConflict: 'job_id,plan_id,revision' });
      if (error) result.layout = false;
    } catch {
      result.layout = false;
    }
  }

  for (const row of rows.salesOrderRows) {
    try {
      const { error } = await loose
        .from('job_sales_orders')
        .upsert(row, { onConflict: 'job_id,order_id' });
      if (error) result.sales = false;
    } catch {
      result.sales = false;
    }
  }

  for (const row of rows.purchaseOrderRows) {
    try {
      const { error } = await loose
        .from('job_purchase_orders')
        .upsert(row, { onConflict: 'job_id,order_id' });
      if (error) result.purchase = false;
    } catch {
      result.purchase = false;
    }
  }

  return result;
}
