import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { INITIAL_PROJECTS, INITIAL_QUOTES } from '../../data/initialData';
import type { OnsiteMaterialOrder, Project, ProjectSalesOrder } from '../../types/crm';
import type {
  JobLayoutPlanRow,
  JobPurchaseOrderRow,
  JobSalesOrderRow,
  ProjectRow
} from '../../types/database';
import {
  applyJobDataBackfillToMemory,
  jobLayoutPlanRowToModel,
  jobPurchaseOrderRowToOrder,
  jobSalesOrderRowToOrder,
  mergeJobLayoutPlans,
  mergeJobPurchaseOrders,
  mergeJobSalesOrders,
  planJobDataBackfill,
  purchaseOrderToJobPurchaseOrderRow,
  resolveProjectJobData,
  salesOrderToJobSalesOrderRow
} from '../../lib/jobPlansAndOrders';
import { mapProjectRowForDashboard } from '../../server/homeDashboardStore';
import { createMcpStore } from '../../mcp/store';

console.log('--- Stage 2 job data: layout plans, sales orders and purchase orders ---');

const MATAKANA_JOB_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function projectToRow(project: Project, id: string): ProjectRow {
  const {
    id: _id,
    projectNumber,
    title,
    clientName,
    siteAddress,
    jobStage,
    status,
    driveFolderId,
    roofAreaM2,
    ...rest
  } = project;
  return {
    id,
    project_number: projectNumber,
    name: title,
    client_name: clientName,
    site_address: siteAddress,
    stage: jobStage || 'enquiry_measure',
    status,
    drive_folder_id: driveFolderId || null,
    roof_area_m2: roofAreaM2,
    metadata: rest,
    created_by: null,
    created_at: project.startDate
      ? `${project.startDate}T00:00:00.000Z`
      : '2026-09-01T00:00:00.000Z',
    updated_at: '2026-10-20T00:00:00.000Z'
  };
}

const matakana = INITIAL_PROJECTS.find((project) =>
  project.siteAddress.includes('88 Matakana Valley Road')
);
assert.ok(matakana, '88 Matakana job must exist in the repo data');
const matakanaQuotes = INITIAL_QUOTES.filter((quote) => quote.projectId === matakana.id);
assert.ok(matakanaQuotes.length >= 1, 'Matakana must have an accepted quote');

const matakanaPlan = JSON.parse(
  readFileSync(
    path.join(process.cwd(), 'src/utils/__tests__/fixtures/matakana88OffcutPlan.json'),
    'utf8'
  )
) as {
  sheetsUsed: number;
  sheetsWithoutReuse: number;
  reusedPieceCount: number;
  keptSpareCount: number;
  startFaceCode: string;
};
assert.equal(matakanaPlan.sheetsUsed, 38);
assert.equal(matakanaPlan.startFaceCode, '2A');

const matakanaSalesOrder: ProjectSalesOrder = {
  id: 'so-matakana-1',
  orderNumber: 'SO-2026-018',
  quoteId: matakanaQuotes[0]?.id,
  quoteNumber: matakanaQuotes[0]?.quoteNumber,
  clientName: matakana.clientName,
  siteAddress: matakana.siteAddress,
  orderDate: '2026-09-23',
  requiredDate: '2026-10-05',
  lines: [
    {
      id: 'so-line-1',
      description: 'Roofing package',
      quantity: 1,
      unit: 'job',
      rateNZD: 75600,
      totalNZD: 75600
    }
  ],
  gstPercent: 15,
  subtotalNZD: 75600,
  gstNZD: 11340,
  totalNZD: 86940,
  depositNZD: 26082,
  paymentSchedule: [],
  status: 'accepted',
  priceBookRevision: { revision: 7, date: '2026-09-01', label: 'Rev 7' },
  createdAt: '2026-09-23T00:00:00.000Z',
  updatedAt: '2026-09-24T00:00:00.000Z'
};

