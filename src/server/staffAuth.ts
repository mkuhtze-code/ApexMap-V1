import type express from 'express';
import { createClient } from '@supabase/supabase-js';
import { isValidAppRole } from '../lib/authority';
import {
  normalizeAuthorityOverrides,
  resolveAuthority,
  type TeamAuthority,
  type TeamAuthorityOverrides
} from '../lib/teamAuthority';
import { STAFF_ROLES } from '../mcp/types';
import type { AppRoleName, Database } from '../types/database';

export interface StaffActor {
  id: string;
  name: string;
  role: AppRoleName;
  mode: 'supabase' | 'local';
  authority: TeamAuthority;
  authorityOverrides: TeamAuthorityOverrides;
}

export type StaffAuthResult =
  | { ok: true; actor: StaffActor }
  | { ok: false; reason: string };

/** True on a deployed app, where the local admin fallback must never run. */
export function isProductionRuntime(): boolean {
  const vercelEnv = (process.env.VERCEL_ENV || '').trim().toLowerCase();
  const nodeEnv = (process.env.NODE_ENV || '').trim().toLowerCase();
  return (
    nodeEnv === 'production' ||
    vercelEnv === 'production' ||
    vercelEnv === 'preview' ||
    Boolean(process.env.VERCEL) ||
    Boolean(process.env.NETLIFY) ||
    Boolean(process.env.RENDER) ||
    (process.env.APP_ENV || '').trim().toLowerCase() === 'production'
  );
}

export function isStaffAuthConfigured(): boolean {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const key = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  return Boolean(
    url &&
      key &&
      url.startsWith('http') &&
      !url.startsWith('MY_') &&
      !key.startsWith('MY_')
  );
}

/**
 * Staff-only routes use this check.
 *
 * When Supabase is configured, the caller must send a signed-in staff token.
 * When it is not configured, the app runs in local single-user mode, so the
 * route stays open for local development. That fallback is refused in a
 * production or hosted runtime.
 */
export async function requireStaffActor(req: express.Request): Promise<StaffAuthResult> {
  if (!isStaffAuthConfigured()) {
    if (isProductionRuntime()) {
      return { ok: false, reason: 'Staff sign-in is not configured.' };
    }
    return {
      ok: true,
      actor: {
        id: 'local-staff',
        name: 'Local staff',
        role: 'admin',
        mode: 'local',
        authority: resolveAuthority('admin', null),
        authorityOverrides: {}
      }
    };
  }

  const authHeader =
    typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer) {
    return { ok: false, reason: 'Sign in with a staff account to continue.' };
  }

  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const key = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();

  try {
    const client = createClient<Database>(url, key, {
      auth: { persistSession: false, autoRefreshToken: false }
    });

    const { data: userRes, error: userError } = await client.auth.getUser(bearer);
    if (userError || !userRes?.user) {
      return { ok: false, reason: 'Your session has expired. Sign in again.' };
    }

    const { data: profile, error: profileError } = await client
      .from('profiles')
      .select('id, full_name, email, role_default, is_active, authority_overrides')
      .eq('id', userRes.user.id)
      .maybeSingle();

    if (profileError || !profile || !profile.is_active) {
      return { ok: false, reason: 'This account is not an active staff account.' };
    }

    const role: AppRoleName = isValidAppRole(profile.role_default)
      ? profile.role_default
      : 'client';
    if (!STAFF_ROLES.includes(role)) {
      return { ok: false, reason: 'This account does not have staff access.' };
    }

    const authorityOverrides = normalizeAuthorityOverrides(profile.authority_overrides);
    return {
      ok: true,
      actor: {
        id: profile.id,
        name: profile.full_name || profile.email || 'Staff',
        role,
        mode: 'supabase',
        authority: resolveAuthority(role, authorityOverrides),
        authorityOverrides
      }
    };
  } catch {
    return { ok: false, reason: 'Staff sign-in could not be checked.' };
  }
}
