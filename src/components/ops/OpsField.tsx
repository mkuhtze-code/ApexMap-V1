import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Clock3,
  FolderKanban,
  Plus,
  Search,
  SlidersHorizontal,
  Smartphone,
  Undo2,
  Users,
  X
} from 'lucide-react';
import { JobWorkflowStage, Lead, Project, Quote } from '../../types/crm';
import { JobSignal, LeadSignal, OperationPulse } from '../../ops/signals';
import { buildOpsFieldModel, OpsFieldFilter, OpsProbeView } from '../../ops/fieldModel';
import {
  FIELD_SNOOZE_STORAGE_KEY,
  SnoozedJob,
  activeSnoozes,
  describeJobMove,
  parseSnoozes,
  selectNextMoves,
  snoozeJob,
  snoozedJobIds,
  unsnoozeJob
} from '../../ops/fieldMoves';
import { CompanySettings } from '../../lib/companySettings';
import { ActiveToolId } from '../../utils/jobStages';
import { RoofPlane } from '../../types/exactRoofing';
import { formatCompactMoney, getColorsteelSwatch } from './JobEntity';
import { readProjectRoofPlanes } from '../../utils/roofModelState';
import { BottomSheet, Button, EmptyState, StatusChip } from '../../ui/primitives';
import { UI_ELEVATION, UI_FOCUS_RING } from '../../ui/tokens';
import type { UiStatusTone } from '../../ui/tokens';
import type { MoveTone } from '../../ops/fieldMoves';

interface Props {
  pulse: OperationPulse;
  leads: Lead[];
  projects: Project[];
  quotes: Quote[];
  companySettings: CompanySettings;
  activeProjectId?: string;
  activeProjectLabel?: string;
  canCreateJob?: boolean;
  initialFilter?: OpsFieldFilter;
  onFocusJob: (signal: JobSignal) => void;
  onQuickJobAction: (
    projectId: string,
    tool: ActiveToolId,
    intakeMode?: 'aerial' | 'plan_triage',
    flashingModeHint?: 'assign' | 'designer' | 'workshop'
  ) => void;
  onSelectLeadEntity: (leadSignal: LeadSignal) => void;
  onQuickNewJob: () => void;
  onResumeActiveJob?: () => void;
  onOpenCommandPalette?: () => void;
  onOpenProbe: (probe: OpsProbeView) => void;
}

const FILTER_OPTIONS: { id: OpsFieldFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'blocked', label: 'Blocked' },
  { id: 'time', label: 'Due' },
  { id: 'logistics', label: 'Logistics' },
  { id: 'commercial', label: 'Quotes' },
  { id: 'leads', label: 'Leads' }
];

const STAGE_ORDER: { id: JobWorkflowStage; label: string }[] = [
  { id: 'enquiry_measure', label: 'Enquiry & Measure' },
  { id: 'quoting', label: 'Quoting' },
  { id: 'quote_sent', label: 'Quote Sent' },
  { id: 'pre_start', label: 'Pre-Start' },
  { id: 'active_onsite', label: 'On-Site' },
  { id: 'qa_snagging', label: 'QA & Handover' },
  { id: 'completed', label: 'Completed' }
];

const FOCUS = UI_FOCUS_RING;

const TONE_CLASS: Record<MoveTone, string> = {
  danger: 'text-danger',
  warning: 'text-warning',
  muted: 'text-muted'
};

const RANK_CLASS = ['text-cobalt', 'text-ink-2', 'text-muted'];

function streetOf(signal: JobSignal): string {
  return (signal.address || signal.title || 'Untitled job').split(',')[0].trim();
}

function severityTone(signal: JobSignal): UiStatusTone {
  if (signal.severity === 'blocked') return 'blocked';
  if (signal.severity === 'attention') return 'due';
  return 'done';
}