const matakanaPurchaseOrder: OnsiteMaterialOrder = {
  id: 'po-matakana-1',
  orderNumber: 'PO-2026-031',
  projectId: MATAKANA_JOB_ID,
  projectNumber: matakana.projectNumber,
  orderedBy: 'Marcus Kuhtze',
  supplier: 'The Roofing Store Ltd',
  orderDate: '2026-09-22',
  requiredByDate: '2026-10-01',
  urgency: 'Standard Delivery',
  items: [
    {
      id: 'po-line-1',
      itemDescription: 'Long-run sheets',
      category: 'Long-Run Sheets',
      quantity: 1,
      unit: 'job',
      rateNZD: 40000,
      lineTotalNZD: 40000
    },
    {
      id: 'po-line-2',
      itemDescription: 'Flashings',
      category: 'Flashings',
      quantity: 1,
      unit: 'job',
      rateNZD: 2000,
      lineTotalNZD: 2000
    }
  ],
  deliverySiteAddress: matakana.siteAddress,
  gstPercent: 15,
  status: 'Sent',
  sentAt: '2026-09-22T03:00:00.000Z',
  priceBookRevision: { revision: 7, date: '2026-09-01', label: 'Rev 7' },
  sourceRevision: 'model-rev-2'
};

const matakanaRoofPlanModel = {
  planId: 'roof-lay',
  stage: 'installing',
  measureLocked: true,
  lastUpdatedAt: '2026-10-20T00:00:00.000Z',
  envelopeSnapshot: {
    revision: 2,
    kind: 'measured',
    createdAt: '2026-10-19T00:00:00.000Z',
    areaM2: 214.5,
    totalSheets: 38
  },
  layout: {
    startFaceCode: '2A',
    offcutPlan: matakanaPlan
  },
  bom: {
    totalSheetsCount: 38,
    totalRoofAreaM2: 214.5
  }
};

const matakanaRow = projectToRow(matakana, MATAKANA_JOB_ID);
matakanaRow.metadata = {
  ...matakanaRow.metadata,
  roofPlanModel: matakanaRoofPlanModel,
  salesOrders: [matakanaSalesOrder],
  materialOrders: [matakanaPurchaseOrder]
};

const mapped = mapProjectRowForDashboard(matakanaRow);
const blobOnlyProject = mapped.project;

// 1. Blob-only job reads as revision unknown, and keeps the saved numbers.
const blobOnly = resolveProjectJobData(blobOnlyProject, {});
assert.equal(blobOnly.project.layoutPlanRevisionStatus, 'revision unknown');
assert.equal(blobOnly.project.salesOrdersRevisionStatus, 'revision unknown');
assert.equal(blobOnly.project.purchaseOrdersRevisionStatus, 'revision unknown');
assert.equal(blobOnly.layoutPlans.blobOnly, true);
assert.equal(blobOnly.salesOrders.blobOnly, true);
assert.equal(blobOnly.purchaseOrders.blobOnly, true);
assert.equal(blobOnly.layoutPlans.tableCount, 0);
const blobPlan = blobOnly.project.roofPlanModel as typeof matakanaRoofPlanModel;
assert.equal(blobPlan.layout.offcutPlan.sheetsUsed, 38, 'Blob-only plan still opens at 38 sheets');
assert.equal(blobPlan.layout.offcutPlan.startFaceCode, '2A', 'Blob-only plan still starts on 2A');
assert.equal(blobOnly.project.salesOrders?.[0]?.orderNumber, 'SO-2026-018');
assert.equal(blobOnly.project.salesOrders?.[0]?.totalNZD, 86940);
assert.equal(blobOnly.project.materialOrders?.[0]?.orderNumber, 'PO-2026-031');
assert.equal(
  Math.round(
    blobOnly.purchaseOrders.orders[0].items.reduce(
      (sum, item) => sum + (item.lineTotalNZD || 0),
      0
    ) * 1.15
  ),
  48300
);

// Row facts are built correctly before any table exists.
const plannedSalesRow = salesOrderToJobSalesOrderRow(MATAKANA_JOB_ID, matakanaSalesOrder);
assert.equal(plannedSalesRow.order_number, 'SO-2026-018');
assert.equal(plannedSalesRow.total_nzd, 86940);
assert.equal(plannedSalesRow.subtotal_nzd, 75600);
assert.equal(plannedSalesRow.gst_nzd, 11340);
assert.equal(plannedSalesRow.deposit_nzd, 26082);
assert.equal(plannedSalesRow.revision, 'Rev 7');
const plannedPurchaseRow = purchaseOrderToJobPurchaseOrderRow(
  MATAKANA_JOB_ID,
  matakanaPurchaseOrder
);
assert.equal(plannedPurchaseRow.order_number, 'PO-2026-031');
assert.equal(plannedPurchaseRow.subtotal_nzd, 42000);
assert.equal(plannedPurchaseRow.gst_nzd, 6300);
assert.equal(plannedPurchaseRow.total_nzd, 48300);
assert.equal(plannedPurchaseRow.revision, 'model-rev-2');

