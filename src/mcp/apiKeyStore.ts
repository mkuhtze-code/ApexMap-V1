import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isValidAppRole } from '../lib/authority';
import type { AppRoleName, Database, McpApiKeyRow } from '../types/database';
import { normalizeMcpScopes, type McpScope } from './scopes';
import { McpError, STAFF_ROLES } from './types';

export const MCP_ISSUED_KEY_PREFIX = 'amcp_live_';

export interface McpApiKeyPublicRecord {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: McpScope[];
  roleHint: Exclude<AppRoleName, 'client'>;
  createdBy: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  status: 'active' | 'revoked' | 'expired';
}

export type AuthenticateMcpKeyResult =
  | { status: 'valid'; key: McpApiKeyPublicRecord }
  | { status: 'revoked'; keyId: string }
  | { status: 'expired'; keyId: string }
  | { status: 'not_found' };

export function getServerKeyPepper(): string {
  return (process.env.MCP_KEY_PEPPER || '').trim();
}

export function generateRawMcpApiKey(): string {
  const secret = crypto.randomBytes(24).toString('base64url');
  return `${MCP_ISSUED_KEY_PREFIX}${secret}`;
}

export function extractMcpKeyPrefix(rawKey: string): string {
  return rawKey.slice(0, 18);
}

export function hashMcpApiKey(rawKey: string, pepperOverride?: string): string {
  const pepper = pepperOverride !== undefined ? pepperOverride.trim() : getServerKeyPepper();
  if (pepper) {
    return crypto.createHmac('sha256', pepper).update(rawKey).digest('hex');
  }
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  if (aHex.length !== bHex.length || aHex.length === 0) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(aHex, 'hex'), Buffer.from(bHex, 'hex'));
  } catch {
    return false;
  }
}

function resolveKeyStatus(row: McpApiKeyRow, nowMs = Date.now()): 'active' | 'revoked' | 'expired' {
  if (row.revoked_at) return 'revoked';
  if (row.expires_at) {
    const exp = Date.parse(row.expires_at);
    if (Number.isFinite(exp) && exp <= nowMs) return 'expired';
  }
  return 'active';
}

function isStaffRoleHint(value: unknown): value is Exclude<AppRoleName, 'client'> {
  return (
    typeof value === 'string' &&
    isValidAppRole(value) &&
    (STAFF_ROLES as readonly string[]).includes(value) &&
    value !== 'client'
  );
}

function toPublicRecord(row: McpApiKeyRow): McpApiKeyPublicRecord {
  const roleHint: Exclude<AppRoleName, 'client'> = isStaffRoleHint(row.role_hint)
    ? row.role_hint
    : 'estimator';
  return {
    id: row.id,
    name: row.name,
    keyPrefix: row.key_prefix,
    scopes: normalizeMcpScopes(row.scopes),
    roleHint,
    createdBy: row.created_by,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    status: resolveKeyStatus(row)
  };
}

export class McpApiKeyStore {
  private readonly memoryKeys = new Map<string, McpApiKeyRow>();
  private readonly supabaseClient: SupabaseClient<Database> | null;

  constructor(options?: { supabaseClient?: SupabaseClient<Database> | null }) {
    this.supabaseClient = options?.supabaseClient ?? null;
  }

  async createKey(params: {
    name: string;
    scopes: unknown;
    roleHint?: unknown;
    createdBy?: string | null;
    expiresInDays?: number | null;
    expiresAt?: string | null;
  }): Promise<{ key: McpApiKeyPublicRecord; rawKey: string }> {
    const cleanName = typeof params.name === 'string' ? params.name.trim() : '';
    if (cleanName.length < 2 || cleanName.length > 100) {
      throw new McpError('validation', 'Key name must be between 2 and 100 characters.');
    }

    const scopes = normalizeMcpScopes(params.scopes);
    if (scopes.length === 0) {
      throw new McpError('validation', 'Select at least one valid MCP scope.');
    }

    const rawRole = typeof params.roleHint === 'string' ? params.roleHint.trim() : 'estimator';
    if (!isStaffRoleHint(rawRole)) {
      throw new McpError(
        'validation',
        `roleHint must be a valid staff role (${STAFF_ROLES.join(', ')}).`
      );
    }

    let resolvedExpiresAt: string | null = null;
    if (typeof params.expiresAt === 'string' && params.expiresAt.trim()) {
      const parsedMs = Date.parse(params.expiresAt.trim());
      if (!Number.isFinite(parsedMs) || parsedMs <= Date.now()) {
        throw new McpError('validation', 'expiresAt must be a valid future ISO timestamp.');
      }
      resolvedExpiresAt = new Date(parsedMs).toISOString();
    } else if (typeof params.expiresInDays === 'number' && Number.isFinite(params.expiresInDays)) {
      const days = Math.round(params.expiresInDays);
      if (days < 1 || days > 3650) {
        throw new McpError('validation', 'expiresInDays must be between 1 and 3650.');
      }
      resolvedExpiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
    }

    const rawKey = generateRawMcpApiKey();
    const keyPrefix = extractMcpKeyPrefix(rawKey);
    const keyHash = hashMcpApiKey(rawKey);
    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();

    const row: McpApiKeyRow = {
      id,
      name: cleanName,
      key_prefix: keyPrefix,
      key_hash: keyHash,
      scopes,
      role_hint: rawRole,
      created_by: params.createdBy ?? null,
      created_at: nowIso,
      last_used_at: null,
      expires_at: resolvedExpiresAt,
      revoked_at: null
    };

    if (this.supabaseClient) {
      const { data, error } = await this.supabaseClient
        .from('mcp_api_keys')
        .insert({
          id,
          name: row.name,
          key_prefix: row.key_prefix,
          key_hash: row.key_hash,
          scopes: row.scopes,
          role_hint: row.role_hint,
          created_by: row.created_by,
          expires_at: row.expires_at
        })
        .select(
          'id, name, key_prefix, scopes, role_hint, created_by, created_at, last_used_at, expires_at, revoked_at'
        )
        .single();

      if (error || !data) {
        throw new McpError(
          'internal',
          error?.message || 'Unable to persist MCP API key in database.'
        );
      }

      const persistedRow: McpApiKeyRow = {
        ...(data as Omit<McpApiKeyRow, 'key_hash'>),
        key_hash: keyHash
      };
      return {
        key: toPublicRecord(persistedRow),
        rawKey
      };
    }

    this.memoryKeys.set(id, row);
    return {
      key: toPublicRecord(row),
      rawKey
    };
  }

