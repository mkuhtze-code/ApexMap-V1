import React from 'react';
import { BookOpen, ArrowRight } from 'lucide-react';
import type { PriceBookGateResult } from '../utils/priceBookGate';
import { openBackOffice } from '../utils/priceBookGate';
import { Button, Card, StatusChip } from '../ui/primitives';

interface Props {
  result: PriceBookGateResult;
  /** Short line that says which action is stopped. */
  action?: string;
  onOpenBackOffice?: () => void;
  compact?: boolean;
}

/**
 * One calm stop card for every screen. Light paper style, readable on a phone,
 * with a plain button to the back office. No red walls and no dead ends.
 */
export const PriceBookStop: React.FC<Props> = ({
  result,
  action,
  onOpenBackOffice,
  compact = false
}) => {
  const goToBackOffice = () => {
    if (onOpenBackOffice) onOpenBackOffice();
    else openBackOffice();
  };

  return (
    <Card
      data-testid="price-book-stop"
      className={`border-warning/35 bg-paper ${compact ? 'p-0' : ''}`}
    >
      <div className={`${compact ? 'p-3 sm:p-4' : 'p-4 sm:p-6'} space-y-3`}>
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip tone="due">Price book stopped</StatusChip>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-muted">
            <BookOpen className="h-3.5 w-3.5" />
            {result.revision.label}
          </span>
        </div>
        <div className="space-y-1.5">
          <h2 className="text-base sm:text-lg font-semibold leading-snug text-ink">
            {result.title}
          </h2>
          {action && <p className="text-[12px] font-semibold text-ink-2">{action}</p>}
          <p className="text-[13px] leading-relaxed text-ink-2">{result.message}</p>
        </div>

        {result.products.length > 0 && (
          <div className="rounded-lg border border-line bg-surface px-3 py-2.5">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
              Products with no price ({result.products.length})
            </div>
            <ul className="space-y-1">
              {result.products.map((product) => (
                <li key={product} className="flex items-start gap-2 text-[12px] leading-snug text-ink">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />
                  <span className="min-w-0 break-words">{product}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <p className="text-[12px] leading-relaxed text-ink-2">{result.fix}</p>

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <Button type="button" onClick={goToBackOffice} className="min-h-[44px] sm:min-h-0">
            <span>Open back office</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
          <span className="text-[11px] text-muted">
            The owner updates prices in the back office. Every screen reads those rows.
          </span>
        </div>
      </div>
    </Card>
  );
};
