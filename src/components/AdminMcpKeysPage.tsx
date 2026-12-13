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
      <div className="max-w-xl mx-auto mt-12 bg-white border border-slate-200 rounded-xl p-6 text-center space-y-3">
        <div className="w-10 h-10 rounded-full bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-5 h-5 text-rose-600" />
        </div>
        <h1 className="text-lg font-bold text-slate-900">Admin Access Required</h1>
        <p className="text-xs text-slate-600 leading-relaxed">
          Your active role ({ROLE_LABELS[activeRole]}) does not have permission to issue or revoke
          MCP API keys.
        </p>
        {onReturnToJobs && (
          <button
            type="button"
            onClick={onReturnToJobs}
            className="mt-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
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
    <div className="max-w-6xl mx-auto space-y-5 pb-8">
      {/* Admin Sub-Nav Tabs */}
      {onOpenUsersAdmin && (
        <div className="flex items-center gap-1 border-b border-slate-200 text-xs font-semibold">
          <button
            type="button"
            onClick={onOpenUsersAdmin}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-slate-500 hover:text-slate-900 border-b-2 border-transparent cursor-pointer"
          >
            <Users className="w-3.5 h-3.5" />
            <span>Users &amp; Roles</span>
          </button>
          <button
            type="button"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sky-700 border-b-2 border-sky-700 cursor-default"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>MCP API Keys</span>
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            MCP Agent API Keys
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5 tabular-nums">
            {keys.length} issued · {activeCount} active · Scoped Bearer credentials (SHA-256 hashed
            on server)
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadKeys}
            disabled={loading || !hasSupabaseSession}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold disabled:opacity-45 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            disabled={!hasSupabaseSession || requiresServiceKey}
            onClick={() => {
              setCreateError(null);
              setIsCreateOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-45 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create MCP Key</span>
          </button>
        </div>
      </div>

      {/* One-time Raw Secret Reveal Box */}
      {revealedSecret && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-xs font-bold text-slate-900">
                  Save your new MCP API key for &ldquo;{revealedSecret.name}&rdquo;
                </h2>
                <p className="text-[11px] text-amber-900 mt-0.5">
                  For security, only a cryptographic hash is stored on the server. This full secret
                  cannot be viewed again after you close this notice.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setRevealedSecret(null)}
              className="text-xs font-semibold px-2.5 py-1 rounded-md bg-white border border-amber-300 text-slate-700 hover:bg-amber-100 cursor-pointer shrink-0"
            >
              Done
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <code className="flex-1 px-3 py-2 rounded-lg bg-slate-950 text-emerald-300 font-mono text-xs break-all select-all">
              {revealedSecret.rawKey}
            </code>
            <button
              type="button"
              onClick={handleCopySecret}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer shrink-0"
            >
              {copiedSecret ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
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
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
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
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-start gap-3 text-xs text-slate-700">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-slate-900">
              Sign in with an Admin Supabase session to manage MCP API keys
            </p>
            <p className="text-slate-600">
              App-issued MCP keys are minted and hashed strictly on the server against{' '}
              <code>public.mcp_api_keys</code> and are never stored in browser storage.
            </p>
          </div>
        </div>
      ) : loadError ? (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 flex items-start gap-2.5 text-xs text-rose-800">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">{loadError}</p>
            {requiresServiceKey && (
              <p className="text-[11px] text-rose-700">
                Configure <code>SUPABASE_SERVICE_ROLE_KEY</code> on the server and apply{' '}
                <code>003_mcp_api_keys.sql</code> to enable live key issuance.
              </p>
            )}
          </div>
        </div>
      ) : null}

      {/* Keys Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Key Name</th>
                <th className="py-3 px-4">Prefix</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Scopes</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Last Used / Expires</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    Loading MCP API keys...
                  </td>
                </tr>
              ) : keys.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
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
                      ? 'text-emerald-700'
                      : item.status === 'revoked'
                      ? 'text-rose-600'
                      : 'text-amber-700';

                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 font-semibold text-slate-900">{item.name}</td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-600">
                        {item.keyPrefix}…
                      </td>
                      <td className="py-3 px-4 text-slate-700">{ROLE_LABELS[item.roleHint]}</td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-1 max-w-xs">
                          {item.scopes.map((s) => (
                            <span
                              key={s}
                              className={`px-1.5 py-0.5 rounded font-mono text-[10px] border ${
                                s.startsWith('write_')
                                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                                  : 'bg-slate-100 border-slate-200 text-slate-700'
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
                      <td className="py-3 px-4 text-[11px] text-slate-500 tabular-nums">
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
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border border-rose-200 text-rose-700 hover:bg-rose-50 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                          >
                            <Ban className="w-3 h-3" />
                            <span>{isBusy ? 'Revoking...' : 'Revoke'}</span>
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">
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
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-2xs flex items-center justify-center p-4"
          onClick={() => setIsCreateOpen(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl shadow-2xl max-w-xl w-full p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-sky-700" />
                <h2 className="text-sm font-bold text-slate-900">Issue New MCP API Key</h2>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer p-1"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Key Name</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    value={keyName}
                    onChange={(e) => setKeyName(e.target.value)}
                    placeholder="e.g. Estimating Workbench Agent"
                    className="w-full px-3 py-2 bg-white border border-slate-200 focus:border-slate-900 rounded-lg text-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Expiry</label>
                  <select
                    value={expiresInDays}
                    onChange={(e) => setExpiresInDays(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 cursor-pointer"
                  >
                    <option value="30">30 days</option>
                    <option value="90">90 days</option>
                    <option value="365">1 year</option>
                    <option value="never">No expiry</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Role Boundary (RBAC ceiling)
                </label>
                <select
                  value={roleHint}
                  onChange={(e) =>
                    setRoleHint(e.target.value as Exclude<AppRoleName, 'client'>)
                  }
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 cursor-pointer"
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
                <div className="font-semibold text-slate-700">Quick Scope Presets</div>
                <div className="flex flex-wrap gap-1.5">
                  {MCP_SCOPE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setSelectedScopes([...preset.scopes])}
                      className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-medium text-slate-700 cursor-pointer"
                      title={preset.description}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Read vs Write Scope Checkboxes */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="border border-slate-200 rounded-lg p-3 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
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
                        className="mt-0.5 rounded border-slate-300"
                      />
                      <div>
                        <div className="font-mono text-[11px] font-semibold text-slate-900">
                          {item.scope}
                        </div>
                        <div className="text-[11px] text-slate-500">{item.description}</div>
                      </div>
                    </label>
                  ))}
                </div>

                <div className="border border-amber-200 bg-amber-50/40 rounded-lg p-3 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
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
                        className="mt-0.5 rounded border-slate-300"
                      />
                      <div>
                        <div className="font-mono text-[11px] font-semibold text-slate-900">
                          {item.scope}
                        </div>
                        <div className="text-[11px] text-slate-600">{item.description}</div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {createError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{createError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createBusy}
                  className="px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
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
