import React, { useState, useMemo, useEffect } from 'react';
import { Project, JobWorkflowStage } from '../types/crm';
import { formatNZD } from '../utils/formatters';
import {
  ArrowRight,
  Plus,
  Search,
  Kanban,
  List,
  AlertCircle,
  ChevronRight,
  X,
  Users
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  canChangeStage,
  canCreateProject,
  evaluateStageTransition,
  ROLE_LABELS
} from '../lib/authority';

interface Props {
  projects: Project[];
  onUpdateProject: (updated: Project) => void;
  onOpenProjectDetails: (projectId: string) => void;
  onCreateQuoteForProject?: (project: Project) => void;
  onAddNewProject: () => void;
  leadsCount?: number;
  leadsContent?: React.ReactNode;
  initialView?: 'list' | 'board' | 'enquiries';
}

interface ColumnDef {
  key: JobWorkflowStage;
  label: string;
  shortLabel: string;
}

const STAGES: ColumnDef[] = [
  { key: 'enquiry_measure', label: '1. Enquiry & Measure', shortLabel: 'Measure' },
  { key: 'quoting', label: '2. Quoting', shortLabel: 'Quoting' },
  { key: 'quote_sent', label: '3. Quote Sent', shortLabel: 'Sent' },
  { key: 'pre_start', label: '4. Pre-Start', shortLabel: 'Pre-Start' },
  { key: 'active_onsite', label: '5. On-Site', shortLabel: 'On-Site' },
  { key: 'qa_snagging', label: '6. QA & Handover', shortLabel: 'QA' },
  { key: 'completed', label: '7. Completed', shortLabel: 'Complete' }
];

