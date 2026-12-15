import assert from 'node:assert/strict';
import type { CompanySettings } from '../../lib/companySettings';
import type { Project, Quote } from '../../types/crm';
import { buildHomeDashboard } from '../homeDashboard';
import { buildJobCostReport } from '../jobCostReport';

const NOW = '2026-12-15T09:00:00.000Z';

const settings = {
  commercial: { gstPercent: 15 },
  toolSettings: {
    quoting: {
      labourRatePerHour: 85,
      minimumGpPercent: 15,
      gstEnabled: true
    }
  }
} as unknown as Partial<CompanySettings>;

function makeProject(overrides: Record<string, unknown> = {}): Project {
  return {
    id: 'p1',
    projectNumber: 'ARCH-1001',
    title: 'Test Job',
    clientName: 'Test Client',
    clientEmail: 'client@example.co.nz',
    siteAddress: '1 Test Road, Auckland',
    region: 'Auckland',
    roofAreaM2: 100,
    profile: 'Archtech Super Seam 38mm',
    material: 'Kiwicolour Vitor+',
    colorName: 'FlaxPod',
    windZone: 'High',
    exposureZone: 'Zone C (Medium)',
    contractValueNZD: 0,
    startDate: '2026-12-01',
    targetCompletionDate: '2026-12-31',
    progressPercent: 0,
    status: 'in_progress',
    jobStage: 'active_onsite',
    milestones: [],
    variations: [],
    photos: [],
    ps3Status: 'pending',
    invoices: [],
    materialOrders: [],
    salesOrders: [],
    timeEntries: [],
    jobCostEntries: [],
    fieldSchedule: [],
    ...overrides
  } as unknown as Project;
}

function makeQuote(overrides: Record<string, unknown> = {}): Quote {
  return {
    id: 'q1',
    projectId: 'p1',
    quoteNumber: 'QT-1001',
    baseQuoteNumber: 'QT-1001',
    version: 1,
    status: 'sent',
    clientName: 'Test Client',
    clientEmail: 'client@example.co.nz',
    siteAddress: '1 Test Road, Auckland',
    subtotalNZD: 10000,
    costTotalNZD: 7000,
    gstNZD: 1500,
    totalNZD: 11500,
    createdAt: '2026-12-01',
    issueDate: '2026-12-01',
    expiresAt: '2027-01-01',
    auditTrail: [],
    clientReplies: [],
    ...overrides
  } as unknown as Quote;
}

function makeVariation(id: string, approvedAt: string, amount = 1000) {
  return {
    id,
    groupId: id,
    variationNumber: id === 'var-1' ? 'VO-1001' : 'VO-1002',
    title: 'Extra flashing',
    description: 'Extra flashing work',
    reason: 'Site change',
    lines: [
      {
        id: `${id}-line`,
        description: 'Extra apron flashing',
        quantity: 1,
        unit: 'ea',
        rateNZD: amount,
        kind: 'add',
        totalNZD: amount
      }
    ],
    amountNZD: amount,
    gstPercent: 15,
    gstAmountNZD: amount * 0.15,
    totalIncGstNZD: amount * 1.15,
    status: 'approved',
    version: 1,
    requestedAt: '2026-11-25T09:00:00Z',
    approvedAt,
    approvedBy: { version: 1, name: 'Client', email: 'client@example.co.nz', approvedAt }
  };
}

function makePo(overrides: Record<string, unknown> = {}) {
  return {
    id: 'po-1',
    orderNumber: 'PO-1001',
    projectId: 'p1',
    projectNumber: 'ARCH-1001',
    orderedBy: 'Owner',
    supplier: 'The Roofing Store',
    orderDate: '2026-12-01',
    requiredByDate: '2026-12-20',
    urgency: 'Standard Delivery',
    items: [
      {
        id: 'i-1',
        itemDescription: 'Coil',
        category: 'Coil',
        quantity: 10,
        unit: 'm',
        rateNZD: 100
      }
    ],
    deliverySiteAddress: '1 Test Road, Auckland',
    gstPercent: 15,
    status: 'Sent',
    ...overrides
  };
}

function makeSalesOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: 'so-1',
    orderNumber: 'SO-1001',
    projectId: 'p1',
    clientName: 'Test Client',
    siteAddress: '1 Test Road, Auckland',
    orderDate: '2026-12-10',
    lines: [],
    gstPercent: 15,
    subtotalNZD: 4000,
    gstNZD: 600,
    totalNZD: 4600,
    depositNZD: 0,
    paymentSchedule: [],
    status: 'sent',
    sentAt: '2026-12-10',
    ...overrides
  };
}

const projects: Project[] = [
  makeProject({
    id: 'p1',
    status: 'in_progress',
    jobStage: 'active_onsite',
    installStartDate: '2026-12-10',
    targetCompletionDate: '2026-12-31',
    variations: [makeVariation('var-1', '2026-12-03T10:00:00Z', 1000)],
    invoices: [
      {
        id: 'inv-1',
        invoiceNumber: 'INV-1001',
        claimStage: 'Progress claim',
        dateIssued: '2026-12-10',
        amountNZD: 12000,
        status: 'paid'
      },
      {
        id: 'inv-0',
        invoiceNumber: 'INV-1000',
        claimStage: 'Deposit',
        dateIssued: '2026-11-20',
        amountNZD: 5000,
        status: 'issued'
      }
    ],
    materialOrders: [
      makePo({
        id: 'po-1',
        orderNumber: 'PO-1001',
        status: 'Sent',
        requiredByDate: '2026-12-01'
      }),
      makePo({
        id: 'po-2',
        orderNumber: 'PO-1002',
        status: 'Dispatched / In Transit',
        requiredByDate: '2026-12-20',
        items: [
          {
            id: 'i-2',
            itemDescription: 'Flashing',
            category: 'Flashing',
            quantity: 5,
            unit: 'm',
            rateNZD: 100
          }
        ]
      }),
      makePo({
        id: 'po-3',
        orderNumber: 'PO-1003',
        status: 'Received',
        requiredByDate: '2026-11-01'
      })
    ],
    salesOrders: [
      makeSalesOrder({ id: 'so-1', orderNumber: 'SO-1001', status: 'sent' }),
      makeSalesOrder({ id: 'so-2', orderNumber: 'SO-1002', status: 'accepted' })
    ]
  }),
  makeProject({
    id: 'p2',
    projectNumber: 'ARCH-1002',
    status: 'pre_construction',
    jobStage: 'enquiry_measure',
    startDate: '2026-12-22',
    installStartDate: '2026-12-22',
    targetCompletionDate: '2026-12-31',
    variations: [makeVariation('var-2', '2026-11-02T10:00:00Z', 500)]
  }),
  makeProject({
    id: 'p3',
    projectNumber: 'ARCH-1003',
    status: 'pre_construction',
    jobStage: 'planning',
    startDate: undefined,
    installStartDate: undefined,
    targetCompletionDate: '2026-12-01'
  }),
  makeProject({
    id: 'p4',
    projectNumber: 'ARCH-1004',
    status: 'completed',
    jobStage: 'completed',
    targetCompletionDate: '2026-12-01'
  })
];

