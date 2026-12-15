import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Loader2,
  Minus,
  Pencil,
  Plus,
  Send,
  X,
  XCircle
} from 'lucide-react';
import type { Project, ProjectVariation, Quote } from '../types/crm';
import { useCompanySettings } from '../hooks/useCompanySettings';
import { useAuth } from '../contexts/AuthContext';
import {
  allocateServerNumber,
  collectLocalExistingNumbers,
  failedNumberMessage,
  voidServerNumber
} from '../lib/numberingApi';
import { publishClientVariation } from '../lib/variationApi';
import {
  approvedVariationSummary,
  cleanVariationLines,
  createVariationDraft,
  createVariationVersion,
  generateVariationManageToken,
  generateVariationToken,
  markVariationSent,
  normalizeVariationStatus,
  resolveVariationGstPercent,
  variationClientUrl,
  variationLabel,
  variationLineSignedTotal,
  variationTotals,
  variationVersion,
  type VariationLineInput
} from '../utils/variations';
import { formatNZD } from '../utils/formatters';

interface Props {
  project: Project;
  linkedQuote?: Quote;
  onUpdateProject: (project: Project) => void;
}

interface EditorState {
  mode: 'create' | 'edit-draft' | 'new-version';
  base?: ProjectVariation;
  title: string;
  description: string;
  reason: string;
  sourceType: 'job' | 'quote';
  lines: FormLine[];
}

interface FormLine extends VariationLineInput {
  key: string;
}

