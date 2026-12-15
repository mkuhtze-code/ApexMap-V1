import React from 'react';
import { Check } from 'lucide-react';
import { JobFlowStep } from '../utils/jobFlow';

interface Props {
  steps: JobFlowStep[];
  tone?: 'light' | 'dark';
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * The one visible job line: Map -> Price -> Quote -> Order.
 * Display only. Works on light job bars and dark job list cards.
 */
export const JobFlowStrip: React.FC<Props> = ({
  steps,
  tone = 'dark',
  size = 'md',
  className = ''
}) => {
  const dark = tone === 'dark';

  return (
    <ol
      aria-label="Job progress: Map, Price, Quote, Order"
      className={`grid w-full grid-cols-4 gap-1.5 ${className}`}
    >
      {steps.map((step) => {
        const done = step.state === 'done';
        const active = step.state === 'current';

        const barClass = dark
          ? done
            ? 'bg-emerald-400'
            : active
            ? 'bg-sky-400'
            : 'bg-slate-700'
          : done
          ? 'bg-emerald-500'
          : active
          ? 'bg-cobalt'
          : 'bg-line';

        const labelClass = dark
          ? done
            ? 'text-slate-300'
            : active
            ? 'text-white'
            : 'text-slate-500'
          : done
          ? 'text-ink-2'
          : active
          ? 'text-ink'
          : 'text-muted';

        return (
          <li
            key={step.id}
            aria-current={active ? 'step' : undefined}
            className="min-w-0"
          >
            <span aria-hidden="true" className={`block h-1.5 rounded-full ${barClass}`} />
            <span
              className={`mt-1 flex items-center gap-1 leading-none ${
                size === 'sm' ? 'text-[10px]' : 'text-[11px]'
              } font-semibold ${labelClass}`}
            >
              {done && <Check aria-hidden="true" className="h-3 w-3 shrink-0" />}
              <span className="truncate">{step.label}</span>
              {active && <span className="sr-only"> (current step)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
};
