/**
 * Fill quote facts on quotes_meta from full quotes already stored on the server.
 *
 * Sources are full quotes embedded in project metadata (MCP writes) and the
 * published client quote payloads. Only missing facts are written, so the
 * action is additive and safe to run again.
 */
import type { Quote } from '../types/crm';
import type { ClientQuoteRow, Database, ProjectRow, QuoteMetaRow } from '../types/database';
import { buildQuoteMetaFacts, quoteFactsToRow } from '../lib/quoteFacts';
import { getServerSupabaseAdmin } from './serverSupabase';

const OPEN_STATUSES = new Set(['sent', 'viewed', 'viewed_by_client']);

export interface QuoteFactsBackfillUpdate {
  id: string;
  quoteNumber: string;
  patch: Record<string, unknown>;
}

export interface QuoteFactsBackfillPlan {
  /** Rows with at least one fact needed for the home numbers missing. */
  missing: number;
  /** Rows that can be filled from a stored full quote. */
  fillable: number;
  /** Rows with missing facts but no stored full quote to fill them. */
  unfillable: number;
  updates: QuoteFactsBackfillUpdate[];
}

function quoteKey(projectId?: string | null, quoteNumber?: string | null): string {
  return `${projectId || ''}|${quoteNumber || ''}`;
}

function hasCost(quote: Quote): boolean {
  return Number.isFinite(Number(quote.costTotalNZD));
}

/** Full quotes already stored in project metadata and published client quotes. */
export function collectStoredQuotes(
  projectRows: ProjectRow[],
  clientQuoteRows: ClientQuoteRow[],
  quoteVersionRows: Quote[] = []
): Quote[] {
  const byKey = new Map<string, Quote>();
  const add = (quote: Quote | undefined | null) => {
    if (!quote || typeof quote !== 'object' || !quote.quoteNumber) return;
    const key = quoteKey(quote.projectId, quote.quoteNumber);
    const existing = byKey.get(key);
    if (!existing || (!hasCost(existing) && hasCost(quote))) {
      byKey.set(key, quote);
    }
  };

  // Table-backed rows win over legacy blob rows for the same job and number.
  (quoteVersionRows || []).forEach(add);
  for (const row of projectRows || []) {
    const meta = (row.metadata || {}) as { quotes?: Quote[] };
    if (Array.isArray(meta.quotes)) meta.quotes.forEach(add);
  }
  for (const row of clientQuoteRows || []) {
    const payload = row.payload as
      | { quote?: Quote; replies?: Quote['clientReplies']; acceptedAt?: string }
      | null
      | undefined;
    const quote = payload?.quote;
    if (!quote) continue;
    const acceptedAt = row.accepted_at || payload?.acceptedAt;
    add({
      ...quote,
      ...(Array.isArray(payload?.replies) ? { clientReplies: payload.replies } : {}),
      ...(quote.status === 'accepted' && acceptedAt && !quote.acceptedBy
        ? {
            acceptedBy: {
              name: quote.clientName || '',
              email: quote.clientEmail || '',
              timestamp: acceptedAt
            }
          }
        : {}),
      ...(quote.status === 'accepted' && acceptedAt && !quote.signedAt
        ? { signedAt: acceptedAt.slice(0, 10) }
        : {}),
      ...(!quote.sentAt && row.published_at ? { sentAt: row.published_at } : {})
    });
  }
  return Array.from(byKey.values());
}

function rowNeedsFacts(row: QuoteMetaRow): boolean {
  const status = String(row.status || '');
  if (row.subtotal_ex_gst === null || row.subtotal_ex_gst === undefined) return true;
  if (status === 'accepted' && (row.cost_ex_gst === null || row.cost_ex_gst === undefined)) {
    return true;
  }
  if (status === 'accepted' && !row.decided_at) return true;
  if (OPEN_STATUSES.has(status) && !row.sent_at && !row.issue_date) return true;
  return false;
}

