import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import type { CompanySettings } from '../../lib/companySettings';
import { getDefaults } from '../../lib/companySettings';
import { resolveBusinessDocumentBrand } from '../../lib/businessDetails';
import type { Project, Quote } from '../../types/crm';
import { computeJobCosting } from '../jobCosting';
import { buildJobCostReport, describeReportFilters } from '../jobCostReport';
import { generateJobCostReportPdf } from '../jobCostReportPdf';

function makeSettings(overrides?: { rate?: number; minGp?: number }): Partial<CompanySettings> {
  return {
    commercial: { gstPercent: 15 },
    toolSettings: {
      quoting: {
        labourRatePerHour: overrides?.rate ?? 85,
        minimumGpPercent: overrides?.minGp ?? 15,
        gstEnabled: true
      }
    }
  } as unknown as Partial<CompanySettings>;
}

const quote = {
  id: 'q-accepted',
  projectId: 'p-1',
  quoteNumber: 'QT-1000',
  status: 'accepted',
  clientName: 'Aroha Brown',
  siteAddress: '12 Harbour Road, Auckland',
  subtotalNZD: 10000,
  gstNZD: 1500,
  totalNZD: 11500,
  costTotalNZD: 7000,
  acceptedBy: { name: 'Aroha Brown', email: 'aroha@example.com', timestamp: '2026-11-20T10:00:00Z' },
  signedAt: '2026-11-20'
} as unknown as Quote;

const approvedVariation = {
  id: 'v-1',
  groupId: 'vg-1',
  variationNumber: 'VO-1000',
  title: 'Extra flashing',
  description: 'Extra flashing work',
  reason: 'Site change',
  lines: [
    {
      id: 'vl-1',
      description: 'Extra apron flashing',
      quantity: 20,
      unit: 'lm',
      rateNZD: 50,
      kind: 'add',
      totalNZD: 1000
    }
  ],
  amountNZD: 1000,
  gstPercent: 15,
  gstAmountNZD: 150,
  totalIncGstNZD: 1150,
  status: 'approved',
  version: 1,
  requestedAt: '2026-11-25T09:00:00Z',
  approvedAt: '2026-12-01T10:00:00Z',
  approvedBy: { version: 1, name: 'Aroha Brown', email: 'aroha@example.com', approvedAt: '2026-12-01T10:00:00Z' }
};

const project = {
  id: 'p-1',
  projectNumber: 'ARCH-1000',
  title: 'Harbour re-roof',
  clientName: 'Aroha Brown',
  siteAddress: '12 Harbour Road, Auckland',
  status: 'in_progress',
  startDate: '2026-11-01',
  currentAcceptedQuoteId: 'q-accepted',
  contractValueNZD: 11500,
  variations: [approvedVariation],
  materialOrders: [
    {
      id: 'po-1',
      orderNumber: 'PO-1000',
      projectId: 'p-1',
      projectNumber: 'ARCH-1000',
      orderedBy: 'Marcus Kuhtze',
      supplier: 'The Roofing Store',
      orderDate: '2026-12-01',
      urgency: 'Standard Delivery',
      items: [
        {
          id: 'i-1',
          itemDescription: 'Coil',
          category: 'Coil',
          quantity: 100,
          unit: 'm',
          invoiceUnitCostNZD: 12
        }
      ],
      deliverySiteAddress: '12 Harbour Road, Auckland',
      status: 'Part received',
      gstPercent: 15,
      receipts: [
        {
          id: 'r-1',
          receivedAt: '2026-12-10T02:00:00.000Z',
          receivedBy: 'Tane Williams',
          invoiceNumber: 'INV-501',
          lines: [
            {
              itemId: 'i-1',
              itemDescription: 'Coil',
              unit: 'm',
              quantity: 100,
              invoiceUnitCostNZD: 12
            }
          ],
          subtotalExGst: 1200,
          gst: 180,
          totalIncGst: 1380,
          costPending: false
        }
      ]
    }
  ],
  timeEntries: [
    {
      id: 'te-1',
      projectId: 'p-1',
      projectTitle: 'Harbour re-roof',
      foreman: 'Tane Williams',
      taskType: 'Standing Seam Installation',
      hours: 10,
      date: '2026-12-11',
      billable: true
    },
    {
      id: 'te-2',
      projectId: 'p-1',
      projectTitle: 'Harbour re-roof',
      foreman: 'Marcus Kuhtze',
      taskType: 'Council Inspection',
      hours: 2,
      date: '2026-12-12',
      billable: true
    }
  ],
  jobCostEntries: [
    {
      id: 'jc-1',
      category: 'subcontract',
      description: 'Flashing subcontractor',
      amountExGstNZD: 500,
      date: '2026-12-12'
    },
    {
      id: 'jc-2',
      category: 'other',
      description: 'Crane hire',
      amountExGstNZD: 100,
      date: '2026-12-13'
    }
  ]
} as unknown as Project;

const settings = makeSettings();

const otherQuote = {
  ...quote,
  id: 'q-other',
  projectId: 'p-2',
  quoteNumber: 'QT-2000',
  clientName: 'Ben Tane',
  subtotalNZD: 20000,
  gstNZD: 3000,
  totalNZD: 23000,
  costTotalNZD: 15000,
  acceptedBy: { name: 'Ben Tane', email: 'ben@example.com', timestamp: '2026-10-02T10:00:00Z' }
} as unknown as Quote;

