import assert from 'node:assert/strict';
import type { Project, ProjectVariation, Quote } from '../../types/crm';
import {
  ACCEPTED_JOB_START_CHECKLIST,
  buildAcceptedQuoteSnapshot,
  createProjectFromAcceptedQuote,
  extractAcceptedQuoteLines,
  hasLiveJobOpenedActivity,
  openLiveJobCardOnAcceptance
} from '../liveJobCard';
import { resolveJobContractValue } from '../jobContract';
import { acceptQuoteByClient } from '../quoteVersioning';
import { createVariationDraft, applyVariationApproval, markVariationSent } from '../variations';

const quote = {
  id: 'quote-live-1',
  projectId: 'proj-live-1',
  quoteNumber: 'QT-3001-v2',
  baseQuoteNumber: 'QT-3001',
  version: 2,
  title: 'Harbour Road re-roof',
  clientName: 'Aroha Brown',
  clientEmail: 'aroha@example.com',
  clientPhone: '021 555 0100',
  siteAddress: '12 Harbour Road, Auckland',
  status: 'accepted',
  isLocked: true,
  acceptedBy: {
    name: 'Aroha Brown',
    email: 'aroha@example.com',
    timestamp: '2026-12-16T09:15:00.000Z'
  },
  signedAt: '2026-12-16',
  issueDate: '2026-12-01',
  validUntil: '2099-12-31',
  spreadsheetSections: [
    { id: 'sec-roof', title: 'Roof', colorTag: 'blue' },
    { id: 'sec-flash', title: 'Flashings', colorTag: 'amber' }
  ],
  spreadsheetRows: [
    {
      id: 'row-1',
      sectionId: 'sec-roof',
      description: 'Super Seam tray 0.55mm',
      category: 'Roofing',
      quantity: 120,
      unit: 'lm',
      wastagePercent: 5,
      unitCostNZD: 30,
      markupPercent: 20,
      unitSellNZD: 36,
      totalNZD: 4320
    },
    {
      id: 'row-2',
      sectionId: 'sec-flash',
      description: 'Ridge cap vent flashing',
      category: 'Flashings',
      quantity: 18,
      unit: 'lm',
      wastagePercent: 0,
      unitCostNZD: 45,
      markupPercent: 20,
      unitSellNZD: 54,
      totalNZD: 972
    }
  ],
  subtotalNZD: 5292,
  totalNZD: 6085.8,
  costTotalNZD: 4000
} as unknown as Quote;

const project = {
  id: 'proj-live-1',
  projectNumber: 'JOB-3001',
  title: 'Harbour Road re-roof',
  clientName: 'Old Name',
  clientEmail: 'old@example.com',
  siteAddress: 'Old address',
  jobStage: 'quote_sent',
  status: 'pre_construction',
  contractValueNZD: 0,
  progressPercent: 14,
  customChecklist: [
    {
      id: 'custom-existing',
      label: 'Existing site note',
      category: 'Custom Site Check',
      completed: false,
      status: 'pending'
    }
  ],
  activityFeed: [
    {
      id: 'act-existing',
      entityId: 'proj-live-1',
      entityType: 'project',
      type: 'note',
      title: 'Quote sent to client',
      details: 'Sent on 1 December.',
      author: 'Staff',
      timestamp: '2026-12-01 10:00'
    }
  ],
  variations: [],
  milestones: [],
  photos: []
} as unknown as Project;

// 1. Accepted quote opens the live job card at once.
const snapshot = buildAcceptedQuoteSnapshot(quote);
assert.equal(snapshot.quoteId, quote.id);
assert.equal(snapshot.totalNZD, 6085.8);
assert.equal(snapshot.lines.length, 2);
assert.equal(snapshot.lines[0].section, 'Roof');
assert.equal(snapshot.lines[0].description, 'Super Seam tray 0.55mm');
assert.equal(snapshot.lines[0].totalNZD, 4320);
// Cost, markup and margin are never copied onto the job card snapshot.
const snapshotJson = JSON.stringify(snapshot);
assert.equal(snapshotJson.includes('unitCostNZD'), false);
assert.equal(snapshotJson.includes('markupPercent'), false);
assert.equal(snapshotJson.includes('costTotalNZD'), false);

