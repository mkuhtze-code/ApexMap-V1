import React from 'react';
import { ArrowRight } from 'lucide-react';
import { Project } from '../../types/crm';
import { RoofPlane } from '../../types/exactRoofing';
import { JobSignal, LeadSignal } from '../../ops/signals';
import { formatNZD } from '../../utils/formatters';
import {
  BENCH_BORDERS,
  BENCH_FOCUS_RING,
  BENCH_SURFACES,
  BENCH_TEXT
} from '../../ui/tokens';
import { SignalSeverityMark } from './SignalNodeRow';

export function getColorsteelSwatch(colorName?: string): { hex: string; label: string } {
  const c = (colorName || '').toLowerCase();
  if (c.includes('flaxpod') || c.includes('ebony') || c.includes('anthracite')) {
    return { hex: '#282c32', label: colorName || 'FlaxPod' };
  }
  if (c.includes('slate') || c.includes('grey') || c.includes('magnaflow')) {
    return { hex: '#525c68', label: colorName || 'Slate' };
  }
  if (c.includes('patina') || c.includes('bronze') || c.includes('weathered')) {
    return { hex: '#6c6252', label: colorName || 'Patina' };
  }
  if (c.includes('sandstone') || c.includes('titania') || c.includes('bone')) {
    return { hex: '#948e82', label: colorName || 'Sandstone' };
  }
  if (c.includes('karaka') || c.includes('mist green')) {
    return { hex: '#3d4c3e', label: colorName || 'Karaka' };
  }
  if (c.includes('zinc') || c.includes('silver')) {
    return { hex: '#7f8996', label: colorName || 'Zinc' };
  }
  return { hex: '#475569', label: colorName || 'Finish' };
}

