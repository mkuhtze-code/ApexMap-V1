import assert from 'node:assert/strict';
import { OnsiteMaterialOrder, Project } from '../../types/crm';
import { buildOrderSourceFromProject, diffOrderSourceLines, fingerprintOrderLines, isOrderStale, writeMaterialOrder } from '../orderWriter';
import { INITIAL_PROJECTS } from '../../data/initialData';

const demo = INITIAL_PROJECTS.find((p) => p.projectNumber === 'DEMO-WALL-001')!;
const source = buildOrderSourceFromProject(demo);
assert.ok(source, 'demo source exists');
assert.equal(source.blockersCount, 3);
assert.equal(source.canLockMeasure, false);

// Incomplete model blocks every write path (model and manual/express).
const blockedModel = writeMaterialOrder(demo, {
  orderedBy: 'Tester',
  supplier: 'The Roofing Store (Albany)',
  urgency: 'Standard Delivery',
  seenFingerprint: source.fingerprint,
  seenLines: source.lines,
  nowIso: '2026-12-15T00:00:00Z'
});
assert.equal(blockedModel.ok, false);
assert.equal(blockedModel.issues[0].code, 'completeness');
assert.equal(blockedModel.order, undefined);

const blockedManual = writeMaterialOrder(demo, {
  orderedBy: 'Tester',
  supplier: 'The Roofing Store (Albany)',
  urgency: 'Standard Delivery',
  manualLines: [{ id: 'm1', itemDescription: 'Clips', category: 'Fixings', quantity: 2, unit: 'boxes' }],
  manualReason: 'Urgent site shortage',
  nowIso: '2026-12-15T00:00:00Z'
});
assert.equal(blockedManual.ok, false);
assert.equal(blockedManual.issues[0].code, 'completeness');

// Build a complete copy of the demo model by assigning every structural flashing line.
const cleaned: Project = JSON.parse(JSON.stringify(demo));
// Use any assigned profile from a complete model? Add assignments using library default.
const lib = (await import('../exactRoofingFlashingBridge')).getMergedFlashingLibrary(cleaned);
const defaultProfile = lib[0];
const assignable = (await import('../exactRoofingEngine')).getAssignableRoofLinesMultiLevel(
  (cleaned.roofPlanModel as any).levels,
  (cleaned.roofPlanModel as any).planes,
  (cleaned.roofPlanModel as any).assets || []
);
(cleaned.roofPlanModel as any).flashingAssignments = assignable
  .filter((line: any) => line.flashingKind !== 'eave')
  .map((line: any, idx: number) => ({
    id: `assign-${idx}`,
    lineId: line.lineId,
    flashingKind: line.flashingKind,
    profileId: defaultProfile.id,
    profileName: defaultProfile.name,
    quantity: 1,
    pieceLengthLm: line.trueSlopeLengthM || 1,
    totalLinearMetres: line.trueSlopeLengthM || 1,
    trueSlopeLengthM: line.trueSlopeLengthM || 1,
    lineLabel: line.label,
    girthTier: defaultProfile.girthTier,
    colorName: defaultProfile.colorName
  }));
const completeSource = buildOrderSourceFromProject(cleaned);
assert.ok(completeSource, 'complete source exists');
assert.equal(completeSource.blockersCount, 0);
assert.equal(completeSource.canLockMeasure, true);

// Full order builds from current counts and stores source revision + exact lines.
const writeResult = writeMaterialOrder(cleaned, {
  orderedBy: 'Tester',
  supplier: 'The Roofing Store (Albany)',
  supplierBranch: { branch: 'Albany', freightNZD: 0, leadTimeDays: 2 },
  urgency: 'Standard Delivery',
  seenFingerprint: completeSource.fingerprint,
  seenLines: completeSource.lines,
  nowIso: '2026-12-15T00:00:00Z'
});
assert.equal(writeResult.ok, true);
const order = writeResult.order as OnsiteMaterialOrder;
assert.equal(order.sourceKind, 'model');
assert.equal(order.sourceFingerprint, completeSource.fingerprint);
assert.equal(order.sourceRevision, completeSource.revision);
assert.ok(order.sourceLines && order.sourceLines.length > 0);
assert.equal(isOrderStale(order, completeSource), false);
assert.equal(isOrderStale({ ...order, sourceRevision: 'env-99 · different' }, completeSource), false, 'revision bump without count change is not stale');

