import React from 'react';
import type { OffcutPlanSection } from '../../types/offcutPlan';
import {
  offcutSectionBlockPoints,
  offcutSectionDetailText,
  offcutSectionSizeText
} from '../../utils/offcutPlan/offcutSections';

/** Block preview filled with the mother colour. Shape is the real row-range block. */
export const OffcutSectionShape: React.FC<{
  section: OffcutPlanSection;
  className?: string;
}> = ({ section, className = 'h-14 w-full' }) => {
  const pts = offcutSectionBlockPoints(section);
  const us = pts.map((p) => p.u);
  const vs = pts.map((p) => p.v);
  const minU = Math.min(...us);
  const maxU = Math.max(...us);
  const minV = Math.min(...vs);
  const maxV = Math.max(...vs);
  const spanU = Math.max(1, maxU - minU);
  const spanV = Math.max(1, maxV - minV);
  const points = pts.map((p) => `${(p.u - minU).toFixed(1)},${(p.v - minV).toFixed(1)}`).join(' ');
  const isSpare = section.kind === 'spare';
  const isMother = section.kind === 'mother';
  return (
    <svg
      viewBox={`0 0 ${spanU} ${spanV}`}
      preserveAspectRatio="xMidYMid meet"
      className={className}
      role="img"
      aria-label={`${section.label} colour block`}
    >
      <polygon
        points={points}
        fill={section.motherColor}
        fillOpacity={isSpare ? 0.22 : 0.9}
        stroke={isSpare ? '#64748b' : isMother ? '#0f172a' : section.motherColor}
        strokeWidth={isSpare ? 1.2 : 1.5}
        strokeDasharray={isSpare ? '3 2' : undefined}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
};

export const OffcutSectionCard: React.FC<{
  section: OffcutPlanSection;
  compact?: boolean;
}> = ({ section, compact = false }) => {
  const badge =
    section.kind === 'mother' ? (
      <span className="rounded border border-line bg-raised px-1.5 py-0.5 text-[11px] font-semibold leading-4 text-ink-2">
        MOTHER
      </span>
    ) : section.kind === 'spare' ? (
      <span className="rounded border border-line bg-raised px-1.5 py-0.5 text-[11px] font-semibold leading-4 text-ink-2">
        KEPT SPARE
      </span>
    ) : (
      <>
        <span className="rounded border border-warning/40 bg-warning-tint px-1.5 py-0.5 text-[11px] font-semibold leading-4 text-warning">
          REUSED
        </span>
        {section.keepDecision === 'next_face' ? (
          <span className="rounded border border-line bg-raised px-1.5 py-0.5 text-[11px] font-semibold leading-4 text-ink-2">
            NEXT FACE
          </span>
        ) : section.keepDecision === 'same_day' ? (
          <span className="rounded border border-line bg-raised px-1.5 py-0.5 text-[11px] font-semibold leading-4 text-ink-2">
            SAME DAY
          </span>
        ) : null}
      </>
    );
  const sizeText = offcutSectionSizeText(section);
  const detail = offcutSectionDetailText(section);
  return (
    <article
      data-testid="offcut-section-card"
      data-section-id={section.id}
      data-section-kind={section.kind}
      data-mother-color={section.motherColor}
      className={`flex min-w-0 items-center gap-2.5 rounded-lg border border-line border-l-4 bg-surface p-2.5 ${
        section.kind === 'spare' ? 'opacity-80' : ''
      }`}
      style={{ borderLeftColor: section.motherColor }}
      aria-label={`${section.label}. ${sizeText}. ${detail}. Mother colour ${section.motherCode} ${section.motherColor}.`}
    >
      <div
        className={`shrink-0 rounded-md border border-ink/10 bg-raised p-1.5 ${
          compact ? 'w-24 sm:w-28' : 'w-28 sm:w-32'
        }`}
        style={{ backgroundColor: `${section.motherColor}18` }}
      >
        <OffcutSectionShape section={section} className="h-14 w-full sm:h-16" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span className="text-sm font-semibold leading-5 text-ink">{section.label}</span>
          {badge}
        </div>
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span
            aria-hidden="true"
            className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm border border-ink/20"
            style={{ backgroundColor: section.motherColor }}
          />
          <span className="font-mono text-xs font-semibold leading-4 tabular-nums text-ink-2">
            {sizeText}
          </span>
        </div>
        <div className="text-xs leading-4 text-muted">
          {detail} · {section.motherCode} colour
        </div>
      </div>
    </article>
  );
};

/** Sections (blocks) from the engine, in the order given. One card per block. */
export const OffcutSectionList: React.FC<{
  sections: OffcutPlanSection[];
  compact?: boolean;
  className?: string;
  emptyText?: string;
}> = ({ sections, compact = false, className = '', emptyText = 'No offcut sections.' }) => {
  if (sections.length === 0) {
    return <p className={`text-xs text-muted ${className}`}>{emptyText}</p>;
  }
  return (
    <div
      data-testid="offcut-section-list"
      className={`grid grid-cols-1 gap-1.5 ${compact ? '' : 'md:grid-cols-2'} ${className}`}
    >
      {sections.map((section) => (
        <OffcutSectionCard key={section.id} section={section} compact={compact} />
      ))}
    </div>
  );
};
