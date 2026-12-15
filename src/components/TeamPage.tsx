import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronRight,
  History,
  Mail,
  Phone,
  Plus,
  Search,
  ShieldAlert,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  X
} from 'lucide-react';
import { Project, TeamMember } from '../types/crm';
import { AppRoleName } from '../types/database';
import { useAuth } from '../contexts/AuthContext';
import { canManageCrews, canManageUsers } from '../lib/authority';
import { CrewManagerSheet } from './CrewManagerSheet';
import type { DirectoryPerson } from '../lib/teamTypes';
import { useCrews } from '../hooks/useCrews';
import { formatShortDate, getPersonJobSummary } from '../lib/jobAssignments';
import {
  getRoleAccess,
  getTeamRoleLabel,
  TEAM_ROLE_ORDER
} from '../lib/teamAccess';
import {
  countAuthorityOverrides,
  getRoleAuthorityDefaults,
  normalizeAuthorityOverrides,
  resolveAuthority,
  TEAM_AUTHORITY_SWITCHES,
  TeamAuthorityKey,
  withAuthorityOverride
} from '../lib/teamAuthority';
import {
  createManagedUser,
  fetchManagedUsers,
  ManagedUserRecord,
  readUserAuditLog,
  toggleManagedUserActive,
  updateManagedUserAuthority,
  updateManagedUserRole,
  UserAuditEntry
} from '../lib/adminUsers';

interface TeamPageProps {
  teamMembers: TeamMember[];
  projects: Project[];
  onUpdateTeamMembers: (members: TeamMember[]) => void;
  onReturnToJobs?: () => void;
}

function initialsFor(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function formatAuditTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-NZ', { dateStyle: 'short', timeStyle: 'short' });
}

