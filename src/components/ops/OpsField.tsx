import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  FolderKanban,
  LayoutGrid,
  Plus,
  Search,
  Smartphone,
  Users,
  X
} from 'lucide-react';
import { Lead, Project, Quote } from '../../types/crm';
import { JobSignal, LeadSignal, OperationPulse } from '../../ops/signals';
import {
  buildOpsFieldModel,
  OpsFieldFilter,
  OpsProbeView,
  sortJobEntitiesDeterministically
} from '../../ops/fieldModel';
import { CompanySettings } from '../../lib/companySettings';
import { ActiveToolId } from '../../utils/jobStages';
import { getPressableProps } from '../../ui/motion';
import { BENCH_BORDERS, BENCH_FOCUS_RING, BENCH_SURFACES, BENCH_TEXT } from '../../ui/tokens';
import { JobEntity, LeadEntity } from './JobEntity';
import { HeroSpecimenCard, SelectedFieldEntity } from './HeroSpecimenCard';
import { VisionKpiStrip } from './VisionKpiStrip';
import { SignalSeverityMark } from './SignalNodeRow';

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

export const OpsField: React.FC<Props> = ({
  pulse,
  leads,
  projects,
  quotes,
  companySettings,
  activeProjectId,
  activeProjectLabel,
  canCreateJob = true,
  initialFilter = 'all',
  onFocusJob,
  onQuickJobAction,
  onSelectLeadEntity,
  onQuickNewJob,
  onResumeActiveJob,
  onOpenCommandPalette,
  onOpenProbe
}) => {
  const reduced = useReducedMotion();
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<OpsFieldFilter>(initialFilter);
  const [activeMetricKey, setActiveMetricKey] = useState<string | null>(null);
  const [probesOpen, setProbesOpen] = useState(false);
  const probesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setFilter(initialFilter);
    setActiveMetricKey(null);
  }, [initialFilter]);

  const orderedJobs = useMemo(
    () => sortJobEntitiesDeterministically(pulse.signals),
    [pulse.signals]
  );

  const [selected, setSelected] = useState<SelectedFieldEntity | null>(() => {
    const preferred =
      (activeProjectId
        ? orderedJobs.find((s) => s.jobId === activeProjectId)
        : undefined) || orderedJobs[0];
    return preferred ? { kind: 'job', signal: preferred } : null;
  });

  useEffect(() => {
    setSelected((prev) => {
      if (prev?.kind === 'job') {
        const refreshed = pulse.signals.find((s) => s.jobId === prev.signal.jobId);
        if (refreshed) return { kind: 'job', signal: refreshed };
      }
      const fallback =
        (activeProjectId
          ? orderedJobs.find((s) => s.jobId === activeProjectId)
          : undefined) || orderedJobs[0];
      return fallback ? { kind: 'job', signal: fallback } : null;
    });
  }, [pulse.signals, orderedJobs, activeProjectId]);

  useEffect(() => {
    if (!probesOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (probesRef.current && !probesRef.current.contains(e.target as Node)) {
        setProbesOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProbesOpen(false);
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

  const projectById = useMemo(() => {
    const map = new Map<string, Project>();
    projects.forEach((p) => map.set(p.id, p));
    return map;
  }, [projects]);

  const leadsById = useMemo(() => {
    const map = new Map<string, Lead>();
    leads.forEach((l) => map.set(l.id, l));
    return map;
  }, [leads]);

  const handleQuickAction = (sig: JobSignal) => {
    onQuickJobAction(
      sig.jobId,
      sig.nextAction.targetTool,
      sig.nextAction.intakeMode,
      sig.nextAction.flashingModeHint
    );
  };

  const handleSelectFilter = (next: OpsFieldFilter) => {
    setFilter(next);
    setActiveMetricKey(null);
  };

  const handleSelectMetricFilter = (metricKey: string, nextFilter: OpsFieldFilter) => {
    if (activeMetricKey === metricKey && filter === nextFilter) {
      setFilter('all');
      setActiveMetricKey(null);
      return;
    }
    setFilter(nextFilter);
    setActiveMetricKey(metricKey);
  };

  const probeOptions: {
    id: OpsProbeView;
    label: string;
    detail: string;
    icon: React.FC<{ className?: string }>;
  }[] = [
    {
      id: 'status_board',
      label: 'Jobs list',
      detail: 'Sortable stage table & board',
      icon: FolderKanban
    },
    {
      id: 'leads',
      label: 'Leads board',
      detail: 'Enquiry stages & follow-ups',
      icon: Users
    },
    {
      id: 'schedule',
      label: 'Schedule',
      detail: 'Crew & HIAB delivery dates',
      icon: Calendar
    },
    {
      id: 'site_visit',
      label: 'Site visits',
      detail: 'Field checklists & QA photos',
      icon: Smartphone
    }
  ];

  const laneSections: {
    id: string;
    label: string;
    accentClass: string;
    borderClass: string;
    items: JobSignal[];
  }[] = [
    {
      id: 'blocked',
      label: 'Blocked',
      accentClass: 'text-rose-300',
      borderClass: 'border-rose-500/35',
      items: fieldModel.lanes.blocked
    },
    {
      id: 'due_logistics',
      label: 'Due & logistics',
      accentClass: 'text-amber-300',
      borderClass: 'border-amber-500/30',
      items: fieldModel.lanes.dueLogistics
    },
    {
      id: 'quotes',
      label: 'Quotes',
      accentClass: 'text-slate-200',
      borderClass: BENCH_BORDERS.hairline,
      items: fieldModel.lanes.quotes
    },
    {
      id: 'active',
      label: 'Active',
      accentClass: 'text-slate-200',
      borderClass: BENCH_BORDERS.hairline,
      items: fieldModel.lanes.active
    }
  ].filter((lane) => lane.items.length > 0);

  const hasActiveFilter = filter !== 'all' || searchQuery.trim().length > 0;
  const topBlockedJobs = useMemo(
    () =>
      orderedJobs.filter(
        (s) => s.severity === 'blocked' || s.timeSeverity === 'overdue'
      ),
    [orderedJobs]
  );

  const showLeadsSection =
    filter === 'leads'
      ? fieldModel.matchingLeads.length > 0
      : filter === 'all' && fieldModel.unlinkedLeads.length > 0;
  const leadsToShow =
    filter === 'leads' ? fieldModel.matchingLeads : fieldModel.unlinkedLeads;

  const hasVisibleEntities = laneSections.length > 0 || showLeadsSection;

  return (
    <div className="archtech-vision-canvas flex-1 min-h-0 flex flex-col text-slate-100 overflow-hidden">
      {/* A. Thin Command Strip */}
      <header className="px-4 sm:px-5 py-2 bg-[#080d18]/90 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2.5 shrink-0 z-20">
        <div className="flex items-center gap-3 min-w-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold text-white tracking-tight truncate">
                Ops Field
              </h1>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setFilter('all');
                    setActiveMetricKey(null);
                    setSearchQuery('');
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-300 hover:text-white cursor-pointer"
                >
                  <span>Reset</span>
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            <p className={`text-[11px] text-slate-400 ${BENCH_TEXT.numeric}`}>
              {pulse.totals.jobs} jobs · {pulse.totals.blocked} blocked ·{' '}
              {fieldModel.summary.openLeadsCount} leads
            </p>
          </div>

          {/* Filter Strip: All | Blocked | Due | Logistics | Quotes | Leads */}
          <nav
            aria-label="Job filters"
            className="hidden lg:flex items-center gap-1 p-1 rounded-lg bg-[#05080f] border border-slate-800/90"
          >
            {FILTER_OPTIONS.map((opt) => {
              const active = filter === opt.id;
              const count = fieldModel.filterCounts[opt.id];
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectFilter(opt.id)}
                  aria-pressed={active}
                  className={`px-2.5 h-7 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${BENCH_FOCUS_RING} ${
                    active
                      ? 'bg-slate-800 text-white border border-slate-600/80'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span
                    className={`text-[11px] ${BENCH_TEXT.numeric} ${
                      active ? 'text-sky-300' : 'text-slate-500'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="relative hidden md:block w-52 lg:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search address, job #, client..."
              aria-label="Search jobs"
              className="w-full h-8 pl-8 pr-7 rounded-lg archtech-vision-well text-xs text-white placeholder-slate-400 focus:outline-none focus:border-sky-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {onOpenCommandPalette && (
            <button
              type="button"
              onClick={onOpenCommandPalette}
              title="Command Palette (Cmd/Ctrl+K)"
              className={`min-h-[40px] sm:min-h-0 sm:h-8 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-slate-300 hover:text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${BENCH_FOCUS_RING}`}
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline text-[11px] font-mono text-slate-400">
                ⌘K
              </span>
            </button>
          )}

          {/* Secondary List / Probe Access */}
          <div className="relative" ref={probesRef}>
            <button
              type="button"
              onClick={() => setProbesOpen((v) => !v)}
              aria-expanded={probesOpen}
              className={`min-h-[40px] sm:min-h-0 sm:h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer border transition-colors ${BENCH_FOCUS_RING} ${
                probesOpen
                  ? 'bg-slate-800 border-sky-400/50 text-white'
                  : 'bg-slate-900 border-slate-700/80 text-slate-300 hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Lists</span>
            </button>

            {probesOpen && (
              <div className="absolute right-0 mt-1.5 w-60 archtech-vision-card rounded-xl p-1.5 z-50 text-xs shadow-2xl">
                <div className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-400 border-b border-slate-800 mb-1">
                  Secondary lists
                </div>
                {probeOptions.map((opt) => {
                  const Icon = opt.icon;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setProbesOpen(false);
                        onOpenProbe(opt.id);
                      }}
                      className="w-full min-h-[40px] sm:min-h-0 px-2.5 py-2 rounded-lg text-left hover:bg-slate-800/80 flex items-start gap-2.5 cursor-pointer transition-colors"
                    >
                      <Icon className="w-4 h-4 text-slate-300 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="font-semibold text-white">{opt.label}</div>
                        <div className="text-[11px] text-slate-400">{opt.detail}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {onResumeActiveJob && activeProjectLabel && (
            <button
              type="button"
              onClick={onResumeActiveJob}
              title={`Resume ${activeProjectLabel}`}
              className={`min-h-[40px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 hover:text-white text-xs font-semibold cursor-pointer whitespace-nowrap truncate max-w-[130px] sm:max-w-[180px] ${BENCH_FOCUS_RING}`}
            >
              <span className="sm:hidden">Resume</span>
              <span className="hidden sm:inline">Resume {activeProjectLabel}</span>
            </button>
          )}

          {canCreateJob && (
            <motion.button
              type="button"
              {...getPressableProps(reduced)}
              onClick={onQuickNewJob}
              className={`min-h-[40px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-sky-700 hover:bg-sky-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${BENCH_FOCUS_RING}`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New job</span>
            </motion.button>
          )}
        </div>
      </header>

      {/* Mobile / Tablet Filter & Search Bar */}
      <div className="lg:hidden px-3.5 pt-2.5 flex flex-col gap-2 shrink-0">
        <div className="md:hidden relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search address, job #, client..."
            aria-label="Search jobs"
            className="w-full min-h-[42px] pl-9 pr-8 rounded-lg archtech-vision-well text-xs text-white placeholder-slate-400 focus:outline-none focus:border-sky-400"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          {FILTER_OPTIONS.map((opt) => {
            const active = filter === opt.id;
            const count = fieldModel.filterCounts[opt.id];
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSelectFilter(opt.id)}
                className={`min-h-[38px] px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer border ${
                  active
                    ? 'bg-slate-800 border-slate-500 text-white'
                    : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                <span>{opt.label}</span>
                <span className={`text-[11px] ${BENCH_TEXT.numeric}`}>{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Ops Field Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 sm:p-5 flex flex-col gap-3.5">
        {/* B. Top Metrics (max 4, real formulas only) */}
        <VisionKpiStrip
          summary={fieldModel.summary}
          activeFilter={filter}
          activeMetricKey={activeMetricKey}
          onSelectMetricFilter={handleSelectMetricFilter}
        />

        {/* C & D. Unified Field Surface + Real Context Rail */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* C. Main Field (ONE surface with operational lanes) */}
          <div className="xl:col-span-8 space-y-4">
            {!hasVisibleEntities ? (
              <div
                className={`${BENCH_SURFACES.surface} border ${BENCH_BORDERS.hairline} rounded-xl px-4 py-8 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-300`}
              >
                <span>
                  {searchQuery
                    ? `No jobs or leads match "${searchQuery}".`
                    : 'No jobs in this filter.'}
                </span>
                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilter('all');
                      setActiveMetricKey(null);
                      setSearchQuery('');
                    }}
                    className={`h-8 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white font-semibold cursor-pointer ${BENCH_FOCUS_RING}`}
                  >
                    Show all jobs
                  </button>
                )}
              </div>
            ) : (
              <>
                {laneSections.map((lane) => (
                  <section
                    key={lane.id}
                    aria-label={lane.label}
                    className={`archtech-vision-card rounded-xl border ${lane.borderClass} p-3.5 space-y-3`}
                  >
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
                      <div className="flex items-center gap-2">
                        <h2 className={`text-xs font-semibold ${lane.accentClass}`}>
                          {lane.label}
                        </h2>
                      </div>
                      <span className={`text-xs font-semibold text-slate-400 ${BENCH_TEXT.numeric}`}>
                        {lane.items.length}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-3">
                      {lane.items.map((sig) => (
                        <JobEntity
                          key={sig.jobId}
                          signal={sig}
                          project={projectById.get(sig.jobId)}
                          linkedLead={fieldModel.linkedLeadByJobId.get(sig.jobId)}
                          isFocused={
                            selected?.kind === 'job' &&
                            selected.signal.jobId === sig.jobId
                          }
                          scheduleOverlay={
                            filter === 'time' || lane.id === 'due_logistics'
                          }
                          onFocus={onFocusJob}
                          onQuickAction={handleQuickAction}
                          onPreview={(hovered) => {
                            if (hovered) {
                              setSelected({ kind: 'job', signal: hovered });
                            }
                          }}
                        />
                      ))}
                    </div>
                  </section>
                ))}

                {showLeadsSection && (
                  <section
                    aria-label="Open leads"
                    className={`archtech-vision-card rounded-xl border ${BENCH_BORDERS.hairline} p-3.5 space-y-3`}
                  >
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
                      <h2 className="text-xs font-semibold text-slate-200">
                        {filter === 'leads' ? 'Leads' : 'Open leads'}
                      </h2>
                      <span className={`text-xs font-semibold text-slate-400 ${BENCH_TEXT.numeric}`}>
                        {leadsToShow.length}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-3">
                      {leadsToShow.map((ls) => {
                        const rawLead = leadsById.get(ls.leadId);
                        return (
                          <LeadEntity
                            key={ls.leadId}
                            leadSignal={ls}
                            areaM2={rawLead?.roofAreaM2}
                            estimatedValueNZD={rawLead?.estimatedValueNZD}
                            onSelect={onSelectLeadEntity}
                            onPreview={() =>
                              setSelected({ kind: 'lead', leadSignal: ls })
                            }
                          />
                        );
                      })}
                    </div>
                  </section>
                )}
              </>
            )}
          </div>

          {/* D. Context Rail (Selected Job Spotlight + Top Blocked Queue) */}
          <aside className="xl:col-span-4 space-y-3.5">
            <HeroSpecimenCard
              selected={selected}
              orderedJobs={orderedJobs}
              projectById={projectById}
              leadsById={leadsById}
              linkedLeadByJobId={fieldModel.linkedLeadByJobId}
              onSelectEntity={setSelected}
              onOpenJob={onFocusJob}
              onQuickAction={handleQuickAction}
              onOpenLead={onSelectLeadEntity}
            />

            <section
              aria-label="Top blocked jobs"
              className="archtech-vision-card rounded-xl p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/80">
                <div className="flex items-center gap-1.5">
                  <AlertTriangle
                    className={`w-3.5 h-3.5 ${
                      topBlockedJobs.length > 0 ? 'text-rose-400' : 'text-slate-400'
                    }`}
                  />
                  <h2 className="text-xs font-semibold text-white">
                    Blocked &amp; overdue
                  </h2>
                </div>
                <span className={`text-xs font-semibold text-slate-400 ${BENCH_TEXT.numeric}`}>
                  {topBlockedJobs.length}
                </span>
              </div>

              {topBlockedJobs.length === 0 ? (
                <p className="text-xs text-slate-400 py-1">
                  No blocked or overdue jobs.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {topBlockedJobs.slice(0, 6).map((sig) => {
                    const totalConflicts =
                      sig.geometryConflictCount + sig.flashingConflictCount;
                    return (
                      <div
                        key={`blk-${sig.jobId}`}
                        onClick={() => onFocusJob(sig)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget) return;
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onFocusJob(sig);
                          }
                        }}
                        className={`rounded-lg bg-[#070b14] hover:bg-slate-900 border border-rose-500/30 hover:border-rose-400/60 px-3 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors ${BENCH_FOCUS_RING}`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[10px]">
                            <SignalSeverityMark
                              severity={sig.severity}
                              label={sig.severityLabel}
                            />
                            <span className={`text-slate-400 ${BENCH_TEXT.numeric}`}>
                              {sig.projectNumber}
                            </span>
                          </div>
                          <div className="text-xs font-semibold text-white truncate mt-0.5">
                            {(sig.address || sig.title).split(',')[0]}
                          </div>
                          <div className={`text-[10px] text-rose-300 truncate ${BENCH_TEXT.numeric}`}>
                            {totalConflicts > 0
                              ? `${totalConflicts} conflict${totalConflicts === 1 ? '' : 's'}`
                              : sig.conflictMessages[0] ||
                                sig.timeSummaryLabel ||
                                'Blocker active'}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleQuickAction(sig);
                          }}
                          className={`px-2 py-1 rounded-md bg-slate-800 hover:bg-sky-700/40 border border-slate-700 text-[11px] font-semibold text-sky-300 hover:text-white inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${BENCH_FOCUS_RING}`}
                        >
                          <span>{sig.nextAction.label}</span>
                          <ArrowRight className="w-3 h-3 shrink-0" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </aside>
        </div>
      </div>
    </div>
  );
};
