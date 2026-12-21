import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { INITIAL_PROJECTS, INITIAL_QUOTES } from '../../data/initialData';
import type { Project, Quote } from '../../types/crm';
import {
  createVariationDraft,
  generateVariationManageToken,
  generateVariationToken,
  markVariationSent
} from '../../utils/variations';

const ENV_KEYS = [
  'VERCEL',
  'NODE_ENV',
  'APP_ENV',
  'NETLIFY',
  'RENDER',
  'SUPABASE_URL',
  'VITE_SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'VITE_SUPABASE_ANON_KEY',
  'GEMINI_API_KEY',
  'CLIENT_QUOTE_STORE',
  'CLIENT_VARIATION_STORE',
  'NUMBER_STORE',
  'LINZ_BASEMAPS_API_KEY',
  'LINZ_DATA_API_KEY',
  'VITE_GOOGLE_MAPS_API_KEY',
  'GOOGLE_MAPS_API_KEY'
];
const savedEnv: Record<string, string | undefined> = {};
for (const key of ENV_KEYS) {
  savedEnv[key] = process.env[key];
  delete process.env[key];
}

const tempDir = mkdtempSync(join(tmpdir(), 'apex-api-routes-'));
process.env.CLIENT_QUOTE_STORE = join(tempDir, 'client-quotes.json');
process.env.CLIENT_VARIATION_STORE = join(tempDir, 'client-variations.json');
process.env.NUMBER_STORE = join(tempDir, 'numbers.json');

const { default: app } = await import('../../../server/apiApp');
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

async function call(
  path: string,
  init?: RequestInit
): Promise<{ status: number; body: any }> {
  const response = await fetch(`${baseUrl}${path}`, init);
  const text = await response.text();
  let body: any = text;
  try {
    body = JSON.parse(text);
  } catch {
    // Keep non-JSON responses as text.
  }
  return { status: response.status, body };
}

function post(path: string, body: unknown, headers?: Record<string, string>) {
  return call(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(headers || {}) },
    body: JSON.stringify(body)
  });
}