const opened = openLiveJobCardOnAcceptance(project, quote, { source: 'client_link' });
assert.equal(opened.jobStage, 'pre_start');
assert.equal(opened.status, 'pre_construction');
assert.equal(opened.currentAcceptedQuoteId, quote.id);
assert.equal(opened.contractValueNZD, quote.totalNZD);
assert.equal(opened.clientAccountActivated, true);
assert.equal(opened.clientName, 'Aroha Brown');
assert.equal(opened.clientEmail, 'aroha@example.com');
assert.equal(opened.clientPhone, '021 555 0100');
assert.equal(opened.siteAddress, '12 Harbour Road, Auckland');
assert.equal(opened.acceptedQuoteSnapshot?.quoteId, quote.id);
assert.deepEqual(opened.acceptedQuoteSnapshot?.lines, snapshot.lines);

const openedActivity = opened.activityFeed || [];
assert.equal(openedActivity.length, 2);
assert.equal(openedActivity[0].id, `auto-job-open-${quote.id}`);
assert.equal(openedActivity[0].title, 'Job opened live from accepted quote');
assert.equal(openedActivity[0].author, 'Apex automation');
assert.match(openedActivity[0].details, /QT-3001-v2/);
assert.match(openedActivity[0].details, /secure client link/);
assert.match(openedActivity[0].details, /\$6,086/);
assert.equal(hasLiveJobOpenedActivity(opened), true);

const checklist = opened.customChecklist || [];
assert.equal(checklist.length, 1 + ACCEPTED_JOB_START_CHECKLIST.length);
assert.equal(checklist.some((item) => item.id === 'custom-existing'), true);
const startItems = checklist.filter((item) => item.category === 'Pre-Start');
assert.equal(startItems.length, ACCEPTED_JOB_START_CHECKLIST.length);
assert.equal(startItems.every((item) => item.status === 'pending' && item.completed === false), true);

// 2. Re-running acceptance does not duplicate checklist items or activity.
const openedAgain = openLiveJobCardOnAcceptance(opened, quote, { source: 'client_link' });
assert.equal(openedAgain, opened);
assert.equal((openedAgain.customChecklist || []).length, checklist.length);
assert.equal(
  (openedAgain.activityFeed || []).filter((item) => item.id === `auto-job-open-${quote.id}`).length,
  1
);

// 3. Existing start checklist progress and custom items are preserved.
const partlyDone: Project = {
  ...project,
  customChecklist: [
    {
      id: 'start-access',
      label: 'Confirm site access, scaffold and edge protection',
      category: 'Pre-Start',
      completed: true,
      status: 'pass',
      completedAt: '2026-12-16',
      inspectorName: 'Site Lead'
    },
    ...(project.customChecklist || [])
  ]
};
const openedPartlyDone = openLiveJobCardOnAcceptance(partlyDone, quote);
const accessItem = (openedPartlyDone.customChecklist || []).find((item) => item.id === 'start-access');
assert.equal(accessItem?.completed, true);
assert.equal(accessItem?.status, 'pass');
assert.equal((openedPartlyDone.customChecklist || []).length, 1 + ACCEPTED_JOB_START_CHECKLIST.length);

// 4. A job already further along in the workflow keeps its stage and status.
const onSite: Project = {
  ...project,
  jobStage: 'active_onsite',
  status: 'in_progress'
};
const openedOnSite = openLiveJobCardOnAcceptance(onSite, quote);
assert.equal(openedOnSite.jobStage, 'active_onsite');
assert.equal(openedOnSite.status, 'in_progress');
assert.equal(openedOnSite.acceptedQuoteSnapshot?.quoteId, quote.id);
const completed: Project = { ...project, jobStage: 'completed', status: 'completed' };
assert.equal(openLiveJobCardOnAcceptance(completed, quote).jobStage, 'completed');
assert.equal(openLiveJobCardOnAcceptance(completed, quote).status, 'completed');

// 5. An unaccepted quote does not open a job.
const sentQuote: Quote = { ...quote, status: 'sent', acceptedBy: undefined };
assert.equal(openLiveJobCardOnAcceptance(project, sentQuote), project);

// 6. Staff or client acceptance through quoteVersioning opens the live job card.
const sentForAccept: Quote = { ...quote, status: 'sent', acceptedBy: undefined, isLocked: false };
const accepted = acceptQuoteByClient(
  sentForAccept,
  'Aroha Brown',
  'aroha@example.com',
  'Accepted in staff session',
  project,
  { source: 'staff' }
);
assert.equal(accepted.updatedProject.jobStage, 'pre_start');
assert.equal(accepted.updatedProject.currentAcceptedQuoteId, quote.id);
assert.equal(accepted.updatedProject.acceptedQuoteSnapshot?.lines.length, 2);
assert.equal(
  (accepted.updatedProject.customChecklist || []).filter((item) => item.category === 'Pre-Start').length,
  ACCEPTED_JOB_START_CHECKLIST.length
);
assert.equal(accepted.updatedProject.activityFeed?.[0].author, 'Apex automation');

