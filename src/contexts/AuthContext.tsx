import React, { createContext, useContext, useEffect, useState } from 'react';
import { User as FirebaseUser } from 'firebase/auth';
import { User as SupabaseUser } from '@supabase/supabase-js';
import { AppRoleName, ProfileRow } from '../types/database';
import {
  clearGoogleDriveAccessToken,
  getGoogleDriveAccessToken,
  initGoogleAuth,
  signInWithGoogle,
  signOutGoogle
} from '../lib/googleAuth';
import {
  isSupabaseConfigured,
  requestSupabasePasswordReset,
  resendSupabaseConfirmationEmail,
  signInWithSupabaseEmail,
  signInWithSupabaseGoogle,
  signOutSupabase,
  signUpWithSupabaseEmail,
  supabase,
  updateSupabasePassword
} from '../lib/supabase';
import { ensureUserProfileFromAuth } from '../lib/projectsRepository';
import {
  normalizeAuthorityOverrides,
  TeamAuthorityOverrides
} from '../lib/teamAuthority';
import { claimStaffInvite, touchStaffSignIn } from '../lib/staffInvites';

interface AuthContextValue {
  // Google Drive Auth (Firebase GoogleAuthProvider)
  googleUser: FirebaseUser | null;
  driveConnected: boolean;
  needsDriveAuth: boolean;
  isSigningInGoogle: boolean;
  driveAuthError: string | null;
  connectGoogleDrive: () => Promise<boolean>;
  disconnectGoogleDrive: () => Promise<void>;
  markDriveAuthNeeded: () => void;

  // Supabase Auth & Operational Profile
  supabaseConfigured: boolean;
  supabaseUser: SupabaseUser | null;
  profile: ProfileRow | null;
  activeRole: AppRoleName;
  authorityOverrides: TeamAuthorityOverrides;
  isAuthReady: boolean;
  isLocalFallbackMode: boolean;
  setDemoRole: (role: AppRoleName) => void;
  connectSupabaseGoogle: () => Promise<{ error: string | null }>;
  updateOwnProfile: (updates: { fullName?: string }) => Promise<{ ok: boolean; error?: string }>;
  signOutAll: () => Promise<void>;