const quotes: Quote[] = [
  makeQuote({
    id: 'q1',
    projectId: 'p1',
    quoteNumber: 'QT-1001',
    status: 'accepted',
    subtotalNZD: 20000,
    costTotalNZD: 14000,
    totalNZD: 23000,
    acceptedBy: {
      name: 'Test Client',
      email: 'client@example.co.nz',
      timestamp: '2026-12-05T10:00:00Z'
    },
    signedAt: '2026-12-05'
  }),
  makeQuote({
    id: 'q2',
    projectId: 'p2',
    quoteNumber: 'QT-1002',
    status: 'accepted',
    subtotalNZD: 8000,
    costTotalNZD: 6000,
    totalNZD: 9200,
    acceptedBy: {
      name: 'Test Client',
      email: 'client@example.co.nz',
      timestamp: '2026-11-15T10:00:00Z'
    },
    signedAt: '2026-11-15'
  }),
  makeQuote({
    id: 'q3',
    projectId: 'p1',
    quoteNumber: 'QT-1003',
    status: 'viewed_by_client',
    subtotalNZD: 3000,
    costTotalNZD: 2000,
    totalNZD: 3450,
    sentAt: '2026-12-14',
    followUpDueDate: '2026-12-18'
  }),
  makeQuote({
    id: 'q4',
    projectId: 'p2',
    quoteNumber: 'QT-1004',
    status: 'sent',
    subtotalNZD: 5000,
    costTotalNZD: 3500,
    totalNZD: 5750,
    sentAt: '2026-12-05',
    followUpDueDate: '2026-12-15'
  }),
  makeQuote({
    id: 'q5',
    projectId: 'p3',
    quoteNumber: 'QT-1005',
    status: 'accepted',
    subtotalNZD: 1000,
    costTotalNZD: 950,
    totalNZD: 1150,
    acceptedBy: {
      name: 'Test Client',
      email: 'client@example.co.nz',
      timestamp: '2026-11-01T10:00:00Z'
    },
    signedAt: '2026-11-01'
  })
];

const dashboard = buildHomeDashboard({
  projects,
  quotes,
  settings,
  now: NOW,
  source: 'stored'
});

// Money at the top
assert.equal(dashboard.source, 'stored');
assert.equal(dashboard.pipeline.count, 2);
assert.equal(dashboard.pipeline.valueExGst, 9500);
const sentStage = dashboard.pipeline.stages.find((stage) => stage.key === 'sent');
const viewedStage = dashboard.pipeline.stages.find((stage) => stage.key === 'viewed');
assert.equal(sentStage?.count, 1);
assert.equal(sentStage?.valueExGst, 5500);
assert.equal(viewedStage?.count, 1);
assert.equal(viewedStage?.valueExGst, 4000);

assert.equal(dashboard.won.count, 1);
assert.equal(dashboard.won.valueExGst, 21000);
assert.equal(dashboard.won.previousCount, 2);
assert.equal(dashboard.won.previousValueExGst, 9500);
assert.equal(dashboard.won.comparison, 'Up $11,500 on last month.');

assert.equal(dashboard.invoiced.count, 1);
assert.equal(dashboard.invoiced.valueExGst, 12000);
assert.equal(dashboard.invoiced.previousValueExGst, 5000);
assert.equal(dashboard.invoiced.comparison, 'Up $7,000 on last month.');

const thisMonthReport = buildJobCostReport(
  projects,
  quotes,
  settings,
  { from: '2026-12-01', to: '2026-12-31' },
  NOW
);
const lastMonthReport = buildJobCostReport(
  projects,
  quotes,
  settings,
  { from: '2026-11-01', to: '2026-11-30' },
  NOW
);
assert.equal(dashboard.grossProfit.valueExGst, thisMonthReport.totals.forecastGpExGst);
assert.equal(dashboard.grossProfit.count, thisMonthReport.totals.jobCount);
assert.equal(
  dashboard.grossProfit.percent,
  thisMonthReport.totals.sellExGst > 0 ? thisMonthReport.totals.forecastGpPercent : null
);
assert.equal(
  dashboard.grossProfit.previousValueExGst,
  lastMonthReport.totals.forecastGpExGst
);
assert.equal(
  dashboard.grossProfit.previousPercent,
  lastMonthReport.totals.sellExGst > 0 ? lastMonthReport.totals.forecastGpPercent : null
);
assert.equal(dashboard.grossProfit.rows.length, thisMonthReport.rows.length);
assert.match(dashboard.grossProfit.comparison, /^(Up|Down|Same|No job activity)/);

