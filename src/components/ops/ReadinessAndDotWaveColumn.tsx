import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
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

export const ReadinessAndDotWaveColumn: React.FC<Props> = ({
  pulse,
  orderedJobs,
  projectById,
  metrics,
  selectedJobId,
  onSelectJob
}) => {
  const [hoveredWaveIdx, setHoveredWaveIdx] = useState<number | null>(null);

  const readinessPct = Math.max(0, Math.min(100, metrics.fleetReadinessPct));
  const arcR = 46;
  const arcLen = Math.PI * arcR;
  const arcOffset = arcLen * (1 - readinessPct / 100);

  const ringR = 32;
  const ringCirc = 2 * Math.PI * ringR;
  const ringVisibleArc = ringCirc * 0.78;
  const scheduleDash = ringVisibleArc * (metrics.onSchedulePct / 100);

  // Image 2 Dot-Matrix Equalizer Wave: 14 columns mapped deterministically to builds + readiness density
  const waveCols = Array.from({ length: 14 }).map((_, idx) => {
    const job = orderedJobs.length > 0 ? orderedJobs[idx % orderedJobs.length] : undefined;
    const progress = job ? deriveJobProgress(job, projectById.get(job.jobId)) : 0;
    const gateBonus = job
      ? (job.hasGeometry ? 1 : 0) +
        (job.flashingsReady ? 1 : 0) +
        (job.orderReady ? 1 : 0) +
        (job.quoteStatus !== 'none' ? 1 : 0)
      : 0;
    const waveEnvelope = Math.sin(((idx + 1) / 15) * Math.PI);
    const activeDots = Math.max(
      1,
      Math.min(7, Math.round(1 + (progress / 100) * 3.5 + gateBonus * 0.4 + waveEnvelope * 1.4))
    );
    return {
      idx,
      job,
      activeDots,
      isSelected: Boolean(job && selectedJobId && job.jobId === selectedJobId),
      isBlocked: job?.severity === 'blocked'
    };
  });

  const hoveredJob = hoveredWaveIdx !== null ? waveCols[hoveredWaveIdx]?.job : undefined;

  return (
    <div className="flex flex-col gap-3.5 h-full">
      {/* Top Card: Image 1 Semi-Circular Arc + 270° Emerald Ring */}
      <div className="archtech-vision-card rounded-[20px] p-4 flex flex-col justify-between flex-1 min-h-[168px]">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold text-white">Readiness &amp; Schedule</h3>
            <p className="text-[11px] text-slate-400">
              {metrics.readyGates}/{metrics.totalGates} engineering gates
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 mt-2">
          {/* Image 1 Satisfaction Semi-Circular Arc + Recessed Pill */}
          <div className="relative flex flex-col items-center flex-1">
            <svg viewBox="0 0 120 74" className="w-[116px] h-[72px] overflow-visible" aria-hidden="true">
              <defs>
                <linearGradient id="visionArcBlue" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#0075ff" />
                  <stop offset="100%" stopColor="#2cd9ff" />
                </linearGradient>
              </defs>
              <path
                d={`M ${60 - arcR} 58 A ${arcR} ${arcR} 0 0 1 ${60 + arcR} 58`}
                fill="none"
                stroke="rgba(34, 47, 94, 0.7)"
                strokeWidth={8}
                strokeLinecap="round"
              />
              <path
                d={`M ${60 - arcR} 58 A ${arcR} ${arcR} 0 0 1 ${60 + arcR} 58`}
                fill="none"
                stroke="url(#visionArcBlue)"
                strokeWidth={8}
                strokeLinecap="round"
                strokeDasharray={arcLen}
                strokeDashoffset={arcOffset}
              />
            </svg>
            <div className="w-8 h-8 rounded-full archtech-vision-badge flex items-center justify-center -mt-12 mb-3">
              <ShieldCheck className="w-4 h-4 text-white" />
            </div>
            <div className="archtech-vision-well rounded-xl px-3 py-1.5 flex items-center justify-between gap-3 w-full max-w-[144px]">
              <span className="text-[9px] text-slate-500 font-mono">0%</span>
              <span className={`text-sm font-bold text-white ${BENCH_TEXT.numeric}`}>
                {readinessPct}%
              </span>
              <span className="text-[9px] text-slate-500 font-mono">100%</span>
            </div>
          </div>

          {/* Image 1 Emerald Safety / On-Schedule Ring */}
          <div className="relative flex flex-col items-center justify-center shrink-0 pr-1">
            <div className="relative w-[86px] h-[86px] flex items-center justify-center">
              <svg viewBox="0 0 86 86" className="w-full h-full rotate-[130deg]" aria-hidden="true">
                <defs>
                  <linearGradient id="visionRingEmerald" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#05cd99" />
                    <stop offset="100%" stopColor="rgba(5, 205, 153, 0.15)" />
                  </linearGradient>
                </defs>
                <circle
                  cx={43}
                  cy={43}
                  r={ringR}
                  fill="none"
                  stroke="rgba(255,255,255,0.06)"
                  strokeWidth={7}
                  strokeLinecap="round"
                  strokeDasharray={`${ringVisibleArc} ${ringCirc}`}
                />
                <circle
                  cx={43}
                  cy={43}
                  r={ringR}
                  fill="none"
                  stroke="url(#visionRingEmerald)"
                  strokeWidth={7}
                  strokeLinecap="round"
                  strokeDasharray={`${scheduleDash} ${ringCirc}`}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center leading-tight">
                <span className="text-[9px] text-slate-400">On-Time</span>
                <span className={`text-lg font-bold text-white ${BENCH_TEXT.numeric}`}>
                  {(metrics.onSchedulePct / 10).toFixed(1)}
                </span>
                <span className="text-[9px] text-emerald-400">Score</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Card: Image 2 Recessed Telemetry Rate + Dot-Matrix Wave */}
      <div className="archtech-vision-card rounded-[20px] p-4 flex flex-col justify-between">
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="text-xs font-semibold text-white">Build Completion</span>
          <span className="text-[10px] font-medium text-amber-300 truncate">
            {hoveredJob
              ? (hoveredJob.address || hoveredJob.title).split(',')[0]
              : `${pulse.totals.inMotion} in motion`}
          </span>
        </div>

        <div className="archtech-vision-well rounded-2xl px-3.5 py-3 flex items-end justify-between gap-3">
          <div>
            <div className={`text-2xl font-bold text-white leading-none ${BENCH_TEXT.numeric}`}>
              {metrics.avgProgressPct}%
            </div>
            <div className="text-[10px] text-slate-400 mt-1">Portfolio avg</div>
          </div>

          {/* Image 2 Vertical Dot-Matrix Histogram */}
          <div className="flex items-end gap-1.5 h-[50px]" role="group" aria-label="Build progress wave">
            {waveCols.map((col) => (
              <button
                key={col.idx}
                type="button"
                onMouseEnter={() => setHoveredWaveIdx(col.idx)}
                onMouseLeave={() => setHoveredWaveIdx(null)}
                onClick={() => col.job && onSelectJob(col.job)}
                title={
                  col.job
                    ? `${(col.job.address || col.job.title).split(',')[0]}`
                    : undefined
                }
                className="flex flex-col-reverse gap-[3px] h-full justify-start cursor-pointer focus:outline-none"
              >
                {Array.from({ length: 7 }).map((_, rowIdx) => {
                  const lit = rowIdx < col.activeDots;
                  return (
                    <span
                      key={rowIdx}
                      className={`w-1 h-1 rounded-full transition-colors ${
                        !lit
                          ? 'bg-slate-800/70'
                          : col.isBlocked
                          ? 'bg-rose-400'
                          : col.isSelected || hoveredWaveIdx === col.idx
                          ? 'bg-cyan-300 shadow-[0_0_6px_rgba(34,211,238,0.8)]'
                          : rowIdx === col.activeDots - 1
                          ? 'bg-amber-300'
                          : 'bg-slate-300/85'
                      }`}
                    />
                  );
                })}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