export function formatCompactMoney(val: number): string {
  if (!val || val <= 0) return '—';
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}m`;
  if (val >= 10_000) return `$${Math.round(val / 1000)}k`;
  if (val >= 1_000) return `$${(val / 1000).toFixed(1)}k`;
  return formatNZD(val);
}

export function deriveJobProgress(signal: JobSignal, project?: Project): number {
  if (typeof project?.progressPercent === 'number') {
    return Math.max(0, Math.min(100, Math.round(project.progressPercent)));
  }
  switch (signal.stage) {
    case 'completed':
      return 100;
    case 'qa_snagging':
      return 90;
    case 'active_onsite':
      return 60;
    case 'pre_start':
      return 35;
    case 'quote_sent':
      return 20;
    default:
      return 10;
  }
}

/**
 * Renders either measured CAD roof facet polygons (when roofPlanModel.planes exists)
 * or a deterministic architectural standing-seam / gable / skillion wireframe.
 */
export const RoofSpecimenSvg: React.FC<{
  signal: JobSignal;
  project?: Project;
  swatchHex: string;
}> = ({ signal, project, swatchHex }) => {
  const planes = (project?.roofPlanModel?.planes || []) as RoofPlane[];
  const hasRealPolygons = planes.some(
    (p) => Array.isArray(p.planPolygon) && p.planPolygon.length >= 3
  );
  const hasConflicts = signal.geometryConflictCount > 0 || signal.flashingConflictCount > 0;

  const strokeColor = hasConflicts
    ? '#fb7185'
    : signal.timeSeverity === 'overdue'
    ? '#fbbf24'
    : signal.hasGeometry
    ? '#38bdf8'
    : '#7dd3fc';

  if (hasRealPolygons) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    planes.forEach((plane) => {
      (plane.planPolygon || []).forEach((pt) => {
        if (pt.x < minX) minX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y > maxY) maxY = pt.y;
      });
    });

    const spanX = Math.max(maxX - minX, 1);
    const spanY = Math.max(maxY - minY, 1);
    const padX = 14;
    const padY = 8;
    const viewW = 200;
    const viewH = 68;
    const scale = Math.min((viewW - padX * 2) / spanX, (viewH - padY * 2) / spanY);
    const offsetX = (viewW - spanX * scale) / 2;
    const offsetY = (viewH - spanY * scale) / 2;

    return (
      <svg viewBox={`0 0 ${viewW} ${viewH}`} className="w-full h-full" aria-hidden="true">
        {planes.map((plane, idx) => {
          const pts = (plane.planPolygon || [])
            .map(
              (pt) =>
                `${(offsetX + (pt.x - minX) * scale).toFixed(1)},${(
                  offsetY +
                  (pt.y - minY) * scale
                ).toFixed(1)}`
            )
            .join(' ');
          return (
            <polygon
              key={plane.id || idx}
              points={pts}
              fill={swatchHex}
              fillOpacity={0.58}
              stroke={strokeColor}
              strokeWidth={1.25}
              strokeLinejoin="round"
            />
          );
        })}
      </svg>
    );
  }

  const pitchClamped = Math.max(3, Math.min(35, signal.pitchDeg || 8));
  const rise = Math.round((pitchClamped / 35) * 24) + 7;
  const isLowSlope = pitchClamped <= 6;
  const isStandingSeam = signal.profile.toLowerCase().includes('seam');
  const peakY = Math.max(10, 46 - rise);

  if (isLowSlope) {
    const leftY = peakY + 4;
    const rightY = 44;
    const ribCount = isStandingSeam ? 9 : 13;
    return (
      <svg viewBox="0 0 200 68" className="w-full h-full" aria-hidden="true">
        <polygon
          points={`30,${leftY} 170,${rightY} 158,${rightY + 10} 20,${leftY + 10}`}
          fill={swatchHex}
          fillOpacity={0.55}
          stroke={strokeColor}
          strokeWidth={1.25}
          strokeLinejoin="round"
        />
        {Array.from({ length: ribCount }).map((_, idx) => {
          const t = (idx + 1) / (ribCount + 1);
          const x1 = 30 + (170 - 30) * t;
          const y1 = leftY + (rightY - leftY) * t;
          return (
            <line
              key={idx}
              x1={x1}
              y1={y1}
              x2={x1 - 10}
              y2={y1 + 10}
              stroke={strokeColor}
              strokeOpacity={0.5}
              strokeWidth={0.9}
            />
          );
        })}
        <line
          x1={20}
          y1={57}
          x2={180}
          y2={57}
          stroke="#334155"
          strokeDasharray="2 3"
          strokeWidth={0.9}
        />
      </svg>
    );
  }

  const ridgeX = 100;
  const eaveLeftX = 28;
  const eaveRightX = 172;
  const eaveY = 47;
  const ribCount = isStandingSeam ? 5 : 7;

  return (
    <svg viewBox="0 0 200 68" className="w-full h-full" aria-hidden="true">
      <polygon
        points={`${eaveLeftX},${eaveY} ${ridgeX},${peakY} ${ridgeX + 18},${peakY - 6} ${eaveLeftX + 18},${eaveY - 6}`}
        fill={swatchHex}
        fillOpacity={0.5}
        stroke={strokeColor}
        strokeWidth={1.2}
        strokeLinejoin="round"
      />
      <polygon
        points={`${ridgeX},${peakY} ${eaveRightX},${eaveY} ${eaveRightX - 10},${eaveY + 4} ${ridgeX},${peakY + 4}`}
        fill={swatchHex}
        fillOpacity={0.36}
        stroke={strokeColor}
        strokeWidth={1.2}
        strokeLinejoin="round"
      />
      {Array.from({ length: ribCount }).map((_, idx) => {
        const t = (idx + 1) / (ribCount + 1);
        const rx = eaveLeftX + (ridgeX - eaveLeftX) * t;
        const ry = eaveY + (peakY - eaveY) * t;
        return (
          <line
            key={idx}
            x1={rx}
            y1={ry}
            x2={rx + 18}
            y2={ry - 6}
            stroke={strokeColor}
            strokeOpacity={0.45}
            strokeWidth={0.85}
          />
        );
      })}
      <line
        x1={ridgeX}
        y1={peakY}
        x2={ridgeX + 18}
        y2={peakY - 6}
        stroke="#e0f2fe"
        strokeOpacity={0.85}
        strokeWidth={1.4}
      />
      <line
        x1={22}
        y1={57}
        x2={178}
        y2={57}
        stroke="#334155"
        strokeDasharray="2 3"
        strokeWidth={0.9}
      />
    </svg>
  );
};

/**
 * Semi-circular luminous radial arc gauge inspired by precision control decks.
 */
export const SemiCircularGauge: React.FC<{
  percent: number;
  label: string;
  sublabel?: string;
  tone?: 'sky' | 'emerald' | 'rose' | 'indigo';
  size?: 'sm' | 'md';
}> = ({ percent, label, sublabel, tone = 'sky', size = 'md' }) => {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const w = size === 'sm' ? 92 : 116;
  const h = size === 'sm' ? 54 : 66;
  const cx = w / 2;
  const cy = h - 8;
  const r = size === 'sm' ? 34 : 44;
  const arcLen = Math.PI * r;
  const dashOffset = arcLen * (1 - clamped / 100);

  const gradId = `arc-grad-${tone}-${size}`;
  const startColor =
    tone === 'rose'
      ? '#fb7185'
      : tone === 'emerald'
      ? '#34d399'
      : tone === 'indigo'
      ? '#818cf8'
      : '#38bdf8';
  const endColor =
    tone === 'rose'
      ? '#f43f5e'
      : tone === 'emerald'
      ? '#06b6d4'
      : tone === 'indigo'
      ? '#38bdf8'
      : '#2563eb';

  return (
    <div className="flex flex-col items-center justify-center shrink-0">
      <div className="relative" style={{ width: w, height: h }}>
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-full overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={startColor} />
              <stop offset="100%" stopColor={endColor} />
            </linearGradient>
          </defs>
          <path
            d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
            fill="none"
            stroke="rgba(148,163,184,0.16)"
            strokeWidth={size === 'sm' ? 5 : 6}
            strokeLinecap="round"
          />
          <path
            d={`M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth={size === 'sm' ? 5 : 6}
            strokeLinecap="round"
            strokeDasharray={arcLen}
            strokeDashoffset={dashOffset}
          />
        </svg>
        <div className="absolute inset-x-0 bottom-0.5 text-center leading-none">
          <div className={`${size === 'sm' ? 'text-sm' : 'text-lg'} font-semibold text-white ${BENCH_TEXT.numeric}`}>
            {clamped}%
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">{label}</div>
        </div>
      </div>
      {sublabel && (
        <div className={`text-[10px] text-slate-400 mt-0.5 ${BENCH_TEXT.numeric}`}>{sublabel}</div>
      )}
    </div>
  );
};

