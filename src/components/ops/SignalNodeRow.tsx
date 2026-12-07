import React from 'react';
import { ArrowRight } from 'lucide-react';
import { JobSignalSeverity } from '../../ops/signals';
import {
  BENCH_BORDERS,
  BENCH_FOCUS_RING,
  BENCH_SURFACES,
  BENCH_TEXT
} from '../../ui/tokens';

export const SEVERITY_STYLE_MAP: Record<
  JobSignalSeverity,
  { dotClass: string; textClass: string; borderClass: string }
> = {
  blocked: {
    dotClass: 'bg-rose-500',
    textClass: 'text-rose-300',
    borderClass: 'border-rose-500/45'
  },
  attention: {
    dotClass: 'bg-amber-400',
    textClass: 'text-amber-300',
    borderClass: 'border-amber-500/40'
  },
  healthy: {
    dotClass: 'bg-emerald-400',
    textClass: 'text-emerald-300',
    borderClass: BENCH_BORDERS.hairline
  }
};

export interface SignalMetaItem {
  key: string;
  text: string;
  tone?: 'default' | 'muted' | 'danger' | 'accent' | 'positive';
  mono?: boolean;
  hiddenOnMobile?: boolean;
}

export const SignalSeverityMark: React.FC<{
  severity: JobSignalSeverity;
  label: string;
}> = ({ severity, label }) => {
  const style = SEVERITY_STYLE_MAP[severity];
  return (
    <span className="inline-flex items-center gap-1.5 font-semibold shrink-0">
      <span
        aria-hidden="true"
        className={`w-1.5 h-1.5 rounded-[2px] ${style.dotClass}`}
      />
      <span className={style.textClass}>{label}</span>
    </span>
  );
};

interface SignalNodeRowProps {
  title: string;
  code?: string;
  subtitle?: string;
  severity: JobSignalSeverity;
  severityLabel: string;
  stageLabel?: string;
  metaItems?: SignalMetaItem[];
  valueText?: string;
  isFocused?: boolean;
  onSelect: () => void;
  trailingControls?: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
}

export const SignalNodeRow: React.FC<SignalNodeRowProps> = ({
  title,
  code,
  subtitle,
  severity,
  severityLabel,
  stageLabel,
  metaItems = [],
  valueText,
  isFocused = false,
  onSelect,
  trailingControls,
  actionLabel,
  onAction
}) => {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect();
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={handleKeyDown}
      className={`w-full min-h-[56px] sm:min-h-[48px] px-3 sm:px-4 py-2.5 text-left flex flex-col md:flex-row md:items-center md:justify-between gap-2 md:gap-4 transition-colors cursor-pointer ${BENCH_FOCUS_RING} ${
        isFocused
          ? 'bg-sky-950/35 hover:bg-sky-950/50'
          : 'hover:bg-slate-800/65'
      }`}
    >
      {/* Primary Identity + Unboxed Telemetry */}
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-baseline justify-between md:justify-start gap-x-2 gap-y-0.5 min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
            <span className="text-[13px] sm:text-sm font-semibold text-white truncate max-w-full">
              {title}
            </span>
            {code && (
              <span className={`text-xs ${BENCH_TEXT.numeric} ${BENCH_TEXT.muted} shrink-0`}>
                {code}
              </span>
            )}
            {subtitle && (
              <span className={`hidden sm:inline text-xs ${BENCH_TEXT.muted} truncate`}>
                · {subtitle}
              </span>
            )}
          </div>
          {valueText && (
            <span className={`md:hidden text-xs font-semibold text-slate-200 ${BENCH_TEXT.numeric} shrink-0`}>
              {valueText}
            </span>
          )}
        </div>

        <div className={`flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs ${BENCH_TEXT.secondary}`}>
          <SignalSeverityMark severity={severity} label={severityLabel} />

          {stageLabel && (
            <>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className="text-slate-200">{stageLabel}</span>
            </>
          )}

          {metaItems.map((item) => {
            const toneClass =
              item.tone === 'danger'
                ? 'text-rose-300 font-semibold'
                : item.tone === 'accent'
                ? 'text-sky-300 font-medium'
                : item.tone === 'positive'
                ? 'text-emerald-300'
                : item.tone === 'muted'
                ? BENCH_TEXT.muted
                : BENCH_TEXT.secondary;

            return (
              <React.Fragment key={item.key}>
                <span
                  aria-hidden="true"
                  className={`${item.hiddenOnMobile ? 'hidden lg:inline ' : ''}text-slate-600`}
                >
                  ·
                </span>
                <span
                  className={`${item.hiddenOnMobile ? 'hidden lg:inline ' : ''}${
                    item.mono ? BENCH_TEXT.numeric : ''
                  } ${toneClass}`}
                >
                  {item.text}
                </span>
              </React.Fragment>
            );
          })}

          {valueText && (
            <>
              <span aria-hidden="true" className="hidden md:inline text-slate-600">·</span>
              <span className={`hidden md:inline ${BENCH_TEXT.numeric} ${BENCH_TEXT.muted}`}>
                {valueText}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Trailing Controls + Single-Line Next Action */}
      {(trailingControls || actionLabel) && (
        <div
          className="flex flex-wrap items-center justify-between md:justify-end gap-1.5 sm:gap-2 shrink-0 pt-0.5 md:pt-0"
          onClick={(e) => {
            if (e.target !== e.currentTarget) {
              // Individual controls stop propagation explicitly as needed
            }
          }}
        >
          {trailingControls}

          {actionLabel &&
            (onAction ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onAction();
                }}
                className={`min-h-[44px] md:min-h-[30px] px-2.5 rounded-lg ${BENCH_SURFACES.elevated} hover:bg-sky-600/20 border ${BENCH_BORDERS.hairline} hover:border-sky-500/50 text-xs font-semibold text-sky-300 hover:text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${BENCH_FOCUS_RING}`}
              >
                <span>{actionLabel}</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            ) : (
              <span className="text-xs font-semibold text-sky-300 inline-flex items-center gap-1.5 whitespace-nowrap">
                <span>{actionLabel}</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </span>
            ))}
        </div>
      )}
    </div>
  );
};

