import React, { useMemo, useState } from 'react';
import type { LayoutResult } from '../../types/exactRoofing';
import { buildOffcutSections } from '../../utils/offcutPlan/offcutSections';
import { OffcutSectionList } from './OffcutSectionList';

interface Props {
  layout: LayoutResult | null | undefined;
  /** Compact hides extra detail on small screens until opened. */
  compact?: boolean;
  className?: string;
}

/**
 * Shared offcut plan panel. Shows the plan summary, install order and the
 * colour-coded section blocks. Offcuts are never shown as a list of individual
 * pieces or individual sheets: each mother block and each offcut block is one
 * section, coloured by its mother.
 */
export const OffcutPlanPanel: React.FC<Props> = ({ layout, compact = false, className = '' }) => {
  const plan = layout?.offcutPlan;
  const [showAllSections, setShowAllSections] = useState(false);

  const sections = useMemo(
    () => buildOffcutSections(plan, { planes: layout?.effectivePlanes }),
    [plan, layout?.effectivePlanes]
  );
  const motherSections = useMemo(() => sections.filter((s) => s.kind === 'mother'), [sections]);
  const offcutSections = useMemo(() => sections.filter((s) => s.kind !== 'mother'), [sections]);
  const movedSections = useMemo(
    () => offcutSections.filter((s) => s.kind !== 'spare'),
    [offcutSections]
  );
  const spareSections = useMemo(
    () => offcutSections.filter((s) => s.kind === 'spare'),
    [offcutSections]
  );

  if (!layout || !plan) return null;

  if (plan.mode === 'fallback') {
    return (
      <section
        className={`rounded-lg border border-warning/40 bg-warning/5 p-3 text-xs text-ink ${className}`}
        aria-label="Offcut plan fallback"
      >
        <p className="font-semibold text-ink">Today&apos;s sheet layout is active.</p>
        <p className="mt-1 text-ink-2">
          {plan.fallbackReason || 'The shared offcut engine is switched off in Company settings.'}
        </p>
        <p className="mt-1 text-muted">{plan.flashingNotice}</p>
      </section>
    );
  }

  const savedSheets = plan.sheetsWithoutReuse - plan.sheetsUsed;
  const shownSections = compact && !showAllSections ? sections.slice(0, 8) : sections;

  return (
    <section
      className={`space-y-3 rounded-lg border border-line bg-surface p-3 md:p-4 ${className}`}
      aria-label="Shared offcut plan"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-2">
        <div>
          <h2 className="text-sm font-semibold leading-5 text-ink">Shared offcut plan</h2>
          <p className="text-xs text-muted">
            Roof faces, wall faces and flat stock share one offcut pool. Mode:{' '}
            {plan.sheetOrderMode === 'practical' ? 'Practical cuts' : 'Optimized cuts'}. Priority:{' '}
            {plan.priority === 'site_first' ? 'Site first' : 'Offcuts first'}.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5 text-xs">
          <span className="rounded-full border border-line bg-raised px-2.5 py-1 font-semibold text-ink">
            {plan.sheetsUsed} sheets instead of {plan.sheetsWithoutReuse}
            {savedSheets > 0 ? ` (${savedSheets} fewer)` : ''}
          </span>
          <span className="rounded-full border border-line bg-raised px-2.5 py-1 font-mono text-ink">
            {plan.wastePercent.toFixed(1)}% true waste
          </span>
          <span className="rounded-full border border-line bg-raised px-2.5 py-1 font-mono text-ink">
            {plan.reusedPieceCount} offcuts reused
          </span>
          <span className="rounded-full border border-line bg-raised px-2.5 py-1 font-mono text-ink">
            {plan.keptSpareCount ?? plan.keptOffcutCount} spares kept
            {plan.keptSpareLm != null ? ` (${plan.keptSpareLm.toFixed(1)} lm)` : ''} · {plan.scrapCount} scrap
          </span>
        </div>
      </div>

      {plan.keptForNextFaceCount != null || plan.keptForSameDayCount != null ? (
        <p className="text-xs text-muted" data-testid="offcut-keep-summary">
          Keep decisions: {plan.keptForNextFaceCount ?? 0} for next face ·{' '}
          {plan.keptForSameDayCount ?? 0} for same-day reuse ·{' '}
          {plan.keptSpareCount ?? plan.keptOffcutCount} held as spares.
        </p>
      ) : null}

      {plan.layRuleReason ? (
        <div
          className="rounded-md border border-line bg-raised p-2.5 text-xs text-ink-2"
          data-testid="offcut-lay-rule-note"
        >
          <p>
            <span className="font-semibold text-ink">Profile lay rule: </span>
            {plan.layRuleReason}
          </p>
          {(plan.layWarnings || []).map((warning, i) => (
            <p key={i} className="mt-1 font-semibold text-danger">
              {warning}
            </p>
          ))}
        </div>
      ) : null}

      {plan.overrideReason || plan.startReason ? (
        <div
          className="rounded-md border border-line bg-raised p-2.5 text-xs text-ink-2"
          data-testid="offcut-priority-note"
        >
          {plan.overrideReason ? (
            <p>
              <span className="font-semibold text-ink">Site override: </span>
              {plan.overrideReason}
            </p>
          ) : null}
          {plan.startReason && plan.startReason !== plan.overrideReason ? (
            <p>
              <span className="font-semibold text-ink">Start face reason: </span>
              {plan.startReason}
            </p>
          ) : null}
        </div>
      ) : null}

      {plan.installSequence && plan.installSequence.length > 0 ? (
        <div
          className="rounded-md border border-line bg-raised p-2.5 text-xs"
          data-testid="offcut-install-sequence"
        >
          <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
            Install sequence
          </h3>
          <ol className="space-y-1">
            {plan.installSequence.map((step) => (
              <li key={step.faceId} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="font-mono text-muted">{step.sequence}.</span>
                <span className="inline-flex items-center gap-1">
                  <span
                    aria-hidden="true"
                    className="inline-block h-2.5 w-2.5 rounded-sm"
                    style={{ backgroundColor: step.color }}
                  />
                  <span className="font-semibold text-ink">{step.faceCode}</span>
                  <span className="font-mono text-ink-2">
                    {step.layDirection === 'LTR' ? 'L→R' : 'R→L'}
                  </span>
                </span>
                <span className="text-ink-2">{step.note}</span>
              </li>
            ))}
          </ol>
          {plan.chainLinks && plan.chainLinks.length > 0 ? (
            <div className="mt-2 border-t border-line pt-2">
              <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">
                Hip offcut sections
              </h4>
              <ul className="space-y-1">
                {plan.chainLinks.map((link, i) => (
                  <li
                    key={`${link.sourceFaceId}-${link.targetFaceId}-${link.sourceHipRole}-${i}`}
                    className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5"
                  >
                    <span className="font-medium text-ink">{link.label}</span>
                    <span className="font-mono text-muted">
                      {link.pieceCount} {link.pieceCount === 1 ? 'piece' : 'pieces'} · one block
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      <div data-testid="offcut-sections-section">
        <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
            Offcut sections ({sections.length})
          </h3>
          <span className="font-mono text-xs text-ink-2">
            {motherSections.length} mother · {movedSections.length} moved · {spareSections.length} spare
          </span>
        </div>
        <p className="mb-2 text-xs text-muted">
          One block per section, in roof order. Each block uses its mother colour. The mother block
          and the offcut blocks cut from it share one colour; the next face&apos;s new sheets get the
          next colour. Sizes show the piece count and the longest piece; spares show each length ×
          width.
        </p>
        <OffcutSectionList sections={shownSections} compact={compact} />
        {sections.length > 8 ? (
          <button
            type="button"
            className="mt-2 text-xs font-medium text-ink underline underline-offset-2"
            onClick={() => setShowAllSections((v) => !v)}
          >
            {showAllSections
              ? 'Show fewer sections'
              : `Show all ${sections.length} sections in roof order`}
          </button>
        ) : null}
      </div>

      <div className="rounded-md border border-line bg-raised p-2.5 text-xs text-ink-2">
        <span className="font-semibold text-ink">Flashings: </span>
        {plan.flashingNotice}
      </div>

      <div className="rounded-md border border-line bg-raised p-2.5 text-xs">
        <span className="font-semibold text-ink">Area check: </span>
        <span className="font-mono text-ink-2">
          ordered {(plan.balance.orderedAreaMm2 / 1_000_000).toFixed(2)} m² = used{' '}
          {(plan.balance.usedAreaMm2 / 1_000_000).toFixed(2)} + kept{' '}
          {(plan.balance.keptAreaMm2 / 1_000_000).toFixed(2)} + scrap{' '}
          {(plan.balance.scrapAreaMm2 / 1_000_000).toFixed(2)} + kerf{' '}
          {(plan.balance.kerfAreaMm2 / 1_000_000).toFixed(2)}
        </span>
        <span className={`ml-2 font-semibold ${plan.balance.ok ? 'text-success' : 'text-danger'}`}>
          {plan.balance.ok ? 'Balanced' : 'Check required'}
        </span>
      </div>

      {plan.limits.length > 0 ? (
        <details className="text-xs text-muted">
          <summary className="cursor-pointer font-medium text-ink-2">What the plan does not model</summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {plan.limits.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
};
