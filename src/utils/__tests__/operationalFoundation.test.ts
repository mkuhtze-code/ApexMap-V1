import assert from 'node:assert/strict';
import {
  canApproveItem,
  canChangeStage,
  canCreateProject,
  canManageMembers,
  canRequestApproval,
  canUploadDriveFiles,
  evaluateStageTransition,
  getAllowedNextStages,
  isClientRole,
  isValidStageTransition,
  sanitizeExternalUrl
} from '../../lib/authority';
import {
  decideProjectApproval,
  fetchProjectApprovals,
  fetchProjectEvents,
  fetchProjectQuotesMeta,
  logProjectEvent,
  requestProjectApproval,
  updateProjectWithEvents,
  upsertQuoteMeta
} from '../../lib/projectsRepository';
import { INITIAL_PROJECTS } from '../../data/initialData';

async function runOperationalFoundationTests() {
  // 1. Role capabilities
  assert.equal(canCreateProject('admin'), true);
  assert.equal(canCreateProject('pm'), true);
  assert.equal(canCreateProject('estimator'), true);
  assert.equal(canCreateProject('site_lead'), false);
  assert.equal(canCreateProject('client'), false);

  assert.equal(canManageMembers('admin'), true);
  assert.equal(canManageMembers('pm'), true);
  assert.equal(canManageMembers('estimator'), false);
  assert.equal(canManageMembers('client'), false);

  assert.equal(canUploadDriveFiles('site_lead'), true);
  assert.equal(canUploadDriveFiles('lbp'), true);
  assert.equal(canUploadDriveFiles('client'), false);

  assert.equal(canApproveItem('lbp'), true);
  assert.equal(canApproveItem('pm'), true);
  assert.equal(canApproveItem('estimator'), false);
  assert.equal(canRequestApproval('estimator'), true);
  assert.equal(canRequestApproval('site_lead'), true);
  assert.equal(canRequestApproval('client'), false);
  assert.equal(isClientRole('client'), true);
  assert.equal(isClientRole('pm'), false);

  // 2. Stage transition rules & allowed-next lookup
  assert.equal(isValidStageTransition('enquiry_measure', 'quoting'), true);
  assert.equal(isValidStageTransition('pre_start', 'active_onsite'), true);
  assert.equal(isValidStageTransition('enquiry_measure', 'completed'), false);
  assert.deepEqual(getAllowedNextStages('enquiry_measure', { enforceStrictSequence: true }), [
    'quoting',
    'quote_sent'
  ]);
  assert.deepEqual(
    getAllowedNextStages('enquiry_measure', { enforceStrictSequence: false }).includes('completed'),
    true
  );

  const clientBlocked = evaluateStageTransition({
    fromStage: 'enquiry_measure',
    toStage: 'quoting',
    role: 'client'
  });
  assert.equal(clientBlocked.allowed, false);

  const phase1PermissiveJump = evaluateStageTransition({
    fromStage: 'enquiry_measure',
    toStage: 'active_onsite',
    role: 'pm',
    enforceStrictSequence: false
  });
  assert.equal(phase1PermissiveJump.allowed, true);
  assert.ok(phase1PermissiveJump.warning);

  const strictJumpBlocked = evaluateStageTransition({
    fromStage: 'enquiry_measure',
    toStage: 'active_onsite',
    role: 'pm',
    enforceStrictSequence: true
  });
  assert.equal(strictJumpBlocked.allowed, false);

  // 3. External URL sanitization
  assert.equal(
    sanitizeExternalUrl('https://drive.google.com/drive/folders/abc123'),
    'https://drive.google.com/drive/folders/abc123'
  );
  assert.equal(sanitizeExternalUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalUrl('data:text/html,<script>'), null);
  assert.equal(sanitizeExternalUrl(''), null);

  assert.equal(canChangeStage('site_lead'), true);

  // 4. Phase 2 repository workflows (local fallback stores)
  const testProjectId = 'proj-phase2-test-1';
  const baseProject = {
    ...INITIAL_PROJECTS[0],
    id: testProjectId,
    jobStage: 'enquiry_measure' as const
  };

  const blockedMove = await updateProjectWithEvents({
    previous: baseProject,
    updated: { ...baseProject, jobStage: 'completed' },
    actorId: 'test-pm',
    actorName: 'Test PM',
    actorRole: 'pm',
    enforceStrictSequence: true
  });
  assert.ok(blockedMove.transitionError);
  assert.equal(blockedMove.project.jobStage, 'enquiry_measure');

  const validMove = await updateProjectWithEvents({
    previous: baseProject,
    updated: { ...baseProject, jobStage: 'quoting' },
    actorId: 'test-pm',
    actorName: 'Test PM',
    actorRole: 'pm',
    enforceStrictSequence: true
  });
  assert.equal(validMove.transitionError, undefined);
  assert.equal(validMove.project.jobStage, 'quoting');

  // 5. Approvals gating & lifecycle
  const clientReq = await requestProjectApproval({
    projectId: testProjectId,
    type: 'Pre-Start Sign-Off',
    actorRole: 'client'
  });
  assert.equal(clientReq.ok, false);

  const staffReq = await requestProjectApproval({
    projectId: testProjectId,
    type: 'Pre-Start Sign-Off',
    notes: 'Ready for roofing start',
    actorId: 'test-est',
    actorName: 'Test Estimator',
    actorRole: 'estimator'
  });
  assert.equal(staffReq.ok, true);
  assert.ok(staffReq.approval);

  const estDecide = await decideProjectApproval({
    approvalId: staffReq.approval!.id,
    projectId: testProjectId,
    approvalType: staffReq.approval!.type,
    decision: 'approved',
    actorId: 'test-est',
    actorName: 'Test Estimator',
    actorRole: 'estimator'
  });
  assert.equal(estDecide.ok, false);

  const lbpDecide = await decideProjectApproval({
    approvalId: staffReq.approval!.id,
    projectId: testProjectId,
    approvalType: staffReq.approval!.type,
    decision: 'approved',
    actorId: 'test-lbp',
    actorName: 'Test LBP',
    actorRole: 'lbp'
  });
  assert.equal(lbpDecide.ok, true);
  assert.equal(lbpDecide.approval?.status, 'approved');

  const approvals = await fetchProjectApprovals(testProjectId);
  assert.equal(approvals.length, 1);
  assert.equal(approvals[0].status, 'approved');

  // 6. Quote metadata & event visibility filtering
  const quoteMeta = await upsertQuoteMeta({
    projectId: testProjectId,
    quoteNumber: 'QT-9001',
    status: 'draft',
    version: 1,
    total: 42850.5,
    actorId: 'test-est',
    actorName: 'Test Estimator'
  });
  assert.ok(quoteMeta);
  const fetchedQuotes = await fetchProjectQuotesMeta(testProjectId);
  assert.equal(fetchedQuotes.length, 1);
  assert.equal(fetchedQuotes[0].quote_number, 'QT-9001');

  await logProjectEvent({
    projectId: testProjectId,
    actorId: 'test-est',
    actorName: 'Test Estimator',
    type: 'plan_imported',
    title: 'Plan Triage imported (R01)',
    relatedFileId: 'drive-file-123',
    isClientVisible: false
  });

  const staffEvents = await fetchProjectEvents(testProjectId);
  const clientEvents = await fetchProjectEvents(testProjectId, { isClient: true });
  assert.ok(staffEvents.some((ev) => ev.type === 'plan_imported'));
  assert.equal(
    clientEvents.some((ev) => ev.type === 'plan_imported'),
    false
  );
  assert.ok(clientEvents.some((ev) => ev.type === 'stage_changed'));

  console.log('operationalFoundation.test.ts: all assertions passed');
}

runOperationalFoundationTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
