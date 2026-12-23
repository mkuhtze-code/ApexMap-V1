import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { INITIAL_PROJECTS, INITIAL_QUOTES } from '../../data/initialData';
import type { OnsiteMaterialOrder, Project, ProjectSalesOrder } from '../../types/crm';
import type {
  JobActivityLogRow,
  JobInvoiceRow,
  JobLayoutPlanRow,
  JobPurchaseOrderRow,
  JobSalesOrderRow,
  JobSiteSurveyRow,
  ProjectRow
} from '../../types/database';
import {
  applyStage3BackfillToMemory,
  jobActivityRowToItem,
  jobInvoiceRowToInvoice,
  jobSiteSurveyRowToEntry,
  mergeJobActivity,
  mergeJobInvoices,
  mergeJobSiteSurveys,
  planStage3Backfill,
  resolveProjectStage3Data
} from '../../lib/jobActivityInvoicesSurveys';
import {
  applyJobDataBackfillToMemory,
  resolveProjectJobData
} from '../../lib/jobPlansAndOrders';
import { mapProjectRowForDashboard } from '../../server/homeDashboardStore';
import { createMcpStore } from '../../mcp/store';

console.log('--- Stage 3 job data: activity log, invoices and site surveys ---');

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
    created_at: project.startDate ? `${project.startDate}T00:00:00.000Z` : '2026-09-01T00:00:00.000Z',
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
assert.equal((matakanaRow.metadata.activityFeed as unknown[]).length, 4);
assert.equal((matakanaRow.metadata.invoices as unknown[]).length, 3);
assert.ok((matakanaRow.metadata.siteSurvey as { surveyNumber?: string }).surveyNumber === 'SURV-2026-041');

const mapped = mapProjectRowForDashboard(matakanaRow);
const blobOnlyProject = mapped.project;

// 1. Blob-only job reads as revision unknown and keeps the real data.
const blobOnly = resolveProjectStage3Data(blobOnlyProject, {});
assert.equal(blobOnly.project.activityLogRevisionStatus, 'revision unknown');
assert.equal(blobOnly.project.invoicesRevisionStatus, 'revision unknown');
assert.equal(blobOnly.project.siteSurveyRevisionStatus, 'revision unknown');
assert.equal(blobOnly.activity.blobOnly, true);
assert.equal(blobOnly.invoices.blobOnly, true);
assert.equal(blobOnly.siteSurveys.blobOnly, true);
assert.equal(blobOnly.activity.entries.length, 4);
assert.equal(blobOnly.invoices.invoices.length, 3);
assert.equal(blobOnly.project.siteSurvey?.surveyNumber, 'SURV-2026-041');
assert.equal(blobOnly.project.siteSurvey?.lineItems?.length, 5);
assert.equal(blobOnly.project.siteSurvey?.pitchDeg, 15);
assert.equal(blobOnly.project.siteSurvey?.moistureContentPercent, 14.2);
assert.equal(blobOnly.invoices.invoices[0].invoiceNumber, 'INV-2026-018');
assert.equal(blobOnly.invoices.invoices[0].totalNZD, 28350);
assert.equal(blobOnly.invoices.invoices[1].totalNZD, 37800);
assert.equal(blobOnly.invoices.invoices[2].totalNZD, 18900);
assert.equal(blobOnly.invoices.invoices[2].claimStage, 'Tray Installation & Seaming (20%)');

