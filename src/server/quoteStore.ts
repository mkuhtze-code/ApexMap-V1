/**
 * Server-side store for quotes shared with clients.
 *
 * A client link carries a quote id and a random link token. A separate
 * staff-only manage token allows the stored copy to be refreshed. The store
 * keeps only client-safe data: cost, markup and margin fields are removed
 * before anything is written.
 *
 * An issued version is immutable. A price or scope change must be published
 * as a new version with `supersedesId` pointing at the live version. Publishing
 * the new version marks the old one superseded in the same store, so only one
 * link is live and old links say which version they showed.
 *
 * The store uses Supabase when a service role key is configured. Otherwise it
 * uses a local JSON file, which keeps development and tests simple.
 */

import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type {
  ClientPortalMessage,
  ClientQuoteReply,
  ClientQuoteReplyKind,
  Project,
  Quote,
  QuoteAuditEntry,
  QuoteStatus
} from '../types/crm';
import type { ClientQuoteRow } from '../types/database';
import { buildClientProject, buildClientQuote } from '../utils/clientQuotePayload';
import { buildQuoteMetaFacts, quoteFactsToRow } from '../lib/quoteFacts';
import { formatQuoteVersion, quoteContentFingerprint } from '../utils/quoteImmutability';
import { acceptQuoteByClient } from '../utils/quoteVersioning';
import { persistAcceptedJobForProject } from './liveJobStore';
import { mirrorQuoteVersionToJob } from './jobQuoteVersionsStore';
import { getServerSupabaseAdmin } from './serverSupabase';

export interface StoredClientQuote {
  quote: Quote;
  project: Project;
  publishedAt: string;
  updatedAt: string;
  expiresAt: string;
  viewedAt?: string;
  acceptedAt?: string;
  revokedAt?: string;
  supersededAt?: string;
  supersededByQuoteId?: string;
  supersededByVersion?: number;
  replies?: ClientQuoteReply[];
}

export interface ClientQuoteStatus {
  id: string;
  status: QuoteStatus;
  version: number;
  publishedAt: string;
  acceptedAt?: string;
  acceptedBy?: Quote['acceptedBy'];
  viewedAt?: string;
  updatedAt: string;
  expiresAt: string;
  revokedAt?: string;
  supersededAt?: string;
  supersededByQuoteId?: string;
  supersededByVersion?: number;
  replies?: ClientQuoteReply[];
}

export type ClientQuoteErrorCode =
  | 'invalid'
  | 'not_found'
  | 'conflict'
  | 'storage'
  | 'expired'
  | 'revoked'
  | 'superseded';

export class ClientQuoteError extends Error {
  code: ClientQuoteErrorCode;

