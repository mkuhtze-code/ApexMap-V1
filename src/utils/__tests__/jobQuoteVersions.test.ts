import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { INITIAL_PROJECTS, INITIAL_QUOTES } from '../../data/initialData';
import type { Project, Quote } from '../../types/crm';
import type { JobQuoteVersionRow, ProjectRow } from '../../types/database';
import {
  applyQuoteVersionBackfillToMemory,
  mergeJobQuoteVersions,
  planQuoteVersionBackfill,
  quoteToJobQuoteVersionRow
} from '../../lib/jobQuoteVersions';
import { mapProjectRowForDashboard } from '../../server/homeDashboardStore';
import { createMcpStore } from '../../mcp/store';

console.log('--- Stage 1 job quote versions: blob fallback + idempotent backfill ---');

const MATAKANA_JOB_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function projectToRow(project: Project, id: string, quotes: Quote[]): ProjectRow {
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
    metadata: { ...rest, quotes },
    created_by: null,
    created_at: project.startDate ? `${project.startDate}T00:00:00.000Z` : '2026-09-01T00:00:00.000Z',
    updated_at: '2026-10-20T00:00:00.000Z'
  };
}

const matakana = INITIAL_PROJECTS.find((project) =>
  project.siteAddress.includes('88 Matakana Valley Road')
);
assert.ok(matakana, '88 Matakana job must exist in the repo data');
const matakanaQuotes = INITIAL_QUOTES.filter((quote) => quote.projectId === matakana.id).map(
  (quote) => ({ ...quote, projectId: MATAKANA_JOB_ID })
);
assert.equal(matakanaQuotes.length, 2, 'Matakana must have quote v1 and quote v2');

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
const matakanaSalesOrder = {
  id: 'so-matakana-1',
  orderNumber: 'SO-2026-018',
  quoteId: 'quote-01-v2',
  clientName: matakana.clientName,
  siteAddress: matakana.siteAddress,
  orderDate: '2026-09-23',
  requiredDate: '2026-10-05',
  lines: [],
  gstPercent: 15,
  subtotalNZD: 75600,
  gstNZD: 11340,
  totalNZD: 86940,
  depositNZD: 26082,
  paymentSchedule: [],
  status: 'accepted'
};
const matakanaPurchaseOrder = {
  id: 'po-matakana-1',
  poNumber: 'PO-2026-031',
  supplier: 'The Roofing Store Ltd',
  status: 'Sent',
  lines: [],
  subtotalExGst: 42000,
  gst: 6300,
  totalIncGst: 48300
};
const matakanaRow = projectToRow(matakana, MATAKANA_JOB_ID, matakanaQuotes);
matakanaRow.metadata = {
  ...matakanaRow.metadata,
  roofPlanModel: { offcutPlan: matakanaPlan },
  salesOrders: [matakanaSalesOrder],
  purchaseOrders: [matakanaPurchaseOrder]
};

// 1. A job with only blob data still opens and is flagged "revision unknown".
const blobOnly = mergeJobQuoteVersions(MATAKANA_JOB_ID, [], matakanaQuotes);
assert.equal(blobOnly.quotes.length, 2, 'Both Matakana quote versions open from the blob');
assert.equal(blobOnly.blobOnly, true, 'Blob-only job must be flagged');
assert.equal(blobOnly.revisionStatus, 'revision unknown');
assert.deepEqual(
  blobOnly.quotes.map((quote) => ({
    quoteNumber: quote.quoteNumber,
    version: quote.version,
    status: quote.status,
    totalNZD: quote.totalNZD
  })),
  matakanaQuotes.map((quote) => ({
    quoteNumber: quote.quoteNumber,
    version: quote.version,
    status: quote.status,
    totalNZD: quote.totalNZD
  })),
  'Blob-only fallback must keep each quote number and total unchanged'
);
const openedBefore = mapProjectRowForDashboard(matakanaRow);
assert.equal(openedBefore.project.title, matakana.title);
assert.equal(
  (openedBefore.project.roofPlanModel as { offcutPlan: typeof matakanaPlan }).offcutPlan.sheetsUsed,
  38
);
assert.equal(openedBefore.embeddedQuotes.length, 2, 'The old job opens with both blob quote versions');

// 2. Backfill copies the Matakana blob rows into the new table shape.
const firstRun = applyQuoteVersionBackfillToMemory(
  [matakanaRow],
  [],
  '2026-12-23T00:00:00.000Z'
);
assert.equal(firstRun.inserted, 2, 'Backfill must copy both Matakana quote versions');
assert.equal(firstRun.rows.length, 2);
const firstSnapshot = JSON.stringify(firstRun.rows);

// Second run gives the same result and writes nothing.
const secondRun = applyQuoteVersionBackfillToMemory(
  [matakanaRow],
  firstRun.rows,
  '2026-12-24T00:00:00.000Z'
);
assert.equal(secondRun.inserted, 0, 'Second backfill run must be idempotent');
assert.equal(JSON.stringify(secondRun.rows), firstSnapshot, 'Running twice gives the same rows');
const plannedAgain = planQuoteVersionBackfill([matakanaRow], firstRun.rows);
assert.equal(plannedAgain.inserts.length, 0);
assert.equal(plannedAgain.alreadyPresent, 2);

