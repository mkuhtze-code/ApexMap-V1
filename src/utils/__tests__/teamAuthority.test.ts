import assert from 'node:assert/strict';
import { canManageCrews } from '../../lib/authority';
import {
  canViewAllJobs,
  canViewCosts,
  countAuthorityOverrides,
  getRoleAuthorityDefaults,
  normalizeAuthorityOverrides,
  resolveAuthority,
  TEAM_AUTHORITY_SWITCHES,
  withAuthorityOverride
} from '../../lib/teamAuthority';

function runTeamAuthorityTests() {
  assert.equal(TEAM_AUTHORITY_SWITCHES.length, 8);
  assert.ok(TEAM_AUTHORITY_SWITCHES.some((item) => item.key === 'viewCosts'));
  assert.ok(TEAM_AUTHORITY_SWITCHES.some((item) => item.key === 'viewAllJobs'));

  // Role defaults come from the existing permission model.
  const estimatorDefaults = getRoleAuthorityDefaults('estimator');
  assert.equal(estimatorDefaults.viewAllJobs, false);
  assert.equal(estimatorDefaults.viewCosts, true);
  assert.equal(estimatorDefaults.createJobs, true);
  assert.equal(estimatorDefaults.manageTeam, false);
  assert.equal(estimatorDefaults.manageSettings, false);

  assert.equal(getRoleAuthorityDefaults('pm').viewAllJobs, true);

  const siteLeadDefaults = getRoleAuthorityDefaults('site_lead');
  assert.equal(siteLeadDefaults.viewAllJobs, false);
  assert.equal(siteLeadDefaults.viewCosts, false);
  assert.equal(siteLeadDefaults.createJobs, false);

  const adminDefaults = getRoleAuthorityDefaults('admin');
  assert.equal(adminDefaults.viewAllJobs, true);
  assert.equal(adminDefaults.viewCosts, true);
  assert.equal(adminDefaults.manageSettings, true);

  // An estimator can see costs but not other jobs.
  const estimatorOverrides = { viewAllJobs: false, viewCosts: true };
  assert.equal(canViewCosts('estimator', estimatorOverrides), true);
  assert.equal(canViewAllJobs('estimator', estimatorOverrides), false);

  // Owner can turn costs off for one estimator.
  assert.equal(canViewCosts('estimator', { viewCosts: false }), false);
  assert.equal(canViewCosts('estimator', {}), true);
  assert.equal(canViewCosts('site_lead', { viewCosts: true }), true);

  // Client access is fixed, even if an override tries to open it.
  assert.equal(canViewCosts('client', { viewCosts: true }), false);
  assert.equal(canViewAllJobs('client', { viewAllJobs: true }), false);
  assert.equal(resolveAuthority('client', { viewCosts: true }).viewCosts, false);

  // Only Admin and PM can make, edit or remove crews, even with an override.
  assert.equal(canManageCrews('admin'), true);
  assert.equal(canManageCrews('pm'), true);
  assert.equal(canManageCrews('estimator'), false);
  assert.equal(canManageCrews('site_lead'), false);
  assert.equal(canManageCrews('client'), false);

  // Unknown keys and non-boolean values are ignored.
  assert.deepEqual(
    normalizeAuthorityOverrides({
      viewCosts: false,
      viewAllJobs: 'yes',
      unknownKey: true
    }),
    { viewCosts: false }
  );
  assert.deepEqual(normalizeAuthorityOverrides(null), {});
  assert.deepEqual(normalizeAuthorityOverrides(['viewCosts']), {});

  // Setting a switch back to the role default removes the override.
  const changed = withAuthorityOverride('estimator', {}, 'viewCosts', false);
  assert.deepEqual(changed, { viewCosts: false });
  assert.equal(countAuthorityOverrides('estimator', changed), 1);

  const backToDefault = withAuthorityOverride('estimator', changed, 'viewCosts', true);
  assert.deepEqual(backToDefault, {});
  assert.equal(countAuthorityOverrides('estimator', changed), 1);
  assert.equal(countAuthorityOverrides('estimator', backToDefault), 0);

  console.log('teamAuthority tests passed');
}

runTeamAuthorityTests();
