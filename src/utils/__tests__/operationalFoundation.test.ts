import assert from 'node:assert/strict';
import {
  canApproveItem,
  canChangeStage,
  canCreateProject,
  canManageMembers,
  canUploadDriveFiles,
  evaluateStageTransition,
  isClientRole,
  isValidStageTransition,
  sanitizeExternalUrl
} from '../../lib/authority';

function runOperationalFoundationTests() {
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
  assert.equal(isClientRole('client'), true);
  assert.equal(isClientRole('pm'), false);

  // 2. Prepared stage transition rules
  assert.equal(isValidStageTransition('enquiry_measure', 'quoting'), true);
  assert.equal(isValidStageTransition('pre_start', 'active_onsite'), true);
  assert.equal(isValidStageTransition('enquiry_measure', 'completed'), false);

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

  console.log('operationalFoundation.test.ts: all assertions passed');
}

runOperationalFoundationTests();