const project2 = {
  id: 'p-2',
  projectNumber: 'ARCH-2000',
  title: 'Wanaka cabin',
  clientName: 'Ben Tane',
  siteAddress: '5 Lake Road, Wanaka',
  status: 'completed',
  startDate: '2026-10-01',
  currentAcceptedQuoteId: 'q-other',
  contractValueNZD: 23000,
  variations: [],
  timeEntries: [],
  materialOrders: [],
  jobCostEntries: []
} as unknown as Project;

// 1. Report row uses the exact same source as the job screen, and totals add up.
const fullReport = buildJobCostReport(
  [project, project2],
  [quote, otherQuote],
  settings,
  {},
  '2026-12-15T10:00:00.000Z'
);
assert.equal(fullReport.rows.length, 2);
const row1 = fullReport.rows.find((row) => row.project.id === 'p-1');
assert.ok(row1);
const direct1 = computeJobCosting(project, [quote, otherQuote], settings);
assert.deepEqual(row1.costing, direct1, 'Report job row must equal the job screen source');
assert.equal(fullReport.totals.jobCount, 2);
assert.equal(fullReport.totals.sellExGst, 31000);
assert.equal(fullReport.totals.materialsCostExGst, 1200);
assert.equal(fullReport.totals.labourCostExGst, 1020);
assert.equal(fullReport.totals.subcontractCostExGst, 500);
assert.equal(fullReport.totals.otherCostExGst, 100);
assert.equal(fullReport.totals.costSoFarExGst, 2820);
assert.equal(fullReport.totals.forecastCostToFinishExGst, 4780 + 15000);
assert.equal(fullReport.totals.forecastGpExGst, 3400 + 5000);
assert.equal(fullReport.totals.gpVarianceExGst, 400);
assert.equal(fullReport.totals.forecastGpPercent, 27.1);
assert.deepEqual(fullReport.clients, ['Aroha Brown', 'Ben Tane']);

// 2. Filters by client, status and date range keep full job costing for each matched job.
const byClient = buildJobCostReport([project, project2], [quote, otherQuote], settings, { client: 'Aroha' });
assert.equal(byClient.rows.length, 1);
assert.equal(byClient.rows[0].project.id, 'p-1');
assert.equal(byClient.rows[0].costing.sellExGst, direct1.sellExGst);
const byStatus = buildJobCostReport([project, project2], [quote, otherQuote], settings, { status: 'completed' });
assert.equal(byStatus.rows.length, 1);
assert.equal(byStatus.rows[0].project.id, 'p-2');
const byDate = buildJobCostReport([project, project2], [quote, otherQuote], settings, {
  from: '2026-12-01',
  to: '2026-12-31'
});
assert.equal(byDate.rows.length, 1);
assert.equal(byDate.rows[0].project.id, 'p-1');
const noDate = buildJobCostReport([project, project2], [quote, otherQuote], settings, {
  from: '2020-01-01',
  to: '2020-12-31'
});
assert.equal(noDate.rows.length, 0);
assert.equal(noDate.totals.jobCount, 0);
assert.ok(describeReportFilters(fullReport.filters).includes('All dates'));
assert.ok(describeReportFilters(byDate.filters).includes('2026-12-01 to 2026-12-31'));

// 3. A job below minimum GP is counted for the report warning.
const withManual = { ...project, jobCostEntries: [...(project.jobCostEntries || []), { id: 'jc-3', category: 'other', description: 'Big extra', amountExGstNZD: 5000, date: '2026-12-15' }] } as unknown as Project;
const warned = buildJobCostReport([withManual], [quote], settings);
assert.equal(warned.totals.belowMinimumCount, 1);
assert.equal(warned.rows[0].costing.belowMinimumGp, true);

// 4. Single-job report matches the job screen fields.
const oneJob = buildJobCostReport([project], [quote], settings);
assert.equal(oneJob.rows.length, 1);
assert.equal(oneJob.totals.sellExGst, direct1.sellExGst);
assert.equal(oneJob.totals.forecastGpExGst, direct1.forecastGpExGst);
assert.equal(oneJob.totals.forecastCostToFinishExGst, direct1.forecastCostToFinishExGst);

// 5. Archtech report PDF builds for the full report and a single job.
async function checkPdf() {
  const brand = resolveBusinessDocumentBrand(getDefaults() as CompanySettings);
  const bytes = await generateJobCostReportPdf({ report: fullReport, brand });
  assert.ok(bytes.length > 1000, 'Report PDF should have content');
  assert.equal(Buffer.from(bytes.slice(0, 5)).toString('utf8'), '%PDF-');
  const loaded = await PDFDocument.load(bytes);
  assert.ok(loaded.getPageCount() >= 1);
  const page = loaded.getPage(0);
  assert.ok(page.getWidth() > page.getHeight(), 'Report PDF is landscape');

  const singleBytes = await generateJobCostReportPdf({
    report: oneJob,
    brand,
    title: 'JOB COST REPORT',
    subtitle: 'ARCH-1000 · Aroha Brown'
  });
  const single = await PDFDocument.load(singleBytes);
  assert.ok(single.getPageCount() >= 1);
  console.log('jobCostReport tests passed');
}

checkPdf().catch((error) => {
  console.error(error);
  process.exit(1);
});