  // Email + password auth
  signUpWithEmail: typeof signUpWithSupabaseEmail;
  signInWithEmail: typeof signInWithSupabaseEmail;
  requestPasswordReset: typeof requestSupabasePasswordReset;
  updatePassword: typeof updateSupabasePassword;
  resendConfirmationEmail: typeof resendSupabaseConfirmationEmail;
  passwordRecovery: boolean;
  clearPasswordRecovery: () => void;
  /** Message to show on the sign-in screen, such as after a password reset. */
  signInNotice: string | null;
  setSignInNotice: (notice: string | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const LOCAL_PROFILE_STORAGE_KEY = 'archtech_local_profile_v1';

const LOCAL_FALLBACK_PROFILE: ProfileRow = {
  id: 'local-operator',
  full_name: 'Marcus Kuhtze',
  email: 'marcus@archtech.co.nz',
  avatar_url: null,
  role_default: 'admin',
  is_active: true,
  phone: null,
  lbp_number: null,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString()
};

/**
 * Build a profile straight from the auth user. Used when the profiles table or
 * its sync trigger is not available yet, so sign-in still works before the
 * database migration has run.
 */
function buildProfileFromAuthUser(user: SupabaseUser): ProfileRow {
  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  const metaName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    '';
  const emailName = user.email ? user.email.split('@')[0] : '';
  const now = new Date().toISOString();
  return {
    id: user.id,
    full_name: metaName || emailName || 'Archtech User',
    email: user.email || '',
    avatar_url:
      (typeof meta.avatar_url === 'string' && meta.avatar_url) ||
      (typeof meta.picture === 'string' && meta.picture) ||
      null,
    role_default: 'client',
    is_active: true,
    phone: null,
    lbp_number: null,
    created_at: now,
    updated_at: now
  };
}

/** True when the browser was opened from a password recovery link. */
function isPasswordRecoveryUrl(): boolean {
  if (typeof window === 'undefined') return false;
  if (new URLSearchParams(window.location.search).get('auth') === 'recovery') return true;
  // Supabase puts the recovery token in the hash, also when it falls back to the Site URL.
  return window.location.hash.includes('type=recovery');
}

function readLocalFallbackProfile(): ProfileRow {
  if (typeof localStorage === 'undefined') return LOCAL_FALLBACK_PROFILE;
  try {
    const raw = localStorage.getItem(LOCAL_PROFILE_STORAGE_KEY);
    if (!raw) return LOCAL_FALLBACK_PROFILE;
    const parsed = JSON.parse(raw) as Partial<ProfileRow>;
    return {
      ...LOCAL_FALLBACK_PROFILE,
      full_name:
        typeof parsed.full_name === 'string' && parsed.full_name.trim()
          ? parsed.full_name.trim()
          : LOCAL_FALLBACK_PROFILE.full_name,
      email:
        typeof parsed.email === 'string' && parsed.email.trim()
          ? parsed.email.trim()
          : LOCAL_FALLBACK_PROFILE.email,
      updated_at: parsed.updated_at || LOCAL_FALLBACK_PROFILE.updated_at
    };
  } catch {
    return LOCAL_FALLBACK_PROFILE;
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [googleUser, setGoogleUser] = useState<FirebaseUser | null>(null);
  const [driveConnected, setDriveConnected] = useState<boolean>(
    Boolean(getGoogleDriveAccessToken())
  );
  const [needsDriveAuth, setNeedsDriveAuth] = useState<boolean>(
    !getGoogleDriveAccessToken()
  );
  const [isSigningInGoogle, setIsSigningInGoogle] = useState(false);
  const [driveAuthError, setDriveAuthError] = useState<string | null>(null);

  const [supabaseUser, setSupabaseUser] = useState<SupabaseUser | null>(null);
  const [localFallbackProfile, setLocalFallbackProfile] = useState<ProfileRow>(() =>
    readLocalFallbackProfile()
  );
  const [profile, setProfile] = useState<ProfileRow | null>(
    isSupabaseConfigured ? null : readLocalFallbackProfile()
  );
  const [demoRole, setDemoRoleState] = useState<AppRoleName>('admin');
  const [isAuthReady, setIsAuthReady] = useState<boolean>(!isSupabaseConfigured);
  const [passwordRecovery, setPasswordRecovery] = useState<boolean>(() =>
    isPasswordRecoveryUrl()
  );
  const [signInNotice, setSignInNotice] = useState<string | null>(null);

  // Initialize Firebase Google Drive auth listener
  useEffect(() => {
    const unsubscribe = initGoogleAuth(
      (user) => {
        setGoogleUser(user);
        setDriveConnected(true);
        setNeedsDriveAuth(false);
      },
      (user) => {
        setGoogleUser(user);
        setDriveConnected(false);
        setNeedsDriveAuth(true);
      }
    );
    return () => unsubscribe();
  }, []);

  // Initialize Supabase session listener if configured
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setIsAuthReady(true);
      return;
    }

    let cancelled = false;

    const syncSession = async (user: SupabaseUser | null, event?: string) => {
      if (cancelled) return;
      setSupabaseUser(user);
      if (user) {
        let resolved = await ensureUserProfileFromAuth({
          id: user.id,
          email: user.email,
          user_metadata: user.user_metadata
        });

        const recordSignIn = event === 'SIGNED_IN' || event === 'INITIAL_SESSION';
        if (recordSignIn) {
          // Claim an invite only after the person has a confirmed session.
          const claim = await claimStaffInvite();
          if (claim.claimed && supabase) {
            const { data: refreshed } = await supabase
              .from('profiles')
              .select('*')
              .eq('id', user.id)
              .maybeSingle();
            if (refreshed) resolved = refreshed as ProfileRow;
          }
          await touchStaffSignIn();
        }

        if (!cancelled) {
          setProfile(resolved ?? buildProfileFromAuthUser(user));
          setIsAuthReady(true);
        }
      } else {
        setProfile(null);
        setIsAuthReady(true);
      }
    };

    // Listen before the first session read, so the PASSWORD_RECOVERY event is not missed.
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecovery(true);
      }
      // Do not clear recovery on SIGNED_OUT: Supabase emits it when a recovery
      // link has no valid token, and the user still needs the set-password screen.
      syncSession(session?.user ?? null, event);
    });

    supabase.auth.getSession().then(({ data }) => {
      syncSession(data.session?.user ?? null, 'INITIAL_SESSION');
    });

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  const connectGoogleDrive = async (): Promise<boolean> => {
    setIsSigningInGoogle(true);
    setDriveAuthError(null);
    try {
      const result = await signInWithGoogle();
      setGoogleUser(result.user);
      setDriveConnected(true);
      setNeedsDriveAuth(false);
      return true;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.';
      setDriveAuthError(message);
      setDriveConnected(false);
      setNeedsDriveAuth(true);
      return false;
    } finally {
      setIsSigningInGoogle(false);
    }
  };

  const disconnectGoogleDrive = async (): Promise<void> => {
    await signOutGoogle();
    setGoogleUser(null);
    setDriveConnected(false);
    setNeedsDriveAuth(true);
  };

  const markDriveAuthNeeded = () => {
    clearGoogleDriveAccessToken();
    setDriveConnected(false);
    setNeedsDriveAuth(true);
  };

  const connectSupabaseGoogle = async () => {
    return signInWithSupabaseGoogle();
  };

  const clearPasswordRecovery = () => {
    setPasswordRecovery(false);
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('auth') === 'recovery') {
      url.searchParams.delete('auth');
      window.history.replaceState({}, '', url.toString());
    }
  };

  const isLocalFallbackMode = !isSupabaseConfigured || !supabaseUser;
  const activeRole: AppRoleName = isLocalFallbackMode
    ? demoRole
    : profile?.role_default || 'client';

  const authorityOverrides: TeamAuthorityOverrides = isLocalFallbackMode
    ? {}
    : normalizeAuthorityOverrides(profile?.authority_overrides);

  const setDemoRole = (role: AppRoleName) => {
    if (isLocalFallbackMode) {
      setDemoRoleState(role);
    }
  };

  const updateOwnProfile = async (updates: {
    fullName?: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    const cleanName = updates.fullName?.trim();
    if (updates.fullName !== undefined && !cleanName) {
      return { ok: false, error: 'Full name cannot be empty.' };
    }

    if (isSupabaseConfigured && supabase && supabaseUser) {
      const { data, error } = await supabase
        .from('profiles')
        .update({
          ...(cleanName ? { full_name: cleanName } : {})
        })
        .eq('id', supabaseUser.id)
        .select('*')
        .single();

      if (error || !data) {
        return { ok: false, error: error?.message || 'Unable to save profile update.' };
      }
      setProfile(data as ProfileRow);
      return { ok: true };
    }

    const nextLocal: ProfileRow = {
      ...localFallbackProfile,
      ...(cleanName ? { full_name: cleanName } : {}),
      updated_at: new Date().toISOString()
    };
    setLocalFallbackProfile(nextLocal);
    if (!isSupabaseConfigured) {
      setProfile(nextLocal);
    }
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(LOCAL_PROFILE_STORAGE_KEY, JSON.stringify(nextLocal));
      } catch {
        // ignore quota error
      }
    }
    return { ok: true };
  };

  const signOutAll = async () => {
    setPasswordRecovery(false);
    await Promise.all([disconnectGoogleDrive(), signOutSupabase()]);
    if (!isSupabaseConfigured) {
      setProfile(localFallbackProfile);
    } else {
      setProfile(null);
      setSupabaseUser(null);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        googleUser,
        driveConnected,
        needsDriveAuth,
        isSigningInGoogle,
        driveAuthError,
        connectGoogleDrive,
        disconnectGoogleDrive,
        markDriveAuthNeeded,
        supabaseConfigured: isSupabaseConfigured,
        supabaseUser,
        profile:
          profile ||
          (isLocalFallbackMode
            ? { ...localFallbackProfile, role_default: demoRole }
            : null),
        activeRole,
        authorityOverrides,
        isAuthReady,
        isLocalFallbackMode,
        setDemoRole,
        connectSupabaseGoogle,
        updateOwnProfile,
        signOutAll,
        signUpWithEmail: signUpWithSupabaseEmail,
        signInWithEmail: signInWithSupabaseEmail,
        requestPasswordReset: requestSupabasePasswordReset,
        updatePassword: updateSupabasePassword,
        resendConfirmationEmail: resendSupabaseConfirmationEmail,
        passwordRecovery,
        clearPasswordRecovery,
        signInNotice,
        setSignInNotice
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
