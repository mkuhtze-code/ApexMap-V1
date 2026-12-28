import React, { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Activity, Plus, Search, X } from 'lucide-react';
import { JobSignal, OperationPulse } from '../../ops/signals';
import { formatNZD } from '../../utils/formatters';
import { NavTab } from '../Sidebar';
import { getPressableProps } from '../../ui/motion';
import {
  BENCH_BORDERS,
  BENCH_FOCUS_RING,
  BENCH_SURFACES,
  BENCH_TEXT
} from '../../ui/tokens';
import {
  LensEmptyState,
  SignalMetaItem,
  SignalNodeRow
} from './SignalNodeRow';

interface Props {
  pulse: OperationPulse;
  activeProjectId?: string;
  canCreateJob?: boolean;
  onFocusJob: (signal: JobSignal) => void;
  onQuickNewJob: () => void;
  onOpenLens?: (tab: NavTab) => void;
}

type BandFilter = 'all' | 'blocked' | 'attention' | 'logistics' | 'in_motion';

interface BandConfig {
  id: keyof OperationPulse['buckets'];
  label: string;
  accentDotClass: string;
  accentLabelClass: string;
  items: JobSignal[];
}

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

export function buildJobSignalMetaItems(signal: JobSignal): SignalMetaItem[] {
  const totalConflicts =
    signal.geometryConflictCount + signal.flashingConflictCount;
  const quoteText = formatQuoteStatusText(signal.quoteStatus);
  const items: SignalMetaItem[] = [];

  if (totalConflicts > 0 || signal.completenessBlockerCount > 0) {
    const parts: string[] = [];
    if (totalConflicts > 0) {
      parts.push(`${totalConflicts} conflict${totalConflicts === 1 ? '' : 's'}`);
    }
    if (signal.completenessBlockerCount > 0) {
      parts.push(
        `${signal.completenessBlockerCount} blocker${
          signal.completenessBlockerCount === 1 ? '' : 's'
        }`
      );
    }
    items.push({
      key: 'conflicts',
      text: parts.join(' · '),
      tone: 'danger',
      mono: true
    });
  }

  const geometryParts = [
    signal.areaM2 > 0 ? `${signal.areaM2} m²` : null,
    signal.pitchDeg > 0 ? `${signal.pitchDeg} °` : null
  ].filter(Boolean);
  if (geometryParts.length > 0) {
    items.push({
      key: 'geometry',
      text: geometryParts.join(' · '),
      mono: true
    });
  }

  if (quoteText) {
    items.push({
      key: 'quote',
      text: quoteText
    });
  }

  if (signal.deliveryLabel) {
    items.push({
      key: 'delivery',
      text: signal.logisticsFlags.missingSiteAccessNote
        ? `${signal.deliveryLabel} (no access note)`
        : signal.deliveryLabel,
      tone: signal.logisticsFlags.missingSiteAccessNote
        ? 'danger'
        : signal.logisticsFlags.requiresCrane
        ? 'accent'
        : 'default'
    });
  }

  if (signal.timeSummaryLabel) {
    items.push({
      key: 'time_summary',
      text: signal.timeSummaryLabel,
      tone:
        signal.timeSeverity === 'overdue'
          ? 'danger'
          : signal.timeSeverity === 'due_soon'
          ? 'accent'
          : 'positive',
      mono: true
    });
  }

  if (signal.scheduleLabel) {
    items.push({
      key: 'schedule',
      text: signal.scheduleLabel,
      tone: 'positive',
      hiddenOnMobile: Boolean(signal.timeSummaryLabel)
    });
  }

  return items;
}

