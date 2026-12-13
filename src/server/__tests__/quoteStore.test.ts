import assert from 'node:assert/strict';
import { existsSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Quote } from '../../types/crm';
import {
  ClientQuoteError,
  acceptClientQuote,
  getClientQuote,
  publishClientQuote
} from '../quoteStore';

const storePath = join(tmpdir(), `archtech-client-quotes-${process.pid}.json`);
process.env.CLIENT_QUOTE_STORE = storePath;

const quote: Quote = {
  id: 'q-share-1',
  quoteNumber: 'QT-2040-v1',
  version: 1,
  status: 'sent',
  clientToken: 'sec_qshare1_v1_0123456789abcdef',
  issueDate: '2026-12-01',
  validUntil: '2026-12-31',
  clientName: 'Aroha Brown',
  clientEmail: 'aroha@example.com',
  clientPhone: '021 555 0100',
  architect: 'Test Architect',
  siteAddress: '12 Harbour Road, Auckland',
  region: 'Auckland',
  windZone: 'High',
  exposureZone: 'Zone C (Medium)',
  accessDifficulty: 'Single Storey Easy',
  profile: 'Archtech Super Seam 38mm',
  material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
  colorName: 'FlaxPod',
  roofAreaM2: 180,
  markupPercent: 18,
  scopeZones: [],
  flashings: [],
  hardwareItems: [],
  freightItems: [],
  labourItems: [],
  upgrades: [],
  subtotalNZD: 30000,
  gstNZD: 4500,
  totalNZD: 34500,
  auditTrail: []
} as unknown as Quote;

const published = publishClientQuote(quote, {
  id: 'proj-share-1',
  projectNumber: 'JOB-2040',
  title: 'Harbour Road re-roof',
  clientName: quote.clientName,
  clientEmail: quote.clientEmail,
  siteAddress: quote.siteAddress,
  profile: quote.profile,
  material: quote.material,
  colorName: quote.colorName,
  windZone: quote.windZone,
  exposureZone: quote.exposureZone,
  roofAreaM2: quote.roofAreaM2,
  ps3Status: 'pending',
  timeEntries: [{ id: 'private-time-entry' }],
  activityFeed: [{ id: 'private-activity' }]
} as unknown as Parameters<typeof publishClientQuote>[1]);

assert.equal(published.quote.quoteNumber, 'QT-2040-v1');
assert.equal(
  (published.project as unknown as { timeEntries?: unknown }).timeEntries,
  undefined,
  'Internal time entries must not be stored on the public quote'
);
assert.equal(
  (published.project as unknown as { activityFeed?: unknown }).activityFeed,
  undefined,
  'Internal activity feed must not be stored on the public quote'
);

assert.equal(getClientQuote(quote.id, 'wrong-token'), null, 'Wrong token must not return a quote');
assert.equal(
  getClientQuote(quote.id, quote.clientToken!)?.quote.id,
  quote.id,
  'The matching id and token must return the quote'
);

const accepted = acceptClientQuote({
  quoteId: quote.id,
  token: quote.clientToken!,
  clientName: 'Aroha Brown',
  clientEmail: 'aroha@example.com',
  notes: 'Accepted on phone',
  ipAddress: '203.0.113.24'
});

assert.equal(accepted.quote.status, 'accepted', 'Accepted quote must be locked');
assert.equal(accepted.quote.isLocked, true);
assert.equal(
  accepted.quote.acceptedBy?.ipAddress,
  '203.0.113.24',
  'Acceptance must record the real request IP'
);
assert.equal(
  getClientQuote(quote.id, quote.clientToken!)?.quote.status,
  'accepted',
  'Accepted status must persist on the server'
);

assert.throws(
  () =>
    publishClientQuote(
      { ...quote, clientToken: 'sec_qshare1_v1_ffffffffffffffff' },
      undefined
    ),
  (error: unknown) => error instanceof ClientQuoteError && error.code === 'conflict',
  'A second token must not hijack an existing quote id'
);

assert.throws(
  () => acceptClientQuote({ quoteId: quote.id, token: 'wrong-token', clientName: 'A', clientEmail: 'a@b.c' }),
  (error: unknown) => error instanceof ClientQuoteError && error.code === 'not_found',
  'Acceptance with a wrong token must fail'
);

if (existsSync(storePath)) unlinkSync(storePath);
console.log('✓ Client quote store and token checks passed');
