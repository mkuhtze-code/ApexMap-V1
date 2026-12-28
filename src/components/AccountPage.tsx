import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  HardDrive,
  KeyRound,
  LogOut,
  Settings,
  Shield,
  Sliders,
  User as UserIcon,
  Users
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  ASSIGNABLE_ROLES,
  canApproveItem,
  canChangeStage,
  canCreateProject,
  canManageMembers,
  canManageUsers,
  canUploadDriveFiles,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  sanitizeExternalUrl
} from '../lib/authority';
import { AppRoleName } from '../types/database';
import {
  loadUserPreferences,
  saveUserPreferences,
  USER_PREFERENCES_EVENT,
  UserPreferences
} from '../lib/userPreferences';
import { GoogleSignInButton } from './GoogleSignInButton';
import { Button, PageHeader } from '../ui/primitives';
import { resolveAuthority } from '../lib/teamAuthority';

interface AccountPageProps {
  onOpenSettings?: () => void;
  onOpenSignIn?: () => void;
  onOpenAdminUsers?: () => void;
  onPreferencesUpdated?: (prefs: UserPreferences) => void;
}

export const AccountPage: React.FC<AccountPageProps> = ({
  onOpenSettings,
  onOpenSignIn,
  onOpenAdminUsers,
  onPreferencesUpdated
}) => {
  const {
    googleUser,
    driveConnected,
    needsDriveAuth,
    isSigningInGoogle,
    driveAuthError,
    connectGoogleDrive,
    disconnectGoogleDrive,
    supabaseConfigured,
    supabaseUser,
    profile,
    activeRole,
    authorityOverrides,
    isLocalFallbackMode,
    setDemoRole,
    connectSupabaseGoogle,
    updateOwnProfile,
    signOutAll
  } = useAuth();

  const userId = supabaseUser?.id || profile?.id || 'local-operator';

  const [fullName, setFullName] = useState(profile?.full_name || 'Marcus Kuhtze');
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadUserPreferences(userId));
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [prefsNotice, setPrefsNotice] = useState<string | null>(null);

  useEffect(() => {
    if (profile?.full_name) {
      setFullName(profile.full_name);
    }
  }, [profile?.full_name]);

  useEffect(() => {
    setPrefs(loadUserPreferences(userId));
    const onUpdated = () => setPrefs(loadUserPreferences(userId));
    window.addEventListener(USER_PREFERENCES_EVENT, onUpdated);
    return () => window.removeEventListener(USER_PREFERENCES_EVENT, onUpdated);
  }, [userId]);

  const displayName = profile?.full_name || fullName || 'Archtech User';
  const email = supabaseUser?.email || profile?.email || 'marcus@archtech.co.nz';
  const avatarSrc = sanitizeExternalUrl(profile?.avatar_url);
  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileNotice(null);

    const res = await updateOwnProfile({ fullName });
    const updatedPrefs = saveUserPreferences(userId, { phone: prefs.phone.trim() });
    setPrefs(updatedPrefs);
    onPreferencesUpdated?.(updatedPrefs);

    setSavingProfile(false);
    if (!res.ok) {
      setProfileNotice({ type: 'err', text: res.error || 'Unable to update profile.' });
      return;
    }
    setProfileNotice({ type: 'ok', text: 'Profile details saved.' });
  };

  const handlePrefChange = <K extends keyof UserPreferences>(
    key: K,
    value: UserPreferences[K]
  ) => {
    const updated = saveUserPreferences(userId, { [key]: value });
    setPrefs(updated);
    onPreferencesUpdated?.(updated);
    setPrefsNotice('Preferences updated');
    window.setTimeout(() => {
      setPrefsNotice(null);
    }, 2200);
  };

  const capabilities: { label: string; enabled: boolean }[] = [
    { label: 'Create & edit jobs', enabled: resolveAuthority(activeRole, authorityOverrides).createJobs },
    { label: 'Advance workflow stages', enabled: resolveAuthority(activeRole, authorityOverrides).changeStage },
    { label: 'Manage project members', enabled: resolveAuthority(activeRole, authorityOverrides).manageTeam },
    { label: 'Approve QA & site updates', enabled: resolveAuthority(activeRole, authorityOverrides).approveItems },
    { label: 'Upload job & Drive files', enabled: resolveAuthority(activeRole, authorityOverrides).uploadFiles },
    { label: 'Admin user & role control', enabled: resolveAuthority(activeRole, authorityOverrides).manageSettings }
  ];

  const lastSignInText = supabaseUser?.last_sign_in_at
    ? new Date(supabaseUser.last_sign_in_at).toLocaleString('en-NZ', {
        dateStyle: 'medium',
        timeStyle: 'short'
      })
    : 'Active local workspace session';

  return (
    <div
      className="mx-auto max-w-5xl space-y-4 pb-8 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_summary]:min-h-11 max-lg:[&_summary]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11 max-lg:[&_textarea]:min-w-11"
      data-testid="account-page"
    >
      {/* One header bar per screen */}
      <PageHeader
        title="Account & Preferences"
        description="Personal identity, connected Google workspace services, session security, and CAD defaults."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {onOpenSettings && (
              <Button type="button" variant="secondary" size="sm" onClick={onOpenSettings}>
                <Settings className="h-4 w-4" />
                <span>Settings</span>
              </Button>
            )}
            {canManageUsers(activeRole) && onOpenAdminUsers && (
              <Button type="button" variant="secondary" size="sm" onClick={onOpenAdminUsers}>
                <Users className="h-4 w-4" />
                <span>Manage Users</span>
              </Button>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                signOutAll();
              }}
            >
              <LogOut className="h-4 w-4" />
              <span>Sign Out</span>
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Profile + Auth */}
        <div className="lg:col-span-7 space-y-6">
          {/* Profile Details */}
          <section className="bg-surface border border-line rounded-lg p-5 sm:p-6 space-y-5">
            <div className="flex items-center gap-3.5">
              {avatarSrc ? (
                <img
                  src={avatarSrc}
                  alt={displayName}
                  className="w-12 h-12 rounded-full object-cover border border-line shrink-0"
                />
              ) : (
                <div className="w-12 h-12 rounded-full bg-cobalt text-white flex items-center justify-center font-bold text-sm shrink-0">
                  {initials}
                </div>
              )}
              <div className="min-w-0">
                <h2 className="text-base font-bold text-ink truncate">{displayName}</h2>
                <p className="text-xs text-muted truncate">
                  {email} · {ROLE_LABELS[activeRole]}
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-ink-2 mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Your full name"
                    className="w-full px-3 py-2 text-xs bg-surface border border-line focus:border-line rounded-lg text-ink focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink-2 mb-1">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    value={prefs.phone}
                    onChange={(e) => setPrefs((prev) => ({ ...prev, phone: e.target.value }))}
                    placeholder="+64 21 000 0000"
                    className="w-full px-3 py-2 text-xs bg-surface border border-line focus:border-line rounded-lg text-ink focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink-2 mb-1">
                  Account Email
                </label>
                <input
                  type="email"
                  value={email}
                  readOnly
                  className="w-full px-3 py-2 text-xs bg-raised border border-line rounded-lg text-muted cursor-not-allowed"
                />
                <p className="text-xs text-muted mt-1">
                  Email identity is managed by your workspace authentication provider.
                </p>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <div className="text-xs">
                  {profileNotice && (
                    <span
                      role="status" className={`inline-flex items-center gap-1 font-medium ${
                        profileNotice.type === 'ok' ? 'text-success' : 'text-danger'
                      }`}
                    >
                      {profileNotice.type === 'ok' && <CheckCircle2 className="w-3.5 h-3.5" />}
                      {profileNotice.text}
                    </span>
                  )}
                </div>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={savingProfile}
                  className="shrink-0"
                >
                  {savingProfile ? 'Saving...' : 'Save Profile'}
                </Button>
              </div>
            </form>
          </section>

          {/* Connected Workspace Auth & Google Drive */}
          <section className="bg-surface border border-line rounded-lg p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-ink-2" />
              <h2 className="text-sm font-bold text-ink">
                Authentication &amp; Google Drive
              </h2>
            </div>

            <div className="divide-y divide-line text-xs">
              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-semibold text-ink">Workspace Database Sign-In</div>
                  <div className="text-muted mt-0.5">
                    {supabaseConfigured
                      ? supabaseUser
                        ? `Signed in · ${supabaseUser.email}`
                        : 'Not signed in — sign in with your email and password to use the workspace database'
                      : 'Running in local preview workspace (Supabase env not configured)'}
                  </div>
                </div>
                {supabaseConfigured && !supabaseUser ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (onOpenSignIn) {
                        onOpenSignIn();
                        return;
                      }
                      connectSupabaseGoogle();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Sign in
                  </button>
                ) : (
                  <span className="text-xs font-semibold text-success whitespace-nowrap shrink-0">
                    {supabaseUser ? 'Connected' : 'Local Preview'}
                  </span>
                )}
              </div>

              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-semibold text-ink">Google Drive Job Folders</div>
                  <div className="text-muted mt-0.5">
                    {driveConnected && !needsDriveAuth
                      ? `Connected · ${googleUser?.email || googleUser?.displayName || 'Authorized session'}`
                      : 'Connect Google Drive to sync job folders, quotes, and shop packs.'}
                  </div>
                  {driveAuthError && (
                    <div className="text-xs text-danger mt-1">{driveAuthError}</div>
                  )}
                </div>

                {driveConnected && !needsDriveAuth ? (
                  <button
                    type="button"
                    onClick={() => {
                      disconnectGoogleDrive();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-sunken hover:bg-sunken text-ink-2 font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Disconnect Drive
                  </button>
                ) : (
                  <GoogleSignInButton
                    compact
                    disabled={isSigningInGoogle}
                    onClick={() => {
                      connectGoogleDrive();
                    }}
                    label={isSigningInGoogle ? 'Connecting...' : 'Connect Google Drive'}
                  />
                )}
              </div>
            </div>
          </section>

          {/* Preferences */}
          <section className="bg-surface border border-line rounded-lg p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-ink-2" />
                <h2 className="text-sm font-bold text-ink">Workspace &amp; CAD Defaults</h2>
              </div>
              {prefsNotice && (
                <span className="text-xs font-medium text-success">{prefsNotice}</span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-ink-2 mb-1">
                  Interface Density
                </label>
                <select
                  value={prefs.uiDensity}
                  onChange={(e) =>
                    handlePrefChange(
                      'uiDensity',
                      e.target.value === 'compact' ? 'compact' : 'comfortable'
                    )
                  }
                  className="w-full px-3 py-2 text-xs bg-surface border border-line rounded-lg text-ink cursor-pointer"
                >
                  <option value="comfortable">Comfortable</option>
                  <option value="compact">Compact</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink-2 mb-1">
                  Default Roof Pitch (°)
                </label>
                <input
                  type="number"
                  min={1}
                  max={65}
                  step={0.5}
                  value={prefs.defaultPitchDeg}
                  onChange={(e) => {
                    const num = Number(e.target.value);
                    if (Number.isFinite(num) && num >= 1 && num <= 65) {
                      handlePrefChange('defaultPitchDeg', num);
                    }
                  }}
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-surface border border-line rounded-lg text-ink"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink-2 mb-1">
                  Pitch Display Units
                </label>
                <select
                  value={prefs.pitchUnit}
                  onChange={(e) =>
                    handlePrefChange(
                      'pitchUnit',
                      e.target.value === 'slope_ratio' ? 'slope_ratio' : 'deg'
                    )
                  }
                  className="w-full px-3 py-2 text-xs bg-surface border border-line rounded-lg text-ink cursor-pointer"
                >
                  <option value="deg">Degrees (°)</option>
                  <option value="slope_ratio">Slope Ratio (1:N)</option>
                </select>
              </div>
            </div>

            <div className="pt-2 border-t border-line space-y-2.5 text-xs">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted">
                Notification Alerts
              </div>
              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <span className="text-ink-2">Approval queue &amp; QA sign-off alerts</span>
                <input
                  type="checkbox"
                  checked={prefs.emailApprovalAlerts}
                  onChange={(e) => handlePrefChange('emailApprovalAlerts', e.target.checked)}
                  className="w-4 h-4 accent-cobalt rounded cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <span className="text-ink-2">Field site-visit photo &amp; log updates</span>
                <input
                  type="checkbox"
                  checked={prefs.siteUpdateAlerts}
                  onChange={(e) => handlePrefChange('siteUpdateAlerts', e.target.checked)}
                  className="w-4 h-4 accent-cobalt rounded cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
                <span className="text-ink-2">Flashing workshop cut-list notifications</span>
                <input
                  type="checkbox"
                  checked={prefs.flashingWorkshopAlerts}
                  onChange={(e) => handlePrefChange('flashingWorkshopAlerts', e.target.checked)}
                  className="w-4 h-4 accent-cobalt rounded cursor-pointer"
                />
              </label>
            </div>
          </section>
        </div>

        {/* Right Column: Role & Session Info */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-surface border border-line rounded-lg p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-ink-2" />
              <h2 className="text-sm font-bold text-ink">Active Role &amp; Permissions</h2>
            </div>

            <div className="p-3.5 rounded-lg bg-raised border border-line space-y-1">
              <div className="text-xs font-bold text-ink">{ROLE_LABELS[activeRole]}</div>
              <p className="text-xs text-ink-2 leading-relaxed">
                {ROLE_DESCRIPTIONS[activeRole]}
              </p>
            </div>

            <div className="space-y-2 text-xs">
              {capabilities.map((cap) => (
                <div key={cap.label} className="flex items-center justify-between py-1">
                  <span className={cap.enabled ? 'text-ink font-medium' : 'text-muted'}>
                    {cap.label}
                  </span>
                  <span
                    className={`font-mono text-xs font-semibold ${
                      cap.enabled ? 'text-success' : 'text-muted'
                    }`}
                  >
                    {cap.enabled ? 'Allowed' : 'Restricted'}
                  </span>
                </div>
              ))}
            </div>

            {isLocalFallbackMode && (
              <div className="pt-3 border-t border-line space-y-2">
                <label className="block text-xs font-semibold uppercase tracking-wider text-muted">
                  Local Preview · Role Switcher
                </label>
                <select
                  aria-label="Preview role"
                  value={activeRole}
                  onChange={(e) => setDemoRole(e.target.value as AppRoleName)}
                  className="w-full px-3 py-2 text-xs font-medium bg-surface border border-line rounded-lg text-ink cursor-pointer"
                >
                  {ASSIGNABLE_ROLES.map((roleKey) => (
                    <option key={roleKey} value={roleKey}>
                      {ROLE_LABELS[roleKey]}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-muted">
                  Available only in local preview mode to test role-gated navigation and approval gates.
                </p>
              </div>
            )}
          </section>

          <section className="bg-surface border border-line rounded-lg p-5 sm:p-6 space-y-3">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-ink-2" />
              <h2 className="text-sm font-bold text-ink">Session &amp; Security</h2>
            </div>

            <dl className="divide-y divide-line text-xs">
              <div className="py-2.5 flex items-center justify-between gap-2">
                <dt className="text-muted">Auth Provider</dt>
                <dd className="font-medium text-ink text-right">
                  {supabaseUser
                    ? supabaseUser.app_metadata?.provider === 'google'
                      ? 'Google / Supabase Auth'
                      : 'Email & password / Supabase Auth'
                    : 'Local Workspace Preview'}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <dt className="text-muted">Account ID</dt>
                <dd className="font-mono text-xs text-ink-2 truncate max-w-[190px]">
                  {userId}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <dt className="text-muted">Account Status</dt>
                <dd className="font-semibold text-success">
                  {profile?.is_active !== false ? 'Active' : 'Inactive'}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <dt className="text-muted">Last Sign-In</dt>
                <dd className="font-mono text-xs text-ink-2 tabular-nums text-right">
                  {lastSignInText}
                </dd>
              </div>
            </dl>
          </section>
        </div>
      </div>
    </div>
  );
};
