import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  LockKeyhole,
  LogIn,
  Mail,
  ShieldCheck,
  UserPlus
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ROLE_LABELS } from '../lib/authority';
import { ArchtechLogo } from './ArchtechLogo';
import { GoogleSignInButton } from './GoogleSignInButton';

type AuthMode = 'sign_in' | 'sign_up' | 'forgot' | 'set_password';

interface AuthPageProps {
  /** Called after a successful sign-in or when the user returns to the workspace. */
  onDone?: () => void;
}

const MIN_PASSWORD_LENGTH = 8;

const FIELD_CLASS =
  'w-full px-3 py-2 text-xs bg-white border border-slate-200 focus:border-slate-900 rounded-lg text-slate-900 focus:outline-none';
const LABEL_CLASS = 'block text-xs font-semibold text-slate-700 mb-1';
const PRIMARY_BUTTON_CLASS =
  'w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap';
const LINK_BUTTON_CLASS =
  'text-xs font-semibold text-sky-700 hover:text-sky-800 cursor-pointer whitespace-nowrap';

const MODE_TITLES: Record<AuthMode, { title: string; subtitle: string }> = {
  sign_in: {
    title: 'Sign in',
    subtitle: 'Use your work email and password to open the workspace database.'
  },
  sign_up: {
    title: 'Create an account',
    subtitle: 'Set up an email and password for this workspace.'
  },
  forgot: {
    title: 'Reset your password',
    subtitle: 'We will email you a link to set a new password.'
  },
  set_password: {
    title: 'Set a new password',
    subtitle: 'Choose a new password for your account.'
  }
};

function friendlyAuthError(message: string | undefined, _mode: AuthMode): string {
  if (!message) return 'Something went wrong. Try again.';
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Email or password is not correct. If you just signed up, open the confirmation email first.';
  }
  if (lower.includes('email not confirmed')) {
    return 'This email is not confirmed yet. Open the confirmation email, then sign in.';
  }
  if (lower.includes('already registered')) {
    return 'An account already exists for this email. Sign in instead, or reset the password.';
  }
  if (lower.includes('rate limit') || lower.includes('too many')) {
    return 'Too many attempts. Wait a minute, then try again.';
  }
  return message;
}

