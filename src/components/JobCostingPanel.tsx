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
  if (category === 'materials') return 'bg-sky-50 text-sky-700 border-sky-200';
  if (category === 'labour') return 'bg-indigo-50 text-indigo-700 border-indigo-200';
  if (category === 'subcontract') return 'bg-amber-50 text-amber-800 border-amber-200';
  return 'bg-slate-100 text-slate-600 border-slate-200';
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
    <div className="space-y-4" data-testid="job-costing-panel">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-slate-900 text-sm">Job cost and gross profit</h3>
          <p className="text-xs text-slate-500">
            Live from purchase order receipts, time records and your added costs. Sell is the
            accepted quote plus approved variations.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void downloadPdf()}
          disabled={pdfBusy}
          data-testid="jc-pdf"
          className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          {pdfBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
          PDF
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

      {!costing.hasAcceptedQuote && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          No accepted quote for this job yet. Sell value shows approved variations only. Accept a
          quote to set the sell value and cost budget.
        </div>
      )}

      {/* Sell and profit summary */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Sell value (ex GST)
          </div>
          <div className="font-mono text-lg font-bold text-slate-900 tabular-nums mt-0.5" data-testid="jc-sell-ex">
            {formatNZD(costing.sellExGst)}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            {formatNZD(costing.sellIncGst)} inc GST
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">
            Quote {formatNZD(costing.quoteSellExGst)} + variations {formatNZD(costing.approvedVariationsExGst)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Cost so far (ex GST)
          </div>
          <div className="font-mono text-lg font-bold text-slate-900 tabular-nums mt-0.5" data-testid="jc-cost-sofar">
            {formatNZD(costing.costSoFarExGst)}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            Materials, labour, subcontract and other
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Forecast cost to finish (ex GST)
          </div>
          <div className="font-mono text-lg font-bold text-slate-900 tabular-nums mt-0.5" data-testid="jc-cost-finish">
            {formatNZD(costing.forecastCostToFinishExGst)}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            Total forecast cost {formatNZD(costing.forecastTotalCostExGst)} ex GST
          </div>
        </div>
        <div
          className={`rounded-xl border p-3 ${
            costing.belowMinimumGp
              ? 'border-amber-300 bg-amber-50'
              : 'border-emerald-200 bg-emerald-50'
          }`}
        >
          <div
            className={`text-[10px] font-semibold uppercase tracking-wide ${
              costing.belowMinimumGp ? 'text-amber-800' : 'text-emerald-700'
            }`}
          >
            Gross profit (ex GST)
          </div>
          <div
            className={`font-mono text-lg font-bold tabular-nums mt-0.5 ${
              costing.forecastGpExGst < 0
                ? 'text-rose-700'
                : costing.belowMinimumGp
                  ? 'text-amber-900'
                  : 'text-emerald-800'
            }`}
            data-testid="jc-gp-forecast"
          >
            {formatNZD(costing.forecastGpExGst)}
          </div>
          <div className="font-mono text-xs font-semibold text-slate-700 tabular-nums" data-testid="jc-gp-percent">
            {costing.sellExGst > 0 ? `${costing.forecastGpPercent}% GP` : 'No sell value'}
          </div>
          <div className="text-[10px] text-slate-600 mt-0.5">
            So far {formatNZD(costing.gpSoFarExGst)} · {costing.sellExGst > 0 ? `${costing.gpSoFarPercent}%` : 'No sell value'}
          </div>
          {costing.belowMinimumGp && (
            <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700" data-testid="jc-gp-warning">
              <AlertTriangle className="w-3 h-3" />
              Below minimum GP {costing.minimumGpPercent}%
            </div>
          )}
        </div>
      </div>

      <p className="text-[11px] text-slate-500">
        GST is taken out: costs and gross profit are ex GST. Sell shows both ex GST and inc GST.
        GST on sales is collected for IRD. GST on purchases is claimed.
      </p>

      {/* Cost by category */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-3 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-900">Cost so far by category (ex GST)</span>
          <span className="font-mono text-xs font-bold text-slate-900 tabular-nums">
            {formatNZD(costing.costSoFarExGst)}
          </span>
        </div>
        <div className="divide-y divide-slate-100 text-xs">
          <div className="p-3 flex items-start justify-between gap-3">
            <div>
              <div className="font-semibold text-slate-800">Materials</div>
              <div className="text-[11px] text-slate-500">Received purchase order receipts at invoice cost</div>
            </div>
            <span className="font-mono font-semibold text-slate-900 tabular-nums" data-testid="jc-materials">
              {formatNZD(costing.materialsCostExGst)}
            </span>
          </div>
          <div className="p-3 flex items-start justify-between gap-3">
            <div>
              <div className="font-semibold text-slate-800">Labour</div>
              <div className="text-[11px] text-slate-500">
                {costing.labourHours} h across {costing.timeEntryCount} time record{costing.timeEntryCount === 1 ? '' : 's'} at ${costing.labourRatePerHour}/h
              </div>
            </div>
            <span className="font-mono font-semibold text-slate-900 tabular-nums" data-testid="jc-labour">
              {formatNZD(costing.labourCostExGst)}
            </span>
          </div>
          <div className="p-3 flex items-start justify-between gap-3">
            <div>
              <div className="font-semibold text-slate-800">Subcontract</div>
              <div className="text-[11px] text-slate-500">Hand-added subcontractor costs</div>
            </div>
            <span className="font-mono font-semibold text-slate-900 tabular-nums" data-testid="jc-subcontract">
              {formatNZD(costing.subcontractCostExGst)}
            </span>
          </div>
          <div className="p-3 flex items-start justify-between gap-3">
            <div>
              <div className="font-semibold text-slate-800">Other</div>
              <div className="text-[11px] text-slate-500">Hand-added plant, cartage and other costs</div>
            </div>
            <span className="font-mono font-semibold text-slate-900 tabular-nums" data-testid="jc-other">
              {formatNZD(costing.otherCostExGst)}
            </span>
          </div>
        </div>
      </div>

      {/* Forecast note */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600">
        {costing.hasAcceptedQuote ? (
          <>
            Forecast cost to finish uses the accepted quote cost budget{' '}
            <span className="font-mono font-semibold text-slate-800">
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
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-3 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-bold text-slate-900">Subcontractor and other costs</div>
            <div className="text-[11px] text-slate-500">Add costs by hand. Enter amounts ex GST.</div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => openAdd('subcontract')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="w-3 h-3" /> Add subcontract
            </button>
            <button
              type="button"
              onClick={() => openAdd('other')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="w-3 h-3" /> Add other
            </button>
          </div>
        </div>
        {manualEntries.length === 0 ? (
          <div className="p-3 text-xs text-slate-500">
            No hand-added costs yet. Add a subcontractor invoice, crane hire or other job cost here.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {manualEntries.map((entry) => (
              <div key={entry.id} className="p-3 flex items-start justify-between gap-3" data-testid={`jc-manual-${entry.id}`}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${
                        entry.category === 'subcontract'
                          ? 'border-amber-200 bg-amber-50 text-amber-800'
                          : 'border-slate-200 bg-slate-100 text-slate-600'
                      }`}
                    >
                      {entry.category === 'subcontract' ? 'Subcontract' : 'Other'}
                    </span>
                    <span className="text-xs font-semibold text-slate-900 break-words">
                      {entry.description}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {entry.date}
                    {entry.supplier ? ` · ${entry.supplier}` : ''}
                    {entry.notes ? ` · ${entry.notes}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                    {formatNZD(entry.amountExGstNZD)}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${entry.description}`}
                    onClick={() => handleRemove(entry.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50"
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
        <details className="rounded-xl border border-slate-200 bg-white p-3">
          <summary className="cursor-pointer text-xs font-semibold text-slate-700">
            See all cost lines ({costing.costLines.length})
          </summary>
          <div className="mt-2 divide-y divide-slate-100">
            {costing.costLines.map((line) => (
              <div key={line.id} className="py-2 flex items-start justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${categoryTone(line.category)}`}>
                      {categoryLabel(line.category)}
                    </span>
                    <span className="font-medium text-slate-900 break-words">{line.description}</span>
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    {line.date}
                    {line.detail ? ` · ${line.detail}` : ''}
                  </div>
                </div>
                <span className="font-mono font-semibold text-slate-900 tabular-nums shrink-0">
                  {formatNZD(line.amountExGst)}
                </span>
              </div>
            ))}
          </div>
        </details>
      )}

      {/* Add cost modal */}
      {showAdd && (
        <div className="fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-2xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md max-h-[94dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white shadow-xl">
            <div className="px-4 py-3 border-b border-slate-100 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Add {category === 'subcontract' ? 'subcontractor' : 'other'} cost
                </h3>
                <p className="text-[11px] text-slate-500">
                  {project.projectNumber} · Enter the amount ex GST.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close add cost"
                onClick={() => setShowAdd(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAdd} className="p-4 space-y-3" data-testid="jc-add-form">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="jc-category">
                  Category
                </label>
                <select
                  id="jc-category"
                  value={category}
                  onChange={(event) => setCategory(event.target.value as 'subcontract' | 'other')}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                >
                  <option value="subcontract">Subcontractor</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="jc-description">
                  Description *
                </label>
                <input
                  id="jc-description"
                  type="text"
                  required
                  placeholder="e.g. Crane hire or flashing subcontractor"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="jc-amount">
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
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="jc-date">
                    Date *
                  </label>
                  <input
                    id="jc-date"
                    type="date"
                    required
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="jc-supplier">
                  Supplier or person (optional)
                </label>
                <input
                  id="jc-supplier"
                  type="text"
                  value={supplier}
                  onChange={(event) => setSupplier(event.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="jc-notes">
                  Note (optional)
                </label>
                <input
                  id="jc-notes"
                  type="text"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600">
                This cost adds to job cost so far now and lowers gross profit at the current labour
                and cost rates. It does not change the accepted quote.
              </div>
              <div className="flex gap-2 pb-2">
                <button
                  type="button"
                  onClick={() => setShowAdd(false)}
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-semibold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-[2] rounded-xl bg-slate-900 px-3 py-2.5 text-xs font-semibold text-white"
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
