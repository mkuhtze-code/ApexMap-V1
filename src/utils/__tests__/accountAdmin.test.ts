import assert from 'node:assert/strict';
import {
  ASSIGNABLE_ROLES,
  canAccessAdmin,
  canManageLearning,
  canManageUsers,
  isValidAppRole
} from '../../lib/authority';
import {
  createManagedUser,
  fetchManagedUsers,
  readUserAuditLog,
  toggleManagedUserActive,
  updateManagedUserAuthority,
  updateManagedUserRole
} from '../../lib/adminUsers';
import {
  DEFAULT_USER_PREFERENCES,
  loadUserPreferences,
  saveUserPreferences
} from '../../lib/userPreferences';
import { INITIAL_TEAM_MEMBERS } from '../../data/initialData';
import { TeamMember } from '../../types/crm';

// Lightweight in-memory localStorage mock for pure Node tsx test execution
const memStorage = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (key: string) => memStorage.get(key) ?? null,
  setItem: (key: string, val: string) => {
    memStorage.set(key, String(val));
  },
  removeItem: (key: string) => {
    memStorage.delete(key);
  },
  clear: () => {
    memStorage.clear();
  },
  key: (idx: number) => Array.from(memStorage.keys())[idx] ?? null,
  get length() {
    return memStorage.size;
  }
};

