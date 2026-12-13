import React from 'react';
import { ChevronLeft, PanelLeftClose } from 'lucide-react';
import { JobSignal, OperationPulse } from '../../ops/signals';
import { sortJobEntitiesDeterministically } from '../../ops/fieldModel';
import {
  BENCH_BORDERS,
  BENCH_FOCUS_RING,
  BENCH_SURFACES,
  BENCH_TEXT
} from '../../ui/tokens';
import { SignalSeverityMark } from './SignalNodeRow';

interface Props {
  pulse: OperationPulse;
  focusedJobId: string;
  onFocusJob: (signal: JobSignal) => void;
  onCollapseToField: () => void;
  onHideRail?: () => void;
}

/**
 * Receded spatial field rail kept visible during Focus Mode (Level 1) on wide viewports
 * so focusing a job feels like zooming inside the Ops Field rather than routing to another app.
 */
export const FieldContextRail: React.FC<Props> = ({
  pulse,
  focusedJobId,
  onFocusJob,
  onCollapseToField,
  onHideRail
}) => {
  const orderedSignals = React.useMemo(
    () => sortJobEntitiesDeterministically(pulse.signals),
    [pulse.signals]
  );

  return (
    <aside
      aria-label="Ops Field Context"
      className="hidden xl:flex flex-col w-[228px] shrink-0 h-full bg-[#04070d] border-r border-[color:var(--bench-border-subtle)] text-slate-300 select-none overflow-hidden"
    >
      <div
        className={`h-11 px-2.5 ${BENCH_SURFACES.chrome} border-b ${BENCH_BORDERS.hairline} flex items-center justify-between gap-1.5 shrink-0`}
      >
        <button
          type="button"
          onClick={onCollapseToField}
          className={`h-7 px-2 rounded-md ${BENCH_SURFACES.surface} hover:bg-slate-800 border ${BENCH_BORDERS.hairline} text-xs font-semibold text-sky-300 hover:text-white inline-flex items-center gap-1 cursor-pointer transition-colors ${BENCH_FOCUS_RING}`}
          title="Collapse back to Ops Field"
        >
          <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
          <span>Ops Field</span>
        </button>

        <div className="flex items-center gap-1.5">
          <span className={`text-[11px] ${BENCH_TEXT.numeric} ${BENCH_TEXT.muted}`}>
            {pulse.totals.blocked > 0 ? `${pulse.totals.blocked} blk` : `${pulse.totals.jobs} jobs`}
          </span>
          {onHideRail && (
            <button
              type="button"
              onClick={onHideRail}
              title="Collapse context rail"
              aria-label="Collapse field context rail"
              className={`w-7 h-7 rounded-md hover:bg-slate-800 ${BENCH_TEXT.muted} hover:text-white inline-flex items-center justify-center cursor-pointer ${BENCH_FOCUS_RING}`}
            >
              <PanelLeftClose className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1.5 opacity-75 hover:opacity-100 transition-opacity duration-200">
        {orderedSignals.map((sig) => {
          const isFocused = sig.jobId === focusedJobId;
          const totalConflicts = sig.geometryConflictCount + sig.flashingConflictCount;
          return (
            <button
              key={`ctx-${sig.jobId}`}
              type="button"
              onClick={() => onFocusJob(sig)}
              aria-current={isFocused ? 'true' : undefined}
              className={`w-full text-left rounded-lg border px-2.5 py-2 space-y-1 transition-colors cursor-pointer ${BENCH_FOCUS_RING} ${
                isFocused
                  ? `bg-sky-950/55 ${BENCH_BORDERS.active} text-white opacity-100`
                  : sig.severity === 'blocked'
                  ? 'bg-[#101423] border-rose-500/35 hover:border-rose-400/60 hover:bg-slate-800/75'
                  : `${BENCH_SURFACES.surface} ${BENCH_BORDERS.subtle} hover:border-slate-600 hover:bg-slate-800/70`
              }`}
            >
              <div className="flex items-center justify-between gap-1.5 text-[10px]">
                <SignalSeverityMark severity={sig.severity} label={sig.severityLabel} />
                <span className={`${BENCH_TEXT.numeric} ${BENCH_TEXT.muted} truncate`}>
                  {sig.projectNumber}
                </span>
              </div>

              <div className="text-xs font-semibold text-white truncate">
                {sig.address || sig.title}
              </div>

              <div className={`flex items-center justify-between gap-1 text-[10px] ${BENCH_TEXT.muted}`}>
                <span className="truncate">
                  {totalConflicts > 0
                    ? `${totalConflicts} conflict${totalConflicts === 1 ? '' : 's'}`
                    : sig.timeSummaryLabel || sig.stageLabel}
                </span>
                {sig.deliveryLabel && (
                  <span className="truncate shrink-0 max-w-[82px] text-slate-400">
                    {sig.deliveryLabel}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </aside>
  );
};
