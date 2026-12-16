import crypto from 'crypto';
import type express from 'express';
import { createClient } from '@supabase/supabase-js';
import { isValidAppRole } from '../lib/authority';
import { normalizeAuthorityOverrides, resolveAuthority } from '../lib/teamAuthority';
import type { AppRoleName, Database } from '../types/database';
import { MCP_ISSUED_KEY_PREFIX, type McpApiKeyStore } from './apiKeyStore';
import { defaultScopesForRole } from './scopes';
import type { McpActor } from './types';

function timingSafeEqualStr(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function getConfiguredStaffRole(): Exclude<AppRoleName, 'client'> {
  const raw = (process.env.MCP_SERVICE_ROLE || 'estimator').trim();
  if (isValidAppRole(raw) && raw !== 'client') {
    return raw;
  }
  return 'estimator';
}

export async function resolveMcpActorFromRequest(
  req: express.Request,
  apiKeyStore?: McpApiKeyStore | null
): Promise<McpActor> {
  const mcpKeyHeader =
    typeof req.headers['x-mcp-api-key'] === 'string' ? req.headers['x-mcp-api-key'].trim() : '';
  const authHeader =
    typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const portalTokenHeader =
    typeof req.headers['x-portal-token'] === 'string' ? req.headers['x-portal-token'].trim() : '';

  const suppliedApiKey = bearerToken || mcpKeyHeader;

  // 1. Preferred: App-issued API key in mcp_api_keys (hash lookup + unrevoked + unexpired)
  if (suppliedApiKey && apiKeyStore) {
    const authRes = await apiKeyStore.authenticateRawKey(suppliedApiKey);
    if (authRes.status === 'valid') {
      return {
        actorId: authRes.key.createdBy || `mcp-key:${authRes.key.id}`,
        actorName: `${authRes.key.name} (${authRes.key.keyPrefix})`,
        role: authRes.key.roleHint,
        scopes: authRes.key.scopes,
        authenticated: true,
        authSource: 'mcp_db_key',
        apiKeyId: authRes.key.id,
        keyPrefix: authRes.key.keyPrefix,
        keyName: authRes.key.name
      };
    }
    if (
      authRes.status === 'revoked' ||
      authRes.status === 'expired' ||
      suppliedApiKey.startsWith(MCP_ISSUED_KEY_PREFIX)
    ) {
      return {
        actorId: 'anonymous',
        actorName: 'Anonymous',
        role: 'client',
        scopes: [],
        authenticated: false,
        authSource: 'anonymous',
        apiKeyId: authRes.status !== 'not_found' ? authRes.keyId : undefined
      };
    }
  }

  // 2. Verified Supabase Staff/Client Bearer JWT -> profiles lookup
  if (bearerToken) {
    const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
    const supabaseKey = (
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      ''
    ).trim();

    if (
      supabaseUrl &&
      supabaseKey &&
      !supabaseUrl.startsWith('MY_') &&
      !supabaseKey.startsWith('MY_')
    ) {
      try {
        const authClient = createClient<Database>(supabaseUrl, supabaseKey, {
          auth: { persistSession: false, autoRefreshToken: false },
          global: process.env.SUPABASE_SERVICE_ROLE_KEY
            ? undefined
            : { headers: { Authorization: `Bearer ${bearerToken}` } }
        });

        const { data: userRes, error: userErr } = await authClient.auth.getUser(bearerToken);
        if (!userErr && userRes?.user) {
          const { data: profile } = await authClient
            .from('profiles')
            .select('id, full_name, email, role_default, is_active, authority_overrides')
            .eq('id', userRes.user.id)
            .maybeSingle();

          if (profile && profile.is_active) {
            const role: AppRoleName = isValidAppRole(profile.role_default)
              ? profile.role_default
              : 'client';
            const authorityOverrides = normalizeAuthorityOverrides(profile.authority_overrides);
            const authority = resolveAuthority(role, authorityOverrides);
            let crewIds: string[] = [];
            if (role !== 'client' && !authority.viewAllJobs) {
              try {
                const loose = authClient as unknown as {
                  from: (table: string) => any;
                };
                const { data: memberRows } = await loose
                  .from('crew_members')
                  .select('crew_id')
                  .eq('profile_id', profile.id);
                const candidateIds = (
                  Array.isArray(memberRows) ? memberRows : []
                )
                  .map((row: { crew_id?: unknown }) =>
                    typeof row.crew_id === 'string' ? row.crew_id : ''
                  )
                  .filter(Boolean);
                if (candidateIds.length > 0) {
                  const { data: crewRows } = await loose
                    .from('crews')
                    .select('id')
                    .in('id', candidateIds)
                    .eq('is_active', true);
                  crewIds = (Array.isArray(crewRows) ? crewRows : [])
                    .map((row: { id?: unknown }) => (typeof row.id === 'string' ? row.id : ''))
                    .filter(Boolean);
                }
              } catch {
                crewIds = [];
              }
            }
            return {
              actorId: profile.id,
              actorName: profile.full_name || profile.email || 'Authenticated User',
              role,
              scopes: defaultScopesForRole(role),
              authenticated: true,
              authSource: 'supabase_jwt',
              authority,
              authorityOverrides,
              crewIds
            };
          }
        }
      } catch {
        // Fall through to emergency bootstrap / portal check
      }
    }
  }

  // 3. Emergency bootstrap fallback ONLY when optional env MCP_API_KEY is explicitly set
  const configuredApiKey = (process.env.MCP_API_KEY || '').trim();
  const fallbackKey = mcpKeyHeader || bearerToken;
  if (configuredApiKey && fallbackKey && timingSafeEqualStr(fallbackKey, configuredApiKey)) {
    const role = getConfiguredStaffRole();
    return {
      actorId: 'mcp-bootstrap-agent',
      actorName: 'MCP Emergency Bootstrap Agent',
      role,
      scopes: defaultScopesForRole(role),
      authenticated: true,
      authSource: 'mcp_api_key'
    };
  }

  // 4. Explicit client portal token header (restricted exclusively to apex_portal_summary)
  if (portalTokenHeader) {
    return {
      actorId: 'client-portal-viewer',
      actorName: 'Client Portal Viewer',
      role: 'client',
      scopes: ['read_portal'],
      authenticated: true,
      authSource: 'client_portal',
      portalToken: portalTokenHeader
    };
  }

  return {
    actorId: 'anonymous',
    actorName: 'Anonymous',
    role: 'client',
    scopes: [],
    authenticated: false,
    authSource: 'anonymous'
  };
}
