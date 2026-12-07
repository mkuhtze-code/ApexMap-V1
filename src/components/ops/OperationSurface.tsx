import React, { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  ArrowRight,
  Calendar,
  FolderKanban,
  Plus,
  Search,
  Users,
  X
} from 'lucide-react';
import { JobSignal, JobSignalSeverity, OperationPulse } from '../../ops/signals';
import { formatNZD } from '../../utils/formatters';
import { NavTab } from '../Sidebar';
import { getPressableProps } from '../../ui/motion';
import {
  BENCH_BORDERS,
  BENCH_FOCUS_RING,
  BENCH_SURFACES,
  BENCH_TEXT
} from '../../ui/tokens';

interface Props {
  pulse: OperationPulse;
  activeProjectId?: string;
  canCreateJob?: boolean;
  onFocusJob: (signal: JobSignal) => void;
  onQuickNewJob: () => void;
  onOpenLens: (tab: NavTab) => void;
}

type BandFilter = 'all' | 'blocked' | 'attention' | 'in_motion';

interface BandConfig {
  id: keyof OperationPulse['buckets'];
  label: string;
  accentDotClass: string;
  accentLabelClass: string;
  items: JobSignal[];
}

const SEVERITY_STYLES: Record<
  JobSignalSeverity,
  { dotClass: string; textClass: string }
> = {
  blocked: {
    dotClass: 'bg-rose-500',
    textClass: 'text-rose-300'
  },
  attention: {
    dotClass: 'bg-amber-400',
    textClass: 'text-amber-300'
  },
  healthy: {
    dotClass: 'bg-emerald-400',
    textClass: 'text-emerald-300'
  }
};

function formatQuoteStatusText(status?: JobSignal['quoteStatus']): string | null {
  if (!status || status === 'none') return null;
  switch (status) {
    case 'accepted':
      return 'Quote accepted';
    case 'viewed_by_client':
    case 'viewed':
      return 'Quote viewed';
    case 'sent':
      return 'Quote sent';
    case 'expired':
      return 'Quote expired';
    case 'draft':
      return 'Quote draft';
    case 'declined':
      return 'Quote declined';
    default:
      return null;
  }
}

