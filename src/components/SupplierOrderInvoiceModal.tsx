import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Receipt, X } from 'lucide-react';
import { OnsiteMaterialOrder } from '../types/crm';
import { calculateConfiguredGst } from '../lib/commercial';
import { formatNZDWithDecimals } from '../utils/formatters';
import { orderInvoiceCostNZD, roundCostNZD } from '../utils/materialOrderCost';

interface Props {
  order: OnsiteMaterialOrder | null;
  receivedBy: string;
  onClose: () => void;
  onSave: (updated: OnsiteMaterialOrder) => void;
}

const inputClass =
  'w-full rounded-lg border border-line-strong bg-white px-2.5 py-1.5 text-xs text-ink focus:border-line focus:outline-none';

export const SupplierOrderInvoiceModal: React.FC<Props> = ({
  order,
  receivedBy,
  onClose,
  onSave
}) => {
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceDate, setInvoiceDate] = useState('');
  const [costDrafts, setCostDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!order) return;
    setInvoiceNumber(order.invoiceNumber || '');
    setInvoiceDate(order.invoiceDate || new Date().toISOString().slice(0, 10));
    const next: Record<string, string> = {};
    order.items.forEach((item) => {
      next[item.id] =
        item.invoiceUnitCostNZD && item.invoiceUnitCostNZD > 0
          ? String(item.invoiceUnitCostNZD)
          : '';
    });
    setCostDrafts(next);
    setError(null);
  }, [order]);

  useEffect(() => {
    if (!order) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [order, onClose]);

  const draftLines = useMemo(() => {
    if (!order) return [];
    return order.items.map((item) => {
      const raw = (costDrafts[item.id] ?? '').trim();
      const parsed = raw === '' ? 0 : Number(raw);
      return {
        item,
        raw,
        unitCost: Number.isFinite(parsed) ? parsed : NaN
      };
    });
  }, [order, costDrafts]);

  if (!order) return null;

  const hasInvalidCost = draftLines.some(
    (line) => line.raw !== '' && (!Number.isFinite(line.unitCost) || line.unitCost < 0)
  );
  const hasMissingCost = draftLines.some(
    (line) => !Number.isFinite(line.unitCost) || line.unitCost <= 0
  );

  const subtotalNZD = roundCostNZD(
    draftLines.reduce(
      (sum, line) =>
        sum +
        (Number.isFinite(line.unitCost) && line.unitCost > 0
          ? line.unitCost * line.item.quantity
          : 0),
      0
    )
  );
  const totals = calculateConfiguredGst(subtotalNZD);

  const handleSave = () => {
    if (hasInvalidCost) {
      setError('Enter a number of dollars for each line, or leave the line blank.');
      return;
    }
    const items = order.items.map((item) => {
      const line = draftLines.find((entry) => entry.item.id === item.id);
      const unitCost =
        line && Number.isFinite(line.unitCost) && line.unitCost > 0
          ? roundCostNZD(line.unitCost)
          : undefined;
      return { ...item, invoiceUnitCostNZD: unitCost };
    });
    const storedCost = orderInvoiceCostNZD({ ...order, items });
    onSave({
      ...order,
      items,
      status: 'Received On Site',
      invoiceNumber: invoiceNumber.trim() || undefined,
      invoiceDate: invoiceDate || undefined,
      invoiceCostNZD: storedCost > 0 ? storedCost : undefined,
      receivedAt: new Date().toISOString(),
      receivedBy
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-ink/40  flex items-center justify-center p-3 sm:p-4 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11">
      <div className="bg-white rounded-xl border border-line shadow-none w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden text-xs">
        <div className="p-4 bg-surface text-ink flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Receipt className="w-4 h-4 text-warning" />
            <div>
              <h3 className="font-bold text-sm">
                {order.status === 'Received On Site'
                  ? 'Supplier invoice cost'
                  : 'Receive supplier order'}
              </h3>
              <p className="text-xs text-muted font-mono">
                {order.orderNumber} · {order.supplier}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-muted hover:text-ink cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="block font-semibold text-ink mb-1">
                Supplier invoice number
              </span>
              <input
                type="text"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                placeholder="e.g. TRS-48210"
                className={inputClass}
              />
            </label>
            <label className="block">
              <span className="block font-semibold text-ink mb-1">Invoice date</span>
              <input
                type="date"
                value={invoiceDate}
                onChange={(e) => setInvoiceDate(e.target.value)}
                className={inputClass}
              />
            </label>
          </div>

          <div className="rounded-lg border border-line overflow-hidden">
            <div className="px-3 py-2 bg-raised border-b border-line flex items-center justify-between gap-2">
              <span className="font-semibold text-ink">
                Real cost per line (GST exclusive)
              </span>
              <span className="text-xs text-muted">
                {order.items.length} line{order.items.length === 1 ? '' : 's'}
              </span>
            </div>
            <div className="divide-y divide-line">
              {draftLines.map(({ item, unitCost }) => {
                const lineTotal =
                  Number.isFinite(unitCost) && unitCost > 0
                    ? roundCostNZD(unitCost * item.quantity)
                    : 0;
                return (
                  <div
                    key={item.id}
                    className="px-3 py-2.5 grid grid-cols-1 sm:grid-cols-[1fr_7rem_6rem] gap-2 sm:items-center"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-ink leading-snug">
                        {item.itemDescription}
                      </div>
                      <div className="text-xs text-muted">
                        {item.category} · {item.quantity} {item.unit}
                      </div>
                    </div>
                    <label className="block">
                      <span className="sm:hidden block text-xs text-muted mb-0.5">
                        Unit cost ($ ex GST)
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        value={costDrafts[item.id] ?? ''}
                        onChange={(e) =>
                          setCostDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                        placeholder="0.00"
                        aria-label={`Invoice unit cost for ${item.itemDescription}`}
                        className={inputClass}
                      />
                    </label>
                    <div className="text-right font-mono font-semibold text-ink tabular-nums">
                      {lineTotal > 0 ? formatNZDWithDecimals(lineTotal) : '—'}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end">
            <div className="w-full sm:w-72 space-y-1.5 rounded-lg bg-raised border border-line p-3">
              <div className="flex justify-between text-muted">
                <span>Invoice cost (ex GST)</span>
                <span className="font-mono tabular-nums">
                  {formatNZDWithDecimals(totals.subtotal)}
                </span>
              </div>
              <div className="flex justify-between text-muted">
                <span>GST</span>
                <span className="font-mono tabular-nums">
                  {formatNZDWithDecimals(totals.gst)}
                </span>
              </div>
              <div className="flex justify-between font-bold text-ink border-t border-line pt-1.5">
                <span>Invoice total</span>
                <span className="font-mono tabular-nums">
                  {formatNZDWithDecimals(totals.total)}
                </span>
              </div>
            </div>
          </div>

          {hasMissingCost && (
            <p className="flex items-start gap-1.5 text-xs text-warning bg-warning-tint border border-warning rounded-lg px-3 py-2">
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
              <span>
                Some lines have no cost. You can save now and add them later. This order
                stays marked cost pending until every line has a cost.
              </span>
            </p>
          )}
          {error && (
            <p className="text-xs text-danger bg-danger-tint border border-danger rounded-lg px-3 py-2">
              {error}
            </p>
          )}
        </div>

        <div className="p-3 sm:p-4 border-t border-line bg-raised flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <span className="text-xs text-muted">
            Received by {receivedBy}
          </span>
          <div className="flex items-center gap-2 justify-end">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg border border-line-strong text-ink font-semibold hover:bg-white cursor-pointer min-h-[40px]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-3.5 py-2 rounded-lg bg-surface text-ink font-semibold hover:bg-raised cursor-pointer flex items-center gap-1.5 min-h-[40px]"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {order.status === 'Received On Site'
                  ? 'Save invoice cost'
                  : 'Save received order'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