interface SignalNodeCardProps {
  title: string;
  code?: string;
  subtitle?: string;
  metricRight?: string;
  severity: JobSignalSeverity;
  severityLabel: string;
  metaText?: string;
  valueText?: string;
  isSelected?: boolean;
  onSelect: () => void;
  footerControls?: React.ReactNode;
}

export const SignalNodeCard: React.FC<SignalNodeCardProps> = ({
  title,
  code,
  subtitle,
  metricRight,
  severity,
  severityLabel,
  metaText,
  valueText,
  isSelected = false,
  onSelect,
  footerControls
}) => {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect();
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={handleKeyDown}
      className={`rounded-xl p-2.5 border transition-colors cursor-pointer space-y-1.5 ${BENCH_FOCUS_RING} ${
        isSelected
          ? `bg-sky-950/35 ${BENCH_BORDERS.active}`
          : `${BENCH_SURFACES.elevated} ${BENCH_BORDERS.hairline} hover:border-slate-600`
      }`}
    >
      <div className={`flex items-center justify-between gap-2 text-[11px] ${BENCH_TEXT.numeric} ${BENCH_TEXT.muted}`}>
        <div className="flex items-center gap-2 min-w-0">
          <SignalSeverityMark severity={severity} label={severityLabel} />
          {code && <span className="truncate">{code}</span>}
        </div>
        {metricRight && <span className="shrink-0">{metricRight}</span>}
      </div>

      <div className="min-w-0">
        <div className="text-xs font-semibold text-white truncate">{title}</div>
        {subtitle && (
          <div className={`text-[11px] ${BENCH_TEXT.muted} truncate`}>{subtitle}</div>
        )}
      </div>

      {metaText && (
        <div className={`text-[11px] ${BENCH_TEXT.secondary} truncate`}>
          {metaText}
        </div>
      )}

      <div className={`pt-1.5 border-t ${BENCH_BORDERS.subtle} flex items-center justify-between gap-2`}>
        <span className={`text-xs font-semibold text-slate-100 ${BENCH_TEXT.numeric}`}>
          {valueText || '—'}
        </span>
        <div className="flex items-center gap-1">{footerControls}</div>
      </div>
    </div>
  );
};

export const LensEmptyState: React.FC<{
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ message, actionLabel, onAction }) => (
  <div className={`${BENCH_SURFACES.surface} border ${BENCH_BORDERS.hairline} rounded-xl px-4 py-6 flex flex-wrap items-center justify-between gap-2 text-xs ${BENCH_TEXT.secondary}`}>
    <span>{message}</span>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className={`min-h-[44px] sm:min-h-[30px] px-3 rounded-lg ${BENCH_SURFACES.elevated} hover:bg-slate-800 border ${BENCH_BORDERS.hairline} text-sky-300 font-semibold cursor-pointer ${BENCH_FOCUS_RING}`}
      >
        {actionLabel}
      </button>
    )}
  </div>
);