  constructor(code: ClientQuoteErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

interface StoredClientQuoteRecord extends StoredClientQuote {
  clientTokenHash: string;
  manageTokenHash: string;
  contentHash?: string;
}

type QuoteStoreFile = Record<string, StoredClientQuoteRecord>;

const CLOSED_STATUSES: QuoteStatus[] = [
  'accepted',
  'declined',
  'superseded',
  'cancelled'
];

function storePath(): string {
  return (
    process.env.CLIENT_QUOTE_STORE ||
    join(process.cwd(), '.data', 'client-quotes.json')
  );
}

function dateOnly(value?: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString().slice(0, 10);
}

function defaultExpiry(): string {
  const date = new Date();
  date.setDate(date.getDate() + 30);
  return date.toISOString().slice(0, 10);
}

function isExpired(expiresAt: string): boolean {
  const end = new Date(`${expiresAt}T23:59:59.999Z`).getTime();
  return Number.isFinite(end) && Date.now() > end;
}

function isSupersededRecord(record: StoredClientQuoteRecord): boolean {
  return Boolean(
    record.supersededAt ||
      record.supersededByQuoteId ||
      record.quote.status === 'superseded'
  );
}

function supersededError(record: StoredClientQuoteRecord): ClientQuoteError {
  const oldVersion = formatQuoteVersion(record.quote.version);
  const nextVersion = record.supersededByVersion
    ? formatQuoteVersion(record.supersededByVersion)
    : 'a newer version';
  return new ClientQuoteError(
    'superseded',
    `This link showed ${oldVersion}. It has been replaced by ${nextVersion}. Ask Archtech for the current link.`
  );
}

function assertUsable(record: StoredClientQuoteRecord): void {
  if (isSupersededRecord(record)) {
    throw supersededError(record);
  }
  if (record.revokedAt) {
    throw new ClientQuoteError('revoked', 'This quote link was revoked. Ask for a new link.');
  }
  if (isExpired(record.expiresAt)) {
    throw new ClientQuoteError('expired', 'This quote link has expired. Ask for a new link.');
  }
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function hashQuoteContent(quote: Quote): string {
  return createHash('sha256').update(quoteContentFingerprint(quote)).digest('hex');
}

function tokensMatch(expectedHash: string, suppliedToken: string): boolean {
  if (!expectedHash) return false;
  const actual = Buffer.from(hashToken(suppliedToken), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

function safeEqualHash(a: string, b: string): boolean {
  if (!a || !b) return false;
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function readStore(): QuoteStoreFile {
  try {
    const raw = readFileSync(storePath(), 'utf8');
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};

    const store: QuoteStoreFile = {};
    for (const [id, value] of Object.entries(parsed)) {
      const record = normalizeFileRecord(value);
      if (record) store[id] = record;
    }
    return store;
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

function normalizeFileRecord(value: unknown): StoredClientQuoteRecord | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const quote = raw.quote as Quote | undefined;
  const project = raw.project as Project | undefined;
  if (!quote || typeof quote !== 'object' || !quote.id) return null;
  if (!project || typeof project !== 'object') return null;

  const legacyToken = typeof quote.clientToken === 'string' ? quote.clientToken : '';
  const expiresAt =
    dateOnly(typeof raw.expiresAt === 'string' ? raw.expiresAt : undefined) ||
    dateOnly(quote.validUntil) ||
    dateOnly(quote.expiresAt) ||
    defaultExpiry();
  return {
    quote,
    project,
    publishedAt:
      typeof raw.publishedAt === 'string' ? raw.publishedAt : new Date().toISOString(),
    updatedAt:
      typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    expiresAt,
    ...(typeof raw.viewedAt === 'string' ? { viewedAt: raw.viewedAt } : {}),
    ...(typeof raw.acceptedAt === 'string' ? { acceptedAt: raw.acceptedAt } : {}),
    ...(typeof raw.revokedAt === 'string' ? { revokedAt: raw.revokedAt } : {}),
    ...(typeof raw.supersededAt === 'string' ? { supersededAt: raw.supersededAt } : {}),
    ...(typeof raw.supersededByQuoteId === 'string'
      ? { supersededByQuoteId: raw.supersededByQuoteId }
      : {}),
    ...(typeof raw.supersededByVersion === 'number'
      ? { supersededByVersion: raw.supersededByVersion }
      : {}),
    ...(Array.isArray(raw.replies)
      ? { replies: raw.replies as ClientQuoteReply[] }
      : {}),
    clientTokenHash:
      typeof raw.clientTokenHash === 'string'
        ? raw.clientTokenHash
        : legacyToken
          ? hashToken(legacyToken)
          : '',
    manageTokenHash: typeof raw.manageTokenHash === 'string' ? raw.manageTokenHash : '',
    ...(typeof raw.contentHash === 'string' ? { contentHash: raw.contentHash } : {})
  };
}

function rowToRecord(row: ClientQuoteRow): StoredClientQuoteRecord {
  const payload = (row.payload || {}) as unknown as Partial<
    StoredClientQuote & { contentHash?: string }
  >;
  if (!payload.quote || !payload.project) {
    throw new ClientQuoteError('storage', 'The saved client quote is damaged.');
  }

  const viewedAt = payload.viewedAt || row.viewed_at || undefined;
  const acceptedAt = payload.acceptedAt || row.accepted_at || undefined;
  const revokedAt = payload.revokedAt || row.revoked_at || undefined;
  const expiresAt =
    dateOnly(payload.expiresAt) ||
    dateOnly(row.expires_at || undefined) ||
    dateOnly(payload.quote.validUntil) ||
    defaultExpiry();

  return {
    quote: payload.quote,
    project: payload.project,
    publishedAt: payload.publishedAt || row.published_at,
    updatedAt: payload.updatedAt || row.updated_at,
    expiresAt,
    ...(viewedAt ? { viewedAt } : {}),
    ...(acceptedAt ? { acceptedAt } : {}),
    ...(revokedAt ? { revokedAt } : {}),
    ...(payload.supersededAt ? { supersededAt: payload.supersededAt } : {}),
    ...(payload.supersededByQuoteId
      ? { supersededByQuoteId: payload.supersededByQuoteId }
      : {}),
    ...(payload.supersededByVersion
      ? { supersededByVersion: payload.supersededByVersion }
      : {}),
    ...(payload.contentHash ? { contentHash: payload.contentHash } : {}),
    ...(Array.isArray(payload.replies)
      ? { replies: payload.replies as ClientQuoteReply[] }
      : {}),
    clientTokenHash: row.client_token_hash,
    manageTokenHash: row.manage_token_hash
  };
}

function recordPayload(record: StoredClientQuoteRecord): Record<string, unknown> {
  return {
    quote: record.quote,
    project: record.project,
    publishedAt: record.publishedAt,
    updatedAt: record.updatedAt,
    expiresAt: record.expiresAt,
    ...(record.viewedAt ? { viewedAt: record.viewedAt } : {}),
    ...(record.acceptedAt ? { acceptedAt: record.acceptedAt } : {}),
    ...(record.revokedAt ? { revokedAt: record.revokedAt } : {}),
    ...(record.supersededAt ? { supersededAt: record.supersededAt } : {}),
    ...(record.supersededByQuoteId
      ? { supersededByQuoteId: record.supersededByQuoteId }
      : {}),
    ...(record.supersededByVersion
      ? { supersededByVersion: record.supersededByVersion }
      : {}),
    ...(record.replies?.length ? { replies: record.replies } : {}),
    ...(record.contentHash ? { contentHash: record.contentHash } : {})
  };
}

function toPublicRecord(record: StoredClientQuoteRecord): StoredClientQuote {
  return {
    quote: buildClientQuote(record.quote),
    project: buildClientProject(record.quote, record.project),
    publishedAt: record.publishedAt,
    updatedAt: record.updatedAt,
    expiresAt: record.expiresAt,
    ...(record.viewedAt ? { viewedAt: record.viewedAt } : {}),
    ...(record.acceptedAt ? { acceptedAt: record.acceptedAt } : {}),
    ...(record.revokedAt ? { revokedAt: record.revokedAt } : {}),
    ...(record.supersededAt ? { supersededAt: record.supersededAt } : {}),
    ...(record.supersededByQuoteId
      ? { supersededByQuoteId: record.supersededByQuoteId }
      : {}),
    ...(record.supersededByVersion
      ? { supersededByVersion: record.supersededByVersion }
      : {}),
    ...(record.replies?.length ? { replies: record.replies } : {})
  };
}

function safeRecord(record: StoredClientQuoteRecord): StoredClientQuoteRecord {
  return {
    ...record,
    quote: buildClientQuote(record.quote),
    project: buildClientProject(record.quote, record.project)
  };
}

async function readRecord(quoteId: string): Promise<StoredClientQuoteRecord | null> {
  const db = getServerSupabaseAdmin();
  if (db) {
    const { data, error } = await db
      .from('client_quotes')
      .select('*')
      .eq('quote_id', quoteId)
      .maybeSingle();
    if (error) {
      throw new ClientQuoteError(
        'storage',
        'The client quote store is not available. Check the database setup.'
      );
    }
    if (data) return rowToRecord(data as ClientQuoteRow);

    // One-time move from the old file store when the database is first used.
    const legacy = readStore()[quoteId];
    if (legacy) {
      const safe = safeRecord(legacy);
      await writeRecord(safe);
      return safe;
    }
    return null;
  }

  return readStore()[quoteId] || null;
}

async function readRecords(quoteIds: string[]): Promise<StoredClientQuoteRecord[]> {
  if (quoteIds.length === 0) return [];

  const db = getServerSupabaseAdmin();
  if (db) {
    const { data, error } = await db
      .from('client_quotes')
      .select('*')
      .in('quote_id', quoteIds);
    if (error) {
      throw new ClientQuoteError(
        'storage',
        'The client quote store is not available. Check the database setup.'
      );
    }
    const records = (data || []).map((row) => rowToRecord(row as ClientQuoteRow));

    // Move any old file records into the database on first use.
    const missing = quoteIds.filter(
      (id) => !records.some((record) => record.quote.id === id)
    );
    if (missing.length > 0) {
      const fileStore = readStore();
      for (const id of missing) {
        const legacy = fileStore[id];
        if (!legacy) continue;
        const safe = safeRecord(legacy);
        await writeRecord(safe);
        records.push(safe);
      }
    }
    return records;
  }

  const store = readStore();
  return quoteIds.map((id) => store[id]).filter(Boolean);
}

async function updateQuoteMetaFromClientRecord(record: StoredClientQuoteRecord): Promise<void> {
  const db = getServerSupabaseAdmin();
  if (!db) return;
  const loose = db as unknown as { from: (table: string) => any };
  const quote = record.quote;
  const base = {
    status: quote.status,
    version: quote.version || 1,
    total: Number(quote.totalNZD) || 0
  };
  const factsRow = quoteFactsToRow(
    buildQuoteMetaFacts(quote, {
      clientReplyCount: record.replies?.length || 0,
      decidedAt: record.acceptedAt || null
    })
  );
  const matchRow = (query: any) => {
    let next = query.eq('quote_number', quote.quoteNumber);
    if (quote.projectId) next = next.eq('project_id', quote.projectId);
    return next;
  };
  try {
    const withFacts = await matchRow(loose.from('quotes_meta').update({ ...base, ...factsRow })).select('id');
    if (!withFacts?.error) return;
    // Migration 016 may not be run yet. Keep the client quote flow working.
    await matchRow(loose.from('quotes_meta').update(base)).select('id');
  } catch {
    // Best effort only. The staff save fills these facts on the next quote change.
  }
}

async function writeRecord(record: StoredClientQuoteRecord): Promise<void> {
  const db = getServerSupabaseAdmin();
  if (db) {
    const { error } = await db.from('client_quotes').upsert(
      {
        quote_id: record.quote.id,
        client_token_hash: record.clientTokenHash,
        manage_token_hash: record.manageTokenHash,
        payload: recordPayload(record),
        status: record.quote.status,
        published_at: record.publishedAt,
        updated_at: record.updatedAt,
        accepted_at: record.acceptedAt || null,
        viewed_at: record.viewedAt || null,
        expires_at: record.expiresAt,
        revoked_at: record.revokedAt || null
      },
      { onConflict: 'quote_id' }
    );
    if (error) {
      throw new ClientQuoteError(
        'storage',
        'The client quote could not be saved. Check the database setup.'
      );
    }
    await updateQuoteMetaFromClientRecord(record);
    await mirrorQuoteVersionToJob(
      db,
      record.quote.projectId || record.project.id,
      record.quote
    );
    if (record.quote.status === 'accepted') {
      await persistAcceptedJobForProject(
        record.quote.projectId || record.project.id,
        record.quote,
        { openedAt: record.acceptedAt }
      );
    }
    return;
  }

  const store = readStore();
  store[record.quote.id] = record;
  writeStore(store);
}

function requireQuote(quote: Quote): void {
  if (!quote || typeof quote !== 'object') {
    throw new ClientQuoteError('invalid', 'A quote is required.');
  }
  if (!quote.id || typeof quote.id !== 'string' || quote.id.length > 200) {
    throw new ClientQuoteError('invalid', 'The quote id is not valid.');
  }
  if (!quote.quoteNumber || typeof quote.quoteNumber !== 'string') {
    throw new ClientQuoteError('invalid', 'The quote number is not valid.');
  }
  if (!Number.isFinite(quote.totalNZD)) {
    throw new ClientQuoteError('invalid', 'The quote total is not valid.');
  }
  if (!quote.clientToken || typeof quote.clientToken !== 'string' || quote.clientToken.length < 20) {
    throw new ClientQuoteError('invalid', 'The quote must have a secure client token.');
  }
  if (
    !quote.clientManageToken ||
    typeof quote.clientManageToken !== 'string' ||
    quote.clientManageToken.length < 20
  ) {
    throw new ClientQuoteError('invalid', 'The quote must have a secure staff token.');
  }
}

function assertOpen(record: StoredClientQuoteRecord): void {
  if (record.acceptedAt || CLOSED_STATUSES.includes(record.quote.status)) {
    throw new ClientQuoteError(
      'conflict',
      'The client has already answered this quote. It cannot be changed.'
    );
  }
}

function quoteBaseNumber(quote: Quote): string {
  return quote.baseQuoteNumber || quote.quoteNumber.replace(/-v\d+.*$/, '');
}

export async function publishClientQuote(
  quote: Quote,
  project?: Project
): Promise<StoredClientQuote> {
  requireQuote(quote);

  if (quote.status === 'draft') {
    throw new ClientQuoteError('invalid', 'Issue the quote before you share a link.');
  }
  if (quote.status === 'superseded' || quote.status === 'cancelled') {
    throw new ClientQuoteError('conflict', 'A superseded or cancelled quote cannot be published.');
  }

  const existing = await readRecord(quote.id);
  const clientTokenHash = hashToken(quote.clientToken!);
  const manageTokenHash = hashToken(quote.clientManageToken!);
  const contentHash = hashQuoteContent(quote);

  if (existing) {
    if (isSupersededRecord(existing)) {
      throw new ClientQuoteError(
        'conflict',
        'This version has already been replaced by a newer version. Open the latest version to share it.'
      );
    }
    assertOpen(existing);

    const manageOk = existing.manageTokenHash
      ? safeEqualHash(existing.manageTokenHash, manageTokenHash)
      : safeEqualHash(existing.clientTokenHash, clientTokenHash);

    if (!manageOk) {
      throw new ClientQuoteError(
        'conflict',
        'This quote link belongs to another copy. Open the latest version and try again.'
      );
    }

    // An issued version can be re-shared or have its link rotated, but its
    // prices, scope and terms cannot change under the same quote id.
    const contentMatches = existing.contentHash
      ? safeEqualHash(existing.contentHash, contentHash)
      : quoteContentFingerprint(buildClientQuote(existing.quote)) ===
        quoteContentFingerprint(buildClientQuote(quote));
    if (!contentMatches) {
      throw new ClientQuoteError(
        'conflict',
        'This quote version is already issued and cannot be changed. Create a new version to change prices or scope.'
      );
    }
  }

  let supersededTarget: StoredClientQuoteRecord | null = null;
  if (!existing && quote.supersedesId && quote.supersedesId !== quote.id) {
    const previous = await readRecord(quote.supersedesId);
    if (previous) {
      if (previous.supersededByQuoteId && previous.supersededByQuoteId !== quote.id) {
        throw new ClientQuoteError(
          'conflict',
          'The quote you are replacing was already replaced by another version. Refresh and open the latest version.'
        );
      }
      if (previous.acceptedAt || previous.quote.status === 'accepted') {
        throw new ClientQuoteError(
          'conflict',
          'An accepted quote cannot be replaced. Create a separate variation instead.'
        );
      }
      if (
        previous.manageTokenHash &&
        !safeEqualHash(previous.manageTokenHash, manageTokenHash)
      ) {
        throw new ClientQuoteError(
          'conflict',
          'The staff key does not match the version being replaced.'
        );
      }
      if (quoteBaseNumber(previous.quote) !== quoteBaseNumber(quote)) {
        throw new ClientQuoteError(
          'conflict',
          'The replaced version belongs to a different quote.'
        );
      }
      if ((quote.version || 1) <= (previous.quote.version || 1)) {
        throw new ClientQuoteError(
          'conflict',
          'The new version number must be higher than the version it replaces.'
        );
      }
      supersededTarget = previous;
    }
  }

  const expiresAt =
    dateOnly(quote.validUntil) ||
    dateOnly(quote.expiresAt) ||
    existing?.expiresAt ||
    defaultExpiry();
  if (isExpired(expiresAt) && quote.status !== 'accepted') {
    throw new ClientQuoteError(
      'expired',
      'This quote has passed its validity date. Set a new date before you share it.'
    );
  }

  const now = new Date().toISOString();
  let acceptedAt =
    existing?.acceptedAt ||
    (quote.status === 'accepted' ? quote.acceptedBy?.timestamp || now : undefined);
  const revokedAt =
    existing?.revokedAt && existing.clientTokenHash === clientTokenHash
      ? existing.revokedAt
      : undefined;

  let nextQuote: Quote;
  if (!existing) {
    nextQuote = buildClientQuote(quote);
  } else if (quote.status === 'accepted') {
    nextQuote = buildClientQuote(quote);
    acceptedAt = acceptedAt || now;
  } else if (quote.status === 'declined') {
    nextQuote = buildClientQuote({
      ...existing.quote,
      status: 'declined',
      declinedReason: quote.declinedReason
    });
  } else {
    // Same content and still open: keep the existing customer-visible status
    // (for example viewed_by_client) and only rotate the link when asked.
    nextQuote = existing.quote;
  }

  const record: StoredClientQuoteRecord = {
    quote: nextQuote,
    project: existing?.project || buildClientProject(quote, project),
    publishedAt: existing?.publishedAt || now,
    updatedAt: now,
    expiresAt,
    ...(existing?.viewedAt ? { viewedAt: existing.viewedAt } : {}),
    ...(acceptedAt ? { acceptedAt } : {}),
    ...(revokedAt ? { revokedAt } : {}),
    ...(existing?.replies?.length ? { replies: existing.replies } : {}),
    clientTokenHash,
    manageTokenHash,
    contentHash: existing?.contentHash || contentHash
  };

  if (supersededTarget) {
    const superseded: StoredClientQuoteRecord = {
      ...supersededTarget,
      quote: buildClientQuote({
        ...supersededTarget.quote,
        status: 'superseded',
        isLocked: true,
        supersededById: quote.id
      }),
      updatedAt: now,
      supersededAt: now,
      supersededByQuoteId: quote.id,
      supersededByVersion: quote.version || 1
    };
    await writeRecord(superseded);
  }

  await writeRecord(record);
  return toPublicRecord(record);
}

export async function getClientQuote(
  quoteId: string,
  token: string
): Promise<StoredClientQuote | null> {
  if (!quoteId || !token) return null;

  const record = await readRecord(quoteId);
  if (!record || !tokensMatch(record.clientTokenHash, token)) return null;

  if (isSupersededRecord(record)) {
    throw supersededError(record);
  }
  if (record.acceptedAt || record.quote.status === 'accepted') {
    return toPublicRecord(record);
  }
  assertUsable(record);

  if (!record.viewedAt) {
    const now = new Date().toISOString();
    record.viewedAt = now;
    if (record.quote.status === 'sent') {
      record.quote = { ...record.quote, status: 'viewed_by_client' };
    }
    await writeRecord(record);
  }

  return toPublicRecord(record);
}

export async function acceptClientQuote(params: {
  quoteId: string;
  token: string;
  clientName: string;
  clientEmail: string;
  notes?: string;
  ipAddress?: string;
}): Promise<StoredClientQuote> {
  if (!params.clientName.trim() || !params.clientEmail.trim()) {
    throw new ClientQuoteError('invalid', 'Enter your name and email to accept this quote.');
  }

  const record = await readRecord(params.quoteId);
  if (!record || !tokensMatch(record.clientTokenHash, params.token)) {
    throw new ClientQuoteError('not_found', 'This quote link is not valid. Ask for a new link.');
  }

  if (isSupersededRecord(record)) {
    throw supersededError(record);
  }
  if (record.acceptedAt || record.quote.status === 'accepted') {
    return toPublicRecord(record);
  }
  if (record.quote.status === 'declined') {
    throw new ClientQuoteError('conflict', 'This quote was already declined.');
  }
  assertUsable(record);
  assertOpen(record);

  let accepted: ReturnType<typeof acceptQuoteByClient>;
  try {
    accepted = acceptQuoteByClient(
      record.quote,
      params.clientName.trim(),
      params.clientEmail.trim(),
      params.notes,
      record.project,
      { ipAddress: params.ipAddress, source: 'client_link' }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The quote could not be accepted.';
    throw new ClientQuoteError('conflict', message);
  }

  const now = new Date().toISOString();
  const next: StoredClientQuoteRecord = {
    quote: buildClientQuote(accepted.updatedQuote),
    project: buildClientProject(accepted.updatedQuote, accepted.updatedProject),
    publishedAt: record.publishedAt,
    updatedAt: now,
    expiresAt: record.expiresAt,
    ...(record.viewedAt ? { viewedAt: record.viewedAt } : {}),
    acceptedAt: now,
    ...(record.revokedAt ? { revokedAt: record.revokedAt } : {}),
    ...(record.replies?.length ? { replies: record.replies } : {}),
    ...(record.contentHash ? { contentHash: record.contentHash } : {}),
    clientTokenHash: record.clientTokenHash,
    manageTokenHash: record.manageTokenHash
  };

  await writeRecord(next);
  return toPublicRecord(next);
}

export async function revokeClientQuote(params: {
  quoteId: string;
  manageToken: string;
}): Promise<ClientQuoteStatus> {
  const record = await readRecord(params.quoteId);
  if (!record) {
    throw new ClientQuoteError('not_found', 'This quote link is not valid.');
  }
  if (
    !record.manageTokenHash ||
    !safeEqualHash(record.manageTokenHash, hashToken(params.manageToken))
  ) {
    throw new ClientQuoteError('conflict', 'The staff key does not match this quote.');
  }
  if (isSupersededRecord(record)) {
    throw new ClientQuoteError(
      'conflict',
      'This version has already been replaced. Revoke the latest version instead.'
    );
  }
  if (record.acceptedAt || record.quote.status === 'accepted') {
    throw new ClientQuoteError('conflict', 'An accepted quote cannot be revoked.');
  }

  const now = new Date().toISOString();
  record.revokedAt = now;
  record.updatedAt = now;
  await writeRecord(record);

  return {
    id: record.quote.id,
    status: record.quote.status,
    version: record.quote.version || 1,
    publishedAt: record.publishedAt,
    updatedAt: now,
    expiresAt: record.expiresAt,
    revokedAt: now,
    ...(record.supersededAt ? { supersededAt: record.supersededAt } : {}),
    ...(record.supersededByQuoteId
      ? { supersededByQuoteId: record.supersededByQuoteId }
      : {}),
    ...(record.supersededByVersion
      ? { supersededByVersion: record.supersededByVersion }
      : {})
  };
}

/** Returns client activity for staff quote ids. It never returns quote content. */
export async function syncClientQuotes(quoteIds: string[]): Promise<ClientQuoteStatus[]> {
  const ids = Array.from(
    new Set(quoteIds.map((id) => id.trim()).filter((id) => id.length > 0 && id.length <= 200))
  ).slice(0, 100);

  const records = await readRecords(ids);
  return records.map((record) => ({
    id: record.quote.id,
    status: record.quote.status,
    version: record.quote.version || 1,
    publishedAt: record.publishedAt,
    updatedAt: record.updatedAt,
    ...(record.acceptedAt ? { acceptedAt: record.acceptedAt } : {}),
    ...(record.quote.acceptedBy ? { acceptedBy: record.quote.acceptedBy } : {}),
    ...(record.viewedAt ? { viewedAt: record.viewedAt } : {}),
    expiresAt: record.expiresAt,
    ...(record.revokedAt ? { revokedAt: record.revokedAt } : {}),
    ...(record.supersededAt ? { supersededAt: record.supersededAt } : {}),
    ...(record.supersededByQuoteId
      ? { supersededByQuoteId: record.supersededByQuoteId }
      : {}),
    ...(record.supersededByVersion
      ? { supersededByVersion: record.supersededByVersion }
      : {}),
    ...(record.replies?.length ? { replies: record.replies } : {})
  }));
}

export interface SubmitClientQuoteReplyParams {
  quoteId: string;
  token: string;
  kind: ClientQuoteReplyKind;
  message?: string;
  replyId?: string;
  authorName?: string;
  authorEmail?: string;
  photoName?: string;
  photoDataUrl?: string;
  ipAddress?: string;
}

const REPLY_KINDS: ClientQuoteReplyKind[] = [
  'question',
  'photo',
  'change_request',
  'pricing_request',
  'decline',
  'colour_confirmation'
];

export async function submitClientQuoteReply(
  params: SubmitClientQuoteReplyParams
): Promise<StoredClientQuote> {
  if (!REPLY_KINDS.includes(params.kind)) {
    throw new ClientQuoteError('invalid', 'The reply type is not valid.');
  }

  const message = (params.message || '').trim().slice(0, 5000);
  const photoDataUrl = params.photoDataUrl?.trim() || undefined;
  if (photoDataUrl) {
    if (!photoDataUrl.startsWith('data:image/')) {
      throw new ClientQuoteError('invalid', 'The attached file must be an image.');
    }
    if (photoDataUrl.length > 2_500_000) {
      throw new ClientQuoteError('invalid', 'The attached photo is too large.');
    }
  }
  if (!message && !photoDataUrl) {
    throw new ClientQuoteError('invalid', 'Write a message before sending.');
  }
  if (params.kind === 'change_request' && !message) {
    throw new ClientQuoteError('invalid', 'Describe the change you would like.');
  }

  const record = await readRecord(params.quoteId);
  if (!record || !tokensMatch(record.clientTokenHash, params.token)) {
    throw new ClientQuoteError('not_found', 'This quote link is not valid. Ask for a new link.');
  }

  if (isSupersededRecord(record)) {
    throw supersededError(record);
  }
  assertUsable(record);

  if (record.acceptedAt || record.quote.status === 'accepted') {
    throw new ClientQuoteError('conflict', 'This quote has already been accepted.');
  }
  if (record.quote.status === 'declined') {
    throw new ClientQuoteError('conflict', 'This quote was already declined.');
  }

  const replyId = (params.replyId || '').trim().slice(0, 120) || randomUUID();
  const existingReplies = record.replies || [];
  const duplicate = existingReplies.find((reply) => reply.id === replyId);
  if (duplicate) {
    return toPublicRecord(record);
  }

  const now = new Date().toISOString();
  const version = record.quote.version || 1;
  const photoName = params.photoName?.trim().slice(0, 200) || undefined;
  const reply: ClientQuoteReply = {
    id: replyId,
    kind: params.kind,
    message: message || (photoName ? `Shared photo: ${photoName}` : 'Photo shared.'),
    version,
    createdAt: now,
    ...(params.authorName?.trim() ? { authorName: params.authorName.trim().slice(0, 160) } : {}),
    ...(params.authorEmail?.trim() ? { authorEmail: params.authorEmail.trim().slice(0, 200) } : {}),
    ...(params.ipAddress ? { ipAddress: params.ipAddress } : {}),
    ...(photoName ? { photoName } : {}),
    ...(photoDataUrl ? { photoDataUrl } : {})
  };

  let nextQuote: Quote = record.quote;
  if (params.kind === 'decline' || params.kind === 'pricing_request' || params.kind === 'change_request') {
    const auditAction =
      params.kind === 'decline'
        ? 'declined'
        : params.kind === 'pricing_request'
          ? 'pricing_requested'
          : 'amendment_requested';
    const auditEntry: QuoteAuditEntry = {
      id: `aud-${Date.now()}-reply`,
      timestamp: now,
      action: auditAction,
      actor: params.authorName?.trim() || record.quote.clientName || 'Client',
      actorType: 'client' as const,
      details:
        params.kind === 'decline'
          ? `Client declined quote. Reason: ${reply.message}`
          : params.kind === 'pricing_request'
            ? `Client requested updated pricing: ${reply.message}`
            : `Client requested change on ${record.quote.quoteNumber}: ${reply.message}`,
      versionNumber: version,
      ...(params.ipAddress ? { ipAddress: params.ipAddress } : {})
    };

    nextQuote = {
      ...record.quote,
      ...(params.kind === 'decline'
        ? { status: 'declined' as const, declinedReason: reply.message }
        : { clientAmendmentRequest: reply.message }),
      auditTrail: [auditEntry, ...(record.quote.auditTrail || [])]
    };
  }

  const replyCategory = (reply.kind === 'change_request'
    ? 'variation'
    : reply.kind === 'colour_confirmation'
      ? 'colour_confirm'
      : 'question') as ClientPortalMessage['category'];
  const portalMessage: ClientPortalMessage = {
    id: reply.id,
    senderType: 'client',
    senderName: reply.authorName || record.quote.clientName || 'Client',
    message: reply.message,
    createdAt: now,
    ...(replyCategory ? { category: replyCategory } : {}),
    ...(reply.photoDataUrl ? { photoDataUrl: reply.photoDataUrl } : {}),
    ...(reply.photoName ? { photoCaption: reply.photoName } : {})
  };

  const baseProject: Project = {
    ...record.project,
    portalMessages: [portalMessage, ...(record.project.portalMessages || [])],
    ...(reply.kind === 'colour_confirmation'
      ? {
          colourConfirmedAt: now,
          colourConfirmationNote: reply.message
        }
      : {})
  };

  const next: StoredClientQuoteRecord = {
    ...record,
    quote: buildClientQuote(nextQuote),
    project: buildClientProject(nextQuote, baseProject),
    updatedAt: now,
    replies: [...existingReplies, reply],
    contentHash: record.contentHash || hashQuoteContent(nextQuote)
  };

  await writeRecord(next);
  return toPublicRecord(next);
}
