import React, { useMemo } from 'react';
import type { FlashingProfile } from '../types/crm';
import { buildFlashingDrawingModel } from '../utils/flashingDrawings';

interface Props {
  profile: FlashingProfile;
  /** Compact variant for schedule rows and cards. */
  compact?: boolean;
  className?: string;
}

/**
 * Clean vector profile section drawn from the saved flashing geometry.
 * Light paper, cobalt profile line, millimetre dimensions and a small code
 * and title under the drawing. No images.
 */
export const FlashingDrawingSvg: React.FC<Props> = ({ profile, compact = false, className = '' }) => {
  const model = useMemo(() => buildFlashingDrawingModel(profile), [profile]);
  const tick = 4;
  const strokeWidth = compact ? 1.4 : 1.8;

  return (
    <figure className={`rounded-xl border border-line bg-paper overflow-hidden ${className}`}>
      <div className="w-full bg-[#fbfcfe] p-2 sm:p-3">
        <svg
          viewBox={`0 0 ${model.viewBoxWidth} ${model.viewBoxHeight}`}
          className="block w-full h-auto"
          role="img"
          aria-label={`${model.code} ${model.title} profile section drawing, scale ${model.scaleLabel}`}
          preserveAspectRatio="xMidYMid meet"
        >
          <rect
            x="1"
            y="1"
            width={model.viewBoxWidth - 2}
            height={model.viewBoxHeight - 2}
            rx="8"
            fill="#fbfcfe"
            stroke="#e2e8f0"
            strokeWidth="1"
          />
          {/* Faint paper grid */}
          <defs>
            <pattern
              id={`grid-${model.profileId.replace(/[^a-zA-Z0-9]/g, '')}`}
              width="20"
              height="20"
              patternUnits="userSpaceOnUse"
            >
              <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#eef2f7" strokeWidth="0.7" />
            </pattern>
          </defs>
          <rect
            x="8"
            y="8"
            width={model.viewBoxWidth - 16}
            height={model.viewBoxHeight - 16}
            rx="5"
            fill={`url(#grid-${model.profileId.replace(/[^a-zA-Z0-9]/g, '')})`}
          />

          {/* Profile section */}
          <path
            d={model.outlinePath}
            fill="none"
            stroke="#1d4ed8"
            strokeWidth={compact ? 2.6 : 3.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />

          {/* Vertex dots */}
          {model.points.map((point, index) => (
            <circle
              key={`v-${index}`}
              cx={point.x}
              cy={point.y}
              r={index === 0 || index === model.points.length - 1 ? 3.2 : 2.2}
              fill={index === 0 ? '#0f766e' : '#1d4ed8'}
            />
          ))}

          {/* Dimension lines, ticks and millimetre labels */}
          {model.dimensions.map((dim) => {
            const dx = dim.x2 - dim.x1;
            const dy = dim.y2 - dim.y1;
            const len = Math.hypot(dx, dy) || 1;
            const nx = -dy / len;
            const ny = dx / len;
            return (
              <g key={`dim-${dim.segIndex}`}>
                <line
                  x1={dim.x1}
                  y1={dim.y1}
                  x2={dim.x2}
                  y2={dim.y2}
                  stroke="#64748b"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
                <line
                  x1={dim.x1 - nx * tick}
                  y1={dim.y1 - ny * tick}
                  x2={dim.x1 + nx * tick}
                  y2={dim.y1 + ny * tick}
                  stroke="#64748b"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
                <line
                  x1={dim.x2 - nx * tick}
                  y1={dim.y2 - ny * tick}
                  x2={dim.x2 + nx * tick}
                  y2={dim.y2 + ny * tick}
                  stroke="#64748b"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
                {dim.isShort && (
                  <line
                    x1={(dim.x1 + dim.x2) / 2}
                    y1={(dim.y1 + dim.y2) / 2}
                    x2={dim.labelX}
                    y2={dim.labelY}
                    stroke="#94a3b8"
                    strokeWidth="0.8"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                <text
                  x={dim.labelX}
                  y={dim.labelY}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  transform={`rotate(${dim.labelAngleDeg} ${dim.labelX} ${dim.labelY})`}
                  fontSize={compact ? 11 : 12}
                  fontWeight="700"
                  fill="#0f172a"
                  style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}
                >
                  {dim.text}
                </text>
              </g>
            );
          })}

          {/* Bend angle labels */}
          {model.bends.map((bend) => (
            <text
              key={`bend-${bend.vertexIndex}`}
              x={bend.x}
              y={bend.y}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize={compact ? 10 : 11}
              fontWeight="600"
              fill="#475569"
              style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}
            >
              {bend.text}
            </text>
          ))}

          {/* Section marker and scale */}
          <text
            x="14"
            y={model.viewBoxHeight - 14}
            fontSize="10"
            fontWeight="700"
            fill="#64748b"
            style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}
          >
            SECTION · {model.scaleLabel} · mm
          </text>
        </svg>
      </div>
      <figcaption className="border-t border-line bg-surface px-3 py-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="inline-flex items-center rounded border border-cobalt/25 bg-cobalt/5 px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wide text-cobalt">
              {model.code}
            </span>
            <div className="mt-1 text-xs font-bold leading-snug text-ink">{model.title}</div>
          </div>
          <div className="shrink-0 text-right font-mono text-[10px] leading-relaxed text-muted tabular-nums">
            <div>Scale {model.scaleLabel}</div>
            <div>{model.developedBlankWidthMm ? `Blank ${model.developedBlankWidthMm} mm` : model.girthTier}</div>
          </div>
        </div>
      </figcaption>
    </figure>
  );
};