interface JobEntityProps {
  signal: JobSignal;
  project?: Project;
  linkedLead?: LeadSignal;
  isFocused?: boolean;
  spotlightDimmed?: boolean;
  scheduleOverlay?: boolean;
  compact?: boolean;
  onFocus: (signal: JobSignal) => void;
  onPreview?: (signal: JobSignal | null) => void;
}

export const JobEntity: React.FC<JobEntityProps> = ({
  signal,
  project,
  linkedLead,
  isFocused = false,
  spotlightDimmed = false,
  scheduleOverlay = false,
  compact = false,
  onFocus,
  onPreview
}) => {
  const swatch = getColorsteelSwatch(signal.colorName);
  const progress = deriveJobProgress(signal, project);
  const streetLine = (signal.address || signal.title).split(',')[0];

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onFocus(signal);
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onFocus(signal)}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => onPreview?.(signal)}
      onFocus={() => onPreview?.(signal)}
      onMouseLeave={() => onPreview?.(null)}
      className={`group rounded-xl border backdrop-blur-md transition-[border-color,background-color,opacity,transform] duration-150 cursor-pointer flex flex-col overflow-hidden min-h-[44px] ${
        isFocused
          ? 'border-sky-400/75 bg-sky-950/35'
          : signal.severity === 'blocked'
          ? 'border-rose-500/50 bg-[#131424]/90 hover:border-rose-400/75'
          : `${BENCH_SURFACES.surface} ${BENCH_BORDERS.hairline} hover:border-sky-400/50`
      } ${spotlightDimmed ? 'opacity-25 hover:opacity-90' : 'opacity-100'} ${BENCH_FOCUS_RING}`}
    >
      <div className="relative h-[68px] px-2.5 pt-2 pb-1 bg-[#060b16]/90 border-b border-white/[0.06] flex items-center justify-between overflow-hidden">
        <div className="absolute top-1.5 left-2.5 z-10 flex items-center gap-1.5 text-[10px]">
          <span
            aria-hidden="true"
            className="w-1.5 h-3 rounded-[2px] border border-white/25 shrink-0"
            style={{ backgroundColor: swatch.hex }}
          />
          <SignalSeverityMark severity={signal.severity} label={signal.severityLabel} />
          <span className="text-slate-600">·</span>
          <span className="text-slate-300">{signal.stageLabel}</span>
        </div>

        <div className="w-full h-full pt-2.5 pr-10">
          <RoofSpecimenSvg signal={signal} project={project} swatchHex={swatch.hex} />
        </div>

        <span className={`absolute top-2 right-2.5 text-[11px] font-semibold text-sky-300 ${BENCH_TEXT.numeric}`}>
          {progress}%
        </span>
      </div>

      <div className={`${compact ? 'p-2.5 space-y-1.5' : 'p-3 space-y-1.5'}`}>
        <div className="flex items-start justify-between gap-2 min-w-0">
          <div className="text-xs font-semibold text-white truncate">{streetLine}</div>
          <div className={`text-xs font-semibold text-slate-200 ${BENCH_TEXT.numeric} shrink-0`}>
            {formatCompactMoney(signal.contractValueNZD)}
          </div>
        </div>
        <div className={`text-[11px] ${BENCH_TEXT.muted} ${BENCH_TEXT.numeric} truncate`}>
          {signal.areaM2}m² · {signal.pitchDeg}° · {signal.projectNumber}
          {scheduleOverlay && signal.rollFormDueAt ? ` · RF ${signal.rollFormDueAt.slice(5)}` : ''}
        </div>
        {linkedLead && (
          <div className="text-[10px] text-indigo-300 truncate">
            Enquiry: {linkedLead.stageLabel}
          </div>
        )}
        <div className={`flex items-center justify-between gap-2 pt-1.5 border-t ${BENCH_BORDERS.subtle}`}>
          <span className={`text-[11px] ${BENCH_TEXT.muted} truncate`}>{signal.clientName}</span>
          <span className="text-[11px] font-semibold text-sky-300 group-hover:text-white inline-flex items-center gap-1 whitespace-nowrap shrink-0">
            <span>{signal.nextAction.label}</span>
            <ArrowRight className="w-3 h-3 shrink-0" />
          </span>
        </div>
      </div>
    </div>
  );
};