// 2. First stage 3 backfill copies 4 activity entries, 3 invoices and 1 survey.
const firstRun = applyStage3BackfillToMemory(
  [matakanaRow],
  {},
  '2026-12-23T00:00:00.000Z'
);
assert.equal(firstRun.inserted, 8);
assert.equal(firstRun.insertedActivity, 4);
assert.equal(firstRun.insertedInvoices, 3);
assert.equal(firstRun.insertedSurveys, 1);
assert.equal(firstRun.activityRows.length, 4);
assert.equal(firstRun.invoiceRows.length, 3);
assert.equal(firstRun.surveyRows.length, 1);
assert.equal(firstRun.surveyRows[0].record_id, 'survey-proj-1');
assert.equal(firstRun.surveyRows[0].survey_number, 'SURV-2026-041');
assert.equal(firstRun.surveyRows[0].pitch_deg, 15);
assert.equal(firstRun.surveyRows[0].moisture_content_percent, 14.2);
assert.equal(firstRun.surveyRows[0].signed_off, true);
assert.equal(firstRun.invoiceRows[0].invoice_number, 'INV-2026-018');
assert.equal(firstRun.invoiceRows[0].total_nzd, 28350);
assert.equal(firstRun.invoiceRows[0].claim_stage, 'Deposit (30%)');
assert.equal(firstRun.invoiceRows[1].total_nzd, 37800);
assert.equal(firstRun.invoiceRows[2].total_nzd, 18900);
assert.equal(firstRun.invoiceRows[2].status, 'issued');
const firstSnapshot = JSON.stringify({
  activity: firstRun.activityRows,
  invoices: firstRun.invoiceRows,
  surveys: firstRun.surveyRows
});

const secondRun = applyStage3BackfillToMemory(
  [matakanaRow],
  {
    activityRows: firstRun.activityRows,
    invoiceRows: firstRun.invoiceRows,
    surveyRows: firstRun.surveyRows
  },
  '2026-12-24T00:00:00.000Z'
);
assert.equal(secondRun.inserted, 0, 'Second backfill run must be idempotent');
assert.equal(
  JSON.stringify({
    activity: secondRun.activityRows,
    invoices: secondRun.invoiceRows,
    surveys: secondRun.surveyRows
  }),
  firstSnapshot,
  'Running twice gives the same rows'
);
const plannedAgain = planStage3Backfill([matakanaRow], {
  activityRows: firstRun.activityRows,
  invoiceRows: firstRun.invoiceRows,
  surveyRows: firstRun.surveyRows
});
assert.equal(plannedAgain.inserts.length, 0);
assert.equal(plannedAgain.activity.alreadyPresent, 4);
assert.equal(plannedAgain.invoices.alreadyPresent, 3);
assert.equal(plannedAgain.siteSurveys.alreadyPresent, 1);

// 3. Backfill stage 2 too and confirm every real Matakana number is unchanged.
const stage2Run = applyJobDataBackfillToMemory(
  [matakanaRow],
  {},
  '2026-12-23T00:00:00.000Z'
);
const stage2Project = resolveProjectJobData(blobOnlyProject, {
  layoutRows: stage2Run.layoutRows as JobLayoutPlanRow[],
  salesOrderRows: stage2Run.salesOrderRows as JobSalesOrderRow[],
  purchaseOrderRows: stage2Run.purchaseOrderRows as JobPurchaseOrderRow[]
}).project;
const resolved = resolveProjectStage3Data(stage2Project, {
  activityRows: firstRun.activityRows,
  invoiceRows: firstRun.invoiceRows,
  surveyRows: firstRun.surveyRows
});
assert.equal(resolved.project.activityLogRevisionStatus, 'known');
assert.equal(resolved.project.invoicesRevisionStatus, 'known');
assert.equal(resolved.project.siteSurveyRevisionStatus, 'known');
assert.equal(resolved.activity.blobOnly, false);
assert.equal(resolved.invoices.blobOnly, false);
assert.equal(resolved.siteSurveys.blobOnly, false);

