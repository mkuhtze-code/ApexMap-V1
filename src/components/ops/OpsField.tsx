import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Calendar,
  FolderKanban,
  LayoutGrid,
  Plus,
  Search,
  Smartphone,
  Users,
  X
} from 'lucide-react';
import { JobWorkflowStage, Lead, Project, Quote } from '../../types/crm';
import { JobSignal, LeadSignal, OperationPulse } from '../../ops/signals';
import { buildOpsFieldModel, OpsFieldFilter, OpsProbeView } from '../../ops/fieldModel';
import { CompanySettings } from '../../lib/companySettings';
import { ActiveToolId } from '../../utils/jobStages';
import { RoofPlane } from '../../types/exactRoofing';
import { deriveJobProgress, formatCompactMoney, getColorsteelSwatch } from './JobEntity';
import { readProjectRoofPlanes } from '../../utils/roofModelState';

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
  onOpenBusiness?: () => void;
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

const FOCUS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0284c7] focus-visible:ring-offset-2 focus-visible:ring-offset-paper';

const TONE_CLASS: Record<'danger' | 'warning' | 'muted', string> = {
  danger: 'text-danger',
  warning: 'text-warning',
  muted: 'text-muted'
};

function streetOf(signal: JobSignal): string {
  return (signal.address || signal.title || 'Untitled job').split(',')[0].trim();
}

function reasonFromNextAction(code: JobSignal['nextAction']['code']): string {
  switch (code) {
    case 'resolve_conflicts':
      return 'Open conflicts to fix';
    case 'open_measure':
      return 'Roof model not saved';
    case 'open_aerial':
      return 'No roof model yet';
    case 'open_flashings':
      return 'Flashings not assigned';
    case 'open_order':
      return 'Takeoff not run';
    case 'open_quote':
      return 'Quote not built';
    case 'set_delivery':
      return 'Delivery date is empty';
    case 'schedule_install':
      return 'Install not scheduled';
    case 'open_site':
      return 'Site stage not started';
    default:
      return 'Needs a move';
  }
}

function jobStateReason(signal: JobSignal): { text: string; tone: 'danger' | 'warning' | 'muted' } {
  const conflicts = signal.geometryConflictCount + signal.flashingConflictCount;
  if (signal.severity === 'blocked') {
    if (conflicts > 0) {
      return {
        text: `${conflicts} conflict${conflicts === 1 ? '' : 's'} to fix`,
        tone: 'danger'
      };
    }
    if (signal.completenessBlockerCount > 0) {
      const count = signal.completenessBlockerCount;
      return { text: `${count} blocker${count === 1 ? '' : 's'} open`, tone: 'danger' };
    }
    return { text: signal.nextAction.label, tone: 'danger' };
  }
  if (signal.timeSeverity === 'overdue') {
    return { text: signal.timeSummaryLabel || 'Overdue', tone: 'warning' };
  }
  if (signal.logisticsFlags.missingDeliveryMethod) {
    return { text: 'Delivery date is empty', tone: 'warning' };
  }
  if (signal.timeSeverity === 'due_soon') {
    return { text: signal.timeSummaryLabel || 'Due soon', tone: 'warning' };
  }
  if (signal.stage === 'completed') {
    return { text: 'Completed', tone: 'muted' };
  }
  if (signal.severity === 'attention') {
    return { text: reasonFromNextAction(signal.nextAction.code), tone: 'warning' };
  }
  return { text: reasonFromNextAction(signal.nextAction.code), tone: 'muted' };
}

function severityDot(signal: JobSignal): string {
  if (signal.severity === 'blocked') return 'bg-danger';
  if (signal.severity === 'attention') return 'bg-warning';
  return 'bg-success';
}

