import React, { useState, useMemo, useEffect } from 'react';
import { Project, JobWorkflowStage } from '../types/crm';
import { formatNZD } from '../utils/formatters';
import {
  ActiveToolId,
  extractModelMetrics
} from '../utils/jobStages';
import {
  ArrowRight,
  Plus,
  Search,
  Kanban,
  List,
  AlertCircle,
  Compass,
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
import { useCompanySettings } from '../hooks/useCompanySettings';
import { getVisibleBoardStages } from '../lib/companySettings';

interface Props {
  projects: Project[];
  selectedProjectId?: string;
  onUpdateProject: (updated: Project) => void;
  onOpenProjectDetails: (projectId: string) => void;
  onQuickJobAction?: (
    projectId: string,
    tool: ActiveToolId,
    intakeMode?: 'aerial' | 'plan_triage'
  ) => void;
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
  { key: 'enquiry_measure', label: '1. Measure', shortLabel: 'Measure' },
  { key: 'quoting', label: '2. Quoting', shortLabel: 'Quoting' },
  { key: 'quote_sent', label: '3. Quote Sent', shortLabel: 'Sent' },
  { key: 'pre_start', label: '4. Pre-Start', shortLabel: 'Pre-Start' },
  { key: 'active_onsite', label: '5. On-Site', shortLabel: 'On-Site' },
  { key: 'qa_snagging', label: '6. QA', shortLabel: 'QA' },
  { key: 'completed', label: '7. Complete', shortLabel: 'Complete' }
];

export const JobStatusBoard: React.FC<Props> = ({
  projects,
  selectedProjectId,
  onUpdateProject,
  onOpenProjectDetails,
  onQuickJobAction,
  onAddNewProject,
  leadsCount = 0,
  leadsContent,
  initialView = 'list'
}) => {
  const { activeRole, profile } = useAuth();
  const companySettings = useCompanySettings();
  const canCreate = canCreateProject(activeRole);
  const canMoveStage = canChangeStage(activeRole);

  const visibleBoardColumns = useMemo(() => {
    const visibleSet = new Set(getVisibleBoardStages(companySettings));
    return STAGES.filter((col) => visibleSet.has(col.key));
  }, [companySettings]);

  const [searchTerm, setSearchTerm] = useState('');
  const [stageFilter, setStageFilter] = useState('all');
  const [attentionOnly, setAttentionOnly] = useState(false);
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

  const needsAttention = (p: Project): boolean => {
    const metrics = extractModelMetrics(p);
    const conflicts =
      metrics.eaveConflictsCount + metrics.flashingConflictsCount + metrics.pitchConflictsCount;
    const hasPendingVars = (p.variations || []).some((v) => v.status === 'pending_client');
    const hasPendingSubs = (p.siteUpdateSubmissions || []).some(
      (s) => s.approvalStatus === 'pending'
    );
    return conflicts > 0 || hasPendingVars || hasPendingSubs;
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
      const matchesAttention = !attentionOnly || needsAttention(p);
      return matchesSearch && matchesStage && matchesAttention;
    });
  }, [projects, searchTerm, stageFilter, attentionOnly]);

  const activeProjects = projects.filter((p) => p.status !== 'completed');
  const totalActiveValue = activeProjects.reduce((acc, p) => acc + (p.contractValueNZD || 0), 0);
  const onsiteCount = projects.filter((p) => getJobStage(p) === 'active_onsite').length;
  const attentionProjects = projects.filter((p) => needsAttention(p));

  const getRowStatus = (project: Project): {
    cue: string;
    tone: 'amber' | 'sky' | 'slate';
    actionLabel: string;
    actionTool: ActiveToolId;
    intakeMode?: 'aerial' | 'plan_triage';
  } => {
    const metrics = extractModelMetrics(project);
    const conflicts =
      metrics.eaveConflictsCount + metrics.flashingConflictsCount + metrics.pitchConflictsCount;
    const pendingSubs = (project.siteUpdateSubmissions || []).filter(
      (s) => s.approvalStatus === 'pending'
    ).length;
    const pendingVars = (project.variations || []).filter(
      (v) => v.status === 'pending_client'
    ).length;
    const st = getJobStage(project);

    if (conflicts > 0) {
      return {
        cue: `${conflicts} geometry conflict${conflicts > 1 ? 's' : ''}`,
        tone: 'amber',
        actionLabel: 'Fix Measure',
        actionTool: 'measure_model'
      };
    }
    if (pendingSubs > 0) {
      return {
        cue: `${pendingSubs} approval pending`,
        tone: 'amber',
        actionLabel: 'Site',
        actionTool: 'site_install'
      };
    }
    if (pendingVars > 0) {
      return {
        cue: `${pendingVars} variation pending`,
        tone: 'amber',
        actionLabel: 'Quote',
        actionTool: 'quote_proposal'
      };
    }
    if (!metrics.hasPlanes) {
      return {
        cue: 'No roof model',
        tone: 'sky',
        actionLabel: 'Measure',
        actionTool: 'measure_model'
      };
    }
    if (st === 'enquiry_measure') {
      return {
        cue: `${metrics.planeCount} faces · Measure`,
        tone: 'sky',
        actionLabel: 'Measure',
        actionTool: 'measure_model'
      };
    }
    if (st === 'quoting' || st === 'quote_sent') {
      return {
        cue: st === 'quoting' ? 'Ready to quote' : 'Quote sent',
        tone: 'slate',
        actionLabel: 'Quote',
        actionTool: 'quote_proposal'
      };
    }
    if (st === 'active_onsite' || st === 'qa_snagging') {
      return {
        cue: `${project.progressPercent}% on-site`,
        tone: 'slate',
        actionLabel: 'Site',
        actionTool: 'site_install'
      };
    }
    return {
      cue: st === 'completed' ? 'Complete' : 'Pre-start',
      tone: 'slate',
      actionLabel: 'Order',
      actionTool: 'takeoff_order'
    };
  };

  return (
    <div className="space-y-2.5">
      {/* Thin Operational Toolbar */}
      <div className="bg-white rounded-lg border border-slate-200/90 px-2.5 py-2 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
            <h1 className="text-sm font-bold tracking-tight text-slate-900">Jobs</h1>
            <span className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
              {activeProjects.length} active · {onsiteCount} site · {formatNZD(totalActiveValue)}
            </span>
            {attentionProjects.length > 0 && viewFormat !== 'enquiries' && (
              <button
                type="button"
                onClick={() => setAttentionOnly((v) => !v)}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold tabular-nums cursor-pointer border transition-colors ${
                  attentionOnly
                    ? 'bg-amber-600 text-white border-amber-600'
                    : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                }`}
              >
                {attentionProjects.length} attention
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={() => setViewFormat('list')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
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
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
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
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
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
              className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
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

        {viewFormat !== 'enquiries' && (
          <div className="pt-1.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
              <div className="relative flex-1 min-w-[180px] max-w-xs">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Filter job #, client, address..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-8 pr-7 py-1 text-xs bg-slate-50 focus:bg-white border border-slate-200 focus:border-slate-800 rounded-md text-slate-800 focus:outline-none transition-colors"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <select
                value={stageFilter}
                onChange={(e) => setStageFilter(e.target.value)}
                className="text-xs bg-slate-50 border border-slate-200 rounded-md px-2 py-1 text-slate-700 focus:outline-none cursor-pointer"
              >
                <option value="all">All Stages</option>
                {STAGES.map((st) => (
                  <option key={st.key} value={st.key}>
                    {st.label}
                  </option>
                ))}
              </select>

              {(searchTerm !== '' || stageFilter !== 'all' || attentionOnly) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setStageFilter('all');
                    setAttentionOnly(false);
                  }}
                  className="text-xs text-slate-500 hover:text-slate-900 px-1.5 py-0.5 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>

            <span className="text-[11px] text-slate-500 font-mono tabular-nums">
              {filteredProjects.length}/{projects.length}
            </span>
          </div>
        )}
      </div>

      {viewFormat === 'enquiries' && leadsContent ? (
        <div>{leadsContent}</div>
      ) : (
        <>
          {stageNotice && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-xs text-amber-900">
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

          {/* DENSE WORKING LIST */}
          {viewFormat === 'list' && (
            <div className="bg-white rounded-lg border border-slate-200/90 overflow-hidden">
              {filteredProjects.length > 0 ? (
                <>
                  {/* Desktop Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-semibold text-[11px]">
                          <th className="py-2 px-3">Job &amp; Site</th>
                          <th className="py-2 px-3">Roof Spec</th>
                          <th className="py-2 px-3">Stage</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 px-3 text-right">Value</th>
                          <th className="py-2 px-3 text-right">Next Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredProjects.map((project) => {
                          const stage =
                            STAGES.find((s) => s.key === getJobStage(project)) || STAGES[0];
                          const status = getRowStatus(project);
                          const isSelected = project.id === selectedProjectId;
                          const metrics = extractModelMetrics(project);

                          return (
                            <tr
                              key={project.id}
                              onClick={() => onOpenProjectDetails(project.id)}
                              className={`transition-colors cursor-pointer group ${
                                isSelected
                                  ? 'bg-sky-50/75 hover:bg-sky-50'
                                  : 'hover:bg-slate-50/80'
                              }`}
                            >
                              <td className="py-2.5 px-3">
                                <div className="flex items-center gap-1.5">
                                  {isSelected && (
                                    <span
                                      className="w-1.5 h-1.5 rounded-full bg-sky-600 shrink-0"
                                      title="Active job"
                                    />
                                  )}
                                  <span className="font-semibold text-slate-900 group-hover:text-sky-700 transition-colors">
                                    {project.siteAddress.split(',')[0] || project.title}
                                  </span>
                                  <span className="font-mono text-[11px] text-slate-400">
                                    {project.projectNumber}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-md">
                                  <span>{project.clientName}</span>
                                  {' · '}
                                  <span>{project.title}</span>
                                </div>
                              </td>

                              <td className="py-2.5 px-3">
                                <div className="font-medium text-slate-800">{project.profile}</div>
                                <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                                  {metrics.areaM2} m² · {project.colorName} · {project.windZone}
                                </div>
                              </td>

                              <td className="py-2.5 px-3">
                                <select
                                  value={stage.key}
                                  disabled={!canMoveStage}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) =>
                                    handleChangeStage(project, e.target.value as JobWorkflowStage)
                                  }
                                  className={`text-xs font-medium rounded px-2 py-1 border border-slate-200 focus:outline-none ${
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

                              <td className="py-2.5 px-3 max-w-[180px] truncate">
                                <span
                                  className={`inline-flex items-center gap-1.5 text-xs ${
                                    status.tone === 'amber'
                                      ? 'text-amber-700 font-medium'
                                      : status.tone === 'sky'
                                      ? 'text-sky-700 font-medium'
                                      : 'text-slate-600'
                                  }`}
                                >
                                  {status.tone === 'amber' && (
                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                                  )}
                                  <span className="truncate">{status.cue}</span>
                                </span>
                              </td>

                              <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                                {formatNZD(project.contractValueNZD)}
                              </td>

                              <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  {!metrics.hasPlanes && onQuickJobAction && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onQuickJobAction(project.id, 'measure_model', 'aerial');
                                      }}
                                      className="px-2 py-1 rounded text-[11px] font-semibold text-cyan-800 bg-cyan-50 hover:bg-cyan-100 border border-cyan-200 cursor-pointer inline-flex items-center gap-1"
                                      title="Launch LINZ Aerial takeoff for this job"
                                    >
                                      <Compass className="w-3 h-3" />
                                      <span>Aerial</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (onQuickJobAction) {
                                        onQuickJobAction(
                                          project.id,
                                          status.actionTool,
                                          status.intakeMode
                                        );
                                      } else {
                                        onOpenProjectDetails(project.id);
                                      }
                                    }}
                                    className="px-2.5 py-1 rounded text-[11px] font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 cursor-pointer"
                                  >
                                    {status.actionLabel} →
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Native List Rows */}
                  <div className="md:hidden divide-y divide-slate-100">
                    {filteredProjects.map((project) => {
                      const stage =
                        STAGES.find((s) => s.key === getJobStage(project)) || STAGES[0];
                      const status = getRowStatus(project);
                      const isSelected = project.id === selectedProjectId;
                      const metrics = extractModelMetrics(project);

                      return (
                        <div
                          key={project.id}
                          onClick={() => onOpenProjectDetails(project.id)}
                          className={`p-3 space-y-2 cursor-pointer ${
                            isSelected ? 'bg-sky-50/75' : 'bg-white'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                {isSelected && (
                                  <span className="w-1.5 h-1.5 rounded-full bg-sky-600 shrink-0" />
                                )}
                                <span className="text-sm font-bold text-slate-900 truncate">
                                  {project.siteAddress.split(',')[0] || project.title}
                                </span>
                              </div>
                              <div className="text-xs text-slate-500 truncate">
                                <span className="font-mono">{project.projectNumber}</span>
                                {' · '}
                                {project.clientName}
                                {' · '}
                                {stage.shortLabel}
                              </div>
                            </div>
                            <span className="text-xs font-mono font-bold text-slate-900 tabular-nums shrink-0">
                              {formatNZD(project.contractValueNZD)}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="text-slate-600 font-mono tabular-nums truncate">
                              {metrics.areaM2}m² · {project.profile}
                            </span>
                            <span
                              className={`shrink-0 ${
                                status.tone === 'amber'
                                  ? 'text-amber-700 font-semibold'
                                  : status.tone === 'sky'
                                  ? 'text-sky-700 font-semibold'
                                  : 'text-slate-500'
                              }`}
                            >
                              {status.cue}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 pt-1">
                            {!metrics.hasPlanes && onQuickJobAction && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onQuickJobAction(project.id, 'measure_model', 'aerial');
                                }}
                                className="min-h-[44px] px-3 rounded-lg bg-cyan-50 border border-cyan-200 text-cyan-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                              >
                                <Compass className="w-3.5 h-3.5" />
                                <span>Aerial</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (onQuickJobAction) {
                                  onQuickJobAction(
                                    project.id,
                                    status.actionTool,
                                    status.intakeMode
                                  );
                                } else {
                                  onOpenProjectDetails(project.id);
                                }
                              }}
                              className="min-h-[44px] flex-1 px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <span>{status.actionLabel}</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="px-4 py-6 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span>No jobs match the current filter.</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchTerm('');
                      setStageFilter('all');
                      setAttentionOnly(false);
                    }}
                    className="text-sky-700 font-semibold hover:underline cursor-pointer"
                  >
                    Clear filters
                  </button>
                </div>
              )}
            </div>
          )}

          {/* DENSE STAGE BOARD */}
          {viewFormat === 'board' && (
            <div className="flex gap-2.5 overflow-x-auto pb-4">
              {visibleBoardColumns.map((column) => {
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
                    className="flex-shrink-0 w-72 bg-slate-100/80 rounded-lg p-2 flex flex-col max-h-[calc(100dvh-185px)] border border-slate-200/80"
                  >
                    <div className="px-1 pb-2 mb-2 border-b border-slate-200 flex items-center justify-between">
                      <div className="min-w-0">
                        <h2 className="text-xs font-bold text-slate-900 truncate">
                          {column.shortLabel}
                        </h2>
                        <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {formatNZD(colValue)}
                        </span>
                      </div>
                      <span className="text-xs font-mono font-semibold text-slate-600 tabular-nums">
                        {colProjects.length}
                      </span>
                    </div>

                    <div className="flex-1 overflow-y-auto space-y-2 pr-0.5">
                      {colProjects.map((project) => {
                        const isSelected = project.id === selectedProjectId;
                        const status = getRowStatus(project);
                        return (
                          <div
                            key={project.id}
                            onClick={() => onOpenProjectDetails(project.id)}
                            className={`bg-white rounded-lg p-2.5 border transition-colors cursor-pointer group space-y-1.5 ${
                              isSelected
                                ? 'border-sky-500 bg-sky-50/50'
                                : 'border-slate-200 hover:border-sky-300'
                            }`}
                          >
                            <div className="flex items-center justify-between text-[11px] font-mono text-slate-500">
                              <span>{project.projectNumber}</span>
                              <span className="tabular-nums">{project.roofAreaM2} m²</span>
                            </div>

                            <div>
                              <h3 className="text-xs font-bold text-slate-900 group-hover:text-sky-700 transition-colors line-clamp-1">
                                {project.siteAddress.split(',')[0] || project.title}
                              </h3>
                              <p className="text-[11px] text-slate-500 truncate">
                                {project.clientName} · {status.cue}
                              </p>
                            </div>

                            <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-2">
                              <span className="font-mono font-semibold text-slate-900 text-xs tabular-nums">
                                {formatNZD(project.contractValueNZD)}
                              </span>

                              <div className="flex items-center gap-1">
                                {onQuickJobAction && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onQuickJobAction(
                                        project.id,
                                        status.actionTool,
                                        status.intakeMode
                                      );
                                    }}
                                    className="px-2 py-0.5 text-[11px] font-semibold text-sky-700 hover:bg-sky-50 rounded cursor-pointer"
                                  >
                                    {status.actionLabel}
                                  </button>
                                )}
                                {column.key !== 'completed' && canMoveStage && (
                                  <button
                                    type="button"
                                    onClick={(e) => handleAdvanceStage(e, project)}
                                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
                                    title="Advance stage"
                                  >
                                    <ArrowRight className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}

                      {colProjects.length === 0 && (
                        <div className="py-3 text-center text-[11px] text-slate-400">Empty</div>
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