// 2. First backfill copies the plan and both orders. Second run inserts nothing.
const firstRun = applyJobDataBackfillToMemory(
  [matakanaRow],
  {},
  '2026-12-23T00:00:00.000Z'
);
assert.equal(firstRun.inserted, 3, 'Backfill must copy one plan, one sales order and one PO');
assert.equal(firstRun.insertedLayoutPlans, 1);
assert.equal(firstRun.insertedSalesOrders, 1);
assert.equal(firstRun.insertedPurchaseOrders, 1);
assert.equal(firstRun.layoutRows.length, 1);
assert.equal(firstRun.layoutRows[0].sheet_count, 38);
assert.equal(firstRun.layoutRows[0].start_face_code, '2A');
assert.equal(firstRun.layoutRows[0].payload.planId, 'roof-lay');
assert.equal(firstRun.layoutRows[0].payload.envelopeSnapshot !== undefined, true);
assert.equal(firstRun.salesOrderRows[0].total_nzd, 86940);
assert.equal(firstRun.purchaseOrderRows[0].total_nzd, 48300);
const firstSnapshot = JSON.stringify({
  layout: firstRun.layoutRows,
  sales: firstRun.salesOrderRows,
  purchase: firstRun.purchaseOrderRows
});

const secondRun = applyJobDataBackfillToMemory(
  [matakanaRow],
  {
    layoutRows: firstRun.layoutRows,
    salesOrderRows: firstRun.salesOrderRows,
    purchaseOrderRows: firstRun.purchaseOrderRows
  },
  '2026-12-24T00:00:00.000Z'
);
assert.equal(secondRun.inserted, 0, 'Second backfill run must be idempotent');
assert.equal(secondRun.insertedLayoutPlans, 0);
assert.equal(secondRun.insertedSalesOrders, 0);
assert.equal(secondRun.insertedPurchaseOrders, 0);
assert.equal(
  JSON.stringify({
    layout: secondRun.layoutRows,
    sales: secondRun.salesOrderRows,
    purchase: secondRun.purchaseOrderRows
  }),
  firstSnapshot,
  'Running twice gives the same rows'
);
const plannedAgain = planJobDataBackfill([matakanaRow], {
  layoutRows: firstRun.layoutRows,
  salesOrderRows: firstRun.salesOrderRows,
  purchaseOrderRows: firstRun.purchaseOrderRows
});
assert.equal(plannedAgain.inserts.length, 0);
assert.equal(plannedAgain.layoutPlans.alreadyPresent, 1);
assert.equal(plannedAgain.salesOrders.alreadyPresent, 1);
assert.equal(plannedAgain.purchaseOrders.alreadyPresent, 1);

// 3. Backfilled Matakana reads as known and keeps every same number.
const resolved = resolveProjectJobData(blobOnlyProject, {
  layoutRows: firstRun.layoutRows,
  salesOrderRows: firstRun.salesOrderRows,
  purchaseOrderRows: firstRun.purchaseOrderRows
});
assert.equal(resolved.project.layoutPlanRevisionStatus, 'known');
assert.equal(resolved.project.salesOrdersRevisionStatus, 'known');
assert.equal(resolved.project.purchaseOrdersRevisionStatus, 'known');
const resolvedPlan = resolved.project.roofPlanModel as typeof matakanaRoofPlanModel;
assert.equal(resolvedPlan.layout.offcutPlan.sheetsUsed, 38);
assert.equal(resolvedPlan.layout.offcutPlan.sheetsWithoutReuse, 40);
assert.equal(resolvedPlan.layout.offcutPlan.reusedPieceCount, 26);
assert.equal(resolvedPlan.layout.offcutPlan.keptSpareCount, 16);
assert.equal(resolvedPlan.layout.offcutPlan.startFaceCode, '2A');
assert.equal(resolved.project.salesOrders?.length, 1);
assert.equal(resolved.project.salesOrders?.[0]?.orderNumber, 'SO-2026-018');
assert.equal(resolved.project.salesOrders?.[0]?.totalNZD, 86940);
assert.equal(resolved.project.materialOrders?.length, 1);
assert.equal(resolved.project.materialOrders?.[0]?.orderNumber, 'PO-2026-031');
assert.equal(resolved.purchaseOrders.orders[0].totalIncGst, 48300);
assert.equal(resolved.purchaseOrders.orders[0].items.length, 2);

