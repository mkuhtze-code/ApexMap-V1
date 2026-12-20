import React from 'react';
import type { OffcutPlanPointMm } from '../../types/offcutPlan';
import type { OffcutPieceView } from '../../utils/offcutPlan/offcutPieces';

function roundedRectPolygon(lengthMm: number, widthMm: number): OffcutPlanPointMm[] {
  const l = Math.max(1, lengthMm);
  const w = Math.max(1, widthMm);
  return [
    { u: 0, v: 0 },
    { u: w, v: 0 },
    { u: w, v: l },
    { u: 0, v: l }
  ];
}

/** Small true-shape drawing, scaled to the real cut length. */
export const OffcutPieceShape: React.FC<{ piece: OffcutPieceView }> = ({ piece }) => {
  const poly =
    piece.polygonMm && piece.polygonMm.length >= 3
      ? piece.polygonMm
      : roundedRectPolygon(piece.lengthMm, piece.widthMm);
  const us = poly.map((p) => p.u);
  const vs = poly.map((p) => p.v);
  const minU = Math.min(...us);
  const maxU = Math.max(...us);
  const minV = Math.min(...vs);
  const maxV = Math.max(...vs);
  const lengthSpan = Math.max(1, maxV - minV);
  const widthSpan = Math.max(1, maxU - minU);
  const points = poly
    .map((p) => `${(p.v - minV).toFixed(1)},${(p.u - minU).toFixed(1)}`)
    .join(' ');
  return (
    <svg
      viewBox={`0 0 ${lengthSpan} ${widthSpan}`}
      preserveAspectRatio="xMidYMid meet"
      className="h-7 w-full"
      role="img"
      aria-label={`${Math.round(piece.lengthMm)} by ${Math.round(piece.widthMm)} mm piece shape`}
    >
      <polygon
        points={points}
        fill={piece.sourceSheetColor}
        fillOpacity={piece.reused ? 0.28 : 0.18}
        stroke={piece.reused ? '#b45309' : '#64748b'}
        strokeWidth={1.4}
        strokeDasharray={piece.reused ? undefined : '3 2'}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
};

export const OffcutPieceCard: React.FC<{ piece: OffcutPieceView; compact?: boolean }> = ({
  piece,
  compact = false
}) => {
  const badge = piece.reused ? (
    <span className="rounded border border-warning/40 bg-warning-tint px-1.5 py-0.5 text-[11px] font-semibold leading-4 text-warning">
      REUSED
    </span>
  ) : (
    <span className="rounded border border-line bg-raised px-1.5 py-0.5 text-[11px] font-semibold leading-4 text-ink-2">
      KEPT SPARE
    </span>
  );
  return (
    <article
      data-testid="offcut-piece-card"
      data-offcut-id={piece.id}
      className={`flex min-w-0 items-center gap-2.5 rounded-md border bg-surface p-2 ${
        piece.reused ? 'border-warning/50' : 'border-line'
      }`}
      aria-label={`${piece.label}. ${piece.detail}.`}
    >
      <div
        className={`shrink-0 rounded bg-raised p-1 ${compact ? 'w-20 sm:w-24' : 'w-24 sm:w-28'}`}
        style={{ borderLeft: `3px solid ${piece.sourceSheetColor}` }}
      >
        <OffcutPieceShape piece={piece} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span className="font-mono text-sm font-semibold leading-5 tabular-nums text-ink">
            {Math.round(piece.lengthMm)} x {Math.round(piece.widthMm)} mm
          </span>
          {badge}
        </div>
        <div className="text-xs font-medium leading-4 text-ink-2">{piece.label}</div>
        <div className="text-xs leading-4 text-muted">
          {piece.detail}
          {piece.chainLabel ? ` · ${piece.chainLabel}` : ''}
        </div>
      </div>
    </article>
  );
};

/** List of real offcut pieces from the engine, in the order given. */
export const OffcutPieceList: React.FC<{
  pieces: OffcutPieceView[];
  compact?: boolean;
  className?: string;
  emptyText?: string;
}> = ({ pieces, compact = false, className = '', emptyText = 'No offcut pieces.' }) => {
  if (pieces.length === 0) {
    return <p className={`text-xs text-muted ${className}`}>{emptyText}</p>;
  }
  return (
    <div
      data-testid="offcut-piece-list"
      className={`grid grid-cols-1 gap-1.5 ${compact ? '' : 'sm:grid-cols-2'} ${className}`}
    >
      {pieces.map((piece) => (
        <OffcutPieceCard key={piece.id} piece={piece} compact={compact} />
      ))}
    </div>
  );
};
