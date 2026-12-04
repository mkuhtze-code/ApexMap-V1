import type { McpScope } from '../mcp/scopes';
import type { AppRoleName } from '../types/database';
import { canManageUsers } from './authority';
import { isSupabaseConfigured, supabase } from './supabase';

export interface McpApiKeySummary {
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

async function getAdminBearerToken(): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  if (!isSupabaseConfigured || !supabase) {
    return {
      ok: false,
      error: 'Supabase authentication must be configured and signed in as an Admin to manage MCP API keys.'
    };
  }
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    return {
      ok: false,
      error: 'Your Supabase session is not active. Please sign in with an Admin account.'
    };
  }
  return { ok: true, token };
}

export async function listMcpApiKeys(opts: {
  actorRole: AppRoleName;
}): Promise<{
  ok: boolean;
  keys: McpApiKeySummary[];
  error?: string;
  requiresServiceKey?: boolean;
}> {
  if (!canManageUsers(opts.actorRole)) {
    return { ok: false, keys: [], error: 'Admin role is required to view MCP API keys.' };
  }
  const auth = await getAdminBearerToken();
  if (!auth.ok) {
    return { ok: false, keys: [], error: auth.error };
  }

  try {
    const res = await fetch('/api/admin/mcp-keys', {
      method: 'GET',
      headers: { Authorization: `Bearer ${auth.token}` }
    });
    const payload = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      keys?: McpApiKeySummary[];
      error?: string;
      requiresServiceKey?: boolean;
    };
    if (!res.ok || !payload.ok) {
      return {
        ok: false,
        keys: [],
        error: payload.error || 'Unable to load MCP API keys.',
        requiresServiceKey: payload.requiresServiceKey
      };
    }
    return { ok: true, keys: payload.keys || [] };
  } catch {
    return { ok: false, keys: [], error: 'Network error communicating with MCP key service.' };
  }
}

export async function createMcpApiKey(opts: {
  actorRole: AppRoleName;
  name: string;
  scopes: McpScope[];
  roleHint: Exclude<AppRoleName, 'client'>;
  expiresInDays?: number | null;
}): Promise<{
  ok: boolean;
  key?: McpApiKeySummary;
  rawKey?: string;
  error?: string;
  requiresServiceKey?: boolean;
}> {
  if (!canManageUsers(opts.actorRole)) {
    return { ok: false, error: 'Only Admins can issue MCP API keys.' };
  }
  const auth = await getAdminBearerToken();
  if (!auth.ok) {
    return { ok: false, error: auth.error };
  }

  try {
    const res = await fetch('/api/admin/mcp-keys', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${auth.token}`
      },
      body: JSON.stringify({
        name: opts.name.trim(),
        scopes: opts.scopes,
        roleHint: opts.roleHint,
        expiresInDays: opts.expiresInDays ?? undefined
      })
    });
    const payload = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      key?: McpApiKeySummary;
      rawKey?: string;
      error?: string;
      requiresServiceKey?: boolean;
    };
    if (!res.ok || !payload.ok || !payload.key || !payload.rawKey) {
      return {
        ok: false,
        error: payload.error || 'Unable to create MCP API key.',
        requiresServiceKey: payload.requiresServiceKey
      };
    }
    return { ok: true, key: payload.key, rawKey: payload.rawKey };
  } catch {
    return { ok: false, error: 'Network error communicating with MCP key service.' };
  }
}

export async function revokeMcpApiKey(opts: {
  actorRole: AppRoleName;
  keyId: string;
}): Promise<{
  ok: boolean;
  key?: McpApiKeySummary;
  error?: string;
}> {
  if (!canManageUsers(opts.actorRole)) {
    return { ok: false, error: 'Only Admins can revoke MCP API keys.' };
  }
  const auth = await getAdminBearerToken();
  if (!auth.ok) {
    return { ok: false, error: auth.error };
  }

  try {
    const res = await fetch(`/api/admin/mcp-keys/${encodeURIComponent(opts.keyId)}/revoke`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${auth.token}` }
    });
    const payload = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      key?: McpApiKeySummary;
      error?: string;
    };
    if (!res.ok || !payload.ok || !payload.key) {
      return { ok: false, error: payload.error || 'Unable to revoke MCP API key.' };
    }
    return { ok: true, key: payload.key };
  } catch {
    return { ok: false, error: 'Network error communicating with MCP key service.' };
  }
}