function severityText(signal: JobSignal): string {
  if (signal.severity === 'blocked') return 'text-danger';
  if (signal.severity === 'attention') return 'text-warning';
  return 'text-success';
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
  const progress = deriveJobProgress(signal, project);
  const reason = jobStateReason(signal);
  const isComplete = signal.stage === 'completed';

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
      className={`group flex cursor-pointer flex-col overflow-hidden rounded-md border bg-surface transition-colors ${FOCUS} ${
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
          <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${severityDot(signal)}`} />
          <span className={`text-[11px] font-medium ${severityText(signal)}`}>
            {signal.severityLabel}
          </span>
        </div>
        <span className="absolute right-2 top-2 font-mono text-[11px] tabular-nums text-muted">
          {progress}%
        </span>
      </div>

      <div className="flex flex-1 flex-col p-3">
        <div className="flex items-start justify-between gap-2">
          <span className="rounded border border-line bg-raised px-1.5 py-0.5 text-[11px] font-medium text-ink-2">
            {signal.stageLabel}
          </span>
          <span className="shrink-0 font-mono text-[13px] font-semibold tabular-nums text-ink">
            {formatCompactMoney(signal.contractValueNZD)}
          </span>
        </div>
        <h3 className="mt-1.5 truncate text-sm font-semibold text-ink">{streetOf(signal)}</h3>
        <p className="mt-0.5 truncate text-xs text-muted">{signal.clientName || 'No client'}</p>
        <p className="mt-1 truncate font-mono text-[11px] tabular-nums text-muted">
          {signal.areaM2}m² · {signal.pitchDeg}° · {signal.projectNumber}
        </p>
        <p className={`mt-2 truncate text-[11px] ${TONE_CLASS[reason.tone]}`}>{reason.text}</p>

        <div className="mt-auto flex items-center justify-between gap-2 pt-3">
          <span className="truncate text-[11px] text-muted">
            {signal.deliveryLabel || 'Delivery unset'}
          </span>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              if (isComplete) {
                onOpen();
              } else {
                onAction();
              }
            }}
            className={`inline-flex h-8 shrink-0 items-center gap-1 rounded border border-cobalt/40 bg-surface px-2.5 text-[11px] font-semibold text-cobalt transition-colors hover:bg-cobalt-tint ${FOCUS}`}
          >
            <span className="max-w-[150px] truncate">
              {isComplete ? 'Open job' : signal.nextAction.label}
            </span>
            <ArrowRight aria-hidden="true" className="h-3 w-3 shrink-0" />
          </button>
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
  onOpenProbe,
  onOpenBusiness
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<OpsFieldFilter>(initialFilter);
  const [stageFilter, setStageFilter] = useState<JobWorkflowStage | 'all'>('all');
  const [probesOpen, setProbesOpen] = useState(false);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const probesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setFilter(initialFilter);
  }, [initialFilter]);

  useEffect(() => {
    if (!probesOpen) return;
    const onOutside = (event: MouseEvent) => {
      if (probesRef.current && !probesRef.current.contains(event.target as Node)) {
        setProbesOpen(false);
      }
    };
    const onEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setProbesOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [probesOpen]);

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

  const nextMoves = useMemo(() => {
    return visibleJobs
      .filter(
        (signal) =>
          signal.severity !== 'healthy' ||
          signal.timeSeverity === 'overdue' ||
          signal.timeSeverity === 'due_soon' ||
          signal.logisticsFlags.missingDeliveryMethod
      )
      .filter((signal) => !dismissed.includes(signal.jobId))
      .slice(0, 3);
  }, [visibleJobs, dismissed]);

  const showLeads =
    stageFilter === 'all' &&
    (filter === 'leads'
      ? fieldModel.matchingLeads.length > 0
      : filter === 'all' && fieldModel.unlinkedLeads.length > 0);
  const leadsToShow = filter === 'leads' ? fieldModel.matchingLeads : fieldModel.unlinkedLeads;
  const hasResults = visibleJobs.length > 0 || showLeads;
  const hasActiveFilter = filter !== 'all' || searchQuery.trim().length > 0;

  const handleQuickAction = (signal: JobSignal) => {
    onQuickJobAction(
      signal.jobId,
      signal.nextAction.targetTool,
      signal.nextAction.intakeMode,
      signal.nextAction.flashingModeHint
    );
  };

  const resetFilters = () => {
    setFilter('all');
    setStageFilter('all');
    setSearchQuery('');
    setDismissed([]);
  };

  const probeOptions: {
    id: OpsProbeView;
    label: string;
    detail: string;
    icon: React.FC<{ className?: string }>;
  }[] = [
    { id: 'status_board', label: 'Jobs list', detail: 'Sortable stage table', icon: FolderKanban },
    { id: 'leads', label: 'Leads board', detail: 'Enquiry stages', icon: Users },
    { id: 'schedule', label: 'Schedule', detail: 'Crew and delivery dates', icon: Calendar },
    { id: 'site_visit', label: 'Site visits', detail: 'Field checks and photos', icon: Smartphone }
  ];

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-paper">
      <div className="mx-auto w-full max-w-[1680px] px-4 pb-16 pt-6 sm:px-6">
        <header>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold tracking-tight text-ink">Field</h1>
                {onOpenBusiness && (
                  <button
                    type="button"
                    onClick={onOpenBusiness}
                    className="inline-flex min-h-[32px] items-center gap-1 rounded border border-line bg-surface px-2 text-[11px] font-semibold text-ink-2 hover:text-ink cursor-pointer"
                  >
                    <BarChart3 className="h-3.5 w-3.5" />
                    <span>Business</span>
                  </button>
                )}
              </div>
              <p className="mt-1 font-mono text-xs tabular-nums text-muted">
                {pulse.totals.jobs} jobs · {fieldModel.summary.blockedJobs} blocked ·{' '}
                {fieldModel.summary.dueThisWeek} due · {fieldModel.summary.quotesAwaiting} quotes ·{' '}
                {fieldModel.summary.openLeadsCount} leads
              </p>
            </div>

            <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
              <div className="relative min-w-[200px] flex-1 sm:max-w-[300px]">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Search address, job #, client..."
                  aria-label="Search jobs"
                  className={`h-9 w-full rounded border border-line bg-surface pl-8 pr-8 text-xs text-ink placeholder:text-muted hover:border-line-strong focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-cobalt/15`}
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className={`absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-muted hover:bg-raised hover:text-ink ${FOCUS}`}
                  >
                    <X aria-hidden="true" className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="relative" ref={probesRef}>
                <button
                  type="button"
                  onClick={() => setProbesOpen((open) => !open)}
                  aria-expanded={probesOpen}
                  className={`inline-flex h-9 items-center gap-1.5 rounded border border-line bg-surface px-2.5 text-xs font-medium text-ink-2 transition-colors hover:border-line-strong hover:text-ink ${FOCUS}`}
                >
                  <LayoutGrid aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>Lists</span>
                </button>

                {probesOpen && (
                  <div className="absolute right-0 z-40 mt-1.5 w-60 overflow-hidden rounded-md border border-line bg-surface p-1 shadow-lg">
                    <div className="px-2 py-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
                      Secondary lists
                    </div>
                    {probeOptions.map((option) => {
                      const Icon = option.icon;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => {
                            setProbesOpen(false);
                            onOpenProbe(option.id);
                          }}
                          className={`flex w-full items-start gap-2.5 rounded px-2 py-2 text-left transition-colors hover:bg-raised ${FOCUS}`}
                        >
                          <Icon aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
                          <span className="min-w-0">
                            <span className="block text-xs font-semibold text-ink">
                              {option.label}
                            </span>
                            <span className="block text-[11px] text-muted">{option.detail}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {canCreateJob && (
                <button
                  type="button"
                  onClick={onQuickNewJob}
                  className={`inline-flex h-9 items-center gap-1.5 rounded bg-cobalt px-3 text-xs font-semibold text-white transition-colors hover:bg-cobalt-hover ${FOCUS}`}
                >
                  <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>New job</span>
                </button>
              )}
            </div>
          </div>

          <nav
            aria-label="Job filters"
            className="mt-4 flex items-center gap-1.5 overflow-x-auto pb-1"
          >
            {FILTER_OPTIONS.map((option) => {
              const active = filter === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setFilter(option.id)}
                  aria-pressed={active}
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded border px-2.5 text-xs font-medium transition-colors ${FOCUS} ${
                    active
                      ? 'border-ink bg-ink text-white'
                      : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink'
                  }`}
                >
                  <span>{option.label}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active ? 'text-white/70' : 'text-muted'
                    }`}
                  >
                    {fieldModel.filterCounts[option.id]}
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 border-t border-line pt-2.5">
            <span className="mr-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
              Stages
            </span>
            <button
              type="button"
              onClick={() => setStageFilter('all')}
              className={`rounded-sm px-1.5 py-0.5 text-[11px] transition-colors ${FOCUS} ${
                stageFilter === 'all'
                  ? 'bg-cobalt-tint font-semibold text-cobalt'
                  : 'text-muted hover:bg-raised hover:text-ink'
              }`}
            >
              All <span className="font-mono tabular-nums">{orderedJobs.length}</span>
            </button>
            {stageCounts.map((stage) => (
              <button
                key={stage.id}
                type="button"
                onClick={() => setStageFilter(stageFilter === stage.id ? 'all' : stage.id)}
                className={`rounded-sm px-1.5 py-0.5 text-[11px] transition-colors ${FOCUS} ${
                  stageFilter === stage.id
                    ? 'bg-cobalt-tint font-semibold text-cobalt'
                    : 'text-muted hover:bg-raised hover:text-ink'
                }`}
              >
                {stage.label}{' '}
                <span className="font-mono tabular-nums">{stage.count}</span>
              </button>
            ))}
          </div>
        </header>

        <section aria-label="Next moves" className="mt-7">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
              Next moves
            </h2>
            <span className="text-[11px] text-muted">Ranked by urgency, then value</span>
          </div>

          {nextMoves.length === 0 ? (
            <p className="mt-2 rounded-md border border-line bg-surface px-4 py-3 text-sm text-muted">
              Nothing needs a move today.
            </p>
          ) : (
            <div className="mt-2 divide-y divide-line overflow-hidden rounded-md border border-line bg-surface">
              {nextMoves.map((signal, index) => {
                const reason = jobStateReason(signal);
                return (
                  <div
                    key={signal.jobId}
                    className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5"
                  >
                    <span className="w-4 shrink-0 font-mono text-[11px] tabular-nums text-muted">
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
                      <span className={`block truncate text-xs ${TONE_CLASS[reason.tone]}`}>
                        {reason.text}
                      </span>
                    </button>
                    <span className="hidden shrink-0 font-mono text-xs tabular-nums text-ink-2 sm:block">
                      {formatCompactMoney(signal.contractValueNZD)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleQuickAction(signal)}
                      className={`inline-flex h-8 shrink-0 items-center gap-1 rounded border border-cobalt/40 bg-surface px-2.5 text-[11px] font-semibold text-cobalt transition-colors hover:bg-cobalt-tint ${FOCUS}`}
                    >
                      <span>{signal.nextAction.label}</span>
                      <ArrowRight aria-hidden="true" className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDismissed((prev) => [...prev, signal.jobId])}
                      aria-label="Not now"
                      title="Not now"
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded text-muted transition-colors hover:bg-raised hover:text-ink ${FOCUS}`}
                    >
                      <X aria-hidden="true" className="h-3.5 w-3.5" />
                    </button>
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
                <span className="ml-2 font-mono text-[11px] font-normal tabular-nums text-muted">
                  {visibleJobs.length}
                </span>
              </h2>
              <span className="font-mono text-[11px] tabular-nums text-muted">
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
                  <span className="ml-2 font-mono text-[11px] font-normal tabular-nums text-muted">
                    {leadsToShow.length}
                  </span>
                </h2>
              </div>

              <div className="mt-3 divide-y divide-line overflow-hidden rounded-md border border-line bg-surface">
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
                      <span className="hidden shrink-0 text-[11px] font-semibold text-cobalt sm:block">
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
            <div className="rounded-md border border-line bg-surface px-4 py-10 text-center">
              <p className="text-sm font-semibold text-ink">
                {searchQuery ? `No jobs match "${searchQuery}".` : 'No jobs in this filter.'}
              </p>
              <p className="mt-1 text-xs text-muted">Clear the search or show all jobs.</p>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className={`mt-3 inline-flex h-8 items-center rounded border border-line bg-surface px-3 text-xs font-semibold text-ink hover:bg-raised ${FOCUS}`}
                >
                  Show all jobs
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
