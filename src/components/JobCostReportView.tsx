import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  Loader2
} from 'lucide-react';
import type { Project, Quote } from '../types/crm';
import { useCompanySettings } from '../hooks/useCompanySettings';
import { resolveBusinessDocumentBrand } from '../lib/businessDetails';
import {
  buildJobCostReport,
  describeReportFilters,
  type JobCostReportFilters,
  type JobCostReportResult,
  type JobCostReportRow
} from '../utils/jobCostReport';
import { generateJobCostReportPdf } from '../utils/jobCostReportPdf';
import { jobStatusLabel, type JobCostLineCategory } from '../utils/jobCosting';
import { formatNZD } from '../utils/formatters';

interface Props {
  projects: Project[];
  quotes: Quote[];
  onOpenJob: (projectId: string) => void;
}

const STATUS_OPTIONS: Array<{ value: Project['status'] | 'all'; label: string }> = [
  { value: 'all', label: 'All statuses' },
  { value: 'pre_construction', label: 'Pre-construction' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'snagging', label: 'Snagging' },
  { value: 'completed', label: 'Completed' },
  { value: 'on_hold', label: 'On hold' }
];

function signedNZD(value: number): string {
  if (value > 0) return `+${formatNZD(value)}`;
  return formatNZD(value);
}

function statusTone(status: Project['status']): string {
  if (status === 'completed') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  if (status === 'in_progress') return 'border-sky-200 bg-sky-50 text-sky-700';
  if (status === 'snagging') return 'border-amber-200 bg-amber-50 text-amber-800';
  if (status === 'on_hold') return 'border-rose-200 bg-rose-50 text-rose-700';
  return 'border-slate-200 bg-slate-100 text-slate-600';
}

function categoryTitle(category: JobCostLineCategory): string {
  if (category === 'materials') return 'Materials';
  if (category === 'labour') return 'Labour';
  if (category === 'subcontract') return 'Subcontract';
  return 'Other';
}

