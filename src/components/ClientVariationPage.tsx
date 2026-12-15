import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Loader2,
  Minus,
  Plus,
  ShieldCheck,
  XCircle
} from 'lucide-react';
import { useCompanySettings } from '../hooks/useCompanySettings';
import {
  getBusinessAddressLine,
  getBusinessContactLine,
  resolveBusinessDocumentBrand
} from '../lib/businessDetails';
import {
  approveClientVariation,
  declineClientVariation,
  fetchClientVariation
} from '../lib/variationApi';
import type { SharedClientVariation } from '../utils/variationPayload';
import { formatNZD } from '../utils/formatters';
import { ArchtechLogo } from './ArchtechLogo';
import type { ProjectVariation } from '../types/crm';
import type { ClientVariationStatus } from '../utils/variationPayload';

export function sharedVariationToProjectVariation(
  shared: SharedClientVariation | ClientVariationStatus
): Partial<ProjectVariation> {
  const v = 'variation' in shared ? shared.variation : shared;
  return {
    status: v.status,
    viewedAt: v.viewedAt,
    approvedAt: v.approvedAt,
    approvedBy: v.approvedBy,
    declinedAt: v.declinedAt,
    declinedByName: v.declinedByName,
    declinedByEmail: v.declinedByEmail,
    declinedReason: v.declinedReason,
    declinedIpAddress: v.declinedIpAddress,
    supersededAt: shared.supersededAt,
    supersededById: shared.supersededByVariationId
  };
}

