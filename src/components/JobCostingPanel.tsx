import React, { useMemo, useState } from 'react';
import { AlertTriangle, Download, Loader2, Plus, Trash2, X } from 'lucide-react';
import type { Project, Quote } from '../types/crm';
import { useCompanySettings } from '../hooks/useCompanySettings';
import { resolveBusinessDocumentBrand } from '../lib/businessDetails';
import {
  computeJobCosting,
  createJobCostEntry,
  type JobCostLineCategory
} from '../utils/jobCosting';
import { formatNZD } from '../utils/formatters';
import { buildJobCostReport } from '../utils/jobCostReport';
import { generateJobCostReportPdf } from '../utils/jobCostReportPdf';

interface Props {
  project: Project;
  quotes?: Quote[];
  onUpdateProject: (project: Project) => void;
}

function categoryLabel(category: JobCostLineCategory): string {
  if (category === 'materials') return 'Materials';
  if (category === 'labour') return 'Labour';
  if (category === 'subcontract') return 'Subcontract';
  return 'Other';
}

function categoryTone(category: JobCostLineCategory): string {
  if (category === 'materials') return 'bg-cobalt-tint text-cobalt border-cobalt/30';
  if (category === 'labour') return 'bg-cobalt-tint text-cobalt border-cobalt/30';
  if (category === 'subcontract') return 'bg-warning-tint text-warning border-warning/30';
  return 'bg-sunken text-ink-2 border-line';
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export const JobCostingPanel: React.FC<Props> = ({ project, quotes = [], onUpdateProject }) => {
  const settings = useCompanySettings();
  const costing = useMemo(
    () => computeJobCosting(project, quotes, settings),
    [project, quotes, settings]
  );
  const [showAdd, setShowAdd] = useState(false);
  const [category, setCategory] = useState<'subcontract' | 'other'>('subcontract');
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIso());
  const [supplier, setSupplier] = useState('');
  const [notes, setNotes] = useState('');
  const [message, setMessage] = useState<{ text: string; type: 'ok' | 'error' } | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);

  const openAdd = (nextCategory: 'subcontract' | 'other') => {
    setCategory(nextCategory);
    setDescription('');
    setAmount('');
    setDate(todayIso());
    setSupplier('');
    setNotes('');
    setMessage(null);
    setShowAdd(true);
  };

  const handleAdd = (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const entry = createJobCostEntry({
        category,
        description,
        amountExGstNZD: Number(amount),
        date,
        supplier,
        notes
      });
      onUpdateProject({
        ...project,
        jobCostEntries: [...(project.jobCostEntries || []), entry]
      });
      setShowAdd(false);
      setMessage({
        text: `${category === 'subcontract' ? 'Subcontractor' : 'Other'} cost added: ${description.trim()} ${formatNZD(entry.amountExGstNZD)} ex GST.`,
        type: 'ok'
      });
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : 'The cost could not be added.',
        type: 'error'
      });
    }
  };

  const handleRemove = (entryId: string) => {
    const target = (project.jobCostEntries || []).find((entry) => entry.id === entryId);
    onUpdateProject({
      ...project,
      jobCostEntries: (project.jobCostEntries || []).filter((entry) => entry.id !== entryId)
    });
    setMessage({
      text: target ? `Cost removed: ${target.description} ${formatNZD(target.amountExGstNZD)} ex GST.` : 'Cost removed.',
      type: 'ok'
    });
  };

  const downloadPdf = async () => {
    setPdfBusy(true);
    setMessage(null);
    try {
      const report = buildJobCostReport([project], quotes, settings);
      const brand = resolveBusinessDocumentBrand(settings);
      const bytes = await generateJobCostReportPdf({
        report,
        brand,
        title: 'JOB COST REPORT',
        subtitle: `${project.projectNumber} · ${project.clientName}`
      });
      const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${project.projectNumber || 'job'}-job-cost-report.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : 'The job cost PDF could not be made.',
        type: 'error'
      });
    } finally {
      setPdfBusy(false);
    }
  };

  const manualEntries = project.jobCostEntries || [];

  return (
    <div className="space-y-4 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_select]:min-w-11 max-lg:[&_textarea]:min-h-11 max-lg:[&_summary]:min-h-11" data-testid="job-costing-panel">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-ink text-sm">Job cost and gross profit</h3>
          <p className="text-xs text-muted">
            Live from purchase order receipts, time records and your added costs. Sell is the
            accepted quote plus approved variations.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void downloadPdf()}
          disabled={pdfBusy}
          data-testid="jc-pdf"
          className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-white px-2.5 py-2 text-xs font-semibold text-ink-2 hover:bg-raised disabled:opacity-60"
        >
          {pdfBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
          PDF
        </button>
      </div>

      {message && (
        <div
          className={`rounded-xl border px-3 py-2.5 text-xs ${
            message.type === 'ok'
              ? 'border-success/30 bg-success-tint text-success'
              : 'border-danger/30 bg-danger-tint text-danger'
          }`}
          role="status"
        >
          {message.text}
        </div>
      )}

      {!costing.hasAcceptedQuote && (
        <div className="rounded-xl border border-warning/30 bg-warning-tint p-3 text-xs text-warning">
          No accepted quote for this job yet. Sell value shows approved variations only. Accept a
          quote to set the sell value and cost budget.
        </div>
      )}

      {/* Sell and profit summary */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-xl border border-line bg-raised p-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted">
            Sell value (ex GST)
          </div>
          <div className="font-mono text-lg font-bold text-ink tabular-nums mt-0.5" data-testid="jc-sell-ex">
            {formatNZD(costing.sellExGst)}
          </div>
          <div className="text-xs text-muted mt-0.5">
            {formatNZD(costing.sellIncGst)} inc GST
          </div>
          <div className="text-xs text-muted mt-0.5">
            Quote {formatNZD(costing.quoteSellExGst)} + variations {formatNZD(costing.approvedVariationsExGst)}
          </div>
        </div>
        <div className="rounded-xl border border-line bg-raised p-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted">
            Cost so far (ex GST)
          </div>
          <div className="font-mono text-lg font-bold text-ink tabular-nums mt-0.5" data-testid="jc-cost-sofar">
            {formatNZD(costing.costSoFarExGst)}
          </div>
          <div className="text-xs text-muted mt-0.5">
            Materials, labour, subcontract and other
          </div>
        </div>
        <div className="rounded-xl border border-line bg-raised p-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted">
            Forecast cost to finish (ex GST)
          </div>
          <div className="font-mono text-lg font-bold text-ink tabular-nums mt-0.5" data-testid="jc-cost-finish">
            {formatNZD(costing.forecastCostToFinishExGst)}
          </div>
          <div className="text-xs text-muted mt-0.5">
            Total forecast cost {formatNZD(costing.forecastTotalCostExGst)} ex GST
          </div>
        </div>
        <div
          className={`rounded-xl border p-3 ${
            costing.belowMinimumGp
              ? 'border-warning/30 bg-warning-tint'
              : 'border-success/30 bg-success-tint'
          }`}
        >
          <div
            className={`text-xs font-semibold uppercase tracking-wide ${
              costing.belowMinimumGp ? 'text-warning' : 'text-success'
            }`}
          >
            Gross profit (ex GST)
          </div>
          <div
            className={`font-mono text-lg font-bold tabular-nums mt-0.5 ${
              costing.forecastGpExGst < 0
                ? 'text-danger'
                : costing.belowMinimumGp
                  ? 'text-warning'
                  : 'text-success'
            }`}
            data-testid="jc-gp-forecast"
          >
            {formatNZD(costing.forecastGpExGst)}
          </div>
          <div className="font-mono text-xs font-semibold text-ink-2 tabular-nums" data-testid="jc-gp-percent">
            {costing.sellExGst > 0 ? `${costing.forecastGpPercent}% GP` : 'No sell value'}
          </div>
          <div className="text-xs text-ink-2 mt-0.5">
            So far {formatNZD(costing.gpSoFarExGst)} · {costing.sellExGst > 0 ? `${costing.gpSoFarPercent}%` : 'No sell value'}
          </div>
          {costing.belowMinimumGp && (
            <div className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-warning" data-testid="jc-gp-warning">
              <AlertTriangle className="w-3 h-3" />
              Below minimum GP {costing.minimumGpPercent}%
            </div>
          )}
        </div>
      </div>

      <p className="text-xs text-muted">
        GST is taken out: costs and gross profit are ex GST. Sell shows both ex GST and inc GST.
        GST on sales is collected for IRD. GST on purchases is claimed.
      </p>

      {/* Cost by category */}
      <div className="rounded-xl border border-line bg-white overflow-hidden">
        <div className="px-3 py-2.5 border-b border-line flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-ink">Cost so far by category (ex GST)</span>
          <span className="font-mono text-xs font-bold text-ink tabular-nums">
            {formatNZD(costing.costSoFarExGst)}
          </span>
        </div>
        <div className="divide-y divide-line text-xs">
          <div className="p-3 flex items-start justify-between gap-3">
            <div>
              <div className="font-semibold text-ink">Materials</div>
              <div className="text-xs text-muted">Received purchase order receipts at invoice cost</div>
            </div>
            <span className="font-mono font-semibold text-ink tabular-nums" data-testid="jc-materials">
              {formatNZD(costing.materialsCostExGst)}
            </span>
          </div>
          <div className="p-3 flex items-start justify-between gap-3">
            <div>
              <div className="font-semibold text-ink">Labour</div>
              <div className="text-xs text-muted">
                {costing.labourHours} h across {costing.timeEntryCount} time record{costing.timeEntryCount === 1 ? '' : 's'} at ${costing.labourRatePerHour}/h
              </div>
            </div>
            <span className="font-mono font-semibold text-ink tabular-nums" data-testid="jc-labour">
              {formatNZD(costing.labourCostExGst)}
            </span>
          </div>
          <div className="p-3 flex items-start justify-between gap-3">
            <div>
              <div className="font-semibold text-ink">Subcontract</div>
              <div className="text-xs text-muted">Hand-added subcontractor costs</div>
            </div>
            <span className="font-mono font-semibold text-ink tabular-nums" data-testid="jc-subcontract">
              {formatNZD(costing.subcontractCostExGst)}
            </span>
          </div>
          <div className="p-3 flex items-start justify-between gap-3">
            <div>
              <div className="font-semibold text-ink">Other</div>
              <div className="text-xs text-muted">Hand-added plant, cartage and other costs</div>
            </div>
            <span className="font-mono font-semibold text-ink tabular-nums" data-testid="jc-other">
              {formatNZD(costing.otherCostExGst)}
            </span>
          </div>
        </div>
      </div>

      {/* Forecast note */}
      <div className="rounded-xl border border-line bg-raised p-3 text-xs text-ink-2">
        {costing.hasAcceptedQuote ? (
          <>
            Forecast cost to finish uses the accepted quote cost budget{' '}
            <span className="font-mono font-semibold text-ink">
              {formatNZD(costing.quoteCostBudgetExGst)}
            </span>{' '}
            less materials and labour spent so far. Hand-added costs are added at cost. Quote cost
            budget {formatNZD(costing.quoteCostBudgetExGst)} plus hand-added costs and any spend over
            budget gives total forecast cost {formatNZD(costing.forecastTotalCostExGst)}.
          </>
        ) : (
          'No quote cost budget yet, so forecast cost to finish is zero until costs or a quote exist.'
        )}
      </div>

      {/* Hand-added costs */}
      <div className="rounded-xl border border-line bg-white overflow-hidden">
        <div className="px-3 py-2.5 border-b border-line flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-bold text-ink">Subcontractor and other costs</div>
            <div className="text-xs text-muted">Add costs by hand. Enter amounts ex GST.</div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => openAdd('subcontract')}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs font-semibold text-ink-2 hover:bg-raised"
            >
              <Plus className="w-3 h-3" /> Add subcontract
            </button>
            <button
              type="button"
              onClick={() => openAdd('other')}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs font-semibold text-ink-2 hover:bg-raised"
            >
              <Plus className="w-3 h-3" /> Add other
            </button>
          </div>
        </div>
        {manualEntries.length === 0 ? (
          <div className="p-3 text-xs text-muted">
            No hand-added costs yet. Add a subcontractor invoice, crane hire or other job cost here.
          </div>
        ) : (
          <div className="divide-y divide-line">
            {manualEntries.map((entry) => (
              <div key={entry.id} className="p-3 flex items-start justify-between gap-3" data-testid={`jc-manual-${entry.id}`}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded-full border px-1.5 py-0.5 text-xs font-semibold ${
                        entry.category === 'subcontract'
                          ? 'border-warning/30 bg-warning-tint text-warning'
                          : 'border-line bg-sunken text-ink-2'
                      }`}
                    >
                      {entry.category === 'subcontract' ? 'Subcontract' : 'Other'}
                    </span>
                    <span className="text-xs font-semibold text-ink break-words">
                      {entry.description}
                    </span>
                  </div>
                  <div className="text-xs text-muted mt-0.5">
                    {entry.date}
                    {entry.supplier ? ` · ${entry.supplier}` : ''}
                    {entry.notes ? ` · ${entry.notes}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-xs font-semibold text-ink tabular-nums">
                    {formatNZD(entry.amountExGstNZD)}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${entry.description}`}
                    onClick={() => handleRemove(entry.id)}
                    className="p-1.5 rounded-lg text-muted hover:text-danger hover:bg-danger-tint"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Cost lines behind a tap */}
      {costing.costLines.length > 0 && (
        <details className="rounded-xl border border-line bg-white p-3">
          <summary className="cursor-pointer text-xs font-semibold text-ink-2">
            See all cost lines ({costing.costLines.length})
          </summary>
          <div className="mt-2 divide-y divide-line">
            {costing.costLines.map((line) => (
              <div key={line.id} className="py-2 flex items-start justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`rounded-full border px-1.5 py-0.5 text-xs font-semibold ${categoryTone(line.category)}`}>
                      {categoryLabel(line.category)}
                    </span>
                    <span className="font-medium text-ink break-words">{line.description}</span>
                  </div>
                  <div className="text-xs text-muted mt-0.5">
                    {line.date}
                    {line.detail ? ` · ${line.detail}` : ''}
                  </div>
                </div>
                <span className="font-mono font-semibold text-ink tabular-nums shrink-0">
                  {formatNZD(line.amountExGst)}
                </span>
              </div>
            ))}
          </div>
        </details>
      )}

      {/* Add cost modal */}
      {showAdd && (
        <div className="fixed inset-0 z-[70] bg-ink/50 backdrop-blur-2xs flex items-end sm:items-center justify-center p-0 sm:p-4 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11">
          <div className="w-full sm:max-w-md max-h-[94dvh] overflow-y-auto rounded-t-lg sm:rounded-lg bg-white ">
            <div className="px-4 py-3 border-b border-line flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-ink">
                  Add {category === 'subcontract' ? 'subcontractor' : 'other'} cost
                </h3>
                <p className="text-xs text-muted">
                  {project.projectNumber} · Enter the amount ex GST.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close add cost"
                onClick={() => setShowAdd(false)}
                className="p-1.5 rounded-lg text-muted hover:text-ink-2"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAdd} className="p-4 space-y-3" data-testid="jc-add-form">
              <div>
                <label className="block text-xs font-semibold text-ink-2 mb-1" htmlFor="jc-category">
                  Category
                </label>
                <select
                  id="jc-category"
                  value={category}
                  onChange={(event) => setCategory(event.target.value as 'subcontract' | 'other')}
                  className="w-full rounded-xl border border-line-strong px-3 py-2.5 text-sm"
                >
                  <option value="subcontract">Subcontractor</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink-2 mb-1" htmlFor="jc-description">
                  Description *
                </label>
                <input
                  id="jc-description"
                  type="text"
                  required
                  placeholder="e.g. Crane hire or flashing subcontractor"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  className="w-full rounded-xl border border-line-strong px-3 py-2.5 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-ink-2 mb-1" htmlFor="jc-amount">
                    Amount ex GST *
                  </label>
                  <input
                    id="jc-amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    className="w-full rounded-xl border border-line-strong px-3 py-2.5 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink-2 mb-1" htmlFor="jc-date">
                    Date *
                  </label>
                  <input
                    id="jc-date"
                    type="date"
                    required
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                    className="w-full rounded-xl border border-line-strong px-3 py-2.5 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink-2 mb-1" htmlFor="jc-supplier">
                  Supplier or person (optional)
                </label>
                <input
                  id="jc-supplier"
                  type="text"
                  value={supplier}
                  onChange={(event) => setSupplier(event.target.value)}
                  className="w-full rounded-xl border border-line-strong px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-ink-2 mb-1" htmlFor="jc-notes">
                  Note (optional)
                </label>
                <input
                  id="jc-notes"
                  type="text"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  className="w-full rounded-xl border border-line-strong px-3 py-2.5 text-sm"
                />
              </div>
              <div className="rounded-xl bg-raised border border-line px-3 py-2 text-xs text-ink-2">
                This cost adds to job cost so far now and lowers gross profit at the current labour
                and cost rates. It does not change the accepted quote.
              </div>
              <div className="flex gap-2 pb-2">
                <button
                  type="button"
                  onClick={() => setShowAdd(false)}
                  className="flex-1 rounded-xl border border-line-strong px-3 py-2.5 text-xs font-semibold text-ink-2"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-[2] rounded-xl bg-ink px-3 py-2.5 text-xs font-semibold text-white"
                >
                  Add cost
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