export const JobCostReportView: React.FC<Props> = ({ projects, quotes, onOpenJob }) => {
  const settings = useCompanySettings();
  const [filters, setFilters] = useState<JobCostReportFilters>({
    from: '',
    to: '',
    client: '',
    status: 'all'
  });
  const [expandedProjectId, setExpandedProjectId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; type: 'ok' | 'error' } | null>(null);
  const [pdfBusyKey, setPdfBusyKey] = useState<string | null>(null);

  const report = useMemo(
    () => buildJobCostReport(projects, quotes, settings, filters),
    [projects, quotes, settings, filters]
  );
  const totals = report.totals;

  const downloadPdf = async (
    targetReport: JobCostReportResult,
    key: string,
    filename: string,
    title: string,
    subtitle?: string
  ) => {
    setPdfBusyKey(key);
    setMessage(null);
    try {
      const brand = resolveBusinessDocumentBrand(settings);
      const bytes = await generateJobCostReportPdf({
        report: targetReport,
        brand,
        title,
        subtitle
      });
      const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : 'The report PDF could not be made.',
        type: 'error'
      });
    } finally {
      setPdfBusyKey(null);
    }
  };

  const downloadFullPdf = () => {
    const filename = `job-cost-report-${report.filters.from || 'all'}-to-${report.filters.to || 'all'}.pdf`;
    void downloadPdf(report, 'all', filename, 'JOB COST REPORT', `${totals.jobCount} job${totals.jobCount === 1 ? '' : 's'} · all costs and GP ex GST`);
  };

  const downloadJobPdf = (row: JobCostReportRow) => {
    const single = buildJobCostReport([row.project], quotes, settings);
    const filename = `${row.costing.projectNumber || 'job'}-job-cost-report.pdf`;
    void downloadPdf(
      single,
      row.project.id,
      filename,
      'JOB COST REPORT',
      `${row.costing.projectNumber} · ${row.costing.clientName}`
    );
  };

  const filtersActive = Boolean(filters.from || filters.to || (filters.client && filters.client !== 'all') || (filters.status && filters.status !== 'all'));

  return (
    <div className="mx-auto max-w-4xl px-3 py-4 sm:px-6 sm:py-6 space-y-4" data-testid="job-cost-report-view">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Job cost report</h1>
          <p className="text-xs text-slate-500">
            Same live cost and gross profit as each job screen. All costs and gross profit are ex
            GST. Sell is the accepted quote plus approved variations, ex GST.
          </p>
        </div>
        <button
          type="button"
          onClick={downloadFullPdf}
          disabled={pdfBusyKey === 'all'}
          data-testid="jcr-pdf"
          className="shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
        >
          {pdfBusyKey === 'all' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Download className="w-3.5 h-3.5" />
          )}
          Print / PDF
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

      {/* Summary first */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5" data-testid="jcr-summary">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Sell ex GST
          </div>
          <div className="font-mono text-lg font-bold text-slate-900 tabular-nums mt-0.5" data-testid="jcr-sell">
            {formatNZD(totals.sellExGst)}
          </div>
          <div className="text-[10px] text-slate-500">{totals.jobCount} job{totals.jobCount === 1 ? '' : 's'}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Cost so far ex GST
          </div>
          <div className="font-mono text-lg font-bold text-slate-900 tabular-nums mt-0.5" data-testid="jcr-cost">
            {formatNZD(totals.costSoFarExGst)}
          </div>
          <div className="text-[10px] text-slate-500">
            To finish {formatNZD(totals.forecastCostToFinishExGst)}
          </div>
        </div>
        <div
          className={`rounded-xl border p-3 ${
            totals.belowMinimumCount > 0
              ? 'border-amber-300 bg-amber-50'
              : 'border-emerald-200 bg-emerald-50'
          }`}
        >
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-600">
            Forecast GP ex GST
          </div>
          <div
            className={`font-mono text-lg font-bold tabular-nums mt-0.5 ${
              totals.forecastGpExGst < 0 ? 'text-rose-700' : totals.belowMinimumCount > 0 ? 'text-amber-900' : 'text-emerald-800'
            }`}
            data-testid="jcr-gp"
          >
            {formatNZD(totals.forecastGpExGst)}
          </div>
          <div className="font-mono text-xs font-semibold text-slate-700 tabular-nums" data-testid="jcr-gp-percent">
            {totals.forecastGpPercent}% GP
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Materials ex GST
          </div>
          <div className="font-mono text-base font-bold text-slate-900 tabular-nums mt-0.5">
            {formatNZD(totals.materialsCostExGst)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Labour ex GST
          </div>
          <div className="font-mono text-base font-bold text-slate-900 tabular-nums mt-0.5">
            {formatNZD(totals.labourCostExGst)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Variance vs quote
          </div>
          <div
            className={`font-mono text-base font-bold tabular-nums mt-0.5 ${
              totals.gpVarianceExGst < 0 ? 'text-rose-700' : 'text-emerald-700'
            }`}
            data-testid="jcr-variance"
          >
            {signedNZD(totals.gpVarianceExGst)}
          </div>
          <div className="text-[10px] text-slate-500">Forecast GP less quote GP</div>
        </div>
      </div>

      {totals.belowMinimumCount > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-900 flex items-start gap-2" data-testid="jcr-min-warning">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            {totals.belowMinimumCount} job{totals.belowMinimumCount === 1 ? '' : 's'} below minimum GP.
            Check each row marked Below min.
          </span>
        </div>
      )}

      {/* Filters behind a tap */}
      <details className="rounded-xl border border-slate-200 bg-white" data-testid="jcr-filters">
        <summary className="cursor-pointer px-3 py-2.5 text-xs font-semibold text-slate-700 flex items-center justify-between gap-2">
          <span>Filters</span>
          <span className="text-[10px] font-normal text-slate-500 text-right">
            {filtersActive ? describeReportFilters(report.filters) : 'All dates · all clients · all statuses'}
          </span>
        </summary>
        <div className="border-t border-slate-100 p-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1" htmlFor="jcr-client">
              Client
            </label>
            <select
              id="jcr-client"
              value={filters.client || ''}
              onChange={(event) => setFilters({ ...filters, client: event.target.value })}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">All clients</option>
              {report.clients.map((client) => (
                <option key={client} value={client}>
                  {client}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1" htmlFor="jcr-status">
              Job status
            </label>
            <select
              id="jcr-status"
              value={filters.status || 'all'}
              onChange={(event) =>
                setFilters({ ...filters, status: event.target.value as JobCostReportFilters['status'] })
              }
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1" htmlFor="jcr-from">
              From date
            </label>
            <input
              id="jcr-from"
              type="date"
              value={filters.from || ''}
              onChange={(event) => setFilters({ ...filters, from: event.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1" htmlFor="jcr-to">
              To date
            </label>
            <input
              id="jcr-to"
              type="date"
              value={filters.to || ''}
              onChange={(event) => setFilters({ ...filters, to: event.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500">
              Date range picks jobs with a quote accepted, variation approved, job start or cost
              recorded in the range. Each job row shows its full cost and GP, the same as the job
              screen.
            </p>
            {filtersActive && (
              <button
                type="button"
                onClick={() => setFilters({ from: '', to: '', client: '', status: 'all' })}
                className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
              >
                Clear filters
              </button>
            )}
          </div>
        </div>
      </details>

      {/* Rows grouped by job */}
      <div className="space-y-2.5" data-testid="jcr-rows">
        {report.rows.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-200 bg-white p-5 text-center text-xs text-slate-500">
            No jobs match these filters. Clear the filters or choose another date range.
          </div>
        )}
        {report.rows.map((row) => {
          const c = row.costing;
          const open = expandedProjectId === row.project.id;
          const detailId = `jcr-detail-${c.projectNumber}`;
          return (
            <div
              key={row.project.id}
              className="rounded-xl border border-slate-200 bg-white overflow-hidden"
              data-testid={`jcr-row-${c.projectNumber}`}
            >
              <button
                type="button"
                onClick={() => setExpandedProjectId(open ? null : row.project.id)}
                aria-expanded={open}
                aria-controls={detailId}
                className="w-full text-left p-3 sm:p-4 hover:bg-slate-50/70"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-bold text-slate-900">{c.projectNumber}</span>
                      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusTone(c.status)}`}>
                        {jobStatusLabel(c.status)}
                      </span>
                      {c.belowMinimumGp && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          <AlertTriangle className="w-3 h-3" /> Below min {c.minimumGpPercent}%
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-semibold text-slate-900 mt-0.5 break-words">
                      {c.clientName}
                    </div>
                    <div className="text-[11px] text-slate-500 break-words">
                      {c.title} · {c.siteAddress}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                      {formatNZD(c.forecastGpExGst)}
                    </div>
                    <div className="font-mono text-[11px] font-semibold text-slate-600 tabular-nums">
                      {c.sellExGst > 0 ? `${c.forecastGpPercent}% GP` : 'No sell value'}
                    </div>
                    <div className={`font-mono text-[10px] tabular-nums ${c.gpVarianceExGst < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                      {signedNZD(c.gpVarianceExGst)} vs quote
                    </div>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    <span>Sell {formatNZD(c.sellExGst)}</span>
                    <span>Cost so far {formatNZD(c.costSoFarExGst)}</span>
                    <span>To finish {formatNZD(c.forecastCostToFinishExGst)}</span>
                  </div>
                  <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
                    {open ? 'Hide details' : 'Tap for details'}
                    {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </span>
                </div>
              </button>

              {open && (
                <div id={detailId} className="border-t border-slate-100 p-3 sm:p-4 space-y-4 bg-slate-50/60" data-testid={`jcr-detail-${c.projectNumber}`}>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Quote sell ex GST</div>
                      <div className="font-mono font-bold text-slate-900 tabular-nums mt-0.5">{formatNZD(c.quoteSellExGst)}</div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Approved variations ex GST</div>
                      <div className="font-mono font-bold text-slate-900 tabular-nums mt-0.5">{formatNZD(c.approvedVariationsExGst)}</div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Quote cost budget ex GST</div>
                      <div className="font-mono font-bold text-slate-900 tabular-nums mt-0.5">{formatNZD(c.quoteCostBudgetExGst)}</div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Quote GP ex GST</div>
                      <div className="font-mono font-bold text-slate-900 tabular-nums mt-0.5">{formatNZD(c.quoteGpExGst)}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Sell variance vs quote</div>
                      <div className="font-mono font-bold text-slate-900 tabular-nums mt-0.5">{signedNZD(c.sellVarianceExGst)}</div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Cost variance vs quote</div>
                      <div className={`font-mono font-bold tabular-nums mt-0.5 ${c.costVarianceExGst < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                        {signedNZD(c.costVarianceExGst)}
                      </div>
                      <div className="text-[10px] text-slate-500">Positive is under budget</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Materials</div>
                      <div className="font-mono font-bold text-slate-900 tabular-nums mt-0.5">{formatNZD(c.materialsCostExGst)}</div>
                      <div className="text-[10px] text-slate-500">PO receipts ex GST</div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Labour</div>
                      <div className="font-mono font-bold text-slate-900 tabular-nums mt-0.5">{formatNZD(c.labourCostExGst)}</div>
                      <div className="text-[10px] text-slate-500">{c.labourHours} h × ${c.labourRatePerHour}/h</div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Subcontract</div>
                      <div className="font-mono font-bold text-slate-900 tabular-nums mt-0.5">{formatNZD(c.subcontractCostExGst)}</div>
                      <div className="text-[10px] text-slate-500">Hand-added ex GST</div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Other</div>
                      <div className="font-mono font-bold text-slate-900 tabular-nums mt-0.5">{formatNZD(c.otherCostExGst)}</div>
                      <div className="text-[10px] text-slate-500">Hand-added ex GST</div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-3 text-xs space-y-1.5">
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-600">Cost so far ex GST</span>
                      <span className="font-mono font-semibold tabular-nums">{formatNZD(c.costSoFarExGst)}</span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-600">Forecast cost to finish ex GST</span>
                      <span className="font-mono font-semibold tabular-nums">{formatNZD(c.forecastCostToFinishExGst)}</span>
                    </div>
                    <div className="flex justify-between gap-3 border-t border-slate-100 pt-1.5">
                      <span className="font-semibold text-slate-800">Total forecast cost ex GST</span>
                      <span className="font-mono font-bold tabular-nums">{formatNZD(c.forecastTotalCostExGst)}</span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-600">Gross profit so far ex GST</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatNZD(c.gpSoFarExGst)} · {c.sellExGst > 0 ? `${c.gpSoFarPercent}%` : 'No sell value'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="font-semibold text-slate-800">Forecast gross profit ex GST</span>
                      <span className="font-mono font-bold tabular-nums">
                        {formatNZD(c.forecastGpExGst)} · {c.sellExGst > 0 ? `${c.forecastGpPercent}%` : 'No sell value'}
                      </span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-slate-600">Variance vs quote (GP)</span>
                      <span className={`font-mono font-semibold tabular-nums ${c.gpVarianceExGst < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                        {signedNZD(c.gpVarianceExGst)}
                      </span>
                    </div>
                  </div>

                  {c.costLines.length > 0 && (
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1.5">
                        Cost lines ({c.costLines.length})
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
                        {c.costLines.map((line) => (
                          <div key={line.id} className="p-2.5 flex items-start justify-between gap-3 text-xs">
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 break-words">
                                <span className="mr-1.5 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                  {categoryTitle(line.category)}
                                </span>
                                {line.description}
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
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => downloadJobPdf(row)}
                      disabled={pdfBusyKey === row.project.id}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                    >
                      {pdfBusyKey === row.project.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileText className="w-3.5 h-3.5" />
                      )}
                      Job PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenJob(row.project.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      Open job <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Total at the bottom */}
      <div className="rounded-xl border border-slate-300 bg-slate-50 p-3 sm:p-4 space-y-3" data-testid="jcr-total">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-bold text-slate-900">
            Total · {totals.jobCount} job{totals.jobCount === 1 ? '' : 's'}
          </span>
          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Ex GST</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div>
            <div className="text-[10px] uppercase tracking-wide text-slate-500">Materials</div>
            <div className="font-mono font-bold text-slate-900 tabular-nums">{formatNZD(totals.materialsCostExGst)}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wide text-slate-500">Labour</div>
            <div className="font-mono font-bold text-slate-900 tabular-nums">{formatNZD(totals.labourCostExGst)}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wide text-slate-500">Subcontract</div>
            <div className="font-mono font-bold text-slate-900 tabular-nums">{formatNZD(totals.subcontractCostExGst)}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wide text-slate-500">Other</div>
            <div className="font-mono font-bold text-slate-900 tabular-nums">{formatNZD(totals.otherCostExGst)}</div>
          </div>
        </div>
        <div className="border-t border-slate-200 pt-2 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div>
            <div className="text-[10px] uppercase tracking-wide text-slate-500">Sell</div>
            <div className="font-mono font-bold text-slate-900 tabular-nums">{formatNZD(totals.sellExGst)}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wide text-slate-500">Cost so far</div>
            <div className="font-mono font-bold text-slate-900 tabular-nums">{formatNZD(totals.costSoFarExGst)}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wide text-slate-500">To finish</div>
            <div className="font-mono font-bold text-slate-900 tabular-nums">{formatNZD(totals.forecastCostToFinishExGst)}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wide text-slate-500">Forecast GP</div>
            <div className={`font-mono font-bold tabular-nums ${totals.forecastGpExGst < 0 ? 'text-rose-700' : 'text-slate-900'}`}>
              {formatNZD(totals.forecastGpExGst)} · {totals.forecastGpPercent}%
            </div>
          </div>
        </div>
        <div className="text-[11px] text-slate-500">
          Variance vs quote at the bottom: <span className={`font-mono font-semibold ${totals.gpVarianceExGst < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{signedNZD(totals.gpVarianceExGst)}</span>
          {' · '}Forecast GP less quote GP. Positive means more GP than the quote.
        </div>
      </div>
    </div>
  );
};
