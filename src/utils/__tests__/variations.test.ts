import assert from 'node:assert/strict';
import type { Project } from '../../types/crm';
import {
  approvedVariationSummary,
  applyVariationApproval,
  applyVariationDecline,
  createVariationDraft,
  createVariationVersion,
  generateVariationManageToken,
  generateVariationToken,
  markVariationSent,
  normalizeVariationStatus,
  resolveVariationGstPercent,
  variationLabel,
  variationLineSignedTotal,
  variationTotals
} from '../variations';
import { buildClientVariation, variationContentFingerprint } from '../variationPayload';

// 1. Draft lines hold added and removed work, its own total and GST.
const draft = createVariationDraft({
  variationNumber: 'VO-1000',
  title: 'Extra parapet flashing',
  description: 'Add 12 lm parapet flashing and remove one ridge vent.',
  reason: 'Client changed the parapet detail after the quote was accepted.',
  gstPercent: 15,
  lines: [
    { description: 'Parapet flashing', quantity: 12, unit: 'lm', rateNZD: 100, kind: 'add' },
    { description: 'Ridge vent', quantity: 1, unit: 'ea', rateNZD: 250, kind: 'remove' }
  ]
});
assert.equal(draft.status, 'draft');
assert.equal(draft.version, 1);
assert.equal(draft.variationNumber, 'VO-1000');
assert.equal(draft.lines?.length, 2);
assert.equal(variationLineSignedTotal(draft.lines![1]), -250);
const draftTotals = variationTotals(draft);
assert.equal(draftTotals.subtotalExGst, 950);
assert.equal(draftTotals.gstPercent, 15);
assert.equal(draftTotals.gstNZD, 142.5);
assert.equal(draftTotals.totalIncGstNZD, 1092.5);
assert.equal(draft.amountNZD, 950);
assert.equal(draft.gstAmountNZD, 142.5);
assert.equal(draft.totalIncGstNZD, 1092.5);

// 2. A draft is not live work. A sent variation is still not approved.
const draftProject: Project = { variations: [draft] } as Project;
assert.equal(approvedVariationSummary(draftProject).totals.subtotalExGst, 0);
const sent = markVariationSent(draft, {
  clientToken: generateVariationToken(draft.id, 1),
  clientManageToken: generateVariationManageToken(draft.id, 1)
});
assert.equal(normalizeVariationStatus(sent.status), 'sent');
assert.equal(normalizeVariationStatus('pending_client'), 'draft');
assert.equal(approvedVariationSummary({ variations: [sent] } as Project).totals.totalIncGstNZD, 0);

// 3. Client approval records who, when and from where, tied to the exact version.
const approved = applyVariationApproval(sent, {
  version: 1,
  name: 'Aroha Brown',
  email: 'aroha@example.com',
  approvedAt: '2026-12-15T09:00:00.000Z',
  ipAddress: '203.0.113.8',
  userAgent: 'Phone browser'
});
assert.equal(approved.status, 'approved');
assert.equal(approved.approvedBy?.name, 'Aroha Brown');
assert.equal(approved.approvedBy?.ipAddress, '203.0.113.8');
assert.equal(approved.approvedBy?.version, 1);
const approvedProject: Project = { variations: [approved] } as Project;
assert.equal(approvedVariationSummary(approvedProject).totals.subtotalExGst, 950);
assert.equal(approvedVariationSummary(approvedProject).totals.totalIncGstNZD, 1092.5);

// 4. A later edit makes a new version. The old edition and its signed record stay untouched.
const v2 = createVariationVersion(approved, {
  title: 'Extra parapet flashing and ridge vent removal',
  description: 'Final scope after the site check.',
  reason: 'Client changed the parapet detail after the quote was accepted.',
  gstPercent: 15,
  lines: [
    { description: 'Parapet flashing', quantity: 12, unit: 'lm', rateNZD: 110, kind: 'add' },
    { description: 'Ridge vent', quantity: 1, unit: 'ea', rateNZD: 250, kind: 'remove' }
  ]
}, '2026-12-16T09:00:00.000Z');
assert.equal(v2.version, 2);
assert.equal(v2.variationNumber, 'VO-1000');
assert.equal(variationLabel(v2), 'VO-1000-v2');
assert.equal(v2.groupId, approved.groupId);
assert.equal(v2.supersedesId, approved.id);
assert.equal(v2.status, 'draft');
assert.equal(v2.approvedBy, undefined);
assert.equal(approved.status, 'approved', 'Old signed edition must not change');
assert.equal(approved.approvedBy?.name, 'Aroha Brown');
assert.equal(v2.clientManageToken, approved.clientManageToken);