// Work in hand
assert.equal(dashboard.onSiteThisWeek.count, 1);
assert.equal(dashboard.onSiteThisWeek.rows[0].projectId, 'p1');
assert.equal(dashboard.startingSoon.count, 1);
assert.equal(dashboard.startingSoon.rows[0].projectId, 'p2');
assert.equal(dashboard.overdue.count, 1);
assert.equal(dashboard.overdue.rows[0].projectId, 'p3');
assert.equal(dashboard.overdue.rows[0].days, 14);
const allCostReport = buildJobCostReport(projects, quotes, settings, undefined, NOW);
const belowMinRows = allCostReport.rows.filter((row) => row.costing.belowMinimumGp);
assert.equal(dashboard.belowMinimumGp.count, belowMinRows.length);
assert.equal(dashboard.belowMinimumGp.count, 1);
assert.equal(dashboard.belowMinimumGp.rows[0].projectId, 'p3');

// Quotes and follow-ups
assert.equal(dashboard.quotesWaiting.count, 2);
assert.equal(dashboard.quotesWaiting.valueExGst, 9500);
assert.deepEqual(
  dashboard.quotesWaiting.rows.map((row) => [row.quoteId, row.days]),
  [
    ['q4', 10],
    ['q3', 1]
  ]
);
assert.equal(dashboard.followUps.today.count, 1);
assert.equal(dashboard.followUps.today.rows[0].quoteId, 'q4');
assert.equal(dashboard.followUps.thisWeek.count, 1);
assert.equal(dashboard.followUps.thisWeek.rows[0].quoteId, 'q3');
assert.equal(dashboard.followUps.count, 2);

// Purchasing
assert.equal(dashboard.posAwaiting.count, 2);
assert.equal(dashboard.posAwaiting.valueExGst, 1500);
assert.equal(dashboard.posLate.count, 1);
assert.equal(dashboard.posLate.valueExGst, 1000);
assert.equal(dashboard.posLate.rows[0].title, 'PO-1001');
assert.equal(dashboard.posLate.rows[0].days, 14);

// Sales side
assert.equal(dashboard.salesAwaiting.count, 1);
assert.equal(dashboard.salesAwaiting.valueExGst, 4000);
assert.equal(dashboard.salesAwaiting.rows[0].days, 5);
assert.equal(dashboard.variationsApproved.count, 1);
assert.equal(dashboard.variationsApproved.valueExGst, 1000);

// GP trend: 6 months, same job cost report numbers, readable bar sizes
assert.equal(dashboard.gpTrend.months.length, 6);
assert.deepEqual(
  dashboard.gpTrend.months.map((month) => month.label),
  ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
);
assert.equal(dashboard.gpTrend.hasActivity, true);
const decTrend = dashboard.gpTrend.months[5];
const novTrend = dashboard.gpTrend.months[4];
assert.equal(decTrend.key, '2026-12');
assert.equal(decTrend.gpExGst, thisMonthReport.totals.forecastGpExGst);
assert.equal(novTrend.gpExGst, lastMonthReport.totals.forecastGpExGst);
for (const month of dashboard.gpTrend.months) {
  assert.ok(month.barPercent >= 0 && month.barPercent <= 100);
  assert.equal(month.negative, month.gpExGst < 0);
}

// Every card has a plain meaning and a next step when empty
const cards = [
  dashboard.pipeline,
  dashboard.won,
  dashboard.invoiced,
  dashboard.grossProfit,
  dashboard.onSiteThisWeek,
  dashboard.startingSoon,
  dashboard.overdue,
  dashboard.belowMinimumGp,
  dashboard.quotesWaiting,
  dashboard.followUps,
  dashboard.posAwaiting,
  dashboard.posLate,
  dashboard.salesAwaiting,
  dashboard.variationsApproved,
  dashboard.gpTrend
];
for (const card of cards) {
  assert.ok(card.meaning.length > 10, 'meaning must be a plain sentence');
  assert.ok(card.empty.length > 10, 'empty state must say what to do next');
}

