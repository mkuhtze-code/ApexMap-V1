import React, { useState } from 'react';
import { FileText, Layers, PackageCheck, ShieldAlert } from 'lucide-react';
import { Project } from '../../types/crm';
import { JobSignal, OperationPulse } from '../../ops/signals';
import { BENCH_TEXT } from '../../ui/tokens';
import { deriveJobProgress } from './JobEntity';
import { PortfolioMetrics } from './VisionCoreTypes';

interface Props {
  pulse: OperationPulse;
  orderedJobs: JobSignal[];
  projectById: Map<string, Project>;
  metrics: PortfolioMetrics;
  selectedJobId?: string;
  onSelectJob: (signal: JobSignal) => void;
}

export const EqualizerAndQuantumDeck: React.FC<Props> = ({
  pulse,
  orderedJobs,
  projectById,
  metrics,
  selectedJobId,
  onSelectJob
}) => {
  const [hoveredCell, setHoveredCell] = useState<{
    job: JobSignal;
    gateLabel: string;
    stateText: string;
  } | null>(null);

  const sortedByCode = orderedJobs
    .slice()
    .sort((a, b) => a.projectNumber.localeCompare(b.projectNumber));

  const total = Math.max(1, pulse.totals.jobs);

  const gateStats = [
    {
      label: 'Geometry',
      count: metrics.geoReady,
      total,
      icon: Layers
    },
    {
      label: 'Flashings',
      count: metrics.flshReady,
      total,
      icon: ShieldAlert
    },
    {
      label: 'Orders',
      count: metrics.ordReady,
      total,
      icon: PackageCheck
    },
    {
      label: 'Quotes',
      count: metrics.qtReady,
      total,
      icon: FileText
    }
  ];

  // Needle dial geometry (Image 3 bottom analog gauge)
  const schedulePct = Math.max(0, Math.min(100, metrics.onSchedulePct));
  const needleAngleDeg = -90 + (schedulePct / 100) * 180;
  const dialR = 38;
  const dialArc = Math.PI * dialR;
  const dialDash = dialArc * (schedulePct / 100);

  const rollFormReady = Math.max(
    0,
    pulse.totals.jobs - pulse.totals.rollFormDue
  );
  const deliveryAssigned = pulse.signals.filter((s) => Boolean(s.deliveryMethodId)).length;

  const logisticsBars = [
    {
      label: 'Roll-Form Clear',
      value: rollFormReady,
      max: total,
      pct: Math.round((rollFormReady / total) * 100)
    },
    {
      label: 'Delivery Set',
      value: deliveryAssigned,
      max: total,
      pct: Math.round((deliveryAssigned / total) * 100)
    },
    {
      label: 'Site This Week',
      value: pulse.totals.siteThisWeek,
      max: total,
      pct: Math.round((pulse.totals.siteThisWeek / total) * 100)
    }
  ];

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-3.5 h-full">
      {/* LEFT HALF: Image 1 Recessed White Equalizer Bars + 4 Gate Mini-Metrics */}
      <div className="xl:col-span-6 archtech-vision-card rounded-[20px] p-4 flex flex-col justify-between">
        {/* Dark Recessed Chart Well */}
        <div className="archtech-vision-well rounded-2xl px-3.5 py-3 flex flex-col justify-between min-h-[126px]">
          <div className="flex items-end gap-2.5 h-[98px]">
            <div className="flex flex-col justify-between h-full text-[9px] font-mono text-slate-500 py-0.5 select-none">
              <span>100</span>
              <span>50</span>
              <span>0</span>
            </div>

            <div className="flex-1 flex items-end justify-around gap-1.5 h-full pt-2">
              {sortedByCode.map((sig) => {
                const prog = Math.max(10, deriveJobProgress(sig, projectById.get(sig.jobId)));
                const isSelected = selectedJobId === sig.jobId;
                return (
                  <button
                    key={`eq-${sig.jobId}`}
                    type="button"
                    onClick={() => onSelectJob(sig)}
                    title={`${(sig.address || sig.title).split(',')[0]} · ${prog}%`}
                    className="group flex-1 h-full flex flex-col items-center justify-end gap-1.5 cursor-pointer focus:outline-none"
                  >
                    <div
                      className={`w-2 sm:w-2.5 rounded-full transition-all duration-150 ${
                        sig.severity === 'blocked'
                          ? 'bg-rose-400 group-hover:bg-rose-300'
                          : isSelected
                          ? 'bg-cyan-300 shadow-[0_0_12px_rgba(34,211,238,0.8)]'
                          : 'bg-white group-hover:bg-sky-300'
                      }`}
                      style={{ height: `${prog}%` }}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Subtitle + 4 Mini Stat Columns (Image 1 Exact Style) */}
        <div className="mt-3">
          <div className="flex items-center justify-between mb-2.5">
            <div>
              <h3 className="text-sm font-semibold text-white">Execution Gates</h3>
              <p className="text-[11px] text-emerald-400 font-medium">
                {metrics.readyGates}/{metrics.totalGates} stage gates clear
              </p>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2.5">
            {gateStats.map((item) => {
              const Icon = item.icon;
              const fillPct = Math.round((item.count / item.total) * 100);
              return (
                <div key={item.label} className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <div className="w-5 h-5 rounded-md archtech-vision-badge flex items-center justify-center shrink-0">
                      <Icon className="w-3 h-3 text-white" />
                    </div>
                    <span className="text-[10px] text-slate-400 truncate">{item.label}</span>
                  </div>
                  <div className={`mt-1.5 text-sm font-bold text-white ${BENCH_TEXT.numeric}`}>
                    {item.count}/{item.total}
                  </div>
                  <div className="mt-1 h-1 rounded-full bg-white/[0.08] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#0075ff]"
                      style={{ width: `${fillPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* RIGHT HALF: Image 3 2D Neon Matrix + Logistics Bars + Glowing Needle Dial */}
      <div className="xl:col-span-6 archtech-vision-card rounded-[20px] p-4 flex flex-col justify-between gap-3">
        {/* Image 3 2D Pixel Gate Matrix */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <div>
              <h3 className="text-xs font-semibold text-white">Gate Density Matrix</h3>
              <p className="text-[10px] text-slate-400 truncate max-w-[200px]">
                {hoveredCell
                  ? `${(hoveredCell.job.address || hoveredCell.job.title).split(',')[0]} · ${hoveredCell.gateLabel}: ${hoveredCell.stateText}`
                  : 'GEO · FLSH · ORD · QT · LOG'}
              </p>
            </div>
          </div>

          <div className="archtech-vision-well rounded-2xl p-2.5">
            <div className="grid grid-cols-5 gap-1.5">
              {sortedByCode.slice(0, 6).map((sig) => {
                const isSelected = selectedJobId === sig.jobId;
                const cells = [
                  {
                    gate: 'GEO',
                    tone:
                      sig.geometryConflictCount > 0
                        ? 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.65)]'
                        : sig.hasGeometry
                        ? 'bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.5)]'
                        : 'bg-indigo-950 border border-indigo-700/40',
                    text: sig.geometryConflictCount > 0 ? 'Conflict' : sig.hasGeometry ? 'Ready' : 'Pending'
                  },
                  {
                    gate: 'FLSH',
                    tone:
                      sig.flashingConflictCount > 0
                        ? 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.65)]'
                        : sig.flashingsReady
                        ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.5)]'
                        : 'bg-indigo-500/70',
                    text: sig.flashingConflictCount > 0 ? 'Conflict' : sig.flashingsReady ? 'Ready' : 'In Progress'
                  },
                  {
                    gate: 'ORD',
                    tone: sig.orderReady ? 'bg-sky-400' : 'bg-violet-600/75',
                    text: sig.orderReady ? 'Verified' : 'Draft'
                  },
                  {
                    gate: 'QT',
                    tone:
                      sig.quoteStatus === 'accepted'
                        ? 'bg-emerald-400'
                        : sig.quoteStatus === 'sent' || sig.quoteStatus === 'viewed'
                        ? 'bg-indigo-400'
                        : 'bg-slate-700/70',
                    text: sig.quoteStatus || 'None'
                  },
                  {
                    gate: 'LOG',
                    tone:
                      sig.timeSeverity === 'overdue'
                        ? 'bg-rose-400'
                        : sig.deliveryMethodId
                        ? 'bg-cyan-500/90'
                        : 'bg-violet-900/70',
                    text: sig.deliveryLabel || 'Unassigned'
                  }
                ];

                return (
                  <React.Fragment key={`mx-${sig.jobId}`}>
                    {cells.map((c) => (
                      <button
                        key={`${sig.jobId}-${c.gate}`}
                        type="button"
                        onMouseEnter={() =>
                          setHoveredCell({ job: sig, gateLabel: c.gate, stateText: c.text })
                        }
                        onMouseLeave={() => setHoveredCell(null)}
                        onClick={() => onSelectJob(sig)}
                        aria-label={`${sig.projectNumber} ${c.gate} ${c.text}`}
                        className={`h-3.5 rounded-[4px] transition-transform hover:scale-110 cursor-pointer ${c.tone} ${
                          isSelected ? 'ring-1 ring-white/80' : ''
                        }`}
                      />
                    ))}
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        </div>

        {/* Image 3 Bottom Analog Needle Dial + Horizontal Gradient Bars */}
        <div className="grid grid-cols-12 gap-2.5 items-center pt-1">
          <div className="col-span-5 flex flex-col items-center">
            <svg viewBox="0 0 96 60" className="w-[92px] h-[56px] overflow-visible" aria-hidden="true">
              <defs>
                <linearGradient id="quantumDialCyan" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#22d3ee" />
                  <stop offset="100%" stopColor="#6366f1" />
                </linearGradient>
              </defs>
              <path
                d={`M ${48 - dialR} 48 A ${dialR} ${dialR} 0 0 1 ${48 + dialR} 48`}
                fill="none"
                stroke="rgba(148,163,184,0.16)"
                strokeWidth={5}
                strokeLinecap="round"
              />
              <path
                d={`M ${48 - dialR} 48 A ${dialR} ${dialR} 0 0 1 ${48 + dialR} 48`}
                fill="none"
                stroke="url(#quantumDialCyan)"
                strokeWidth={5}
                strokeLinecap="round"
                strokeDasharray={dialArc}
                strokeDashoffset={dialArc - dialDash}
              />
              <g transform={`translate(48, 48) rotate(${needleAngleDeg})`}>
                <line x1={0} y1={0} x2={0} y2={-30} stroke="#22d3ee" strokeWidth={2} strokeLinecap="round" />
                <circle cx={0} cy={0} r={3.5} fill="#e0f2fe" />
              </g>
            </svg>
            <div className={`text-xs font-bold text-cyan-300 leading-none ${BENCH_TEXT.numeric}`}>
              {schedulePct}%
            </div>
            <div className="text-[9px] text-slate-400 mt-0.5">Schedule integrity</div>
          </div>

          <div className="col-span-7 space-y-2">
            {logisticsBars.map((bar) => (
              <div key={bar.label}>
                <div className="flex items-center justify-between text-[10px] mb-1">
                  <span className="text-slate-300 truncate">{bar.label}</span>
                  <span className={`text-cyan-300 font-semibold ${BENCH_TEXT.numeric}`}>
                    {bar.value}/{bar.max}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#0075ff] via-[#2cd9ff] to-[#6366f1]"
                    style={{ width: `${bar.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
