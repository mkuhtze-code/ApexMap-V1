import React, { useMemo, useState } from 'react';
import { Project } from '../../types/crm';
import { JobSignal, LeadSignal, OperationPulse } from '../../ops/signals';
import { sortJobEntitiesDeterministically } from '../../ops/fieldModel';
import { BENCH_FOCUS_RING, BENCH_TEXT } from '../../ui/tokens';
import {
  deriveJobProgress,
  formatCompactMoney,
  SemiCircularGauge
} from './JobEntity';

export const AnalogDialGauge: React.FC<{
  percent: number;
  label: string;
  sublabel?: string;
}> = ({ percent, label, sublabel }) => {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const r = 34;
  const cx = 48;
  const cy = 46;
  const startAngle = -205;
  const endAngle = 25;
  const needleDeg = startAngle + (clamped / 100) * (endAngle - startAngle);
  const needleRad = (needleDeg * Math.PI) / 180;
  const nx = cx + (r - 6) * Math.cos(needleRad);
  const ny = cy + (r - 6) * Math.sin(needleRad);

  const arcStartRad = (startAngle * Math.PI) / 180;
  const arcEndRad = (endAngle * Math.PI) / 180;
  const sx = cx + r * Math.cos(arcStartRad);
  const sy = cy + r * Math.sin(arcStartRad);
  const ex = cx + r * Math.cos(arcEndRad);
  const ey = cy + r * Math.sin(arcEndRad);

  const fillEndDeg = needleDeg;
  const fillRad = (fillEndDeg * Math.PI) / 180;
  const fx = cx + r * Math.cos(fillRad);
  const fy = cy + r * Math.sin(fillRad);
  const largeArcTrack = endAngle - startAngle > 180 ? 1 : 0;
  const largeArcFill = fillEndDeg - startAngle > 180 ? 1 : 0;

  return (
    <div className="flex flex-col items-center justify-center shrink-0">
      <div className="relative w-24 h-16">
        <svg viewBox="0 0 96 64" className="w-full h-full overflow-visible" aria-hidden="true">
          <path
            d={`M ${sx.toFixed(1)} ${sy.toFixed(1)} A ${r} ${r} 0 ${largeArcTrack} 1 ${ex.toFixed(
              1
            )} ${ey.toFixed(1)}`}
            fill="none"
            stroke="rgba(148,163,184,0.16)"
            strokeWidth={4.5}
            strokeLinecap="round"
          />
          {clamped > 0 && (
            <path
              d={`M ${sx.toFixed(1)} ${sy.toFixed(1)} A ${r} ${r} 0 ${largeArcFill} 1 ${fx.toFixed(
                1
              )} ${fy.toFixed(1)}`}
              fill="none"
              stroke="#22d3ee"
              strokeWidth={4.5}
              strokeLinecap="round"
            />
          )}
          <line
            x1={cx}
            y1={cy}
            x2={nx}
            y2={ny}
            stroke="#f8fafc"
            strokeWidth={1.6}
            strokeLinecap="round"
          />
          <circle cx={cx} cy={cy} r={2.8} fill="#38bdf8" />
        </svg>
      </div>
      <div className="-mt-2 text-center leading-tight">
        <div className={`text-sm font-semibold text-white ${BENCH_TEXT.numeric}`}>{clamped}%</div>
        <div className="text-[10px] text-slate-400">{label}</div>
        {sublabel && (
          <div className={`text-[9px] text-slate-500 ${BENCH_TEXT.numeric}`}>{sublabel}</div>
        )}
      </div>
    </div>
  );
};

const WORKFLOW_BUCKETS: {
  key: string;
  label: string;
  stages: JobSignal['stage'][];
  barColor: string;
}[] = [
  { key: 'measure', label: 'Measure', stages: ['enquiry_measure'], barColor: 'bg-slate-400' },
  {
    key: 'quoting',
    label: 'Quoting',
    stages: ['quoting', 'quote_sent'],
    barColor: 'bg-indigo-400'
  },
  { key: 'pre_start', label: 'Pre-Start', stages: ['pre_start'], barColor: 'bg-cyan-400' },
  { key: 'onsite', label: 'On-Site', stages: ['active_onsite'], barColor: 'bg-sky-400' },
  {
    key: 'qa_done',
    label: 'QA / Done',
    stages: ['qa_snagging', 'completed'],
    barColor: 'bg-emerald-400'
  }
];

