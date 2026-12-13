import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  History,
  KeyRound,
  Plus,
  Search,
  ShieldAlert,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  X
} from 'lucide-react';
import { TeamMember } from '../types/crm';
import { AppRoleName } from '../types/database';
import { useAuth } from '../contexts/AuthContext';
import {
  ASSIGNABLE_ROLES,
  canManageUsers,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS
} from '../lib/authority';
import {
  createManagedUser,
  fetchManagedUsers,
  ManagedUserRecord,
  readUserAuditLog,
  toggleManagedUserActive,
  updateManagedUserRole,
  UserAuditEntry
} from '../lib/adminUsers';

interface AdminUsersPageProps {
  teamMembers: TeamMember[];
  onUpdateTeamMembers: (members: TeamMember[]) => void;
  onReturnToJobs?: () => void;
  onOpenMcpKeys?: () => void;
}

export const AdminUsersPage: React.FC<AdminUsersPageProps> = ({
  teamMembers,
  onUpdateTeamMembers,
  onReturnToJobs,
  onOpenMcpKeys
}) => {
  const { activeRole, profile, supabaseUser, isLocalFallbackMode } = useAuth();
  const isAllowed = canManageUsers(activeRole);
  const hasSupabaseSession = Boolean(supabaseUser && !isLocalFallbackMode);
  const actorName = profile?.full_name || 'Admin';
  const actorId = supabaseUser?.id || profile?.id || null;

  const [users, setUsers] = useState<ManagedUserRecord[]>([]);
  const [auditEntries, setAuditEntries] = useState<UserAuditEntry[]>(() => readUserAuditLog());
  const [dataSource, setDataSource] = useState<'supabase' | 'local_workspace'>('local_workspace');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<AppRoleName | 'all'>('all');
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  // Add / Invite Modal state
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<AppRoleName>('estimator');
  const [invitePhone, setInvitePhone] = useState('');
  const [inviteLbp, setInviteLbp] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  const loadDirectory = useCallback(async () => {
    if (!isAllowed) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const res = await fetchManagedUsers({
      actorRole: activeRole,
      hasSupabaseSession,
      localTeamMembers: teamMembers
    });
    setUsers(res.users);
    setDataSource(res.source);
    setAuditEntries(readUserAuditLog());
    setLoading(false);
  }, [isAllowed, activeRole, hasSupabaseSession, teamMembers]);

  useEffect(() => {
    loadDirectory();
  }, [loadDirectory]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        ROLE_LABELS[u.role].toLowerCase().includes(q)
      );
    });
  }, [users, search, roleFilter]);

  const activeCount = users.filter((u) => u.isActive).length;
  const adminCount = users.filter((u) => u.role === 'admin' && u.isActive).length;

  if (!isAllowed) {
    return (
      <div className="max-w-xl mx-auto mt-12 bg-white border border-slate-200 rounded-xl p-6 text-center space-y-3">
        <div className="w-10 h-10 rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-5 h-5 text-rose-600" />
        </div>
        <h1 className="text-lg font-bold text-slate-900">Admin Access Required</h1>
        <p className="text-xs text-slate-600 leading-relaxed">
          Your active role ({ROLE_LABELS[activeRole]}) does not have permission to manage workspace
          users or assign roles.
        </p>
        {onReturnToJobs && (
          <button
            type="button"
            onClick={onReturnToJobs}
            className="mt-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
          >
            Return to Jobs
          </button>
        )}
      </div>
    );
  }

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteBusy(true);
    setInviteError(null);

    const res = await createManagedUser({
      actorRole: activeRole,
      actorName,
      hasSupabaseSession,
      fullName: inviteName,
      email: inviteEmail,
      role: inviteRole,
      phone: invitePhone,
      lbpNumber: inviteLbp,
      localTeamMembers: teamMembers,
      onUpdateTeamMembers
    });

    setInviteBusy(false);

    if (!res.ok || !res.user) {
      setInviteError(res.error || 'Unable to create user.');
      return;
    }

    setUsers((prev) => [res.user!, ...prev]);
    setAuditEntries(readUserAuditLog());
    setIsInviteOpen(false);
    setInviteName('');
    setInviteEmail('');
    setInviteRole('estimator');
    setInvitePhone('');
    setInviteLbp('');
    setBanner({
      type: 'ok',
      text: `${res.user.fullName} added as ${ROLE_LABELS[res.user.role]}.`
    });
  };

  const handleRoleChange = async (user: ManagedUserRecord, nextRole: AppRoleName) => {
    if (user.role === nextRole) return;
    setBusyUserId(user.id);
    setBanner(null);

    const res = await updateManagedUserRole({
      actorRole: activeRole,
      actorId,
      actorName,
      hasSupabaseSession,
      targetUser: user,
      nextRole,
      localTeamMembers: teamMembers,
      onUpdateTeamMembers
    });

    setBusyUserId(null);

    if (!res.ok || !res.user) {
      setBanner({ type: 'err', text: res.error || 'Unable to update role.' });
      return;
    }

    setUsers((prev) => prev.map((u) => (u.id === res.user!.id ? res.user! : u)));
    setAuditEntries(readUserAuditLog());
    setBanner({
      type: 'ok',
      text: `${res.user.fullName} updated to ${ROLE_LABELS[res.user.role]}.`
    });
  };

  const handleToggleActive = async (user: ManagedUserRecord) => {
    setBusyUserId(user.id);
    setBanner(null);

    const res = await toggleManagedUserActive({
      actorRole: activeRole,
      actorId,
      actorName,
      hasSupabaseSession,
      targetUser: user,
      nextActive: !user.isActive,
      localTeamMembers: teamMembers,
      onUpdateTeamMembers
    });

    setBusyUserId(null);

    if (!res.ok || !res.user) {
      setBanner({ type: 'err', text: res.error || 'Unable to change user status.' });
      return;
    }

    setUsers((prev) => prev.map((u) => (u.id === res.user!.id ? res.user! : u)));
    setAuditEntries(readUserAuditLog());
    setBanner({
      type: 'ok',
      text: `${res.user.fullName} is now ${res.user.isActive ? 'Active' : 'Inactive'}.`
    });
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-8">
      {/* Admin Sub-Nav Tabs */}
      {onOpenMcpKeys && (
        <div className="flex items-center gap-1 border-b border-slate-200 text-xs font-semibold">
          <span className="inline-flex items-center gap-1.5 px-3 py-2 text-sky-700 border-b-2 border-sky-700">
            <Users className="w-3.5 h-3.5" />
            <span>Users &amp; Roles</span>
          </span>
          <button
            type="button"
            onClick={onOpenMcpKeys}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-slate-600 hover:text-slate-900 border-b-2 border-transparent cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>MCP API Keys</span>
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Users &amp; Role Access
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5 tabular-nums">
            {users.length} members · {activeCount} active · {adminCount} admins ·{' '}
            {dataSource === 'supabase' ? 'Supabase Directory' : 'Workspace Directory'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setInviteError(null);
            setIsInviteOpen(true);
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add User</span>
        </button>
      </div>

      {banner && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 ${
            banner.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-current opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Search & Filter */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by name, email, or role..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 focus:border-slate-900 rounded-lg text-slate-900 focus:outline-none"
          />
        </div>

        <select
          aria-label="Filter by role"
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as AppRoleName | 'all')}
          className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700 cursor-pointer"
        >
          <option value="all">All Roles</option>
          {ASSIGNABLE_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
      </div>

      {/* Users Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">User</th>
                <th className="py-3 px-4">Email</th>
                <th className="py-3 px-4">Assigned Role</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    Loading workspace users...
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    No matching users found.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const isSelf = Boolean(actorId && u.id === actorId);
                  const isBusy = busyUserId === u.id;
                  const initials = u.fullName
                    .split(' ')
                    .filter(Boolean)
                    .map((p) => p[0])
                    .join('')
                    .slice(0, 2)
                    .toUpperCase();

                  return (
                    <tr key={u.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="w-7 h-7 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center font-semibold text-slate-700 text-[11px] shrink-0">
                            {initials}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 truncate">
                              {u.fullName}
                              {isSelf && (
                                <span className="ml-1.5 text-[10px] font-medium text-sky-700">
                                  (You)
                                </span>
                              )}
                            </div>
                            {(u.lbpNumber || u.phone) && (
                              <div className="text-[11px] text-slate-400 truncate">
                                {[u.lbpNumber, u.phone].filter(Boolean).join(' · ')}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4 font-mono text-[11px] text-slate-600">{u.email}</td>

                      <td className="py-3 px-4">
                        <select
                          aria-label={`Role for ${u.fullName}`}
                          value={u.role}
                          disabled={isBusy || isSelf}
                          onChange={(e) => handleRoleChange(u, e.target.value as AppRoleName)}
                          className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-md text-slate-800 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                        >
                          {ASSIGNABLE_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {ROLE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="py-3 px-4">
                        <span
                          className={`text-xs font-semibold ${
                            u.isActive ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {u.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          disabled={isBusy || isSelf}
                          onClick={() => handleToggleActive(u)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                        >
                          {u.isActive ? (
                            <>
                              <UserX className="w-3 h-3 text-slate-500" />
                              <span>Deactivate</span>
                            </>
                          ) : (
                            <>
                              <UserCheck className="w-3 h-3 text-emerald-600" />
                              <span>Activate</span>
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Trail */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <History className="w-4 h-4 text-slate-500" />
          <h2 className="text-sm font-bold text-slate-900">User &amp; Role Audit Log</h2>
        </div>

        {auditEntries.length === 0 ? (
          <p className="text-xs text-slate-400">
            Role changes, user additions, and status updates appear here.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {auditEntries.slice(0, 8).map((ev) => (
              <div
                key={ev.id}
                className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
              >
                <div className="text-slate-700">
                  <strong className="font-semibold text-slate-900">{ev.targetName}</strong>{' '}
                  <span className="text-slate-400">({ev.targetEmail})</span> · {ev.summary}
                </div>
                <div className="text-[11px] text-slate-400 font-mono tabular-nums shrink-0">
                  {ev.actorName} ·{' '}
                  {new Date(ev.timestamp).toLocaleString('en-NZ', {
                    dateStyle: 'short',
                    timeStyle: 'short'
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Add / Invite User Modal */}
      {isInviteOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-2xs flex items-center justify-center p-4"
          onClick={() => setIsInviteOpen(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl shadow-2xl max-w-md w-full p-5 sm:p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-sky-700" />
                <h2 className="text-sm font-bold text-slate-900">
                  {hasSupabaseSession ? 'Invite Workspace User' : 'Add Team User'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsInviteOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer p-1"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleInviteSubmit} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="e.g. Sam Taylor"
                  className="w-full px-3 py-2 bg-white border border-slate-200 focus:border-slate-900 rounded-lg text-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="sam@archtech.co.nz"
                  className="w-full px-3 py-2 bg-white border border-slate-200 focus:border-slate-900 rounded-lg text-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Role &amp; Access</label>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as AppRoleName)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 cursor-pointer"
                >
                  {ASSIGNABLE_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500 mt-1">{ROLE_DESCRIPTIONS[inviteRole]}</p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Phone (optional)
                  </label>
                  <input
                    type="tel"
                    value={invitePhone}
                    onChange={(e) => setInvitePhone(e.target.value)}
                    placeholder="+64 21..."
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    LBP # (optional)
                  </label>
                  <input
                    type="text"
                    value={inviteLbp}
                    onChange={(e) => setInviteLbp(e.target.value)}
                    placeholder="BP 134821"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900"
                  />
                </div>
              </div>

              {inviteError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{inviteError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsInviteOpen(false)}
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={inviteBusy}
                  className="px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  {inviteBusy
                    ? 'Saving...'
                    : hasSupabaseSession
                    ? 'Send Invite & Create'
                    : 'Create User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
