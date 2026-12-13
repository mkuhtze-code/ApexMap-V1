import React from 'react';
import { AlertTriangle, CalendarClock, FileText, ShieldAlert } from 'lucide-react';
import { OpsFieldFilter, OpsSummaryMetrics } from '../../ops/fieldModel';
import { BENCH_FOCUS_RING, BENCH_TEXT } from '../../ui/tokens';
import { formatCompactMoney } from './JobEntity';

interface Props {
  summary: OpsSummaryMetrics;
  activeFilter: OpsFieldFilter;
  activeMetricKey: string | null;
  onSelectMetricFilter: (metricKey: string, filter: OpsFieldFilter) => void;
}

export const VisionKpiStrip: React.FC<Props> = ({
  summary,
  activeFilter,
  activeMetricKey,
  onSelectMetricFilter
}) => {
  const tiles: {
    key: string;
    filter: OpsFieldFilter;
    label: string;
    value: string;
    detail: string;
    detailTone: string;
    iconTone: string;
    icon: React.FC<{ className?: string }>;
  }[] = [
    {
      key: 'blocked_jobs',
      filter: 'blocked',
      label: 'Blocked jobs',
      value: String(summary.blockedJobs),
      detail:
        summary.overdueScheduleCount > 0
          ? `${summary.overdueScheduleCount} overdue schedule`
          : summary.blockedJobs > 0
          ? 'Action required'
          : 'All clear',
      detailTone:
        summary.blockedJobs > 0 || summary.overdueScheduleCount > 0
          ? 'text-rose-400'
          : 'text-emerald-400',
      iconTone:
        summary.blockedJobs > 0
          ? 'text-rose-400 bg-rose-500/10 border-rose-500/25'
          : 'text-slate-300 bg-slate-800/70 border-slate-700/60',
      icon: ShieldAlert
    },
    {
      key: 'conflicts_total',
      filter: 'blocked',
      label: 'Conflicts',
      value: String(summary.conflictsTotal),
      detail:
        summary.completenessBlockersTotal > 0
          ? `+${summary.completenessBlockersTotal} takeoff blocker${summary.completenessBlockersTotal === 1 ? '' : 's'}`
          : 'Measure & flashings',
      detailTone:
        summary.conflictsTotal > 0 || summary.completenessBlockersTotal > 0
          ? 'text-rose-400'
          : 'text-emerald-400',
      iconTone:
        summary.conflictsTotal > 0
          ? 'text-rose-400 bg-rose-500/10 border-rose-500/25'
          : 'text-slate-300 bg-slate-800/70 border-slate-700/60',
      icon: AlertTriangle
    },
    {
      key: 'quotes_awaiting',
      filter: 'commercial',
      label: 'Quotes awaiting',
      value: String(summary.quotesAwaiting),
      detail:
        summary.quotesAwaitingValueNZD > 0
          ? `${formatCompactMoney(summary.quotesAwaitingValueNZD)} in quoting/sent`
          : 'Quoting & sent',
      detailTone: summary.quotesAwaiting > 0 ? 'text-slate-300' : 'text-slate-400',
      iconTone: 'text-slate-300 bg-slate-800/70 border-slate-700/60',
      icon: FileText
    },
    {
      key: 'due_this_week',
      filter: 'time',
      label: 'Due this week',
      value: String(summary.dueThisWeek),
      detail: `${summary.rollFormDueCount} roll-form · ${summary.siteThisWeekCount} site`,
      detailTone:
        summary.dueThisWeek > 0 ? 'text-amber-300' : 'text-slate-400',
      iconTone:
        summary.dueThisWeek > 0
          ? 'text-amber-300 bg-amber-500/10 border-amber-500/25'
          : 'text-slate-300 bg-slate-800/70 border-slate-700/60',
      icon: CalendarClock
    }
  ];

  return (
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 shrink-0">
      {tiles.map((tile) => {
        const Icon = tile.icon;
        const isActive =
          activeMetricKey === tile.key ||
          (activeMetricKey === null && activeFilter === tile.filter);
        return (
          <button
            key={tile.key}
            type="button"
            onClick={() => onSelectMetricFilter(tile.key, tile.filter)}
            aria-pressed={isActive}
            className={`archtech-vision-card rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors duration-150 cursor-pointer ${BENCH_FOCUS_RING} ${
              isActive
                ? 'border-sky-400/70 bg-slate-900/95 ring-1 ring-sky-400/40'
                : 'hover:border-slate-500/60'
            }`}
          >
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-slate-400">
                {tile.label}
              </div>
              <div className="mt-1 flex items-baseline gap-2 flex-wrap">
                <span
                  className={`text-xl leading-none font-bold text-white tracking-tight ${BENCH_TEXT.numeric}`}
                >
                  {tile.value}
                </span>
                <span className={`text-[11px] font-medium ${tile.detailTone} ${BENCH_TEXT.numeric} truncate`}>
                  {tile.detail}
                </span>
              </div>
            </div>
            <div
              className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${tile.iconTone}`}
            >
              <Icon className="w-4 h-4" />
            </div>
          </button>
        );
      })}
    </div>
  );
};
