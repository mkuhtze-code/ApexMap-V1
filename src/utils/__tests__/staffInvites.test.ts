import assert from 'node:assert/strict';
import {
  buildStaffInviteMessage,
  claimStaffInvite,
  createStaffInvite,
  fetchStaffInvites,
  isStaffInviteOpen,
  mapStaffInviteRow,
  prefillStaffInvite,
  revokeStaffInvite,
  StaffInviteRecord,
  touchStaffSignIn
} from '../../lib/staffInvites';

function makeInvite(overrides: Partial<StaffInviteRecord> = {}): StaffInviteRecord {
  return {
    id: 'invite-1',
    email: 'sam@archtech.co.nz',
    fullName: 'Sam Taylor',
    role: 'estimator',
    createdAt: '2026-12-01T00:00:00.000Z',
    expiresAt: '2026-12-15T00:00:00.000Z',
    acceptedAt: null,
    revokedAt: null,
    ...overrides
  };
}

async function runStaffInviteTests() {
  // Copy-message invite path works with only the app URL and invite details.
  const message = buildStaffInviteMessage({
    fullName: 'Sam Taylor',
    email: 'sam@archtech.co.nz',
    role: 'estimator',
    appUrl: 'https://apex.example.co.nz/'
  });
  assert.match(message, /Hi Sam Taylor,/);
  assert.match(message, /Estimator/);
  assert.match(message, /https:\/\/apex\.example\.co\.nz/);
  assert.match(message, /Create account/);
  assert.match(message, /sam@archtech\.co\.nz/);
  assert.match(message, /sign in/i);
  assert.equal(message.includes('apex.example.co.nz//'), false);

  // Row mapping and role fallback.
  const mapped = mapStaffInviteRow({
    id: 'invite-2',
    email: 'tane@archtech.co.nz',
    full_name: '',
    role_default: 'site_lead',
    phone: '+64 21 111 2222',
    lbp_number: null,
    invited_by: 'admin-1',
    created_at: '2026-12-01T00:00:00.000Z',
    expires_at: '2026-12-15T00:00:00.000Z',
    accepted_at: null,
    accepted_profile_id: null,
    revoked_at: null
  });
  assert.equal(mapped.fullName, 'tane');
  assert.equal(mapped.role, 'site_lead');
  assert.equal(mapped.phone, '+64 21 111 2222');
  assert.equal(mapped.invitedBy, 'admin-1');

  // Open invite rules: expiry, accepted and revoked.
  const now = '2026-12-10T00:00:00.000Z';
  assert.equal(isStaffInviteOpen(makeInvite(), now), true);
  assert.equal(isStaffInviteOpen(makeInvite({ expiresAt: '2026-12-09T00:00:00.000Z' }), now), false);
  assert.equal(isStaffInviteOpen(makeInvite({ acceptedAt: now }), now), false);
  assert.equal(isStaffInviteOpen(makeInvite({ revokedAt: now }), now), false);

  // Signed-out calls cannot create, list, revoke, prefill or claim invites.
  const noPrefill = await prefillStaffInvite('sam@archtech.co.nz');
  assert.equal(noPrefill, null);
  const noClaim = await claimStaffInvite();
  assert.deepEqual(noClaim, { claimed: false, role: null });
  await touchStaffSignIn();
  assert.deepEqual(await fetchStaffInvites({ hasSupabaseSession: false }), { invites: [] });
  const noCreate = await createStaffInvite({
    fullName: 'Sam Taylor',
    email: 'sam@archtech.co.nz',
    role: 'estimator',
    hasSupabaseSession: false
  });
  assert.equal(noCreate.ok, false);
  const noRevoke = await revokeStaffInvite({ id: 'invite-1', hasSupabaseSession: false });
  assert.equal(noRevoke.ok, false);

  // Validation still runs before a database call when a session flag is set.
  const blankName = await createStaffInvite({
    fullName: '   ',
    email: 'sam@archtech.co.nz',
    role: 'estimator',
    hasSupabaseSession: true
  });
  assert.equal(blankName.ok, false);

  console.log('staffInvites tests passed');
}

runStaffInviteTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
