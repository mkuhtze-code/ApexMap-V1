import type { AppRoleName, StaffInviteRow } from '../types/database';
import { isValidAppRole } from './authority';
import { getTeamRoleLabel } from './teamAccess';
import { isSupabaseConfigured, supabase } from './supabase';

export interface StaffInviteRecord {
  id: string;
  email: string;
  fullName: string;
  role: AppRoleName;
  phone?: string;
  lbpNumber?: string;
  invitedBy?: string | null;
  createdAt: string;
  expiresAt: string;
  acceptedAt?: string | null;
  acceptedProfileId?: string | null;
  revokedAt?: string | null;
}

export function mapStaffInviteRow(row: StaffInviteRow): StaffInviteRecord {
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name || row.email.split('@')[0],
    role: isValidAppRole(row.role_default) ? row.role_default : 'client',
    phone: row.phone || undefined,
    lbpNumber: row.lbp_number || undefined,
    invitedBy: row.invited_by,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    acceptedAt: row.accepted_at,
    acceptedProfileId: row.accepted_profile_id,
    revokedAt: row.revoked_at
  };
}

/** True when an invite is still open and inside its expiry window. */
export function isStaffInviteOpen(invite: StaffInviteRecord, nowIso: string): boolean {
  if (invite.acceptedAt || invite.revokedAt) return false;
  const expires = Date.parse(invite.expiresAt);
  const now = Date.parse(nowIso);
  if (!Number.isFinite(expires) || !Number.isFinite(now)) return false;
  return expires > now;
}

/**
 * Message the Admin can copy and send when Apex is not sending the invite email
 * itself. It uses the app URL the Admin is already signed in to.
 */
export function buildStaffInviteMessage(opts: {
  fullName: string;
  email: string;
  role: AppRoleName;
  appUrl: string;
}): string {
  const name = opts.fullName.trim() || 'there';
  const appUrl = opts.appUrl.trim().replace(/\/+$/, '');
  return [
    `Hi ${name},`,
    '',
    `You have been invited to Apex Teams as ${getTeamRoleLabel(opts.role)}.`,
    '',
    'To get set up:',
    `1. Open ${appUrl}`,
    '2. Choose "Create account".',
    `3. Use this email: ${opts.email}`,
    '4. Open the confirmation email, then sign in.',
    '',
    'Your role and access apply when you sign in.'
  ].join('\n');
}

export async function prefillStaffInvite(
  email: string
): Promise<{ fullName: string; role: AppRoleName } | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return null;
  const { data, error } = await supabase.rpc('get_staff_invite_prefill', {
    p_email: cleanEmail
  });
  if (error || !Array.isArray(data) || data.length === 0) return null;
  const row = data[0] as { full_name?: string; role_default?: string };
  const role = row.role_default && isValidAppRole(row.role_default) ? row.role_default : 'client';
  return { fullName: row.full_name || '', role };
}

export async function claimStaffInvite(): Promise<{
  claimed: boolean;
  role: AppRoleName | null;
}> {
  if (!isSupabaseConfigured || !supabase) return { claimed: false, role: null };
  const { data, error } = await supabase.rpc('claim_staff_invite');
  if (error || !Array.isArray(data) || data.length === 0) {
    return { claimed: false, role: null };
  }
  const row = data[0] as { claimed?: boolean; role_default?: string | null };
  return {
    claimed: Boolean(row.claimed),
    role: row.role_default && isValidAppRole(row.role_default) ? row.role_default : null
  };
}

export async function touchStaffSignIn(): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  await supabase.rpc('touch_staff_sign_in');
}

export async function fetchStaffInvites(opts: {
  hasSupabaseSession: boolean;
}): Promise<{ invites: StaffInviteRecord[]; error?: string }> {
  if (!isSupabaseConfigured || !supabase || !opts.hasSupabaseSession) {
    return { invites: [] };
  }
  const { data, error } = await supabase
    .from('staff_invites')
    .select('*')
    .is('accepted_at', null)
    .is('revoked_at', null)
    .order('created_at', { ascending: false });
  if (error || !data) {
    return { invites: [], error: error?.message };
  }
  return { invites: (data as StaffInviteRow[]).map(mapStaffInviteRow) };
}

export async function createStaffInvite(opts: {
  fullName: string;
  email: string;
  role: AppRoleName;
  phone?: string;
  lbpNumber?: string;
  actorId?: string | null;
  hasSupabaseSession: boolean;
}): Promise<{ ok: boolean; invite?: StaffInviteRecord; error?: string }> {
  if (!isSupabaseConfigured || !supabase || !opts.hasSupabaseSession) {
    return { ok: false, error: 'Sign in with an Admin account to create an invite.' };
  }
  const cleanName = opts.fullName.trim();
  const cleanEmail = opts.email.trim().toLowerCase();
  if (!cleanName) return { ok: false, error: 'Full name is required.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, error: 'Enter a valid email address.' };
  }
  if (!isValidAppRole(opts.role)) {
    return { ok: false, error: 'Select a valid role.' };
  }

  const { data: existingProfile, error: profileError } = await supabase
    .from('profiles')
    .select('id')
    .ilike('email', cleanEmail)
    .maybeSingle();
  if (profileError) {
    return { ok: false, error: profileError.message };
  }
  if (existingProfile) {
    return {
      ok: false,
      error: `A person with email ${cleanEmail} already exists. Change their role on the Team screen.`
    };
  }

  const { data, error } = await supabase
    .from('staff_invites')
    .insert({
      email: cleanEmail,
      full_name: cleanName,
      role_default: opts.role,
      phone: opts.phone?.trim() || null,
      lbp_number: opts.lbpNumber?.trim() || null,
      invited_by: opts.actorId || null
    })
    .select('*')
    .single();

  if (error || !data) {
    const code = (error as { code?: string } | null)?.code;
    if (code === '23505') {
      return { ok: false, error: `An invite is already pending for ${cleanEmail}.` };
    }
    return { ok: false, error: error?.message || 'Unable to save the invite.' };
  }

  return { ok: true, invite: mapStaffInviteRow(data as StaffInviteRow) };
}

export async function revokeStaffInvite(opts: {
  id: string;
  hasSupabaseSession: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured || !supabase || !opts.hasSupabaseSession) {
    return { ok: false, error: 'Sign in with an Admin account to revoke an invite.' };
  }
  const { error } = await supabase
    .from('staff_invites')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', opts.id)
    .is('accepted_at', null);
  if (error) {
    return { ok: false, error: error.message || 'Unable to revoke the invite.' };
  }
  return { ok: true };
}