export const OperationSurface: React.FC<Props> = ({
  pulse,
  activeProjectId,
  canCreateJob = true,
  onFocusJob,
  onQuickNewJob,
  onOpenLens
}) => {
  const reduced = useReducedMotion();
  const [filterMode, setFilterMode] = useState<BandFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const q = searchQuery.trim().toLowerCase();

  const matchesQuery = (s: JobSignal): boolean => {
    if (!q) return true;
    return (
      (s.address || '').toLowerCase().includes(q) ||
      s.title.toLowerCase().includes(q) ||
      s.projectNumber.toLowerCase().includes(q) ||
      (s.clientName || '').toLowerCase().includes(q) ||
      s.profile.toLowerCase().includes(q)
    );
  };

  const bands: BandConfig[] = useMemo(() => {
    const raw: BandConfig[] = [
      {
        id: 'blocked',
        label: 'Blocked',
        accentDotClass: 'bg-rose-500',
        accentLabelClass: 'text-rose-300',
        items: pulse.buckets.blocked
      },
      {
        id: 'attention',
        label: 'Needs attention',
        accentDotClass: 'bg-amber-400',
        accentLabelClass: 'text-amber-300',
        items: pulse.buckets.attention
      },
      {
        id: 'inMotion',
        label: 'In motion',
        accentDotClass: 'bg-sky-400',
        accentLabelClass: 'text-sky-300',
        items: pulse.buckets.inMotion
      },
      {
        id: 'commercial',
        label: 'Commercial',
        accentDotClass: 'bg-indigo-400',
        accentLabelClass: 'text-indigo-300',
        items: pulse.buckets.commercial
      },
      {
        id: 'fabOrOrder',
        label: 'Fab / Order',
        accentDotClass: 'bg-cyan-400',
        accentLabelClass: 'text-cyan-300',
        items: pulse.buckets.fabOrOrder
      },
      {
        id: 'siteUpcoming',
        label: 'Site upcoming',
        accentDotClass: 'bg-emerald-400',
        accentLabelClass: 'text-emerald-300',
        items: pulse.buckets.siteUpcoming
      }
    ];

    return raw
      .filter((band) => {
        if (filterMode === 'blocked') return band.id === 'blocked';
        if (filterMode === 'attention') return band.id === 'attention';
        if (filterMode === 'in_motion') return band.id === 'inMotion';
        return true;
      })
      .map((band) => ({
        ...band,
        items: band.items.filter(matchesQuery)
      }))
      .filter((band) => band.items.length > 0);
  }, [pulse.buckets, filterMode, q]);

  const filterButtons: { id: BandFilter; label: string; count: number }[] = [
    { id: 'all', label: 'All streams', count: pulse.totals.jobs },
    { id: 'blocked', label: 'Blocked', count: pulse.totals.blocked },
    { id: 'attention', label: 'Attention', count: pulse.totals.attention },
    { id: 'in_motion', label: 'In motion', count: pulse.totals.inMotion }
  ];

  return (
    <div className={`flex-1 min-h-0 flex flex-col ${BENCH_SURFACES.canvas} ${BENCH_TEXT.primary} overflow-hidden`}>
      {/* Thin Top Telemetry Bar */}
      <div className={`${BENCH_SURFACES.chrome} border-b ${BENCH_BORDERS.hairline} px-3 sm:px-4 py-2 shrink-0 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`w-7 h-7 rounded-lg ${BENCH_SURFACES.surface} border ${BENCH_BORDERS.hairline} flex items-center justify-center shrink-0`}>
              <Activity className="w-3.5 h-3.5 text-sky-400" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                <h1 className="text-sm font-semibold text-white tracking-tight">
                  Operation
                </h1>
                <div className={`text-xs ${BENCH_TEXT.numeric} ${BENCH_TEXT.secondary} flex flex-wrap items-center gap-x-1.5`}>
                  <span className={pulse.totals.blocked > 0 ? 'text-rose-300 font-semibold' : BENCH_TEXT.muted}>
                    {pulse.totals.blocked} blocked
                  </span>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span className={pulse.totals.attention > 0 ? 'text-amber-300 font-semibold' : BENCH_TEXT.muted}>
                    {pulse.totals.attention} attention
                  </span>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span className="text-sky-300 font-semibold">
                    {pulse.totals.inMotion} in motion
                  </span>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span className={BENCH_TEXT.muted}>{pulse.totals.jobs} jobs</span>
                </div>
              </div>
            </div>
          </div>

          {canCreateJob && (
            <motion.button
              type="button"
              {...getPressableProps(reduced)}
              onClick={onQuickNewJob}
              className={`lg:hidden min-h-[44px] px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0 ${BENCH_FOCUS_RING}`}
            >
              <Plus className="w-4 h-4" />
              <span>New Job</span>
            </motion.button>
          )}
        </div>

        {/* Stream Filter + Search + Secondary Lenses */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <div className="flex items-center gap-1 overflow-x-auto max-w-full">
            {filterButtons.map((btn) => {
              const active = filterMode === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => setFilterMode(btn.id)}
                  className={`min-h-[44px] sm:min-h-0 sm:h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer border transition-colors ${BENCH_FOCUS_RING} ${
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

          <div className={`relative flex-1 sm:flex-none sm:w-52 min-w-[160px]`}>
            <Search className={`w-3.5 h-3.5 ${BENCH_TEXT.muted} absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none`} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter address, job #, profile..."
              aria-label="Filter jobs in operation view"
              className={`w-full min-h-[44px] sm:min-h-0 sm:h-8 pl-8 pr-7 rounded-lg ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} text-xs text-white placeholder-slate-400 focus:outline-none focus:border-sky-500`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear filter"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="hidden xl:flex items-center gap-1 pl-1 border-l border-[color:var(--bench-border-subtle)]">
            <button
              type="button"
              onClick={() => onOpenLens('status_board')}
              className={`h-8 px-2.5 rounded-lg ${BENCH_SURFACES.surface} hover:bg-slate-800 border ${BENCH_BORDERS.hairline} text-xs ${BENCH_TEXT.secondary} hover:text-white flex items-center gap-1.5 cursor-pointer ${BENCH_FOCUS_RING}`}
              title="Jobs Board Lens"
            >
              <FolderKanban className="w-3.5 h-3.5" />
              <span>Jobs</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenLens('leads')}
              className={`h-8 px-2.5 rounded-lg ${BENCH_SURFACES.surface} hover:bg-slate-800 border ${BENCH_BORDERS.hairline} text-xs ${BENCH_TEXT.secondary} hover:text-white flex items-center gap-1.5 cursor-pointer ${BENCH_FOCUS_RING}`}
              title="Leads Lens"
            >
              <Users className="w-3.5 h-3.5" />
              <span>Leads</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenLens('schedule')}
              className={`h-8 px-2.5 rounded-lg ${BENCH_SURFACES.surface} hover:bg-slate-800 border ${BENCH_BORDERS.hairline} text-xs ${BENCH_TEXT.secondary} hover:text-white flex items-center gap-1.5 cursor-pointer ${BENCH_FOCUS_RING}`}
              title="Schedule Lens"
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Schedule</span>
            </button>
          </div>

          {canCreateJob && (
            <motion.button
              type="button"
              {...getPressableProps(reduced)}
              onClick={onQuickNewJob}
              className={`hidden lg:flex h-8 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold items-center gap-1.5 cursor-pointer shrink-0 ${BENCH_FOCUS_RING}`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Job</span>
            </motion.button>
          )}
        </div>
      </div>

      {/* Dense Signal Bands */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2.5 sm:p-4">
        <div className="max-w-[1600px] mx-auto space-y-3">
          {bands.length === 0 ? (
            <div className={`${BENCH_SURFACES.surface} border ${BENCH_BORDERS.hairline} rounded-xl px-4 py-8 text-center text-xs ${BENCH_TEXT.secondary}`}>
              {searchQuery
                ? `No signals match "${searchQuery}".`
                : filterMode === 'blocked'
                ? 'No blocked jobs.'
                : 'No active job signals in this stream.'}
            </div>
          ) : (
            bands.map((band) => {
              const isHighPriority = band.id === 'blocked';
              return (
                <section
                  key={band.id}
                  aria-label={band.label}
                  className={`${BENCH_SURFACES.surface} border ${
                    isHighPriority ? 'border-rose-500/45' : BENCH_BORDERS.hairline
                  } rounded-xl overflow-hidden`}
                >
                  {/* Band Header */}
                  <div className={`${BENCH_SURFACES.chrome} border-b ${BENCH_BORDERS.subtle} px-3 sm:px-4 py-2 flex items-center justify-between gap-2`}>
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        aria-hidden="true"
                        className={`w-2 h-2 rounded-[2px] shrink-0 ${band.accentDotClass}`}
                      />
                      <h2 className={`text-xs font-semibold tracking-wide uppercase ${band.accentLabelClass}`}>
                        {band.label}
                      </h2>
                    </div>
                    <span className={`text-xs font-semibold ${BENCH_TEXT.numeric} ${BENCH_TEXT.secondary}`}>
                      {band.items.length}
                    </span>
                  </div>

                  {/* Signal Nodes */}
                  <div className="divide-y divide-[color:var(--bench-border-subtle)]">
                    {band.items.map((signal) => {
                      const sevStyle = SEVERITY_STYLES[signal.severity];
                      const totalConflicts =
                        signal.geometryConflictCount + signal.flashingConflictCount;
                      const isFocused = activeProjectId === signal.jobId;
                      const quoteText = formatQuoteStatusText(signal.quoteStatus);

                      return (
                        <button
                          key={`${band.id}-${signal.jobId}`}
                          type="button"
                          onClick={() => onFocusJob(signal)}
                          className={`w-full min-h-[56px] sm:min-h-[48px] px-3 sm:px-4 py-2.5 text-left flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-4 transition-colors cursor-pointer ${BENCH_FOCUS_RING} ${
                            isFocused
                              ? 'bg-sky-950/35 hover:bg-sky-950/50'
                              : 'hover:bg-slate-800/65'
                          }`}
                        >
                          {/* Primary Node Identity + Unboxed Telemetry */}
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
                              <span className="text-[13px] sm:text-sm font-semibold text-white truncate">
                                {signal.address || signal.title}
                              </span>
                              <span className={`text-xs ${BENCH_TEXT.numeric} ${BENCH_TEXT.muted} shrink-0`}>
                                {signal.projectNumber}
                              </span>
                              {signal.clientName && (
                                <span className={`hidden md:inline text-xs ${BENCH_TEXT.muted} truncate`}>
                                  · {signal.clientName}
                                </span>
                              )}
                            </div>

                            {/* Unboxed Metadata Line (Zero-Pill Discipline) */}
                            <div className={`flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs ${BENCH_TEXT.secondary}`}>
                              <span className="inline-flex items-center gap-1.5 font-semibold">
                                <span
                                  aria-hidden="true"
                                  className={`w-1.5 h-1.5 rounded-[2px] ${sevStyle.dotClass}`}
                                />
                                <span className={sevStyle.textClass}>{signal.severityLabel}</span>
                              </span>

                              <span aria-hidden="true" className="text-slate-600">·</span>
                              <span className="text-slate-200">{signal.stageLabel}</span>

                              {(totalConflicts > 0 || signal.completenessBlockerCount > 0) && (
                                <>
                                  <span aria-hidden="true" className="text-slate-600">·</span>
                                  <span className={`${BENCH_TEXT.numeric} text-rose-300 font-semibold`}>
                                    {totalConflicts} conflict{totalConflicts === 1 ? '' : 's'}
                                    {signal.completenessBlockerCount > 0
                                      ? ` · ${signal.completenessBlockerCount} blocker${signal.completenessBlockerCount === 1 ? '' : 's'}`
                                      : ''}
                                  </span>
                                </>
                              )}

                              <span aria-hidden="true" className="text-slate-600">·</span>
                              <span className={BENCH_TEXT.numeric}>
                                {signal.areaM2}m² · {signal.pitchDeg}°
                              </span>

                              {quoteText && (
                                <>
                                  <span aria-hidden="true" className="text-slate-600">·</span>
                                  <span>{quoteText}</span>
                                </>
                              )}

                              {signal.scheduleLabel && (
                                <>
                                  <span aria-hidden="true" className="text-slate-600">·</span>
                                  <span className="text-emerald-300">{signal.scheduleLabel}</span>
                                </>
                              )}

                              {signal.contractValueNZD > 0 && (
                                <>
                                  <span aria-hidden="true" className="hidden lg:inline text-slate-600">·</span>
                                  <span className={`hidden lg:inline ${BENCH_TEXT.numeric} ${BENCH_TEXT.muted}`}>
                                    {formatNZD(signal.contractValueNZD)}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          {/* Deterministic Next Action Cue */}
                          <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pt-0.5 sm:pt-0">
                            <span className="text-xs font-semibold text-sky-300 flex items-center gap-1.5 whitespace-nowrap">
                              <span>{signal.nextAction.label}</span>
                              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
