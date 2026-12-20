import React, { useMemo, useState } from 'react';
import type { LayoutResult } from '../../types/exactRoofing';
import type { OffcutPlanOffcut, OffcutPlanSheet } from '../../types/offcutPlan';
import { buildOffcutPieceViews } from '../../utils/offcutPlan/offcutPieces';
import { OffcutPieceList } from './OffcutPieceList';

interface Props {
  layout: LayoutResult | null | undefined;
  /** Compact hides the drawing wall on small screens until opened. */
  compact?: boolean;
  className?: string;
}

function SheetDrawing({ sheet }: { sheet: OffcutPlanSheet }) {
  const pad = 8;
  const vbW = sheet.widthMm + pad * 2;
  const vbH = sheet.lengthMm + pad * 2;
  const pct = sheet.orderedAreaMm2 > 0 ? (sheet.usedAreaMm2 / sheet.orderedAreaMm2) * 100 : 0;
  const chainLabels = Array.from(
    new Set(sheet.pieces.map((pc) => pc.chainLabel).filter((v): v is string => Boolean(v)))
  );
  return (
    <figure className="rounded-lg border border-line bg-surface p-2">
      <figcaption className="mb-1 flex items-baseline justify-between gap-2 text-xs">
        <span className="font-mono font-semibold text-ink">Sheet {sheet.sheetNumber}</span>
        <span className="font-mono text-muted">
          {sheet.lengthMm} x {sheet.widthMm} mm · {pct.toFixed(0)}% used
        </span>
      </figcaption>
      {chainLabels.length > 0 ? (
        <p className="mb-1 flex flex-wrap items-center gap-1 text-xs font-medium leading-4 text-ink">
          <span
            aria-hidden="true"
            className="inline-block h-2 w-2 shrink-0 rounded-sm"
            style={{ backgroundColor: '#d97706' }}
          />
          <span>{chainLabels.join(' · ')}</span>
        </p>
      ) : null}
      <svg
        viewBox={`0 0 ${vbW} ${vbH}`}
        className="h-auto w-full max-h-72 rounded border border-line bg-raised"
        role="img"
        aria-label={`Sheet ${sheet.sheetNumber} layout`}
      >
        <rect
          x={pad}
          y={pad}
          width={sheet.widthMm}
          height={sheet.lengthMm}
          fill="#f8fafc"
          stroke="#cbd5e1"
          strokeWidth={2}
          transform={`translate(0 ${sheet.lengthMm + pad * 2}) scale(1 -1)`}
        />
        <g transform={`translate(0 ${sheet.lengthMm + pad * 2}) scale(1 -1)`}>
          {[...sheet.pieces]
            .sort((a, b) => a.bbox.yMm - b.bbox.yMm)
            .map((pc) => {
              const pts = pc.polygonMm.map((p) => `${p.u + pad},${p.v + pad}`).join(' ');
              const isScrap = pc.faceCode === 'SCRAP';
              return (
                <g key={pc.pieceId}>
                  <polygon
                    points={pts}
                    fill={isScrap ? '#cbd5e1' : pc.color}
                    fillOpacity={isScrap ? 0.55 : 0.82}
                    stroke={pc.chainLabel ? '#d97706' : pc.fromOffcut ? '#0f172a' : '#ffffff'}
                    strokeWidth={pc.chainLabel ? 10 : pc.fromOffcut ? 6 : 3}
                    strokeDasharray={pc.fromOffcut ? '18 10' : undefined}
                  />
                  {!isScrap && pc.bbox.heightMm > 150 && (
                    <text
                      x={pad + pc.bbox.xMm + 12}
                      y={pad + pc.bbox.yMm + 58}
                      fontSize={44}
                      fill="#ffffff"
                      fontWeight={700}
                      transform={`translate(0 ${(pad + pc.bbox.yMm + 58) * 2}) scale(1 -1)`}
                    >
                      {pc.faceCode} {pc.lengthMm}
                    </text>
                  )}
                </g>
              );
            })}
        </g>
      </svg>
    </figure>
  );
}