// Empty dashboard: every card shows its next step and no invented numbers
const empty = buildHomeDashboard({
  projects: [],
  quotes: [],
  settings,
  now: NOW,
  source: 'demo',
  notes: ['Server note']
});
assert.equal(empty.source, 'demo');
assert.deepEqual(empty.notes, ['Server note']);
assert.equal(empty.pipeline.count, 0);
assert.equal(empty.pipeline.valueExGst, 0);
assert.equal(empty.pipeline.stages.every((stage) => stage.count === 0), true);
assert.equal(empty.won.comparison, 'No wins this month or last month.');
assert.equal(empty.invoiced.comparison, 'No invoices this month or last month.');
assert.equal(empty.grossProfit.comparison, 'No job activity this month or last month.');
assert.equal(empty.onSiteThisWeek.count, 0);
assert.equal(empty.startingSoon.count, 0);
assert.equal(empty.overdue.count, 0);
assert.equal(empty.belowMinimumGp.count, 0);
assert.equal(empty.quotesWaiting.count, 0);
assert.equal(empty.followUps.count, 0);
assert.equal(empty.posAwaiting.count, 0);
assert.equal(empty.posLate.count, 0);
assert.equal(empty.salesAwaiting.count, 0);
assert.equal(empty.variationsApproved.count, 0);
assert.equal(empty.gpTrend.hasActivity, false);
assert.equal(empty.gpTrend.months.every((month) => month.gpExGst === 0), true);

// The server can pass the quote facts count through for the fill action
const withFacts = buildHomeDashboard({
  projects: [],
  quotes: [],
  settings,
  now: NOW,
  quoteFacts: { missing: 2, fillable: 1, unfillable: 1 }
});
assert.deepEqual(withFacts.quoteFacts, { missing: 2, fillable: 1, unfillable: 1 });

// A quiet month after a busy one says so in plain words, not "up" from zero
const quiet = buildHomeDashboard({
  projects: [
    makeProject({
      id: 'p2',
      projectNumber: 'ARCH-1002',
      status: 'completed',
      jobStage: 'completed',
      startDate: '2026-11-01',
      installStartDate: '2026-11-01',
      targetCompletionDate: '2026-11-30',
      variations: [makeVariation('var-2', '2026-11-02T10:00:00Z', 500)]
    })
  ],
  quotes: [
    makeQuote({
      id: 'q2',
      projectId: 'p2',
      quoteNumber: 'QT-1002',
      status: 'accepted',
      subtotalNZD: 8000,
      costTotalNZD: 6000,
      acceptedBy: {
        name: 'Client',
        email: 'client@example.co.nz',
        timestamp: '2026-11-15T10:00:00Z'
      },
      signedAt: '2026-11-15'
    })
  ],
  settings,
  now: NOW
});
assert.equal(quiet.won.count, 0);
assert.equal(quiet.won.comparison, 'Nothing this month; last month was $8,500.');

// A loss month is marked negative with no crash in the trend scale
const lossProject = makeProject({
  id: 'p-loss',
  status: 'completed',
  jobStage: 'completed',
  startDate: '2026-12-02',
  targetCompletionDate: '2026-12-10'
});
const lossQuote = makeQuote({
  id: 'q-loss',
  projectId: 'p-loss',
  quoteNumber: 'QT-2001',
  status: 'accepted',
  subtotalNZD: 1000,
  costTotalNZD: 1500,
  acceptedBy: {
    name: 'Client',
    email: 'client@example.co.nz',
    timestamp: '2026-12-02T10:00:00Z'
  },
  signedAt: '2026-12-02'
});
const loss = buildHomeDashboard({
  projects: [lossProject],
  quotes: [lossQuote],
  settings,
  now: NOW
});
assert.equal(loss.gpTrend.hasActivity, true);
assert.equal(loss.gpTrend.months[5].negative, true);
assert.ok(loss.gpTrend.months[5].barPercent > 0);
assert.equal(loss.belowMinimumGp.count, 1);
assert.equal(loss.belowMinimumGp.rows[0].tone, 'warning');

console.log('homeDashboard tests passed');
