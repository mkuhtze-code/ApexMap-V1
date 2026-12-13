import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { Database } from '../types/database';

function getEnvVar(key: string): string {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return (metaEnv?.[key] || '').trim();
  } catch {
    return '';
  }
}

const supabaseUrl = getEnvVar('VITE_SUPABASE_URL');
const supabaseAnonKey = getEnvVar('VITE_SUPABASE_ANON_KEY');

function isConfiguredValue(val: string, placeholderPrefix: string): boolean {
  return Boolean(val) && !val.startsWith(placeholderPrefix);
}

export const isSupabaseConfigured: boolean =
  isConfiguredValue(supabaseUrl, 'MY_') &&
  isConfiguredValue(supabaseAnonKey, 'MY_') &&
  supabaseUrl.startsWith('http');

export const supabase: SupabaseClient<Database> | null = isSupabaseConfigured
  ? createClient<Database>(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    })
  : null;

export async function signInWithSupabaseGoogle(): Promise<{ error: string | null }> {
  if (!supabase) {
    return { error: 'Supabase is not configured in environment variables.' };
  }
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined
    }
  });
  return { error: error ? error.message : null };
}

export async function signOutSupabase(): Promise<void> {
  if (!supabase) return;
  await supabase.auth.signOut();
}
