import assert from 'node:assert/strict';
import {
  getRoleAccess,
  getTeamRoleLabel,
  roleCanSeeAllJobs,
  roleCanSeeCosts,
  TEAM_ROLE_LABELS,
  TEAM_ROLE_ORDER
} from '../../lib/teamAccess';

function runTeamAccessTests() {
  assert.deepEqual(TEAM_ROLE_ORDER, [
    'admin',
    'pm',
    'estimator',
    'site_lead',
    'lbp',
    'client'
  ]);

  assert.equal(getTeamRoleLabel('admin'), 'Owner / Admin');
  assert.equal(getTeamRoleLabel('pm'), 'PM');
  assert.equal(getTeamRoleLabel('site_lead'), 'Field / Crew');
  assert.equal(getTeamRoleLabel('lbp'), 'Field / Crew (LBP)');
  assert.equal(getTeamRoleLabel('client'), 'Client');

  for (const role of TEAM_ROLE_ORDER) {
    const access = getRoleAccess(role);
    assert.ok(access.summary.length > 0, `${role} needs a summary`);
    assert.ok(access.canSee.length > 0, `${role} needs a can-see list`);
    assert.ok(access.canChange.length > 0, `${role} needs a can-change list`);
    assert.equal(TEAM_ROLE_LABELS[role], getTeamRoleLabel(role));
  }

  assert.equal(roleCanSeeCosts('admin'), true);
  assert.equal(roleCanSeeCosts('pm'), true);
  assert.equal(roleCanSeeCosts('estimator'), true);
  assert.equal(roleCanSeeCosts('site_lead'), false);
  assert.equal(roleCanSeeCosts('lbp'), false);
  assert.equal(roleCanSeeCosts('client'), false);

  assert.equal(roleCanSeeAllJobs('admin'), true);
  assert.equal(roleCanSeeAllJobs('pm'), false);
  assert.equal(roleCanSeeAllJobs('estimator'), false);

  assert.equal(getRoleAccess('client').canSee[0].includes('shared'), true);
  assert.equal(getRoleAccess('admin').cannot.length, 0);
  assert.ok(getRoleAccess('estimator').cannot.includes('Team roles'));

  console.log('teamAccess tests passed');
}

runTeamAccessTests();
