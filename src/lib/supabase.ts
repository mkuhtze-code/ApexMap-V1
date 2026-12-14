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

export interface EmailSignUpResult {
  error: string | null;
  needsEmailConfirmation: boolean;
}

/**
 * Create an email + password account.
 *
 * When the Supabase project requires email confirmation, no session is returned
 * until the user opens the confirmation link. In that case the caller shows a
 * "check your email" message instead of signing the user in.
 */
export async function signUpWithSupabaseEmail(opts: {
  email: string;
  password: string;
  fullName?: string;
}): Promise<EmailSignUpResult> {
  if (!supabase) {
    return {
      error: 'Supabase is not configured in environment variables.',
      needsEmailConfirmation: false
    };
  }
  const { data, error } = await supabase.auth.signUp({
    email: opts.email.trim().toLowerCase(),
    password: opts.password,
    options: {
      emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
      data: {
        full_name: opts.fullName?.trim() || undefined
      }
    }
  });
  if (error) {
    return { error: error.message, needsEmailConfirmation: false };
  }
  return { error: null, needsEmailConfirmation: !data.session };
}

export async function signInWithSupabaseEmail(opts: {
  email: string;
  password: string;
}): Promise<{ error: string | null }> {
  if (!supabase) {
    return { error: 'Supabase is not configured in environment variables.' };
  }
  const { error } = await supabase.auth.signInWithPassword({
    email: opts.email.trim().toLowerCase(),
    password: opts.password
  });
  return { error: error ? error.message : null };
}

/** Send a new confirmation email for an account that has not confirmed its email yet. */
export async function resendSupabaseConfirmationEmail(
  email: string
): Promise<{ error: string | null }> {
  if (!supabase) {
    return { error: 'Supabase is not configured in environment variables.' };
  }
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: email.trim().toLowerCase(),
    options: {
      emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined
    }
  });
  return { error: error ? error.message : null };
}

/**
 * Send a password reset email. The link returns to this app with ?auth=recovery,
 * which opens the "set a new password" form.
 */
export async function requestSupabasePasswordReset(
  email: string
): Promise<{ error: string | null }> {
  if (!supabase) {
    return { error: 'Supabase is not configured in environment variables.' };
  }
  const redirectTo =
    typeof window !== 'undefined' ? `${window.location.origin}/?auth=recovery` : undefined;
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
    redirectTo
  });
  return { error: error ? error.message : null };
}

/** Set a new password for the signed-in user, including a password recovery session. */
export async function updateSupabasePassword(
  newPassword: string
): Promise<{ error: string | null }> {
  if (!supabase) {
    return { error: 'Supabase is not configured in environment variables.' };
  }
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  return { error: error ? error.message : null };
}

export async function signOutSupabase(): Promise<void> {
  if (!supabase) return;
  try {
    await supabase.auth.signOut();
  } catch {
    // The local session is still cleared below, so the app returns to signed out.
  }
}
