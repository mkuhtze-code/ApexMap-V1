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
  signInWithSupabaseGoogle,
  signOutSupabase,
  supabase
} from '../lib/supabase';
import { ensureUserProfileFromAuth } from '../lib/projectsRepository';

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
  isAuthReady: boolean;
  isLocalFallbackMode: boolean;
  setDemoRole: (role: AppRoleName) => void;
  connectSupabaseGoogle: () => Promise<{ error: string | null }>;
  updateOwnProfile: (updates: { fullName?: string }) => Promise<{ ok: boolean; error?: string }>;
  signOutAll: () => Promise<void>;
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
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString()
};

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

    const syncSession = async (user: SupabaseUser | null) => {
      if (cancelled) return;
      setSupabaseUser(user);
      if (user) {
        const resolved = await ensureUserProfileFromAuth({
          id: user.id,
          email: user.email,
          user_metadata: user.user_metadata
        });
        if (!cancelled) {
          setProfile(resolved);
          setIsAuthReady(true);
        }
      } else {
        setProfile(null);
        setIsAuthReady(true);
      }
    };

    supabase.auth.getSession().then(({ data }) => {
      syncSession(data.session?.user ?? null);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      syncSession(session?.user ?? null);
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

  const isLocalFallbackMode = !isSupabaseConfigured || !supabaseUser;
  const activeRole: AppRoleName = isLocalFallbackMode
    ? demoRole
    : profile?.role_default || 'client';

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
        isAuthReady,
        isLocalFallbackMode,
        setDemoRole,
        connectSupabaseGoogle,
        updateOwnProfile,
        signOutAll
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