// 4. Table rows win over the blob on read.
const modifiedLayoutRow: JobLayoutPlanRow = {
  ...firstRun.layoutRows[0],
  payload: {
    ...firstRun.layoutRows[0].payload,
    layout: {
      ...(firstRun.layoutRows[0].payload.layout as Record<string, unknown>),
      offcutPlan: { ...matakanaPlan, sheetsUsed: 41, startFaceCode: '1B' }
    }
  }
};
const layoutMerged = mergeJobLayoutPlans(MATAKANA_JOB_ID, [modifiedLayoutRow], matakanaRoofPlanModel);
assert.equal(
  (layoutMerged.model as typeof matakanaRoofPlanModel).layout.offcutPlan.sheetsUsed,
  41,
  'Table layout plan must win over the blob'
);
assert.equal(
  (layoutMerged.model as typeof matakanaRoofPlanModel).layout.offcutPlan.startFaceCode,
  '1B'
);
assert.equal(layoutMerged.revisionStatus, 'known');
const roundTrippedModel = jobLayoutPlanRowToModel(firstRun.layoutRows[0]);
assert.equal(
  (roundTrippedModel as typeof matakanaRoofPlanModel).layout.offcutPlan.sheetsUsed,
  38
);

const modifiedSalesRow: JobSalesOrderRow = {
  ...firstRun.salesOrderRows[0],
  payload: { ...firstRun.salesOrderRows[0].payload, totalNZD: 99000, orderNumber: 'SO-2026-018' },
  total_nzd: 99000
};
const salesMerged = mergeJobSalesOrders(
  MATAKANA_JOB_ID,
  [modifiedSalesRow],
  [matakanaSalesOrder]
);
assert.equal(salesMerged.orders.length, 1);
assert.equal(salesMerged.orders[0].totalNZD, 99000, 'Table sales order must win over the blob');
assert.equal(jobSalesOrderRowToOrder(firstRun.salesOrderRows[0]).totalNZD, 86940);

const modifiedPurchaseRow: JobPurchaseOrderRow = {
  ...firstRun.purchaseOrderRows[0],
  payload: { ...firstRun.purchaseOrderRows[0].payload, totalIncGst: 55000 },
  total_nzd: 55000
};
const purchaseMerged = mergeJobPurchaseOrders(
  MATAKANA_JOB_ID,
  [modifiedPurchaseRow],
  [matakanaPurchaseOrder]
);
assert.equal(purchaseMerged.orders.length, 1);
assert.equal(
  purchaseMerged.orders[0].totalIncGst,
  55000,
  'Table purchase order must win over the blob'
);
assert.equal(jobPurchaseOrderRowToOrder(firstRun.purchaseOrderRows[0]).totalIncGst, 48300);

// 5. Migration is additive, uses the shared helpers and has idempotent backfill.
const migration = readFileSync(
  path.join(process.cwd(), 'supabase/migrations/020_job_plans_and_orders.sql'),
  'utf8'
);
assert.ok(migration.includes('create table if not exists public.job_layout_plans'));
assert.ok(migration.includes('create table if not exists public.job_sales_orders'));
assert.ok(migration.includes('create table if not exists public.job_purchase_orders'));
for (const table of ['job_layout_plans', 'job_sales_orders', 'job_purchase_orders']) {
  assert.ok(migration.includes(`references public.projects(id)`), 'Each table links to the job');
  assert.ok(migration.includes(`alter table public.${table} enable row level security`));
  assert.ok(migration.includes(`public.is_admin()`));
  assert.ok(migration.includes(`public.is_project_staff(job_id)`));
  assert.ok(migration.includes(`public.authority_can('viewCosts')`));
  assert.ok(migration.includes(`public.authority_can('createJobs')`));
  assert.ok(migration.includes(`trg_${table}_updated_at`));
  assert.ok(migration.includes(`comment on table public.${table}`));
}
assert.ok(migration.includes('on conflict (job_id, plan_id, revision) do nothing'));
assert.ok(migration.includes('on conflict (job_id, order_id) do nothing'));
assert.ok(migration.includes('projects.metadata.roofPlanModel'));
assert.ok(migration.includes("p.metadata -> 'salesOrders'"));
assert.ok(migration.includes("p.metadata -> 'materialOrders'"));
assert.ok(!/drop\s+table/i.test(migration), 'Migration must not drop tables');
assert.ok(!/delete\s+from/i.test(migration), 'Migration must not delete rows');

