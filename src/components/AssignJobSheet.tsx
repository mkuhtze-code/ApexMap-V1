import React, { useEffect, useMemo, useState } from 'react';
import { Check, Plus, UserPlus, Users, X } from 'lucide-react';
import type { Project, TeamMember } from '../types/crm';
import { useAuth } from '../contexts/AuthContext';
import { useCrews } from '../hooks/useCrews';
import { fetchTeamDirectory } from '../lib/teamsRepository';
import { getTeamRoleLabel } from '../lib/teamAccess';
import { formatShortDate, resolveProjectAssignment } from '../lib/jobAssignments';
import type { DirectoryPerson } from '../lib/teamTypes';
import { canManageCrews } from '../lib/authority';
import { CrewManagerSheet } from './CrewManagerSheet';

interface Props {
  project: Project;
  teamMembers: TeamMember[];
  onAssign: (next: { profileId: string | null; crewId: string | null }) => void;
  onClose: () => void;
}

function initials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export const AssignJobSheet: React.FC<Props> = ({ project, teamMembers, onAssign, onClose }) => {
  const { supabaseUser, isLocalFallbackMode, activeRole } = useAuth();
  const hasSupabaseSession = Boolean(supabaseUser && !isLocalFallbackMode);
  const { crews, addCrew, editCrew, removeCrew } = useCrews();
  const canManageCrewsByRole = canManageCrews(activeRole);
  const [showCrewManager, setShowCrewManager] = useState(false);
  const [people, setPeople] = useState<DirectoryPerson[]>([]);
  const [loading, setLoading] = useState(true);
  const [showNewCrew, setShowNewCrew] = useState(false);
  const [crewName, setCrewName] = useState('');
  const [crewMemberIds, setCrewMemberIds] = useState<string[]>([]);
  const [crewBusy, setCrewBusy] = useState(false);
  const [crewError, setCrewError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchTeamDirectory({ hasSupabaseSession, localTeamMembers: teamMembers }).then((list) => {
      if (cancelled) return;
      setPeople(list);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [hasSupabaseSession, teamMembers]);

  const staff = useMemo(
    () =>
      people
        .filter((person) => person.role !== 'client' && person.isActive)
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [people]
  );
  const current = useMemo(
    () => resolveProjectAssignment(project, people, crews),
    [project, people, crews]
  );
  const nextDate = project.installStartDate || project.deliveryDate || project.startDate || null;

  const choose = (profileId: string | null, crewId: string | null) => {
    onAssign({ profileId, crewId });
    onClose();
  };

  const toggleCrewMember = (id: string) => {
    setCrewMemberIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleCreateCrew = async (event: React.FormEvent) => {
    event.preventDefault();
    setCrewBusy(true);
    setCrewError(null);
    const res = await addCrew(crewName, crewMemberIds);
    setCrewBusy(false);
    if (!res.ok || !res.crew) {
      setCrewError(res.error || 'Unable to create the crew.');
      return;
    }
    setShowNewCrew(false);
    setCrewName('');
    setCrewMemberIds([]);
    choose(null, res.crew.id);
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-ink/65 flex items-end sm:items-center justify-center sm:p-4 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto rounded-t-lg sm:rounded-lg bg-surface border border-line "
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sticky top-0 z-10 bg-surface border-b border-line px-4 py-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-cobalt shrink-0" />
              <h2 className="text-sm font-bold text-ink">Assign job</h2>
            </div>
            <p className="text-xs text-muted mt-0.5 truncate">
              {project.projectNumber} · {project.siteAddress || project.title}
              {nextDate ? ` · ${formatShortDate(nextDate)}` : ''}
            </p>
            <p className="text-xs text-ink-2 mt-1">
              Now: <span className="font-semibold">{current.label}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close assign"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-muted hover:text-ink hover:bg-raised cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3 space-y-3 text-xs">
          {current.type !== 'none' && (
            <button
              type="button"
              onClick={() => choose(null, null)}
              className="w-full min-h-[42px] rounded-lg border border-line bg-paper text-ink-2 font-semibold hover:bg-raised cursor-pointer"
            >
              Clear assignment
            </button>
          )}

          <section className="rounded-xl border border-line bg-surface overflow-hidden">
            <div className="px-3 py-2 border-b border-line text-xs font-semibold uppercase tracking-wide text-muted">
              One person
            </div>
            {loading ? (
              <div className="px-3 py-4 text-muted">Loading people...</div>
            ) : staff.length === 0 ? (
              <div className="px-3 py-4 text-muted">No active staff yet.</div>
            ) : (
              <div className="divide-y divide-line">
                {staff.map((person) => {
                  const selected = current.type === 'person' && current.id === person.id;
                  return (
                    <button
                      key={person.id}
                      type="button"
                      onClick={() => choose(person.id, null)}
                      className={`w-full min-h-[52px] px-3 py-2 flex items-center gap-2.5 text-left cursor-pointer transition-colors ${
                        selected ? 'bg-cobalt/10' : 'hover:bg-raised'
                      }`}
                    >
                      <span className="w-8 h-8 rounded-full bg-raised border border-line flex items-center justify-center text-xs font-semibold text-ink-2 shrink-0">
                        {initials(person.fullName)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-semibold text-ink truncate">
                          {person.fullName}
                        </span>
                        <span className="block text-xs text-muted truncate">
                          {getTeamRoleLabel(person.role)}
                        </span>
                      </span>
                      {selected && <Check className="w-4 h-4 text-cobalt shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-line bg-surface overflow-hidden">
            <div className="px-3 py-2 border-b border-line flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted">
                One crew
              </span>
              {canManageCrewsByRole && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setShowCrewManager(true)}
                    className="inline-flex items-center gap-1 min-h-[36px] px-2 rounded-lg text-xs font-semibold text-ink-2 hover:bg-raised cursor-pointer"
                  >
                    Manage
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewCrew((value) => !value);
                      setCrewError(null);
                    }}
                    className="inline-flex items-center gap-1 min-h-[36px] px-2 rounded-lg text-xs font-semibold text-cobalt hover:bg-cobalt-hover/10 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    New crew
                  </button>
                </div>
              )}
            </div>

            {crews.length === 0 ? (
              <div className="px-3 py-3 text-xs text-muted">
                {canManageCrewsByRole
                  ? 'A crew is just a named group of people. Make one here when you need it.'
                  : 'Only Owner / Admin and PM can add or change crews.'}
              </div>
            ) : (
              <div className="divide-y divide-line">
                {crews.map((crew) => {
                  const selected = current.type === 'crew' && current.id === crew.id;
                  const names = crew.memberIds
                    .map((id) => people.find((person) => person.id === id)?.fullName)
                    .filter((name): name is string => Boolean(name));
                  return (
                    <button
                      key={crew.id}
                      type="button"
                      onClick={() => choose(null, crew.id)}
                      className={`w-full min-h-[52px] px-3 py-2 flex items-center gap-2.5 text-left cursor-pointer transition-colors ${
                        selected ? 'bg-cobalt/10' : 'hover:bg-raised'
                      }`}
                    >
                      <span className="w-8 h-8 rounded-full bg-raised border border-line flex items-center justify-center shrink-0">
                        <Users className="w-3.5 h-3.5 text-ink-2" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-semibold text-ink truncate">
                          {crew.name}
                        </span>
                        <span className="block text-xs text-muted truncate">
                          {names.length > 0 ? names.join(', ') : 'No people yet'}
                        </span>
                      </span>
                      {selected && <Check className="w-4 h-4 text-cobalt shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}

            {showNewCrew && canManageCrewsByRole && (
              <form onSubmit={handleCreateCrew} className="border-t border-line p-3 space-y-2.5 bg-paper">
                <div>
                  <label className="block text-xs font-semibold text-ink-2 mb-1">
                    Crew name
                  </label>
                  <input
                    type="text"
                    value={crewName}
                    onChange={(event) => setCrewName(event.target.value)}
                    placeholder="e.g. Site Crew A"
                    className="w-full min-h-[42px] px-3 rounded-lg border border-line bg-surface text-sm text-ink focus:outline-none focus:border-cobalt"
                  />
                </div>
                <div>
                  <div className="text-xs font-semibold text-ink-2 mb-1">People in this crew</div>
                  <div className="max-h-40 overflow-y-auto rounded-lg border border-line bg-surface divide-y divide-line">
                    {staff.map((person) => {
                      const checked = crewMemberIds.includes(person.id);
                      return (
                        <button
                          key={person.id}
                          type="button"
                          onClick={() => toggleCrewMember(person.id)}
                          className={`w-full min-h-[40px] px-2.5 py-1.5 flex items-center gap-2 text-left cursor-pointer ${
                            checked ? 'bg-cobalt/10' : 'hover:bg-raised'
                          }`}
                        >
                          <span
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                              checked
                                ? 'bg-cobalt border-cobalt text-white'
                                : 'border-line bg-surface'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </span>
                          <span className="text-[12px] text-ink truncate">{person.fullName}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
                {crewError && (
                  <div className="rounded-lg border border-danger/30 bg-danger/10 px-2.5 py-2 text-xs text-danger">
                    {crewError}
                  </div>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNewCrew(false)}
                    className="min-h-[40px] px-3 rounded-lg border border-line text-ink-2 font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={crewBusy}
                    className="min-h-[40px] px-3 rounded-lg bg-cobalt text-white font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {crewBusy ? 'Saving...' : 'Save crew & assign'}
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      </div>
      <CrewManagerSheet
        open={showCrewManager}
        crews={crews}
        people={staff}
        canManage={canManageCrewsByRole}
        onClose={() => setShowCrewManager(false)}
        onCreate={addCrew}
        onEdit={editCrew}
        onRemove={removeCrew}
      />
    </div>
  );
};