const RoofPlanThumb: React.FC<{
  planes: RoofPlane[];
  swatchHex: string;
}> = ({ planes, swatchHex }) => {
  const validPlanes = planes.filter(
    (plane) => Array.isArray(plane.planPolygon) && plane.planPolygon.length >= 3
  );

  if (validPlanes.length > 0) {
    const points = validPlanes.flatMap((plane) => plane.planPolygon);
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const spanX = Math.max(...xs) - minX || 1;
    const spanY = Math.max(...ys) - minY || 1;
    const scale = Math.min((240 - 16) / spanX, (84 - 16) / spanY);
    const offsetX = (240 - spanX * scale) / 2;
    const offsetY = (84 - spanY * scale) / 2;
    const projectPoint = (point: { x: number; y: number }) =>
      `${offsetX + (point.x - minX) * scale},${offsetY + (point.y - minY) * scale}`;

    return (
      <svg viewBox="0 0 240 84" className="h-full w-full" aria-hidden="true">
        {validPlanes.map((plane) => {
          const cx =
            offsetX +
            (plane.planPolygon.reduce((sum, point) => sum + point.x, 0) /
              plane.planPolygon.length -
              minX) *
              scale;
          const cy =
            offsetY +
            (plane.planPolygon.reduce((sum, point) => sum + point.y, 0) /
              plane.planPolygon.length -
              minY) *
              scale;
          return (
            <g key={plane.id}>
              <polygon
                points={plane.planPolygon.map(projectPoint).join(' ')}
                fill={plane.color || swatchHex}
                fillOpacity={0.2}
                stroke="#3d434a"
                strokeWidth={1.1}
                strokeLinejoin="round"
              />
              <text
                x={cx}
                y={cy}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize={11}
                fontFamily="'JetBrains Mono', monospace"
                fill="#5a6270"
              >
                {plane.code}
              </text>
            </g>
          );
        })}
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 240 84" className="h-full w-full" aria-hidden="true">
      <rect
        x="18"
        y="12"
        width="204"
        height="60"
        fill={swatchHex}
        fillOpacity={0.16}
        stroke="#3d434a"
        strokeWidth={1.2}
      />
      <line x1="82" y1="42" x2="158" y2="42" stroke="#16181b" strokeWidth={1.3} />
      <line x1="18" y1="12" x2="82" y2="42" stroke="#3d434a" strokeWidth={0.9} />
      <line x1="18" y1="72" x2="82" y2="42" stroke="#3d434a" strokeWidth={0.9} />
      <line x1="222" y1="12" x2="158" y2="42" stroke="#3d434a" strokeWidth={0.9} />
      <line x1="222" y1="72" x2="158" y2="42" stroke="#3d434a" strokeWidth={0.9} />
      <line
        x1="18"
        y1="76"
        x2="222"
        y2="76"
        stroke="#bdb6a8"
        strokeDasharray="2 3"
        strokeWidth={0.9}
      />
    </svg>
  );
};

const PlanTile: React.FC<{
  signal: JobSignal;
  project?: Project;
  isActive: boolean;
  onOpen: () => void;
  onAction: () => void;
}> = ({ signal, project, isActive, onOpen, onAction }) => {
  const swatch = getColorsteelSwatch(signal.colorName);
  const roofPlanes = useMemo(() => readProjectRoofPlanes(project), [project]);
  const move = describeJobMove(signal);
  const deliveryOrSchedule = signal.deliveryLabel || signal.scheduleLabel;

  return (
    <article
      role="button"
      tabIndex={0}
      aria-label={`Open ${streetOf(signal)}`}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen();
        }
      }}
      className={`group flex cursor-pointer flex-col overflow-hidden rounded-lg border bg-surface transition-colors ${FOCUS} ${
        isActive
          ? 'border-cobalt ring-1 ring-cobalt/25'
          : 'border-line hover:border-line-strong'
      }`}
    >
      <div className="paper-grid relative h-[96px] border-b border-line">
        <div className="absolute inset-0 p-2">
          <RoofPlanThumb planes={roofPlanes} swatchHex={swatch.hex} />
        </div>
        <div className="absolute left-2 top-2 flex items-center gap-1.5">
          <StatusChip tone={severityTone(signal)}>{signal.severityLabel}</StatusChip>
        </div>
      </div>

      <div className="flex flex-1 flex-col p-3 md:p-4">
        <div className="flex items-start justify-between gap-2">
          <span className="truncate text-xs font-medium text-muted">{signal.stageLabel}</span>
          <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-ink">
            {formatCompactMoney(signal.contractValueNZD)}
          </span>
        </div>
        <h3 className="mt-1.5 truncate text-sm font-semibold text-ink">{streetOf(signal)}</h3>
        <p className="mt-0.5 truncate text-xs text-muted">{signal.clientName || 'No client'}</p>
        <p className="mt-1 truncate font-mono text-xs tabular-nums text-muted">
          {signal.areaM2}m² · {signal.pitchDeg}° · {signal.projectNumber}
        </p>
        <p className={`mt-2 truncate text-xs ${TONE_CLASS[move.tone]}`}>{move.reason}</p>

        <div className="mt-auto flex items-center justify-between gap-2 pt-3">
          <span className="truncate text-xs text-muted">{deliveryOrSchedule || ''}</span>
          <Button
            variant="secondary"
            size="sm"
            onClick={(event) => {
              event.stopPropagation();
              onAction();
            }}
            className="border-cobalt/40 text-cobalt hover:bg-cobalt-tint"
          >
            <span className="max-w-[150px] truncate">{move.actionLabel}</span>
            <ArrowRight aria-hidden="true" className="h-3 w-3 shrink-0" />
          </Button>
        </div>
      </div>
    </article>
  );
};

