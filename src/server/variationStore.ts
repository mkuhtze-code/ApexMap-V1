/**
 * Server-side store for client variation links.
 *
 * Each variation edition has its own record. The link carries a random token;
 * a staff-only manage token allows the stored copy to be refreshed. Only the
 * whitelisted client-safe payload is stored. An approval or decline is tied to
 * the exact edition and content hash that was sent. A later edit publishes a
 * new edition, which marks the older link as replaced but keeps its signed
 * record intact.
 *
 * Uses Supabase when a service role key is configured, otherwise a local JSON
 * file for development and tests (same pattern as client quote links).
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Project, ProjectVariation, VariationApprovalRecord } from '../types/crm';
import {
  buildClientVariation,
  variationContentFingerprint,
  type ClientVariationStatus,
  type ClientVariationView,
  type SharedClientVariation
} from '../utils/variationPayload';
import { variationGroupId, variationLabel, variationVersion } from '../utils/variations';
import { getServerSupabaseAdmin } from './serverSupabase';

interface StoredVariationRecord {
  variation: ClientVariationView;
  contentHash: string;
  clientTokenHash: string;
  manageTokenHash: string;
  publishedAt: string;
  updatedAt: string;
  expiresAt: string;
  supersededAt?: string;
  supersededByVariationId?: string;
  supersededByLabel?: string;
}

type VariationStoreFile = Record<string, StoredVariationRecord>;

export type VariationStoreErrorCode =
  | 'invalid'
  | 'not_found'
  | 'conflict'
  | 'storage'
  | 'expired'
  | 'revoked';

export class VariationStoreError extends Error {
  code: VariationStoreErrorCode;
  constructor(code: VariationStoreErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

function storePath(): string {
  return process.env.CLIENT_VARIATION_STORE || join(process.cwd(), '.data', 'client-variations.json');
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function hashContent(payload: ClientVariationView): string {
  return createHash('sha256').update(variationContentFingerprint(payload)).digest('hex');
}

function tokensMatch(expectedHash: string, supplied: string): boolean {
  if (!expectedHash || !supplied) return false;
  const actual = Buffer.from(hashToken(supplied), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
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

function readFileStore(): VariationStoreFile {
  try {
    const parsed = JSON.parse(readFileSync(storePath(), 'utf8')) as VariationStoreFile;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeFileStore(store: VariationStoreFile): void {
  const target = storePath();
  mkdirSync(dirname(target), { recursive: true });
  const temp = `${target}.tmp`;
  writeFileSync(temp, JSON.stringify(store, null, 2), 'utf8');
  renameSync(temp, target);
}

function rowToRecord(row: Record<string, unknown>): StoredVariationRecord {
  const payload = (row.payload || {}) as StoredVariationRecord;
  if (!payload.variation || !payload.variation.id) {
    throw new VariationStoreError('storage', 'The saved variation link is damaged.');
  }
  return {
    variation: payload.variation,
    contentHash: String(payload.contentHash || ''),
    clientTokenHash: String(row.client_token_hash || payload.clientTokenHash || ''),
    manageTokenHash: String(row.manage_token_hash || payload.manageTokenHash || ''),
    publishedAt: String(payload.publishedAt || row.published_at || new Date().toISOString()),
    updatedAt: String(payload.updatedAt || row.updated_at || new Date().toISOString()),
    expiresAt: String(payload.expiresAt || row.expires_at || defaultExpiry()),
    ...(payload.supersededAt || row.superseded_at
      ? { supersededAt: String(payload.supersededAt || row.superseded_at) }
      : {}),
    ...(payload.supersededByVariationId || row.superseded_by_variation_id
      ? {
          supersededByVariationId: String(
            payload.supersededByVariationId || row.superseded_by_variation_id
          )
        }
      : {}),
    ...(payload.supersededByLabel || row.superseded_by_label
      ? { supersededByLabel: String(payload.supersededByLabel || row.superseded_by_label) }
      : {})
  };
}

async function readRecord(variationId: string): Promise<StoredVariationRecord | null> {
  const db = getServerSupabaseAdmin() as unknown as { from: (table: string) => any } | null;
  if (db) {
    try {
      const { data, error } = await db
        .from('client_variations')
        .select('*')
        .eq('variation_id', variationId)
        .maybeSingle();
      if (error) throw error;
      if (data) return rowToRecord(data as Record<string, unknown>);
    } catch {
      throw new VariationStoreError(
        'storage',
        'The variation link store is not available. Check the database setup.'
      );
    }
    return null;
  }
  return readFileStore()[variationId] || null;
}

async function readRecords(ids: string[]): Promise<StoredVariationRecord[]> {
  if (ids.length === 0) return [];
  const db = getServerSupabaseAdmin() as unknown as { from: (table: string) => any } | null;
  if (db) {
    try {
      const { data, error } = await db
        .from('client_variations')
        .select('*')
        .in('variation_id', ids);
      if (error) throw error;
      return (data || []).map((row: unknown) => rowToRecord(row as Record<string, unknown>));
    } catch {
      throw new VariationStoreError(
        'storage',
        'The variation link store is not available. Check the database setup.'
      );
    }
  }
  const store = readFileStore();
  return ids.map((id) => store[id]).filter(Boolean);
}

async function writeRecord(record: StoredVariationRecord): Promise<void> {
  const db = getServerSupabaseAdmin() as unknown as { from: (table: string) => any } | null;
  if (db) {
    try {
      const { error } = await db.from('client_variations').upsert(
        {
          variation_id: record.variation.id,
          group_id: record.variation.groupId,
          version: record.variation.version,
          client_token_hash: record.clientTokenHash,
          manage_token_hash: record.manageTokenHash,
          payload: record,
          status: record.variation.status,
          published_at: record.publishedAt,
          updated_at: record.updatedAt,
          expires_at: record.expiresAt,
          viewed_at: record.variation.viewedAt || null,
          approved_at: record.variation.approvedAt || null,
          declined_at: record.variation.declinedAt || null,
          superseded_at: record.supersededAt || null,
          superseded_by_variation_id: record.supersededByVariationId || null,
          superseded_by_label: record.supersededByLabel || null
        },
        { onConflict: 'variation_id' }
      );
      if (error) throw error;
    } catch {
      throw new VariationStoreError(
        'storage',
        'The variation link could not be saved. Check the database setup.'
      );
    }
    return;
  }
  const store = readFileStore();
  store[record.variation.id] = record;
  writeFileStore(store);
}

function toShared(record: StoredVariationRecord): SharedClientVariation {
  return {
    variation: record.variation,
    publishedAt: record.publishedAt,
    updatedAt: record.updatedAt,
    expiresAt: record.expiresAt,
    ...(record.supersededAt ? { supersededAt: record.supersededAt } : {}),
    ...(record.supersededByVariationId
      ? { supersededByVariationId: record.supersededByVariationId }
      : {}),
    ...(record.supersededByLabel ? { supersededByLabel: record.supersededByLabel } : {})
  };
}

function statusOf(record: StoredVariationRecord): ClientVariationStatus {
  const v = record.variation;
  return {
    id: v.id,
    groupId: v.groupId,
    version: v.version,
    label: v.label,
    status: v.status,
    ...(v.viewedAt ? { viewedAt: v.viewedAt } : {}),
    ...(v.approvedAt ? { approvedAt: v.approvedAt } : {}),
    ...(v.approvedBy ? { approvedBy: v.approvedBy } : {}),
    ...(v.declinedAt ? { declinedAt: v.declinedAt } : {}),
    ...(v.declinedByName ? { declinedByName: v.declinedByName } : {}),
    ...(v.declinedByEmail ? { declinedByEmail: v.declinedByEmail } : {}),
    ...(v.declinedReason ? { declinedReason: v.declinedReason } : {}),
    ...(v.declinedIpAddress ? { declinedIpAddress: v.declinedIpAddress } : {}),
    ...(record.supersededAt ? { supersededAt: record.supersededAt } : {}),
    ...(record.supersededByVariationId
      ? { supersededByVariationId: record.supersededByVariationId }
      : {}),
    ...(record.supersededByLabel ? { supersededByLabel: record.supersededByLabel } : {}),
    updatedAt: record.updatedAt
  };
}

function requireVariation(variation: ProjectVariation): void {
  if (!variation || typeof variation !== 'object' || !variation.id) {
    throw new VariationStoreError('invalid', 'A variation is required.');
  }
  if (!variation.title || !variation.variationNumber) {
    throw new VariationStoreError('invalid', 'The variation needs a number and title.');
  }
  if (!variation.clientToken || variation.clientToken.length < 20) {
    throw new VariationStoreError('invalid', 'The variation needs a secure client token.');
  }
  if (!variation.clientManageToken || variation.clientManageToken.length < 20) {
    throw new VariationStoreError('invalid', 'The variation needs a secure staff token.');
  }
}

function assertNotAnswered(record: StoredVariationRecord): void {
  if (record.variation.status === 'approved' || record.variation.status === 'declined') {
    throw new VariationStoreError(
      'conflict',
      'The client has already answered this variation version.'
    );
  }
}

export async function publishClientVariation(
  variation: ProjectVariation,
  project?: Project
): Promise<SharedClientVariation> {
  requireVariation(variation);
  if (variation.status === 'draft' || variation.status === 'pending_client') {
    throw new VariationStoreError('invalid', 'Send the variation before you share its link.');
  }

  const view = buildClientVariation(variation, project);
  if (view.status === 'sent' && view.lines.length === 0) {
    throw new VariationStoreError('invalid', 'Add at least one line before sending the variation.');
  }
  const contentHash = hashContent(view);
  const clientTokenHash = hashToken(variation.clientToken!);
  const manageTokenHash = hashToken(variation.clientManageToken!);
  const existing = await readRecord(variation.id);

  if (existing) {
    if (existing.supersededAt) {
      throw new VariationStoreError('conflict', 'This edition was replaced by a newer version.');
    }
    assertNotAnswered(existing);
    if (!tokensMatch(existing.manageTokenHash, variation.clientManageToken!)) {
      throw new VariationStoreError(
        'conflict',
        'This link belongs to another copy. Reload and try again.'
      );
    }
    if (existing.contentHash !== contentHash) {
      throw new VariationStoreError(
        'conflict',
        'This version was already sent and cannot be changed. Create a new version to change scope or price.'
      );
    }
    const now = new Date().toISOString();
    const updated: StoredVariationRecord = {
      ...existing,
      variation: {
        ...existing.variation,
        sentAt: existing.variation.sentAt || variation.sentAt || now
      },
      clientTokenHash,
      manageTokenHash,
      updatedAt: now
    };
    await writeRecord(updated);
    return toShared(updated);
  }

  const now = new Date().toISOString();
  let previous: StoredVariationRecord | null = null;
  if (variation.supersedesId && variation.supersedesId !== variation.id) {
    previous = await readRecord(variation.supersedesId);
    if (previous) {
      if (previous.supersededAt && previous.supersededByVariationId !== variation.id) {
        throw new VariationStoreError('conflict', 'That edition was already replaced.');
      }
      if (!tokensMatch(previous.manageTokenHash, variation.clientManageToken!)) {
        throw new VariationStoreError(
          'conflict',
          'The staff key does not match the version being replaced.'
        );
      }
      if (previous.variation.groupId !== variationGroupId(variation)) {
        throw new VariationStoreError(
          'conflict',
          'The replaced edition belongs to a different variation.'
        );
      }
      if (variationVersion(variation) <= previous.variation.version) {
        throw new VariationStoreError(
          'conflict',
          'The new version number must be higher than the old one.'
        );
      }
    }
  }

  const record: StoredVariationRecord = {
    variation: { ...view, status: 'sent' },
    contentHash,
    clientTokenHash,
    manageTokenHash,
    publishedAt: now,
    updatedAt: now,
    expiresAt: defaultExpiry()
  };

  if (previous) {
    const replaced: StoredVariationRecord = {
      ...previous,
      updatedAt: now,
      supersededAt: now,
      supersededByVariationId: variation.id,
      supersededByLabel: variationLabel(variation)
    };
    await writeRecord(replaced);
  }
  await writeRecord(record);
  return toShared(record);
}

export async function getClientVariation(
  variationId: string,
  token: string
): Promise<SharedClientVariation | null> {
  if (!variationId || !token) return null;
  const record = await readRecord(variationId);
  if (!record || !tokensMatch(record.clientTokenHash, token)) return null;

  if (record.variation.status === 'sent' && !record.supersededAt && !record.variation.viewedAt) {
    const now = new Date().toISOString();
    const next: StoredVariationRecord = {
      ...record,
      variation: { ...record.variation, viewedAt: now },
      updatedAt: now
    };
    await writeRecord(next);
    return toShared(next);
  }
  return toShared(record);
}

export async function approveClientVariation(params: {
  variationId: string;
  token: string;
  clientName: string;
  clientEmail: string;
  termsAgreed: boolean;
  note?: string;
  ipAddress?: string;
  userAgent?: string;
}): Promise<SharedClientVariation> {
  if (!params.clientName.trim() || !params.clientEmail.trim()) {
    throw new VariationStoreError(
      'invalid',
      'Enter your name and email to approve this variation.'
    );
  }
  if (!params.termsAgreed) {
    throw new VariationStoreError(
      'invalid',
      'Confirm that you approve this variation and its price.'
    );
  }
  const record = await readRecord(params.variationId);
  if (!record || !tokensMatch(record.clientTokenHash, params.token)) {
    throw new VariationStoreError(
      'not_found',
      'This variation link is not valid. Ask for a new link.'
    );
  }
  if (record.variation.status === 'approved') return toShared(record);
  if (record.variation.status === 'declined') {
    throw new VariationStoreError('conflict', 'This variation was already declined.');
  }
  if (record.supersededAt) {
    throw new VariationStoreError(
      'conflict',
      `This link showed ${record.variation.label}. It was replaced by ${record.supersededByLabel || 'a newer version'}. Ask for the current link.`
    );
  }
  if (isExpired(record.expiresAt)) {
    throw new VariationStoreError('expired', 'This variation link has expired. Ask for a new link.');
  }

  const now = new Date().toISOString();
  const approval: VariationApprovalRecord = {
    version: record.variation.version,
    name: params.clientName.trim(),
    email: params.clientEmail.trim(),
    approvedAt: now,
    ...(params.ipAddress ? { ipAddress: params.ipAddress } : {}),
    ...(params.userAgent ? { userAgent: params.userAgent.slice(0, 300) } : {}),
    ...(params.note?.trim() ? { note: params.note.trim() } : {}),
    contentHash: record.contentHash
  };
  const next: StoredVariationRecord = {
    ...record,
    variation: {
      ...record.variation,
      status: 'approved',
      approvedAt: now,
      approvedBy: approval,
      viewedAt: record.variation.viewedAt || now
    },
    updatedAt: now
  };
  await writeRecord(next);
  return toShared(next);
}

export async function declineClientVariation(params: {
  variationId: string;
  token: string;
  clientName?: string;
  clientEmail?: string;
  reason?: string;
  ipAddress?: string;
}): Promise<SharedClientVariation> {
  const record = await readRecord(params.variationId);
  if (!record || !tokensMatch(record.clientTokenHash, params.token)) {
    throw new VariationStoreError(
      'not_found',
      'This variation link is not valid. Ask for a new link.'
    );
  }
  if (record.variation.status === 'declined') return toShared(record);
  if (record.variation.status === 'approved') {
    throw new VariationStoreError('conflict', 'This variation was already approved.');
  }
  if (record.supersededAt) {
    throw new VariationStoreError('conflict', 'This edition was replaced by a newer version.');
  }
  if (isExpired(record.expiresAt)) {
    throw new VariationStoreError('expired', 'This variation link has expired. Ask for a new link.');
  }
  const now = new Date().toISOString();
  const next: StoredVariationRecord = {
    ...record,
    variation: {
      ...record.variation,
      status: 'declined',
      declinedAt: now,
      ...(params.clientName?.trim() ? { declinedByName: params.clientName.trim() } : {}),
      ...(params.clientEmail?.trim() ? { declinedByEmail: params.clientEmail.trim() } : {}),
      ...(params.reason?.trim() ? { declinedReason: params.reason.trim() } : {}),
      ...(params.ipAddress ? { declinedIpAddress: params.ipAddress } : {}),
      viewedAt: record.variation.viewedAt || now
    },
    updatedAt: now
  };
  await writeRecord(next);
  return toShared(next);
}

export async function syncClientVariations(ids: string[]): Promise<ClientVariationStatus[]> {
  const records = await readRecords(ids.filter(Boolean).slice(0, 100));
  return records.map(statusOf);
}
