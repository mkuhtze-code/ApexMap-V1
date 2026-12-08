import React from 'react';
import { Compass, Layers, ShieldCheck, Wallet } from 'lucide-react';
import { OperationPulse } from '../../ops/signals';
import { BENCH_FOCUS_RING, BENCH_TEXT } from '../../ui/tokens';
import { formatCompactMoney } from './JobEntity';
import { FieldSpotlightFilter, PortfolioMetrics } from './VisionCoreTypes';

interface Props {
  pulse: OperationPulse;
  metrics: PortfolioMetrics;
  activeFilter: FieldSpotlightFilter;
  onToggleFilter: (filter: FieldSpotlightFilter) => void;
}

export const VisionKpiStrip: React.FC<Props> = ({
  pulse,
  metrics,
  activeFilter,
  onToggleFilter
}) => {
  const tiles: {
    id: FieldSpotlightFilter;
    label: string;
    value: string;
    delta: string;
    deltaTone: string;
    icon: React.FC<{ className?: string }>;
  }[] = [
    {
      id: 'commercial',
      label: 'Contract Pipeline',
      value: formatCompactMoney(metrics.totalContractNZD),
      delta: `${pulse.totals.jobs} active builds`,
      deltaTone: 'text-emerald-400',
      icon: Wallet
    },
    {
      id: 'schedule',
      label: 'Roof Footprint',
      value: `${metrics.totalAreaM2.toLocaleString()} m²`,
      delta: `~${metrics.avgPitchDeg}° avg pitch`,
      deltaTone: 'text-cyan-300',
      icon: Layers
    },
    {
      id: 'blocked',
      label: 'Fleet Readiness',
      value: `${metrics.fleetReadinessPct}%`,
      delta:
        pulse.totals.blocked > 0
          ? `${pulse.totals.blocked} blocked`
          : '0 conflicts',
      deltaTone: pulse.totals.blocked > 0 ? 'text-rose-400' : 'text-emerald-400',
      icon: ShieldCheck
    },
    {
      id: 'enquiries',
      label: 'Open Enquiries',
      value: formatCompactMoney(metrics.openLeadValueNZD),
      delta: `${metrics.openLeadsCount} active`,
      deltaTone: 'text-sky-300',
      icon: Compass
    }
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 shrink-0">
      {tiles.map((tile) => {
        const Icon = tile.icon;
        const isActive = activeFilter === tile.id;
        return (
          <button
            key={tile.id}
            type="button"
            onClick={() => onToggleFilter(isActive ? 'all' : tile.id)}
            aria-pressed={isActive}
            className={`archtech-vision-card rounded-[20px] px-4 py-3.5 flex items-center justify-between gap-3 text-left transition-all duration-150 cursor-pointer ${BENCH_FOCUS_RING} ${
              isActive
                ? 'ring-1 ring-[#0075ff] border-[#38bdf8]/60'
                : 'hover:border-sky-400/40'
            }`}
          >
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-slate-400 tracking-wide">
                {tile.label}
              </div>
              <div className="mt-1 flex items-baseline gap-2 flex-wrap">
                <span
                  className={`text-[21px] leading-none font-bold text-white tracking-tight ${BENCH_TEXT.numeric}`}
                >
                  {tile.value}
                </span>
                <span className={`text-[12px] font-semibold ${tile.deltaTone} ${BENCH_TEXT.numeric}`}>
                  {tile.delta}
                </span>
              </div>
            </div>
            <div className="w-11 h-11 rounded-[14px] archtech-vision-badge flex items-center justify-center shrink-0">
              <Icon className="w-5 h-5 text-white" />
            </div>
          </button>
        );
      })}
    </div>
  );
};