// Stale baseline must return a diff and must not write an order.
const changedProject: Project = JSON.parse(JSON.stringify(cleaned));
(changedProject.roofPlanModel as any).planes[0] = {
  ...(changedProject.roofPlanModel as any).planes[0],
  spanM: 99
};
(changedProject.roofPlanModel as any).flashingAssignments = [
  ...(changedProject.roofPlanModel as any).flashingAssignments,
  {
    id: 'extra-assign',
    lineId: 'extra-line',
    flashingKind: 'barge',
    profileId: defaultProfile.id,
    profileName: defaultProfile.name,
    quantity: 1,
    pieceLengthLm: 2,
    totalLinearMetres: 2,
    trueSlopeLengthM: 2,
    lineLabel: 'Extra barge',
    girthTier: defaultProfile.girthTier,
    colorName: defaultProfile.colorName
  }
];
(changedProject.roofPlanModel as any).lastUpdatedAt = '2026-12-15T00:30:00.000Z';
const changedSource = buildOrderSourceFromProject(changedProject);
assert.ok(changedSource);
const staleResult = writeMaterialOrder(changedProject, {
  orderedBy: 'Tester',
  supplier: 'The Roofing Store (Albany)',
  urgency: 'Standard Delivery',
  seenFingerprint: completeSource.fingerprint,
  seenLines: completeSource.lines,
  nowIso: '2026-12-15T00:00:00Z'
});
assert.equal(staleResult.ok, false);
const staleIssue = staleResult.issues.find((issue) => issue.code === 'stale');
assert.ok(staleIssue, 'stale issue present');
assert.ok(staleIssue.diff && staleIssue.diff.length > 0, 'stale diff present');
for (const diffItem of staleIssue.diff) {
  assert.notEqual(diffItem.previousQuantity, diffItem.currentQuantity);
  assert.equal(diffItem.delta, Math.round((diffItem.currentQuantity - diffItem.previousQuantity) * 1000) / 1000);
}
assert.equal(isOrderStale(order, changedSource), true);

// Current baseline after updating to current counts writes again.
const refreshedResult = writeMaterialOrder(changedProject, {
  orderedBy: 'Tester',
  supplier: 'The Roofing Store (Albany)',
  urgency: 'Standard Delivery',
  seenFingerprint: changedSource.fingerprint,
  seenLines: changedSource.lines,
  nowIso: '2026-12-15T00:00:00Z'
});
assert.equal(refreshedResult.ok, true);
assert.equal(refreshedResult.order!.sourceFingerprint, changedSource.fingerprint);
assert.notEqual(refreshedResult.order!.sourceFingerprint, order.sourceFingerprint);

// Manual / express lines need a reason and never overwrite model counts.
const manualNoReason = writeMaterialOrder(cleaned, {
  orderedBy: 'Tester',
  supplier: 'The Roofing Store (Albany)',
  urgency: 'Standard Delivery',
  manualLines: [{ id: 'm1', itemDescription: 'Clips', category: 'Fixings', quantity: 2, unit: 'boxes' }],
  nowIso: '2026-12-15T00:00:00Z'
});
assert.equal(manualNoReason.ok, false);
assert.equal(manualNoReason.issues.some((issue) => issue.code === 'manual_reason'), true);

const manualOk = writeMaterialOrder(cleaned, {
  orderedBy: 'Tester',
  supplier: 'The Roofing Store (Albany)',
  urgency: 'Standard Delivery',
  manualLines: [{ id: 'm1', itemDescription: 'Clips', category: 'Fixings', quantity: 2, unit: 'boxes' }],
  manualReason: 'Site run short',
  nowIso: '2026-12-15T01:00:00Z'
});
assert.equal(manualOk.ok, true);
assert.equal(manualOk.order!.sourceKind, 'manual');
assert.equal(manualOk.order!.manualReason, 'Site run short');
assert.equal(manualOk.order!.items.length, 1);
assert.equal(isOrderStale(manualOk.order!, changedSource), false);
assert.equal(manualOk.order!.sourceFingerprint, completeSource.fingerprint);

// Dirty faces block writes.
const dirtyProject: Project = JSON.parse(JSON.stringify(cleaned));
(dirtyProject.roofPlanModel as any).isFacesDirty = true;
const dirtyResult = writeMaterialOrder(dirtyProject, {
  orderedBy: 'Tester',
  supplier: 'The Roofing Store (Albany)',
  urgency: 'Standard Delivery',
  seenFingerprint: completeSource.fingerprint,
  seenLines: completeSource.lines
});
assert.equal(dirtyResult.ok, false);
assert.equal(dirtyResult.issues.some((issue) => issue.code === 'dirty_faces'), true);

// Roll-form date guard blocks when required and missing.
const noDateCopy: Project = JSON.parse(JSON.stringify(cleaned));
noDateCopy.deliveryDate = undefined;
noDateCopy.fieldSchedule = [];
const rollFormResult = writeMaterialOrder(noDateCopy, {
  orderedBy: 'Tester',
  supplier: 'The Roofing Store (Albany)',
  urgency: 'Standard Delivery',
  seenFingerprint: completeSource.fingerprint,
  seenLines: completeSource.lines,
  requireRollFormDateBeforeOrderLock: true,
  workshopLocation: 'Albany'
});
assert.equal(rollFormResult.ok, false);
assert.equal(rollFormResult.issues.some((issue) => issue.code === 'roll_form_date'), true);

// Line fingerprint helper is order-insensitive.
const fp = fingerprintOrderLines([{ key: 'a', category: 'x', description: 'a', quantity: 1, unit: 'ea' }, { key: 'b', category: 'x', description: 'b', quantity: 2, unit: 'ea' }]);
const fp2 = fingerprintOrderLines([{ key: 'b', category: 'x', description: 'b', quantity: 2, unit: 'ea' }, { key: 'a', category: 'x', description: 'a', quantity: 1, unit: 'ea' }]);
assert.equal(fp, fp2);
console.log('orderWriter tests passed');