export const GaugesAndSplineColumn: React.FC<{
  pulse: OperationPulse;
  projects: Project[];
  fleetReadinessPct: number;
  readyGates: number;
  totalGates: number;
}> = ({ pulse, projects, fleetReadinessPct, readyGates, totalGates }) => {
  const projectById = useMemo(() => {
    const map = new Map<string, Project>();
    projects.forEach((p) => map.set(p.id, p));
    return map;
  }, [projects]);

  const meanProgressPct = useMemo(() => {
    if (pulse.signals.length === 0) return 0;
    const total = pulse.signals.reduce(
      (sum, s) => sum + deriveJobProgress(s, projectById.get(s.jobId)),
      0
    );
    return Math.round(total / pulse.signals.length);
  }, [pulse.signals, projectById]);

  const splineData = useMemo(() => {
    const pts = WORKFLOW_BUCKETS.map((b) => {
      const items = pulse.signals.filter((s) => b.stages.includes(s.stage));
      const val = items.reduce((sum, s) => sum + (s.contractValueNZD || 0), 0);
      return { label: b.label, valueNZD: val, count: items.length };
    });

    const maxVal = Math.max(...pts.map((p) => p.valueNZD), 1);
    const w = 260;
    const h = 88;
    const padX = 14;
    const padTop = 12;
    const padBottom = 10;
    const usableW = w - padX * 2;
    const usableH = h - padTop - padBottom;

    const coords = pts.map((p, i) => ({
      x: padX + (i / Math.max(pts.length - 1, 1)) * usableW,
      y: padTop + usableH * (1 - p.valueNZD / maxVal),
      ...p
    }));

    let linePath = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
    for (let i = 0; i < coords.length - 1; i++) {
      const curr = coords[i];
      const next = coords[i + 1];
      const cx = (curr.x + next.x) / 2;
      linePath += ` C ${cx.toFixed(1)} ${curr.y.toFixed(1)}, ${cx.toFixed(1)} ${next.y.toFixed(
        1
      )}, ${next.x.toFixed(1)} ${next.y.toFixed(1)}`;
    }
    const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${h} L ${coords[0].x.toFixed(
      1
    )} ${h} Z`;

    return { coords, linePath, areaPath, w, h };
  }, [pulse.signals]);

  return (
    <div className="h-full flex flex-col gap-3">
      {/* Dual Radial Gauges Card */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#071124]/88 backdrop-blur-xl p-3.5 flex items-center justify-around gap-2">
        <SemiCircularGauge
          percent={fleetReadinessPct}
          label="Gates Ready"
          sublabel={`${readyGates}/${totalGates} checks`}
          tone={pulse.totals.blocked > 0 ? 'rose' : 'emerald'}
          size="sm"
        />
        <div className="h-14 w-px bg-white/[0.07]" />
        <AnalogDialGauge
          percent={meanProgressPct}
          label="Avg Build"
          sublabel={`${pulse.totals.inMotion} on site`}
        />
      </div>

      {/* Smooth Glowing Pipeline Spline Area Chart */}
      <div className="flex-1 rounded-2xl border border-white/[0.08] bg-[#071124]/88 backdrop-blur-xl p-3.5 flex flex-col justify-between gap-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold text-white">Pipeline Value Curve</span>
          <span className={`text-sky-300 ${BENCH_TEXT.numeric}`}>
            {pulse.totals.jobs} builds
          </span>
        </div>

        <svg
          viewBox={`0 0 ${splineData.w} ${splineData.h}`}
          className="w-full flex-1 min-h-[78px] overflow-visible"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="ops-hero-spline" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.42" />
              <stop offset="100%" stopColor="#1d4ed8" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          <path d={splineData.areaPath} fill="url(#ops-hero-spline)" />
          <path
            d={splineData.linePath}
            fill="none"
            stroke="#38bdf8"
            strokeWidth={2.2}
            strokeLinecap="round"
          />
          {splineData.coords.map((pt) => (
            <circle
              key={pt.label}
              cx={pt.x}
              cy={pt.y}
              r={pt.count > 0 ? 3.2 : 2}
              fill={pt.count > 0 ? '#e0f2fe' : '#475569'}
            />
          ))}
        </svg>

        <div className="flex items-center justify-between text-[10px] text-slate-400">
          {splineData.coords.map((pt) => (
            <div key={pt.label} className="text-center">
              <div>{pt.label}</div>
              <div className={`${BENCH_TEXT.numeric} text-slate-200`}>
                {formatCompactMoney(pt.valueNZD)}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export const StageEqualizerCard: React.FC<{
  pulse: OperationPulse;
  activeStageFilter: string | null;
  onToggleStage: (key: string) => void;
}> = ({ pulse, activeStageFilter, onToggleStage }) => {
  const bars = useMemo(() => {
    const raw = WORKFLOW_BUCKETS.map((b) => {
      const items = pulse.signals.filter((s) => b.stages.includes(s.stage));
      const areaM2 = items.reduce((sum, s) => sum + (s.areaM2 || 0), 0);
      return { ...b, count: items.length, areaM2 };
    });
    const maxArea = Math.max(...raw.map((r) => r.areaM2), 1);
    return raw.map((r) => ({
      ...r,
      heightPct: r.areaM2 > 0 ? Math.max(18, Math.round((r.areaM2 / maxArea) * 100)) : 8
    }));
  }, [pulse.signals]);

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#071124]/88 backdrop-blur-xl p-3.5 flex flex-col justify-between gap-2">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-semibold text-white">Footprint by Stage</span>
        <span className="text-slate-400">Click bar to spotlight</span>
      </div>

      <div className="h-[74px] flex items-end justify-between gap-2 pt-2">
        {bars.map((bar) => {
          const isLit = activeStageFilter === bar.key;
          return (
            <button
              key={bar.key}
              type="button"
              onClick={() => onToggleStage(bar.key)}
              className={`flex-1 h-full flex flex-col items-center justify-end gap-1 cursor-pointer group ${BENCH_FOCUS_RING}`}
            >
              <span className={`text-[10px] ${BENCH_TEXT.numeric} text-slate-300 group-hover:text-white`}>
                {bar.areaM2 > 0 ? `${bar.areaM2}` : '0'}
              </span>
              <div className="w-full max-w-[24px] h-[44px] flex items-end justify-center">
                <div
                  style={{ height: `${bar.heightPct}%` }}
                  className={`w-full rounded-t-md transition-opacity ${bar.barColor} ${
                    activeStageFilter && !isLit
                      ? 'opacity-25 group-hover:opacity-75'
                      : 'opacity-90 group-hover:opacity-100'
                  }`}
                />
              </div>
              <span
                className={`text-[9px] truncate ${
                  isLit ? 'text-sky-300 font-semibold' : 'text-slate-400'
                }`}
              >
                {bar.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

/**
 * Pure 2D Glowing Pixel Heat Matrix (Image 3 top-right style) — Zero text list rows!
 * Rows = 5 Engineering Gates (GEO, FLSH, ORD, QT, LOG); Columns = Active Builds.
 */
export const PixelGateMatrixCard: React.FC<{
  pulse: OperationPulse;
  selectedJobId?: string;
  onInspectJob: (signal: JobSignal) => void;
}> = ({ pulse, selectedJobId, onInspectJob }) => {
  const [hoveredCol, setHoveredCol] = useState<JobSignal | null>(null);
  const orderedJobs = useMemo(
    () => sortJobEntitiesDeterministically(pulse.signals),
    [pulse.signals]
  );

  const previewTarget = hoveredCol || orderedJobs.find((s) => s.jobId === selectedJobId) || orderedJobs[0];

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#071124]/88 backdrop-blur-xl p-3.5 flex flex-col justify-between gap-2">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold text-white">Gate Heat Matrix</span>
        {previewTarget && (
          <span className="text-sky-300 truncate max-w-[175px]">
            {(previewTarget.address || previewTarget.title).split(',')[0]} · {previewTarget.stageLabel}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2.5">
        {/* Gate Row Labels */}
        <div className={`flex flex-col justify-between gap-1 text-[9px] text-slate-500 ${BENCH_TEXT.numeric}`}>
          <span>GEO</span>
          <span>FLSH</span>
          <span>ORD</span>
          <span>QT</span>
          <span>LOG</span>
        </div>

        {/* Glowing Matrix Grid (Builds as Columns — Zero List!) */}
        <div
          className="flex-1 grid gap-1.5"
          style={{
            gridTemplateColumns: `repeat(${Math.max(orderedJobs.length, 1)}, minmax(0, 1fr))`
          }}
        >
          {orderedJobs.map((sig) => {
            const isSelected = sig.jobId === selectedJobId;
            const cells = [
              sig.geometryConflictCount > 0
                ? 'bg-rose-400'
                : sig.hasGeometry
                ? 'bg-emerald-400'
                : 'bg-slate-800',
              sig.flashingConflictCount > 0
                ? 'bg-rose-400'
                : sig.flashingsReady
                ? 'bg-cyan-400'
                : 'bg-slate-800',
              sig.orderReady ? 'bg-indigo-400' : 'bg-slate-800',
              sig.quoteStatus === 'accepted'
                ? 'bg-emerald-400'
                : sig.quoteStatus === 'sent' ||
                  sig.quoteStatus === 'viewed' ||
                  sig.quoteStatus === 'viewed_by_client'
                ? 'bg-sky-400'
                : sig.quoteStatus === 'expired' || sig.quoteStatus === 'declined'
                ? 'bg-rose-400'
                : 'bg-slate-800',
              sig.timeSeverity === 'overdue'
                ? 'bg-rose-400'
                : sig.logisticsFlags.missingDeliveryMethod ||
                  sig.logisticsFlags.missingSiteAccessNote
                ? 'bg-amber-400'
                : 'bg-emerald-400'
            ];

            return (
              <button
                key={`px-${sig.jobId}`}
                type="button"
                onClick={() => onInspectJob(sig)}
                onMouseEnter={() => setHoveredCol(sig)}
                onMouseLeave={() => setHoveredCol(null)}
                title={(sig.address || sig.title).split(',')[0]}
                className={`flex flex-col gap-1 p-1 rounded-md transition-colors cursor-pointer ${
                  isSelected ? 'bg-sky-500/20 ring-1 ring-sky-400/60' : 'hover:bg-white/[0.04]'
                } ${BENCH_FOCUS_RING}`}
              >
                {cells.map((tone, idx) => (
                  <span
                    key={idx}
                    className={`w-full h-2.5 rounded-[2px] ${tone}`}
                    aria-hidden="true"
                  />
                ))}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export const HorizonAndEnquiriesBar: React.FC<{
  pulse: OperationPulse;
  unlinkedLeads: LeadSignal[];
  onInspectJob: (signal: JobSignal) => void;
  onInspectLead: (leadSignal: LeadSignal) => void;
}> = ({ pulse, unlinkedLeads, onInspectJob, onInspectLead }) => {
  const milestones = useMemo(() => {
    const items: {
      id: string;
      tag: string;
      shortName: string;
      tone: string;
      onClick: () => void;
    }[] = [];

    pulse.buckets.blocked.forEach((s) =>
      items.push({
        id: `blk-${s.jobId}`,
        tag: 'Blocked',
        shortName: (s.address || s.title).split(',')[0].replace(/^\d+\s+/, ''),
        tone: 'border-rose-500/45 bg-rose-950/25 text-rose-200',
        onClick: () => onInspectJob(s)
      })
    );
    pulse.buckets.rollFormDue.forEach((s) =>
      items.push({
        id: `rf-${s.jobId}`,
        tag: s.rollFormDueAt ? `RF ${s.rollFormDueAt.slice(5)}` : 'RF Due',
        shortName: (s.address || s.title).split(',')[0].replace(/^\d+\s+/, ''),
        tone: 'border-cyan-500/40 bg-cyan-950/25 text-cyan-200',
        onClick: () => onInspectJob(s)
      })
    );
    pulse.buckets.siteThisWeek.forEach((s) =>
      items.push({
        id: `site-${s.jobId}`,
        tag: s.installWindowStart ? `Site ${s.installWindowStart.slice(5)}` : 'On-Site',
        shortName: (s.address || s.title).split(',')[0].replace(/^\d+\s+/, ''),
        tone: 'border-emerald-500/40 bg-emerald-950/20 text-emerald-200',
        onClick: () => onInspectJob(s)
      })
    );
    unlinkedLeads.forEach((l) =>
      items.push({
        id: `lead-${l.leadId}`,
        tag: l.isOverdue ? 'Late Lead' : l.stageLabel,
        shortName: (l.address || l.clientName).split(',')[0].replace(/^\d+\s+/, ''),
        tone: l.isOverdue
          ? 'border-rose-500/45 bg-rose-950/25 text-rose-200'
          : 'border-indigo-400/35 bg-indigo-950/25 text-indigo-200',
        onClick: () => onInspectLead(l)
      })
    );

    return items.slice(0, 6);
  }, [pulse.buckets, unlinkedLeads, onInspectJob, onInspectLead]);

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#071124]/88 backdrop-blur-xl p-3.5 flex flex-col justify-between gap-2">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-semibold text-white">Timeline &amp; Enquiry Beacons</span>
        <span className={`text-indigo-300 ${BENCH_TEXT.numeric}`}>
          {unlinkedLeads.length} open enquiries
        </span>
      </div>

      {milestones.length === 0 ? (
        <div className="text-xs text-slate-400 py-3">
          No active roll-form or open enquiry checkpoints.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          {milestones.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={m.onClick}
              className={`rounded-lg border px-2 py-1.5 text-left transition-colors hover:border-sky-400/60 cursor-pointer ${m.tone} ${BENCH_FOCUS_RING}`}
            >
              <div className={`text-[9px] font-semibold truncate ${BENCH_TEXT.numeric}`}>
                {m.tag}
              </div>
              <div className="text-[11px] font-medium text-white truncate">{m.shortName}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
