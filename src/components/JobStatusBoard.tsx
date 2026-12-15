import React, { useMemo, useState, useEffect } from 'react';
import { Project, Quote, JobWorkflowStage } from '../types/crm';
import { formatDate, formatNZD } from '../utils/formatters';
import { ActiveToolId } from '../utils/jobStages';
import { deriveJobFlow } from '../utils/jobFlow';
import { JobFlowStrip } from './JobFlowStrip';
import {
  AlertCircle,
  ArrowRight,
  Clock,
  Compass,
  FolderKanban,
  FolderOpen,
  Kanban,
  List,
  Mail,
  Plus,
  Search,
  Users,
  X
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { evaluateStageTransition, ROLE_LABELS } from '../lib/authority';
import { resolveAuthority } from '../lib/teamAuthority';
import { useCompanySettings } from '../hooks/useCompanySettings';
import { getVisibleBoardStages } from '../lib/companySettings';
import {
  buildJobSignal,
  buildOperationPulse,
  JobSignal,
  JobSignalSeverity,
  resolveJobWorkflowStage
} from '../ops/signals';
import {
  BENCH_BORDERS,
  BENCH_FOCUS_RING,
  BENCH_SURFACES,
  BENCH_TEXT
} from '../ui/tokens';
import {
  LensEmptyState,
  SignalNodeCard,
  SignalNodeRow
} from './ops/SignalNodeRow';
import { buildJobSignalMetaItems } from './ops/OperationSurface';
import {
  buildGentleReminder,
  evaluateQuoteFollowUp,
  recordQuoteFollowUpContact,
  type QuoteFollowUpState
} from '../utils/quoteFollowUp';

interface Props {
  projects: Project[];
  quotes?: Quote[];
  selectedProjectId?: string;
  onUpdateProject: (updated: Project) => void;
  onUpdateQuote?: (updated: Quote) => void;
  onOpenProjectDetails: (projectId: string) => void;
  onQuickJobAction?: (
    projectId: string,
    tool: ActiveToolId,
    intakeMode?: 'aerial' | 'plan_triage'
  ) => void;
  onOpenJobFiles?: (projectId: string) => void;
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

type SeverityFilter = 'all' | JobSignalSeverity;

function severityDotClass(severity: JobSignalSeverity): string {
  return severity === 'blocked'
    ? 'bg-rose-500'
    : severity === 'attention'
    ? 'bg-amber-400'
    : 'bg-emerald-400';
}

function severityTextClass(severity: JobSignalSeverity): string {
  return severity === 'blocked'
    ? 'text-rose-300'
    : severity === 'attention'
    ? 'text-amber-300'
    : 'text-emerald-300';
}

export const JobStatusBoard: React.FC<Props> = ({
  projects,
  quotes = [],
  selectedProjectId,
  onUpdateProject,
  onUpdateQuote,
  onOpenProjectDetails,
  onQuickJobAction,
  onOpenJobFiles,
  onAddNewProject,
  leadsCount = 0,
  leadsContent,
  initialView = 'list'
}) => {
  const { activeRole, authorityOverrides, profile } = useAuth();
  const companySettings = useCompanySettings();
  const authority = resolveAuthority(activeRole, authorityOverrides);
  const canCreate = authority.createJobs;
  const canMoveStage = authority.changeStage;

  const visibleBoardColumns = useMemo(() => {
    const visibleSet = new Set(getVisibleBoardStages(companySettings));
    return STAGES.filter((col) => visibleSet.has(col.key));
  }, [companySettings]);

  const [searchTerm, setSearchTerm] = useState('');
  const [stageFilter, setStageFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('all');
  const [viewFormat, setViewFormat] = useState<'list' | 'board' | 'enquiries'>(initialView);
  const [stageNotice, setStageNotice] = useState<string | null>(null);
  const [followUpNotice, setFollowUpNotice] = useState<string | null>(null);

  useEffect(() => {
    setViewFormat(initialView);
  }, [initialView]);

  // Single deterministic JobSignal spine matching OperationSurface 1:1
  const { signalByJobId, pulse } = useMemo(() => {
    const map = new Map<string, JobSignal>();
    const list: JobSignal[] = projects.map((project) => {
      const sig = buildJobSignal(project, { quotes, companySettings });
      map.set(project.id, sig);
      return sig;
    });
    return {
      signalByJobId: map,
      pulse: buildOperationPulse(list)
    };
  }, [projects, quotes, companySettings]);

  const flowByJobId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof deriveJobFlow>>();
    projects.forEach((project) => map.set(project.id, deriveJobFlow(project, quotes)));
    return map;
  }, [projects, quotes]);

  const handleChangeStage = (project: Project, nextStage: JobWorkflowStage) => {
    const currentStage = resolveJobWorkflowStage(project);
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
          details: 'Stage updated on Jobs lens.',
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
    const current = resolveJobWorkflowStage(project);
    const currentIndex = stageOrder.indexOf(current);
    if (currentIndex >= 0 && currentIndex < stageOrder.length - 1) {
      handleChangeStage(project, stageOrder[currentIndex + 1]);
    }
  };

  const filteredEntries = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return projects
      .map((project) => ({
        project,
        signal: signalByJobId.get(project.id)!
      }))
      .filter(({ project, signal }) => {
        const matchesSearch =
          !q ||
          project.title.toLowerCase().includes(q) ||
          project.projectNumber.toLowerCase().includes(q) ||
          project.clientName.toLowerCase().includes(q) ||
          project.siteAddress.toLowerCase().includes(q) ||
          project.profile.toLowerCase().includes(q);
        const matchesStage =
          stageFilter === 'all' || signal.stage === stageFilter;
        const matchesSeverity =
          severityFilter === 'all' || signal.severity === severityFilter;
        return matchesSearch && matchesStage && matchesSeverity;
      });
  }, [projects, signalByJobId, searchTerm, stageFilter, severityFilter]);

  const followUpEntries = useMemo(() => {
    const visibleIds = new Set(filteredEntries.map(({ project }) => project.id));
    return quotes
      .map((quote) => ({ quote, state: evaluateQuoteFollowUp(quote) }))
      .filter(
        ({ quote, state }) =>
          Boolean(quote.projectId && visibleIds.has(quote.projectId)) && state.needsFollowUp
      )
      .map(({ quote, state }) => ({
        quote,
        state,
        project: projects.find((project) => project.id === quote.projectId)
      }))
      .filter(
        (entry): entry is { quote: Quote; state: QuoteFollowUpState; project: Project } =>
          Boolean(entry.project)
      )
      .sort(
        (a, b) =>
          b.state.daysOverdue - a.state.daysOverdue ||
          (b.quote.totalNZD || 0) - (a.quote.totalNZD || 0)
      );
  }, [quotes, projects, filteredEntries]);

  const followUpByProjectId = useMemo(() => {
    const map = new Map<string, { quote: Quote; state: QuoteFollowUpState }>();
    for (const entry of followUpEntries) {
      if (entry.quote.projectId && !map.has(entry.quote.projectId)) {
        map.set(entry.quote.projectId, { quote: entry.quote, state: entry.state });
      }
    }
    return map;
  }, [followUpEntries]);

  const handleSendGentleReminder = (quote: Quote) => {
    if (!onUpdateQuote) return;
    const reminder = buildGentleReminder(quote);
    const email = quote.clientEmail?.trim() || '';
    const updated = recordQuoteFollowUpContact(quote, {
      now: new Date(),
      note: email
        ? `Gentle reminder opened in email to ${email}`
        : 'Gentle reminder message copied for follow-up'
    });
    onUpdateQuote(updated);

    const copyText = `${reminder.subject}\n\n${reminder.body}`;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(copyText).catch(() => undefined);
    }
    if (email) {
      const link = document.createElement('a');
      link.href = `mailto:${email}?subject=${encodeURIComponent(
        reminder.subject
      )}&body=${encodeURIComponent(reminder.body)}`;
      link.target = '_blank';
      link.rel = 'noopener';
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      link.remove();
    }

    const nextDue = updated.followUpDueDate
      ? formatDate(updated.followUpDueDate)
      : '';
    setFollowUpNotice(
      `Gentle reminder ready for ${quote.clientName} (${quote.quoteNumber}). Clock reset${
        nextDue ? ` to ${nextDue}` : ''
      } (${updated.followUpDays} ${updated.followUpDays === 1 ? 'day' : 'days'}).`
    );
  };

  const activeProjects = projects.filter((p) => p.status !== 'completed');
  const totalActiveValue = activeProjects.reduce(
    (acc, p) => acc + (p.contractValueNZD || 0),
    0
  );

  const severityButtons: { id: SeverityFilter; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: pulse.totals.jobs },
    { id: 'blocked', label: 'Blocked', count: pulse.totals.blocked },
    { id: 'attention', label: 'Attention', count: pulse.totals.attention },
    { id: 'healthy', label: 'Healthy', count: pulse.totals.healthy }
  ];

  const handleTriggerSignalAction = (signal: JobSignal) => {
    if (onQuickJobAction) {
      onQuickJobAction(
        signal.jobId,
        signal.nextAction.targetTool,
        signal.nextAction.intakeMode
      );
    } else {
      onOpenProjectDetails(signal.jobId);
    }
  };

  return (
    <div className={`flex-1 min-h-0 flex flex-col ${BENCH_SURFACES.canvas} ${BENCH_TEXT.primary} overflow-hidden`}>
      {/* Thin Telemetry Toolbar */}
      <div className={`${BENCH_SURFACES.chrome} border-b ${BENCH_BORDERS.hairline} px-3 sm:px-4 py-2 shrink-0 space-y-2`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`w-7 h-7 rounded-lg ${BENCH_SURFACES.surface} border ${BENCH_BORDERS.hairline} flex items-center justify-center shrink-0`}>
              <FolderKanban className="w-3.5 h-3.5 text-sky-400" />
            </div>
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
              <h1 className="text-sm font-semibold text-white tracking-tight">Jobs</h1>
              <div className={`text-xs ${BENCH_TEXT.numeric} ${BENCH_TEXT.secondary} flex flex-wrap items-center gap-x-1.5`}>
                <span>{activeProjects.length} active</span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className={pulse.totals.blocked > 0 ? 'text-rose-300 font-semibold' : BENCH_TEXT.muted}>
                  {pulse.totals.blocked} blocked
                </span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className={pulse.totals.attention > 0 ? 'text-amber-300 font-semibold' : BENCH_TEXT.muted}>
                  {pulse.totals.attention} attention
                </span>
                <span aria-hidden="true" className="hidden sm:inline text-slate-600">·</span>
                <span className={`hidden sm:inline ${BENCH_TEXT.muted}`}>
                  {formatNZD(totalActiveValue)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <div className={`inline-flex items-center ${BENCH_SURFACES.surface} p-0.5 rounded-lg border ${BENCH_BORDERS.hairline}`}>
              <button
                type="button"
                onClick={() => setViewFormat('list')}
                className={`min-h-[44px] sm:min-h-[30px] inline-flex items-center gap-1 px-3 sm:px-2.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  viewFormat === 'list'
                    ? 'bg-sky-600/25 text-white border border-sky-500/45'
                    : `${BENCH_TEXT.secondary} hover:text-white border border-transparent`
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>List</span>
              </button>
              <button
                type="button"
                onClick={() => setViewFormat('board')}
                className={`min-h-[44px] sm:min-h-[30px] inline-flex items-center gap-1 px-3 sm:px-2.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  viewFormat === 'board'
                    ? 'bg-sky-600/25 text-white border border-sky-500/45'
                    : `${BENCH_TEXT.secondary} hover:text-white border border-transparent`
                }`}
              >
                <Kanban className="w-3.5 h-3.5" />
                <span>Board</span>
              </button>
              {leadsContent && (
                <button
                  type="button"
                  onClick={() => setViewFormat('enquiries')}
                  className={`min-h-[44px] sm:min-h-[30px] inline-flex items-center gap-1 px-3 sm:px-2.5 rounded-md text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                    viewFormat === 'enquiries'
                      ? 'bg-sky-600/25 text-white border border-sky-500/45'
                      : `${BENCH_TEXT.secondary} hover:text-white border border-transparent`
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Leads{leadsCount > 0 ? ` (${leadsCount})` : ''}</span>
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
              className={`min-h-[44px] sm:min-h-[32px] inline-flex items-center gap-1.5 px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${BENCH_FOCUS_RING} ${
                canCreate
                  ? 'text-white bg-sky-600 hover:bg-sky-500 cursor-pointer'
                  : 'text-slate-500 bg-slate-800 cursor-not-allowed'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Job</span>
            </button>
          </div>
        </div>

        {viewFormat !== 'enquiries' && (
          <div className={`pt-2 border-t ${BENCH_BORDERS.subtle} flex flex-wrap items-center justify-between gap-2`}>
            <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
              <div className="flex items-center gap-1 overflow-x-auto max-w-full">
                {severityButtons.map((btn) => {
                  const active = severityFilter === btn.id;
                  return (
                    <button
                      key={btn.id}
                      type="button"
                      onClick={() => setSeverityFilter(btn.id)}
                      className={`min-h-[44px] sm:min-h-0 sm:h-8 px-3 sm:px-2.5 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer border transition-colors ${BENCH_FOCUS_RING} ${
                        active
                          ? `bg-sky-600/20 ${BENCH_BORDERS.active} text-white`
                          : `${BENCH_SURFACES.surface} ${BENCH_BORDERS.hairline} ${BENCH_TEXT.secondary} hover:text-white`
                      }`}
                    >
                      <span>{btn.label}</span>
                      <span className={`${BENCH_TEXT.numeric} text-[11px] ${active ? 'text-sky-300' : BENCH_TEXT.muted}`}>
                        {btn.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="relative flex-1 min-w-[160px] max-w-xs">
                <Search className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 ${BENCH_TEXT.muted} pointer-events-none`} />
                <input
                  type="text"
                  placeholder="Filter address, job #, client..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  aria-label="Filter jobs"
                  className={`w-full min-h-[44px] sm:min-h-0 sm:h-8 pl-8 pr-10 sm:pr-7 text-xs ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg text-white placeholder-slate-400 focus:outline-none focus:border-sky-500`}
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    aria-label="Clear search"
                    className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center text-slate-400 hover:text-white sm:right-2 sm:h-auto sm:w-auto cursor-pointer"
                  >
                    <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  </button>
                )}
              </div>

              <select
                value={stageFilter}
                onChange={(e) => setStageFilter(e.target.value)}
                aria-label="Filter by stage"
                className={`min-h-[44px] sm:min-h-0 sm:h-8 text-xs ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg px-2.5 sm:px-2 text-slate-200 focus:outline-none focus:border-sky-500 cursor-pointer`}
              >
                <option value="all">All Stages</option>
                {STAGES.map((st) => (
                  <option key={st.key} value={st.key}>
                    {st.label}
                  </option>
                ))}
              </select>

              {(searchTerm !== '' || stageFilter !== 'all' || severityFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setStageFilter('all');
                    setSeverityFilter('all');
                  }}
                  className="min-h-[44px] sm:min-h-0 text-xs text-sky-300 hover:text-white px-3 sm:px-2 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>

            <span className={`text-[11px] ${BENCH_TEXT.muted} ${BENCH_TEXT.numeric}`}>
              {filteredEntries.length}/{projects.length}
            </span>
          </div>
        )}
      </div>

      {/* Lens Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2.5 sm:p-4">
        {viewFormat === 'enquiries' && leadsContent ? (
          <div className="max-w-[1600px] mx-auto">{leadsContent}</div>
        ) : (
          <div className="max-w-[1600px] mx-auto space-y-2.5">
            {stageNotice && (
              <div className="bg-amber-950/60 border border-amber-500/45 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs text-amber-200">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>{stageNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setStageNotice(null)}
                  className="text-amber-300 hover:text-white cursor-pointer"
                  aria-label="Dismiss stage notice"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {followUpNotice && (
              <div className="bg-emerald-950/55 border border-emerald-500/45 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs text-emerald-200">
                <span>{followUpNotice}</span>
                <button
                  type="button"
                  onClick={() => setFollowUpNotice(null)}
                  className="text-emerald-300 hover:text-white cursor-pointer"
                  aria-label="Dismiss follow-up notice"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {viewFormat !== 'enquiries' && followUpEntries.length > 0 && (
              <div
                data-testid="quote-follow-up-list"
                className="rounded-xl border border-amber-500/45 bg-amber-950/35 p-3 space-y-2.5"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
                  <Clock className="h-4 w-4 shrink-0" />
                  <span>Open quotes needing a follow-up</span>
                  <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[11px] tabular-nums">
                    {followUpEntries.length}
                  </span>
                </div>
                {followUpEntries.map(({ quote, state, project }) => (
                  <div
                    key={quote.id}
                    className="rounded-lg border border-amber-500/35 bg-slate-950/45 p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenProjectDetails(project.id)}
                        className={`min-w-0 flex-1 rounded-lg text-left ${BENCH_FOCUS_RING}`}
                      >
                        <span className="block truncate text-sm font-semibold text-white">
                          {project.title}
                        </span>
                        <span className="mt-0.5 block text-[11px] text-slate-300">
                          {quote.quoteNumber} · Version {quote.version || 1}.0 ·{' '}
                          {formatNZD(quote.totalNZD)}
                        </span>
                      </button>
                      <span className="shrink-0 rounded-full border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                        {state.dueToday ? 'Due today' : `Quiet ${state.daysOverdue}d`}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-300">
                      <span>
                        Owner: <span className="font-semibold text-slate-100">{state.owner}</span>
                      </span>
                      <span>
                        Next: <span className="font-semibold text-slate-100">{state.nextAction}</span>
                      </span>
                      <span>Due {state.dueDate ? formatDate(state.dueDate) : '—'}</span>
                      {quote.lastContactAt && (
                        <span>
                          Last contact {formatDate(quote.lastContactAt.slice(0, 10))}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSendGentleReminder(quote)}
                      disabled={!onUpdateQuote}
                      className={`inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-3.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-400 disabled:opacity-50 sm:w-auto ${BENCH_FOCUS_RING}`}
                    >
                      <Mail className="h-4 w-4" />
                      <span>Send gentle reminder</span>
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* DENSE SIGNAL LIST */}
            {viewFormat === 'list' && (
              <>
                {filteredEntries.length > 0 ? (
                  <>
                    <div className="space-y-2.5 md:hidden">
                      {filteredEntries.map(({ project, signal }) => (
                        <article
                          key={project.id}
                          className={`space-y-3 rounded-xl border p-3.5 ${
                            project.id === selectedProjectId
                              ? 'border-sky-500/45 bg-sky-950/35'
                              : `${BENCH_SURFACES.surface} ${BENCH_BORDERS.hairline}`
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <button
                              type="button"
                              onClick={() => onOpenProjectDetails(project.id)}
                              className={`min-h-[48px] min-w-0 flex-1 rounded-lg text-left ${BENCH_FOCUS_RING}`}
                            >
                              <span className="flex items-center gap-1.5 text-[11px] font-semibold">
                                <span
                                  aria-hidden="true"
                                  className={`h-1.5 w-1.5 rounded-[2px] ${severityDotClass(signal.severity)}`}
                                />
                                <span className={severityTextClass(signal.severity)}>
                                  {signal.severityLabel}
                                </span>
                              </span>
                              <span className="mt-1 block truncate text-base font-semibold leading-tight text-white">
                                {signal.address || signal.title}
                              </span>
                              <span className="mt-0.5 block truncate text-xs text-slate-400">
                                {signal.projectNumber}
                                {signal.clientName ? ` · ${signal.clientName}` : ''}
                              </span>
                            </button>
                            <div className="shrink-0 text-right">
                              <span className={`block text-sm font-semibold text-slate-100 ${BENCH_TEXT.numeric}`}>
                                {signal.contractValueNZD > 0
                                  ? formatNZD(signal.contractValueNZD)
                                  : '—'}
                              </span>
                              <span className="mt-0.5 block text-[11px] text-slate-400">
                                {signal.areaM2}m² · {signal.pitchDeg}°
                              </span>
                            </div>
                          </div>

                          {followUpByProjectId.get(project.id) && (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/35 bg-amber-950/35 px-2.5 py-2 text-[11px] text-amber-200">
                              <span className="min-w-0 truncate font-semibold">
                                Needs follow-up: {followUpByProjectId.get(project.id)!.quote.quoteNumber}
                                {' · '}
                                {followUpByProjectId.get(project.id)!.state.dueToday
                                  ? 'due today'
                                  : `quiet ${followUpByProjectId.get(project.id)!.state.daysOverdue}d`}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSendGentleReminder(followUpByProjectId.get(project.id)!.quote);
                                }}
                                disabled={!onUpdateQuote}
                                className={`min-h-[40px] shrink-0 rounded-lg bg-amber-500 px-2.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 ${BENCH_FOCUS_RING}`}
                              >
                                Remind
                              </button>
                            </div>
                          )}

                          <JobFlowStrip
                            steps={(flowByJobId.get(project.id) || deriveJobFlow(project, quotes)).steps}
                            tone="dark"
                          />

                          <div className="flex items-stretch gap-2">
                            {onOpenJobFiles && (
                              <button
                                type="button"
                                onClick={() => onOpenJobFiles(project.id)}
                                className={`inline-flex min-h-[48px] min-w-[96px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-600/80 bg-slate-800/80 px-3 text-xs font-semibold text-slate-100 transition-colors hover:bg-slate-700 ${BENCH_FOCUS_RING}`}
                              >
                                <FolderOpen aria-hidden="true" className="h-4 w-4" />
                                <span>Files</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleTriggerSignalAction(signal)}
                              className={`inline-flex min-h-[48px] min-w-0 flex-1 items-center justify-between gap-2 rounded-xl bg-sky-600 px-3.5 text-left text-white transition-colors hover:bg-sky-500 ${BENCH_FOCUS_RING}`}
                            >
                              <span className="min-w-0">
                                <span className="block text-[10px] font-semibold uppercase tracking-wide text-sky-100/80">
                                  Next step
                                </span>
                                <span className="block truncate text-sm font-semibold">
                                  {signal.nextAction.label}
                                </span>
                              </span>
                              <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
                            </button>
                          </div>
                        </article>
                      ))}
                    </div>

                    <div className={`hidden md:block ${BENCH_SURFACES.surface} border ${BENCH_BORDERS.hairline} rounded-xl overflow-hidden divide-y divide-[color:var(--bench-border-subtle)]`}>
                    {filteredEntries.map(({ project, signal }) => (
                      <SignalNodeRow
                        key={project.id}
                        title={signal.address || signal.title}
                        code={signal.projectNumber}
                        subtitle={signal.clientName}
                        severity={signal.severity}
                        severityLabel={signal.severityLabel}
                        stageLabel={
                          (flowByJobId.get(project.id) || deriveJobFlow(project, quotes)).allDone
                            ? 'Complete'
                            : `${(flowByJobId.get(project.id) || deriveJobFlow(project, quotes)).currentLabel} step`
                        }
                        metaItems={buildJobSignalMetaItems(signal)}
                        valueText={
                          signal.contractValueNZD > 0
                            ? formatNZD(signal.contractValueNZD)
                            : undefined
                        }
                        isFocused={project.id === selectedProjectId}
                        onSelect={() => onOpenProjectDetails(project.id)}
                        trailingControls={
                          <div className="flex items-center gap-1.5">
                            {onOpenJobFiles && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenJobFiles(project.id);
                                }}
                                className={`min-h-[44px] md:min-h-[30px] px-2.5 rounded-lg text-xs font-semibold text-slate-200 bg-slate-800/70 hover:bg-slate-700 border border-slate-600/70 cursor-pointer inline-flex items-center gap-1 ${BENCH_FOCUS_RING}`}
                                title={`Open files for ${signal.projectNumber}`}
                              >
                                <FolderOpen className="w-3.5 h-3.5" />
                                <span>Files</span>
                              </button>
                            )}
                            <select
                              value={signal.stage}
                              disabled={!canMoveStage}
                              aria-label={`Stage for ${signal.projectNumber}`}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) =>
                                handleChangeStage(
                                  project,
                                  e.target.value as JobWorkflowStage
                                )
                              }
                              className={`min-h-[44px] md:min-h-[30px] text-xs font-medium rounded-lg px-2 border ${BENCH_BORDERS.hairline} focus:outline-none focus:border-sky-500 ${
                                canMoveStage
                                  ? `${BENCH_SURFACES.input} text-slate-200 cursor-pointer`
                                  : 'bg-slate-900/50 text-slate-500 cursor-not-allowed'
                              }`}
                            >
                              {STAGES.map((s) => {
                                const check = evaluateStageTransition({
                                  fromStage: signal.stage,
                                  toStage: s.key,
                                  role: activeRole,
                                  enforceStrictSequence: true
                                });
                                return (
                                  <option
                                    key={s.key}
                                    value={s.key}
                                    disabled={s.key !== signal.stage && !check.allowed}
                                  >
                                    {s.shortLabel}
                                  </option>
                                );
                              })}
                            </select>

                            {!signal.hasGeometry && onQuickJobAction && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onQuickJobAction(
                                    project.id,
                                    'measure_model',
                                    'aerial'
                                  );
                                }}
                                className={`min-h-[44px] md:min-h-[30px] px-2.5 rounded-lg text-xs font-semibold text-cyan-200 bg-cyan-950/60 hover:bg-cyan-900/70 border border-cyan-500/40 cursor-pointer inline-flex items-center gap-1 ${BENCH_FOCUS_RING}`}
                                title="Launch LINZ Aerial takeoff"
                              >
                                <Compass className="w-3.5 h-3.5" />
                                <span>Aerial</span>
                              </button>
                            )}
                          </div>
                        }
                        actionLabel={signal.nextAction.label}
                        onAction={() => handleTriggerSignalAction(signal)}
                      />
                    ))}
                    </div>
                  </>
                ) : (
                  <LensEmptyState
                    message="No jobs match the current filter."
                    actionLabel="Clear filters"
                    onAction={() => {
                      setSearchTerm('');
                      setStageFilter('all');
                      setSeverityFilter('all');
                    }}
                  />
                )}
              </>
            )}

            {/* DENSE STAGE BOARD */}
            {viewFormat === 'board' && (
              <div className="flex flex-col md:flex-row gap-2.5 md:overflow-x-auto pb-2">
                {visibleBoardColumns.map((column) => {
                  const colEntries = filteredEntries.filter(
                    ({ signal }) => signal.stage === column.key
                  );
                  const colValue = colEntries.reduce(
                    (acc, { signal }) => acc + (signal.contractValueNZD || 0),
                    0
                  );

                  return (
                    <div
                      key={column.key}
                      className={`w-full md:w-72 md:flex-shrink-0 ${BENCH_SURFACES.surface} rounded-xl p-2 flex flex-col md:max-h-[calc(100dvh-215px)] border ${BENCH_BORDERS.hairline}`}
                    >
                      <div className={`px-1.5 pb-2 mb-2 border-b ${BENCH_BORDERS.subtle} flex items-center justify-between gap-2`}>
                        <div className="min-w-0">
                          <h2 className="text-xs font-semibold text-white truncate">
                            {column.shortLabel}
                          </h2>
                          <span className={`text-[11px] ${BENCH_TEXT.muted} ${BENCH_TEXT.numeric}`}>
                            {formatNZD(colValue)}
                          </span>
                        </div>
                        <span className={`text-xs font-semibold ${BENCH_TEXT.secondary} ${BENCH_TEXT.numeric}`}>
                          {colEntries.length}
                        </span>
                      </div>

                      <div className="flex-1 overflow-y-auto space-y-2 pr-0.5">
                        {colEntries.map(({ project, signal }) => (
                          <SignalNodeCard
                            key={project.id}
                            title={signal.address || signal.title}
                            code={signal.projectNumber}
                            subtitle={signal.clientName}
                            metricRight={`${signal.areaM2}m²`}
                            severity={signal.severity}
                            severityLabel={signal.severityLabel}
                            metaText={
                              signal.conflictMessages[0] ||
                              `${signal.pitchDeg}° · ${signal.profile}`
                            }
                            valueText={
                              signal.contractValueNZD > 0
                                ? formatNZD(signal.contractValueNZD)
                                : undefined
                            }
                            isSelected={project.id === selectedProjectId}
                            onSelect={() => onOpenProjectDetails(project.id)}
                            footerControls={
                              <div className="flex flex-wrap items-center gap-1">
                                {onOpenJobFiles && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onOpenJobFiles(project.id);
                                    }}
                                    className={`min-h-[44px] sm:min-h-[26px] px-2 rounded-md text-[11px] font-semibold text-slate-200 bg-slate-800/70 hover:bg-slate-700 cursor-pointer inline-flex items-center gap-1 ${BENCH_FOCUS_RING}`}
                                    title={`Open files for ${signal.projectNumber}`}
                                  >
                                    <FolderOpen className="w-3.5 h-3.5" />
                                    <span>Files</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleTriggerSignalAction(signal);
                                  }}
                                  className={`min-h-[40px] sm:min-h-[26px] px-2 rounded-md text-[11px] font-semibold text-sky-300 hover:text-white hover:bg-sky-600/20 cursor-pointer ${BENCH_FOCUS_RING}`}
                                >
                                  {signal.nextAction.label}
                                </button>
                                {column.key !== 'completed' && canMoveStage && (
                                  <button
                                    type="button"
                                    onClick={(e) => handleAdvanceStage(e, project)}
                                    className={`min-h-[40px] min-w-[40px] sm:min-h-[26px] sm:min-w-[26px] inline-flex items-center justify-center ${BENCH_TEXT.muted} hover:text-white hover:bg-slate-800 rounded-md cursor-pointer ${BENCH_FOCUS_RING}`}
                                    title="Advance stage"
                                    aria-label={`Advance ${signal.projectNumber} stage`}
                                  >
                                    <ArrowRight className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            }
                          />
                        ))}

                        {colEntries.length === 0 && (
                          <div className={`py-3 text-center text-[11px] ${BENCH_TEXT.muted}`}>
                            Empty
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