// 3. Every Matakana quote version, plan and order still opens with the same numbers.
const resolved = mergeJobQuoteVersions(MATAKANA_JOB_ID, firstRun.rows, matakanaQuotes);
assert.equal(resolved.revisionStatus, 'known', 'Backfilled job reads as known');
assert.equal(resolved.tableCount, 2);
assert.equal(resolved.blobOnlyQuoteIds.length, 0);
assert.deepEqual(
  resolved.quotes.map((quote) => ({
    id: quote.id,
    quoteNumber: quote.quoteNumber,
    version: quote.version,
    status: quote.status,
    totalNZD: quote.totalNZD
  })),
  matakanaQuotes.map((quote) => ({
    id: quote.id,
    quoteNumber: quote.quoteNumber,
    version: quote.version,
    status: quote.status,
    totalNZD: quote.totalNZD
  })),
  'Table-backed quote versions must keep the same ids, numbers and totals'
);
const openedAfter = mapProjectRowForDashboard(matakanaRow);
assert.equal(openedAfter.project.quoteRevisionStatus, undefined);
assert.equal(openedAfter.project.title, matakana.title);
const planAfter = (openedAfter.project.roofPlanModel as { offcutPlan: typeof matakanaPlan })
  .offcutPlan;
assert.equal(planAfter.sheetsUsed, 38, 'Matakana plan still opens at 38 sheets');
assert.equal(planAfter.sheetsWithoutReuse, 40, 'Old layout comparison still opens at 40');
assert.equal(planAfter.reusedPieceCount, 26, 'Matakana plan reuse count is unchanged');
assert.equal(planAfter.keptSpareCount, 16, 'Matakana plan spare count is unchanged');
assert.equal(planAfter.startFaceCode, '2A', 'Matakana plan still starts on 2A');
const salesOrdersAfter = (openedAfter.project as unknown as {
  salesOrders: Array<{ orderNumber: string; totalNZD: number }>;
}).salesOrders;
assert.equal(salesOrdersAfter.length, 1);
assert.equal(salesOrdersAfter[0].orderNumber, 'SO-2026-018');
assert.equal(salesOrdersAfter[0].totalNZD, 86940);
const purchaseOrdersAfter = (openedAfter.project as unknown as {
  purchaseOrders: Array<{ poNumber: string; totalIncGst: number }>;
}).purchaseOrders;
assert.equal(purchaseOrdersAfter.length, 1);
assert.equal(purchaseOrdersAfter[0].poNumber, 'PO-2026-031');
assert.equal(purchaseOrdersAfter[0].totalIncGst, 48300);

// 4. Reads prefer the table row, and fall back to the blob for missing rows.
const tableRowForV2: JobQuoteVersionRow = {
  ...quoteToJobQuoteVersionRow(MATAKANA_JOB_ID, {
    ...matakanaQuotes[0],
    totalNZD: 123456
  }),
  id: 'row-v2',
  base_quote_number: matakanaQuotes[0].baseQuoteNumber || null,
  version: 2,
  status: matakanaQuotes[0].status,
  total_nzd: 123456,
  created_at: '2026-12-23T00:00:00.000Z',
  updated_at: '2026-12-23T00:00:00.000Z'
};
const tableFirst = mergeJobQuoteVersions(MATAKANA_JOB_ID, [tableRowForV2], matakanaQuotes);
assert.equal(tableFirst.quotes.length, 2, 'Missing blob quote still opens beside the table row');
const v2FromTable = tableFirst.quotes.find((quote) => quote.id === matakanaQuotes[0].id);
assert.equal(v2FromTable?.totalNZD, 123456, 'Table row must win over the same blob quote');
assert.equal(tableFirst.revisionStatus, 'revision unknown', 'Blob-only leftover must be flagged');
assert.deepEqual(tableFirst.blobOnlyQuoteIds, [matakanaQuotes[1].id]);

// 5. Migration is additive and its SQL backfill is idempotent.
const migration = readFileSync(
  path.join(process.cwd(), 'supabase/migrations/019_job_quote_versions.sql'),
  'utf8'
);
assert.ok(migration.includes('create table if not exists public.job_quote_versions'));
assert.ok(migration.includes('job_id uuid not null references public.projects(id)'));
assert.ok(migration.includes('created_at timestamptz not null default now()'));
assert.ok(migration.includes('updated_at timestamptz not null default now()'));
assert.ok(migration.includes('on conflict (job_id, quote_id) do nothing'));
assert.ok(!/drop\s+table/i.test(migration), 'Migration must not drop tables');
assert.ok(!/delete\s+from/i.test(migration), 'Migration must not delete rows');

// 6. The real MCP read path opens a blob-only job when the new table is missing.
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
    if (table === 'job_quote_versions') {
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
          resolve({ data: null, error: { message: 'relation "job_quote_versions" does not exist' } });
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
assert.equal(openedJob.project.quoteRevisionStatus, 'revision unknown');
const openedQuotes = await mcpStore.listQuotesForJob(MATAKANA_JOB_ID);
assert.equal(openedQuotes.length, 2, 'MCP must open both quote versions from the blob');
assert.deepEqual(
  openedQuotes.map((record) => ({
    quoteNumber: record.quote.quoteNumber,
    version: record.quote.version,
    status: record.quote.status,
    totalNZD: record.quote.totalNZD
  })),
  [...matakanaQuotes]
    .sort((a, b) => (b.version || 1) - (a.version || 1))
    .map((quote) => ({
      quoteNumber: quote.quoteNumber,
      version: quote.version,
      status: quote.status,
      totalNZD: quote.totalNZD
    }))
);

console.log(
  `  Matakana: ${firstRun.inserted} quote versions copied, second run ${secondRun.inserted}; ` +
    'quotes, 38-sheet plan and orders open with the same numbers'
);
console.log('✓ blob-only job opens as revision unknown, table reads first, backfill is idempotent');
