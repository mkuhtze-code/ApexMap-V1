import React, { useMemo, useState } from 'react';
import { JobSignal, OperationPulse } from '../../ops/signals';
import { BENCH_TEXT } from '../../ui/tokens';
import { formatCompactMoney } from './JobEntity';
import { PortfolioMetrics } from './VisionCoreTypes';

interface Props {
  pulse: OperationPulse;
  orderedJobs: JobSignal[];
  metrics: PortfolioMetrics;
  selectedJobId?: string;
  onSelectJob: (signal: JobSignal) => void;
}

function buildSmoothSplinePath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i === 0 ? i : i - 1];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2 < pts.length ? i + 2 : i + 1];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export const PipelineSplineOverviewCard: React.FC<Props> = ({
  pulse,
  orderedJobs,
  metrics,
  selectedJobId,
  onSelectJob
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const chartSeries = useMemo(() => {
    const sorted = orderedJobs
      .slice()
      .sort((a, b) => a.projectNumber.localeCompare(b.projectNumber));
    const maxVal = Math.max(10000, ...sorted.map((s) => s.contractValueNZD || 0));
    const maxArea = Math.max(100, ...sorted.map((s) => s.areaM2 || 0));

    const left = 36;
    const right = 544;
    const top = 16;
    const bottom = 148;
    const spanY = bottom - top;

    const points = sorted.map((sig, idx) => {
      const x =
        sorted.length <= 1
          ? (left + right) / 2
          : left + (idx / (sorted.length - 1)) * (right - left);
      const valY = bottom - ((sig.contractValueNZD || 0) / maxVal) * (spanY - 8);
      const areaY = bottom - ((sig.areaM2 || 0) / maxArea) * (spanY * 0.82);
      return { sig, x, valY, areaY };
    });

    const contractPts = points.map((p) => ({ x: p.x, y: p.valY }));
    const areaPts = points.map((p) => ({ x: p.x, y: p.areaY }));
    const contractLine = buildSmoothSplinePath(contractPts);
    const areaLine = buildSmoothSplinePath(areaPts);
    const contractAreaFill =
      points.length > 0
        ? `${contractLine} L ${points[points.length - 1].x.toFixed(1)} ${bottom} L ${points[0].x.toFixed(1)} ${bottom} Z`
        : '';
    const footprintAreaFill =
      points.length > 0
        ? `${areaLine} L ${points[points.length - 1].x.toFixed(1)} ${bottom} L ${points[0].x.toFixed(1)} ${bottom} Z`
        : '';

    return {
      points,
      maxVal,
      bottom,
      top,
      left,
      right,
      contractLine,
      areaLine,
      contractAreaFill,
      footprintAreaFill
    };
  }, [orderedJobs]);

  const activePoint =
    hoverIdx !== null
      ? chartSeries.points[hoverIdx]
      : chartSeries.points.find((p) => p.sig.jobId === selectedJobId) ||
        chartSeries.points[0];

  const yTicks = [1, 0.75, 0.5, 0.25, 0];

  return (
    <div className="archtech-vision-card rounded-[20px] p-4 flex flex-col justify-between h-full">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-white">Pipeline &amp; Area Overview</h3>
          <div className="mt-0.5 flex items-center gap-2 text-[11px]">
            <span className={`text-emerald-400 font-semibold ${BENCH_TEXT.numeric}`}>
              {pulse.totals.healthy}/{pulse.totals.jobs} verified
            </span>
            <span className="text-slate-400">Contract value ($) &amp; roof area (m²)</span>
          </div>
        </div>

        {activePoint && (
          <div className="archtech-vision-well rounded-xl px-3 py-1.5 text-right shrink-0">
            <div className="text-[11px] font-semibold text-white truncate max-w-[160px]">
              {(activePoint.sig.address || activePoint.sig.title).split(',')[0]}
            </div>
            <div className={`text-[10px] text-cyan-300 ${BENCH_TEXT.numeric}`}>
              {formatCompactMoney(activePoint.sig.contractValueNZD)} · {activePoint.sig.areaM2}m²
            </div>
          </div>
        )}
      </div>

      <div className="relative flex-1 min-h-[168px] mt-2">
        <svg
          viewBox="0 0 564 176"
          className="w-full h-full overflow-visible select-none"
          role="img"
          aria-label="Contract value and roof area overview spline chart"
        >
          <defs>
            <linearGradient id="visionSplineContract" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#0075ff" stopOpacity="0.54" />
              <stop offset="85%" stopColor="#0075ff" stopOpacity="0.02" />
            </linearGradient>
            <linearGradient id="visionSplineFootprint" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#2cd9ff" stopOpacity="0.38" />
              <stop offset="90%" stopColor="#2cd9ff" stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* Horizontal Dashed Grid + Y Ticks */}
          {yTicks.map((ratio, idx) => {
            const y = chartSeries.bottom - ratio * (chartSeries.bottom - chartSeries.top);
            const valLabel = `$${Math.round((chartSeries.maxVal * ratio) / 1000)}k`;
            return (
              <g key={idx}>
                <line
                  x1={chartSeries.left}
                  y1={y}
                  x2={chartSeries.right}
                  y2={y}
                  stroke="rgba(255,255,255,0.06)"
                  strokeDasharray="3 4"
                />
                <text
                  x={chartSeries.left - 8}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-slate-400 text-[9px] font-mono tabular-nums"
                >
                  {valLabel}
                </text>
              </g>
            );
          })}

          {/* Gradient Area Fills */}
          {chartSeries.contractAreaFill && (
            <path d={chartSeries.contractAreaFill} fill="url(#visionSplineContract)" />
          )}
          {chartSeries.footprintAreaFill && (
            <path d={chartSeries.footprintAreaFill} fill="url(#visionSplineFootprint)" />
          )}

          {/* Smooth Bezier Curves */}
          {chartSeries.contractLine && (
            <path
              d={chartSeries.contractLine}
              fill="none"
              stroke="#0075ff"
              strokeWidth={2.6}
              strokeLinecap="round"
            />
          )}
          {chartSeries.areaLine && (
            <path
              d={chartSeries.areaLine}
              fill="none"
              stroke="#2cd9ff"
              strokeWidth={2.2}
              strokeLinecap="round"
            />
          )}

          {/* Crosshair + Interactive Column Points */}
          {activePoint && (
            <line
              x1={activePoint.x}
              y1={chartSeries.top}
              x2={activePoint.x}
              y2={chartSeries.bottom}
              stroke="rgba(56, 189, 248, 0.35)"
              strokeDasharray="2 3"
            />
          )}

          {chartSeries.points.map((pt, idx) => {
            const isActive = activePoint?.sig.jobId === pt.sig.jobId;
            return (
              <g
                key={pt.sig.jobId}
                className="cursor-pointer"
                onMouseEnter={() => setHoverIdx(idx)}
                onMouseLeave={() => setHoverIdx(null)}
                onClick={() => onSelectJob(pt.sig)}
              >
                <rect
                  x={pt.x - 24}
                  y={chartSeries.top}
                  width={48}
                  height={chartSeries.bottom - chartSeries.top + 22}
                  fill="transparent"
                />
                <circle
                  cx={pt.x}
                  cy={pt.valY}
                  r={isActive ? 4.5 : 2.6}
                  fill="#0075ff"
                  stroke="#ffffff"
                  strokeWidth={isActive ? 1.6 : 0.8}
                />
                <circle
                  cx={pt.x}
                  cy={pt.areaY}
                  r={isActive ? 4 : 2.2}
                  fill="#2cd9ff"
                  stroke="#060b28"
                  strokeWidth={1}
                />
                <text
                  x={pt.x}
                  y={chartSeries.bottom + 16}
                  textAnchor="middle"
                  className={`text-[9px] font-mono tabular-nums ${
                    isActive ? 'fill-white font-semibold' : 'fill-slate-400'
                  }`}
                >
                  {pt.sig.projectNumber.replace('AT-', '')}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