export const AuthPage: React.FC<AuthPageProps> = ({ onDone }) => {
  const {
    supabaseConfigured,
    supabaseUser,
    profile,
    activeRole,
    passwordRecovery,
    clearPasswordRecovery,
    signInWithEmail,
    signUpWithEmail,
    requestPasswordReset,
    updatePassword,
    connectSupabaseGoogle,
    signOutAll
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>(passwordRecovery ? 'set_password' : 'sign_in');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // A recovery link opens this screen in "set a new password" mode.
  useEffect(() => {
    if (passwordRecovery) {
      setMode('set_password');
      setError(null);
      setNotice(null);
    }
  }, [passwordRecovery]);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setNotice(null);
    setPassword('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);

    const cleanEmail = email.trim().toLowerCase();
    if (mode !== 'set_password' && !cleanEmail) {
      setError('Enter your email address.');
      return;
    }
    if (mode !== 'forgot' && password.length < MIN_PASSWORD_LENGTH) {
      setError(`Use at least ${MIN_PASSWORD_LENGTH} characters for the password.`);
      return;
    }

    setBusy(true);
    try {
      if (mode === 'sign_in') {
        const res = await signInWithEmail({ email: cleanEmail, password });
        if (!res.ok) {
          setError(friendlyAuthError(res.error, mode));
          return;
        }
        setPassword('');
        onDone?.();
        return;
      }

      if (mode === 'sign_up') {
        const res = await signUpWithEmail({ email: cleanEmail, password, fullName });
        if (!res.ok) {
          setError(friendlyAuthError(res.error, mode));
          return;
        }
        setPassword('');
        if (res.needsEmailConfirmation) {
          setMode('sign_in');
          setNotice(
            `Account created. Open the confirmation email sent to ${cleanEmail}, then sign in here.`
          );
        } else {
          setNotice('Account created and signed in.');
          onDone?.();
        }
        return;
      }

      if (mode === 'forgot') {
        const res = await requestPasswordReset(cleanEmail);
        if (!res.ok) {
          setError(friendlyAuthError(res.error, mode));
          return;
        }
        setNotice(
          `If an account exists for ${cleanEmail}, a password reset link is on its way. Open the link to set a new password.`
        );
        return;
      }

      const res = await updatePassword(password);
      if (!res.ok) {
        setError(friendlyAuthError(res.error, mode));
        return;
      }
      clearPasswordRecovery();
      await signOutAll();
      setPassword('');
      setMode('sign_in');
      setNotice('Password updated. Sign in with your new password.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    setNotice(null);
    const res = await connectSupabaseGoogle();
    if (res.error) {
      setError('Google sign-in is not available right now. Use your email and password.');
    }
  };

  const handleSignOut = async () => {
    await signOutAll();
    setMode('sign_in');
    setPassword('');
    setNotice('Signed out. Your session has ended.');
  };

  const meta = MODE_TITLES[mode];
  const signedIn = Boolean(supabaseUser) && mode !== 'set_password';
  const displayEmail = supabaseUser?.email || profile?.email || '';

  return (
    <div className="mx-auto w-full max-w-md space-y-5 pb-8">
      {/* Brand */}
      <div className="flex flex-col items-center gap-2 text-center">
        <ArchtechLogo variant="light" className="h-9 w-auto max-w-[220px]" />
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
          Archtech Workspace
        </p>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <header className="space-y-1">
          <div className="flex items-center gap-2">
            {mode === 'sign_up' ? (
              <UserPlus className="w-4 h-4 text-slate-600" />
            ) : mode === 'forgot' || mode === 'set_password' ? (
              <KeyRound className="w-4 h-4 text-slate-600" />
            ) : (
              <LogIn className="w-4 h-4 text-slate-600" />
            )}
            <h1 className="text-base font-bold text-slate-900">{meta.title}</h1>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">{meta.subtitle}</p>
        </header>

        {!supabaseConfigured && (
          <div className="flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2.5 text-[11px] text-amber-800">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              Sign-in needs VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY. Until then the app runs
              in local preview mode.
            </span>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-lg bg-rose-50 border border-rose-200 px-3 py-2.5 text-[11px] text-rose-700">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="flex items-start gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2.5 text-[11px] text-emerald-800">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}

        {signedIn ? (
          <div className="space-y-4">
            <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-3 text-xs">
              <div className="font-semibold text-slate-900">You are signed in</div>
              <div className="text-slate-500 mt-0.5 break-all">{displayEmail}</div>
              <div className="text-slate-500 mt-0.5">{ROLE_LABELS[activeRole]}</div>
            </div>
            <div className="flex flex-col gap-2">
              <button type="button" onClick={() => onDone?.()} className={PRIMARY_BUTTON_CLASS}>
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to workspace</span>
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Sign out</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {mode === 'sign_up' && (
              <div>
                <label className={LABEL_CLASS} htmlFor="auth-full-name">
                  Full name
                </label>
                <input
                  id="auth-full-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your full name"
                  autoComplete="name"
                  className={FIELD_CLASS}
                />
              </div>
            )}

            {mode !== 'set_password' && (
              <div>
                <label className={LABEL_CLASS} htmlFor="auth-email">
                  Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.co.nz"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  className={FIELD_CLASS}
                />
              </div>
            )}

            {mode !== 'forgot' && (
              <div>
                <label className={LABEL_CLASS} htmlFor="auth-password">
                  {mode === 'set_password' ? 'New password' : 'Password'}
                </label>
                <input
                  id="auth-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
                  autoComplete={mode === 'sign_in' ? 'current-password' : 'new-password'}
                  className={FIELD_CLASS}
                />
                {mode === 'sign_up' && (
                  <p className="text-[11px] text-slate-400 mt-1">
                    Use at least {MIN_PASSWORD_LENGTH} characters.
                  </p>
                )}
              </div>
            )}

            <button type="submit" disabled={busy} className={PRIMARY_BUTTON_CLASS}>
              {mode === 'sign_in' && (
                <>
                  <LockKeyhole className="w-3.5 h-3.5" />
                  <span>{busy ? 'Signing in...' : 'Sign in'}</span>
                </>
              )}
              {mode === 'sign_up' && (
                <>
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{busy ? 'Creating account...' : 'Create account'}</span>
                </>
              )}
              {mode === 'forgot' && (
                <>
                  <Mail className="w-3.5 h-3.5" />
                  <span>{busy ? 'Sending link...' : 'Send reset link'}</span>
                </>
              )}
              {mode === 'set_password' && (
                <>
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{busy ? 'Saving password...' : 'Save new password'}</span>
                </>
              )}
            </button>

            {mode === 'sign_in' && (
              <div className="flex items-center justify-between gap-2 text-xs">
                <button type="button" onClick={() => switchMode('sign_up')} className={LINK_BUTTON_CLASS}>
                  Create account
                </button>
                <button type="button" onClick={() => switchMode('forgot')} className={LINK_BUTTON_CLASS}>
                  Forgot password?
                </button>
              </div>
            )}

            {mode === 'sign_up' && (
              <div className="text-xs">
                <button type="button" onClick={() => switchMode('sign_in')} className={LINK_BUTTON_CLASS}>
                  I already have an account
                </button>
              </div>
            )}

            {mode === 'forgot' && (
              <div className="text-xs">
                <button type="button" onClick={() => switchMode('sign_in')} className={LINK_BUTTON_CLASS}>
                  Back to sign in
                </button>
              </div>
            )}

            {(mode === 'sign_in' || mode === 'sign_up') && supabaseConfigured && (
              <div className="pt-1 border-t border-slate-100 space-y-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 pt-2">
                  Optional
                </p>
                <GoogleSignInButton
                  compact
                  label="Sign in with Google"
                  onClick={handleGoogle}
                />
              </div>
            )}
          </form>
        )}
      </section>

      {onDone && (
        <button
          type="button"
          onClick={() => onDone()}
          className="mx-auto flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 hover:text-slate-700 cursor-pointer"
        >
          <ArrowLeft className="w-3 h-3" />
          <span>Continue without signing in (local preview)</span>
        </button>
      )}
    </div>
  );
};
