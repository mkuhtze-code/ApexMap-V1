import type { Quote } from '../types/crm';

/**
 * Fields that describe a quote's life cycle, link or staff-only sync state.
 * They are allowed to change without changing the customer's issued offer.
 */
const LIFECYCLE_FIELDS = new Set([
  'clientToken',
  'clientManageToken',
  'status',
  'isLocked',
  'acceptedBy',
  'clientSignature',
  'signedAt',
  'declinedReason',
  'clientAmendmentRequest',
  'auditTrail',
  'supersededById',
  'supersededAt',
  'supersededReason',
  'oneDriveSyncStatus',
  'oneDriveFolderUrl',
  'lastTakeoffAppliedAt',
  'lastTakeoffSource',
  'sentAt',
  'followUpDays',
  'followUpDueDate',
  'followUpOwner',
  'nextAction',
  'lastContactAt',
  'lastContactNote',
  'clientReplies'
]);

function canonicalise(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => canonicalise(item));
  if (!value || typeof value !== 'object') return value;
  const record = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(record).sort()) {
    if (record[key] !== undefined) sorted[key] = canonicalise(record[key]);
  }
  return sorted;
}

/**
 * Deterministic text for the commercial content of a quote.
 * Prices, totals, dates, scope, terms and cost/margin values are included.
 * Link tokens, status, acceptance and supersession fields are excluded.
 */
export function quoteContentFingerprint(quote: Quote): string {
  const clone = JSON.parse(JSON.stringify(quote)) as Record<string, unknown>;
  for (const field of LIFECYCLE_FIELDS) delete clone[field];
  return JSON.stringify(canonicalise(clone));
}

/** True when a staff edit changes the quote content the customer is offered. */
export function hasQuoteContentChanged(previous: Quote, next: Quote): boolean {
  return quoteContentFingerprint(previous) !== quoteContentFingerprint(next);
}

/** Short, consistent version label for screen and server messages. */
export function formatQuoteVersion(version?: number): string {
  return `Version ${version || 1}.0`;
}
