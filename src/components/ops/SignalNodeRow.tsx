import React from 'react';
import { ArrowRight } from 'lucide-react';
import { JobSignalSeverity } from '../../ops/signals';
import { UI_FOCUS_RING } from '../../ui/tokens';

export const SEVERITY_STYLE_MAP: Record<
  JobSignalSeverity,
  { dotClass: string; textClass: string; borderClass: string }
> = {
  blocked: {
    dotClass: 'bg-danger',
    textClass: 'text-danger',
    borderClass: 'border-danger/30'
  },
  attention: {
    dotClass: 'bg-warning',
    textClass: 'text-warning',
    borderClass: 'border-warning/30'
  },
  healthy: {
    dotClass: 'bg-success',
    textClass: 'text-success',
    borderClass: 'border-line'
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
    <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold">
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${style.dotClass}`} />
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
      className={`flex w-full min-h-[56px] cursor-pointer flex-col gap-2 px-3 py-2.5 text-left transition-colors sm:min-h-[48px] sm:px-4 md:flex-row md:items-center md:justify-between md:gap-4 ${UI_FOCUS_RING} ${
        isFocused ? 'bg-cobalt-tint/60 hover:bg-cobalt-tint' : 'hover:bg-raised'
      }`}
    >
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 md:justify-start">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="max-w-full truncate text-sm font-semibold text-ink">{title}</span>
            {code && (
              <span className="shrink-0 font-mono text-xs tabular-nums text-muted">{code}</span>
            )}
            {subtitle && (
              <span className="hidden truncate text-xs text-muted sm:inline">· {subtitle}</span>
            )}
          </div>
          {valueText && (
            <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-ink-2 md:hidden">
              {valueText}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-ink-2">
          <SignalSeverityMark severity={severity} label={severityLabel} />

          {stageLabel && (
            <>
              <span aria-hidden="true" className="text-line-strong">
                ·
              </span>
              <span className="text-ink-2">{stageLabel}</span>
            </>
          )}

          {metaItems.map((item) => {
            const toneClass =
              item.tone === 'danger'
                ? 'font-semibold text-danger'
                : item.tone === 'accent'
                ? 'font-medium text-cobalt'
                : item.tone === 'positive'
                ? 'text-success'
                : item.tone === 'muted'
                ? 'text-muted'
                : 'text-ink-2';

            return (
              <React.Fragment key={item.key}>
                <span
                  aria-hidden="true"
                  className={`${item.hiddenOnMobile ? 'hidden lg:inline ' : ''}text-line-strong`}
                >
                  ·
                </span>
                <span
                  className={`${item.hiddenOnMobile ? 'hidden lg:inline ' : ''}${
                    item.mono ? 'font-mono tabular-nums' : ''
                  } ${toneClass}`}
                >
                  {item.text}
                </span>
              </React.Fragment>
            );
          })}

          {valueText && (
            <>
              <span aria-hidden="true" className="hidden text-line-strong md:inline">
                ·
              </span>
              <span className="hidden font-mono tabular-nums text-muted md:inline">
                {valueText}
              </span>
            </>
          )}
        </div>
      </div>

      {(trailingControls || actionLabel) && (
        <div
          className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 pt-0.5 sm:gap-2 md:justify-end md:pt-0"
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
                className={`inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-line-strong bg-surface px-3 text-xs font-semibold text-cobalt transition-colors hover:border-cobalt/50 hover:bg-raised md:min-h-[32px] ${UI_FOCUS_RING}`}
              >
                <span>{actionLabel}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-cobalt">
                <span>{actionLabel}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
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
      className={`cursor-pointer space-y-1.5 rounded-lg border p-3 transition-colors ${UI_FOCUS_RING} ${
        isSelected
          ? 'border-cobalt bg-cobalt-tint/60'
          : 'border-line bg-surface hover:border-line-strong'
      }`}
    >
      <div className="flex items-center justify-between gap-2 font-mono text-xs tabular-nums text-muted">
        <div className="flex min-w-0 items-center gap-2">
          <SignalSeverityMark severity={severity} label={severityLabel} />
          {code && <span className="truncate">{code}</span>}
        </div>
        {metricRight && <span className="shrink-0">{metricRight}</span>}
      </div>

      <div className="min-w-0">
        <div className="truncate text-sm font-semibold text-ink">{title}</div>
        {subtitle && <div className="truncate text-xs text-muted">{subtitle}</div>}
      </div>

      {metaText && <div className="truncate text-xs text-ink-2">{metaText}</div>}

      <div className="flex items-center justify-between gap-2 border-t border-line pt-2">
        {valueText ? (
          <span className="font-mono text-sm font-semibold tabular-nums text-ink">
            {valueText}
          </span>
        ) : (
          <span aria-hidden="true" />
        )}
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
  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-4 py-6 text-[13px] leading-[18px] text-ink-2">
    <span>{message}</span>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className={`min-h-[44px] cursor-pointer rounded-md border border-line-strong bg-surface px-3 text-xs font-semibold text-cobalt hover:bg-raised sm:min-h-[36px] ${UI_FOCUS_RING}`}
      >
        {actionLabel}
      </button>
    )}
  </div>
);
