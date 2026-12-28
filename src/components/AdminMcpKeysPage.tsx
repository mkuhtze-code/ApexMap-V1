import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
  X
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  createMcpApiKey,
  listMcpApiKeys,
  revokeMcpApiKey,
  type McpApiKeySummary
} from '../lib/adminMcpKeys';
import { canManageUsers, ROLE_LABELS } from '../lib/authority';
import {
  MCP_SCOPE_DEFINITIONS,
  MCP_SCOPE_PRESETS,
  type McpScope
} from '../mcp/scopes';
import type { AppRoleName } from '../types/database';
import { Button, PageHeader } from '../ui/primitives';

interface AdminMcpKeysPageProps {
  onOpenUsersAdmin?: () => void;
  onReturnToJobs?: () => void;
}

const KEY_ROLE_OPTIONS: Array<Exclude<AppRoleName, 'client'>> = [
  'estimator',
  'pm',
  'site_lead',
  'lbp',
  'admin'
];

export const AdminMcpKeysPage: React.FC<AdminMcpKeysPageProps> = ({
  onOpenUsersAdmin,
  onReturnToJobs
}) => {
  const { activeRole, supabaseUser, isLocalFallbackMode } = useAuth();
  const isAllowed = canManageUsers(activeRole);
  const hasSupabaseSession = Boolean(supabaseUser && !isLocalFallbackMode);

  const [keys, setKeys] = useState<McpApiKeySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [requiresServiceKey, setRequiresServiceKey] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyKeyId, setBusyKeyId] = useState<string | null>(null);

  // One-time secret reveal state (never persisted; cleared on dismiss)
  const [revealedSecret, setRevealedSecret] = useState<{
    name: string;
    rawKey: string;
  } | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Create key modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [keyName, setKeyName] = useState('');
  const [roleHint, setRoleHint] = useState<Exclude<AppRoleName, 'client'>>('estimator');
  const [selectedScopes, setSelectedScopes] = useState<McpScope[]>(
    MCP_SCOPE_PRESETS[0].scopes
  );
  const [expiresInDays, setExpiresInDays] = useState<string>('90');
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const loadKeys = useCallback(async () => {
    if (!isAllowed) {
      setLoading(false);
      return;
    }
    if (!hasSupabaseSession) {
      setLoading(false);
      setKeys([]);
      setLoadError(null);
      return;
    }
    setLoading(true);
    setLoadError(null);
    const res = await listMcpApiKeys({ actorRole: activeRole });
    if (!res.ok) {
      setLoadError(res.error || 'Unable to load MCP API keys.');
      setRequiresServiceKey(Boolean(res.requiresServiceKey));
      setKeys([]);
    } else {
      setRequiresServiceKey(false);
      setKeys(res.keys);
    }
    setLoading(false);
  }, [isAllowed, hasSupabaseSession, activeRole]);

  useEffect(() => {
    loadKeys();
  }, [loadKeys]);

  if (!isAllowed) {
    return (
      <div className="max-w-xl mx-auto mt-12 bg-white border border-line rounded-xl p-6 text-center space-y-3">
        <div className="w-10 h-10 rounded-full bg-danger-tint border border-danger/30 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-5 h-5 text-danger" />
        </div>
        <h1 className="text-lg font-bold text-ink">Admin Access Required</h1>
        <p className="text-xs text-ink-2 leading-relaxed">
          Your active role ({ROLE_LABELS[activeRole]}) does not have permission to issue or revoke
          MCP API keys.
        </p>
        {onReturnToJobs && (
          <button
            type="button"
            onClick={onReturnToJobs}
            className="mt-2 px-4 py-2 rounded-lg bg-ink hover:bg-ink text-white text-xs font-semibold cursor-pointer"
          >
            Return to Jobs
          </button>
        )}
      </div>
    );
  }

  const toggleScope = (scope: McpScope) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedScopes.length === 0) {
      setCreateError('Select at least one read or write scope.');
      return;
    }

    setCreateBusy(true);
    setCreateError(null);
    const daysNum = expiresInDays === 'never' ? null : Number(expiresInDays);

    const res = await createMcpApiKey({
      actorRole: activeRole,
      name: keyName,
      scopes: selectedScopes,
      roleHint,
      expiresInDays: daysNum
    });
    setCreateBusy(false);

    if (!res.ok || !res.key || !res.rawKey) {
      setCreateError(res.error || 'Unable to issue MCP API key.');
      return;
    }

    setKeys((prev) => [res.key!, ...prev]);
    setRevealedSecret({ name: res.key.name, rawKey: res.rawKey });
    setCopiedSecret(false);
    setIsCreateOpen(false);
    setKeyName('');
    setRoleHint('estimator');
    setSelectedScopes(MCP_SCOPE_PRESETS[0].scopes);
    setBanner({
      type: 'ok',
      text: `Issued MCP key "${res.key.name}". Copy the secret key now — it is shown once.`
    });
  };

  const handleRevoke = async (item: McpApiKeySummary) => {
    setBusyKeyId(item.id);
    setBanner(null);
    const res = await revokeMcpApiKey({
      actorRole: activeRole,
      keyId: item.id
    });
    setBusyKeyId(null);

    if (!res.ok || !res.key) {
      setBanner({ type: 'err', text: res.error || 'Unable to revoke MCP API key.' });
      return;
    }

    setKeys((prev) => prev.map((k) => (k.id === res.key!.id ? res.key! : k)));
    setBanner({
      type: 'ok',
      text: `Revoked "${res.key.name}" (${res.key.keyPrefix}). Future MCP requests using this key will fail.`
    });
  };

  const handleCopySecret = async () => {
    if (!revealedSecret) return;
    try {
      await navigator.clipboard.writeText(revealedSecret.rawKey);
      setCopiedSecret(true);
    } catch {
      setCopiedSecret(false);
    }
  };

  const activeCount = keys.filter((k) => k.status === 'active').length;
  const readScopes = MCP_SCOPE_DEFINITIONS.filter((s) => s.group === 'read');
  const writeScopes = MCP_SCOPE_DEFINITIONS.filter((s) => s.group === 'write');

  return (
    <div
      className="mx-auto max-w-6xl space-y-5 pb-8 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_select]:min-w-11 max-lg:[&_textarea]:min-h-11 max-lg:[&_summary]:min-h-11"
      data-testid="admin-mcp-keys-page"
    >
      {/* Admin Sub-Nav Tabs */}
      {onOpenUsersAdmin && (
        <div className="flex items-center gap-1 border-b border-line text-xs font-semibold">
          <button
            type="button"
            onClick={onOpenUsersAdmin}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-muted hover:text-ink border-b-2 border-transparent cursor-pointer"
          >
            <Users className="w-3.5 h-3.5" />
            <span>Team</span>
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-cobalt border-b-2 border-cobalt/30 cursor-default"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>MCP API Keys</span>
          </button>
        </div>
      )}

      {/* Header */}
      <PageHeader
        title="MCP Agent API Keys"
        description={
          <span className="tabular-nums">
            {keys.length} issued · {activeCount} active · Scoped Bearer credentials (SHA-256 hashed on server)
          </span>
        }
        actions={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={loadKeys}
              disabled={loading || !hasSupabaseSession}
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={!hasSupabaseSession || requiresServiceKey}
              onClick={() => {
                setCreateError(null);
                setIsCreateOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              <span>Create MCP Key</span>
            </Button>
          </>
        }
      />

      {/* One-time Raw Secret Reveal Box */}
      {revealedSecret && (
        <div className="bg-warning-tint border border-warning/30 rounded-xl p-4 space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-warning shrink-0 mt-0.5" />
              <div>
                <h2 className="text-xs font-bold text-ink">
                  Save your new MCP API key for &ldquo;{revealedSecret.name}&rdquo;
                </h2>
                <p className="text-xs text-warning mt-0.5">
                  For security, only a cryptographic hash is stored on the server. This full secret
                  cannot be viewed again after you close this notice.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setRevealedSecret(null)}
              className="text-xs font-semibold px-2.5 py-1 rounded-md bg-white border border-warning/30 text-ink-2 hover:bg-warning-tint cursor-pointer shrink-0"
            >
              Done
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <code className="flex-1 px-3 py-2 rounded-lg bg-ink text-success font-mono text-xs break-all select-all">
              {revealedSecret.rawKey}
            </code>
            <button
              type="button"
              onClick={handleCopySecret}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-ink hover:bg-ink text-white text-xs font-semibold cursor-pointer shrink-0"
            >
              {copiedSecret ? (
                <>
                  <Check className="w-3.5 h-3.5 text-success" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Key</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {banner && (
        <div
          className={`px-4 py-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 ${
            banner.type === 'ok'
              ? 'bg-success-tint border-success/30 text-success'
              : 'bg-danger-tint border-danger/30 text-danger'
          }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-current opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {!hasSupabaseSession ? (
        <div className="bg-white border border-line rounded-xl p-5 flex items-start gap-3 text-xs text-ink-2">
          <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-ink">
              Sign in with an Admin Supabase session to manage MCP API keys
            </p>
            <p className="text-ink-2">
              App-issued MCP keys are minted and hashed strictly on the server against{' '}
              <code>public.mcp_api_keys</code> and are never stored in browser storage.
            </p>
          </div>
        </div>
      ) : loadError ? (
        <div className="bg-danger-tint border border-danger/30 rounded-xl p-4 flex items-start gap-2.5 text-xs text-danger">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">{loadError}</p>
            {requiresServiceKey && (
              <p className="text-xs text-danger">
                Configure <code>SUPABASE_SERVICE_ROLE_KEY</code> on the server and apply{' '}
                <code>003_mcp_api_keys.sql</code> to enable live key issuance.
              </p>
            )}
          </div>
        </div>
      ) : null}

      {/* Keys Table */}
      <div className="bg-white border border-line rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-line bg-raised text-xs font-semibold uppercase tracking-wider text-muted">
                <th className="py-3 px-4">Key Name</th>
                <th className="py-3 px-4">Prefix</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Scopes</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Last Used / Expires</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-muted">
                    Loading MCP API keys...
                  </td>
                </tr>
              ) : keys.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-muted">
                    {hasSupabaseSession
                      ? 'No MCP API keys issued yet. Create one to grant scoped external agent access.'
                      : 'Sign in as an Admin to view or issue MCP API keys.'}
                  </td>
                </tr>
              ) : (
                keys.map((item) => {
                  const isBusy = busyKeyId === item.id;
                  const statusColor =
                    item.status === 'active'
                      ? 'text-success'
                      : item.status === 'revoked'
                      ? 'text-danger'
                      : 'text-warning';

                  return (
                    <tr key={item.id} className="hover:bg-raised transition-colors">
                      <td className="py-3 px-4 font-semibold text-ink">{item.name}</td>
                      <td className="py-3 px-4 font-mono text-xs text-ink-2">
                        {item.keyPrefix}…
                      </td>
                      <td className="py-3 px-4 text-ink-2">{ROLE_LABELS[item.roleHint]}</td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-1 max-w-xs">
                          {item.scopes.map((s) => (
                            <span
                              key={s}
                              className={`px-1.5 py-0.5 rounded font-mono text-xs border ${
                                s.startsWith('write_')
                                  ? 'bg-warning-tint border-warning/30 text-warning'
                                  : 'bg-sunken border-line text-ink-2'
                              }`}
                            >
                              {s}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span className={`font-semibold capitalize ${statusColor}`}>
                          {item.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-muted tabular-nums">
                        <div>
                          Used:{' '}
                          {item.lastUsedAt
                            ? new Date(item.lastUsedAt).toLocaleDateString('en-NZ')
                            : 'Never'}
                        </div>
                        <div>
                          Exp:{' '}
                          {item.expiresAt
                            ? new Date(item.expiresAt).toLocaleDateString('en-NZ')
                            : 'Never'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {item.status === 'active' ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleRevoke(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold border border-danger/30 text-danger hover:bg-danger-tint disabled:opacity-45 cursor-pointer whitespace-nowrap"
                          >
                            <Ban className="w-3 h-3" />
                            <span>{isBusy ? 'Revoking...' : 'Revoke'}</span>
                          </button>
                        ) : (
                          <span className="text-xs text-muted">
                            {item.revokedAt
                              ? `Revoked ${new Date(item.revokedAt).toLocaleDateString('en-NZ')}`
                              : 'Expired'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Key Modal */}
      {isCreateOpen && (
        <div
          className="fixed inset-0 z-50 bg-ink/60 backdrop-blur-2xs flex items-center justify-center p-4 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11"
          onClick={() => setIsCreateOpen(false)}
        >
          <div
            className="bg-white border border-line rounded-xl  max-w-xl w-full p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-line pb-3">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-cobalt" />
                <h2 className="text-sm font-bold text-ink">Issue New MCP API Key</h2>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="text-muted hover:text-ink-2 cursor-pointer p-1"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-ink-2 mb-1">Key Name</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    value={keyName}
                    onChange={(e) => setKeyName(e.target.value)}
                    placeholder="e.g. Estimating Workbench Agent"
                    className="w-full px-3 py-2 bg-white border border-line focus:border-line rounded-lg text-ink focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-ink-2 mb-1">Expiry</label>
                  <select
                    value={expiresInDays}
                    onChange={(e) => setExpiresInDays(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-line rounded-lg text-ink cursor-pointer"
                  >
                    <option value="30">30 days</option>
                    <option value="90">90 days</option>
                    <option value="365">1 year</option>
                    <option value="never">No expiry</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-ink-2 mb-1">
                  Role Boundary (RBAC ceiling)
                </label>
                <select
                  value={roleHint}
                  onChange={(e) =>
                    setRoleHint(e.target.value as Exclude<AppRoleName, 'client'>)
                  }
                  className="w-full px-3 py-2 bg-white border border-line rounded-lg text-ink cursor-pointer"
                >
                  {KEY_ROLE_OPTIONS.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
              </div>

              {/* Scope Presets */}
              <div className="space-y-1.5">
                <div className="font-semibold text-ink-2">Quick Scope Presets</div>
                <div className="flex flex-wrap gap-1.5">
                  {MCP_SCOPE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setSelectedScopes([...preset.scopes])}
                      className="px-2.5 py-1 rounded-md border border-line bg-raised hover:bg-sunken text-xs font-medium text-ink-2 cursor-pointer"
                      title={preset.description}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Read vs Write Scope Checkboxes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="border border-line rounded-lg p-3 space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-muted">
                    Read Scopes (read_*)
                  </div>
                  {readScopes.map((item) => (
                    <label
                      key={item.scope}
                      className="flex items-start gap-2 cursor-pointer select-none"
                    >
                      <input
                        type="checkbox"
                        checked={selectedScopes.includes(item.scope)}
                        onChange={() => toggleScope(item.scope)}
                        className="mt-0.5 rounded border-line-strong"
                      />
                      <div>
                        <div className="font-mono text-xs font-semibold text-ink">
                          {item.scope}
                        </div>
                        <div className="text-xs text-muted">{item.description}</div>
                      </div>
                    </label>
                  ))}
                </div>

                <div className="border border-warning/30 bg-warning-tint rounded-lg p-3 space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-warning">
                    Write Scopes (write_*)
                  </div>
                  {writeScopes.map((item) => (
                    <label
                      key={item.scope}
                      className="flex items-start gap-2 cursor-pointer select-none"
                    >
                      <input
                        type="checkbox"
                        checked={selectedScopes.includes(item.scope)}
                        onChange={() => toggleScope(item.scope)}
                        className="mt-0.5 rounded border-line-strong"
                      />
                      <div>
                        <div className="font-mono text-xs font-semibold text-ink">
                          {item.scope}
                        </div>
                        <div className="text-xs text-ink-2">{item.description}</div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {createError && (
                <div className="p-2.5 rounded-lg bg-danger-tint border border-danger/30 text-danger flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{createError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-line">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold text-ink-2 hover:bg-sunken cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createBusy}
                  className="px-4 py-2 rounded-lg bg-cobalt hover:bg-cobalt-hover disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  {createBusy ? 'Issuing Key...' : 'Generate API Key'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