function missingValue(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === 'string' && !value.trim());
}

function buildPatch(row: QuoteMetaRow, quote: Quote): Record<string, unknown> {
  const factsRow = quoteFactsToRow(
    buildQuoteMetaFacts(quote, {
      clientReplyCount: quote.clientReplies?.length || 0
    })
  );
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(factsRow)) {
    if (value === null || value === undefined) continue;
    const current = (row as unknown as Record<string, unknown>)[key];
    if (key === 'client_reply_count') {
      if (missingValue(current) || (Number(current) === 0 && Number(value) > 0)) {
        patch[key] = value;
      }
      continue;
    }
    if (missingValue(current)) patch[key] = value;
  }
  return patch;
}

/** Count and plan the fill without writing anything. */
export function planQuoteFactsBackfill(
  metaRows: QuoteMetaRow[],
  storedQuotes: Quote[]
): QuoteFactsBackfillPlan {
  const byId = new Map<string, Quote>();
  const byNumber = new Map<string, Quote>();
  for (const quote of storedQuotes || []) {
    if (quote.id) byId.set(quote.id, quote);
    byNumber.set(quoteKey(quote.projectId, quote.quoteNumber), quote);
  }

  const updates: QuoteFactsBackfillUpdate[] = [];
  let missing = 0;
  for (const row of metaRows || []) {
    if (!rowNeedsFacts(row)) continue;
    missing += 1;
    const byIdQuote = row.quote_id ? byId.get(row.quote_id) : undefined;
    const byNumberQuote = byNumber.get(quoteKey(row.project_id, row.quote_number));
    const quote =
      byIdQuote && hasCost(byIdQuote) ? byIdQuote : byNumberQuote || byIdQuote;
    if (!quote) continue;
    const patch = buildPatch(row, quote);
    if (Object.keys(patch).length === 0) continue;
    updates.push({ id: row.id, quoteNumber: row.quote_number, patch });
  }

  return {
    missing,
    fillable: updates.length,
    unfillable: missing - updates.length,
    updates
  };
}

/** Load the plan from saved records. Returns null when the server store is not set up. */
export async function loadQuoteFactsBackfillPlan(): Promise<QuoteFactsBackfillPlan | null> {
  const admin = getServerSupabaseAdmin();
  if (!admin) return null;
  const loose = admin as unknown as { from: (table: string) => any };
  const [projectsRes, metaRes, clientQuotesRes] = await Promise.all([
    admin.from('projects').select('*'),
    admin.from('quotes_meta').select('*'),
    loose.from('client_quotes').select('quote_id, payload')
  ]);
  if (projectsRes.error || metaRes.error) {
    throw new Error('Saved quotes could not be loaded from the server.');
  }
  const projectRows = (projectsRes.data || []) as unknown as ProjectRow[];
  const metaRows = (metaRes.data || []) as unknown as QuoteMetaRow[];
  const clientQuoteRows =
    !clientQuotesRes?.error && Array.isArray(clientQuotesRes?.data)
      ? (clientQuotesRes.data as ClientQuoteRow[])
      : [];
  return planQuoteFactsBackfill(metaRows, collectStoredQuotes(projectRows, clientQuoteRows));
}

/** Write only the missing facts. A second run finds nothing to fill. */
export async function applyQuoteFactsBackfill(
  plan: QuoteFactsBackfillPlan
): Promise<{ filled: number; failed: number; unfillable: number }> {
  const admin = getServerSupabaseAdmin();
  if (!admin) {
    return { filled: 0, failed: plan.updates.length, unfillable: plan.unfillable };
  }
  let filled = 0;
  let failed = 0;
  for (const update of plan.updates) {
    const { error } = await admin
      .from('quotes_meta')
      .update(update.patch as Database['public']['Tables']['quotes_meta']['Update'])
      .eq('id', update.id);
    if (error) failed += 1;
    else filled += 1;
  }
  return { filled, failed, unfillable: plan.unfillable };
}