// 7. Accepted scope lines fall back to quote items when there are no spreadsheet rows.
const itemQuote = {
  ...quote,
  spreadsheetRows: [],
  spreadsheetSections: [],
  items: [
    { id: 'i1', category: 'Roofing', description: 'Tray supply and install', quantity: 1, unit: 'lot', rateNZD: 1000, totalNZD: 1000 }
  ]
} as unknown as Quote;
assert.deepEqual(extractAcceptedQuoteLines(itemQuote), [
  { description: 'Tray supply and install', quantity: 1, unit: 'lot', totalNZD: 1000 }
]);

// 8. One contract value source: accepted quote + approved variations, counted once.
const draft = createVariationDraft({
  variationNumber: 'VO-3001',
  title: 'Extra parapet flashing',
  reason: 'Client asked for extra flashing.',
  gstPercent: 15,
  lines: [{ description: 'Parapet flashing', quantity: 10, unit: 'lm', rateNZD: 100, kind: 'add' }]
});
const sentVariation = markVariationSent(draft, {
  clientToken: 'sec_variation_token_0123456789abcdef',
  clientManageToken: 'mg_variation_token_0123456789abcdef'
});
const approvedVariation: ProjectVariation = applyVariationApproval(sentVariation, {
  version: 1,
  name: 'Aroha Brown',
  email: 'aroha@example.com',
  approvedAt: '2026-12-16T11:00:00.000Z'
});
const liveProject: Project = {
  ...opened,
  variations: [approvedVariation]
};
const contract = resolveJobContractValue(liveProject, [quote], { commercial: { gstPercent: 15 } } as any);
assert.equal(contract.acceptedQuote?.id, quote.id);
assert.equal(contract.baseIncGst, 6085.8);
assert.equal(contract.baseExGst, 5292);
assert.equal(contract.approvedVariationCount, 1);
assert.equal(contract.approvedVariationsExGst, 1000);
assert.equal(contract.approvedVariationsGst, 150);
assert.equal(contract.approvedVariationsIncGst, 1150);
assert.equal(contract.contractValueExGst, 6292);
assert.equal(contract.contractValueIncGst, 7235.8);
// The stored base contract value is not mutated by the variation, so the
// variation cannot be added twice.
assert.equal(liveProject.contractValueNZD, quote.totalNZD);

const withDraftOnly = resolveJobContractValue(
  { ...opened, variations: [draft] },
  [quote],
  { commercial: { gstPercent: 15 } } as any
);
assert.equal(withDraftOnly.approvedVariationCount, 0);
assert.equal(withDraftOnly.contractValueIncGst, 6085.8);

const withSentOnly = resolveJobContractValue(
  { ...opened, variations: [sentVariation] },
  [quote],
  { commercial: { gstPercent: 15 } } as any
);
assert.equal(withSentOnly.contractValueIncGst, 6085.8);

// 8b. An accepted quote with no saved project creates the live job card too.
const created = createProjectFromAcceptedQuote(quote, {
  openedAt: '2026-12-16T09:15:00.000Z',
  source: 'staff'
});
assert.equal(created.id, 'proj-live-1');
assert.equal(created.jobStage, 'pre_start');
assert.equal(created.clientName, 'Aroha Brown');
assert.equal(created.siteAddress, '12 Harbour Road, Auckland');
assert.equal(created.contractValueNZD, quote.totalNZD);
assert.equal(created.acceptedQuoteSnapshot?.lines.length, 2);
assert.equal((created.customChecklist || []).length, ACCEPTED_JOB_START_CHECKLIST.length);
assert.equal(created.activityFeed?.[0].author, 'Apex automation');
assert.equal(created.activityFeed?.[0].details.includes('secure client link'), false);
assert.throws(
  () => createProjectFromAcceptedQuote(sentQuote),
  /Only an accepted quote/
);

// 9. No accepted quote still reads the saved base contract once.
const noAccepted = resolveJobContractValue(
  { ...project, contractValueNZD: 10000, variations: [approvedVariation] } as Project,
  [],
  { commercial: { gstPercent: 15 } } as any
);
assert.equal(noAccepted.baseIncGst, 10000);
assert.equal(noAccepted.contractValueIncGst, 11150);

console.log('Live job card and contract value tests passed.');
