import assert from 'node:assert/strict';
import type { CompanySettings } from '../../lib/companySettings';
import type { Project, Quote } from '../../types/crm';
import {
  computeJobCosting,
  createJobCostEntry,
  resolveAcceptedQuote
} from '../jobCosting';

function makeSettings(overrides?: {
  rate?: number;
  minGp?: number;
  gstEnabled?: boolean;
  gstPercent?: number;
}): Partial<CompanySettings> {
  return {
    commercial: { gstPercent: overrides?.gstPercent ?? 15 },
    toolSettings: {
      quoting: {
        labourRatePerHour: overrides?.rate ?? 85,
        minimumGpPercent: overrides?.minGp ?? 15,
        gstEnabled: overrides?.gstEnabled ?? true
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

const draftQuote = { ...quote, id: 'q-draft', quoteNumber: 'QT-1001', status: 'draft' } as unknown as Quote;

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

const draftVariation = {
  ...approvedVariation,
  id: 'v-2',
  groupId: 'vg-2',
  variationNumber: 'VO-1001',
  status: 'draft',
  lines: [{ ...approvedVariation.lines[0], id: 'vl-2', quantity: 100, totalNZD: 5000 }],
  amountNZD: 5000,
  gstAmountNZD: 750,
  totalIncGstNZD: 5750
};

const project = {
  id: 'p-1',
  projectNumber: 'ARCH-1000',
  title: 'Harbour re-roof',
  clientName: 'Aroha Brown',
  siteAddress: '12 Harbour Road, Auckland',
  region: 'Auckland',
  status: 'in_progress',
  startDate: '2026-11-01',
  currentAcceptedQuoteId: 'q-accepted',
  contractValueNZD: 11500,
  variations: [approvedVariation, draftVariation],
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

// 1. Accepted quote only; draft quote and draft variation do not count.
assert.equal(resolveAcceptedQuote(project, [draftQuote, quote])?.id, 'q-accepted');
assert.equal(resolveAcceptedQuote(project, [draftQuote]), undefined);
const costing = computeJobCosting(project, [quote], settings);
assert.equal(costing.quoteSellExGst, 10000);
assert.equal(costing.approvedVariationsExGst, 1000);
assert.equal(costing.sellExGst, 11000);
assert.equal(costing.sellIncGst, 12650);
assert.equal(costing.materialsCostExGst, 1200);
assert.equal(costing.labourHours, 12);
assert.equal(costing.labourRatePerHour, 85);
assert.equal(costing.labourCostExGst, 1020);
assert.equal(costing.subcontractCostExGst, 500);
assert.equal(costing.otherCostExGst, 100);
assert.equal(costing.costSoFarExGst, 2820);
assert.equal(costing.quoteCostBudgetExGst, 7000);
assert.equal(costing.forecastCostToFinishExGst, 4780);
assert.equal(costing.forecastTotalCostExGst, 7600);
assert.equal(costing.gpSoFarExGst, 8180);
assert.equal(costing.gpSoFarPercent, 74.4);
assert.equal(costing.forecastGpExGst, 3400);
assert.equal(costing.forecastGpPercent, 30.9);
assert.equal(costing.quoteGpExGst, 3000);
assert.equal(costing.sellVarianceExGst, 1000);
assert.equal(costing.costVarianceExGst, -600);
assert.equal(costing.gpVarianceExGst, 400);
assert.equal(costing.belowMinimumGp, false);
assert.equal(costing.costLines.length, 5);
assert.equal(
  costing.costLines.reduce((sum, line) => sum + line.amountExGst, 0),
  costing.costSoFarExGst,
  'Cost lines must add up to cost so far'
);

// 2. A new cost today changes cost so far and GP now, and can trigger the minimum GP warning.
const withBigCost = computeJobCosting(
  {
    ...project,
    jobCostEntries: [
      ...(project.jobCostEntries || []),
      {
        id: 'jc-3',
        category: 'other',
        description: 'Scaffold and edge protection',
        amountExGstNZD: 5000,
        date: '2026-12-15'
      }
    ]
  },
  [quote],
  settings
);
assert.equal(withBigCost.costSoFarExGst, 7820);
assert.equal(withBigCost.forecastTotalCostExGst, 12600);
assert.equal(withBigCost.forecastGpExGst, -1600);
assert.equal(withBigCost.forecastGpPercent, -14.5);
assert.equal(withBigCost.belowMinimumGp, true);
assert.equal(withBigCost.gpVarianceExGst, -4600);

// 3. Labour rate comes from tool settings; live cost follows the rate.
const fasterRate = computeJobCosting(project, [quote], makeSettings({ rate: 200 }));
assert.equal(fasterRate.labourRatePerHour, 200);
assert.equal(fasterRate.labourCostExGst, 2400);
assert.equal(fasterRate.costSoFarExGst, 4200);
assert.equal(fasterRate.gpSoFarExGst, 6800);
assert.equal(fasterRate.gpSoFarPercent, 61.8);

// 4. Minimum GP comes from tool settings.
assert.equal(computeJobCosting(project, [quote], makeSettings({ minGp: 40 })).belowMinimumGp, true);
assert.equal(computeJobCosting(project, [quote], makeSettings({ minGp: 20 })).belowMinimumGp, false);

// 5. GST off keeps costs and GP ex GST unchanged.
const gstOff = computeJobCosting(project, [quote], makeSettings({ gstEnabled: false, gstPercent: 15 }));
assert.equal(gstOff.gstPercent, 0);
assert.equal(gstOff.sellExGst, 11000);
assert.equal(gstOff.forecastGpExGst, 3400);
assert.equal(gstOff.forecastGpPercent, 30.9);

// 6. No accepted quote: approved variations still count as sell; a job with no sell gives no warning.
const noQuote = computeJobCosting({ ...project, currentAcceptedQuoteId: undefined }, [draftQuote], settings);
assert.equal(noQuote.hasAcceptedQuote, false);
assert.equal(noQuote.sellExGst, 1000);
assert.equal(noQuote.belowMinimumGp, true);
const emptyJob = computeJobCosting(
  { id: 'p-empty', projectNumber: 'ARCH-EMPTY', title: 'Empty', clientName: 'No One', siteAddress: 'Nowhere', status: 'pre_construction', startDate: '2026-12-01', variations: [] } as unknown as Project,
  [],
  settings
);
assert.equal(emptyJob.sellExGst, 0);
assert.equal(emptyJob.costSoFarExGst, 0);
assert.equal(emptyJob.belowMinimumGp, false);

// 7. Hand-added cost entries validate plain inputs.
assert.throws(() => createJobCostEntry({ category: 'other', description: '', amountExGstNZD: 10 }), /description/i);
assert.throws(() => createJobCostEntry({ category: 'other', description: 'Crane', amountExGstNZD: 0 }), /greater than zero/i);
const entry = createJobCostEntry({
  category: 'subcontract',
  description: '  Flashing sub  ',
  amountExGstNZD: 123.456,
  date: '2026-12-15',
  supplier: '  Sub Co  '
});
assert.equal(entry.description, 'Flashing sub');
assert.equal(entry.amountExGstNZD, 123.46);
assert.equal(entry.supplier, 'Sub Co');
assert.equal(entry.date, '2026-12-15');
assert.ok(entry.id.startsWith('jc-'));

console.log('jobCosting tests passed');