async function runAccountAdminTests() {
  // 1. Role gating: admin-only user & learning management
  assert.equal(canManageUsers('admin'), true);
  assert.equal(canManageLearning('admin'), true);
  assert.equal(canAccessAdmin('admin'), true);
  for (const role of ASSIGNABLE_ROLES) {
    if (role !== 'admin') {
      assert.equal(canManageUsers(role), false, `${role} should not manage users`);
      assert.equal(canManageLearning(role), false, `${role} should not manage aerial learning`);
      assert.equal(canAccessAdmin(role), false, `${role} should not access admin`);
    }
  }
  assert.equal(isValidAppRole('estimator'), true);
  assert.equal(isValidAppRole('super_root'), false);

  // 2. Non-admin access is rejected by service layer too
  const deniedFetch = await fetchManagedUsers({
    actorRole: 'pm',
    hasSupabaseSession: false,
    localTeamMembers: INITIAL_TEAM_MEMBERS
  });
  assert.equal(deniedFetch.allowed, false);
  assert.equal(deniedFetch.users.length, 0);

  const deniedCreate = await createManagedUser({
    actorRole: 'estimator',
    actorName: 'Test Estimator',
    hasSupabaseSession: false,
    fullName: 'Blocked User',
    email: 'blocked@archtech.co.nz',
    role: 'site_lead',
    localTeamMembers: INITIAL_TEAM_MEMBERS
  });
  assert.equal(deniedCreate.ok, false);

  // 3. Admin fetch, create, duplicate check, role update, self-protection, status toggle
  let syncedTeam: TeamMember[] = [...INITIAL_TEAM_MEMBERS];
  const adminFetch = await fetchManagedUsers({
    actorRole: 'admin',
    hasSupabaseSession: false,
    localTeamMembers: syncedTeam
  });
  assert.equal(adminFetch.allowed, true);
  assert.equal(adminFetch.users.length, INITIAL_TEAM_MEMBERS.length);

  const created = await createManagedUser({
    actorRole: 'admin',
    actorName: 'Marcus Kuhtze',
    hasSupabaseSession: false,
    fullName: 'Sam Taylor',
    email: 'sam.taylor@archtech.co.nz',
    role: 'estimator',
    phone: '+64 21 999 0001',
    localTeamMembers: syncedTeam,
    onUpdateTeamMembers: (next) => {
      syncedTeam = next;
    }
  });
  assert.equal(created.ok, true);
  assert.ok(created.user);
  assert.equal(created.user?.role, 'estimator');
  assert.equal(syncedTeam.some((m) => m.email === 'sam.taylor@archtech.co.nz'), true);

  // Duplicate email rejected
  const dup = await createManagedUser({
    actorRole: 'admin',
    actorName: 'Marcus Kuhtze',
    hasSupabaseSession: false,
    fullName: 'Duplicate Sam',
    email: 'SAM.TAYLOR@archtech.co.nz',
    role: 'pm',
    localTeamMembers: syncedTeam
  });
  assert.equal(dup.ok, false);

  // Role assignment & audit trail
  const updatedRole = await updateManagedUserRole({
    actorRole: 'admin',
    actorId: 'team-1',
    actorName: 'Marcus Kuhtze',
    hasSupabaseSession: false,
    targetUser: created.user!,
    nextRole: 'pm',
    localTeamMembers: syncedTeam,
    onUpdateTeamMembers: (next) => {
      syncedTeam = next;
    }
  });
  assert.equal(updatedRole.ok, true);
  assert.equal(updatedRole.user?.role, 'pm');

  // Admin cannot downgrade own active admin role
  const selfRecord = adminFetch.users.find((u) => u.id === 'team-1')!;
  const selfDowngrade = await updateManagedUserRole({
    actorRole: 'admin',
    actorId: 'team-1',
    actorName: 'Marcus Kuhtze',
    hasSupabaseSession: false,
    targetUser: selfRecord,
    nextRole: 'client',
    localTeamMembers: syncedTeam
  });
  assert.equal(selfDowngrade.ok, false);

  // Toggle active status
  const deactivated = await toggleManagedUserActive({
    actorRole: 'admin',
    actorId: 'team-1',
    actorName: 'Marcus Kuhtze',
    hasSupabaseSession: false,
    targetUser: updatedRole.user!,
    nextActive: false,
    localTeamMembers: syncedTeam,
    onUpdateTeamMembers: (next) => {
      syncedTeam = next;
    }
  });
  assert.equal(deactivated.ok, true);
  assert.equal(deactivated.user?.isActive, false);

  // Per-person authority override is saved for one user only.
  const authorityUpdated = await updateManagedUserAuthority({
    actorRole: 'admin',
    actorId: 'team-1',
    actorName: 'Marcus Kuhtze',
    hasSupabaseSession: false,
    targetUser: deactivated.user!,
    nextOverrides: { viewCosts: false, viewAllJobs: false },
    localTeamMembers: syncedTeam,
    onUpdateTeamMembers: (next) => {
      syncedTeam = next;
    }
  });
  assert.equal(authorityUpdated.ok, true);
  assert.equal(authorityUpdated.user?.authorityOverrides?.viewCosts, false);
  assert.equal(authorityUpdated.user?.authorityOverrides?.viewAllJobs, false);

  const deniedAuthority = await updateManagedUserAuthority({
    actorRole: 'pm',
    actorName: 'Test PM',
    hasSupabaseSession: false,
    targetUser: authorityUpdated.user!,
    nextOverrides: { viewCosts: true },
    localTeamMembers: syncedTeam
  });
  assert.equal(deniedAuthority.ok, false);

  const clientAuthority = await updateManagedUserAuthority({
    actorRole: 'admin',
    actorName: 'Marcus Kuhtze',
    hasSupabaseSession: false,
    targetUser: { ...authorityUpdated.user!, role: 'client' },
    nextOverrides: { viewCosts: true },
    localTeamMembers: syncedTeam
  });
  assert.equal(clientAuthority.ok, false);

  const audit = readUserAuditLog();
  assert.ok(audit.length >= 4);
  assert.equal(audit[0].action, 'authority_updated');

  // 4. Per-user preferences persistence & clamping
  const defaults = loadUserPreferences('user-42');
  assert.deepEqual(defaults, DEFAULT_USER_PREFERENCES);
  const savedPrefs = saveUserPreferences('user-42', {
    uiDensity: 'compact',
    defaultPitchDeg: 22.5,
    pitchUnit: 'slope_ratio',
    emailApprovalAlerts: false
  });
  assert.equal(savedPrefs.uiDensity, 'compact');
  assert.equal(savedPrefs.defaultPitchDeg, 22.5);
  assert.equal(loadUserPreferences('user-42').pitchUnit, 'slope_ratio');
  assert.equal(loadUserPreferences('other-user').uiDensity, 'comfortable');

  console.log('Account & Admin User Management tests passed.');
}

runAccountAdminTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
