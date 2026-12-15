import type { Quote } from '../types/crm';
import { formatNZD } from './formatters';

export const DEFAULT_FOLLOW_UP_DAYS = 3;
export const MIN_FOLLOW_UP_DAYS = 1;
export const MAX_FOLLOW_UP_DAYS = 60;

const OPEN_QUOTE_STATUSES = new Set<Quote['status']>([
  'sent',
  'viewed',
  'viewed_by_client',
  'expired'
]);

export function toIsoDay(value?: string | null): string | null {
  if (!value || typeof value !== 'string') return null;
  const match = value.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  if (!match) return null;
  const ms = Date.parse(`${match[1]}T00:00:00Z`);
  return Number.isFinite(ms) ? match[1] : null;
}

export function addCalendarDaysIso(isoDay: string, deltaDays: number): string {
  const ms = Date.parse(`${isoDay}T00:00:00Z`);
  if (!Number.isFinite(ms)) return isoDay;
  const date = new Date(ms);
  date.setUTCDate(date.getUTCDate() + deltaDays);
  return date.toISOString().slice(0, 10);
}

export function normalizeFollowUpDays(
  value: unknown,
  fallback: number = DEFAULT_FOLLOW_UP_DAYS
): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(MAX_FOLLOW_UP_DAYS, Math.max(MIN_FOLLOW_UP_DAYS, Math.round(numeric)));
}

export function getQuoteFollowUpOwner(quote: Quote): string {
  return quote.followUpOwner?.trim() || 'Archtech team';
}

export function getQuoteFollowUpNextAction(quote: Quote): string {
  return quote.nextAction?.trim() || 'Gentle reminder';
}

export function getQuoteFollowUpBaseDay(quote: Quote): string | null {
  return (
    toIsoDay(quote.lastContactAt) ||
    toIsoDay(quote.sentAt) ||
    toIsoDay(quote.issueDate) ||
    toIsoDay(quote.createdAt)
  );
}

export function getQuoteFollowUpDueDate(
  quote: Quote,
  fallbackDays: number = DEFAULT_FOLLOW_UP_DAYS
): string | undefined {
  const stored = toIsoDay(quote.followUpDueDate);
  if (stored) return stored;
  const base = getQuoteFollowUpBaseDay(quote);
  if (!base) return undefined;
  return addCalendarDaysIso(base, normalizeFollowUpDays(quote.followUpDays, fallbackDays));
}

export function hasClientReplied(quote: Quote): boolean {
  return Array.isArray(quote.clientReplies) && quote.clientReplies.length > 0;
}

export interface QuoteFollowUpState {
  active: boolean;
  dueDate?: string;
  daysOverdue: number;
  dueToday: boolean;
  needsFollowUp: boolean;
  owner: string;
  nextAction: string;
  lastContactAt?: string;
  lastContactNote?: string;
  replyCount: number;
}

/**
 * An open quote is quiet when its chosen follow-up date has arrived and the
 * client has not replied. A reminder or call moves lastContactAt and the due
 * date, which resets the clock.
 */
export function evaluateQuoteFollowUp(
  quote: Quote,
  nowIso?: string,
  fallbackDays: number = DEFAULT_FOLLOW_UP_DAYS
): QuoteFollowUpState {
  const today = toIsoDay(nowIso) || new Date().toISOString().slice(0, 10);
  const replyCount = quote.clientReplies?.length || 0;
  const active = OPEN_QUOTE_STATUSES.has(quote.status) && replyCount === 0;
  const dueDate = getQuoteFollowUpDueDate(quote, fallbackDays);

  let daysOverdue = 0;
  if (active && dueDate) {
    const dueMs = Date.parse(`${dueDate}T00:00:00Z`);
    const todayMs = Date.parse(`${today}T00:00:00Z`);
    if (Number.isFinite(dueMs) && Number.isFinite(todayMs)) {
      daysOverdue = Math.max(0, Math.round((todayMs - dueMs) / 86400000));
    }
  }

  const needsFollowUp = Boolean(active && dueDate && today >= dueDate);

  return {
    active,
    ...(dueDate ? { dueDate } : {}),
    daysOverdue,
    dueToday: Boolean(needsFollowUp && daysOverdue === 0),
    needsFollowUp,
    owner: getQuoteFollowUpOwner(quote),
    nextAction: getQuoteFollowUpNextAction(quote),
    ...(quote.lastContactAt ? { lastContactAt: quote.lastContactAt } : {}),
    ...(quote.lastContactNote ? { lastContactNote: quote.lastContactNote } : {}),
    replyCount
  };
}

/** Change follow-up settings without touching quote prices or scope. */
export function updateQuoteFollowUpSettings(
  quote: Quote,
  patch: {
    followUpDays?: number;
    followUpOwner?: string;
    nextAction?: string;
    followUpDueDate?: string;
  }
): Quote {
  const days =
    patch.followUpDays !== undefined
      ? normalizeFollowUpDays(patch.followUpDays)
      : normalizeFollowUpDays(quote.followUpDays);
  const base =
    getQuoteFollowUpBaseDay(quote) || new Date().toISOString().slice(0, 10);
  const dueDate = toIsoDay(patch.followUpDueDate) || addCalendarDaysIso(base, days);

  return {
    ...quote,
    followUpDays: days,
    followUpDueDate: dueDate,
    followUpOwner: patch.followUpOwner ?? quote.followUpOwner,
    nextAction: patch.nextAction ?? quote.nextAction
  };
}

/** Record one follow-up touch and move the due date forward from today. */
export function recordQuoteFollowUpContact(
  quote: Quote,
  options: {
    now?: Date | string;
    days?: number;
    owner?: string;
    nextAction?: string;
    note?: string;
  } = {}
): Quote {
  const date =
    typeof options.now === 'string' ? new Date(options.now) : options.now || new Date();
  const nowIso = Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
  const today = nowIso.slice(0, 10);
  const days =
    options.days !== undefined
      ? normalizeFollowUpDays(options.days)
      : normalizeFollowUpDays(quote.followUpDays);

  return {
    ...quote,
    sentAt: quote.sentAt || quote.issueDate,
    followUpDays: days,
    followUpDueDate: addCalendarDaysIso(today, days),
    followUpOwner: options.owner?.trim() || getQuoteFollowUpOwner(quote),
    nextAction: options.nextAction?.trim() || getQuoteFollowUpNextAction(quote),
    lastContactAt: nowIso,
    lastContactNote: options.note?.trim() || 'Gentle reminder logged'
  };
}

export function buildGentleReminder(quote: Quote): { subject: string; body: string } {
  const versionLabel = `Version ${quote.version || 1}.0`;
  const subject = `A gentle reminder about quote ${quote.quoteNumber} (${versionLabel})`;
  const lines = [
    `Hi ${quote.clientName || 'there'},`,
    '',
    `Just a gentle reminder about your roofing quote ${quote.quoteNumber} (${versionLabel}) for ${quote.siteAddress}.`,
    `The quoted total is ${formatNZD(quote.totalNZD)} incl. GST.`,
    quote.validUntil ? `This quote is valid until ${quote.validUntil}.` : '',
    '',
    'If you have any questions or would like to go ahead, just reply to this email or give us a call.',
    '',
    'Kind regards,',
    'Archtech Architectural Roofing'
  ].filter((line, index, list) => line !== '' || list[index - 1] !== '');
  return { subject, body: lines.join('\n') };
}