const backfillScript = readFileSync(
  path.join(process.cwd(), 'scripts/backfillJobPlansAndOrders.ts'),
  'utf8'
);
assert.ok(backfillScript.includes('--dry-run'));
assert.ok(backfillScript.includes('ignoreDuplicates: true'));
assert.ok(backfillScript.includes('job_layout_plans'));
assert.ok(backfillScript.includes('job_sales_orders'));
assert.ok(backfillScript.includes('job_purchase_orders'));
const pkg = JSON.parse(readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')) as {
  scripts: Record<string, string>;
};
assert.ok(pkg.scripts['backfill:job-plans-orders']?.includes('backfillJobPlansAndOrders.ts'));
assert.ok(pkg.scripts.test.includes('jobPlansAndOrders.test.ts'));

// 6. Real MCP read path opens a blob-only job when the new tables are missing.
const fakeSupabase = {
  from(table: string) {
    if (table === 'projects') {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        order: async () => ({ data: [matakanaRow], error: null }),
        maybeSingle: async () => ({ data: matakanaRow, error: null })
      };
    }
    if (
      table === 'job_quote_versions' ||
      table === 'job_layout_plans' ||
      table === 'job_sales_orders' ||
      table === 'job_purchase_orders'
    ) {
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        in() {
          return this;
        },
        then(resolve: (value: unknown) => void) {
          resolve({
            data: null,
            error: { message: `relation "${table}" does not exist` }
          });
        }
      };
    }
    return {
      select() {
        return this;
      },
      eq() {
        return this;
      },
      maybeSingle: async () => ({ data: null, error: null }),
      then(resolve: (value: unknown) => void) {
        resolve({ data: null, error: null });
      }
    };
  }
} as unknown as Parameters<typeof createMcpStore>[0] extends { supabaseClient?: infer T }
  ? T
  : never;
const mcpStore = createMcpStore({ seedInitialData: false, supabaseClient: fakeSupabase });
const openedJob = await mcpStore.getJob(MATAKANA_JOB_ID);
assert.ok(openedJob, 'MCP getJob must open a blob-only job');
assert.equal(openedJob.project.layoutPlanRevisionStatus, 'revision unknown');
assert.equal(openedJob.project.salesOrdersRevisionStatus, 'revision unknown');
assert.equal(openedJob.project.purchaseOrdersRevisionStatus, 'revision unknown');
const mcpPlan = openedJob.project.roofPlanModel as typeof matakanaRoofPlanModel;
assert.equal(mcpPlan.layout.offcutPlan.sheetsUsed, 38);
assert.equal(mcpPlan.layout.offcutPlan.startFaceCode, '2A');
assert.equal(openedJob.project.salesOrders?.[0]?.orderNumber, 'SO-2026-018');
assert.equal(openedJob.project.salesOrders?.[0]?.totalNZD, 86940);
assert.equal(openedJob.project.materialOrders?.[0]?.orderNumber, 'PO-2026-031');
assert.equal(
  openedJob.project.materialOrders?.[0]?.items.reduce(
    (sum, item) => sum + (item.lineTotalNZD || 0),
    0
  ),
  42000
);

console.log(
  `  Matakana: ${firstRun.inserted} rows copied (plan ${firstRun.insertedLayoutPlans}, ` +
    `SO ${firstRun.insertedSalesOrders}, PO ${firstRun.insertedPurchaseOrders}); second run ` +
    `${secondRun.inserted}; 38-sheet plan (start 2A), SO-2026-018 $86,940 and PO-2026-031 $48,300 unchanged`
);
console.log('✓ blob-only job opens as revision unknown, table reads first, backfill is idempotent');