  async listKeys(): Promise<McpApiKeyPublicRecord[]> {
    if (this.supabaseClient) {
      const { data, error } = await this.supabaseClient
        .from('mcp_api_keys')
        .select(
          'id, name, key_prefix, scopes, role_hint, created_by, created_at, last_used_at, expires_at, revoked_at'
        )
        .order('created_at', { ascending: false });

      if (error) {
        throw new McpError('internal', error.message || 'Unable to list MCP API keys.');
      }

      return (data || []).map((r) =>
        toPublicRecord({ ...(r as Omit<McpApiKeyRow, 'key_hash'>), key_hash: '' })
      );
    }

    return Array.from(this.memoryKeys.values())
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
      .map(toPublicRecord);
  }

  async revokeKey(keyId: string): Promise<McpApiKeyPublicRecord> {
    const cleanId = keyId.trim();
    if (!cleanId) {
      throw new McpError('validation', 'Key id is required.');
    }
    const nowIso = new Date().toISOString();

    if (this.supabaseClient) {
      const { data: existing, error: fetchErr } = await this.supabaseClient
        .from('mcp_api_keys')
        .select(
          'id, name, key_prefix, scopes, role_hint, created_by, created_at, last_used_at, expires_at, revoked_at'
        )
        .eq('id', cleanId)
        .maybeSingle();

      if (fetchErr) {
        throw new McpError('internal', fetchErr.message || 'Unable to look up MCP API key.');
      }
      if (!existing) {
        throw new McpError('not_found', `MCP API key "${cleanId}" was not found.`);
      }
      if ((existing as Omit<McpApiKeyRow, 'key_hash'>).revoked_at) {
        return toPublicRecord({
          ...(existing as Omit<McpApiKeyRow, 'key_hash'>),
          key_hash: ''
        });
      }

      const { data: updated, error: updErr } = await this.supabaseClient
        .from('mcp_api_keys')
        .update({ revoked_at: nowIso })
        .eq('id', cleanId)
        .select(
          'id, name, key_prefix, scopes, role_hint, created_by, created_at, last_used_at, expires_at, revoked_at'
        )
        .single();

      if (updErr || !updated) {
        throw new McpError('internal', updErr?.message || 'Unable to revoke MCP API key.');
      }

      return toPublicRecord({
        ...(updated as Omit<McpApiKeyRow, 'key_hash'>),
        key_hash: ''
      });
    }

    const row = this.memoryKeys.get(cleanId);
    if (!row) {
      throw new McpError('not_found', `MCP API key "${cleanId}" was not found.`);
    }
    if (!row.revoked_at) {
      row.revoked_at = nowIso;
    }
    return toPublicRecord(row);
  }

  async authenticateRawKey(rawKey: string): Promise<AuthenticateMcpKeyResult> {
    const clean = rawKey.trim();
    if (!clean) return { status: 'not_found' };
    const candidateHash = hashMcpApiKey(clean);

    let matchedRow: McpApiKeyRow | null = null;

    if (this.supabaseClient) {
      const { data, error } = await this.supabaseClient
        .from('mcp_api_keys')
        .select('*')
        .eq('key_hash', candidateHash)
        .maybeSingle();
      if (error || !data) {
        return { status: 'not_found' };
      }
      matchedRow = data as McpApiKeyRow;
    } else {
      for (const row of this.memoryKeys.values()) {
        if (timingSafeHexEqual(row.key_hash, candidateHash)) {
          matchedRow = row;
          break;
        }
      }
      if (!matchedRow) {
        return { status: 'not_found' };
      }
    }

    if (!timingSafeHexEqual(matchedRow.key_hash, candidateHash)) {
      return { status: 'not_found' };
    }

    const status = resolveKeyStatus(matchedRow);
    if (status === 'revoked') {
      return { status: 'revoked', keyId: matchedRow.id };
    }
    if (status === 'expired') {
      return { status: 'expired', keyId: matchedRow.id };
    }

    const nowIso = new Date().toISOString();
    matchedRow.last_used_at = nowIso;
    if (this.supabaseClient) {
      void this.supabaseClient
        .from('mcp_api_keys')
        .update({ last_used_at: nowIso })
        .eq('id', matchedRow.id);
    }

    return {
      status: 'valid',
      key: toPublicRecord(matchedRow)
    };
  }
}

export function createMcpApiKeyStore(options?: {
  supabaseClient?: SupabaseClient<Database> | null;
}): McpApiKeyStore {
  return new McpApiKeyStore(options);
}
