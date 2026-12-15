import assert from 'node:assert/strict';
import { buildQuoteMetaFacts, quoteFactsToRow } from '../../lib/quoteFacts';
import type { ProjectRow, QuoteMetaRow } from '../../types/database';
import type { Project, Quote } from '../../types/crm';
import {
  applyStoredVariationDecisions,
  mapProjectRowForDashboard,
  mergeDashboardQuotes,
  quotesFromMetaRows,
  settingsFromCompanyRow
} from '../homeDashboardStore';

function metaRow(overrides: Partial<QuoteMetaRow> = {}): QuoteMetaRow {
  return {
    id: 'row-1',
    project_id: 'p1',
    quote_number: 'QT-1001',
    status: 'sent',
    version: 1,
    total: 11500,
    drive_pdf_id: null,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    quote_id: 'q1',
    base_quote_number: 'QT-1001',
    client_name: 'Aroha Brown',
    site_address: '12 Harbour Road, Auckland',
    subtotal_ex_gst: 10000,
    cost_ex_gst: 7000,
    issue_date: '2026-12-01',
    sent_at: '2026-12-05T10:00:00Z',
    decided_at: null,
    follow_up_days: 3,
    follow_up_due_date: '2026-12-08',
    next_action: 'Phone call',
    last_contact_at: null,
    client_reply_count: 0,
    ...overrides
  };
}

// Meta rows with facts map into quote records for the dashboard builder
const mapped = quotesFromMetaRows([
  metaRow(),
  metaRow({
    id: 'row-2',
    quote_id: 'q2',
    quote_number: 'QT-1002',
    status: 'accepted',
    subtotal_ex_gst: 20000,
    cost_ex_gst: 14000,
    decided_at: '2026-12-05T10:00:00Z',
    client_reply_count: 2
  }),
  metaRow({ id: 'row-3', quote_id: 'q3', quote_number: 'QT-1003', status: 'draft' })
]);
assert.equal(mapped.quotes.length, 2);
assert.equal(mapped.missingOpenFacts, 0);
assert.equal(mapped.missingAcceptedFacts, 0);
const openQuote = mapped.quotes.find((quote) => quote.id === 'q1');
assert.equal(openQuote?.status, 'sent');
assert.equal(openQuote?.subtotalNZD, 10000);
assert.equal(openQuote?.followUpDueDate, '2026-12-08');
assert.equal(openQuote?.sentAt, '2026-12-05T10:00:00Z');
const acceptedQuote = mapped.quotes.find((quote) => quote.id === 'q2');
assert.equal(acceptedQuote?.status, 'accepted');
assert.equal(acceptedQuote?.subtotalNZD, 20000);
assert.equal(acceptedQuote?.costTotalNZD, 14000);
assert.equal(acceptedQuote?.acceptedBy?.timestamp, '2026-12-05T10:00:00Z');
assert.equal(acceptedQuote?.signedAt, '2026-12-05');
assert.equal(acceptedQuote?.clientReplies?.length, 2);

// Old rows without facts are counted and noted, never guessed
const missing = quotesFromMetaRows([
  metaRow({ id: 'old-open', quote_id: null, subtotal_ex_gst: null }),
  metaRow({
    id: 'old-accepted',
    quote_id: 'qa',
    quote_number: 'QT-9001',
    status: 'accepted',
    subtotal_ex_gst: 5000,
    cost_ex_gst: null
  })
]);
assert.equal(missing.quotes.length, 0);
assert.equal(missing.missingOpenFacts, 1);
assert.equal(missing.missingAcceptedFacts, 1);

// Full embedded MCP quotes win over the quote facts projection for the same number
const embedded = {
  id: 'q1',
  projectId: 'p1',
  quoteNumber: 'QT-1001',
  status: 'sent',
  subtotalNZD: 10000,
  costTotalNZD: 7000
} as unknown as Quote;
const merged = mergeDashboardQuotes(
  [embedded],
  [mapped.quotes[0], acceptedQuote as Quote]
);
assert.equal(merged.length, 2);
assert.equal(merged.find((quote) => quote.id === 'q1')?.subtotalNZD, 10000);
assert.equal(merged.some((quote) => quote.id === 'q2'), true);

// Project row mapping keeps embedded quotes out of project metadata
const projectRow = {
  id: 'p1',
  project_number: 'ARCH-1001',
  name: 'Harbour re-roof',
  client_name: 'Aroha Brown',
  site_address: '12 Harbour Road, Auckland',
  stage: 'active_onsite',
  status: 'in_progress',
  roof_area_m2: 220,
  drive_folder_id: null,
  assigned_profile_id: 'profile-1',
  assigned_crew_id: 'crew-1',
  created_by: null,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  metadata: {
    currentAcceptedQuoteId: 'q2',
    variations: [{ id: 'v1', status: 'sent' }],
    materialOrders: [{ id: 'po1', status: 'Sent' }],
    quotes: [embedded]
  }
} as unknown as ProjectRow;
const mappedProject = mapProjectRowForDashboard(projectRow);
assert.equal(mappedProject.project.id, 'p1');
assert.equal(mappedProject.project.jobStage, 'active_onsite');
assert.equal(mappedProject.project.roofAreaM2, 220);
assert.equal(mappedProject.project.currentAcceptedQuoteId, 'q2');
assert.equal(mappedProject.project.assignedProfileId, 'profile-1');
assert.equal(mappedProject.project.assignedCrewId, 'crew-1');
assert.equal((mappedProject.project as unknown as { quotes?: unknown }).quotes, undefined);
assert.equal(mappedProject.embeddedQuotes.length, 1);
assert.equal(mappedProject.embeddedQuotes[0].id, 'q1');