export const OperationSurface: React.FC<Props> = ({
  pulse,
  activeProjectId,
  canCreateJob = true,
  onFocusJob,
  onQuickNewJob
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
        id: 'overdueSchedule',
        label: 'Overdue schedule',
        accentDotClass: 'bg-rose-500',
        accentLabelClass: 'text-rose-300',
        items: pulse.buckets.overdueSchedule
      },
      {
        id: 'rollFormDue',
        label: 'Roll-form / fab due',
        accentDotClass: 'bg-cyan-400',
        accentLabelClass: 'text-cyan-300',
        items: pulse.buckets.rollFormDue
      },
      {
        id: 'logisticsAttention',
        label: 'Logistics (crane & delivery)',
        accentDotClass: 'bg-amber-400',
        accentLabelClass: 'text-amber-300',
        items: pulse.buckets.logisticsAttention
      },
      {
        id: 'siteThisWeek',
        label: 'Site this week',
        accentDotClass: 'bg-emerald-400',
        accentLabelClass: 'text-emerald-300',
        items: pulse.buckets.siteThisWeek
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
        if (filterMode === 'logistics') {
          return (
            band.id === 'overdueSchedule' ||
            band.id === 'rollFormDue' ||
            band.id === 'logisticsAttention' ||
            band.id === 'siteThisWeek'
          );
        }
        if (filterMode === 'in_motion') return band.id === 'inMotion';
        return true;
      })
      .map((band) => ({
        ...band,
        items: band.items.filter(matchesQuery)
      }))
      .filter((band) => band.items.length > 0);
  }, [pulse.buckets, filterMode, q]);

  const timeLogisticsCount = useMemo(() => {
    const ids = new Set<string>();
    pulse.buckets.overdueSchedule.forEach((s) => ids.add(s.jobId));
    pulse.buckets.rollFormDue.forEach((s) => ids.add(s.jobId));
    pulse.buckets.logisticsAttention.forEach((s) => ids.add(s.jobId));
    pulse.buckets.siteThisWeek.forEach((s) => ids.add(s.jobId));
    return ids.size;
  }, [pulse.buckets]);

  const filterButtons: { id: BandFilter; label: string; count: number }[] = [
    { id: 'all', label: 'All streams', count: pulse.totals.jobs },
    { id: 'blocked', label: 'Blocked', count: pulse.totals.blocked },
    { id: 'attention', label: 'Attention', count: pulse.totals.attention },
    { id: 'logistics', label: 'Time & Logistics', count: timeLogisticsCount },
    { id: 'in_motion', label: 'In motion', count: pulse.totals.inMotion }
  ];

  return (
    <div className={`flex-1 min-h-0 flex flex-col ${BENCH_SURFACES.canvas} ${BENCH_TEXT.primary} overflow-hidden`}>
      {/* Thin Telemetry Filter Bar */}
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
                  {pulse.totals.overdueSchedule > 0 && (
                    <>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="text-rose-300 font-semibold">
                        {pulse.totals.overdueSchedule} overdue
                      </span>
                    </>
                  )}
                  {pulse.totals.rollFormDue > 0 && (
                    <>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="text-cyan-300 font-semibold">
                        {pulse.totals.rollFormDue} roll-form due
                      </span>
                    </>
                  )}
                  {pulse.totals.siteThisWeek > 0 && (
                    <>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="text-emerald-300">
                        {pulse.totals.siteThisWeek} site wk
                      </span>
                    </>
                  )}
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

        {/* Stream Filter + Search + Create */}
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

          <div className="relative flex-1 sm:flex-none sm:w-52 min-w-[160px]">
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
        <div className="w-full space-y-3">
          {bands.length === 0 ? (
            <LensEmptyState
              message={
                searchQuery
                  ? `No signals match "${searchQuery}".`
                  : filterMode === 'blocked'
                  ? 'No blocked jobs.'
                  : 'No active job signals in this stream.'
              }
              actionLabel={searchQuery || filterMode !== 'all' ? 'Reset filter' : undefined}
              onAction={
                searchQuery || filterMode !== 'all'
                  ? () => {
                      setSearchQuery('');
                      setFilterMode('all');
                    }
                  : undefined
              }
            />
          ) : (
            bands.map((band) => {
              const isHighPriority =
                band.id === 'blocked' || band.id === 'overdueSchedule';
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
                    {band.items.map((signal) => (
                      <SignalNodeRow
                        key={`${band.id}-${signal.jobId}`}
                        title={signal.address || signal.title}
                        code={signal.projectNumber}
                        subtitle={signal.clientName}
                        severity={signal.severity}
                        severityLabel={signal.severityLabel}
                        stageLabel={signal.stageLabel}
                        metaItems={buildJobSignalMetaItems(signal)}
                        valueText={
                          signal.contractValueNZD > 0
                            ? formatNZD(signal.contractValueNZD)
                            : undefined
                        }
                        isFocused={activeProjectId === signal.jobId}
                        onSelect={() => onFocusJob(signal)}
                        actionLabel={signal.nextAction.label}
                      />
                    ))}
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
