import assert from 'node:assert/strict';
import type { ClientQuoteRow, ProjectRow, QuoteMetaRow } from '../../types/database';
import type { Quote } from '../../types/crm';
import {
  collectStoredQuotes,
  planQuoteFactsBackfill
} from '../quoteFactsBackfill';

function metaRow(overrides: Partial<QuoteMetaRow> = {}): QuoteMetaRow {
  return {
    id: 'row-1',
    project_id: 'p1',
    quote_number: 'QT-1001',
    status: 'accepted',
    version: 1,
    total: 11500,
    drive_pdf_id: null,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    quote_id: null,
    base_quote_number: null,
    client_name: null,
    site_address: null,
    subtotal_ex_gst: null,
    cost_ex_gst: null,
    issue_date: null,
    sent_at: null,
    decided_at: null,
    follow_up_days: null,
    follow_up_due_date: null,
    next_action: null,
    last_contact_at: null,
    client_reply_count: 0,
    ...overrides
  };
}

function fullQuote(overrides: Partial<Quote> = {}): Quote {
  return {
    id: 'q1',
    projectId: 'p1',
    quoteNumber: 'QT-1001',
    baseQuoteNumber: 'QT-1001',
    version: 1,
    status: 'accepted',
    clientName: 'Aroha Brown',
    siteAddress: '12 Harbour Road, Auckland',
    subtotalNZD: 10000,
    costTotalNZD: 7000,
    totalNZD: 11500,
    issueDate: '2026-12-01',
    sentAt: '2026-12-02T10:00:00Z',
    acceptedBy: {
      name: 'Aroha Brown',
      email: 'aroha@example.com',
      timestamp: '2026-12-05T10:00:00Z'
    },
    signedAt: '2026-12-05',
    auditTrail: [],
    clientReplies: [],
    ...overrides
  } as unknown as Quote;
}

// A row with no facts and a stored full quote is fillable
const plan = planQuoteFactsBackfill([metaRow()], [fullQuote()]);
assert.equal(plan.missing, 1);
assert.equal(plan.fillable, 1);
assert.equal(plan.unfillable, 0);
assert.equal(plan.updates.length, 1);
const patch = plan.updates[0].patch;
assert.equal(patch.quote_id, 'q1');
assert.equal(patch.base_quote_number, 'QT-1001');
assert.equal(patch.subtotal_ex_gst, 10000);
assert.equal(patch.cost_ex_gst, 7000);
assert.equal(patch.decided_at, '2026-12-05T10:00:00.000Z');
assert.equal(patch.sent_at, '2026-12-02T10:00:00.000Z');

// Re-running after the patch finds nothing to fill
const patchedRow = metaRow(patch as Partial<QuoteMetaRow>);
const rerun = planQuoteFactsBackfill([patchedRow], [fullQuote()]);
assert.equal(rerun.missing, 0);
assert.equal(rerun.fillable, 0);
assert.equal(rerun.updates.length, 0);

// Existing facts are never overwritten
const existing = metaRow({
  status: 'sent',
  subtotal_ex_gst: 999,
  cost_ex_gst: 888,
  decided_at: '2026-12-04T00:00:00Z',
  sent_at: null,
  issue_date: null
});
const safePlan = planQuoteFactsBackfill([
  existing
], [fullQuote({ status: 'sent', acceptedBy: undefined, signedAt: undefined })]);
assert.equal(safePlan.fillable, 1);
assert.equal(safePlan.updates[0].patch.subtotal_ex_gst, undefined);
assert.equal(safePlan.updates[0].patch.cost_ex_gst, undefined);
assert.equal(safePlan.updates[0].patch.decided_at, undefined);
assert.equal(safePlan.updates[0].patch.quote_id, 'q1');

// A quote with cost wins over a same-number quote without cost for the row
const costChoice = planQuoteFactsBackfill(
  [metaRow({ quote_id: 'no-cost' })],
  [
    fullQuote({ id: 'no-cost', costTotalNZD: undefined }),
    fullQuote({ id: 'with-cost', costTotalNZD: 6500 })
  ]
);
assert.equal(costChoice.fillable, 1);
assert.equal(costChoice.updates[0].patch.cost_ex_gst, 6500);

// A missing row with no stored full quote is counted but cannot be filled
const unfillable = planQuoteFactsBackfill([metaRow({ id: 'row-2', quote_id: 'gone' })], []);
assert.equal(unfillable.missing, 1);
assert.equal(unfillable.fillable, 0);
assert.equal(unfillable.unfillable, 1);

// Open quotes need a send or issue date
const openMissing = planQuoteFactsBackfill(
  [metaRow({ status: 'sent', subtotal_ex_gst: 5000, sent_at: null, issue_date: null })],
  [fullQuote({ status: 'sent', acceptedBy: undefined, signedAt: undefined })]
);
assert.equal(openMissing.missing, 1);
assert.equal(openMissing.fillable, 1);
assert.equal(openMissing.updates[0].patch.sent_at, '2026-12-02T10:00:00.000Z');

// Full quotes come from project metadata and published client quote payloads
const projectRow = {
  id: 'p1',
  metadata: { quotes: [fullQuote({ id: 'embedded-1', quoteNumber: 'QT-2001' })] }
} as unknown as ProjectRow;
const clientRow = {
  quote_id: 'client-1',
  payload: {
    quote: fullQuote({ id: 'client-1', quoteNumber: 'QT-3001', costTotalNZD: 6500 })
  }
} as unknown as ClientQuoteRow;
const collected = collectStoredQuotes([projectRow], [clientRow]);
assert.equal(collected.length, 2);
assert.equal(collected.some((quote) => quote.id === 'embedded-1'), true);
assert.equal(collected.some((quote) => quote.id === 'client-1'), true);

// A quote with cost wins over one without cost for the same job and number
const noCost = fullQuote({ id: 'no-cost', costTotalNZD: undefined });
const withCost = fullQuote({ id: 'with-cost', costTotalNZD: 6500 });
const preferred = collectStoredQuotes(
  [{ id: 'p1', metadata: { quotes: [noCost] } } as unknown as ProjectRow],
  [{ quote_id: 'with-cost', payload: { quote: withCost } } as unknown as ClientQuoteRow]
);
assert.equal(preferred.length, 1);
assert.equal(preferred[0].id, 'with-cost');

// Published client quotes carry the acceptance time and replies separately
const clientAccepted = {
  quote_id: 'client-2',
  accepted_at: '2026-12-06T11:30:00Z',
  published_at: '2026-12-02T09:00:00Z',
  payload: {
    quote: fullQuote({
      id: 'client-2',
      quoteNumber: 'QT-4001',
      acceptedBy: undefined,
      signedAt: undefined,
      sentAt: undefined
    }),
    replies: [{ id: 'reply-1' }]
  }
} as unknown as ClientQuoteRow;
const acceptedFromLink = collectStoredQuotes([], [clientAccepted]);
assert.equal(acceptedFromLink[0].acceptedBy?.timestamp, '2026-12-06T11:30:00Z');
assert.equal(acceptedFromLink[0].signedAt, '2026-12-06');
assert.equal(acceptedFromLink[0].clientReplies?.length, 1);
assert.equal(acceptedFromLink[0].sentAt, '2026-12-02T09:00:00Z');

console.log('quoteFactsBackfill tests passed');