function OffcutRows({ rows }: { rows: OffcutPlanOffcut[] }) {
  if (rows.length === 0) return <p className="text-xs text-muted">None.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs tabular-nums">
        <thead className="text-muted">
          <tr className="border-b border-line">
            <th className="py-1.5 pr-3 font-medium">Sheet</th>
            <th className="py-1.5 pr-3 font-medium">Face</th>
            <th className="py-1.5 pr-3 font-medium">Size</th>
            <th className="py-1.5 pr-3 font-medium">Status</th>
            <th className="py-1.5 font-medium">Reason</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((o) => (
            <tr key={o.id} className="border-b border-line/60 last:border-0">
              <td className="py-1.5 pr-3 font-mono">S{o.sourceSheetNumber}</td>
              <td className="py-1.5 pr-3">{o.faceCode}</td>
              <td className="py-1.5 pr-3 font-mono">
                {Math.round(o.widthMm)} x {Math.round(o.lengthMm)}
              </td>
              <td className="py-1.5 pr-3 capitalize">{o.outcome}</td>
              <td className="py-1.5 text-ink-2">{o.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Shared offcut plan panel. Shows where the plan is, what is kept, reused or
 * scrap, why, the waste and the "X sheets instead of Y" line. When the engine
 * is switched off or skipped, a plain fallback note is shown instead.
 */
export const OffcutPlanPanel: React.FC<Props> = ({ layout, compact = false, className = '' }) => {
  const plan = layout?.offcutPlan;
  const [showAllSheets, setShowAllSheets] = useState(false);
  const [showAllOffcuts, setShowAllOffcuts] = useState(false);
  const [showAllPieces, setShowAllPieces] = useState(false);

  const kept = useMemo(() => (plan?.offcuts || []).filter((o) => o.outcome === 'kept'), [plan]);
  const reused = useMemo(() => (plan?.offcuts || []).filter((o) => o.outcome === 'reused'), [plan]);
  const scrap = useMemo(() => (plan?.offcuts || []).filter((o) => o.outcome === 'scrap'), [plan]);
  const pieceViews = useMemo(() => buildOffcutPieceViews(plan), [plan]);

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

  const sheets = plan.sheets;
  const shownSheets = showAllSheets || !compact ? sheets : sheets.slice(0, 6);
  const allRows = [...kept, ...reused, ...scrap];
  const shownRows = showAllOffcuts ? allRows : allRows.slice(0, 12);
  const savedSheets = plan.sheetsWithoutReuse - plan.sheetsUsed;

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
            {plan.sheetOrderMode === 'practical' ? 'Practical cuts' : 'Optimized cuts'}.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5 text-xs">
          <span className="rounded-full border border-line bg-raised px-2.5 py-1 font-semibold text-ink">
            {plan.sheetsUsed} sheets instead of {plan.sheetsWithoutReuse}
            {savedSheets > 0 ? ` (${savedSheets} fewer)` : ''}
          </span>
          <span className="rounded-full border border-line bg-raised px-2.5 py-1 font-mono text-ink">
            {plan.wastePercent.toFixed(1)}% waste
          </span>
          <span className="rounded-full border border-line bg-raised px-2.5 py-1 font-mono text-ink">
            {plan.reusedPieceCount} offcuts reused
          </span>
          <span className="rounded-full border border-line bg-raised px-2.5 py-1 font-mono text-ink">
            {plan.keptOffcutCount} kept · {plan.scrapCount} scrap
          </span>
        </div>
      </div>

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
                Offcut chain
              </h4>
              <ul className="space-y-1">
                {plan.chainLinks.map((link, i) => {
                  const sheets = Array.from(
                    new Set(link.pieces.map((p) => p.sourceSheetNumber))
                  );
                  return (
                    <li
                      key={`${link.sourceFaceId}-${link.targetFaceId}-${link.sourceHipRole}-${i}`}
                      className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5"
                    >
                      <span className="font-medium text-ink">{link.label}</span>
                      <span className="font-mono text-muted">
                        {link.pieceCount} pcs · sheets{' '}
                        {sheets.slice(0, 6).map((n) => `S${n}`).join(', ')}
                        {sheets.length > 6 ? ` +${sheets.length - 6}` : ''}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      <div data-testid="offcut-pieces-section">
        <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
            Offcut pieces ({pieceViews.length})
          </h3>
          <span className="font-mono text-xs text-ink-2">
            {reused.length} reused · {kept.length} kept spare
          </span>
        </div>
        <p className="mb-2 text-xs text-muted">
          Real pieces from the cut plan. Shape is drawn to scale. Reused pieces show the sheet they
          came from and the face and row where they are used. Spares are kept and not used on this
          roof.
        </p>
        <OffcutPieceList
          pieces={compact && !showAllPieces ? pieceViews.slice(0, 8) : pieceViews}
          compact={compact}
        />
        {pieceViews.length > 8 ? (
          <button
            type="button"
            className="mt-2 text-xs font-medium text-ink underline underline-offset-2"
            onClick={() => setShowAllPieces((v) => !v)}
          >
            {showAllPieces ? 'Show fewer pieces' : `Show all ${pieceViews.length} offcut pieces in roof order`}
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

      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
            Sheet drawings (to scale · coloured by source sheet)
          </h3>
          {compact && sheets.length > 6 ? (
            <button
              type="button"
              className="text-xs font-medium text-ink underline underline-offset-2"
              onClick={() => setShowAllSheets((v) => !v)}
            >
              {showAllSheets ? 'Show fewer sheets' : `Show all ${sheets.length} sheets`}
            </button>
          ) : null}
        </div>
        <p className="mb-2 text-xs text-muted">
          A dashed dark outline marks a piece cut from an offcut. Grey areas are scrap. Each face keeps
          the colour of the sheet it is cut from.
        </p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {shownSheets.map((sh) => (
            <SheetDrawing key={sh.id} sheet={sh} />
          ))}
        </div>
      </div>

      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
          Offcut and scrap list ({allRows.length})
        </h3>
        <OffcutRows rows={shownRows} />
        {allRows.length > 12 ? (
          <button
            type="button"
            className="mt-2 text-xs font-medium text-ink underline underline-offset-2"
            onClick={() => setShowAllOffcuts((v) => !v)}
          >
            {showAllOffcuts ? 'Show fewer' : `Show all ${allRows.length} offcuts and scraps`}
          </button>
        ) : null}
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