// Client variation decisions from client_variations overlay onto the job
const projectWithVariation = {
  id: 'p1',
  variations: [
    {
      id: 'v1',
      groupId: 'v1',
      variationNumber: 'VO-1001',
      title: 'Extra flashing',
      status: 'sent',
      version: 1,
      lines: [],
      amountNZD: 1000
    }
  ]
} as unknown as Project;
const applied = applyStoredVariationDecisions([projectWithVariation], [
  {
    variation_id: 'v1',
    status: 'approved',
    payload: {
      variation: {
        id: 'v1',
        status: 'approved',
        approvedAt: '2026-12-03T10:00:00Z',
        approvedBy: {
          version: 1,
          name: 'Aroha Brown',
          email: 'aroha@example.com',
          approvedAt: '2026-12-03T10:00:00Z'
        }
      }
    }
  }
]);
assert.equal(applied[0].variations?.[0].status, 'approved');
assert.equal(applied[0].variations?.[0].approvedAt, '2026-12-03T10:00:00Z');
// An unrelated project is returned unchanged
assert.equal(applyStoredVariationDecisions([projectWithVariation], [])[0], projectWithVariation);
// Draft variation payloads are ignored
const untouched = applyStoredVariationDecisions([projectWithVariation], [
  { variation_id: 'v1', payload: { variation: { id: 'v1', status: 'draft' } } }
]);
assert.equal(untouched[0], projectWithVariation);

// Company settings: GST and tool settings survive the server read
const mappedSettings = settingsFromCompanyRow({
  settings: {
    commercial: { gstPercent: 15 },
    toolSettings: { quoting: { minimumGpPercent: 20 } }
  }
});
assert.equal(mappedSettings?.commercial?.gstPercent, 15);
assert.deepEqual(mappedSettings?.toolSettings, { quoting: { minimumGpPercent: 20 } });
assert.equal(settingsFromCompanyRow(null), undefined);

// Quote facts projection written by staff saves and client quote updates
const quote = {
  id: 'q1',
  projectId: 'p1',
  quoteNumber: 'QT-1001-v2',
  baseQuoteNumber: 'QT-1001',
  status: 'accepted',
  clientName: 'Aroha Brown',
  siteAddress: '12 Harbour Road, Auckland',
  subtotalNZD: 10000,
  costTotalNZD: 7000,
  totalNZD: 11500,
  issueDate: '2026-12-01',
  sentAt: '2026-12-05T10:00:00Z',
  acceptedBy: {
    name: 'Aroha Brown',
    email: 'aroha@example.com',
    timestamp: '2026-12-06T11:30:00Z'
  },
  signedAt: '2026-12-06',
  auditTrail: [],
  clientReplies: [{ id: 'reply-1' }, { id: 'reply-2' }]
} as unknown as Quote;
const facts = buildQuoteMetaFacts(quote);
assert.equal(facts.quoteId, 'q1');
assert.equal(facts.baseQuoteNumber, 'QT-1001');
assert.equal(facts.subtotalExGst, 10000);
assert.equal(facts.costExGst, 7000);
assert.equal(facts.decidedAt, '2026-12-06T11:30:00.000Z');
assert.equal(facts.clientReplyCount, 2);
assert.equal(facts.followUpDueDate, undefined);
const factsRow = quoteFactsToRow(facts);
assert.equal(factsRow.quote_id, 'q1');
assert.equal(factsRow.subtotal_ex_gst, 10000);
assert.equal(factsRow.cost_ex_gst, 7000);
assert.equal(factsRow.decided_at, '2026-12-06T11:30:00.000Z');
assert.equal(factsRow.client_reply_count, 2);
assert.equal(factsRow.follow_up_due_date, null);
// Client override (accepted through the client link) wins for the decision date
const acceptedThroughLink = buildQuoteMetaFacts(quote, {
  clientReplyCount: 3,
  decidedAt: '2026-12-07T08:00:00Z'
});
assert.equal(acceptedThroughLink.decidedAt, '2026-12-07T08:00:00.000Z');
assert.equal(acceptedThroughLink.clientReplyCount, 3);
// A missing cost stays undefined (stored as null), never zero
const sentWithoutCost = buildQuoteMetaFacts({
  ...quote,
  status: 'sent',
  costTotalNZD: undefined,
  acceptedBy: undefined,
  signedAt: undefined
} as unknown as Quote);
assert.equal(sentWithoutCost.costExGst, undefined);
assert.equal(quoteFactsToRow(sentWithoutCost).cost_ex_gst, null);

console.log('homeDashboardStore tests passed');
