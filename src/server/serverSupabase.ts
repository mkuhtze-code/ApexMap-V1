import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../types/database';

let cached: SupabaseClient<Database> | null | undefined;

/**
 * Server-only Supabase client. It uses the service role key, so it must never
 * be imported into browser code.
 */
export function getServerSupabaseAdmin(): SupabaseClient<Database> | null {
  if (cached !== undefined) return cached;

  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  if (
    !url ||
    !serviceKey ||
    url.startsWith('MY_') ||
    serviceKey.startsWith('MY_') ||
    !url.startsWith('http')
  ) {
    cached = null;
    return cached;
  }

  cached = createClient<Database>(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  return cached;
}