const manageToken = 'mg_qshare_route_v1_0123456789abcdef0123456789abcdef';
const quote: Quote = {
  id: 'q-route-1',
  quoteNumber: 'QT-2040-v1',
  version: 1,
  status: 'sent',
  clientToken: 'sec_qshare_route_v1_0123456789abcdef',
  clientManageToken: manageToken,
  issueDate: '2026-12-01',
  validUntil: '2099-12-31',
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
  material: 'Kiwicolour Vitor+ PVDF',
  colorName: 'FlaxPod',
  roofAreaM2: 180,
  markupPercent: 18,
  marginPercent: 15,
  markupAmountNZD: 4500,
  costTotalNZD: 25500,
  materialCostNZD: 12000,
  materialTotalNZD: 18000,
  flashingsCostNZD: 3000,
  flashingsTotalNZD: 5000,
  hardwareCostNZD: 1000,
  hardwareTotalNZD: 1500,
  freightCostNZD: 500,
  freightTotalNZD: 800,
  labourCostNZD: 9000,
  labourTotalNZD: 12000,
  spreadsheetRows: [
    {
      id: 'row-1',
      sectionId: 'roof',
      description: 'Super Seam tray',
      category: 'Roof envelope',
      quantity: 100,
      unit: 'lm',
      wastagePercent: 5,
      unitCostNZD: 25,
      markupPercent: 20,
      unitSellNZD: 30,
      totalNZD: 3000
    }
  ],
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

const project = {
  id: 'proj-route-1',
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
} as unknown as Project;

const numberSettings = {
  quote: { prefix: 'QT-', next: 1000 },
  job: { prefix: 'ARCH-', next: 1000 },
  po: { prefix: 'PO-', next: 1000 },
  so: { prefix: 'SO-', next: 1000 },
  invoice: { prefix: 'INV-', next: 1000 },
  variation: { prefix: 'VO-', next: 1000 }
};

try {
  // 1. In the Vercel runtime, staff routes must refuse access, not fall back to local admin.
  process.env.VERCEL = '1';

  assert.equal((await post('/api/client-quotes', { quote })).status, 401);
  assert.equal((await post('/api/numbers/allocate', { type: 'quote' })).status, 401);
  assert.equal((await call('/api/client-quotes/sync?ids=q-route-1')).status, 401);
  assert.equal((await post('/api/client-variations', {})).status, 401);
  assert.equal((await call('/api/dashboard/quote-facts/backfill')).status, 503);
  assert.equal((await post('/api/dashboard/quote-facts/backfill', {})).status, 503);

  // 2. Routes that do not need Supabase still work in the same app.
  const status = await call('/api/linz/status');
  assert.equal(status.status, 200);
  assert.equal(status.body.hasDataKey, false);

  const letter = await post('/api/ai/proposal-cover-letter', { quote: { siteAddress: '1 Test Road' } });
  assert.equal(letter.status, 200);
  assert.equal(letter.body.fallback, true);
  assert.equal(typeof letter.body.letter, 'string');

  const demoDashboard = await post('/api/dashboard/home', {});
  assert.equal(demoDashboard.status, 200);
  assert.equal(demoDashboard.body.source, 'demo');

  const deviceDashboard = await post('/api/dashboard/home', {
    device: {
      projects: INITIAL_PROJECTS.slice(0, 2),
      quotes: INITIAL_QUOTES.slice(0, 2)
    }
  });
  assert.equal(deviceDashboard.status, 200);
  assert.equal(deviceDashboard.body.source, 'device');
  assert.ok(deviceDashboard.body.dashboard);

  // 3. Local staff mode lets the tests publish through the real staff routes.
  delete process.env.VERCEL;
  delete process.env.NODE_ENV;

  const published = await post('/api/client-quotes', { quote, project });
  assert.equal(published.status, 201);
  assert.equal(published.body.ok, true);
  assert.equal(published.body.quote.id, quote.id);
  assert.equal(published.body.quote.clientToken, undefined);
  assert.equal(published.body.quote.clientManageToken, undefined);

  // 4. Public quote view, reply, accept and staff sync use the same routes and stores.
  process.env.VERCEL = '1';
  assert.equal(
    (await call(`/api/client-quotes/${quote.id}?token=wrong-token`)).status,
    404
  );

  const loaded = await call(`/api/client-quotes/${quote.id}?token=${quote.clientToken}`);
  assert.equal(loaded.status, 200);
  assert.equal(loaded.body.quote.id, quote.id);
  assert.equal(loaded.body.quote.costTotalNZD, undefined);

  const reply = await post(`/api/client-quotes/${quote.id}/replies`, {
    token: quote.clientToken,
    kind: 'question',
    message: 'Is the ridge flashing included?',
    replyId: 'route-reply-1',
    authorName: 'Aroha Brown'
  });
  assert.equal(reply.status, 201);
  assert.equal(reply.body.replies.length, 1);
  assert.equal(reply.body.replies[0].message, 'Is the ridge flashing included?');

  const badAccept = await post(`/api/client-quotes/${quote.id}/accept`, {
    token: quote.clientToken,
    clientName: '',
    clientEmail: ''
  });
  assert.equal(badAccept.status, 400);

  const accepted = await post(`/api/client-quotes/${quote.id}/accept`, {
    token: quote.clientToken,
    clientName: 'Aroha Brown',
    clientEmail: 'aroha@example.com',
    notes: 'Accepted on phone'
  });
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.quote.status, 'accepted');
  assert.equal(accepted.body.quote.isLocked, true);
  assert.equal(accepted.body.quote.acceptedBy.name, 'Aroha Brown');
  assert.equal(accepted.body.replies.length, 1);

  const replyAfterAccept = await post(`/api/client-quotes/${quote.id}/replies`, {
    token: quote.clientToken,
    kind: 'question',
    message: 'One more thing.'
  });
  assert.equal(replyAfterAccept.status, 409);

  delete process.env.VERCEL;
  const quoteSync = await call(`/api/client-quotes/sync?ids=${quote.id}`);
  assert.equal(quoteSync.status, 200);
  assert.equal(quoteSync.body.quotes[0].id, quote.id);
  assert.equal(quoteSync.body.quotes[0].status, 'accepted');

  // 5. Variation links publish, load, approve, decline and sync through the real routes.
  const draft = createVariationDraft({
    variationNumber: 'VO-1000',
    title: 'Extra parapet flashing',
    description: 'Add 12 lm parapet flashing.',
    reason: 'Client changed the parapet detail.',
    gstPercent: 15,
    lines: [
      { description: 'Parapet flashing', quantity: 12, unit: 'lm', rateNZD: 100, kind: 'add' }
    ]
  });
  const sent = markVariationSent(draft, {
    clientToken: generateVariationToken(draft.id, 1),
    clientManageToken: generateVariationManageToken(draft.id, 1)
  });
  const variationProject = {
    id: 'proj-route-1',
    clientName: quote.clientName,
    siteAddress: quote.siteAddress,
    title: 'Harbour Road re-roof'
  } as Project;

  const publishedVariation = await post('/api/client-variations', {
    variation: sent,
    project: variationProject
  });
  assert.equal(publishedVariation.status, 201);
  assert.equal(publishedVariation.body.variation.status, 'sent');

  process.env.VERCEL = '1';
  assert.equal((await call(`/api/client-variations/${sent.id}?token=wrong-token`)).status, 404);
  const loadedVariation = await call(
    `/api/client-variations/${sent.id}?token=${sent.clientToken}`
  );
  assert.equal(loadedVariation.status, 200);
  assert.equal(loadedVariation.body.variation.label, 'VO-1000');

  const badApprove = await post(`/api/client-variations/${sent.id}/approve`, {
    token: sent.clientToken,
    clientName: 'Aroha Brown',
    clientEmail: 'aroha@example.com',
    termsAgreed: false
  });
  assert.equal(badApprove.status, 400);

  const approvedVariation = await post(`/api/client-variations/${sent.id}/approve`, {
    token: sent.clientToken,
    clientName: 'Aroha Brown',
    clientEmail: 'aroha@example.com',
    termsAgreed: true,
    note: 'Approved on site'
  });
  assert.equal(approvedVariation.status, 200);
  assert.equal(approvedVariation.body.variation.status, 'approved');
  assert.equal(approvedVariation.body.variation.approvedBy.name, 'Aroha Brown');

  delete process.env.VERCEL;
  const declineDraft = createVariationDraft({
    variationNumber: 'VO-1001',
    title: 'Optional skylight',
    reason: 'Client asked for a price.',
    gstPercent: 15,
    lines: [{ description: 'Skylight', quantity: 1, unit: 'ea', rateNZD: 900, kind: 'add' }]
  });
  const declineSent = markVariationSent(declineDraft, {
    clientToken: generateVariationToken(declineDraft.id, 1),
    clientManageToken: generateVariationManageToken(declineDraft.id, 1)
  });
  const publishedDecline = await post('/api/client-variations', {
    variation: declineSent,
    project: variationProject
  });
  assert.equal(publishedDecline.status, 201);

  process.env.VERCEL = '1';
  const declinedVariation = await post(`/api/client-variations/${declineSent.id}/decline`, {
    token: declineSent.clientToken,
    clientName: 'Aroha Brown',
    clientEmail: 'aroha@example.com',
    reason: 'Not needed now.'
  });
  assert.equal(declinedVariation.status, 200);
  assert.equal(declinedVariation.body.variation.status, 'declined');

  delete process.env.VERCEL;
  const variationSync = await call(
    `/api/client-variations/sync?ids=${sent.id},${declineSent.id}`
  );
  assert.equal(variationSync.status, 200);
  assert.deepEqual(
    variationSync.body.variations.map((row: { status: string }) => row.status),
    ['approved', 'declined']
  );

  // 6. Numbering preview, allocate and void keep their request and response shapes.
  const preview = await post('/api/numbers/preview', { settings: numberSettings, existing: {} });
  assert.equal(preview.status, 200);
  assert.equal(preview.body.ok, true);
  assert.equal(preview.body.previews.find((row: { type: string }) => row.type === 'quote').number, 'QT-1000');

  const allocation = await post('/api/numbers/allocate', {
    type: 'quote',
    settings: numberSettings,
    existing: {}
  });
  assert.equal(allocation.status, 201);
  assert.equal(allocation.body.ok, true);
  assert.equal(allocation.body.allocation.number, 'QT-1000');

  const voided = await post(`/api/numbers/${allocation.body.allocation.id}/void`, {
    reason: 'Save failed in test.'
  });
  assert.equal(voided.status, 200);
  assert.equal(voided.body.ok, true);
  assert.equal(voided.body.allocation.status, 'void');

  console.log('apiRoutes tests passed');
} finally {
  server.close();
  rmSync(tempDir, { recursive: true, force: true });
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
}