const keptPlan = resolved.project.roofPlanModel as typeof matakanaRoofPlanModel;
assert.equal(keptPlan.layout.offcutPlan.sheetsUsed, 38, '38-sheet plan is unchanged');
assert.equal(keptPlan.layout.offcutPlan.startFaceCode, '2A', 'Plan still starts on 2A');
assert.equal(resolved.project.salesOrders?.[0]?.orderNumber, 'SO-2026-018');
assert.equal(resolved.project.salesOrders?.[0]?.totalNZD, 86940);
assert.equal(resolved.project.materialOrders?.[0]?.orderNumber, 'PO-2026-031');
assert.equal(
  Math.round(
    resolved.project.materialOrders[0].items.reduce(
      (sum, item) => sum + (item.lineTotalNZD || 0),
      0
    ) * 1.15
  ),
  48300
);
assert.equal(resolved.project.invoices?.length, 3);
assert.equal(resolved.project.invoices?.[0]?.totalNZD, 28350);
assert.equal(resolved.project.invoices?.[1]?.totalNZD, 37800);
assert.equal(resolved.project.invoices?.[2]?.totalNZD, 18900);
assert.equal(resolved.project.siteSurvey?.surveyNumber, 'SURV-2026-041');
assert.equal(resolved.project.siteSurvey?.lineItems?.length, 5);
assert.equal(resolved.project.siteSurvey?.pitchDeg, 15);
assert.equal(resolved.project.siteSurvey?.moistureContentPercent, 14.2);
assert.equal(resolved.project.activityFeed?.length, 4);
assert.equal(jobInvoiceRowToInvoice(firstRun.invoiceRows[0]).totalNZD, 28350);
assert.equal(jobSiteSurveyRowToEntry(firstRun.surveyRows[0]).record.lineItems?.length, 5);
assert.equal(jobActivityRowToItem(firstRun.activityRows[0]).title.length > 0, true);

// 4. Table rows win over the blob on read.
const modifiedInvoiceRow: JobInvoiceRow = {
  ...firstRun.invoiceRows[0],
  total_nzd: 31000,
  payload: { ...firstRun.invoiceRows[0].payload, totalNZD: 31000 }
};
const invoiceMerged = mergeJobInvoices(
  MATAKANA_JOB_ID,
  [modifiedInvoiceRow],
  blobOnly.invoices.invoices
);
assert.equal(invoiceMerged.invoices.find((inv) => inv.id === 'inv-01')?.totalNZD, 31000);
assert.equal(invoiceMerged.invoices.length, 3);
assert.equal(invoiceMerged.revisionStatus, 'revision unknown', 'Blob-only invoices stay flagged');

const modifiedSurveyRow: JobSiteSurveyRow = {
  ...firstRun.surveyRows[0],
  pitch_deg: 22,
  payload: { ...firstRun.surveyRows[0].payload, pitchDeg: 22, roofPitchDegrees: 22 }
};
const surveyMerged = mergeJobSiteSurveys(
  MATAKANA_JOB_ID,
  [modifiedSurveyRow],
  blobOnly.siteSurveys.entries
);
assert.equal(surveyMerged.survey?.pitchDeg, 22, 'Table survey must win over the blob');
assert.equal(surveyMerged.survey?.moistureContentPercent, 14.2);

const modifiedActivityRow: JobActivityLogRow = {
  ...firstRun.activityRows[0],
  title: 'Table activity wins',
  payload: { ...firstRun.activityRows[0].payload, title: 'Table activity wins' }
};
const activityMerged = mergeJobActivity(
  MATAKANA_JOB_ID,
  [modifiedActivityRow],
  blobOnly.activity.entries
);
assert.equal(activityMerged.entries.find((item) => item.id === modifiedActivityRow.entry_id)?.title, 'Table activity wins');
assert.equal(activityMerged.entries.length, 4);