function emptyLine(): FormLine {
  return {
    key: `line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    description: '',
    quantity: 1,
    unit: 'ea',
    rateNZD: 0,
    kind: 'add'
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

function statusStyles(variation: ProjectVariation): string {
  const status = normalizeVariationStatus(variation.status);
  if (status === 'approved') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (status === 'declined') return 'bg-rose-50 text-rose-700 border-rose-200';
  if (status === 'sent') return 'bg-sky-50 text-sky-700 border-sky-200';
  return 'bg-slate-100 text-slate-600 border-slate-200';
}

function statusLabel(variation: ProjectVariation): string {
  const status = normalizeVariationStatus(variation.status);
  if (status === 'sent') return 'Sent';
  if (status === 'approved') return 'Approved';
  if (status === 'declined') return 'Declined';
  return 'Draft';
}

export const VariationsPanel: React.FC<Props> = ({ project, linkedQuote, onUpdateProject }) => {
  const companySettings = useCompanySettings();
  const { profile } = useAuth();
  const gstPercent = resolveVariationGstPercent(companySettings);
  const [message, setMessage] = useState<{ text: string; type: 'ok' | 'error' } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [saving, setSaving] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const projectRef = useRef(project);
  projectRef.current = project;

  const variations = project.variations || [];
  const summary = approvedVariationSummary(project, gstPercent);
  const sorted = useMemo(
    () =>
      [...variations].sort((a, b) =>
        String(b.requestedAt || '').localeCompare(String(a.requestedAt || ''))
      ),
    [variations]
  );
  const selected = selectedId ? variations.find((v) => v.id === selectedId) || null : null;

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(null), 6000);
    return () => window.clearTimeout(timer);
  }, [message]);

  const quoteAccepted = Boolean(linkedQuote && linkedQuote.status === 'accepted');

  const openCreate = () => {
    setEditor({
      mode: 'create',
      title: '',
      description: '',
      reason: '',
      sourceType: quoteAccepted ? 'quote' : 'job',
      lines: [emptyLine()]
    });
  };

  const openEditDraft = (variation: ProjectVariation) => {
    const existingLines: FormLine[] = (variation.lines || []).map((line) => ({
      key: line.id || `line-${Math.random().toString(36).slice(2, 8)}`,
      id: line.id,
      description: line.description,
      quantity: line.quantity,
      unit: line.unit,
      rateNZD: line.rateNZD,
      kind: line.kind
    }));
    if (existingLines.length === 0) {
      existingLines.push({
        ...emptyLine(),
        description: variation.title,
        quantity: 1,
        unit: 'ea',
        rateNZD: Number(variation.amountNZD) || 0,
        kind: 'add'
      });
    }
    setEditor({
      mode: 'edit-draft',
      base: variation,
      title: variation.title,
      description: variation.description || '',
      reason: variation.reason || '',
      sourceType: variation.sourceType || (variation.quoteId ? 'quote' : 'job'),
      lines: existingLines
    });
    setSelectedId(null);
  };

  const openNewVersion = (variation: ProjectVariation) => {
    const latest = variations
      .filter((v) => (v.groupId || v.id) === (variation.groupId || variation.id))
      .sort((a, b) => variationVersion(b) - variationVersion(a))[0] || variation;
    const existingLines: FormLine[] = (latest.lines || []).map((line) => ({
      key: line.id || `line-${Math.random().toString(36).slice(2, 8)}`,
      id: line.id,
      description: line.description,
      quantity: line.quantity,
      unit: line.unit,
      rateNZD: line.rateNZD,
      kind: line.kind
    }));
    if (existingLines.length === 0) {
      existingLines.push({
        ...emptyLine(),
        description: latest.title,
        quantity: 1,
        unit: 'ea',
        rateNZD: Number(latest.amountNZD) || 0,
        kind: 'add'
      });
    }
    setEditor({
      mode: 'new-version',
      base: latest,
      title: latest.title,
      description: latest.description || '',
      reason: latest.reason || '',
      sourceType: latest.sourceType || (latest.quoteId ? 'quote' : 'job'),
      lines: existingLines
    });
    setSelectedId(null);
  };

  const updateLine = (key: string, patch: Partial<FormLine>) => {
    setEditor((current) =>
      current
        ? {
            ...current,
            lines: current.lines.map((line) =>
              line.key === key ? { ...line, ...patch } : line
            )
          }
        : current
    );
  };

  const handleSaveEditor = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editor) return;
    const title = editor.title.trim();
    const reason = editor.reason.trim();
    const cleanLines = cleanVariationLines(editor.lines);
    if (!title) {
      setMessage({ text: 'Enter a variation title.', type: 'error' });
      return;
    }
    if (!reason) {
      setMessage({ text: 'Enter the reason for this variation.', type: 'error' });
      return;
    }
    if (cleanLines.length === 0) {
      setMessage({ text: 'Add at least one line with a description and quantity.', type: 'error' });
      return;
    }
    const input = {
      title,
      description: editor.description.trim(),
      reason,
      lines: cleanLines,
      gstPercent,
      sourceType: editor.sourceType,
      ...(editor.sourceType === 'quote' && linkedQuote
        ? { quoteId: linkedQuote.id, quoteNumber: linkedQuote.quoteNumber }
        : {})
    };
    setSaving(true);
    setMessage(null);

    if (editor.mode === 'create') {
      let allocation: Awaited<ReturnType<typeof allocateServerNumber>> | null = null;
      try {
        allocation = await allocateServerNumber(
          'variation',
          companySettings,
          collectLocalExistingNumbers(),
          `variation:${project.id}`
        );
        const draft = createVariationDraft({
          ...input,
          variationNumber: allocation.number
        });
        onUpdateProject({
          ...projectRef.current,
          variations: [...(projectRef.current.variations || []), draft]
        });
        setEditor(null);
        setMessage({
          text: `Draft ${variationLabel(draft)} saved with server number ${allocation.number}. Send it to the client to ask for approval.`,
          type: 'ok'
        });
      } catch (error) {
        const text = error instanceof Error ? error.message : 'The variation could not be saved.';
        if (allocation) {
          try {
            await voidServerNumber(allocation.id, text);
          } catch {
            // The number stays used and is never reused.
          }
          setMessage({ text: failedNumberMessage(allocation, text), type: 'error' });
        } else {
          setMessage({ text, type: 'error' });
        }
      } finally {
        setSaving(false);
      }
      return;
    }

    try {
      const base = editor.base || selected;
      if (!base) throw new Error('The variation being edited was not found.');
      const nextProject: Project =
        editor.mode === 'edit-draft'
          ? {
              ...projectRef.current,
              variations: (projectRef.current.variations || []).map((variation) => {
                if (variation.id !== base.id) return variation;
                const lines = cleanLines;
                const totals = variationTotals(
                  { lines, amountNZD: 0, gstPercent },
                  gstPercent
                );
                return {
                  ...variation,
                  ...input,
                  lines,
                  amountNZD: totals.subtotalExGst,
                  gstPercent: totals.gstPercent,
                  gstAmountNZD: totals.gstNZD,
                  totalIncGstNZD: totals.totalIncGstNZD,
                  updatedAt: new Date().toISOString()
                };
              })
            }
          : {
              ...projectRef.current,
              variations: [
                ...(projectRef.current.variations || []),
                createVariationVersion(base, input)
              ]
            };
      onUpdateProject(nextProject);
      const saved = nextProject.variations?.find((v) => v.title === title);
      setEditor(null);
      setMessage({
        text:
          editor.mode === 'new-version'
            ? `New draft version ${saved ? variationLabel(saved) : ''} saved. The old signed record stays tied to its version.`
            : 'Draft variation updated.',
        type: 'ok'
      });
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : 'The variation could not be saved.',
        type: 'error'
      });
    } finally {
      setSaving(false);
    }
  };

  const persistVariation = (nextVariation: ProjectVariation) => {
    onUpdateProject({
      ...projectRef.current,
      variations: (projectRef.current.variations || []).map((variation) =>
        variation.id === nextVariation.id ? nextVariation : variation
      )
    });
  };

  const handleSend = async (variation: ProjectVariation) => {
    const cleanLines = variation.lines || [];
    if (cleanLines.length === 0) {
      setMessage({ text: 'Add at least one line before sending this variation.', type: 'error' });
      return;
    }
    setSendingId(variation.id);
    setMessage(null);
    try {
      // Older pending variations had no server number. Give one when they are sent.
      let working = variation;
      if (!working.variationNumber) {
        const allocation = await allocateServerNumber(
          'variation',
          companySettings,
          collectLocalExistingNumbers(),
          `variation:${project.id}`
        );
        working = { ...working, variationNumber: allocation.number };
        persistVariation(working);
      }
      const version = variationVersion(working);
      const tokens = {
        clientToken: working.clientToken || generateVariationToken(working.id, version),
        clientManageToken:
          working.clientManageToken || generateVariationManageToken(working.id, version)
      };
      const sent = markVariationSent(working, tokens);
      const published = await publishClientVariation(sent, projectRef.current);
      persistVariation({
        ...sent,
        status: 'sent',
        sentAt: published.variation.sentAt || sent.sentAt,
        viewedAt: published.variation.viewedAt,
        updatedAt: published.updatedAt
      });
      setMessage({
        text: `${variationLabel(sent)} sent. Copy the client link and give it to the client.`,
        type: 'ok'
      });
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : 'The variation could not be sent.',
        type: 'error'
      });
    } finally {
      setSendingId(null);
    }
  };

  const copyLink = async (variation: ProjectVariation) => {
    if (!variation.clientToken) {
      setMessage({ text: 'Send the variation first to make the client link.', type: 'error' });
      return;
    }
    const url = variationClientUrl(variation, window.location.origin);
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(url);
        setMessage({ text: `Client link for ${variationLabel(variation)} copied.`, type: 'ok' });
        return;
      }
      throw new Error('No clipboard');
    } catch {
      setMessage({ text: `Client link: ${url}`, type: 'ok' });
    }
  };

  const openLink = (variation: ProjectVariation) => {
    if (!variation.clientToken) {
      setMessage({ text: 'Send the variation first to make the client link.', type: 'error' });
      return;
    }
    window.open(variationClientUrl(variation, window.location.origin), '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="space-y-4" data-testid="variations-panel">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-slate-900 text-sm">Client-approved variations</h3>
          <p className="text-xs text-slate-500">
            Added or removed work with its own price and GST. A variation only changes the job
            value after the client approves its link.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New variation</span>
        </button>
      </div>

      {message && (
        <div
          className={`rounded-xl border px-3 py-2.5 text-xs ${
            message.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
          role="status"
        >
          {message.text}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Approved ex GST
          </div>
          <div className="font-mono text-base font-bold text-emerald-700 tabular-nums mt-0.5">
            {formatNZD(summary.totals.subtotalExGst)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">GST</div>
          <div className="font-mono text-base font-bold text-slate-900 tabular-nums mt-0.5">
            {formatNZD(summary.totals.gstNZD)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Approved inc GST
          </div>
          <div className="font-mono text-base font-bold text-slate-900 tabular-nums mt-0.5">
            {formatNZD(summary.totals.totalIncGstNZD)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Approved versions
          </div>
          <div className="font-mono text-base font-bold text-slate-900 tabular-nums mt-0.5">
            {summary.records.length}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
        {sorted.map((variation) => {
          const status = normalizeVariationStatus(variation.status);
          const totals = variationTotals(variation, gstPercent);
          const isLatestEdition =
            variation.id ===
            sorted
              .filter((v) => (v.groupId || v.id) === (variation.groupId || variation.id))
              .sort((a, b) => variationVersion(b) - variationVersion(a))[0]?.id;
          const isReplaced = Boolean(variation.supersededById);
          return (
            <div key={variation.id} className="p-3 sm:p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-xs font-bold text-slate-900">
                      {variationLabel(variation)}
                    </span>
                    <span
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusStyles(variation)}`}
                    >
                      {statusLabel(variation)}
                    </span>
                    {!isLatestEdition && !isReplaced && (
                      <span className="text-[10px] text-slate-400">Earlier version</span>
                    )}
                    {isReplaced && (
                      <span className="text-[10px] text-amber-700">
                        Replaced by{' '}
                        {sorted.find((v) => v.id === variation.supersededById)
                          ? variationLabel(
                              sorted.find((v) => v.id === variation.supersededById) as ProjectVariation
                            )
                          : 'a newer version'}
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-semibold text-slate-900 mt-0.5 break-words">
                    {variation.title}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                    {variation.sourceType === 'quote'
                      ? `From accepted quote ${variation.quoteNumber || linkedQuote?.quoteNumber || ''}`
                      : 'Raised from the job'}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                    {formatNZD(totals.totalIncGstNZD)}
                  </div>
                  <div className="text-[10px] text-slate-400">inc GST</div>
                  <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                    {formatNZD(totals.subtotalExGst)} ex
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                <span>Draft {formatStamp(variation.requestedAt)}</span>
                {variation.sentAt && <span>Sent {formatStamp(variation.sentAt)}</span>}
                {status === 'approved' && variation.approvedAt && (
                  <span>Approved {formatStamp(variation.approvedAt)}</span>
                )}
                {status === 'declined' && variation.declinedAt && (
                  <span>Declined {formatStamp(variation.declinedAt)}</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedId(variation.id)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Open
                </button>
                {status === 'draft' && !isReplaced && (
                  <>
                    <button
                      type="button"
                      onClick={() => openEditDraft(variation)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" /> Edit draft
                    </button>
                    {(variation.lines || []).length > 0 ? (
                      <button
                        type="button"
                        onClick={() => void handleSend(variation)}
                        disabled={sendingId === variation.id}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                      >
                        {sendingId === variation.id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Send className="w-3 h-3" />
                        )}
                        Send to client
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-500">
                        Old record. Edit to add lines before sending.
                      </span>
                    )}
                  </>
                )}
                {status === 'sent' && !isReplaced && (
                  <>
                    <button
                      type="button"
                      onClick={() => void copyLink(variation)}
                      className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 cursor-pointer"
                    >
                      <Copy className="w-3 h-3" /> Copy link
                    </button>
                    <button
                      type="button"
                      onClick={() => openNewVersion(variation)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      New version
                    </button>
                  </>
                )}
                {(status === 'approved' || status === 'declined') && isLatestEdition && (
                  <button
                    type="button"
                    onClick={() => openNewVersion(variation)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    New version
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {sorted.length === 0 && (
          <div className="p-5 text-center text-xs text-slate-500">
            No variations yet. Raise one from this job or an accepted quote.
          </div>
        )}
      </div>

      {/* Editor modal */}
      {editor && (
        <div className="fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-2xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg max-h-[94dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white shadow-xl">
            <div className="sticky top-0 z-10 bg-white border-b border-slate-100 px-4 py-3 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editor.mode === 'create'
                    ? 'Raise a variation'
                    : editor.mode === 'edit-draft'
                      ? 'Edit draft variation'
                      : `New version of ${variationLabel(editor.base as ProjectVariation)}`}
                </h3>
                {editor.mode === 'new-version' && editor.base && (
                  <p className="text-[11px] text-slate-500">
                    Version {variationVersion(editor.base) + 1}. The signed record for version{' '}
                    {variationVersion(editor.base)} stays unchanged.
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label="Close variation form"
                onClick={() => setEditor(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditor} className="p-4 space-y-4" data-testid="variation-form">
              {editor.mode === 'create' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Raise from
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setEditor({ ...editor, sourceType: 'job' })}
                      className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                        editor.sourceType === 'job'
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 text-slate-700 bg-white'
                      }`}
                    >
                      This job
                    </button>
                    <button
                      type="button"
                      disabled={!quoteAccepted}
                      onClick={() => setEditor({ ...editor, sourceType: 'quote' })}
                      className={`rounded-xl border px-3 py-2 text-xs font-semibold disabled:opacity-40 ${
                        editor.sourceType === 'quote'
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 text-slate-700 bg-white'
                      }`}
                    >
                      {quoteAccepted
                        ? `Accepted quote ${linkedQuote?.quoteNumber || ''}`
                        : 'No accepted quote'}
                    </button>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="var-title">
                  Title *
                </label>
                <input
                  id="var-title"
                  type="text"
                  required
                  placeholder="e.g. Extra parapet flashing"
                  value={editor.title}
                  onChange={(event) => setEditor({ ...editor, title: event.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="var-reason">
                  Reason *
                </label>
                <textarea
                  id="var-reason"
                  required
                  rows={2}
                  placeholder="Why this work is needed"
                  value={editor.reason}
                  onChange={(event) => setEditor({ ...editor, reason: event.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="var-desc">
                  Scope description
                </label>
                <textarea
                  id="var-desc"
                  rows={2}
                  value={editor.description}
                  onChange={(event) => setEditor({ ...editor, description: event.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">Lines</span>
                  <button
                    type="button"
                    onClick={() =>
                      setEditor({ ...editor, lines: [...editor.lines, emptyLine()] })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                  >
                    <Plus className="w-3 h-3" /> Add line
                  </button>
                </div>
                {editor.lines.map((line, index) => {
                  const lineTotal = variationLineSignedTotal(line);
                  return (
                    <div
                      key={line.key}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-2"
                      data-testid={`variation-line-${index + 1}`}
                    >
                      <div className="flex items-center gap-2">
                        <div className="grid grid-cols-2 gap-1 flex-1">
                          <button
                            type="button"
                            onClick={() => updateLine(line.key, { kind: 'add' })}
                            className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold ${
                              line.kind === 'add'
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                : 'border-slate-200 bg-white text-slate-500'
                            }`}
                          >
                            <Plus className="w-3 h-3" /> Add
                          </button>
                          <button
                            type="button"
                            onClick={() => updateLine(line.key, { kind: 'remove' })}
                            className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold ${
                              line.kind === 'remove'
                                ? 'border-rose-300 bg-rose-50 text-rose-800'
                                : 'border-slate-200 bg-white text-slate-500'
                            }`}
                          >
                            <Minus className="w-3 h-3" /> Remove
                          </button>
                        </div>
                        {editor.lines.length > 1 && (
                          <button
                            type="button"
                            aria-label={`Remove line ${index + 1}`}
                            onClick={() =>
                              setEditor({
                                ...editor,
                                lines: editor.lines.filter((item) => item.key !== line.key)
                              })
                            }
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        aria-label={`Line ${index + 1} description`}
                        placeholder="Line description *"
                        value={line.description}
                        onChange={(event) =>
                          updateLine(line.key, { description: event.target.value })
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm"
                      />
                      <div className="grid grid-cols-3 gap-2">
                        <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide">
                          Qty
                          <input
                            type="number"
                            min={0}
                            step="any"
                            aria-label={`Line ${index + 1} quantity`}
                            value={line.quantity}
                            onChange={(event) =>
                              updateLine(line.key, { quantity: Number(event.target.value) })
                            }
                            className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm font-mono"
                          />
                        </label>
                        <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide">
                          Unit
                          <input
                            type="text"
                            aria-label={`Line ${index + 1} unit`}
                            value={line.unit}
                            onChange={(event) =>
                              updateLine(line.key, { unit: event.target.value })
                            }
                            className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
                          />
                        </label>
                        <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide">
                          Rate ex GST
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            aria-label={`Line ${index + 1} rate`}
                            value={line.rateNZD}
                            onChange={(event) =>
                              updateLine(line.key, { rateNZD: Number(event.target.value) })
                            }
                            className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm font-mono"
                          />
                        </label>
                      </div>
                      <div className="text-right font-mono text-xs font-semibold text-slate-700 tabular-nums">
                        Line total {formatNZD(lineTotal)} ex GST
                      </div>
                    </div>
                  );
                })}
              </div>

              {(() => {
                const previewLines = cleanVariationLines(editor.lines);
                const preview = variationTotals(
                  { lines: previewLines, amountNZD: 0, gstPercent },
                  gstPercent
                );
                return (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1 text-sm">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Variation total ex GST</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatNZD(preview.subtotalExGst)}
                      </span>
                    </div>
                    <div className="flex justify-between text-xs text-slate-500">
                      <span>GST ({preview.gstPercent}%)</span>
                      <span className="font-mono tabular-nums">{formatNZD(preview.gstNZD)}</span>
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-1 font-bold">
                      <span>Total inc GST</span>
                      <span className="font-mono tabular-nums">
                        {formatNZD(preview.totalIncGstNZD)}
                      </span>
                    </div>
                  </div>
                );
              })()}

              <div className="flex gap-2 pb-2">
                <button
                  type="button"
                  onClick={() => setEditor(null)}
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-semibold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-[2] inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2.5 text-xs font-semibold text-white disabled:opacity-60"
                >
                  {saving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileText className="w-3.5 h-3.5" />
                  )}
                  {editor.mode === 'create' ? 'Save draft' : 'Save variation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detail modal */}
      {selected && (
        <div className="fixed inset-0 z-[65] bg-slate-900/50 backdrop-blur-2xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg max-h-[94dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white shadow-xl">
            <div className="sticky top-0 z-10 bg-[#0B1526] text-white px-4 py-3 flex items-start justify-between gap-3 rounded-t-2xl">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-bold">{variationLabel(selected)}</span>
                  <span
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusStyles(selected)}`}
                  >
                    {statusLabel(selected)}
                  </span>
                  {selected.supersededById && (
                    <span className="text-[10px] text-amber-200">Replaced by a newer version</span>
                  )}
                </div>
                <div className="text-xs text-slate-300 truncate mt-0.5">{selected.title}</div>
              </div>
              <button
                type="button"
                aria-label="Close variation details"
                onClick={() => setSelectedId(null)}
                className="p-1 rounded-lg text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4 text-sm" data-testid="variation-detail">
              {selected.clientToken && (
                <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 space-y-2">
                  <div className="text-xs font-semibold text-sky-900">Client link</div>
                  <div className="text-[11px] text-sky-800 break-all font-mono">
                    {variationClientUrl(selected, window.location.origin)}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void copyLink(selected)}
                      className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-semibold text-white"
                    >
                      <Copy className="w-3 h-3" /> Copy link
                    </button>
                    <button
                      type="button"
                      onClick={() => openLink(selected)}
                      className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-sky-800"
                    >
                      <ExternalLink className="w-3 h-3" /> Open link
                    </button>
                  </div>
                  <p className="text-[11px] text-sky-800">
                    The client page shows scope, reason, lines and totals only. No cost or margin is
                    sent.
                  </p>
                </div>
              )}

              <div className="rounded-xl border border-slate-200 p-3 space-y-1.5 text-xs">
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Raised from</span>
                  <span className="font-semibold text-slate-900 text-right">
                    {selected.sourceType === 'quote'
                      ? `Accepted quote ${selected.quoteNumber || linkedQuote?.quoteNumber || ''}`
                      : 'Job'}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Version</span>
                  <span className="font-semibold text-slate-900">
                    v{variationVersion(selected)}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Draft date</span>
                  <span className="text-slate-900">{formatStamp(selected.requestedAt)}</span>
                </div>
                {selected.sentAt && (
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Sent</span>
                    <span className="text-slate-900">{formatStamp(selected.sentAt)}</span>
                  </div>
                )}
                {selected.viewedAt && (
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Viewed by client</span>
                    <span className="text-slate-900">{formatStamp(selected.viewedAt)}</span>
                  </div>
                )}
                {selected.approvedAt && (
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Approved</span>
                    <span className="text-emerald-700 font-semibold">
                      {formatStamp(selected.approvedAt)}
                    </span>
                  </div>
                )}
                {selected.declinedAt && (
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Declined</span>
                    <span className="text-rose-700 font-semibold">
                      {formatStamp(selected.declinedAt)}
                    </span>
                  </div>
                )}
              </div>

              {selected.reason && (
                <div>
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1">
                    Reason
                  </div>
                  <p className="text-sm text-slate-700 whitespace-pre-line">{selected.reason}</p>
                </div>
              )}
              {selected.description && (
                <div>
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1">
                    Scope
                  </div>
                  <p className="text-sm text-slate-700 whitespace-pre-line">
                    {selected.description}
                  </p>
                </div>
              )}

              <div>
                <div className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1.5">
                  Lines
                </div>
                <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {(selected.lines || []).map((line) => (
                    <div key={line.id} className="p-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 break-words">
                          <span
                            className={`mr-1.5 rounded px-1 py-0.5 text-[10px] font-bold ${
                              line.kind === 'remove'
                                ? 'bg-rose-50 text-rose-700'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {line.kind === 'remove' ? 'Remove' : 'Add'}
                          </span>
                          {line.description}
                        </div>
                        <div className="text-xs text-slate-500 font-mono mt-0.5">
                          {line.quantity} {line.unit} × {formatNZD(line.rateNZD)}
                        </div>
                      </div>
                      <div className="font-mono text-sm font-bold shrink-0 tabular-nums">
                        {formatNZD(variationLineSignedTotal(line))}
                      </div>
                    </div>
                  ))}
                  {(selected.lines || []).length === 0 && (
                    <div className="p-2.5 text-xs text-slate-500">
                      Older variation with one amount: {formatNZD(selected.amountNZD)} ex GST.
                    </div>
                  )}
                </div>
              </div>

              {(() => {
                const totals = variationTotals(selected, gstPercent);
                return (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1.5 text-sm">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Total ex GST</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatNZD(totals.subtotalExGst)}
                      </span>
                    </div>
                    <div className="flex justify-between text-xs text-slate-500">
                      <span>GST ({totals.gstPercent}%)</span>
                      <span className="font-mono tabular-nums">{formatNZD(totals.gstNZD)}</span>
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold">
                      <span>Total inc GST</span>
                      <span className="font-mono tabular-nums">
                        {formatNZD(totals.totalIncGstNZD)}
                      </span>
                    </div>
                  </div>
                );
              })()}

              {selected.approvedBy && selected.status === 'approved' && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 space-y-1 text-xs text-emerald-950">
                  <div className="flex items-center gap-1.5 font-bold text-sm text-emerald-900">
                    <CheckCircle2 className="w-4 h-4" /> Signed approval record
                  </div>
                  <p>
                    <strong>{selected.approvedBy.name}</strong>
                    {selected.approvedBy.email ? ` · ${selected.approvedBy.email}` : ''}
                  </p>
                  <p>Approved {formatStamp(selected.approvedBy.approvedAt)}</p>
                  <p>
                    Version {selected.approvedBy.version} · IP{' '}
                    {selected.approvedBy.ipAddress || 'not recorded'}
                  </p>
                  {selected.approvedBy.userAgent && (
                    <p className="break-words text-emerald-800">
                      Device: {selected.approvedBy.userAgent}
                    </p>
                  )}
                  {selected.approvedBy.note && <p>Note: {selected.approvedBy.note}</p>}
                  <p className="text-emerald-800">
                    Tied to the exact version sent. Later edits make a new version.
                  </p>
                </div>
              )}

              {selected.status === 'declined' && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 space-y-1 text-xs text-rose-950">
                  <div className="flex items-center gap-1.5 font-bold text-sm text-rose-900">
                    <XCircle className="w-4 h-4" /> Declined by client
                  </div>
                  <p>
                    {selected.declinedByName || 'Client'}
                    {selected.declinedByEmail ? ` · ${selected.declinedByEmail}` : ''}
                  </p>
                  <p>Declined {formatStamp(selected.declinedAt)}</p>
                  {selected.declinedReason && <p>Reason: {selected.declinedReason}</p>}
                  {selected.declinedIpAddress && <p>IP {selected.declinedIpAddress}</p>}
                </div>
              )}

              {selected.status === 'approved' && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    This approved variation adds to the job value, quote summary and job cost report.
                  </span>
                </div>
              )}
              {selected.status === 'declined' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 flex items-start gap-2">
                  <Clock className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>Not live work. Raise a new version if the client wants to change it.</span>
                </div>
              )}
              {selected.status === 'draft' && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>Not live work and not in the job value until the client approves it.</span>
                </div>
              )}

              <div className="flex flex-wrap gap-2 pb-2">
                {selected.status === 'draft' && !selected.supersededById && (
                  <>
                    <button
                      type="button"
                      onClick={() => openEditDraft(selected)}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-semibold text-slate-700"
                    >
                      <Pencil className="w-3.5 h-3.5" /> Edit draft
                    </button>
                    {(selected.lines || []).length > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleSend(selected)}
                        disabled={sendingId === selected.id}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2.5 text-xs font-semibold text-white disabled:opacity-60"
                      >
                        {sendingId === selected.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        Send to client
                      </button>
                    )}
                  </>
                )}
                {(selected.status === 'sent' ||
                  selected.status === 'approved' ||
                  selected.status === 'declined') &&
                  !selected.supersededById && (
                    <button
                      type="button"
                      onClick={() => openNewVersion(selected)}
                      className="flex-1 rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-semibold text-slate-700"
                    >
                      New version
                    </button>
                  )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
