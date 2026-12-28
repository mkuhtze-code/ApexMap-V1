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
import { UI_FOCUS_RING, type UiStatusTone } from '../ui/tokens';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  PageHeader,
  SearchInput,
  SegmentedControl,
  Select,
  StatusChip
} from '../ui/primitives';
import {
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

function severityTone(severity: JobSignalSeverity): UiStatusTone {
  return severity === 'blocked' ? 'blocked' : severity === 'attention' ? 'due' : 'done';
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
    <div className="app-page flex-1 min-h-0 space-y-4 overflow-y-auto overscroll-contain bg-paper text-ink">
      <div className="space-y-3">
        <PageHeader
          title="Jobs"
          description={
            <span className="font-mono tabular-nums">
              {activeProjects.length} active ·{' '}
              <span className={pulse.totals.blocked > 0 ? 'font-semibold text-danger' : ''}>
                {pulse.totals.blocked} blocked
              </span>{' '}
              ·{' '}
              <span className={pulse.totals.attention > 0 ? 'font-semibold text-warning' : ''}>
                {pulse.totals.attention} attention
              </span>{' '}
              · {formatNZD(totalActiveValue)}
            </span>
          }
          actions={
            <Button
              variant="primary"
              size="md"
              onClick={onAddNewProject}
              disabled={!canCreate}
              title={
                canCreate
                  ? 'Create a new job'
                  : `Role "${ROLE_LABELS[activeRole]}" cannot create jobs`
              }
            >
              <Plus className="h-4 w-4" />
              <span>New job</span>
            </Button>
          }
        />

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            label="Jobs view"
            size="sm"
            value={viewFormat}
            onChange={(next) => setViewFormat(next as 'list' | 'board' | 'enquiries')}
            options={[
              { id: 'list', label: 'List', icon: <List className="h-3.5 w-3.5" /> },
              { id: 'board', label: 'Board', icon: <Kanban className="h-3.5 w-3.5" /> },
              ...(leadsContent
                ? [
                    {
                      id: 'enquiries',
                      label: `Leads${leadsCount > 0 ? ` (${leadsCount})` : ''}`,
                      icon: <Users className="h-3.5 w-3.5" />
                    }
                  ]
                : [])
            ]}
          />
          {viewFormat !== 'enquiries' ? (
            <span className="ml-auto font-mono text-xs tabular-nums text-muted">
              {filteredEntries.length}/{projects.length} jobs
            </span>
          ) : null}
        </div>

        {viewFormat !== 'enquiries' && (
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="flex max-w-full flex-wrap items-center gap-1.5">
              {severityButtons.map((btn) => (
                <Chip
                  key={btn.id}
                  tone="info"
                  selected={severityFilter === btn.id}
                  onClick={() => setSeverityFilter(btn.id)}
                >
                  <span>{btn.label}</span>
                  <span className="font-mono text-[11px] tabular-nums">{btn.count}</span>
                </Chip>
              ))}
            </div>

            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:justify-end">
              <SearchInput
                value={searchTerm}
                onChange={setSearchTerm}
                ariaLabel="Filter jobs"
                placeholder="Search jobs"
                className="min-w-0 flex-1 basis-40 sm:max-w-xs"
              />

              <div className="w-[150px] shrink-0">
                <Select
                  value={stageFilter}
                  onChange={(e) => setStageFilter(e.target.value)}
                  aria-label="Filter by stage"
                  className="text-xs"
                >
                  <option value="all">All stages</option>
                  {STAGES.map((st) => (
                    <option key={st.key} value={st.key}>
                      {st.label}
                    </option>
                  ))}
                </Select>
              </div>

              {searchTerm !== '' || stageFilter !== 'all' || severityFilter !== 'all' ? (
                <Button
                  variant="link"
                  size="sm"
                  onClick={() => {
                    setSearchTerm('');
                    setStageFilter('all');
                    setSeverityFilter('all');
                  }}
                >
                  Clear all
                </Button>
              ) : null}
            </div>
          </div>
        )}
      </div>

      {/* Lens Body */}
      <div className="space-y-3">
        {viewFormat === 'enquiries' && leadsContent ? (
          <div className="w-full">{leadsContent}</div>
        ) : (
          <div className="w-full space-y-3">
            {stageNotice && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2.5 text-xs text-ink-2">
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 text-warning" />
                  <span>{stageNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setStageNotice(null)}
                  className={`flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted hover:bg-raised hover:text-ink ${UI_FOCUS_RING}`}
                  aria-label="Dismiss stage notice"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {followUpNotice && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2.5 text-xs text-ink-2">
                <div className="flex min-w-0 items-center gap-2">
                  <StatusChip tone="done">Reminder ready</StatusChip>
                  <span className="min-w-0">{followUpNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setFollowUpNotice(null)}
                  className={`flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted hover:bg-raised hover:text-ink ${UI_FOCUS_RING}`}
                  aria-label="Dismiss follow-up notice"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {viewFormat !== 'enquiries' && followUpEntries.length > 0 && (
              <Card data-testid="quote-follow-up-list" className="space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <Clock className="h-4 w-4 shrink-0 text-warning" />
                  <span>Open quotes needing a follow-up</span>
                  <StatusChip tone="due">{followUpEntries.length}</StatusChip>
                </div>
                {followUpEntries.map(({ quote, state, project }) => (
                  <div
                    key={quote.id}
                    className="space-y-2 rounded-md border border-line bg-raised p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenProjectDetails(project.id)}
                        className={`min-w-0 flex-1 rounded-md text-left ${UI_FOCUS_RING}`}
                      >
                        <span className="block truncate text-sm font-semibold text-ink">
                          {project.title}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted">
                          {quote.quoteNumber} · Version {quote.version || 1}.0 ·{' '}
                          {formatNZD(quote.totalNZD)}
                        </span>
                      </button>
                      <StatusChip tone={state.dueToday ? 'due' : 'blocked'}>
                        {state.dueToday ? 'Due today' : `Quiet ${state.daysOverdue}d`}
                      </StatusChip>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-2">
                      <span>
                        Owner: <span className="font-semibold text-ink">{state.owner}</span>
                      </span>
                      <span>
                        Next: <span className="font-semibold text-ink">{state.nextAction}</span>
                      </span>
                      <span>Due {state.dueDate ? formatDate(state.dueDate) : '—'}</span>
                      {quote.lastContactAt && (
                        <span>
                          Last contact {formatDate(quote.lastContactAt.slice(0, 10))}
                        </span>
                      )}
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleSendGentleReminder(quote)}
                      disabled={!onUpdateQuote}
                      className="w-full sm:w-auto"
                    >
                      <Mail className="h-4 w-4" />
                      <span>Send gentle reminder</span>
                    </Button>
                  </div>
                ))}
              </Card>
            )}

            {/* DENSE SIGNAL LIST */}
            {viewFormat === 'list' && (
              <>
                {filteredEntries.length > 0 ? (
                  <>
                    <div className="space-y-3 md:hidden">
                      {filteredEntries.map(({ project, signal }) => (
                        <Card
                          key={project.id}
                          className={`space-y-3 ${
                            project.id === selectedProjectId ? 'ring-1 ring-cobalt' : ''
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <button
                              type="button"
                              onClick={() => onOpenProjectDetails(project.id)}
                              className={`min-h-[48px] min-w-0 flex-1 rounded-md text-left ${UI_FOCUS_RING}`}
                            >
                              <StatusChip tone={severityTone(signal.severity)}>
                                {signal.severityLabel}
                              </StatusChip>
                              <span className="mt-1 block truncate text-base font-semibold leading-tight text-ink">
                                {signal.address || signal.title}
                              </span>
                              <span className="mt-0.5 block truncate text-xs text-muted">
                                {signal.projectNumber}
                                {signal.clientName ? ` · ${signal.clientName}` : ''}
                              </span>
                            </button>
                            {signal.contractValueNZD > 0 || signal.areaM2 > 0 || signal.pitchDeg > 0 ? (
                              <div className="shrink-0 text-right">
                                {signal.contractValueNZD > 0 ? (
                                  <span className="block font-mono text-sm font-semibold tabular-nums text-ink">
                                    {formatNZD(signal.contractValueNZD)}
                                  </span>
                                ) : null}
                                {signal.areaM2 > 0 || signal.pitchDeg > 0 ? (
                                  <span className="mt-0.5 block font-mono text-xs tabular-nums text-muted">
                                    {[
                                      signal.areaM2 > 0 ? `${signal.areaM2}m²` : null,
                                      signal.pitchDeg > 0 ? `${signal.pitchDeg}°` : null
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </span>
                                ) : null}
                              </div>
                            ) : null}
                          </div>

                          {followUpByProjectId.get(project.id) && (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-raised px-2.5 py-2 text-xs text-ink-2">
                              <span className="flex min-w-0 items-center gap-2">
                                <StatusChip tone="due">Follow-up</StatusChip>
                                <span className="min-w-0 truncate font-semibold text-ink">
                                  {followUpByProjectId.get(project.id)!.quote.quoteNumber}
                                  {' · '}
                                  {followUpByProjectId.get(project.id)!.state.dueToday
                                    ? 'due today'
                                    : `quiet ${followUpByProjectId.get(project.id)!.state.daysOverdue}d`}
                                </span>
                              </span>
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSendGentleReminder(
                                    followUpByProjectId.get(project.id)!.quote
                                  );
                                }}
                                disabled={!onUpdateQuote}
                              >
                                Remind
                              </Button>
                            </div>
                          )}

                          <JobFlowStrip
                            steps={(flowByJobId.get(project.id) || deriveJobFlow(project, quotes)).steps}
                            tone="light"
                            size="sm"
                          />

                          <div className="flex items-stretch gap-2">
                            {onOpenJobFiles && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => onOpenJobFiles(project.id)}
                                className="min-w-[96px]"
                              >
                                <FolderOpen aria-hidden="true" className="h-4 w-4" />
                                <span>Files</span>
                              </Button>
                            )}
                            <div className="flex min-w-0 flex-1">
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => handleTriggerSignalAction(signal)}
                                className="w-full justify-between px-3.5 text-left text-cobalt"
                              >
                                <span className="min-w-0">
                                  <span className="block text-[11px] font-medium uppercase tracking-wide text-muted">
                                    Next step
                                  </span>
                                  <span className="block truncate text-sm font-semibold">
                                    {signal.nextAction.label}
                                  </span>
                                </span>
                                <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
                              </Button>
                            </div>
                          </div>
                        </Card>
                      ))}
                    </div>

                    <Card padded={false} className="hidden overflow-hidden divide-y divide-line md:block">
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
                          <div className="flex flex-wrap items-center gap-1.5">
                            {onOpenJobFiles && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenJobFiles(project.id);
                                }}
                                className="px-2.5 text-xs"
                                title={`Open files for ${signal.projectNumber}`}
                              >
                                <FolderOpen className="h-3.5 w-3.5" />
                                <span>Files</span>
                              </Button>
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
                              className="min-h-[44px] cursor-pointer rounded-md border border-line-strong bg-surface px-2 text-xs font-medium text-ink focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-brand/30 disabled:cursor-not-allowed disabled:bg-sunken disabled:text-muted md:min-h-[30px]"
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
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onQuickJobAction(
                                    project.id,
                                    'measure_model',
                                    'aerial'
                                  );
                                }}
                                className="px-2.5 text-xs"
                                title="Launch LINZ Aerial takeoff"
                              >
                                <Compass className="h-3.5 w-3.5" />
                                <span>Aerial</span>
                              </Button>
                            )}
                          </div>
                        }
                        actionLabel={signal.nextAction.label}
                        onAction={() => handleTriggerSignalAction(signal)}
                      />
                    ))}
                    </Card>
                  </>
                ) : (
                  <EmptyState
                    title={projects.length === 0 ? 'No jobs yet.' : 'No jobs match the current filter.'}
                    description={
                      projects.length === 0
                        ? 'Jobs holds every active job from measure to handover. Add a job to start.'
                        : 'Clear the search and filters to see all jobs.'
                    }
                    action={
                      projects.length === 0 && canCreate ? (
                        <Button variant="secondary" size="sm" onClick={onAddNewProject}>
                          <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                          <span>New job</span>
                        </Button>
                      ) : projects.length > 0 ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setSearchTerm('');
                            setStageFilter('all');
                            setSeverityFilter('all');
                          }}
                        >
                          Clear filters
                        </Button>
                      ) : undefined
                    }
                  />
                )}
              </>
            )}

            {/* DENSE STAGE BOARD */}
            {viewFormat === 'board' && filteredEntries.length === 0 && (
              <EmptyState
                title={projects.length === 0 ? 'No jobs yet.' : 'No jobs match the current filter.'}
                description={
                  projects.length === 0
                    ? 'Jobs holds every active job from measure to handover. Add a job to start.'
                    : 'Clear the search and filters to see the board.'
                }
                action={
                  projects.length === 0 && canCreate ? (
                    <Button variant="secondary" size="sm" onClick={onAddNewProject}>
                      <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>New job</span>
                    </Button>
                  ) : projects.length > 0 ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setSearchTerm('');
                        setStageFilter('all');
                        setSeverityFilter('all');
                      }}
                    >
                      Clear filters
                    </Button>
                  ) : undefined
                }
              />
            )}
            {viewFormat === 'board' && filteredEntries.length > 0 && (
              <div className="flex flex-col gap-3 pb-2 md:flex-row md:overflow-x-auto">
                {visibleBoardColumns.map((column) => {
                  const colEntries = filteredEntries.filter(
                    ({ signal }) => signal.stage === column.key
                  );
                  const colValue = colEntries.reduce(
                    (acc, { signal }) => acc + (signal.contractValueNZD || 0),
                    0
                  );

                  return (
                    <Card
                      key={column.key}
                      padded={false}
                      className={`${colEntries.length === 0 ? 'hidden md:flex' : 'flex'} w-full flex-col self-start p-2 md:max-h-[calc(100dvh-215px)] md:w-72 md:flex-shrink-0`}
                    >
                      <div className="mb-2 flex items-center justify-between gap-2 border-b border-line px-1.5 pb-2">
                        <div className="min-w-0">
                          <h2 className="truncate text-xs font-semibold text-ink">
                            {column.shortLabel}
                          </h2>
                          <span className="font-mono text-xs tabular-nums text-muted">
                            {formatNZD(colValue)}
                          </span>
                        </div>
                        <span className="font-mono text-xs font-semibold tabular-nums text-ink-2">
                          {colEntries.length}
                        </span>
                      </div>

                      <div className="flex-1 space-y-2 overflow-y-auto pr-0.5">
                        {colEntries.map(({ project, signal }) => (
                          <SignalNodeCard
                            key={project.id}
                            title={signal.address || signal.title}
                            code={signal.projectNumber}
                            subtitle={signal.clientName}
                            metricRight={signal.areaM2 > 0 ? `${signal.areaM2}m²` : undefined}
                            severity={signal.severity}
                            severityLabel={signal.severityLabel}
                            metaText={
                              signal.conflictMessages[0] ||
                              [
                                signal.pitchDeg > 0 ? `${signal.pitchDeg}°` : null,
                                signal.profile || null
                              ]
                                .filter(Boolean)
                                .join(' · ') || undefined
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
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onOpenJobFiles(project.id);
                                    }}
                                    className="px-2.5 text-xs"
                                    title={`Open files for ${signal.projectNumber}`}
                                  >
                                    <FolderOpen className="h-3.5 w-3.5" />
                                    <span>Files</span>
                                  </Button>
                                )}
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleTriggerSignalAction(signal);
                                  }}
                                  className="min-w-0 max-w-full px-2.5 text-xs text-cobalt"
                                >
                                  <span className="truncate">{signal.nextAction.label}</span>
                                </Button>
                                {column.key !== 'completed' && canMoveStage && (
                                  <button
                                    type="button"
                                    onClick={(e) => handleAdvanceStage(e, project)}
                                    className={`inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-md text-muted hover:bg-raised hover:text-ink md:min-h-[32px] md:min-w-[32px] ${UI_FOCUS_RING}`}
                                    title="Advance stage"
                                    aria-label={`Advance ${signal.projectNumber} stage`}
                                  >
                                    <ArrowRight className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            }
                          />
                        ))}

                        {colEntries.length === 0 && (
                          <div className="px-1.5 py-2 text-xs text-muted">No jobs in this stage.</div>
                        )}
                      </div>
                    </Card>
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
