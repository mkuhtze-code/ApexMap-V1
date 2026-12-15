import React, { useMemo, useState } from 'react';
import { ArrowRight, FileText } from 'lucide-react';
import type { Project, SalesOrderStatus } from '../types/crm';
import {
  listAllSalesOrders,
  salesOrderDisplayStatus
} from '../utils/salesOrders';
import { formatNZD } from '../utils/formatters';

interface Props {
  projects: Project[];
  onOpenJob: (projectId: string) => void;
}

function statusClass(status: SalesOrderStatus): string {
  if (status === 'complete') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  if (status === 'in_progress') return 'border-sky-200 bg-sky-50 text-sky-700';
  if (status === 'accepted') return 'border-indigo-200 bg-indigo-50 text-indigo-700';
  if (status === 'sent') return 'border-blue-200 bg-blue-50 text-blue-700';
  if (status === 'cancelled') return 'border-rose-200 bg-rose-50 text-rose-700';
  return 'border-slate-200 bg-slate-100 text-slate-600';
}

function formatDay(value?: string): string {
  if (!value) return '—';
  const date = new Date(value.length <= 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
}

export const SalesOrdersList: React.FC<Props> = ({ projects, onOpenJob }) => {
  const [statusFilter, setStatusFilter] = useState<'all' | SalesOrderStatus>('all');
  const allRows = useMemo(() => listAllSalesOrders(projects), [projects]);
  const rows = useMemo(
    () => (statusFilter === 'all' ? allRows : allRows.filter((row) => row.order.status === statusFilter)),
    [allRows, statusFilter]
  );
  const totalValue = rows.reduce((sum, row) => sum + (row.order.totalNZD || 0), 0);

  return (
    <div className="mx-auto max-w-4xl px-3 py-4 sm:px-6 sm:py-6 space-y-4" data-testid="sales-orders-list">
      <div className="flex flex-col gap-1">
        <h1 className="text-lg font-bold text-slate-900">Sales orders</h1>
        <p className="text-xs text-slate-500">
          Every sales order with its client, job, status and total. Open the job to send, change
          status or print the PDF.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(['all', 'draft', 'sent', 'accepted', 'in_progress', 'complete', 'cancelled'] as const).map(
            (status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                  statusFilter === status
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                {status === 'all' ? 'All' : salesOrderDisplayStatus(status)}
              </button>
            )
          )}
        </div>
        <span className="text-[11px] text-slate-500 font-mono tabular-nums">
          {rows.length} order{rows.length === 1 ? '' : 's'} · {formatNZD(totalValue)} inc GST
        </span>
      </div>

      {rows.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white p-5 text-center text-xs text-slate-500">
          No sales orders{statusFilter === 'all' ? ' yet' : ` with status ${salesOrderDisplayStatus(statusFilter as SalesOrderStatus)}`}.
          Accept a quote on a job, then raise a sales order from it.
        </div>
      )}

      <div className="space-y-2.5">
        {rows.map(({ project, order }) => (
          <div
            key={`${project.id}-${order.id}`}
            className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-2.5"
            data-testid={`sales-order-list-row-${order.orderNumber}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-xs font-bold text-slate-900">{order.orderNumber}</span>
                  <span
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusClass(order.status)}`}
                  >
                    {salesOrderDisplayStatus(order.status)}
                  </span>
                </div>
                <div className="text-sm font-semibold text-slate-900 mt-1 break-words">
                  {order.clientName}
                </div>
                <div className="text-[11px] text-slate-500 break-words">{order.siteAddress}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Job {project.projectNumber} · {project.title}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                  {formatNZD(order.totalNZD)}
                </div>
                <div className="text-[10px] text-slate-400">inc GST</div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
                <span>Ordered {formatDay(order.orderDate)}</span>
                <span>Required {formatDay(order.requiredDate)}</span>
                {order.quoteNumber && (
                  <span className="font-mono inline-flex items-center gap-1">
                    <FileText className="w-3 h-3" /> {order.quoteNumber}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => onOpenJob(project.id)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Open job <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
