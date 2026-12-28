import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  LogIn,
  Mail,
  ShieldCheck,
  UserPlus
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ROLE_LABELS } from '../lib/authority';
import { prefillStaffInvite } from '../lib/staffInvites';
import { ArchtechLogo } from './ArchtechLogo';
import { GoogleSignInButton } from './GoogleSignInButton';
import { Button, Card, Input } from '../ui/primitives';

type AuthMode = 'sign_in' | 'sign_up' | 'forgot' | 'set_password';

interface AuthPageProps {
  /** Called after a successful sign-in or when the user returns to the workspace. */
  onDone?: () => void;
}

const MIN_PASSWORD_LENGTH = 8;

const LABEL_CLASS = 'block text-xs font-semibold text-ink-2 mb-1';
const LINK_BUTTON_CLASS =
  'inline-flex min-h-11 items-center px-1 text-xs font-semibold text-cobalt hover:text-cobalt-hover cursor-pointer whitespace-nowrap md:min-h-0';

const MODE_META: Record<
  AuthMode,
  {
    title: string;
    subtitle: string;
    submit: string;
    busy: string;
    icon: React.FC<{ className?: string }>;
  }
> = {
  sign_in: {
    title: 'Sign in',
    subtitle: 'Use your work email and password to open the workspace database.',
    submit: 'Sign in',
    busy: 'Signing in...',
    icon: LogIn
  },
  sign_up: {
    title: 'Create an account',
    subtitle: 'Set up an email and password for this workspace.',
    submit: 'Create account',
    busy: 'Creating account...',
    icon: UserPlus
  },
  forgot: {
    title: 'Reset your password',
    subtitle: 'We will email you a link to set a new password.',
    submit: 'Send reset link',
    busy: 'Sending link...',
    icon: Mail
  },
  set_password: {
    title: 'Set a new password',
    subtitle: 'Choose a new password for your account.',
    submit: 'Save new password',
    busy: 'Saving password...',
    icon: ShieldCheck
  }
};

