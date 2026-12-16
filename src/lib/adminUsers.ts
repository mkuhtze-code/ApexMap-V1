import { TeamMember, TeamRole } from '../types/crm';
import { AppRoleName, ProfileRow } from '../types/database';
import { canManageUsers, isValidAppRole, ROLE_LABELS } from './authority';
import {
  normalizeAuthorityOverrides,
  TeamAuthorityOverrides
} from './teamAuthority';
import { isSupabaseConfigured, supabase } from './supabase';
import { createStaffInvite, StaffInviteRecord } from './staffInvites';

export interface ManagedUserRecord {
  id: string;
  fullName: string;
  email: string;
  role: AppRoleName;
  isActive: boolean;
  phone?: string;
  lbpNumber?: string;
  authorityOverrides?: TeamAuthorityOverrides;
  lastSignedInAt?: string | null;
  avatarUrl?: string | null;
  source: 'supabase' | 'local_workspace';
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UserAuditEntry {
  id: string;
  action: 'user_created' | 'role_updated' | 'status_toggled' | 'authority_updated';
  targetEmail: string;
  targetName: string;
  actorName: string;
  summary: string;
  timestamp: string;
}

const LOCAL_USERS_STORAGE_KEY = 'archtech_managed_users_v1';
const LOCAL_USER_AUDIT_KEY = 'archtech_user_audit_v1';

export function mapTeamRoleToAppRole(teamRole: TeamRole | string): AppRoleName {
  switch (teamRole) {
    case 'Managing Director (LBP)':
      return 'admin';
    case 'Project Coordinator':
      return 'pm';
    case 'Site Foreman':
      return 'site_lead';
    case 'Machine / Rollforming Lead':
      return 'estimator';
    case 'Installer / Tradesman':
      return 'lbp';
    default:
      return 'estimator';
  }
}

export function mapAppRoleToTeamRole(role: AppRoleName): TeamRole {
  switch (role) {
    case 'admin':
      return 'Managing Director (LBP)';
    case 'pm':
      return 'Project Coordinator';
    case 'site_lead':
      return 'Site Foreman';
    case 'estimator':
      return 'Machine / Rollforming Lead';
    case 'lbp':
      return 'Installer / Tradesman';
    case 'client':
    default:
      return 'Project Coordinator';
  }
}

function makeAuditId(): string {
  return `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function readUserAuditLog(): UserAuditEntry[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOCAL_USER_AUDIT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as UserAuditEntry[]) : [];
  } catch {
    return [];
  }
}

export function appendUserAuditEntry(entry: Omit<UserAuditEntry, 'id' | 'timestamp'>): UserAuditEntry {
  const full: UserAuditEntry = {
    id: makeAuditId(),
    timestamp: new Date().toISOString(),
    ...entry
  };
  if (typeof localStorage !== 'undefined') {
    const existing = readUserAuditLog();
    try {
      localStorage.setItem(LOCAL_USER_AUDIT_KEY, JSON.stringify([full, ...existing].slice(0, 60)));
    } catch {
      // ignore storage quota errors
    }
  }
  return full;
}

function seedLocalUsersFromTeam(teamMembers: TeamMember[]): ManagedUserRecord[] {
  const now = new Date().toISOString();
  return teamMembers.map((member) => ({
    id: member.id,
    fullName: member.name,
    email: member.email.toLowerCase(),
    role: mapTeamRoleToAppRole(member.role),
    isActive: member.activeOnSite !== false,
    phone: member.phone,
    lbpNumber: member.lbpNumber,
    authorityOverrides: {},
    avatarUrl: null,
    source: 'local_workspace',
    createdBy: 'System Seed',
    createdAt: now,
    updatedAt: now
  }));
}

function readLocalManagedUsers(teamMembers: TeamMember[]): ManagedUserRecord[] {
  if (typeof localStorage === 'undefined') {
    return seedLocalUsersFromTeam(teamMembers);
  }
  try {
    const raw = localStorage.getItem(LOCAL_USERS_STORAGE_KEY);
    if (!raw) {
      const seeded = seedLocalUsersFromTeam(teamMembers);
      localStorage.setItem(LOCAL_USERS_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      const seeded = seedLocalUsersFromTeam(teamMembers);
      localStorage.setItem(LOCAL_USERS_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    return parsed as ManagedUserRecord[];
  } catch {
    return seedLocalUsersFromTeam(teamMembers);
  }
}

function writeLocalManagedUsers(users: ManagedUserRecord[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_USERS_STORAGE_KEY, JSON.stringify(users));
  } catch {
    // ignore storage quota errors
  }
}

function syncTeamMemberDirectory(
  users: ManagedUserRecord[],
  existingTeam: TeamMember[],
  onUpdateTeamMembers?: (next: TeamMember[]) => void
) {
  if (!onUpdateTeamMembers) return;
  const existingByEmail = new Map(existingTeam.map((m) => [m.email.toLowerCase(), m]));
  const nextTeam: TeamMember[] = users
    .filter((u) => u.role !== 'client')
    .map((u) => {
      const prev = existingByEmail.get(u.email.toLowerCase());
      return {
        id: prev?.id || u.id,
        name: u.fullName,
        role: mapAppRoleToTeamRole(u.role),
        accessLayer:
          u.role === 'admin'
            ? 'full'
            : u.role === 'pm'
            ? 'office'
            : u.role === 'site_lead' || u.role === 'estimator'
            ? 'standard'
            : 'light',
        lbpNumber: u.lbpNumber || prev?.lbpNumber,
        phone: u.phone || prev?.phone || '',
        email: u.email,
        authority: prev?.authority || {
          canSignPS3: u.role === 'admin' || u.role === 'lbp',
          canApproveMilestones: u.role === 'admin' || u.role === 'pm' || u.role === 'lbp',
          canOrderMaterials: u.role !== 'client',
          canConductSiteMeetings: u.role === 'admin' || u.role === 'pm' || u.role === 'site_lead',
          canLogMeasures: u.role !== 'client',
          canManageSnagging: u.role !== 'client',
          canEditAuthorities: u.role === 'admin'
        },
        activeOnSite: u.isActive
      };
    });
  onUpdateTeamMembers(nextTeam);
}

function mapProfileRowToManagedUser(row: ProfileRow): ManagedUserRecord {
  return {
    id: row.id,
    fullName: row.full_name || row.email.split('@')[0],
    email: row.email,
    role: row.role_default,
    isActive: row.is_active,
    phone: row.phone || undefined,
    lbpNumber: row.lbp_number || undefined,
    authorityOverrides: normalizeAuthorityOverrides(row.authority_overrides),
    lastSignedInAt: row.last_signed_in_at || null,
    avatarUrl: row.avatar_url,
    source: 'supabase',
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export async function fetchManagedUsers(opts: {
  actorRole: AppRoleName;
  hasSupabaseSession: boolean;
  localTeamMembers: TeamMember[];
}): Promise<{
  allowed: boolean;
  users: ManagedUserRecord[];
  source: 'supabase' | 'local_workspace';
  error?: string;
}> {
  if (!canManageUsers(opts.actorRole)) {
    return {
      allowed: false,
      users: [],
      source: 'local_workspace',
      error: 'Admin role is required to view or manage workspace users.'
    };
  }

  if (isSupabaseConfigured && supabase && opts.hasSupabaseSession) {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false });

    if (!error && data) {
      return {
        allowed: true,
        users: (data as ProfileRow[]).map(mapProfileRowToManagedUser),
        source: 'supabase'
      };
    }

    return {
      allowed: true,
      users: readLocalManagedUsers(opts.localTeamMembers),
      source: 'local_workspace',
      error: error?.message
    };
  }

  return {
    allowed: true,
    users: readLocalManagedUsers(opts.localTeamMembers),
    source: 'local_workspace'
  };
}

export async function createManagedUser(opts: {
  actorRole: AppRoleName;
  actorName: string;
  hasSupabaseSession: boolean;
  fullName: string;
  email: string;
  role: AppRoleName;
  phone?: string;
  lbpNumber?: string;
  localTeamMembers: TeamMember[];
  onUpdateTeamMembers?: (next: TeamMember[]) => void;
}): Promise<{
  ok: boolean;
  user?: ManagedUserRecord;
  invite?: StaffInviteRecord;
  emailSent?: boolean;
  error?: string;
  requiresServiceKey?: boolean;
}> {
  if (!canManageUsers(opts.actorRole)) {
    return { ok: false, error: 'Only Admins can create workspace users.' };
  }

  const cleanName = opts.fullName.trim();
  const cleanEmail = opts.email.trim().toLowerCase();

  if (!cleanName) {
    return { ok: false, error: 'Full name is required.' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, error: 'Enter a valid email address.' };
  }
  if (!isValidAppRole(opts.role)) {
    return { ok: false, error: 'Select a valid role.' };
  }

  if (isSupabaseConfigured && supabase && opts.hasSupabaseSession) {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    const actorId = sessionData.session?.user?.id || null;
    if (!token) {
      return { ok: false, error: 'Your Supabase session expired. Please sign in again.' };
    }

    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          fullName: cleanName,
          email: cleanEmail,
          role: opts.role,
          phone: opts.phone?.trim() || undefined,
          lbpNumber: opts.lbpNumber?.trim() || undefined
        })
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        user?: ProfileRow;
        error?: string;
        requiresServiceKey?: boolean;
        emailSent?: boolean;
      };

      if (!res.ok || !payload.ok || !payload.user) {
        // No service key: keep the invite path open by saving the invite for
        // the Admin to copy and send. The person claims it when they sign in.
        if (payload.requiresServiceKey || res.status === 503) {
          const inviteRes = await createStaffInvite({
            fullName: cleanName,
            email: cleanEmail,
            role: opts.role,
            phone: opts.phone,
            lbpNumber: opts.lbpNumber,
            actorId,
            hasSupabaseSession: Boolean(opts.hasSupabaseSession)
          });
          if (!inviteRes.ok || !inviteRes.invite) {
            return {
              ok: false,
              error: inviteRes.error || 'Unable to save the invite.'
            };
          }
          appendUserAuditEntry({
            action: 'user_created',
            targetEmail: inviteRes.invite.email,
            targetName: inviteRes.invite.fullName,
            actorName: opts.actorName,
            summary: `Invite ready for ${inviteRes.invite.fullName} as ${ROLE_LABELS[inviteRes.invite.role]}`
          });
          return { ok: true, invite: inviteRes.invite, emailSent: false };
        }

        return {
          ok: false,
          error: payload.error || 'Unable to create user account on server.',
          requiresServiceKey: payload.requiresServiceKey
        };
      }

      const created = mapProfileRowToManagedUser(payload.user);
      appendUserAuditEntry({
        action: 'user_created',
        targetEmail: created.email,
        targetName: created.fullName,
        actorName: opts.actorName,
        summary: `Invited ${created.fullName} as ${ROLE_LABELS[created.role]}`
      });
      return { ok: true, user: created, emailSent: payload.emailSent !== false };
    } catch {
      return { ok: false, error: 'Network error communicating with admin user service.' };
    }
  }

  // Local workspace fallback mode
  const existing = readLocalManagedUsers(opts.localTeamMembers);
  if (existing.some((u) => u.email.toLowerCase() === cleanEmail)) {
    return { ok: false, error: `A workspace user with email ${cleanEmail} already exists.` };
  }

  const now = new Date().toISOString();
  const created: ManagedUserRecord = {
    id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    fullName: cleanName,
    email: cleanEmail,
    role: opts.role,
    isActive: true,
    phone: opts.phone?.trim() || undefined,
    lbpNumber: opts.lbpNumber?.trim() || undefined,
    authorityOverrides: {},
    avatarUrl: null,
    source: 'local_workspace',
    createdBy: opts.actorName,
    createdAt: now,
    updatedAt: now
  };

  const nextUsers = [created, ...existing];
  writeLocalManagedUsers(nextUsers);
  syncTeamMemberDirectory(nextUsers, opts.localTeamMembers, opts.onUpdateTeamMembers);

  appendUserAuditEntry({
    action: 'user_created',
    targetEmail: created.email,
    targetName: created.fullName,
    actorName: opts.actorName,
    summary: `Created ${created.fullName} (${ROLE_LABELS[created.role]})`
  });

  return { ok: true, user: created };
}

export async function updateManagedUserRole(opts: {
  actorRole: AppRoleName;
  actorId?: string | null;
  actorName: string;
  hasSupabaseSession: boolean;
  targetUser: ManagedUserRecord;
  nextRole: AppRoleName;
  localTeamMembers: TeamMember[];
  onUpdateTeamMembers?: (next: TeamMember[]) => void;
}): Promise<{ ok: boolean; user?: ManagedUserRecord; error?: string }> {
  if (!canManageUsers(opts.actorRole)) {
    return { ok: false, error: 'Only Admins can assign or change user roles.' };
  }
  if (!isValidAppRole(opts.nextRole)) {
    return { ok: false, error: 'Invalid role selected.' };
  }
  if (opts.actorId && opts.targetUser.id === opts.actorId && opts.nextRole !== 'admin') {
    return { ok: false, error: 'You cannot downgrade your own active Admin account.' };
  }

  if (
    isSupabaseConfigured &&
    supabase &&
    opts.hasSupabaseSession &&
    opts.targetUser.source === 'supabase'
  ) {
    const { data, error } = await supabase
      .from('profiles')
      .update({ role_default: opts.nextRole, authority_overrides: {} })
      .eq('id', opts.targetUser.id)
      .select('*')
      .single();

    if (error || !data) {
      return { ok: false, error: error?.message || 'Unable to update user role in database.' };
    }

    const updated = mapProfileRowToManagedUser(data as ProfileRow);
    appendUserAuditEntry({
      action: 'role_updated',
      targetEmail: updated.email,
      targetName: updated.fullName,
      actorName: opts.actorName,
      summary: `Role changed ${ROLE_LABELS[opts.targetUser.role]} -> ${ROLE_LABELS[opts.nextRole]}`
    });
    return { ok: true, user: updated };
  }

  const existing = readLocalManagedUsers(opts.localTeamMembers);
  const now = new Date().toISOString();
  let updatedRecord: ManagedUserRecord | undefined;
  const nextUsers = existing.map((u) => {
    if (u.id === opts.targetUser.id) {
      updatedRecord = {
        ...u,
        role: opts.nextRole,
        authorityOverrides: {},
        updatedAt: now
      };
      return updatedRecord;
    }
    return u;
  });

  if (!updatedRecord) {
    return { ok: false, error: 'User record not found.' };
  }

  writeLocalManagedUsers(nextUsers);
  syncTeamMemberDirectory(nextUsers, opts.localTeamMembers, opts.onUpdateTeamMembers);

  appendUserAuditEntry({
    action: 'role_updated',
    targetEmail: updatedRecord.email,
    targetName: updatedRecord.fullName,
    actorName: opts.actorName,
    summary: `Role changed ${ROLE_LABELS[opts.targetUser.role]} -> ${ROLE_LABELS[opts.nextRole]}`
  });

  return { ok: true, user: updatedRecord };
}

export async function updateManagedUserAuthority(opts: {
  actorRole: AppRoleName;
  actorId?: string | null;
  actorName: string;
  hasSupabaseSession: boolean;
  targetUser: ManagedUserRecord;
  nextOverrides: TeamAuthorityOverrides;
  localTeamMembers: TeamMember[];
  onUpdateTeamMembers?: (next: TeamMember[]) => void;
}): Promise<{ ok: boolean; user?: ManagedUserRecord; error?: string }> {
  if (!canManageUsers(opts.actorRole)) {
    return { ok: false, error: 'Only Admins can change personal authority.' };
  }
  if (opts.targetUser.role === 'client') {
    return { ok: false, error: 'Client access is fixed and cannot be changed.' };
  }

  const cleanOverrides = normalizeAuthorityOverrides(opts.nextOverrides);

  if (
    isSupabaseConfigured &&
    supabase &&
    opts.hasSupabaseSession &&
    opts.targetUser.source === 'supabase'
  ) {
    const { data, error } = await supabase
      .from('profiles')
      .update({ authority_overrides: cleanOverrides })
      .eq('id', opts.targetUser.id)
      .select('*')
      .single();

    if (error || !data) {
      return { ok: false, error: error?.message || 'Unable to save personal authority.' };
    }

    const updated = mapProfileRowToManagedUser(data as ProfileRow);
    const count = Object.keys(cleanOverrides).length;
    appendUserAuditEntry({
      action: 'authority_updated',
      targetEmail: updated.email,
      targetName: updated.fullName,
      actorName: opts.actorName,
      summary:
        count === 0
          ? 'Personal switches reset to role defaults'
          : `Personal switches changed (${count} override${count === 1 ? '' : 's'})`
    });
    return { ok: true, user: updated };
  }

  const existing = readLocalManagedUsers(opts.localTeamMembers);
  const now = new Date().toISOString();
  let updatedRecord: ManagedUserRecord | undefined;
  const nextUsers = existing.map((u) => {
    if (u.id === opts.targetUser.id) {
      updatedRecord = {
        ...u,
        authorityOverrides: cleanOverrides,
        updatedAt: now
      };
      return updatedRecord;
    }
    return u;
  });

  if (!updatedRecord) {
    return { ok: false, error: 'User record not found.' };
  }

  writeLocalManagedUsers(nextUsers);
  syncTeamMemberDirectory(nextUsers, opts.localTeamMembers, opts.onUpdateTeamMembers);

  const count = Object.keys(cleanOverrides).length;
  appendUserAuditEntry({
    action: 'authority_updated',
    targetEmail: updatedRecord.email,
    targetName: updatedRecord.fullName,
    actorName: opts.actorName,
    summary:
      count === 0
        ? 'Personal switches reset to role defaults'
        : `Personal switches changed (${count} override${count === 1 ? '' : 's'})`
  });

  return { ok: true, user: updatedRecord };
}

export async function toggleManagedUserActive(opts: {
  actorRole: AppRoleName;
  actorId?: string | null;
  actorName: string;
  hasSupabaseSession: boolean;
  targetUser: ManagedUserRecord;
  nextActive: boolean;
  localTeamMembers: TeamMember[];
  onUpdateTeamMembers?: (next: TeamMember[]) => void;
}): Promise<{ ok: boolean; user?: ManagedUserRecord; error?: string }> {
  if (!canManageUsers(opts.actorRole)) {
    return { ok: false, error: 'Only Admins can activate or deactivate users.' };
  }
  if (opts.actorId && opts.targetUser.id === opts.actorId && !opts.nextActive) {
    return { ok: false, error: 'You cannot deactivate your own active Admin account.' };
  }

  if (
    isSupabaseConfigured &&
    supabase &&
    opts.hasSupabaseSession &&
    opts.targetUser.source === 'supabase'
  ) {
    const { data, error } = await supabase
      .from('profiles')
      .update({ is_active: opts.nextActive })
      .eq('id', opts.targetUser.id)
      .select('*')
      .single();

    if (error || !data) {
      return {
        ok: false,
        error: error?.message || 'Unable to update user active status in database.'
      };
    }

    const updated = mapProfileRowToManagedUser(data as ProfileRow);
    appendUserAuditEntry({
      action: 'status_toggled',
      targetEmail: updated.email,
      targetName: updated.fullName,
      actorName: opts.actorName,
      summary: opts.nextActive ? 'Account activated' : 'Account deactivated'
    });
    return { ok: true, user: updated };
  }

  const existing = readLocalManagedUsers(opts.localTeamMembers);
  const now = new Date().toISOString();
  let updatedRecord: ManagedUserRecord | undefined;
  const nextUsers = existing.map((u) => {
    if (u.id === opts.targetUser.id) {
      updatedRecord = { ...u, isActive: opts.nextActive, updatedAt: now };
      return updatedRecord;
    }
    return u;
  });

  if (!updatedRecord) {
    return { ok: false, error: 'User record not found.' };
  }

  writeLocalManagedUsers(nextUsers);
  syncTeamMemberDirectory(nextUsers, opts.localTeamMembers, opts.onUpdateTeamMembers);

  appendUserAuditEntry({
    action: 'status_toggled',
    targetEmail: updatedRecord.email,
    targetName: updatedRecord.fullName,
    actorName: opts.actorName,
    summary: opts.nextActive ? 'Account activated' : 'Account deactivated'
  });

  return { ok: true, user: updatedRecord };
}