// While v2 is a draft, v1 stays the live approved value.
const projectWithNewDraft: Project = { variations: [approved, v2] } as Project;
assert.equal(approvedVariationSummary(projectWithNewDraft).totals.subtotalExGst, 950);
assert.equal(approvedVariationSummary(projectWithNewDraft).records.length, 1);

// Approving v2 replaces v1 in the job value. Both signed records remain.
const v2Approved = applyVariationApproval(
  markVariationSent(v2, {
    clientToken: generateVariationToken(v2.id, 2),
    clientManageToken: v2.clientManageToken
  }),
  {
    version: 2,
    name: 'Aroha Brown',
    email: 'aroha@example.com',
    approvedAt: '2026-12-17T09:00:00.000Z',
    ipAddress: '203.0.113.8'
  }
);
const projectWithBothApproved: Project = { variations: [approved, v2Approved] } as Project;
const summary = approvedVariationSummary(projectWithBothApproved);
assert.equal(summary.records.length, 1);
assert.equal(summary.records[0].version, 2);
assert.equal(summary.totals.subtotalExGst, 1070);
assert.equal(summary.totals.gstNZD, 160.5);
assert.equal(summary.totals.totalIncGstNZD, 1230.5);
assert.equal(approvedVariationSummary({ variations: [v2] } as Project).totals.subtotalExGst, 0);

// 5. A decline is recorded and does not add to the job value.
const declined = applyVariationDecline(sent, {
  name: 'Aroha Brown',
  email: 'aroha@example.com',
  reason: 'Use the original detail.',
  ipAddress: '203.0.113.8',
  declinedAt: '2026-12-15T10:00:00.000Z'
});
assert.equal(declined.status, 'declined');
assert.equal(declined.declinedReason, 'Use the original detail.');
assert.equal(declined.declinedIpAddress, '203.0.113.8');
assert.equal(approvedVariationSummary({ variations: [declined] } as Project).totals.subtotalExGst, 0);

// 6. GST off gives 0% on a new variation.
const gstOffSettings = {
  toolSettings: { quoting: { gstEnabled: false } },
  commercial: { gstPercent: 15 }
} as unknown as Parameters<typeof resolveVariationGstPercent>[0];
assert.equal(resolveVariationGstPercent(gstOffSettings), 0);
const zeroGst = createVariationDraft({
  variationNumber: 'VO-1001',
  title: 'No GST variation',
  reason: 'GST is off in settings.',
  gstPercent: resolveVariationGstPercent(gstOffSettings),
  lines: [{ description: 'Work', quantity: 1, unit: 'ea', rateNZD: 100, kind: 'add' }]
});
assert.equal(variationTotals(zeroGst).gstNZD, 0);
assert.equal(variationTotals(zeroGst).totalIncGstNZD, 100);

// 7. The client payload has no cost or margin data, and has a stable fingerprint.
const clientView = buildClientVariation(v2Approved, {
  clientName: 'Aroha Brown',
  siteAddress: '12 Harbour Road, Auckland'
});
const payloadJson = JSON.stringify(clientView).toLowerCase();
assert.ok(!payloadJson.includes('cost'), 'Client payload must not include cost data');
assert.ok(!payloadJson.includes('margin'), 'Client payload must not include margin data');
assert.equal(clientView.status, 'approved');
assert.equal(clientView.version, 2);
assert.equal(clientView.approvedBy?.name, 'Aroha Brown');
assert.equal(clientView.approvedBy?.version, 2);
assert.equal(clientView.lines.length, 2);
assert.equal(
  variationContentFingerprint(clientView),
  variationContentFingerprint(buildClientVariation({ ...v2Approved }, {
    clientName: 'Aroha Brown',
    siteAddress: '12 Harbour Road, Auckland'
  }))
);
const changedView = buildClientVariation(
  { ...v2Approved, title: 'Changed after sending' },
  { clientName: 'Aroha Brown', siteAddress: '12 Harbour Road, Auckland' }
);
assert.notEqual(variationContentFingerprint(changedView), variationContentFingerprint(clientView));

// 8. Legacy approved variation with one amount still counts.
const legacy = {
  id: 'var-legacy-1',
  title: 'Old approved variation',
  description: '',
  amountNZD: 500,
  status: 'approved' as const,
  requestedAt: '2026-01-01'
};
assert.equal(approvedVariationSummary({ variations: [legacy] } as Project).totals.subtotalExGst, 500);
console.log('variations tests passed');
