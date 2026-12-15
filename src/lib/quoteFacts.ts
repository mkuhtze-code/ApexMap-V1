import type { Quote } from '../types/crm';
import { toIsoDay } from '../utils/quoteFollowUp';

/**
 * Staff-only quote facts saved on quotes_meta so the server can build the home
 * dashboard and job costing without reading every line item. Cost stays in
 * quotes_meta and never enters client_quotes.
 */
export interface QuoteMetaFacts {
  quoteId: string;
  baseQuoteNumber?: string;
  clientName?: string;
  siteAddress?: string;
  subtotalExGst?: number;
  costExGst?: number;
  issueDate?: string;
  sentAt?: string;
  decidedAt?: string;
  followUpDays?: number;
  followUpDueDate?: string;
  nextAction?: string;
  lastContactAt?: string;
  clientReplyCount: number;
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function finiteNumber(value: unknown): number | undefined {
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function isoDay(value?: string | null): string | undefined {
  return toIsoDay(value) || undefined;
}

function isoTimestamp(value?: string | null): string | undefined {
  if (!value || typeof value !== 'string') return undefined;
  const clean = value.trim();
  if (!clean) return undefined;
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(clean)
    ? `${clean}T00:00:00.000Z`
    : clean.includes(' ') && !clean.includes('T')
      ? `${clean.replace(' ', 'T')}:00Z`
      : clean;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

function decisionTimestamp(quote: Quote): string | undefined {
  const audit = quote.auditTrail || [];
  if (quote.status === 'accepted') {
    return (
      isoTimestamp(quote.acceptedBy?.timestamp) ||
      isoTimestamp(quote.signedAt) ||
      isoTimestamp(audit.find((entry) => entry.action === 'accepted')?.timestamp)
    );
  }
  if (quote.status === 'declined') {
    return isoTimestamp(audit.find((entry) => entry.action === 'declined')?.timestamp);
  }
  return undefined;
}

function sentTimestamp(quote: Quote): string | undefined {
  const audit = quote.auditTrail || [];
  return (
    isoTimestamp(quote.sentAt) ||
    isoTimestamp(quote.issueDate) ||
    isoTimestamp(audit.find((entry) => entry.action === 'sent')?.timestamp) ||
    undefined
  );
}

/** Snapshot quote facts for quotes_meta. Missing values stay undefined, never guessed. */
export function buildQuoteMetaFacts(
  quote: Quote,
  overrides?: { clientReplyCount?: number; decidedAt?: string | null }
): QuoteMetaFacts {
  const subtotal = finiteNumber(quote.subtotalNZD);
  const cost = finiteNumber(quote.costTotalNZD);
  const baseQuoteNumber =
    cleanText(quote.baseQuoteNumber) ||
    cleanText(quote.quoteNumber).replace(/-v\d+(?:\.\d+)?.*$/i, '');
  const followUpDays = finiteNumber(quote.followUpDays);
  const replyCount =
    typeof overrides?.clientReplyCount === 'number'
      ? Math.max(0, Math.round(overrides.clientReplyCount))
      : quote.clientReplies?.length || 0;
  const decidedAt =
    isoTimestamp(overrides?.decidedAt) || decisionTimestamp(quote);
  return {
    quoteId: quote.id,
    ...(baseQuoteNumber ? { baseQuoteNumber } : {}),
    ...(cleanText(quote.clientName) ? { clientName: cleanText(quote.clientName) } : {}),
    ...(cleanText(quote.siteAddress) ? { siteAddress: cleanText(quote.siteAddress) } : {}),
    ...(subtotal !== undefined ? { subtotalExGst: subtotal } : {}),
    ...(cost !== undefined ? { costExGst: cost } : {}),
    ...(isoDay(quote.issueDate) ? { issueDate: isoDay(quote.issueDate) } : {}),
    ...(sentTimestamp(quote) ? { sentAt: sentTimestamp(quote) } : {}),
    ...(decidedAt ? { decidedAt } : {}),
    ...(followUpDays !== undefined
      ? { followUpDays: Math.max(1, Math.round(followUpDays)) }
      : {}),
    ...(isoDay(quote.followUpDueDate) ? { followUpDueDate: isoDay(quote.followUpDueDate) } : {}),
    ...(cleanText(quote.nextAction) ? { nextAction: cleanText(quote.nextAction) } : {}),
    ...(isoTimestamp(quote.lastContactAt)
      ? { lastContactAt: isoTimestamp(quote.lastContactAt) }
      : {}),
    clientReplyCount: replyCount
  };
}

/** Additive columns written to quotes_meta. Nulls are stored when a fact is unknown. */
export function quoteFactsToRow(facts: QuoteMetaFacts): Record<string, unknown> {
  return {
    quote_id: facts.quoteId,
    base_quote_number: facts.baseQuoteNumber ?? null,
    client_name: facts.clientName ?? null,
    site_address: facts.siteAddress ?? null,
    subtotal_ex_gst: facts.subtotalExGst ?? null,
    cost_ex_gst: facts.costExGst ?? null,
    issue_date: facts.issueDate ?? null,
    sent_at: facts.sentAt ?? null,
    decided_at: facts.decidedAt ?? null,
    follow_up_days: facts.followUpDays ?? null,
    follow_up_due_date: facts.followUpDueDate ?? null,
    next_action: facts.nextAction ?? null,
    last_contact_at: facts.lastContactAt ?? null,
    client_reply_count: facts.clientReplyCount
  };
}
