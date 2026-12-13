/**
 * Server-side store for quotes shared with clients.
 *
 * A client link carries a quote id and a random token. The server checks both
 * before it returns or accepts a quote, so a link works on a phone that has no
 * staff browser data. Each stored project is reduced to client-safe fields.
 */

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Project, Quote } from '../types/crm';
import { buildClientProject } from '../utils/clientQuotePayload';
import { acceptQuoteByClient } from '../utils/quoteVersioning';

export interface StoredClientQuote {
  quote: Quote;
  project: Project;
  publishedAt: string;
  updatedAt: string;
}

export type ClientQuoteErrorCode = 'invalid' | 'not_found' | 'conflict';

export class ClientQuoteError extends Error {
  code: ClientQuoteErrorCode;

  constructor(code: ClientQuoteErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

type QuoteStoreFile = Record<string, StoredClientQuote>;

function storePath(): string {
  return (
    process.env.CLIENT_QUOTE_STORE ||
    join(process.cwd(), '.data', 'client-quotes.json')
  );
}

function readStore(): QuoteStoreFile {
  try {
    const raw = readFileSync(storePath(), 'utf8');
    const parsed = JSON.parse(raw) as QuoteStoreFile;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStore(store: QuoteStoreFile): void {
  const target = storePath();
  mkdirSync(dirname(target), { recursive: true });
  const temp = `${target}.tmp`;
  writeFileSync(temp, JSON.stringify(store, null, 2), 'utf8');
  renameSync(temp, target);
}

function requireQuote(quote: Quote): void {
  if (!quote || typeof quote !== 'object') {
    throw new ClientQuoteError('invalid', 'A quote is required.');
  }
  if (!quote.id || typeof quote.id !== 'string' || quote.id.length > 200) {
    throw new ClientQuoteError('invalid', 'The quote id is not valid.');
  }
  if (!quote.clientToken || typeof quote.clientToken !== 'string' || quote.clientToken.length < 20) {
    throw new ClientQuoteError('invalid', 'The quote must have a secure client token.');
  }
  if (!quote.quoteNumber || typeof quote.quoteNumber !== 'string') {
    throw new ClientQuoteError('invalid', 'The quote number is not valid.');
  }
  if (!Number.isFinite(quote.totalNZD)) {
    throw new ClientQuoteError('invalid', 'The quote total is not valid.');
  }
}

export function publishClientQuote(quote: Quote, project?: Project): StoredClientQuote {
  requireQuote(quote);
  const store = readStore();
  const existing = store[quote.id];

  if (existing && existing.quote.clientToken !== quote.clientToken) {
    throw new ClientQuoteError('conflict', 'This quote id is already linked to another token.');
  }
  if (
    existing &&
    (existing.quote.status === 'accepted' || existing.quote.status === 'declined') &&
    quote.status !== existing.quote.status
  ) {
    throw new ClientQuoteError(
      'conflict',
      'The client has already signed or declined this quote. It cannot be changed.'
    );
  }

  const now = new Date().toISOString();
  const record: StoredClientQuote = {
    quote: { ...quote },
    project: buildClientProject(quote, project),
    publishedAt: existing?.publishedAt || now,
    updatedAt: now
  };
  store[quote.id] = record;
  writeStore(store);
  return record;
}

export function getClientQuote(quoteId: string, token: string): StoredClientQuote | null {
  if (!quoteId || !token) return null;
  const record = readStore()[quoteId];
  if (!record) return null;
  if (record.quote.clientToken !== token) return null;
  return record;
}

export function acceptClientQuote(params: {
  quoteId: string;
  token: string;
  clientName: string;
  clientEmail: string;
  notes?: string;
  ipAddress?: string;
}): StoredClientQuote {
  if (!params.clientName.trim() || !params.clientEmail.trim()) {
    throw new ClientQuoteError('invalid', 'Enter your name and email to accept this quote.');
  }

  const record = getClientQuote(params.quoteId, params.token);
  if (!record) {
    throw new ClientQuoteError('not_found', 'This quote link is not valid. Ask for a new link.');
  }

  let accepted: ReturnType<typeof acceptQuoteByClient>;
  try {
    accepted = acceptQuoteByClient(
      record.quote,
      params.clientName.trim(),
      params.clientEmail.trim(),
      params.notes,
      record.project,
      { ipAddress: params.ipAddress }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The quote could not be accepted.';
    throw new ClientQuoteError('conflict', message);
  }

  const now = new Date().toISOString();
  const next: StoredClientQuote = {
    quote: accepted.updatedQuote,
    project: buildClientProject(accepted.updatedQuote, accepted.updatedProject),
    publishedAt: record.publishedAt,
    updatedAt: now
  };
  const store = readStore();
  store[params.quoteId] = next;
  writeStore(store);
  return next;
}