export const JobStatusBoard: React.FC<Props> = ({
  projects,
  onUpdateProject,
  onOpenProjectDetails,
  onAddNewProject,
  leadsCount = 0,
  leadsContent,
  initialView = 'list'
}) => {
  const { activeRole, profile } = useAuth();
  const canCreate = canCreateProject(activeRole);
  const canMoveStage = canChangeStage(activeRole);

  const [searchTerm, setSearchTerm] = useState('');
  const [stageFilter, setStageFilter] = useState('all');
  const [viewFormat, setViewFormat] = useState<'list' | 'board' | 'enquiries'>(initialView);
  const [stageNotice, setStageNotice] = useState<string | null>(null);

  useEffect(() => {
    setViewFormat(initialView);
  }, [initialView]);

  const getJobStage = (proj: Project): JobWorkflowStage => {
    if (proj.jobStage) return proj.jobStage;
    if (proj.status === 'completed') return 'completed';
    if (proj.status === 'snagging') return 'qa_snagging';
    if (proj.status === 'in_progress') return 'active_onsite';
    if (proj.progressPercent > 20) return 'pre_start';
    return 'enquiry_measure';
  };

  const handleChangeStage = (project: Project, nextStage: JobWorkflowStage) => {
    const currentStage = getJobStage(project);
    const check = evaluateStageTransition({
      fromStage: currentStage,
      toStage: nextStage,
      role: activeRole,
      enforceStrictSequence: true
    });
    if (!check.allowed) {
      setStageNotice(check.reason || 'Stage transition is not allowed.');
      return;
    }
    setStageNotice(null);

    const stageIndex = STAGES.findIndex((s) => s.key === nextStage);
    const updatedProject: Project = {
      ...project,
      jobStage: nextStage,
      status:
        nextStage === 'completed'
          ? 'completed'
          : nextStage === 'qa_snagging'
          ? 'snagging'
          : nextStage === 'active_onsite'
          ? 'in_progress'
          : 'pre_construction',
      progressPercent:
        nextStage === 'completed'
          ? 100
          : Math.max(project.progressPercent, (stageIndex + 1) * 14),
      activityFeed: [
        {
          id: `act-${Date.now()}`,
          entityId: project.id,
          entityType: 'project',
          type: 'milestone',
          title: `Moved to ${STAGES.find((c) => c.key === nextStage)?.shortLabel || nextStage}`,
          details: 'Stage updated on Jobs list.',
          author: profile?.full_name || 'Operations',
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
        },
        ...(project.activityFeed || [])
      ]
    };
    onUpdateProject(updatedProject);
  };

  const handleAdvanceStage = (e: React.MouseEvent, project: Project) => {
    e.stopPropagation();
    const stageOrder: JobWorkflowStage[] = STAGES.map((s) => s.key);
    const current = getJobStage(project);
    const currentIndex = stageOrder.indexOf(current);
    if (currentIndex >= 0 && currentIndex < stageOrder.length - 1) {
      handleChangeStage(project, stageOrder[currentIndex + 1]);
    }
  };

  const filteredProjects = useMemo(() => {
    return projects.filter((p) => {
      const q = searchTerm.toLowerCase();
      const matchesSearch =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.projectNumber.toLowerCase().includes(q) ||
        p.clientName.toLowerCase().includes(q) ||
        p.siteAddress.toLowerCase().includes(q);
      const matchesStage = stageFilter === 'all' || getJobStage(p) === stageFilter;
      return matchesSearch && matchesStage;
    });
  }, [projects, searchTerm, stageFilter]);

  const activeProjects = projects.filter((p) => p.status !== 'completed');
  const totalActiveValue = activeProjects.reduce((acc, p) => acc + (p.contractValueNZD || 0), 0);
  const onsiteCount = projects.filter((p) => getJobStage(p) === 'active_onsite').length;

  const attentionProjects = projects.filter((p) => {
    const hasPendingVariations = (p.variations || []).some((v) => v.status === 'pending_client');
    const hasPendingSubmissions = (p.siteUpdateSubmissions || []).some(
      (s) => s.approvalStatus === 'pending'
    );
    return hasPendingVariations || hasPendingSubmissions;
  });

  const getNextCue = (project: Project): string => {
    const pendingSubs = (project.siteUpdateSubmissions || []).filter(
      (s) => s.approvalStatus === 'pending'
    ).length;
    if (pendingSubs > 0) return `${pendingSubs} site approval pending`;

    const pendingVars = (project.variations || []).filter(
      (v) => v.status === 'pending_client'
    ).length;
    if (pendingVars > 0) return `${pendingVars} variation pending`;

    const nextMilestone = (project.milestones || []).find((m) => !m.completed);
    if (nextMilestone) return nextMilestone.title;

    const st = getJobStage(project);
    if (st === 'enquiry_measure') return 'Complete roof measure';
    if (st === 'quoting') return 'Prepare & send quote';
    if (st === 'quote_sent') return 'Follow up quote';
    if (st === 'completed') return 'Handover complete';
    return 'Open job to view status';
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">Jobs</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5 tabular-nums">
            {activeProjects.length} active · {onsiteCount} on-site · {formatNZD(totalActiveValue)} active contract value
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center bg-slate-200/70 p-0.5 rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={() => setViewFormat('list')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                viewFormat === 'list'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>List</span>
            </button>
            <button
              type="button"
              onClick={() => setViewFormat('board')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                viewFormat === 'board'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Kanban className="w-3.5 h-3.5" />
              <span>Board</span>
            </button>
            {leadsContent && (
              <button
                type="button"
                onClick={() => setViewFormat('enquiries')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                  viewFormat === 'enquiries'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Enquiries{leadsCount > 0 ? ` (${leadsCount})` : ''}</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onAddNewProject}
            disabled={!canCreate}
            title={
              canCreate
                ? 'Create a new job'
                : `Role "${ROLE_LABELS[activeRole]}" cannot create jobs`
            }
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shadow-xs ${
              canCreate
                ? 'text-white bg-sky-700 hover:bg-sky-800 cursor-pointer'
                : 'text-slate-400 bg-slate-200 cursor-not-allowed'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Job</span>
          </button>
        </div>
      </div>

      {viewFormat === 'enquiries' && leadsContent ? (
        <div>{leadsContent}</div>
      ) : (
        <>
          {stageNotice && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-900">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>{stageNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setStageNotice(null)}
                className="text-amber-700 hover:text-amber-950 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Calm Summary Strip */}
          <div className="bg-white rounded-xl border border-slate-200/90 shadow-xs grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-100">
            <div className="p-4">
              <span className="text-xs font-medium text-slate-500 block">Active Jobs</span>
              <span className="mt-1 text-xl font-bold text-slate-900 tabular-nums block">
                {activeProjects.length}
              </span>
            </div>
            <div className="p-4">
              <span className="text-xs font-medium text-slate-500 block">On-Site Now</span>
              <span className="mt-1 text-xl font-bold text-slate-900 tabular-nums block">
                {onsiteCount}
              </span>
            </div>
            <div className="p-4">
              <span className="text-xs font-medium text-slate-500 block">Needs Attention</span>
              <span
                className={`mt-1 text-xl font-bold tabular-nums block ${
                  attentionProjects.length > 0 ? 'text-amber-700' : 'text-slate-900'
                }`}
              >
                {attentionProjects.length}
              </span>
            </div>
            <div className="p-4">
              <span className="text-xs font-medium text-slate-500 block">Active Value</span>
              <span className="mt-1 text-xl font-bold text-slate-900 font-mono tabular-nums block">
                {formatNZD(totalActiveValue)}
              </span>
            </div>
          </div>

          {/* Quiet Attention Prompt */}
          {attentionProjects.length > 0 && (
            <div className="bg-amber-50/70 border border-amber-200/80 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-amber-950">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  <strong className="font-semibold">
                    {attentionProjects.length} job{attentionProjects.length > 1 ? 's' : ''} waiting on review:
                  </strong>{' '}
                  {attentionProjects.map((p) => p.title).join(' · ')}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onOpenProjectDetails(attentionProjects[0].id)}
                className="inline-flex items-center gap-1 font-semibold text-amber-950 hover:text-amber-800 shrink-0 cursor-pointer"
              >
                <span>Open {attentionProjects[0].title}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Minimal Filter Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Filter by job #, client, address..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-9 pr-8 py-1.5 text-xs bg-white border border-slate-200 focus:border-slate-800 rounded-lg text-slate-800 focus:outline-none transition-colors"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <select
                value={stageFilter}
                onChange={(e) => setStageFilter(e.target.value)}
                className="text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700 focus:outline-none cursor-pointer"
              >
                <option value="all">All Stages</option>
                {STAGES.map((st) => (
                  <option key={st.key} value={st.key}>
                    {st.label}
                  </option>
                ))}
              </select>

              {(searchTerm !== '' || stageFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setStageFilter('all');
                  }}
                  className="text-xs text-slate-500 hover:text-slate-900 px-2 py-1 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>

            <span className="text-xs text-slate-500 tabular-nums">
              {filteredProjects.length} of {projects.length} jobs
            </span>
          </div>

          {/* DEFAULT VIEW: CALM SCANNABLE LIST */}
          {viewFormat === 'list' && (
            <div className="bg-white rounded-xl border border-slate-200/90 shadow-xs overflow-hidden">
              {filteredProjects.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50/70 border-b border-slate-200 text-slate-500 font-semibold text-[11px]">
                        <th className="py-3 px-4">Job</th>
                        <th className="py-3 px-4">Roof System</th>
                        <th className="py-3 px-4">Stage</th>
                        <th className="py-3 px-4">Next Step</th>
                        <th className="py-3 px-4 text-right">Value</th>
                        <th className="py-3 px-4 text-right"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredProjects.map((project) => {
                        const stage =
                          STAGES.find((s) => s.key === getJobStage(project)) || STAGES[0];
                        return (
                          <tr
                            key={project.id}
                            onClick={() => onOpenProjectDetails(project.id)}
                            className="hover:bg-slate-50/80 transition-colors cursor-pointer group"
                          >
                            <td className="py-3.5 px-4">
                              <div className="font-semibold text-slate-900 group-hover:text-sky-700 transition-colors">
                                {project.title}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-md">
                                <span className="font-mono text-slate-600">{project.projectNumber}</span>
                                {' · '}
                                <span>{project.clientName}</span>
                                {' · '}
                                <span>{project.siteAddress}</span>
                              </div>
                            </td>

                            <td className="py-3.5 px-4">
                              <div className="font-medium text-slate-800">{project.profile}</div>
                              <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                                {project.roofAreaM2} m² · {project.colorName}
                              </div>
                            </td>

                            <td className="py-3.5 px-4">
                              <select
                                value={stage.key}
                                disabled={!canMoveStage}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) =>
                                  handleChangeStage(project, e.target.value as JobWorkflowStage)
                                }
                                className={`text-xs font-medium rounded-md px-2 py-1 border border-slate-200 focus:outline-none ${
                                  canMoveStage
                                    ? 'bg-white text-slate-800 cursor-pointer'
                                    : 'bg-slate-50 text-slate-400 cursor-not-allowed'
                                }`}
                              >
                                {STAGES.map((s) => {
                                  const check = evaluateStageTransition({
                                    fromStage: stage.key,
                                    toStage: s.key,
                                    role: activeRole,
                                    enforceStrictSequence: true
                                  });
                                  return (
                                    <option
                                      key={s.key}
                                      value={s.key}
                                      disabled={s.key !== stage.key && !check.allowed}
                                    >
                                      {s.shortLabel}
                                    </option>
                                  );
                                })}
                              </select>
                            </td>

                            <td className="py-3.5 px-4 text-slate-600 max-w-xs truncate">
                              {getNextCue(project)}
                            </td>

                            <td className="py-3.5 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                              {formatNZD(project.contractValueNZD)}
                            </td>

                            <td className="py-3.5 px-4 text-right">
                              <span className="text-xs font-medium text-slate-400 group-hover:text-slate-900 transition-colors">
                                Open →
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="p-10 text-center text-slate-500">
                  <p className="font-medium text-slate-800">No jobs match your filters.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchTerm('');
                      setStageFilter('all');
                    }}
                    className="mt-2 text-xs text-sky-700 font-medium hover:underline cursor-pointer"
                  >
                    Clear filters
                  </button>
                </div>
              )}
            </div>
          )}

          {/* SECONDARY VIEW: CALM BOARD */}
          {viewFormat === 'board' && (
            <div className="flex gap-4 overflow-x-auto pb-6 pt-1">
              {STAGES.map((column) => {
                const colProjects = filteredProjects.filter(
                  (p) => getJobStage(p) === column.key
                );
                const colValue = colProjects.reduce(
                  (acc, p) => acc + (p.contractValueNZD || 0),
                  0
                );

                return (
                  <div
                    key={column.key}
                    className="flex-shrink-0 w-72 bg-slate-100/70 rounded-xl p-3 flex flex-col max-h-[calc(100vh-280px)] border border-slate-200/80"
                  >
                    <div className="px-1 pb-2.5 mb-2.5 border-b border-slate-200 flex items-center justify-between">
                      <div>
                        <h2 className="text-xs font-bold text-slate-900">{column.shortLabel}</h2>
                        <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {formatNZD(colValue)}
                        </span>
                      </div>
                      <span className="text-xs font-mono font-semibold text-slate-500 tabular-nums">
                        {colProjects.length}
                      </span>
                    </div>

                    <div className="flex-1 overflow-y-auto space-y-2.5 pr-0.5">
                      {colProjects.map((project) => (
                        <div
                          key={project.id}
                          onClick={() => onOpenProjectDetails(project.id)}
                          className="bg-white rounded-xl p-3.5 border border-slate-200/90 shadow-xs hover:border-sky-300 transition-colors cursor-pointer group space-y-2"
                        >
                          <div className="flex items-center justify-between text-[11px] font-mono text-slate-500">
                            <span>{project.projectNumber}</span>
                            <span className="tabular-nums">{project.roofAreaM2} m²</span>
                          </div>

                          <div>
                            <h3 className="text-xs font-bold text-slate-900 group-hover:text-sky-700 transition-colors line-clamp-1">
                              {project.title}
                            </h3>
                            <p className="text-[11px] text-slate-500 truncate mt-0.5">
                              {project.clientName} · {project.siteAddress}
                            </p>
                          </div>

                          <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                            <span className="font-mono font-semibold text-slate-900 text-xs tabular-nums">
                              {formatNZD(project.contractValueNZD)}
                            </span>

                            {column.key !== 'completed' && canMoveStage && (
                              <button
                                type="button"
                                onClick={(e) => handleAdvanceStage(e, project)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                                title="Advance stage"
                              >
                                <span>Advance</span>
                                <ArrowRight className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}

                      {colProjects.length === 0 && (
                        <div className="py-8 text-center text-xs text-slate-400">
                          No jobs
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};