function formatStamp(value?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('en-NZ', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
}

export const ClientVariationPage: React.FC<{
  variationId: string;
  token: string;
}> = ({ variationId, token }) => {
  const companySettings = useCompanySettings();
  const brand = useMemo(() => resolveBusinessDocumentBrand(companySettings), [companySettings]);
  const [shared, setShared] = useState<SharedClientVariation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [signerName, setSignerName] = useState('');
  const [signerEmail, setSignerEmail] = useState('');
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [approveNote, setApproveNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [showDecline, setShowDecline] = useState(false);
  const [declineName, setDeclineName] = useState('');
  const [declineEmail, setDeclineEmail] = useState('');
  const [declineReason, setDeclineReason] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchClientVariation(variationId, token)
      .then((record) => {
        if (cancelled) return;
        if (!record) {
          setError('This variation link is not valid or has expired. Ask Archtech for a new link.');
          setShared(null);
          return;
        }
        setShared(record);
        setSignerName((current) => current || record.variation.clientName || '');
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'The variation could not be loaded.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [variationId, token]);

  useEffect(() => {
    if (!shared || showDecline) return;
    setDeclineName((current) => current || shared.variation.clientName || '');
  }, [shared, showDecline]);

  const handleApprove = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!signerName.trim() || !signerEmail.trim()) {
      setError('Enter your name and email to approve this variation.');
      return;
    }
    if (!termsAgreed) {
      setError('Confirm that you approve this variation and its price.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const updated = await approveClientVariation({
        variationId,
        token,
        clientName: signerName.trim(),
        clientEmail: signerEmail.trim(),
        termsAgreed,
        note: approveNote.trim() || undefined
      });
      setShared(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The variation could not be approved.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecline = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const updated = await declineClientVariation({
        variationId,
        token,
        clientName: declineName.trim() || undefined,
        clientEmail: declineEmail.trim() || undefined,
        reason: declineReason.trim() || undefined
      });
      setShared(updated);
      setShowDecline(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The variation could not be declined.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 text-slate-600 text-sm">
        <Loader2 className="w-4 h-4 animate-spin mr-2" /> Loading variation...
      </div>
    );
  }

  if (!shared) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center space-y-3">
          <AlertTriangle className="w-6 h-6 text-amber-500 mx-auto" />
          <h1 className="text-base font-bold text-slate-900">Variation link not available</h1>
          <p className="text-sm text-slate-600">{error || 'Ask Archtech for a new link.'}</p>
        </div>
      </div>
    );
  }

  const v = shared.variation;
  const isApproved = v.status === 'approved';
  const isDeclined = v.status === 'declined';
  const isReplaced = Boolean(shared.supersededAt);
  const canAnswer = v.status === 'sent' && !isReplaced;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto max-w-2xl px-4 py-5 space-y-4" data-testid="client-variation-page">
        <header className="rounded-2xl bg-[#0B1526] text-white p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="rounded-lg bg-white px-2.5 py-1.5 inline-flex">
              <ArchtechLogo variant="dark" className="h-7 w-auto" />
            </div>
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-300">
              Variation
            </span>
          </div>
          <div>
            <div className="font-mono text-xs text-slate-300">{v.label}</div>
            <h1 className="text-xl font-bold leading-tight mt-0.5">{v.title}</h1>
            <p className="text-xs text-slate-300 mt-1">{v.clientName}</p>
            {v.siteAddress && <p className="text-xs text-slate-400">{v.siteAddress}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold ${
                isApproved
                  ? 'bg-emerald-500/20 text-emerald-200'
                  : isDeclined
                    ? 'bg-rose-500/20 text-rose-200'
                    : isReplaced
                      ? 'bg-amber-500/20 text-amber-200'
                      : 'bg-sky-500/20 text-sky-200'
              }`}
            >
              {isApproved ? 'Approved' : isDeclined ? 'Declined' : isReplaced ? 'Replaced' : 'Sent'}
            </span>
            <span className="text-slate-400">Sent {formatStamp(v.sentAt || v.requestedAt)}</span>
          </div>
        </header>

        {isReplaced && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              This link showed {v.label}. It was replaced by {shared.supersededByLabel || 'a newer version'}.
              The signed record for this edition stays below. Ask Archtech for the current link to
              approve a newer version.
            </span>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
            {error}
          </div>
        )}

        <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
          <div>
            <h2 className="text-sm font-bold">What changes</h2>
            <p className="text-sm text-slate-600 mt-1 whitespace-pre-line">{v.description}</p>
          </div>
          {v.reason && (
            <div className="rounded-xl bg-slate-50 border border-slate-100 p-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Reason
              </div>
              <p className="text-sm text-slate-700 mt-0.5 whitespace-pre-line">{v.reason}</p>
            </div>
          )}
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-2">Lines</h3>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {v.lines.map((line) => (
                <div key={line.id} className="p-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          line.kind === 'remove'
                            ? 'bg-rose-50 text-rose-700'
                            : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {line.kind === 'remove' ? (
                          <Minus className="w-3 h-3" />
                        ) : (
                          <Plus className="w-3 h-3" />
                        )}
                        {line.kind === 'remove' ? 'Remove' : 'Add'}
                      </span>
                      <span className="text-sm font-semibold text-slate-900 break-words">
                        {line.description}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                      {line.quantity} {line.unit} × {formatNZD(line.rateNZD)}
                    </div>
                  </div>
                  <div className="font-mono text-sm font-bold tabular-nums shrink-0">
                    {formatNZD(line.totalNZD)}
                  </div>
                </div>
              ))}
              {v.lines.length === 0 && (
                <div className="p-3 text-xs text-slate-500">
                  This variation has a single agreed amount of {formatNZD(v.subtotalExGst)}.
                </div>
              )}
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1.5 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-600">Variation total ex GST</span>
              <span className="font-mono font-semibold tabular-nums">
                {formatNZD(v.subtotalExGst)}
              </span>
            </div>
            <div className="flex justify-between text-xs text-slate-500">
              <span>GST ({v.gstPercent}%)</span>
              <span className="font-mono tabular-nums">{formatNZD(v.gstNZD)}</span>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold">
              <span>Total inc GST</span>
              <span className="font-mono tabular-nums">{formatNZD(v.totalIncGstNZD)}</span>
            </div>
          </div>
        </section>

        {isApproved && v.approvedBy && (
          <section className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 space-y-2">
            <div className="flex items-center gap-2 text-emerald-900">
              <CheckCircle2 className="w-5 h-5" />
              <h2 className="text-sm font-bold">Approved and signed</h2>
            </div>
            <div className="text-sm text-emerald-950 space-y-1">
              <p>
                <strong>{v.approvedBy.name}</strong>
                {v.approvedBy.email ? ` · ${v.approvedBy.email}` : ''}
              </p>
              <p>Approved on {formatStamp(v.approvedBy.approvedAt)}</p>
              <p className="text-xs text-emerald-800">
                Version {v.approvedBy.version} · Recorded from IP {v.approvedBy.ipAddress || 'not recorded'}
              </p>
              {v.approvedBy.note && <p className="text-xs">Note: {v.approvedBy.note}</p>}
            </div>
            <p className="text-xs text-emerald-800">
              This approval is tied to {v.label} exactly as sent. The signed record stays with this
              version.
            </p>
          </section>
        )}

        {isDeclined && (
          <section className="rounded-2xl border border-rose-200 bg-rose-50 p-4 space-y-2">
            <div className="flex items-center gap-2 text-rose-900">
              <XCircle className="w-5 h-5" />
              <h2 className="text-sm font-bold">Declined</h2>
            </div>
            <p className="text-sm text-rose-950">
              Declined on {formatStamp(v.declinedAt)}
              {v.declinedByName ? ` by ${v.declinedByName}` : ''}
              {v.declinedByEmail ? ` (${v.declinedByEmail})` : ''}.
            </p>
            {v.declinedReason && <p className="text-xs text-rose-800">Reason: {v.declinedReason}</p>}
            <p className="text-xs text-rose-800">
              Ask Archtech for a new version if you want to revisit this work.
            </p>
          </section>
        )}

        {canAnswer && (
          <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4">
            <div>
              <h2 className="text-sm font-bold">Approve this variation</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Your name, email, time and network address are saved with this version.
              </p>
            </div>
            <form onSubmit={handleApprove} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="var-name">
                  Full name
                </label>
                <input
                  id="var-name"
                  type="text"
                  required
                  value={signerName}
                  onChange={(event) => setSignerName(event.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="var-email">
                  Email
                </label>
                <input
                  id="var-email"
                  type="email"
                  required
                  value={signerEmail}
                  onChange={(event) => setSignerEmail(event.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="var-note">
                  Note (optional)
                </label>
                <textarea
                  id="var-note"
                  rows={2}
                  value={approveNote}
                  onChange={(event) => setApproveNote(event.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <label className="flex items-start gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={termsAgreed}
                  onChange={(event) => setTermsAgreed(event.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  I approve this variation ({v.label}) and its scope and total of{' '}
                  <strong>{formatNZD(v.totalIncGstNZD)}</strong> inc GST.
                </span>
              </label>
              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                Approve variation
              </button>
            </form>

            <div className="border-t border-slate-100 pt-3">
              {!showDecline ? (
                <button
                  type="button"
                  onClick={() => setShowDecline(true)}
                  className="text-xs font-semibold text-slate-500 hover:text-rose-700"
                >
                  Decline this variation
                </button>
              ) : (
                <form onSubmit={handleDecline} className="space-y-2.5">
                  <h3 className="text-xs font-bold text-rose-800">Decline this variation</h3>
                  <input
                    type="text"
                    placeholder="Your name"
                    value={declineName}
                    onChange={(event) => setDeclineName(event.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                  <input
                    type="email"
                    placeholder="Your email"
                    value={declineEmail}
                    onChange={(event) => setDeclineEmail(event.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                  <textarea
                    rows={2}
                    placeholder="Reason (optional)"
                    value={declineReason}
                    onChange={(event) => setDeclineReason(event.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setShowDecline(false)}
                      className="flex-1 rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-semibold text-slate-600"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="flex-1 rounded-xl bg-rose-600 px-3 py-2.5 text-xs font-semibold text-white disabled:opacity-60"
                    >
                      Submit decline
                    </button>
                  </div>
                </form>
              )}
            </div>
          </section>
        )}

        <footer className="text-center text-[11px] text-slate-500 space-y-1 pb-6">
          <div className="flex items-center justify-center gap-1.5">
            <FileText className="w-3.5 h-3.5" /> {brand.tradingName}
          </div>
          {getBusinessAddressLine(brand) && <p>{getBusinessAddressLine(brand)}</p>}
          {getBusinessContactLine(brand) && <p>{getBusinessContactLine(brand)}</p>}
        </footer>
      </div>
    </div>
  );
};
