import React from 'react';
import { ArrowRight } from 'lucide-react';
import { Project } from '../../types/crm';
import { RoofPlane } from '../../types/exactRoofing';
import { JobSignal, LeadSignal } from '../../ops/signals';
import { formatNZD } from '../../utils/formatters';
import { UI_FOCUS_RING } from '../../ui/tokens';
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
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)} m`;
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
  variant?: 'dark' | 'paper';
}> = ({ signal, project, swatchHex, variant = 'paper' }) => {
  const isPaper = variant === 'paper';
  const planes = (project?.roofPlanModel?.planes || []) as RoofPlane[];
  const hasRealPolygons = planes.some(
    (p) => Array.isArray(p.planPolygon) && p.planPolygon.length >= 3
  );
  const hasConflicts = signal.geometryConflictCount > 0 || signal.flashingConflictCount > 0;

  const strokeColor = isPaper
    ? hasConflicts
      ? '#b42318'
      : signal.timeSeverity === 'overdue'
      ? '#b54708'
      : '#3d434a'
    : hasConflicts
    ? '#fb7185'
    : signal.timeSeverity === 'overdue'
    ? '#fbbf24'
    : signal.hasGeometry
    ? '#38bdf8'
    : '#7dd3fc';
  const fillOpacity = isPaper ? 0.26 : 0.58;
  const secondaryFillOpacity = isPaper ? 0.18 : 0.36;
  const groundLine = isPaper ? '#bdb6a8' : '#334155';
  const ridgeLine = isPaper ? '#16181b' : '#e0f2fe';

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
              fillOpacity={fillOpacity}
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
          fillOpacity={fillOpacity}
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
          stroke={groundLine}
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
        fillOpacity={fillOpacity}
        stroke={strokeColor}
        strokeWidth={1.2}
        strokeLinejoin="round"
      />
      <polygon
        points={`${ridgeX},${peakY} ${eaveRightX},${eaveY} ${eaveRightX - 10},${eaveY + 4} ${ridgeX},${peakY + 4}`}
        fill={swatchHex}
        fillOpacity={secondaryFillOpacity}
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
        stroke={ridgeLine}
        strokeOpacity={0.85}
        strokeWidth={1.4}
      />
      <line
        x1={22}
        y1={57}
        x2={178}
        y2={57}
        stroke={groundLine}
        strokeDasharray="2 3"
        strokeWidth={0.9}
      />
    </svg>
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
  onQuickAction?: (signal: JobSignal) => void;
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
  onQuickAction,
  onPreview
}) => {
  const swatch = getColorsteelSwatch(signal.colorName);
  const progress = deriveJobProgress(signal, project);
  const streetLine = (signal.address || signal.title).split(',')[0];
  const rawConflicts = signal.geometryConflictCount + signal.flashingConflictCount;
  const conflictOrLogisticsNote =
    rawConflicts > 0
      ? `${rawConflicts} conflict${rawConflicts === 1 ? '' : 's'}`
      : signal.completenessBlockerCount > 0
      ? `${signal.completenessBlockerCount} blocker${signal.completenessBlockerCount === 1 ? '' : 's'}`
      : signal.timeSummaryLabel ||
        signal.scheduleLabel ||
        (signal.deliveryLabel
          ? signal.logisticsFlags.missingSiteAccessNote
            ? `${signal.deliveryLabel} · No access note`
            : signal.deliveryLabel
          : signal.logisticsFlags.missingDeliveryMethod
          ? 'Delivery unset'
          : null);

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
      className={`group flex min-h-[44px] cursor-pointer flex-col overflow-hidden rounded-lg border bg-surface transition-[border-color,background-color,opacity] duration-150 ${UI_FOCUS_RING} ${
        isFocused
          ? 'border-cobalt bg-cobalt-tint/40'
          : signal.severity === 'blocked'
          ? 'border-danger/30 hover:border-danger/60'
          : 'border-line hover:border-line-strong'
      } ${spotlightDimmed ? 'opacity-40 hover:opacity-100' : 'opacity-100'}`}
    >
      <div className="paper-grid relative flex h-[96px] items-center justify-between overflow-hidden border-b border-line px-3 pb-1 pt-2">
        <div className="absolute left-3 top-2 z-10 flex items-center gap-1.5 text-xs">
          <span
            aria-hidden="true"
            className="h-3 w-1.5 shrink-0 rounded-sm border border-line-strong"
            style={{ backgroundColor: swatch.hex }}
          />
          <SignalSeverityMark severity={signal.severity} label={signal.severityLabel} />
          <span className="text-line-strong">·</span>
          <span className="text-ink-2">{signal.stageLabel}</span>
        </div>

        <div className="h-full w-full pr-10 pt-4">
          <RoofSpecimenSvg signal={signal} project={project} swatchHex={swatch.hex} />
        </div>

        <span className="absolute right-3 top-2 font-mono text-xs font-semibold tabular-nums text-ink-2">
          {progress}%
        </span>
      </div>

      <div className={`${compact ? 'space-y-1.5 p-3' : 'space-y-1.5 p-3 md:p-4'}`}>
        <div className="flex min-w-0 items-start justify-between gap-2">
          <div className="truncate text-sm font-semibold text-ink">{streetLine}</div>
          <div className="shrink-0 font-mono text-sm font-semibold tabular-nums text-ink">
            {formatCompactMoney(signal.contractValueNZD)}
          </div>
        </div>
        <div className="truncate font-mono text-xs tabular-nums text-muted">
          {signal.areaM2} m² · {signal.pitchDeg} ° · {signal.projectNumber}
          {scheduleOverlay && signal.rollFormDueAt
            ? ` · Roll-form ${signal.rollFormDueAt.slice(5)}`
            : ''}
        </div>
        {conflictOrLogisticsNote && (
          <div
            className={`truncate font-mono text-xs tabular-nums ${
              rawConflicts > 0 || signal.completenessBlockerCount > 0 || signal.timeSeverity === 'overdue'
                ? 'font-medium text-danger'
                : signal.timeSeverity === 'due_soon' || signal.logisticsFlags.requiresCrane
                ? 'text-warning'
                : 'text-ink-2'
            }`}
          >
            {conflictOrLogisticsNote}
          </div>
        )}
        {linkedLead && (
          <div className="truncate text-xs text-muted">Lead: {linkedLead.stageLabel}</div>
        )}
        <div className="flex items-center justify-between gap-2 border-t border-line pt-2">
          <span className="truncate text-xs text-muted">{signal.clientName}</span>
          {onQuickAction ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onQuickAction(signal);
              }}
              className={`inline-flex min-h-[40px] shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border border-cobalt/40 bg-surface px-2.5 text-xs font-semibold text-cobalt transition-colors hover:bg-cobalt-tint md:min-h-[32px] ${UI_FOCUS_RING}`}
            >
              <span>{signal.nextAction.label}</span>
              <ArrowRight className="h-3 w-3 shrink-0" />
            </button>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-semibold text-cobalt">
              <span>{signal.nextAction.label}</span>
              <ArrowRight className="h-3 w-3 shrink-0" />
            </span>
          )}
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
      className={`group flex min-h-[44px] cursor-pointer flex-col justify-between gap-2 rounded-lg border bg-surface p-3 transition-[border-color,background-color,opacity] duration-150 ${UI_FOCUS_RING} ${
        leadSignal.severity === 'blocked'
          ? 'border-danger/30 hover:border-danger/60'
          : 'border-line hover:border-line-strong'
      } ${spotlightDimmed ? 'opacity-40 hover:opacity-100' : 'opacity-100'}`}
    >
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-ink">{street}</div>
          <div className="truncate text-xs text-muted">{leadSignal.clientName}</div>
        </div>
        {estimatedValueNZD && estimatedValueNZD > 0 ? (
          <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-ink">
            {formatCompactMoney(estimatedValueNZD)}
          </span>
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-line pt-2 text-xs">
        <span
          className={`truncate font-mono tabular-nums ${
            leadSignal.isOverdue ? 'font-semibold text-danger' : 'text-ink-2'
          }`}
        >
          {leadSignal.stageLabel}
          {areaM2 ? ` · ${areaM2} m²` : ''}
          {leadSignal.isOverdue ? ` · ${leadSignal.daysOverdue}d late` : ` · ${leadSignal.followUpLabel}`}
        </span>
        <span className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap font-semibold text-cobalt">
          <span>{leadSignal.nextAction.label}</span>
          <ArrowRight className="h-3 w-3 shrink-0" />
        </span>
      </div>
    </div>
  );
};
