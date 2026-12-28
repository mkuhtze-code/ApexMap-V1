import React, { useMemo, useState } from 'react';
import { ArrowRight, FileText } from 'lucide-react';
import type { Project, SalesOrderStatus } from '../types/crm';
import {
  listAllSalesOrders,
  salesOrderDisplayStatus
} from '../utils/salesOrders';
import { formatNZD } from '../utils/formatters';
import { PageHeader } from '../ui/primitives';

interface Props {
  projects: Project[];
  onOpenJob: (projectId: string) => void;
}

function statusClass(status: SalesOrderStatus): string {
  if (status === 'complete') return 'border-success/30 bg-success-tint text-success';
  if (status === 'in_progress') return 'border-cobalt/30 bg-cobalt-tint text-cobalt';
  if (status === 'accepted') return 'border-cobalt/30 bg-cobalt-tint text-cobalt';
  if (status === 'sent') return 'border-cobalt/30 bg-cobalt-tint text-cobalt';
  if (status === 'cancelled') return 'border-danger/30 bg-danger-tint text-danger';
  return 'border-line bg-sunken text-ink-2';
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
    <div
      className="mx-auto max-w-4xl space-y-4 px-3 py-4 sm:px-6 sm:py-6 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_select]:min-w-11 max-lg:[&_textarea]:min-h-11 max-lg:[&_summary]:min-h-11"
      data-testid="sales-orders-list"
    >
      <PageHeader
        title="Sales orders"
        description="Every sales order with its client, job, status and total. Open the job to send, change status or print the PDF."
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {(['all', 'draft', 'sent', 'accepted', 'in_progress', 'complete', 'cancelled'] as const).map(
            (status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${
                  statusFilter === status
                    ? 'border-line bg-ink text-white'
                    : 'border-line bg-white text-ink-2'
                }`}
              >
                {status === 'all' ? 'All' : salesOrderDisplayStatus(status)}
              </button>
            )
          )}
        </div>
        <span className="text-xs text-muted font-mono tabular-nums">
          {rows.length} order{rows.length === 1 ? '' : 's'} · {formatNZD(totalValue)} inc GST
        </span>
      </div>

      {rows.length === 0 && (
        <div className="rounded-xl border border-dashed border-line bg-white p-5 text-center text-xs text-muted">
          No sales orders{statusFilter === 'all' ? ' yet' : ` with status ${salesOrderDisplayStatus(statusFilter as SalesOrderStatus)}`}.
          Accept a quote on a job, then raise a sales order from it.
        </div>
      )}

      <div className="space-y-2.5">
        {rows.map(({ project, order }) => (
          <div
            key={`${project.id}-${order.id}`}
            className="rounded-xl border border-line bg-white p-3.5 sm:p-4 space-y-2.5"
            data-testid={`sales-order-list-row-${order.orderNumber}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-xs font-bold text-ink">{order.orderNumber}</span>
                  <span
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${statusClass(order.status)}`}
                  >
                    {salesOrderDisplayStatus(order.status)}
                  </span>
                </div>
                <div className="text-sm font-semibold text-ink mt-1 break-words">
                  {order.clientName}
                </div>
                <div className="text-xs text-muted break-words">{order.siteAddress}</div>
                <div className="text-xs text-muted mt-0.5">
                  Job {project.projectNumber} · {project.title}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="font-mono text-sm font-bold text-ink tabular-nums">
                  {formatNZD(order.totalNZD)}
                </div>
                <div className="text-xs text-muted">inc GST</div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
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
                className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs font-semibold text-ink-2 hover:bg-raised"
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
