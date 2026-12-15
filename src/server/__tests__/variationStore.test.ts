import assert from 'node:assert/strict';
import { unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Project } from '../../types/crm';
import {
  VariationStoreError,
  approveClientVariation,
  declineClientVariation,
  getClientVariation,
  publishClientVariation,
  syncClientVariations
} from '../variationStore';
import {
  approvedVariationSummary,
  applyVariationApproval,
  createVariationDraft,
  createVariationVersion,
  generateVariationManageToken,
  generateVariationToken,
  markVariationSent
} from '../../utils/variations';

const storePath = join(tmpdir(), `archtech-client-variations-${process.pid}.json`);
process.env.CLIENT_VARIATION_STORE = storePath;

const project = {
  id: 'proj-var-1',
  clientName: 'Aroha Brown',
  siteAddress: '12 Harbour Road, Auckland',
  title: 'Re-roof'
} as Project;

async function main() {
  try {
    unlinkSync(storePath);
  } catch {
    // No old store file.
  }

  // 1. Draft cannot be published. A sent variation publishes with a secure link.
  const draft = createVariationDraft({
    variationNumber: 'VO-1000',
    title: 'Extra parapet flashing',
    description: 'Add 12 lm parapet flashing.',
    reason: 'Client changed the parapet detail.',
    gstPercent: 15,
    lines: [{ description: 'Parapet flashing', quantity: 12, unit: 'lm', rateNZD: 100, kind: 'add' }]
  });
  await assert.rejects(
    () => publishClientVariation(draft, project),
    (error: unknown) => error instanceof VariationStoreError && error.code === 'invalid'
  );

  const sent = markVariationSent(draft, {
    clientToken: generateVariationToken(draft.id, 1),
    clientManageToken: generateVariationManageToken(draft.id, 1)
  });
  const published = await publishClientVariation(sent, project);
  assert.equal(published.variation.status, 'sent');
  assert.equal(published.variation.label, 'VO-1000');
  assert.equal(published.variation.subtotalExGst, 1200);
  assert.equal(published.variation.gstNZD, 180);
  assert.equal(published.variation.totalIncGstNZD, 1380);
  assert.ok(!JSON.stringify(published).toLowerCase().includes('cost'));
  assert.ok(!JSON.stringify(published).toLowerCase().includes('margin'));

  // 2. A wrong token cannot open the link. Viewed time is recorded.
  assert.equal(await getClientVariation(sent.id, 'wrong-token'), null);
  const loaded = await getClientVariation(sent.id, sent.clientToken!);
  assert.ok(loaded?.variation.viewedAt);

  // 3. The client approves. Name, email, time, IP and version are tied to the edition.
  const approved = await approveClientVariation({
    variationId: sent.id,
    token: sent.clientToken!,
    clientName: 'Aroha Brown',
    clientEmail: 'aroha@example.com',
    termsAgreed: true,
    ipAddress: '203.0.113.8',
    userAgent: 'Phone test browser'
  });
  assert.equal(approved.variation.status, 'approved');
  assert.equal(approved.variation.approvedBy?.name, 'Aroha Brown');
  assert.equal(approved.variation.approvedBy?.email, 'aroha@example.com');
  assert.equal(approved.variation.approvedBy?.ipAddress, '203.0.113.8');
  assert.equal(approved.variation.approvedBy?.userAgent, 'Phone test browser');
  assert.equal(approved.variation.approvedBy?.version, 1);
  assert.ok(approved.variation.approvedBy?.contentHash);
  assert.equal(approved.variation.approvedBy?.approvedAt, approved.variation.approvedAt);

  // Approving a second time does not rewrite the record.
  const again = await approveClientVariation({
    variationId: sent.id,
    token: sent.clientToken!,
    clientName: 'Someone Else',
    clientEmail: 'else@example.com',
    termsAgreed: true,
    ipAddress: '198.51.100.9'
  });
  assert.equal(again.variation.approvedBy?.name, 'Aroha Brown');
  assert.equal(again.variation.approvedBy?.approvedAt, approved.variation.approvedAt);

  // A synced status brings the signed record back to the office.
  const synced = await syncClientVariations([sent.id]);
  assert.equal(synced.length, 1);
  assert.equal(synced[0].status, 'approved');
  assert.equal(synced[0].approvedBy?.name, 'Aroha Brown');
  assert.equal(synced[0].approvedBy?.version, 1);

  // 4. A sent link is immutable under the same id and token.
  const immutableDraft = createVariationDraft({
    variationNumber: 'VO-1001',
    title: 'Immutable test',
    reason: 'Testing sent content cannot change.',
    gstPercent: 15,
    lines: [{ description: 'Line', quantity: 1, unit: 'ea', rateNZD: 50, kind: 'add' }]
  });
  const immutableSent = markVariationSent(immutableDraft, {
    clientToken: generateVariationToken(immutableDraft.id, 1),
    clientManageToken: generateVariationManageToken(immutableDraft.id, 1)
  });
  await publishClientVariation(immutableSent, project);
  await assert.rejects(
    () =>
      publishClientVariation(
        { ...immutableSent, title: 'Edited after send', lines: [{ ...immutableSent.lines![0], rateNZD: 60 }] },
        project
      ),
    (error: unknown) => error instanceof VariationStoreError && error.code === 'conflict'
  );

  // 5. A later edit makes a new version. The old edition link shows the replacement and keeps its signed record.
  const v2 = createVariationVersion(applyVariationApproval(sent, approved.variation.approvedBy!), {
    title: 'Extra parapet flashing (final)',
    description: 'Final scope after the site check.',
    reason: 'Client changed the parapet detail.',
    gstPercent: 15,
    lines: [{ description: 'Parapet flashing', quantity: 12, unit: 'lm', rateNZD: 110, kind: 'add' }]
  });
  const v2Sent = markVariationSent(v2, {
    clientToken: generateVariationToken(v2.id, 2),
    clientManageToken: v2.clientManageToken
  });
  const v2Published = await publishClientVariation(v2Sent, project);
  assert.equal(v2Published.variation.version, 2);
  assert.equal(v2Published.variation.label, 'VO-1000-v2');

  const oldLink = await getClientVariation(sent.id, sent.clientToken!);
  assert.ok(oldLink?.supersededAt);
  assert.equal(oldLink?.supersededByVariationId, v2.id);
  assert.equal(oldLink?.variation.approvedBy?.name, 'Aroha Brown');
  assert.equal(oldLink?.variation.status, 'approved');

  // Old signed approval record stays. Approving or declining the replaced old link cannot change v1.
  await assert.rejects(
    () =>
      declineClientVariation({
        variationId: sent.id,
        token: sent.clientToken!,
        clientName: 'Aroha Brown',
        reason: 'Too late'
      }),
    (error: unknown) => error instanceof VariationStoreError && error.code === 'conflict'
  );

  // 6. Approve the new version. Office summary counts v2 only, not v1 + v2.
  const v2Approved = await approveClientVariation({
    variationId: v2Sent.id,
    token: v2Sent.clientToken!,
    clientName: 'Aroha Brown',
    clientEmail: 'aroha@example.com',
    termsAgreed: true,
    ipAddress: '203.0.113.8'
  });
  assert.equal(v2Approved.variation.approvedBy?.version, 2);
  const projectVariations = [
    applyVariationApproval(sent, approved.variation.approvedBy!),
    applyVariationApproval(v2Sent, v2Approved.variation.approvedBy!)
  ];
  const summary = approvedVariationSummary({ variations: projectVariations } as Project);
  assert.equal(summary.records.length, 1);
  assert.equal(summary.records[0].version, 2);
  assert.equal(summary.totals.subtotalExGst, 1320);
  assert.equal(summary.totals.gstNZD, 198);
  assert.equal(summary.totals.totalIncGstNZD, 1518);

  // 7. A declined sent variation is recorded with who, when, where and why.
  const declineDraft = createVariationDraft({
    variationNumber: 'VO-1002',
    title: 'Optional skylight',
    reason: 'Client asked for a price.',
    gstPercent: 15,
    lines: [{ description: 'Skylight', quantity: 1, unit: 'ea', rateNZD: 900, kind: 'add' }]
  });
  const declineSent = markVariationSent(declineDraft, {
    clientToken: generateVariationToken(declineDraft.id, 1),
    clientManageToken: generateVariationManageToken(declineDraft.id, 1)
  });
  await publishClientVariation(declineSent, project);
  const declined = await declineClientVariation({
    variationId: declineSent.id,
    token: declineSent.clientToken!,
    clientName: 'Aroha Brown',
    clientEmail: 'aroha@example.com',
    reason: 'Not needed now.',
    ipAddress: '203.0.113.8'
  });
  assert.equal(declined.variation.status, 'declined');
  assert.equal(declined.variation.declinedByName, 'Aroha Brown');
  assert.equal(declined.variation.declinedReason, 'Not needed now.');
  assert.equal(declined.variation.declinedIpAddress, '203.0.113.8');
  assert.ok(declined.variation.declinedAt);

  const finalSync = await syncClientVariations([sent.id, v2Sent.id, declineSent.id]);
  assert.deepEqual(
    finalSync.map((row) => row.status),
    ['approved', 'approved', 'declined']
  );
  assert.equal(finalSync[0].supersededByVariationId, v2.id);

  // 8. Bad approval input is rejected plainly.
  await assert.rejects(
    () =>
      approveClientVariation({
        variationId: sent.id,
        token: sent.clientToken!,
        clientName: '',
        clientEmail: '',
        termsAgreed: false
      }),
    (error: unknown) => error instanceof VariationStoreError && error.code === 'invalid'
  );

  try {
    unlinkSync(storePath);
  } catch {
    // ignore cleanup
  }
  console.log('variationStore tests passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
