import React, { useMemo } from 'react';
import { History } from 'lucide-react';
import type { Quote, QuoteStatus } from '../../types/crm';
import { formatDate, formatNZD } from '../../utils/formatters';
import { getEffectiveQuoteStatus } from '../../utils/quoteVersioning';
import { formatQuoteVersion } from '../../utils/quoteImmutability';
import { Button, Card, EmptyState, StatusChip } from '../../ui/primitives';

export interface QuoteHistoryListProps {
  quotes: Quote[];
  activeQuoteId: string;
  loading?: boolean;
  error?: string | null;
  onView: (quoteId: string) => void;
  onRestore: (quote: Quote) => void;
}

const STATUS_LABEL: Record<string, string> = {
  draft: 'Draft',
  sent: 'Sent',
  viewed: 'Viewed',
  viewed_by_client: 'Viewed',
  accepted: 'Accepted',
  superseded: 'Superseded',
  expired: 'Expired',
  declined: 'Declined',
  cancelled: 'Cancelled'
};

function statusTone(status: string): 'done' | 'due' | 'info' | 'neutral' | 'blocked' {
  if (status === 'accepted') return 'done';
  if (status === 'draft' || status === 'superseded') return 'neutral';
  if (status === 'sent' || status === 'viewed' || status === 'viewed_by_client') return 'info';
  if (status === 'expired' || status === 'declined' || status === 'cancelled') return 'blocked';
  return 'due';
}

function statusLabel(status: QuoteStatus): string {
  return STATUS_LABEL[String(status)] || 'Draft';
}

function whenLabel(quote: Quote): string {
  const latestAudit = [...(quote.auditTrail || [])].sort((a, b) =>
    String(b.timestamp).localeCompare(String(a.timestamp))
  )[0];
  const date = latestAudit?.timestamp || quote.supersededAt || quote.issueDate || quote.createdAt;
  return date ? formatDate(date) : 'Date not recorded';
}

function changeLabel(quote: Quote): string {
  const latestAudit = [...(quote.auditTrail || [])].sort((a, b) =>
    String(b.timestamp).localeCompare(String(a.timestamp))
  )[0];
  return (
    latestAudit?.details ||
    quote.supersededReason ||
    quote.versionLabel ||
    'Initial version created.'
  );
}

function actorLabel(quote: Quote): string {
  const latestAudit = [...(quote.auditTrail || [])].sort((a, b) =>
    String(b.timestamp).localeCompare(String(a.timestamp))
  )[0];
  return latestAudit?.actor || quote.acceptedBy?.name || 'Archtech team';
}

export const QuoteHistoryList: React.FC<QuoteHistoryListProps> = ({
  quotes,
  activeQuoteId,
  loading = false,
  error = null,
  onView,
  onRestore
}) => {
  const ordered = useMemo(
    () =>
      [...quotes].sort((a, b) => {
        const versionDiff = (b.version || 1) - (a.version || 1);
        if (versionDiff !== 0) return versionDiff;
        return String(b.issueDate || b.createdAt || '').localeCompare(
          String(a.issueDate || a.createdAt || '')
        );
      }),
    [quotes]
  );

  return (
    <Card padded={false} data-testid="quote-version-history">
      <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold leading-5 text-ink">Version history</h2>
          <p className="mt-0.5 text-xs leading-4 text-muted">
            What changed, when and by whom.
          </p>
        </div>
        <History className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
      </div>

      {loading ? (
        <p role="status" className="px-4 py-6 text-[13px] leading-[18px] text-muted">
          Loading versions…
        </p>
      ) : error ? (
        <p role="alert" className="px-4 py-6 text-[13px] leading-[18px] text-danger">
          {error} Check your connection, then try again.
        </p>
      ) : ordered.length === 0 ? (
        <div className="p-4">
          <EmptyState
            title="No versions yet"
            description="Save this quote as a draft to start its version history."
          />
        </div>
      ) : (
        <ol className="divide-y divide-line">
          {ordered.map((quote) => {
            const status = getEffectiveQuoteStatus(quote);
            const isActive = quote.id === activeQuoteId;
            return (
              <li
                key={quote.id}
                data-testid={`quote-version-${quote.id}`}
                className="space-y-2.5 px-4 py-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold leading-5 text-ink">
                      {formatQuoteVersion(quote.version)}
                    </span>
                    <span className="truncate font-mono text-xs tabular-nums text-muted">
                      {quote.quoteNumber}
                    </span>
                    <StatusChip tone={statusTone(String(status))} showDot={false}>
                      {statusLabel(status)}
                    </StatusChip>
                    {isActive ? (
                      <StatusChip tone="info" showDot={false}>
                        Current
                      </StatusChip>
                    ) : null}
                  </div>
                  <span className="font-mono text-sm font-semibold tabular-nums text-ink">
                    {formatNZD(quote.totalNZD)}
                  </span>
                </div>

                <div className="space-y-1 text-[13px] leading-[18px]">
                  <p className="text-ink-2">{changeLabel(quote)}</p>
                  <p className="font-mono text-xs tabular-nums text-muted">
                    {whenLabel(quote)} · By {actorLabel(quote)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onView(quote.id)}
                    disabled={isActive}
                  >
                    {isActive ? 'Viewing' : 'View'}
                  </Button>
                  {!isActive ? (
                    <Button variant="ghost" size="sm" onClick={() => onRestore(quote)}>
                      Restore as draft
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
};

export default QuoteHistoryList;
