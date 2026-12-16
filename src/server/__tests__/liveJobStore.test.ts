import assert from 'node:assert/strict';
import type { Quote } from '../../types/crm';
import type { ProjectRow } from '../../types/database';
import { buildOpenedJobUpdate } from '../liveJobStore';

const quote = {
  id: 'quote-stored-1',
  quoteNumber: 'QT-4001-v1',
  baseQuoteNumber: 'QT-4001',
  version: 1,
  title: 'Dune Road re-roof',
  clientName: 'Tama Walker',
  clientEmail: 'tama@example.com',
  clientPhone: '021 555 0199',
  siteAddress: '8 Dune Road, Omaha',
  status: 'accepted',
  isLocked: true,
  acceptedBy: {
    name: 'Tama Walker',
    email: 'tama@example.com',
    timestamp: '2026-12-16T10:00:00.000Z'
  },
  signedAt: '2026-12-16',
  spreadsheetSections: [{ id: 's1', title: 'Roof', colorTag: 'blue' }],
  spreadsheetRows: [
    {
      id: 'r1',
      sectionId: 's1',
      description: 'Super Seam tray',
      category: 'Roofing',
      quantity: 80,
      unit: 'lm',
      wastagePercent: 5,
      unitCostNZD: 20,
      markupPercent: 20,
      unitSellNZD: 24,
      totalNZD: 1920
    }
  ],
  subtotalNZD: 40000,
  totalNZD: 46000,
  costTotalNZD: 30000
} as unknown as Quote;

const row = {
  id: '11111111-1111-4111-8111-111111111111',
  project_number: 'JOB-4001',
  name: 'Dune Road re-roof',
  client_name: 'Tama Walker',
  site_address: '8 Dune Road, Omaha',
  stage: 'quote_sent',
  status: 'pre_construction',
  drive_folder_id: null,
  roof_area_m2: 180,
  metadata: {
    quotes: [{ id: 'quote-stored-1', totalNZD: 46000 }],
    variations: [],
    milestones: [],
    photos: [],
    customChecklist: [
      {
        id: 'custom-existing',
        label: 'Existing custom item',
        category: 'Custom Site Check',
        completed: false,
        status: 'pending'
      }
    ]
  },
  assigned_profile_id: null,
  assigned_crew_id: null,
  created_by: null,
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-01T00:00:00.000Z'
} as unknown as ProjectRow;

const update = buildOpenedJobUpdate(row, quote, { openedAt: '2026-12-16T10:00:00.000Z' });

// The saved project row moves to Pre-Start with client details and the accepted value.
assert.equal(update.updates.stage, 'pre_start');
assert.equal(update.updates.status, 'pre_construction');
assert.equal(update.updates.client_name, 'Tama Walker');
assert.equal(update.updates.site_address, '8 Dune Road, Omaha');
assert.equal(update.project.jobStage, 'pre_start');
assert.equal(update.project.currentAcceptedQuoteId, quote.id);
assert.equal(update.project.contractValueNZD, 46000);
assert.equal(update.project.acceptedQuoteSnapshot?.quoteId, quote.id);
assert.equal(update.project.acceptedQuoteSnapshot?.lines[0].description, 'Super Seam tray');

// The metadata keeps embedded MCP quotes and unknown data.
const meta = update.updates.metadata as Record<string, any>;
assert.equal(Array.isArray(meta.quotes), true);
assert.equal(meta.quotes[0].id, 'quote-stored-1');
assert.equal(meta.contractValueNZD, 46000);
assert.equal(meta.customChecklist.some((item: any) => item.id === 'custom-existing'), true);
assert.equal(meta.customChecklist.filter((item: any) => item.category === 'Pre-Start').length, 6);
assert.equal(meta.activityFeed[0].author, 'Apex automation');
assert.equal(meta.activityFeed[0].title, 'Job opened live from accepted quote');
assert.equal(JSON.stringify(meta).includes('unitCostNZD'), false);

// The event records how the live job opened.
assert.equal(update.event.type, 'job_opened_live');
assert.equal(update.event.details.quote_id, quote.id);
assert.equal(update.event.details.source, 'client_link');
assert.equal(update.event.details.stage, 'pre_start');

// Reapplying from the updated row is idempotent.
const nextRow: ProjectRow = {
  ...row,
  name: update.updates.name,
  client_name: update.updates.client_name,
  site_address: update.updates.site_address,
  stage: update.updates.stage,
  status: update.updates.status,
  metadata: update.updates.metadata
};
const again = buildOpenedJobUpdate(nextRow, quote, { openedAt: '2026-12-16T10:05:00.000Z' });
const againMeta = again.updates.metadata as Record<string, any>;
assert.equal(againMeta.activityFeed.length, update.project.activityFeed?.length);
assert.equal(againMeta.activityFeed.filter((item: any) => item.id === `auto-job-open-${quote.id}`).length, 1);
assert.equal(againMeta.customChecklist.length, meta.customChecklist.length);

// A job already on site stays on site when the stored acceptance is replayed.
const onSiteRow: ProjectRow = { ...row, stage: 'active_onsite', status: 'in_progress' };
const onSite = buildOpenedJobUpdate(onSiteRow, quote);
assert.equal(onSite.updates.stage, 'active_onsite');
assert.equal(onSite.updates.status, 'in_progress');

console.log('Live job store tests passed.');