interface LeadEntityProps {
  leadSignal: LeadSignal;
  areaM2?: number;
  estimatedValueNZD?: number;
  spotlightDimmed?: boolean;
  onSelect: (leadSignal: LeadSignal) => void;
  onPreview?: (text: string | null) => void;
}

export const LeadEntity: React.FC<LeadEntityProps> = ({
  leadSignal,
  areaM2,
  estimatedValueNZD,
  spotlightDimmed = false,
  onSelect,
  onPreview
}) => {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect(leadSignal);
    }
  };

  const street = (leadSignal.address || leadSignal.clientName).split(',')[0];

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(leadSignal)}
      onKeyDown={handleKeyDown}
      onMouseEnter={() =>
        onPreview?.(
          `Enquiry · ${leadSignal.clientName} · ${leadSignal.address || 'Address pending'} · Follow-up ${leadSignal.followUpLabel}`
        )
      }
      onMouseLeave={() => onPreview?.(null)}
      className={`group rounded-xl border ${
        leadSignal.severity === 'blocked'
          ? 'border-rose-500/45 bg-[#131424]/90'
          : 'border-indigo-400/20 bg-[#0b1426]/85 hover:border-indigo-300/55'
      } p-2.5 flex flex-col justify-between gap-1.5 transition-[border-color,background-color,opacity] duration-150 cursor-pointer min-h-[44px] ${
        spotlightDimmed ? 'opacity-25 hover:opacity-90' : 'opacity-100'
      } ${BENCH_FOCUS_RING}`}
    >
      <div className="flex items-start justify-between gap-2 min-w-0">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-white truncate">{street}</div>
          <div className={`text-[11px] ${BENCH_TEXT.muted} truncate`}>
            {leadSignal.clientName}
          </div>
        </div>
        {estimatedValueNZD && estimatedValueNZD > 0 ? (
          <span className={`text-xs font-semibold text-indigo-200 ${BENCH_TEXT.numeric} shrink-0`}>
            {formatCompactMoney(estimatedValueNZD)}
          </span>
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/[0.06] text-[10px]">
        <span
          className={`${BENCH_TEXT.numeric} ${
            leadSignal.isOverdue ? 'text-rose-300 font-semibold' : BENCH_TEXT.secondary
          } truncate`}
        >
          {leadSignal.stageLabel}
          {areaM2 ? ` · ${areaM2}m²` : ''}
          {leadSignal.isOverdue ? ` · ${leadSignal.daysOverdue}d late` : ` · ${leadSignal.followUpLabel}`}
        </span>
        <span className="font-semibold text-indigo-300 group-hover:text-white inline-flex items-center gap-0.5 whitespace-nowrap shrink-0">
          <span>{leadSignal.nextAction.label}</span>
          <ArrowRight className="w-2.5 h-2.5 shrink-0" />
        </span>
      </div>
    </div>
  );
};