// 5. Migration is additive, uses shared helpers and idempotent backfill.
const migration = readFileSync(
  path.join(process.cwd(), 'supabase/migrations/021_job_activity_invoices_surveys.sql'),
  'utf8'
);
assert.ok(migration.includes('create table if not exists public.job_activity_log'));
assert.ok(migration.includes('create table if not exists public.job_invoices'));
assert.ok(migration.includes('create table if not exists public.job_site_surveys'));
for (const table of ['job_activity_log', 'job_invoices', 'job_site_surveys']) {
  assert.ok(migration.includes(`references public.projects(id)`), 'Each table links to the job');
  assert.ok(migration.includes(`alter table public.${table} enable row level security`));
  assert.ok(migration.includes('public.is_admin()'));
  assert.ok(migration.includes('public.is_project_staff(job_id)'));
  assert.ok(migration.includes("public.authority_can('viewCosts')"));
  assert.ok(migration.includes("public.authority_can('createJobs')"));
  assert.ok(migration.includes(`trg_${table}_updated_at`));
  assert.ok(migration.includes(`comment on table public.${table}`));
}
assert.ok(migration.includes('on conflict (job_id, entry_id) do nothing'));
assert.ok(migration.includes('on conflict (job_id, invoice_id) do nothing'));
assert.ok(migration.includes('on conflict (job_id, record_id) do nothing'));
assert.ok(migration.includes('projects.metadata.activityFeed'));
assert.ok(migration.includes("p.metadata -> 'invoices'"));
assert.ok(migration.includes("p.metadata -> 'siteSurvey'"));
assert.ok(migration.includes("p.metadata -> 'siteMeasures'"));
assert.ok(!/drop\s+table/i.test(migration), 'Migration must not drop tables');
assert.ok(!/delete\s+from/i.test(migration), 'Migration must not delete rows');

const backfillScript = readFileSync(
  path.join(process.cwd(), 'scripts/backfillJobActivityInvoicesSurveys.ts'),
  'utf8'
);
assert.ok(backfillScript.includes('--dry-run'));
assert.ok(backfillScript.includes('ignoreDuplicates: true'));
assert.ok(backfillScript.includes('job_activity_log'));
assert.ok(backfillScript.includes('job_invoices'));
assert.ok(backfillScript.includes('job_site_surveys'));
const pkg = JSON.parse(readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')) as {
  scripts: Record<string, string>;
};
assert.ok(
  pkg.scripts['backfill:job-activity-invoices-surveys']?.includes(
    'backfillJobActivityInvoicesSurveys.ts'
  )
);
assert.ok(pkg.scripts.test.includes('jobActivityInvoicesSurveys.test.ts'));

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
      table === 'job_purchase_orders' ||
      table === 'job_activity_log' ||
      table === 'job_invoices' ||
      table === 'job_site_surveys'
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
assert.equal(openedJob.project.activityLogRevisionStatus, 'revision unknown');
assert.equal(openedJob.project.invoicesRevisionStatus, 'revision unknown');
assert.equal(openedJob.project.siteSurveyRevisionStatus, 'revision unknown');
assert.equal(openedJob.project.invoices?.[0]?.invoiceNumber, 'INV-2026-018');
assert.equal(openedJob.project.invoices?.[0]?.totalNZD, 28350);
assert.equal(openedJob.project.siteSurvey?.surveyNumber, 'SURV-2026-041');
assert.equal(openedJob.project.siteSurvey?.lineItems?.length, 5);
assert.equal(openedJob.project.siteSurvey?.pitchDeg, 15);
assert.equal(openedJob.project.siteSurvey?.moistureContentPercent, 14.2);
assert.equal(openedJob.project.activityFeed?.length, 4);

console.log(
  `  Matakana: ${firstRun.inserted} rows copied (activity ${firstRun.insertedActivity}, ` +
    `invoices ${firstRun.insertedInvoices}, surveys ${firstRun.insertedSurveys}); second run ` +
    `${secondRun.inserted}; 38-sheet plan (start 2A), SO-2026-018 $86,940, PO-2026-031 $48,300, ` +
    `3 invoices and SURV-2026-041 (5 lines, 15° pitch, 14.2% moisture) unchanged`
);
console.log('✓ blob-only job opens as revision unknown, table reads first, backfill is idempotent');