export const TeamPage: React.FC<TeamPageProps> = ({
  teamMembers,
  projects,
  onUpdateTeamMembers,
  onReturnToJobs
}) => {
  const { activeRole, profile, supabaseUser, isLocalFallbackMode, authorityOverrides } = useAuth();
  const { crews, addCrew, editCrew, removeCrew } = useCrews();
  const today = new Date().toISOString().slice(0, 10);
  const isAllowed =
    canManageUsers(activeRole) &&
    resolveAuthority(activeRole, authorityOverrides).manageSettings;
  const canManageCrewsByRole = canManageCrews(activeRole);
  const [showCrewManager, setShowCrewManager] = useState(false);
  const hasSupabaseSession = Boolean(supabaseUser && !isLocalFallbackMode);
  const actorName = profile?.full_name || 'Admin';
  const actorId = supabaseUser?.id || profile?.id || null;

  const [users, setUsers] = useState<ManagedUserRecord[]>([]);
  const [auditEntries, setAuditEntries] = useState<UserAuditEntry[]>(() => readUserAuditLog());
  const [dataSource, setDataSource] = useState<'supabase' | 'local_workspace'>('local_workspace');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [selectedUser, setSelectedUser] = useState<ManagedUserRecord | null>(null);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const [authorityBusy, setAuthorityBusy] = useState(false);
  const [authorityError, setAuthorityError] = useState<string | null>(null);

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addName, setAddName] = useState('');
  const [addEmail, setAddEmail] = useState('');
  const [addRole, setAddRole] = useState<AppRoleName>('estimator');
  const [addPhone, setAddPhone] = useState('');
  const [addLbp, setAddLbp] = useState('');
  const [addBusy, setAddBusy] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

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
    const query = search.trim().toLowerCase();
    const list = query
      ? users.filter((user) => {
          const haystack = [
            user.fullName,
            user.email,
            user.phone || '',
            getTeamRoleLabel(user.role)
          ]
            .join(' ')
            .toLowerCase();
          return haystack.includes(query);
        })
      : users;
    return [...list].sort((a, b) => {
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      return a.fullName.localeCompare(b.fullName);
    });
  }, [users, search]);

  const activeCount = users.filter((user) => user.isActive).length;
  const selectedAccess = selectedUser ? getRoleAccess(selectedUser.role) : null;
  const selectedDefaults = selectedUser ? getRoleAuthorityDefaults(selectedUser.role) : null;
  const selectedOverrides = selectedUser
    ? normalizeAuthorityOverrides(selectedUser.authorityOverrides)
    : {};
  const selectedAuthority = selectedUser
    ? resolveAuthority(selectedUser.role, selectedOverrides)
    : null;
  const selectedOverrideCount = selectedUser
    ? countAuthorityOverrides(selectedUser.role, selectedOverrides)
    : 0;
  const selectedJobSummary = selectedUser
    ? getPersonJobSummary(selectedUser.id, projects, crews, today)
    : { jobs: [], nextDate: null };
  const isSelf = Boolean(
    selectedUser &&
      ((actorId && selectedUser.id === actorId) ||
        (profile?.email &&
          selectedUser.email.toLowerCase() === profile.email.toLowerCase()))
  );

  if (!isAllowed) {
    return (
      <div className="max-w-xl mx-auto mt-12 bg-white border border-slate-200 rounded-xl p-6 text-center space-y-3">
        <div className="w-10 h-10 rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-5 h-5 text-rose-600" />
        </div>
        <h1 className="text-lg font-bold text-slate-900">Owner or Admin access required</h1>
        <p className="text-xs text-slate-600 leading-relaxed">
          Your role cannot see or change the team.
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

  const handleAddSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setAddBusy(true);
    setAddError(null);

    const res = await createManagedUser({
      actorRole: activeRole,
      actorName,
      hasSupabaseSession,
      fullName: addName,
      email: addEmail,
      role: addRole,
      phone: addPhone,
      lbpNumber: addLbp,
      localTeamMembers: teamMembers,
      onUpdateTeamMembers
    });

    setAddBusy(false);

    if (!res.ok || !res.user) {
      setAddError(res.error || 'Unable to add this person.');
      return;
    }

    setUsers((prev) => [res.user!, ...prev]);
    setAuditEntries(readUserAuditLog());
    setIsAddOpen(false);
    setAddName('');
    setAddEmail('');
    setAddRole('estimator');
    setAddPhone('');
    setAddLbp('');
    setBanner({
      type: 'ok',
      text: hasSupabaseSession
        ? `Invite sent to ${res.user.email}.`
        : `${res.user.fullName} added on this device.`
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
      setBanner({ type: 'err', text: res.error || 'Unable to change the role.' });
      return;
    }

    setUsers((prev) => prev.map((item) => (item.id === res.user!.id ? res.user! : item)));
    setSelectedUser((prev) => (prev && prev.id === res.user!.id ? res.user! : prev));
    setAuditEntries(readUserAuditLog());
    setBanner({
      type: 'ok',
      text: `${res.user.fullName} is now ${getTeamRoleLabel(res.user.role)}.`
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
      setBanner({ type: 'err', text: res.error || 'Unable to change the status.' });
      return;
    }

    setUsers((prev) => prev.map((item) => (item.id === res.user!.id ? res.user! : item)));
    setSelectedUser((prev) => (prev && prev.id === res.user!.id ? res.user! : prev));
    setConfirmDeactivate(false);
    setAuditEntries(readUserAuditLog());
    setBanner({
      type: 'ok',
      text: `${res.user.fullName} is now ${res.user.isActive ? 'active' : 'not active'}.`
    });
  };

  const handleAuthorityChange = async (key: TeamAuthorityKey, value: boolean) => {
    if (!selectedUser || authorityBusy) return;
    const nextOverrides = withAuthorityOverride(selectedUser.role, selectedOverrides, key, value);
    setAuthorityBusy(true);
    setAuthorityError(null);

    const res = await updateManagedUserAuthority({
      actorRole: activeRole,
      actorId,
      actorName,
      hasSupabaseSession,
      targetUser: selectedUser,
      nextOverrides,
      localTeamMembers: teamMembers,
      onUpdateTeamMembers
    });

    setAuthorityBusy(false);

    if (!res.ok || !res.user) {
      setAuthorityError(res.error || 'Unable to save this switch.');
      return;
    }

    setUsers((prev) => prev.map((item) => (item.id === res.user!.id ? res.user! : item)));
    setSelectedUser(res.user!);
    setAuditEntries(readUserAuditLog());
  };

  const handleAuthorityReset = async () => {
    if (!selectedUser || authorityBusy) return;
    setAuthorityBusy(true);
    setAuthorityError(null);

    const res = await updateManagedUserAuthority({
      actorRole: activeRole,
      actorId,
      actorName,
      hasSupabaseSession,
      targetUser: selectedUser,
      nextOverrides: {},
      localTeamMembers: teamMembers,
      onUpdateTeamMembers
    });

    setAuthorityBusy(false);

    if (!res.ok || !res.user) {
      setAuthorityError(res.error || 'Unable to reset these switches.');
      return;
    }

    setUsers((prev) => prev.map((item) => (item.id === res.user!.id ? res.user! : item)));
    setSelectedUser(res.user!);
    setAuditEntries(readUserAuditLog());
  };

  return (
    <div className="max-w-3xl mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-slate-500 shrink-0" />
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">Team</h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-500 mt-1 tabular-nums">
            {users.length} {users.length === 1 ? 'person' : 'people'} · {activeCount} active
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {dataSource === 'supabase' ? 'Company directory' : 'This device only'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setAddError(null);
            setIsAddOpen(true);
          }}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Add person</span>
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
            <Users className="w-4 h-4 text-slate-600" />
          </span>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 tabular-nums">
              {crews.length} {crews.length === 1 ? 'crew' : 'crews'}
            </div>
            <p className="text-[11px] text-slate-500 truncate">
              {crews.length > 0
                ? crews.map((crew) => crew.name).join(', ')
                : 'Plain named groups for job assignments.'}
            </p>
          </div>
        </div>
        {canManageCrewsByRole && (
          <button
            type="button"
            onClick={() => setShowCrewManager(true)}
            className="min-h-[40px] px-3 rounded-lg border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer shrink-0"
          >
            {crews.length > 0 ? 'Manage crews' : 'Add crew'}
          </button>
        )}
      </div>

      {banner && (
        <div
          className={`px-3.5 py-2.5 rounded-lg border text-xs flex items-start justify-between gap-2 ${
            banner.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-current opacity-70 hover:opacity-100 cursor-pointer shrink-0"
            aria-label="Dismiss message"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search name, email, phone or role"
          aria-label="Search team"
          className="w-full min-h-[46px] pl-9 pr-3 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-slate-800"
        />
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-400">
          Loading team...
        </div>
      ) : filteredUsers.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-800">
            {users.length === 0 ? 'No people yet' : 'No match'}
          </p>
          <p className="text-xs text-slate-500">
            {users.length === 0
              ? 'Add the first person to give them a role and access.'
              : 'Try a different name, email or role.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {filteredUsers.map((user) => {
            const access = getRoleAccess(user.role);
            const jobSummary = getPersonJobSummary(user.id, projects, crews, today);
            return (
              <button
                key={user.id}
                type="button"
                onClick={() => {
                  setSelectedUser(user);
                  setConfirmDeactivate(false);
                  setAuthorityError(null);
                }}
                className="w-full min-h-[92px] text-left bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-3.5 flex items-start gap-3 cursor-pointer transition-colors"
              >
                <span className="w-10 h-10 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center font-semibold text-slate-700 text-xs shrink-0">
                  {initialsFor(user.fullName)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-slate-900 truncate">
                      {user.fullName}
                    </span>
                    <span
                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full border ${
                        user.isActive
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                          : 'bg-slate-50 border-slate-200 text-slate-500'
                      }`}
                    >
                      {user.isActive ? 'Active' : 'Not active'}
                    </span>
                  </span>
                  <span className="block text-xs font-medium text-sky-800 mt-0.5">
                    {getTeamRoleLabel(user.role)}
                  </span>
                  <span className="block text-[11px] text-slate-500 truncate mt-1">
                    {user.email}
                    {user.phone ? ` · ${user.phone}` : ''}
                  </span>
                  <span className="block text-[11px] text-slate-500 mt-1">
                    Can see: {access.summary}
                  </span>
                  <span className="block text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    {jobSummary.jobs.length > 0
                      ? `${jobSummary.jobs.length} open ${jobSummary.jobs.length === 1 ? 'job' : 'jobs'} · ${
                          jobSummary.nextDate
                            ? `Next ${formatShortDate(jobSummary.nextDate)}`
                            : 'No next date'
                        }`
                      : 'No open jobs'}
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
              </button>
            );
          })}
        </div>
      )}

      <details className="bg-white border border-slate-200 rounded-xl p-3.5">
        <summary className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 min-h-[32px]">
          <History className="w-4 h-4 text-slate-500" />
          Recent changes
        </summary>
        {auditEntries.length === 0 ? (
          <p className="text-xs text-slate-400 mt-2">
            Role changes, new people and status changes appear here.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 mt-2">
            {auditEntries.slice(0, 8).map((entry) => (
              <div key={entry.id} className="py-2 text-xs">
                <div className="text-slate-700">
                  <strong className="font-semibold text-slate-900">{entry.targetName}</strong> ·{' '}
                  {entry.summary}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {entry.actorName} · {formatAuditTime(entry.timestamp)}
                </div>
              </div>
            ))}
          </div>
        )}
      </details>

      {selectedUser && selectedAccess && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => {
            setSelectedUser(null);
            setConfirmDeactivate(false);
          }}
        >
          <div
            className="bg-white border border-slate-200 rounded-t-2xl sm:rounded-2xl shadow-2xl w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sticky top-0 bg-white border-b border-slate-100 px-4 py-3 flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center font-semibold text-slate-700 text-xs shrink-0">
                  {initialsFor(selectedUser.fullName)}
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-slate-900 truncate">
                    {selectedUser.fullName}
                  </h2>
                  <p className="text-[11px] text-slate-500 truncate">{selectedUser.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedUser(null);
                  setConfirmDeactivate(false);
                }}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
                aria-label="Close person"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-4 text-xs">
              <div className="flex items-center justify-between gap-3">
                <span
                  className={`text-[11px] font-semibold px-2 py-1 rounded-full border ${
                    selectedUser.isActive
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : 'bg-slate-50 border-slate-200 text-slate-500'
                  }`}
                >
                  {selectedUser.isActive ? 'Active' : 'Not active'}
                </span>
                {isSelf ? (
                  <span className="text-[11px] text-slate-400">This is you</span>
                ) : (
                  <button
                    type="button"
                    disabled={busyUserId === selectedUser.id}
                    onClick={() => {
                      if (selectedUser.isActive) {
                        setConfirmDeactivate(true);
                      } else {
                        handleToggleActive(selectedUser);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                  >
                    {selectedUser.isActive ? (
                      <>
                        <UserX className="w-3.5 h-3.5" />
                        Deactivate
                      </>
                    ) : (
                      <>
                        <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                        Activate
                      </>
                    )}
                  </button>
                )}
              </div>

              {confirmDeactivate && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-2">
                  <p className="text-[11px] text-amber-900">
                    Deactivate {selectedUser.fullName}? They cannot sign in or use the app until
                    you activate them again.
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busyUserId === selectedUser.id}
                      onClick={() => handleToggleActive(selectedUser)}
                      className="min-h-[40px] px-3 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      Yes, deactivate
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeactivate(false)}
                      className="min-h-[40px] px-3 rounded-lg border border-amber-200 text-amber-900 text-[11px] font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="rounded-lg border border-slate-200 p-2.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                    <Mail className="w-3 h-3" /> Email
                  </div>
                  <div className="text-slate-800 break-all mt-1">{selectedUser.email}</div>
                </div>
                <div className="rounded-lg border border-slate-200 p-2.5">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                    <Phone className="w-3 h-3" /> Phone
                  </div>
                  <div className="text-slate-800 mt-1">{selectedUser.phone || 'Not recorded'}</div>
                </div>
              </div>

              {selectedUser.lbpNumber && (
                <div className="rounded-lg border border-slate-200 p-2.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                    LBP number
                  </div>
                  <div className="text-slate-800 mt-1">{selectedUser.lbpNumber}</div>
                </div>
              )}

              <div className="rounded-lg border border-slate-200 p-3 space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-900">
                  Open jobs and next dates
                </div>
                {selectedJobSummary.jobs.length === 0 ? (
                  <p className="text-[11px] text-slate-500">No open jobs yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {selectedJobSummary.jobs.map((job) => (
                      <div key={job.id} className="py-1.5 flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold text-slate-800 truncate">
                            {job.projectNumber}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {job.siteAddress || job.clientName}
                          </div>
                        </div>
                        <div className="text-[10px] font-semibold text-slate-600 tabular-nums shrink-0">
                          {job.nextDate ? formatShortDate(job.nextDate) : 'No date'}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="team-role"
                  className="block text-[11px] font-semibold text-slate-700 mb-1"
                >
                  Role
                </label>
                <select
                  id="team-role"
                  value={selectedUser.role}
                  disabled={busyUserId === selectedUser.id || isSelf}
                  onChange={(event) =>
                    handleRoleChange(selectedUser, event.target.value as AppRoleName)
                  }
                  className="w-full min-h-[44px] px-3 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {TEAM_ROLE_ORDER.map((role) => (
                    <option key={role} value={role}>
                      {getTeamRoleLabel(role)}
                    </option>
                  ))}
                </select>
                {isSelf && (
                  <p className="text-[11px] text-slate-400 mt-1">
                    You cannot change your own role or deactivate yourself.
                  </p>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 p-3 space-y-2">
                <div className="text-[11px] font-semibold text-slate-900">
                  What this role can see
                </div>
                <ul className="space-y-1.5">
                  {selectedAccess.canSee.map((item) => (
                    <li key={item} className="flex items-start gap-2 text-[11px] text-slate-600">
                      <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                <div className="text-[11px] font-semibold text-slate-900 pt-1">
                  What this role can change
                </div>
                <ul className="space-y-1.5">
                  {selectedAccess.canChange.map((item) => (
                    <li key={item} className="flex items-start gap-2 text-[11px] text-slate-600">
                      <Check className="w-3.5 h-3.5 text-sky-600 shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                {selectedAccess.cannot.length > 0 && (
                  <>
                    <div className="text-[11px] font-semibold text-slate-900 pt-1">
                      Not included
                    </div>
                    <ul className="space-y-1.5">
                      {selectedAccess.cannot.map((item) => (
                        <li key={item} className="flex items-start gap-2 text-[11px] text-slate-500">
                          <X className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 p-3 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-semibold text-slate-900">
                      Can do for this person
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Role defaults are filled in. Change a switch for this person only.
                    </p>
                  </div>
                  {selectedOverrideCount > 0 && selectedUser.role !== 'client' && (
                    <button
                      type="button"
                      disabled={authorityBusy}
                      onClick={() => handleAuthorityReset()}
                      className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      Reset all
                    </button>
                  )}
                </div>

                {selectedUser.role === 'client' ? (
                  <p className="text-[11px] text-slate-500 pt-1">
                    Client access is fixed. It only shows quotes and updates shared with them.
                  </p>
                ) : (
                  <>
                    <div className="divide-y divide-slate-100">
                      {TEAM_AUTHORITY_SWITCHES.map((item) => {
                        const value = selectedAuthority ? selectedAuthority[item.key] : false;
                        const roleDefault = selectedDefaults ? selectedDefaults[item.key] : false;
                        const isChanged = Boolean(
                          selectedOverrides[item.key] !== undefined &&
                            selectedOverrides[item.key] !== roleDefault
                        );
                        return (
                          <div
                            key={item.key}
                            className="py-2.5 flex items-start justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="text-[11px] font-semibold text-slate-800">
                                {item.label}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {item.description}
                              </div>
                              <div className="text-[10px] text-slate-400 mt-0.5">
                                Role default: {roleDefault ? 'On' : 'Off'}
                                {isChanged ? ' · Changed for this person' : ''}
                              </div>
                            </div>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={value}
                              aria-label={`${item.label} for ${selectedUser.fullName}`}
                              disabled={authorityBusy}
                              onClick={() => handleAuthorityChange(item.key, !value)}
                              className={`relative shrink-0 w-11 h-6 rounded-full border transition-colors cursor-pointer disabled:opacity-50 ${
                                value
                                  ? 'bg-sky-700 border-sky-700'
                                  : 'bg-slate-200 border-slate-300'
                              }`}
                            >
                              <span
                                className={`absolute left-0 top-0.5 w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${
                                  value ? 'translate-x-5' : 'translate-x-0.5'
                                }`}
                              />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                    {authorityError && (
                      <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 flex items-start gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{authorityError}</span>
                      </div>
                    )}
                    {authorityBusy && (
                      <p className="text-[11px] text-slate-400">Saving...</p>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {isAddOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setIsAddOpen(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-t-2xl sm:rounded-2xl shadow-2xl w-full sm:max-w-md max-h-[90dvh] overflow-y-auto"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sticky top-0 bg-white border-b border-slate-100 px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-sky-700" />
                <h2 className="text-sm font-bold text-slate-900">Add person</h2>
              </div>
              <button
                type="button"
                onClick={() => setIsAddOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-50 cursor-pointer"
                aria-label="Close add person"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddSubmit} className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Full name</label>
                <input
                  type="text"
                  required
                  value={addName}
                  onChange={(event) => setAddName(event.target.value)}
                  placeholder="e.g. Sam Taylor"
                  className="w-full min-h-[44px] px-3 bg-white border border-slate-200 focus:border-slate-800 rounded-lg text-sm text-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={addEmail}
                  onChange={(event) => setAddEmail(event.target.value)}
                  placeholder="name@company.co.nz"
                  className="w-full min-h-[44px] px-3 bg-white border border-slate-200 focus:border-slate-800 rounded-lg text-sm text-slate-900 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Role</label>
                <select
                  value={addRole}
                  onChange={(event) => setAddRole(event.target.value as AppRoleName)}
                  className="w-full min-h-[44px] px-3 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 cursor-pointer"
                >
                  {TEAM_ROLE_ORDER.map((role) => (
                    <option key={role} value={role}>
                      {getTeamRoleLabel(role)}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500 mt-1">
                  Can see: {getRoleAccess(addRole).summary}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Phone</label>
                  <input
                    type="tel"
                    value={addPhone}
                    onChange={(event) => setAddPhone(event.target.value)}
                    placeholder="+64 21..."
                    className="w-full min-h-[44px] px-3 bg-white border border-slate-200 rounded-lg text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">LBP number</label>
                  <input
                    type="text"
                    value={addLbp}
                    onChange={(event) => setAddLbp(event.target.value)}
                    placeholder="BP 134821"
                    className="w-full min-h-[44px] px-3 bg-white border border-slate-200 rounded-lg text-sm text-slate-900"
                  />
                </div>
              </div>

              <p className="text-[11px] text-slate-500">
                {hasSupabaseSession
                  ? 'They get an email invite from Supabase Auth. The role applies when they sign in.'
                  : 'No company session on this device. The person is added on this device only.'}
              </p>

              {addError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{addError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAddOpen(false)}
                  className="min-h-[44px] px-3.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={addBusy}
                  className="min-h-[44px] px-4 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  {addBusy ? 'Saving...' : hasSupabaseSession ? 'Send invite' : 'Add person'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <CrewManagerSheet
        open={showCrewManager}
        crews={crews}
        people={users.map(
          (user): DirectoryPerson => ({
            id: user.id,
            fullName: user.fullName,
            email: user.email,
            role: user.role,
            isActive: user.isActive,
            phone: user.phone
          })
        )}
        canManage={canManageCrewsByRole}
        onClose={() => setShowCrewManager(false)}
        onCreate={addCrew}
        onEdit={editCrew}
        onRemove={removeCrew}
      />
    </div>
  );
};