function friendlyAuthError(message: string | undefined): string {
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
  if (lower.includes('security purposes') || lower.includes('only request this after')) {
    return 'Wait a minute before you ask for another confirmation email.';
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
    signInNotice,
    setSignInNotice,
    signInWithEmail,
    signUpWithEmail,
    requestPasswordReset,
    updatePassword,
    resendConfirmationEmail,
    connectSupabaseGoogle,
    signOutAll
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>(passwordRecovery ? 'set_password' : 'sign_in');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(() =>
    passwordRecovery ? null : signInNotice
  );
  const [needsConfirmation, setNeedsConfirmation] = useState(false);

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
    setSignInNotice(null);
    setNeedsConfirmation(false);
    setPassword('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);
    setSignInNotice(null);
    setNeedsConfirmation(false);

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
        if (res.error) {
          setNeedsConfirmation(res.error.toLowerCase().includes('email not confirmed'));
          setError(friendlyAuthError(res.error));
          return;
        }
        setPassword('');
        onDone?.();
      } else if (mode === 'sign_up') {
        const res = await signUpWithEmail({ email: cleanEmail, password, fullName });
        if (res.error) {
          setError(friendlyAuthError(res.error));
          return;
        }
        setPassword('');
        if (res.needsEmailConfirmation) {
          setMode('sign_in');
          setNotice(
            `Account created. Open the confirmation email sent to ${cleanEmail}, then sign in here.`
          );
        } else {
          onDone?.();
        }
      } else if (mode === 'forgot') {
        const res = await requestPasswordReset(cleanEmail);
        if (res.error) {
          setError(friendlyAuthError(res.error));
          return;
        }
        setNotice(
          `If an account exists for ${cleanEmail}, a password reset link is on its way. Open the link to set a new password.`
        );
      } else {
        const res = await updatePassword(password);
        if (res.error) {
          setError(friendlyAuthError(res.error));
          return;
        }
        // The recovery screen unmounts when recovery clears, so keep the message
        // in the context for the sign-in screen that replaces it.
        setSignInNotice('Password updated. Sign in with your new password.');
        clearPasswordRecovery();
        await signOutAll();
        setPassword('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleEmailBlur = async () => {
    if (mode !== 'sign_up') return;
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) return;
    const invite = await prefillStaffInvite(cleanEmail);
    if (!invite) return;
    if (!fullName.trim() && invite.fullName) {
      setFullName(invite.fullName);
    }
    setNotice(
      `Invite found for ${invite.fullName || cleanEmail}. Create your account with this email, then sign in.`
    );
  };

  const handleResendConfirmation = async () => {
    if (busy) return;
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setError('Enter your email address, then ask for a new confirmation email.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await resendConfirmationEmail(cleanEmail);
      if (res.error) {
        setError(friendlyAuthError(res.error));
        return;
      }
      setNeedsConfirmation(false);
      setNotice(
        `Confirmation email sent to ${cleanEmail}. Open the link in that email, then sign in here.`
      );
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
    setSignInNotice(null);
    setNotice('Signed out. Your session has ended.');
  };

  const meta = MODE_META[mode];
  const ModeIcon = meta.icon;
  const signedIn = Boolean(supabaseUser) && mode !== 'set_password';
  const displayEmail = supabaseUser?.email || profile?.email || '';

  return (
    <div
      className="mx-auto w-full max-w-md space-y-5 pb-8 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_summary]:min-h-11 max-lg:[&_summary]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11"
      data-testid="auth-page"
    >
      <div className="flex flex-col items-center gap-2 text-center">
        <ArchtechLogo variant="light" className="h-9 w-auto max-w-[220px]" />
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
          Archtech Workspace
        </p>
      </div>

      <Card className="space-y-5 p-5 sm:p-6">
        <header className="space-y-1">
          <div className="flex items-center gap-2">
            <ModeIcon className="w-4 h-4 text-ink-2" />
            <h1 className="text-base font-bold text-ink">{meta.title}</h1>
          </div>
          <p className="text-xs text-muted leading-relaxed">{meta.subtitle}</p>
        </header>

        {!supabaseConfigured && (
          <div role="status" className="flex items-start gap-2 rounded-lg bg-warning-tint border border-warning/30 px-3 py-2.5 text-xs text-warning">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              Sign-in needs VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY. Until then the app runs
              in local preview mode.
            </span>
          </div>
        )}

        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-lg bg-danger-tint border border-danger/30 px-3 py-2.5 text-xs text-danger">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {mode === 'sign_in' && needsConfirmation && !signedIn && (
          <Button
            type="button"
            variant="secondary"
            fullWidth
            loading={busy}
            loadingLabel="Sending email..."
            onClick={handleResendConfirmation}
          >
            <Mail className="h-4 w-4" />
            <span>Resend confirmation email</span>
          </Button>
        )}

        {notice && (
          <div role="status" className="flex items-start gap-2 rounded-lg bg-success-tint border border-success/30 px-3 py-2.5 text-xs text-success">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}

        {signedIn ? (
          <div className="space-y-3">
            <div className="rounded-lg bg-raised border border-line px-3 py-3 text-xs">
              <div className="font-semibold text-ink">You are signed in</div>
              <div className="text-muted mt-0.5 break-all">{displayEmail}</div>
              <div className="text-muted mt-0.5">{ROLE_LABELS[activeRole]}</div>
            </div>
            <Button type="button" variant="primary" fullWidth onClick={() => onDone?.()}>
              <ArrowLeft className="h-4 w-4" />
              <span>Back to workspace</span>
            </Button>
            <Button type="button" variant="secondary" fullWidth onClick={handleSignOut}>
              Sign out
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {mode === 'sign_up' && (
              <div>
                <label className={LABEL_CLASS} htmlFor="auth-full-name">
                  Full name
                </label>
                <Input
                  id="auth-full-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your full name"
                  autoComplete="name"
                />
              </div>
            )}

            {mode !== 'set_password' && (
              <div>
                <label className={LABEL_CLASS} htmlFor="auth-email">
                  Email
                </label>
                <Input
                  id="auth-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onBlur={() => void handleEmailBlur()}
                  placeholder="you@company.co.nz"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                />
              </div>
            )}

            {mode !== 'forgot' && (
              <div>
                <label className={LABEL_CLASS} htmlFor="auth-password">
                  {mode === 'set_password' ? 'New password' : 'Password'}
                </label>
                <Input
                  id="auth-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
                  autoComplete={mode === 'sign_in' ? 'current-password' : 'new-password'}
                />
              </div>
            )}

            <Button
              type="submit"
              variant="primary"
              fullWidth
              loading={busy}
              loadingLabel={meta.busy}
            >
              <KeyRound className="h-4 w-4" />
              <span>{meta.submit}</span>
            </Button>

            {mode === 'sign_in' && (
              <div className="flex items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => switchMode('sign_up')}
                  className={LINK_BUTTON_CLASS}
                >
                  Create account
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className={LINK_BUTTON_CLASS}
                >
                  Forgot password?
                </button>
              </div>
            )}

            {mode === 'sign_up' && (
              <button
                type="button"
                onClick={() => switchMode('sign_in')}
                className={LINK_BUTTON_CLASS}
              >
                I already have an account
              </button>
            )}

            {(mode === 'forgot' || mode === 'set_password') && (
              <button
                type="button"
                onClick={() => {
                  clearPasswordRecovery();
                  switchMode('sign_in');
                }}
                className={LINK_BUTTON_CLASS}
              >
                Back to sign in
              </button>
            )}

            {(mode === 'sign_in' || mode === 'sign_up') && supabaseConfigured && (
              <div className="pt-3 border-t border-line">
                <GoogleSignInButton compact label="Sign in with Google" onClick={handleGoogle} />
              </div>
            )}
          </form>
        )}
      </Card>

      {onDone && (
        <button
          type="button"
          onClick={() => onDone()}
          className="mx-auto flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-ink-2 cursor-pointer"
        >
          <ArrowLeft className="w-3 h-3" />
          <span>Continue without signing in (local preview)</span>
        </button>
      )}
    </div>
  );
};