export const OpsField: React.FC<Props> = ({
  pulse,
  leads,
  projects,
  quotes,
  companySettings,
  activeProjectId,
  canCreateJob = true,
  initialFilter = 'all',
  onFocusJob,
  onQuickJobAction,
  onSelectLeadEntity,
  onQuickNewJob,
  onOpenProbe
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<OpsFieldFilter>(initialFilter);
  const [stageFilter, setStageFilter] = useState<JobWorkflowStage | 'all'>('all');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [snoozes, setSnoozes] = useState<SnoozedJob[]>(() =>
    parseSnoozes(typeof window !== 'undefined' ? window.localStorage.getItem(FIELD_SNOOZE_STORAGE_KEY) : null)
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setFilter(initialFilter);
  }, [initialFilter]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(FIELD_SNOOZE_STORAGE_KEY, JSON.stringify(snoozes));
  }, [snoozes]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const active = activeSnoozes(snoozes, nowMs);
    if (active.length !== snoozes.length) {
      setSnoozes(active);
    }
  }, [snoozes, nowMs]);

  const fieldModel = useMemo(
    () =>
      buildOpsFieldModel({
        pulse,
        leads,
        projects,
        quotes,
        companySettings,
        filter,
        query: searchQuery
      }),
    [pulse, leads, projects, quotes, companySettings, filter, searchQuery]
  );

  const orderedJobs = fieldModel.allMatchingEntities;

  const projectById = useMemo(() => {
    const map = new Map<string, Project>();
    projects.forEach((project) => map.set(project.id, project));
    return map;
  }, [projects]);

  const leadsById = useMemo(() => {
    const map = new Map<string, Lead>();
    leads.forEach((lead) => map.set(lead.id, lead));
    return map;
  }, [leads]);

  const stageCounts = useMemo(
    () =>
      STAGE_ORDER.map((stage) => ({
        ...stage,
        count: orderedJobs.filter((signal) => signal.stage === stage.id).length
      })).filter((stage) => stage.count > 0),
    [orderedJobs]
  );

  const visibleJobs = useMemo(
    () =>
      stageFilter === 'all'
        ? orderedJobs
        : orderedJobs.filter((signal) => signal.stage === stageFilter),
    [orderedJobs, stageFilter]
  );

  const visibleTotal = useMemo(
    () => visibleJobs.reduce((sum, signal) => sum + (signal.contractValueNZD || 0), 0),
    [visibleJobs]
  );

  const activeSnoozeList = useMemo(() => activeSnoozes(snoozes, nowMs), [snoozes, nowMs]);
  const snoozedIds = useMemo(() => snoozedJobIds(snoozes, nowMs), [snoozes, nowMs]);
  const nextMoves = useMemo(() => selectNextMoves(visibleJobs, snoozedIds, 3), [visibleJobs, snoozedIds]);

  const showLeads =
    stageFilter === 'all' &&
    (filter === 'leads'
      ? fieldModel.matchingLeads.length > 0
      : filter === 'all' && fieldModel.unlinkedLeads.length > 0);
  const leadsToShow = filter === 'leads' ? fieldModel.matchingLeads : fieldModel.unlinkedLeads;
  const hasResults = visibleJobs.length > 0 || showLeads;
  const hasActiveFilter =
    filter !== 'all' || stageFilter !== 'all' || searchQuery.trim().length > 0;
  const hasFilterChips = filter !== 'all' || stageFilter !== 'all';
  const activeFilterLabel = FILTER_OPTIONS.find((option) => option.id === filter)?.label || 'All';
  const activeStageLabel = STAGE_ORDER.find((stage) => stage.id === stageFilter)?.label;

  const handleQuickAction = (signal: JobSignal) => {
    onQuickJobAction(
      signal.jobId,
      signal.nextAction.targetTool,
      signal.nextAction.intakeMode,
      signal.nextAction.flashingModeHint
    );
  };

  const handleSnooze = (signal: JobSignal) => {
    const current = Date.now();
    setNowMs(current);
    setSnoozes((prev) => snoozeJob(prev, signal.jobId, current));
  };

  const handleUndoSnooze = () => {
    const current = Date.now();
    setNowMs(current);
    const active = activeSnoozes(snoozes, current);
    const last = active[active.length - 1];
    if (!last) return;
    setSnoozes((prev) => unsnoozeJob(prev, last.jobId));
  };

  const resetFilters = () => {
    setFilter('all');
    setStageFilter('all');
    setSearchQuery('');
  };

  const probeOptions: {
    id: OpsProbeView;
    label: string;
    detail: string;
    icon: React.FC<{ className?: string }>;
  }[] = [
    { id: 'status_board', label: 'Jobs list', detail: 'All jobs by stage', icon: FolderKanban },
    { id: 'leads', label: 'Leads board', detail: 'Enquiry stages', icon: Users },
    { id: 'schedule', label: 'Schedule', detail: 'Crew and delivery dates', icon: Calendar },
    { id: 'site_visit', label: 'Site visits', detail: 'Field checks and photos', icon: Smartphone }
  ];

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-paper">
      <div className="mx-auto w-full max-w-[1680px] px-3 pb-16 pt-4 sm:px-4 sm:pt-5 lg:px-6">
        <header>
          <h1 className="text-[22px] font-bold leading-7 text-ink md:text-2xl md:leading-[30px]">
            Field
          </h1>

          <div className="mt-3 flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search address, job #, client..."
                aria-label="Search jobs"
                className="h-11 w-full rounded-md border border-line-strong bg-surface pl-8 pr-10 text-sm text-ink placeholder:text-muted transition-colors focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-brand/30 md:h-10"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className={`absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:bg-raised hover:text-ink ${FOCUS}`}
                >
                  <X aria-hidden="true" className="h-4 w-4" />
                </button>
              )}
            </div>

            <Button
              variant="secondary"
              size="md"
              onClick={() => setFiltersOpen(true)}
              aria-haspopup="dialog"
              className="px-2.5 sm:px-3"
            >
              <SlidersHorizontal aria-hidden="true" className="h-4 w-4" />
              <span>Filters</span>
              {hasFilterChips && (
                <span className="rounded bg-cobalt-tint px-1.5 font-mono text-xs tabular-nums text-cobalt">
                  {(filter !== 'all' ? 1 : 0) + (stageFilter !== 'all' ? 1 : 0)}
                </span>
              )}
            </Button>

            {canCreateJob && (
              <Button variant="secondary" size="md" onClick={onQuickNewJob} className="px-2.5 sm:px-3">
                <Plus aria-hidden="true" className="h-4 w-4" />
                <span className="hidden sm:inline">New job</span>
                <span className="sm:hidden">New</span>
              </Button>
            )}
          </div>

          {hasFilterChips && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="Active filters">
              {filter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setFilter('all')}
                  aria-label={`Clear ${activeFilterLabel} filter`}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-cobalt/40 bg-cobalt-tint px-2.5 text-xs font-semibold text-cobalt transition-colors hover:bg-surface ${FOCUS}`}
                >
                  <span>{activeFilterLabel}</span>
                  <span className="font-mono tabular-nums">
                    {fieldModel.filterCounts[filter]}
                  </span>
                  <X aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              )}
              {stageFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setStageFilter('all')}
                  aria-label={`Clear ${activeStageLabel} filter`}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-cobalt/40 bg-cobalt-tint px-2.5 text-xs font-semibold text-cobalt transition-colors hover:bg-surface ${FOCUS}`}
                >
                  <span>{activeStageLabel}</span>
                  <X aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={resetFilters}
                className={`min-h-[36px] px-1.5 text-xs font-medium text-muted hover:text-ink ${FOCUS}`}
              >
                Clear all
              </button>
            </div>
          )}
        </header>

        <section aria-label="Next moves" className="mt-5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted">
              Next moves
            </h2>
            <div className="flex items-center gap-3">
              {activeSnoozeList.length > 0 && (
                <span className="inline-flex items-center gap-1.5 text-xs text-muted">
                  <Clock3 aria-hidden="true" className="h-3.5 w-3.5" />
                  <span className="font-mono tabular-nums">{activeSnoozeList.length} snoozed</span>
                  <button
                    type="button"
                    onClick={handleUndoSnooze}
                    className={`inline-flex min-h-[44px] items-center gap-1 rounded-md px-1.5 font-semibold text-cobalt hover:bg-raised md:min-h-[32px] ${FOCUS}`}
                  >
                    <Undo2 aria-hidden="true" className="h-3.5 w-3.5" />
                    Undo
                  </button>
                </span>
              )}
              <span className="hidden text-xs text-muted sm:inline">Ranked by urgency, then value</span>
            </div>
          </div>

          {nextMoves.length === 0 ? (
            <p className="mt-2 rounded-lg border border-line bg-surface px-4 py-3 text-sm text-muted">
              {activeSnoozeList.length > 0
                ? 'Nothing else needs a move today. Snoozed jobs return tomorrow.'
                : 'Nothing needs a move today.'}
            </p>
          ) : (
            <div className="mt-2 divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
              {nextMoves.map((signal, index) => {
                const move = describeJobMove(signal);
                return (
                  <div
                    key={signal.jobId}
                    className="flex flex-col gap-3 px-3 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-4"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <span
                        className={`w-4 shrink-0 pt-0.5 font-mono text-sm font-semibold tabular-nums ${
                          RANK_CLASS[index] || 'text-muted'
                        }`}
                      >
                        {index + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => onFocusJob(signal)}
                        className={`min-w-0 flex-1 text-left ${FOCUS}`}
                      >
                        <span className="block truncate text-sm font-semibold text-ink">
                          {streetOf(signal)}
                        </span>
                        <span className={`block truncate text-xs font-medium ${TONE_CLASS[move.tone]}`}>
                          {move.reason}
                        </span>
                        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-xs tabular-nums text-muted">
                          <span className="text-ink-2">
                            {formatCompactMoney(signal.contractValueNZD)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{signal.stageLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{signal.clientName || signal.projectNumber}</span>
                        </span>
                      </button>
                    </div>
                    <div className="flex items-center gap-2 pl-7 sm:shrink-0 sm:pl-0">
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => handleQuickAction(signal)}
                        className="min-w-0 flex-1 justify-between sm:flex-none"
                      >
                        <span className="max-w-[190px] truncate">{move.actionLabel}</span>
                        <ArrowRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleSnooze(signal)}
                        aria-label={`Snooze ${streetOf(signal)} until tomorrow`}
                        className="text-muted"
                      >
                        <Clock3 aria-hidden="true" className="h-3.5 w-3.5" />
                        <span>Snooze</span>
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <div className="mt-8 space-y-9">
          <section aria-label="Jobs">
            <div className="flex items-end justify-between gap-3 border-b border-line pb-2">
              <h2 className="text-sm font-semibold text-ink">
                {stageFilter === 'all'
                  ? 'All jobs'
                  : STAGE_ORDER.find((stage) => stage.id === stageFilter)?.label || 'Jobs'}
                <span className="ml-2 font-mono text-xs font-normal tabular-nums text-muted">
                  {visibleJobs.length}
                </span>
              </h2>
              <span className="font-mono text-xs tabular-nums text-muted">
                {formatCompactMoney(visibleTotal)}
              </span>
            </div>

            <div className="mt-3 grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(264px,1fr))]">
              {visibleJobs.map((signal) => (
                <PlanTile
                  key={signal.jobId}
                  signal={signal}
                  project={projectById.get(signal.jobId)}
                  isActive={signal.jobId === activeProjectId}
                  onOpen={() => onFocusJob(signal)}
                  onAction={() => handleQuickAction(signal)}
                />
              ))}
            </div>
          </section>

          {showLeads && (
            <section aria-label="Enquiries">
              <div className="flex items-end justify-between gap-3 border-b border-line pb-2">
                <h2 className="text-sm font-semibold text-ink">
                  {filter === 'leads' ? 'Enquiries' : 'Open enquiries'}
                  <span className="ml-2 font-mono text-xs font-normal tabular-nums text-muted">
                    {leadsToShow.length}
                  </span>
                </h2>
              </div>

              <div className="mt-3 divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
                {leadsToShow.map((leadSignal) => {
                  const rawLead = leadsById.get(leadSignal.leadId);
                  return (
                    <button
                      key={leadSignal.leadId}
                      type="button"
                      onClick={() => onSelectLeadEntity(leadSignal)}
                      className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-raised ${FOCUS}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          leadSignal.severity === 'blocked'
                            ? 'bg-danger'
                            : leadSignal.isOverdue
                            ? 'bg-warning'
                            : 'bg-line-strong'
                        }`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-ink">
                          {(leadSignal.address || leadSignal.clientName).split(',')[0]}
                        </span>
                        <span className="block truncate text-xs text-muted">
                          {leadSignal.clientName} · {leadSignal.stageLabel}
                          {leadSignal.isOverdue ? ` · ${leadSignal.daysOverdue}d late` : ''}
                        </span>
                      </span>
                      <span className="hidden shrink-0 font-mono text-xs tabular-nums text-ink-2 sm:block">
                        {rawLead?.estimatedValueNZD
                          ? formatCompactMoney(rawLead.estimatedValueNZD)
                          : '—'}
                      </span>
                      <span className="hidden shrink-0 text-xs font-semibold text-cobalt sm:block">
                        {leadSignal.nextAction.label}
                      </span>
                      <ArrowRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-cobalt" />
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {!hasResults && (
            <EmptyState
              title={searchQuery ? `No jobs match "${searchQuery}".` : 'No jobs in this filter.'}
              description="Clear the search or show all jobs."
              action={
                hasActiveFilter ? (
                  <Button variant="secondary" size="sm" onClick={resetFilters}>
                    Show all jobs
                  </Button>
                ) : undefined
              }
            />
          )}
        </div>
      </div>

      <BottomSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filters"
        description="Narrow the job wall. Next moves stays ranked for the jobs in view."
      >
        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Status</h3>
          <div className="grid grid-cols-2 gap-2">
            {FILTER_OPTIONS.map((option) => {
              const active = filter === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setFilter(option.id)}
                  aria-pressed={active}
                  className={`flex min-h-[44px] items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs font-semibold transition-colors ${FOCUS} ${
                    active
                      ? 'border-cobalt bg-cobalt-tint text-cobalt'
                      : 'border-line bg-surface text-ink hover:bg-raised'
                  }`}
                >
                  <span className="truncate">{option.label}</span>
                  <span
                    className={`font-mono tabular-nums ${
                      active ? 'text-cobalt' : 'text-muted'
                    }`}
                  >
                    {fieldModel.filterCounts[option.id]}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Stage</h3>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setStageFilter('all')}
              aria-pressed={stageFilter === 'all'}
              className={`min-h-[44px] rounded-md border px-3 text-xs font-semibold transition-colors ${FOCUS} ${
                stageFilter === 'all'
                  ? 'border-cobalt bg-cobalt-tint text-cobalt'
                  : 'border-line bg-surface text-ink hover:bg-raised'
              }`}
            >
              All <span className="font-mono tabular-nums">{orderedJobs.length}</span>
            </button>
            {stageCounts.map((stage) => (
              <button
                key={stage.id}
                type="button"
                onClick={() => setStageFilter(stageFilter === stage.id ? 'all' : stage.id)}
                aria-pressed={stageFilter === stage.id}
                className={`min-h-[44px] rounded-md border px-3 text-xs font-semibold transition-colors ${FOCUS} ${
                  stageFilter === stage.id
                    ? 'border-cobalt bg-cobalt-tint text-cobalt'
                    : 'border-line bg-surface text-ink hover:bg-raised'
                }`}
              >
                {stage.label}{' '}
                <span className="font-mono tabular-nums">{stage.count}</span>
              </button>
            ))}
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Go to</h3>
          <div className="grid grid-cols-2 gap-2">
            {probeOptions.map((option) => {
              const Icon = option.icon;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => {
                    setFiltersOpen(false);
                    onOpenProbe(option.id);
                  }}
                  className={`flex min-h-[48px] items-center gap-2.5 rounded-lg border border-line bg-surface px-3 py-2 text-left transition-colors hover:bg-raised ${FOCUS}`}
                >
                  <Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-muted" />
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-semibold text-ink">
                      {option.label}
                    </span>
                    <span className="block truncate text-xs text-muted">{option.detail}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <Button variant="primary" size="lg" fullWidth onClick={() => setFiltersOpen(false)}>
          Show {visibleJobs.length} {visibleJobs.length === 1 ? 'job' : 'jobs'}
        </Button>
      </BottomSheet>
    </div>
  );
};
