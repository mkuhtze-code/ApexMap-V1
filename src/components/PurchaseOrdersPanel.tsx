import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Building2,
  FileDown,
  MapPin,
  PackageCheck,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Send,
  Trash2,
  X
} from 'lucide-react';
import type { OnsiteMaterialOrder, Project } from '../types/crm';
import type { CompanySettings } from '../lib/companySettings';
import { formatDate, formatNZDWithDecimals } from '../utils/formatters';
import { jobMaterialCostNZD, orderInvoiceCostNZD, roundCostNZD } from '../utils/materialOrderCost';
import {
  applyPurchaseOrderReceipt,
  buildPurchaseOrderLinesFromTakeoff,
  cancelPurchaseOrder,
  createPurchaseOrderDraft,
  purchaseOrderCanEdit,
  purchaseOrderCostPending,
  purchaseOrderLineTotal,
  purchaseOrderReceivedQuantities,
  purchaseOrderStatusTone,
  purchaseOrderTotals,
  recordPurchaseOrderSend,
  resolvePoGstPercent,
  type DraftLineInput,
  type PurchaseOrderReceiptInput
} from '../utils/purchaseOrders';
import {
  buildOrderSourceFromProject,
  isOrderStale
} from '../utils/orderWriter';
import { resolveBusinessDocumentBrand } from '../lib/businessDetails';
import { generatePurchaseOrderPdf } from '../utils/purchaseOrderPdf';
import { displayOrderStatus } from '../utils/jobFlow';
import {
  allocateServerNumber,
  collectLocalExistingNumbers,
  failedNumberMessage,
  voidServerNumber
} from '../lib/numberingApi';
import { getSupplierBranchNames } from '../lib/companySettings';
import { usePriceBookRuntime } from '../hooks/usePriceBookGate';
import {
  checkOrderLinesPriceBook,
  checkPriceBook,
  getPriceBookRevision,
  priceBookBlockedMessage
} from '../utils/priceBookGate';
import { PriceBookStop } from './PriceBookStop';

interface Props {
  project: Project;
  companySettings: CompanySettings;
  activeMemberName: string;
  onUpdateProject: (updated: Project) => void;
}

interface LineForm {
  id: string;
  itemDescription: string;
  category: string;
  quantity: string;
  unit: string;
  rateNZD: string;
}

const inputClass =
  'w-full min-h-[44px] rounded-xl border border-line-strong bg-white px-3 py-2 text-sm text-ink focus:border-line focus:outline-none';
const labelClass = 'block text-xs font-semibold text-muted mb-1';

function toLineForm(line: DraftLineInput): LineForm {
  return {
    id: line.id || `po-line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    itemDescription: line.itemDescription || '',
    category: line.category || 'Materials',
    quantity: line.quantity ? String(line.quantity) : '',
    unit: line.unit || 'ea',
    rateNZD: line.rateNZD && line.rateNZD > 0 ? String(line.rateNZD) : ''
  };
}

function blankLine(): LineForm {
  return {
    id: `po-line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    itemDescription: '',
    category: 'Materials',
    quantity: '1',
    unit: 'ea',
    rateNZD: ''
  };
}

function downloadBytes(filename: string, bytes: Uint8Array, mime: string) {
  const blob = new Blob([new Uint8Array(bytes)], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function StatusChip({ order }: { order: OnsiteMaterialOrder }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${purchaseOrderStatusTone(
        order.status
      )}`}
    >
      {displayOrderStatus(order.status)}
    </span>
  );
}

function CostPendingChip() {
  return (
    <span className="inline-flex items-center rounded-full border border-warning bg-warning-tint px-2 py-0.5 text-xs font-bold text-warning">
      Cost pending
    </span>
  );
}

function DeliveryLabel({ order }: { order: OnsiteMaterialOrder }) {
  const yard = order.deliveryDestination === 'yard';
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-muted">
      {yard ? <Building2 className="h-3.5 w-3.5" /> : <MapPin className="h-3.5 w-3.5" />}
      {yard ? 'Deliver to yard' : 'Deliver to site'}
    </span>
  );
}

export const PurchaseOrdersPanel: React.FC<Props> = ({
  project,
  companySettings,
  activeMemberName,
  onUpdateProject
}) => {
  const orders = project.materialOrders || [];
  const [createOpen, setCreateOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<OnsiteMaterialOrder | null>(null);
  const [detailOrderId, setDetailOrderId] = useState<string | null>(null);
  const [sendOrderId, setSendOrderId] = useState<string | null>(null);
  const [receiveOrderId, setReceiveOrderId] = useState<string | null>(null);
  const [cancelOrderId, setCancelOrderId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyPdfId, setBusyPdfId] = useState<string | null>(null);

  const detailOrder = orders.find((order) => order.id === detailOrderId) || null;
  const sendOrder = orders.find((order) => order.id === sendOrderId) || null;
  const receiveOrder = orders.find((order) => order.id === receiveOrderId) || null;
  const cancelOrder = orders.find((order) => order.id === cancelOrderId) || null;
  const materialCost = jobMaterialCostNZD(project);
  const takeoffLines = useMemo(() => buildPurchaseOrderLinesFromTakeoff(project), [project]);
  const currentSource = useMemo(() => buildOrderSourceFromProject(project), [project]);
  const gstPercent = resolvePoGstPercent(companySettings);
  const priceBookRuntime = usePriceBookRuntime();
  const priceBookBaseGate = checkPriceBook(priceBookRuntime.catalogue, priceBookRuntime);
  const flash = (text: string) => {
    setNotice(text);
    setError(null);
    setTimeout(() => setNotice(null), 4500);
  };

  const persistProject = (nextOrders: OnsiteMaterialOrder[]) => {
    onUpdateProject({ ...project, materialOrders: nextOrders });
  };

  const handleSaveNew = async (draft: OnsiteMaterialOrder): Promise<string | null> => {
    const existing = editingOrder;
    let orderToSave = draft;
    let allocation: Awaited<ReturnType<typeof allocateServerNumber>> | null = null;
    try {
      if (existing) {
        orderToSave = {
          ...draft,
          id: existing.id,
          orderNumber: existing.orderNumber,
          status: existing.status,
          receipts: existing.receipts,
          sentAt: existing.sentAt,
          sentBy: existing.sentBy,
          sentChannel: existing.sentChannel,
          sentTo: existing.sentTo,
          sentNote: existing.sentNote,
          sourceKind: existing.sourceKind,
          sourceFingerprint: existing.sourceFingerprint,
          sourceRevision: existing.sourceRevision,
          sourceCapturedAt: existing.sourceCapturedAt,
          sourceLines: existing.sourceLines
        };
        const nextOrders = orders.map((order) =>
          order.id === existing.id ? orderToSave : order
        );
        try {
          persistProject(nextOrders);
        } catch (saveError) {
          return saveError instanceof Error ? saveError.message : 'The purchase order did not save.';
        }
      } else {
        allocation = await allocateServerNumber(
          'po',
          companySettings,
          collectLocalExistingNumbers(),
          draft.id
        );
        orderToSave = { ...draft, orderNumber: allocation.number };
        try {
          persistProject([orderToSave, ...orders]);
        } catch (saveError) {
          throw saveError;
        }
      }
    } catch (err) {
      if (allocation) {
        await voidServerNumber(allocation.id, 'The purchase order save failed.').catch(() => undefined);
        return failedNumberMessage(
          allocation,
          err instanceof Error ? err.message : 'The purchase order did not save.'
        );
      }
      return err instanceof Error ? err.message : 'The purchase order did not save.';
    }
    setEditingOrder(null);
    setCreateOpen(false);
    flash(
      existing
        ? `Saved ${orderToSave.orderNumber}.`
        : `Saved ${orderToSave.orderNumber} as a draft. It has not been sent.`
    );
    return null;
  };

  const handleSend = (input: { channel: string; sentTo: string; note?: string }): string | null => {
    if (!sendOrder) return 'Purchase order not found.';
    const sendGate = checkOrderLinesPriceBook(
      sendOrder.items.map((item) => ({
        itemDescription: item.itemDescription,
        category: item.category
      })),
      priceBookRuntime.catalogue,
      priceBookRuntime
    );
    if (!sendGate.ok) return priceBookBlockedMessage(sendGate);
    try {
      const updated = recordPurchaseOrderSend(sendOrder, {
        ...input,
        sentBy: activeMemberName
      });
      persistProject(orders.map((order) => (order.id === updated.id ? updated : order)));
      setSendOrderId(null);
      flash(`Recorded ${updated.orderNumber} as sent by ${updated.sentBy}.`);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'The send record did not save.';
    }
  };

  const handleReceive = (input: PurchaseOrderReceiptInput): string | null => {
    if (!receiveOrder) return 'Purchase order not found.';
    try {
      const updated = applyPurchaseOrderReceipt(receiveOrder, input, activeMemberName);
      persistProject(orders.map((order) => (order.id === updated.id ? updated : order)));
      setReceiveOrderId(null);
      flash(
        updated.status === 'Received'
          ? `${updated.orderNumber} is fully received. Material cost is now ${formatNZDWithDecimals(
              orderInvoiceCostNZD(updated)
            )} ex GST.`
          : `${updated.orderNumber} is part received.`
      );
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'The receipt did not save.';
    }
  };

  const handleCancel = (reason: string): string | null => {
    if (!cancelOrder) return 'Purchase order not found.';
    try {
      const updated = cancelPurchaseOrder(cancelOrder, {
        cancelledBy: activeMemberName,
        reason
      });
      persistProject(orders.map((order) => (order.id === updated.id ? updated : order)));
      setCancelOrderId(null);
      flash(`${updated.orderNumber} is cancelled.`);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'The purchase order did not cancel.';
    }
  };

  const handlePdf = async (order: OnsiteMaterialOrder) => {
    setBusyPdfId(order.id);
    setError(null);
    try {
      const bytes = await generatePurchaseOrderPdf({
        order,
        project,
        brand: resolveBusinessDocumentBrand(companySettings),
        terms: companySettings.toolSettings?.ordering?.poNotes
      });
      downloadBytes(`${order.orderNumber || 'purchase-order'}.pdf`, bytes, 'application/pdf');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The PO PDF could not be made.');
    } finally {
      setBusyPdfId(null);
    }
  };

  if (!priceBookBaseGate.ok) {
    return (
      <PriceBookStop
        result={priceBookBaseGate}
        action="Building or sending purchase orders is stopped until the shared price book is ready."
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-line bg-white p-3 sm:p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-ink">Purchase orders</h3>
            <p className="text-[11px] text-muted">
              Supplier POs from take-off counts. Numbers come from the server.
            </p>
            {project.purchaseOrdersRevisionStatus === 'revision unknown' && (
              <p
                className="mt-1 text-[11px] font-semibold text-warning"
                data-testid="purchase-orders-revision-unknown"
              >
                Revision unknown — these purchase orders are still read from the old job record. The
                table backfill has not reached this job yet.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingOrder(null);
              setCreateOpen(true);
              setError(null);
            }}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-surface px-3.5 py-2.5 text-xs font-bold text-ink hover:bg-raised"
          >
            <Plus className="h-4 w-4" />
            <span>New PO</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-success bg-success-tint px-3 py-2">
          <span className="text-[11px] font-semibold text-success">
            Real material cost on this job (received, ex GST)
          </span>
          <span className="font-mono text-sm font-bold tabular-nums text-success">
            {formatNZDWithDecimals(materialCost)}
          </span>
        </div>

        {notice && (
          <div className="rounded-xl border border-success bg-success-tint px-3 py-2 text-xs font-medium text-success">
            {notice}
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-danger bg-danger-tint px-3 py-2 text-xs font-medium text-danger">
            {error}
          </div>
        )}

        {orders.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line-strong px-4 py-6 text-center text-xs text-muted">
            No purchase orders on this job yet. Tap New PO to start one from the current take-off counts.
          </div>
        ) : (
          <div className="space-y-2">
            {orders.map((order) => {
              const totals = purchaseOrderTotals(order, gstPercent);
              const cost = orderInvoiceCostNZD(order);
              const stale = isOrderStale(order, currentSource);
              const canEdit = purchaseOrderCanEdit(order);
              const canSend =
                order.status === 'Draft' ||
                order.status === 'Ready to send' ||
                order.status === 'Sent to The Roofing Store';
              const canReceive =
                order.status === 'Sent' ||
                order.status === 'Part received' ||
                order.status === 'Received' ||
                order.status === 'Received On Site' ||
                order.status === 'Dispatched / In Transit';
              const pendingCost = purchaseOrderCostPending(order) || (order.status === 'Received On Site' && cost <= 0);
              return (
                <div
                  key={order.id}
                  className="rounded-xl border border-line bg-white p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setDetailOrderId(order.id)}
                      className="min-w-0 text-left"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-sm font-bold text-ink">
                          {order.orderNumber || 'Number pending'}
                        </span>
                        <StatusChip order={order} />
                        {pendingCost && <CostPendingChip />}
                      </div>
                      <div className="mt-0.5 truncate text-xs font-semibold text-ink">
                        {order.supplier || 'No supplier'}
                      </div>
                    </button>
                    <span className="shrink-0 text-right font-mono text-xs font-bold tabular-nums text-ink">
                      {formatNZDWithDecimals(totals.totalIncGst)}
                      <span className="block text-xs font-normal text-muted">inc GST</span>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
                    <span>Ordered {order.orderDate ? formatDate(order.orderDate) : '—'}</span>
                    <span>Required {order.requiredByDate ? formatDate(order.requiredByDate) : '—'}</span>
                    <DeliveryLabel order={order} />
                  </div>

                  {stale && (
                    <div className="flex items-start gap-1.5 rounded-lg border border-warning bg-warning-tint px-2.5 py-1.5 text-[11px] text-warning">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>Take-off counts changed since this PO. The PO lines stay as saved.</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setDetailOrderId(order.id)}
                      className="min-h-[40px] rounded-lg border border-line-strong bg-white px-3 text-[11px] font-bold text-ink hover:bg-raised"
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePdf(order)}
                      disabled={busyPdfId === order.id}
                      className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-line-strong bg-white px-3 text-[11px] font-bold text-ink hover:bg-raised disabled:opacity-50"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      <span>{busyPdfId === order.id ? 'Making PDF...' : 'PDF'}</span>
                    </button>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingOrder(order);
                          setCreateOpen(true);
                        }}
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-line-strong bg-white px-3 text-[11px] font-bold text-ink hover:bg-raised"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </button>
                    )}
                    {canSend && (
                      <button
                        type="button"
                        onClick={() => setSendOrderId(order.id)}
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-lg bg-cobalt px-3 text-[11px] font-bold text-white hover:bg-cobalt-hover"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Record send</span>
                      </button>
                    )}
                    {canReceive && !((order.status === 'Received' || order.status === 'Received On Site') && cost > 0) && (
                      <button
                        type="button"
                        onClick={() => setReceiveOrderId(order.id)}
                        className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg px-3 text-[11px] font-bold ${
                          (order.status === 'Received' || order.status === 'Received On Site') && cost <= 0
                            ? 'border border-warning bg-warning-tint text-warning'
                            : 'bg-cobalt text-white hover:bg-cobalt-hover'
                        }`}
                      >
                        {order.status === 'Received' || order.status === 'Received On Site' ? (
                          <Receipt className="h-3.5 w-3.5" />
                        ) : (
                          <PackageCheck className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {order.status === 'Part received'
                            ? 'Receive more'
                            : order.status === 'Received' || order.status === 'Received On Site'
                              ? 'Add cost'
                              : 'Record receipt'}
                        </span>
                      </button>
                    )}
                  </div>
                  {cost > 0 && (
                    <div className="text-[11px] text-muted">
                      Recorded material cost: <span className="font-mono font-bold">{formatNZDWithDecimals(cost)}</span> ex GST
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {createOpen && (
        <PurchaseOrderFormModal
          project={project}
          companySettings={companySettings}
          activeMemberName={activeMemberName}
          initialOrder={editingOrder}
          takeoffLines={takeoffLines}
          hasTakeoffCounts={Boolean(currentSource && currentSource.lines.length > 0)}
          onClose={() => {
            setCreateOpen(false);
            setEditingOrder(null);
          }}
          onSave={handleSaveNew}
        />
      )}

      {detailOrder && (
        <PurchaseOrderDetailModal
          order={detailOrder}
          project={project}
          companySettings={companySettings}
          makePdfBusy={busyPdfId === detailOrder.id}
          onPdf={() => handlePdf(detailOrder)}
          onClose={() => setDetailOrderId(null)}
          onEdit={() => {
            setDetailOrderId(null);
            setEditingOrder(detailOrder);
            setCreateOpen(true);
          }}
          onSend={() => {
            setDetailOrderId(null);
            setSendOrderId(detailOrder.id);
          }}
          onReceive={() => {
            setDetailOrderId(null);
            setReceiveOrderId(detailOrder.id);
          }}
          onCancel={() => {
            setDetailOrderId(null);
            setCancelOrderId(detailOrder.id);
          }}
        />
      )}

      {sendOrder && (
        <SendPurchaseOrderModal
          order={sendOrder}
          activeMemberName={activeMemberName}
          onClose={() => setSendOrderId(null)}
          onSave={handleSend}
        />
      )}

      {receiveOrder && (
        <ReceivePurchaseOrderModal
          order={receiveOrder}
          gstPercent={gstPercent}
          onClose={() => setReceiveOrderId(null)}
          onSave={handleReceive}
        />
      )}

      {cancelOrder && (
        <CancelPurchaseOrderModal
          order={cancelOrder}
          onClose={() => setCancelOrderId(null)}
          onSave={handleCancel}
        />
      )}
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Create / edit draft                                                  */
/* ------------------------------------------------------------------ */

const PurchaseOrderFormModal: React.FC<{
  project: Project;
  companySettings: CompanySettings;
  activeMemberName: string;
  initialOrder: OnsiteMaterialOrder | null;
  takeoffLines: DraftLineInput[];
  hasTakeoffCounts: boolean;
  onClose: () => void;
  onSave: (draft: OnsiteMaterialOrder) => Promise<string | null>;
}> = ({
  project,
  companySettings,
  activeMemberName,
  initialOrder,
  takeoffLines,
  hasTakeoffCounts,
  onClose,
  onSave
}) => {
  const gstPercent = resolvePoGstPercent(companySettings);
  const priceBookRuntime = usePriceBookRuntime();
  const supplierNames = getSupplierBranchNames(companySettings);
  const yardLabel = companySettings.rollForming?.workshopLocation || 'Archtech yard';
  const yardAddress = [yardLabel, companySettings.businessDetails?.address]
    .filter(Boolean)
    .join(', ');
  const [supplier, setSupplier] = useState(
    initialOrder?.supplier || companySettings.catalogueDefaults?.defaultSupplier || supplierNames[0] || ''
  );
  const [orderDate, setOrderDate] = useState(
    initialOrder?.orderDate || new Date().toISOString().slice(0, 10)
  );
  const [requiredByDate, setRequiredByDate] = useState(
    initialOrder?.requiredByDate || project.deliveryDate || ''
  );
  const [notes, setNotes] = useState(
    initialOrder?.notes || companySettings.toolSettings?.ordering?.poNotes || ''
  );
  const [deliveryDestination, setDeliveryDestination] = useState<'site' | 'yard'>(
    initialOrder?.deliveryDestination === 'yard' ? 'yard' : 'site'
  );
  const [lines, setLines] = useState<LineForm[]>(() =>
    initialOrder
      ? initialOrder.items.map((item) => toLineForm(item))
      : []
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const subtotal = roundCostNZD(
    lines.reduce(
      (sum, line) =>
        sum +
        roundCostNZD(
          (Number(line.quantity) || 0) * (Number(line.rateNZD) || 0)
        ),
      0
    )
  );
  const gst = roundCostNZD((subtotal * gstPercent) / 100);
  const total = roundCostNZD(subtotal + gst);

  const updateLine = (id: string, patch: Partial<LineForm>) => {
    setLines((prev) => prev.map((line) => (line.id === id ? { ...line, ...patch } : line)));
  };

  const handleUseTakeoff = () => {
    if (!takeoffLines.length) return;
    setLines(takeoffLines.map((line) => toLineForm(line)));
    setError(null);
  };

  const handleSubmit = async () => {
    setError(null);
    if (!supplier.trim()) {
      setError('Add a supplier.');
      return;
    }
    if (!orderDate) {
      setError('Add the order date.');
      return;
    }
    const cleanLines = lines
      .map((line) => ({
        id: line.id,
        itemDescription: line.itemDescription.trim(),
        category: line.category || 'Materials',
        quantity: Number(line.quantity),
        unit: line.unit.trim() || 'ea',
        rateNZD: Number(line.rateNZD) || 0
      }))
      .filter((line) => line.itemDescription);
    if (cleanLines.length === 0) {
      setError('Add at least one PO line. Use current take-off counts or add a line below.');
      return;
    }
    if (cleanLines.some((line) => !Number.isFinite(line.quantity) || line.quantity <= 0)) {
      setError('Every PO line needs a quantity above zero.');
      return;
    }
    const lineGate = checkOrderLinesPriceBook(
      cleanLines,
      priceBookRuntime.catalogue,
      priceBookRuntime
    );
    if (!lineGate.ok) {
      setError(priceBookBlockedMessage(lineGate));
      return;
    }
    const draft = createPurchaseOrderDraft({
      project,
      supplier,
      orderDate,
      requiredByDate: requiredByDate || undefined,
      notes: notes.trim() || undefined,
      deliveryDestination,
      deliveryAddress:
        deliveryDestination === 'yard'
          ? yardAddress
          : project.siteAddress || project.title,
      lines: cleanLines,
      orderedBy: activeMemberName,
      gstPercent,
      priceBookRevision: getPriceBookRevision(priceBookRuntime.catalogue)
    });
    setSaving(true);
    const saveError = await onSave(draft);
    setSaving(false);
    if (saveError) setError(saveError);
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-ink/40 sm:items-center sm:p-4">
      <div className="flex max-h-[96vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-line bg-white text-ink shadow-none sm:rounded-xl">
        <div className="flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-3 text-ink">
          <div>
            <h3 className="text-sm font-bold">
              {initialOrder ? `Edit ${initialOrder.orderNumber}` : 'New purchase order'}
            </h3>
            <p className="text-[11px] text-muted">
              {project.projectNumber} · {project.siteAddress || project.title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close purchase order form"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-2 hover:bg-raised hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {error && (
            <div className="rounded-xl border border-danger bg-danger-tint px-3 py-2 text-xs font-medium text-danger">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className={labelClass}>Supplier</span>
              <input
                type="text"
                list="po-supplier-options"
                value={supplier}
                onChange={(event) => setSupplier(event.target.value)}
                placeholder="e.g. The Roofing Store (Albany)"
                className={inputClass}
              />
              <datalist id="po-supplier-options">
                {supplierNames.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className={labelClass}>Date</span>
                <input
                  type="date"
                  value={orderDate}
                  onChange={(event) => setOrderDate(event.target.value)}
                  className={inputClass}
                />
              </label>
              <label className="block">
                <span className={labelClass}>Required by</span>
                <input
                  type="date"
                  value={requiredByDate}
                  onChange={(event) => setRequiredByDate(event.target.value)}
                  className={inputClass}
                />
              </label>
            </div>
          </div>

          <div>
            <span className={labelClass}>Deliver to</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setDeliveryDestination('site')}
                className={`min-h-[52px] rounded-xl border px-3 py-2 text-left text-xs font-bold ${
                  deliveryDestination === 'site'
                    ? 'border-line bg-surface text-ink'
                    : 'border-line-strong bg-white text-ink'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5" />
                  Job site
                </span>
                <span
                  className={`mt-0.5 block truncate text-xs font-normal ${
                    deliveryDestination === 'site' ? 'text-ink-2' : 'text-muted'
                  }`}
                >
                  {project.siteAddress || 'No site address'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setDeliveryDestination('yard')}
                className={`min-h-[52px] rounded-xl border px-3 py-2 text-left text-xs font-bold ${
                  deliveryDestination === 'yard'
                    ? 'border-line bg-surface text-ink'
                    : 'border-line-strong bg-white text-ink'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Building2 className="h-3.5 w-3.5" />
                  Archtech yard
                </span>
                <span
                  className={`mt-0.5 block truncate text-xs font-normal ${
                    deliveryDestination === 'yard' ? 'text-ink-2' : 'text-muted'
                  }`}
                >
                  {yardLabel}
                </span>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-ink">Lines</span>
              <button
                type="button"
                onClick={handleUseTakeoff}
                disabled={!hasTakeoffCounts}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-line-strong bg-white px-3 text-[11px] font-bold text-ink hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>
                  {hasTakeoffCounts
                    ? `Start from take-off counts (${takeoffLines.length})`
                    : 'No saved take-off counts'}
                </span>
              </button>
            </div>
            <p className="text-[11px] text-muted">
              Take-off counts are only read. Saving this PO never changes the take-off maths.
            </p>

            {lines.length === 0 ? (
              <div className="rounded-xl border border-dashed border-line-strong px-3 py-4 text-center text-xs text-muted">
                No lines yet. Tap “Start from take-off counts” or add a line manually.
              </div>
            ) : (
              <div className="space-y-2">
                {lines.map((line, index) => {
                  const lineTotal = roundCostNZD(
                    (Number(line.quantity) || 0) * (Number(line.rateNZD) || 0)
                  );
                  return (
                    <div
                      key={line.id}
                      className="space-y-2 rounded-xl border border-line bg-raised p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-muted">
                          Line {index + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => setLines((prev) => prev.filter((item) => item.id !== line.id))}
                          aria-label={`Remove line ${index + 1}`}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-white text-muted hover:text-danger"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      <input
                        type="text"
                        value={line.itemDescription}
                        onChange={(event) =>
                          updateLine(line.id, { itemDescription: event.target.value })
                        }
                        placeholder="Description"
                        aria-label={`Line ${index + 1} description`}
                        className={inputClass}
                      />
                      <div className="grid grid-cols-3 gap-2">
                        <label className="block">
                          <span className="mb-0.5 block text-xs font-semibold text-muted">
                            Qty
                          </span>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            inputMode="decimal"
                            value={line.quantity}
                            onChange={(event) =>
                              updateLine(line.id, { quantity: event.target.value })
                            }
                            aria-label={`Line ${index + 1} quantity`}
                            className={inputClass}
                          />
                        </label>
                        <label className="block">
                          <span className="mb-0.5 block text-xs font-semibold text-muted">
                            Unit
                          </span>
                          <input
                            type="text"
                            value={line.unit}
                            onChange={(event) => updateLine(line.id, { unit: event.target.value })}
                            aria-label={`Line ${index + 1} unit`}
                            className={inputClass}
                          />
                        </label>
                        <label className="block">
                          <span className="mb-0.5 block text-xs font-semibold text-muted">
                            Rate ($ ex GST)
                          </span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            inputMode="decimal"
                            value={line.rateNZD}
                            onChange={(event) =>
                              updateLine(line.id, { rateNZD: event.target.value })
                            }
                            aria-label={`Line ${index + 1} rate`}
                            placeholder="0.00"
                            className={inputClass}
                          />
                        </label>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted">Line total ex GST</span>
                        <span className="font-mono font-bold tabular-nums text-ink">
                          {formatNZDWithDecimals(lineTotal)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={() => setLines((prev) => [...prev, blankLine()])}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-line-strong bg-white text-xs font-bold text-ink hover:bg-raised"
            >
              <Plus className="h-4 w-4" />
              <span>Add line</span>
            </button>
          </div>

          <label className="block">
            <span className={labelClass}>Notes for the supplier</span>
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={3}
              placeholder="Delivery notes, access, site contact..."
              className="w-full rounded-xl border border-line-strong bg-white px-3 py-2 text-sm text-ink focus:border-line focus:outline-none"
            />
          </label>

          <div className="rounded-xl border border-line bg-raised p-3 text-xs space-y-1">
            <div className="flex justify-between text-muted">
              <span>Subtotal ex GST</span>
              <span className="font-mono tabular-nums">{formatNZDWithDecimals(subtotal)}</span>
            </div>
            <div className="flex justify-between text-muted">
              <span>GST ({gstPercent}% from settings)</span>
              <span className="font-mono tabular-nums">{formatNZDWithDecimals(gst)}</span>
            </div>
            <div className="flex justify-between border-t border-line pt-1.5 text-sm font-bold text-ink">
              <span>Total inc GST</span>
              <span className="font-mono tabular-nums">{formatNZDWithDecimals(total)}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 border-t border-line bg-white p-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] flex-1 rounded-xl border border-line-strong bg-white px-3 text-xs font-bold text-ink"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={saving}
            className="min-h-[44px] flex-[2] rounded-xl bg-surface px-3 text-xs font-bold text-ink hover:bg-raised disabled:opacity-60"
          >
            {saving
              ? 'Saving...'
              : initialOrder
                ? 'Save changes'
                : 'Save draft (server number)'}
          </button>
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Detail                                                              */
/* ------------------------------------------------------------------ */

const PurchaseOrderDetailModal: React.FC<{
  order: OnsiteMaterialOrder;
  project: Project;
  companySettings: CompanySettings;
  makePdfBusy: boolean;
  onPdf: () => void;
  onClose: () => void;
  onEdit: () => void;
  onSend: () => void;
  onReceive: () => void;
  onCancel: () => void;
}> = ({
  order,
  project,
  companySettings,
  makePdfBusy,
  onPdf,
  onClose,
  onEdit,
  onSend,
  onReceive,
  onCancel
}) => {
  const gstPercent = order.gstPercent ?? resolvePoGstPercent(companySettings);
  const totals = purchaseOrderTotals(order, gstPercent);
  const cost = orderInvoiceCostNZD(order);
  const received = purchaseOrderReceivedQuantities(order);
  const stale = isOrderStale(order, buildOrderSourceFromProject(project));
  const canEdit = purchaseOrderCanEdit(order);
  const canSend =
    order.status === 'Draft' ||
    order.status === 'Ready to send' ||
    order.status === 'Sent to The Roofing Store';
  const canReceive =
    order.status === 'Sent' ||
    order.status === 'Part received' ||
    order.status === 'Received' ||
    order.status === 'Received On Site' ||
    order.status === 'Dispatched / In Transit';
  const pendingCost = purchaseOrderCostPending(order);

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-ink/40 sm:items-center sm:p-4">
      <div className="flex max-h-[96vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-line bg-white text-ink shadow-none sm:rounded-xl">
        <div className="flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-3 text-ink">
          <div className="min-w-0">
            <h3 className="flex flex-wrap items-center gap-2 text-sm font-bold">
              <span className="font-mono">{order.orderNumber}</span>
              <StatusChip order={order} />
              {pendingCost && <CostPendingChip />}
            </h3>
            <p className="truncate text-[11px] text-muted">
              {order.supplier} · {project.projectNumber}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close purchase order"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-ink-2 hover:bg-raised hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {stale && (
            <div className="flex items-start gap-1.5 rounded-xl border border-warning bg-warning-tint px-3 py-2 text-[11px] text-warning">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Take-off counts changed since this PO was saved. The PO keeps its saved lines.
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-xl border border-line bg-raised p-2.5">
              <div className="text-xs font-bold uppercase text-muted">Ordered</div>
              <div className="mt-0.5 font-semibold">{formatDate(order.orderDate)}</div>
            </div>
            <div className="rounded-xl border border-line bg-raised p-2.5">
              <div className="text-xs font-bold uppercase text-muted">Required by</div>
              <div className="mt-0.5 font-semibold">
                {order.requiredByDate ? formatDate(order.requiredByDate) : 'Not set'}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-line p-3 text-xs space-y-1">
            <div className="font-bold text-ink">Delivery</div>
            <div className="flex items-start gap-1.5 text-muted">
              {order.deliveryDestination === 'yard' ? (
                <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              ) : (
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              )}
              <span>
                {order.deliveryDestination === 'yard' ? 'Archtech yard' : 'Job site'} ·{' '}
                {order.deliveryAddress || order.deliverySiteAddress}
              </span>
            </div>
            <div className="text-muted">
              Job: {project.projectNumber} · {project.title}
            </div>
            {order.notes && <div className="pt-1 text-muted">Notes: {order.notes}</div>}
          </div>

          {order.sentAt && (
            <div className="rounded-xl border border-cobalt bg-cobalt p-3 text-xs text-cobalt space-y-0.5">
              <div className="font-bold">Send record</div>
              <div>
                Sent by {order.sentBy} to {order.sentTo}
              </div>
              <div>
                {order.sentChannel} · {formatDate(order.sentAt.slice(0, 10))}{' '}
                {new Date(order.sentAt).toLocaleTimeString('en-NZ', {
                  hour: '2-digit',
                  minute: '2-digit'
                })}
              </div>
              {order.sentNote && <div>Note: {order.sentNote}</div>}
            </div>
          )}

          {order.status === 'Cancelled' && (
            <div className="rounded-xl border border-line bg-raised p-3 text-xs text-ink">
              Cancelled by {order.cancelledBy}
              {order.cancelledAt ? ` on ${formatDate(order.cancelledAt.slice(0, 10))}` : ''}
              {order.cancelReason ? ` · ${order.cancelReason}` : ''}
            </div>
          )}

          <div>
            <div className="mb-1.5 text-xs font-bold text-ink">Lines</div>
            <div className="divide-y divide-line rounded-xl border border-line">
              {order.items.map((item) => {
                const qtyReceived = received[item.id] || 0;
                return (
                  <div key={item.id} className="p-3 text-xs space-y-1">
                    <div className="font-semibold text-ink">{item.itemDescription}</div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
                      <span>
                        Ordered {item.quantity} {item.unit}
                      </span>
                      <span>Received {qtyReceived}</span>
                      <span>Rate {formatNZDWithDecimals(Number(item.rateNZD) || 0)}</span>
                    </div>
                    <div className="flex justify-between text-ink">
                      <span className="text-muted">Line total ex GST</span>
                      <span className="font-mono font-bold">
                        {formatNZDWithDecimals(purchaseOrderLineTotal(item))}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-xl border border-line bg-raised p-3 text-xs space-y-1">
            <div className="flex justify-between text-muted">
              <span>Subtotal ex GST</span>
              <span className="font-mono tabular-nums">
                {formatNZDWithDecimals(totals.subtotalExGst)}
              </span>
            </div>
            <div className="flex justify-between text-muted">
              <span>GST ({totals.gstPercent}%)</span>
              <span className="font-mono tabular-nums">{formatNZDWithDecimals(totals.gst)}</span>
            </div>
            <div className="flex justify-between border-t border-line pt-1.5 text-sm font-bold text-ink">
              <span>Total inc GST</span>
              <span className="font-mono tabular-nums">
                {formatNZDWithDecimals(totals.totalIncGst)}
              </span>
            </div>
            <div className="flex justify-between border-t border-line pt-1.5 text-success">
              <span>Real material cost recorded</span>
              <span className="font-mono font-bold">
                {formatNZDWithDecimals(cost)} ex GST
              </span>
            </div>
          </div>

          {(order.receipts || []).length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold text-ink">Receipts</div>
              {(order.receipts || []).map((receipt) => (
                <div
                  key={receipt.id}
                  className="rounded-xl border border-line bg-white p-3 text-xs space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-ink">
                      Invoice {receipt.invoiceNumber || '(no number)'}
                      {receipt.invoiceDate ? ` · ${formatDate(receipt.invoiceDate)}` : ''}
                    </span>
                    <span className="font-mono font-bold">
                      {formatNZDWithDecimals(receipt.subtotalExGst)} ex GST
                    </span>
                  </div>
                  <div className="text-[11px] text-muted">
                    Received by {receipt.receivedBy} on{' '}
                    {formatDate(receipt.receivedAt.slice(0, 10))}
                  </div>
                  <div className="space-y-0.5 text-[11px] text-muted">
                    {receipt.lines.map((line) => (
                      <div key={`${receipt.id}-${line.itemId}`} className="flex justify-between gap-2">
                        <span className="truncate">
                          {line.quantity} {line.unit} · {line.itemDescription}
                        </span>
                        <span className="shrink-0 font-mono">
                          {line.invoiceUnitCostNZD
                            ? `${formatNZDWithDecimals(line.invoiceUnitCostNZD)}/unit`
                            : 'Cost pending'}
                        </span>
                      </div>
                    ))}
                  </div>
                  {receipt.costPending && <CostPendingChip />}
                </div>
              ))}
            </div>
          )}

          {order.status === 'Received' && cost <= 0 && (
            <div className="rounded-xl border border-warning bg-warning-tint px-3 py-2 text-xs text-warning">
              Received with no supplier invoice cost yet. Add cost so back costing can read it.
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-line bg-white p-3">
          <button
            type="button"
            onClick={onPdf}
            disabled={makePdfBusy}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-line-strong bg-white px-3 text-xs font-bold text-ink disabled:opacity-50"
          >
            <FileDown className="h-4 w-4" />
            <span>{makePdfBusy ? 'Making PDF...' : 'PDF'}</span>
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-line-strong bg-white px-3 text-xs font-bold text-ink"
            >
              <Pencil className="h-4 w-4" />
              <span>Edit</span>
            </button>
          )}
          {canSend && (
            <button
              type="button"
              onClick={onSend}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-cobalt px-3 text-xs font-bold text-white hover:bg-cobalt-hover"
            >
              <Send className="h-4 w-4" />
              <span>Record send</span>
            </button>
          )}
          {canReceive && !((order.status === 'Received' || order.status === 'Received On Site') && cost > 0) && (
            <button
              type="button"
              onClick={onReceive}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-cobalt px-3 text-xs font-bold text-white hover:bg-cobalt-hover"
            >
              <PackageCheck className="h-4 w-4" />
              <span>
                {order.status === 'Part received'
                  ? 'Receive more'
                  : order.status === 'Received' || order.status === 'Received On Site'
                    ? 'Add cost'
                    : 'Record receipt'}
              </span>
            </button>
          )}
          {order.status !== 'Cancelled' && order.status !== 'Received' && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-danger bg-white px-3 text-xs font-bold text-danger"
            >
              <Ban className="h-4 w-4" />
              <span>Cancel</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Record send                                                         */
/* ------------------------------------------------------------------ */

const SendPurchaseOrderModal: React.FC<{
  order: OnsiteMaterialOrder;
  activeMemberName: string;
  onClose: () => void;
  onSave: (input: { channel: string; sentTo: string; note?: string }) => string | null;
}> = ({ order, activeMemberName, onClose, onSave }) => {
  const [channel, setChannel] = useState('Email');
  const [sentTo, setSentTo] = useState(order.supplier || '');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-ink/40 sm:items-center sm:p-4">
      <div className="w-full max-w-md rounded-t-2xl border border-line bg-white p-4 text-ink shadow-none sm:rounded-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold">Record send</h3>
            <p className="text-[11px] text-muted">
              {order.orderNumber} · {order.supplier}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close send record"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-raised"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-2 rounded-xl border border-cobalt bg-cobalt px-3 py-2 text-[11px] text-cobalt">
          Apex does not email the supplier. Send the PO PDF in your own email or portal first, then
          record how and who you sent it to.
        </p>
        {error && (
          <div className="mt-2 rounded-xl border border-danger bg-danger-tint px-3 py-2 text-xs text-danger">
            {error}
          </div>
        )}
        <div className="mt-3 space-y-3">
          <label className="block">
            <span className={labelClass}>Sent by</span>
            <input type="text" value={activeMemberName} readOnly className={`${inputClass} bg-raised`} />
          </label>
          <label className="block">
            <span className={labelClass}>Channel</span>
            <select value={channel} onChange={(event) => setChannel(event.target.value)} className={inputClass}>
              <option value="Email">Email</option>
              <option value="Supplier portal">Supplier portal</option>
              <option value="Phone">Phone</option>
              <option value="Other">Other</option>
            </select>
          </label>
          <label className="block">
            <span className={labelClass}>Sent to (name or email)</span>
            <input
              type="text"
              value={sentTo}
              onChange={(event) => setSentTo(event.target.value)}
              placeholder="e.g. orders@roofingstore.co.nz"
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className={labelClass}>Note (optional)</span>
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={2}
              placeholder="Reference or person you spoke to"
              className="w-full rounded-xl border border-line-strong bg-white px-3 py-2 text-sm text-ink focus:border-line focus:outline-none"
            />
          </label>
        </div>
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] flex-1 rounded-xl border border-line-strong bg-white text-xs font-bold text-ink"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              setError(onSave({ channel, sentTo, note }));
            }}
            className="min-h-[44px] flex-[2] rounded-xl bg-cobalt text-xs font-bold text-white hover:bg-cobalt-hover"
          >
            Save send record
          </button>
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Record receipt                                                      */
/* ------------------------------------------------------------------ */

const ReceivePurchaseOrderModal: React.FC<{
  order: OnsiteMaterialOrder;
  gstPercent: number;
  onClose: () => void;
  onSave: (input: PurchaseOrderReceiptInput) => string | null;
}> = ({ order, gstPercent, onClose, onSave }) => {
  const received = purchaseOrderReceivedQuantities(order);
  const effectiveGst = order.gstPercent ?? gstPercent;
  const [receiptId] = useState(
    () => `rcpt-${order.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  );
  const [invoiceNumber, setInvoiceNumber] = useState(
    order.invoiceNumber || ''
  );
  const [invoiceDate, setInvoiceDate] = useState(
    order.invoiceDate || new Date().toISOString().slice(0, 10)
  );
  const initialQuantities = useMemo(() => {
    const map: Record<string, string> = {};
    order.items.forEach((item) => {
      const remaining = Math.max(0, Number(item.quantity) - (received[item.id] || 0));
      map[item.id] = remaining > 0 ? String(remaining) : '0';
    });
    return map;
  }, [order, received]);
  const initialCosts = useMemo(() => {
    const map: Record<string, string> = {};
    order.items.forEach((item) => {
      const value = item.invoiceUnitCostNZD ?? item.rateNZD;
      map[item.id] = value && value > 0 ? String(value) : '';
    });
    return map;
  }, [order]);
  const [quantities, setQuantities] = useState<Record<string, string>>(initialQuantities);
  const [costs, setCosts] = useState<Record<string, string>>(initialCosts);
  const [error, setError] = useState<string | null>(null);

  const receiptSubtotal = roundCostNZD(
    order.items.reduce((sum, item) => {
      const qty = Number(quantities[item.id]) || 0;
      const cost = Number(costs[item.id]) || 0;
      return sum + (qty > 0 && cost > 0 ? roundCostNZD(qty * cost) : 0);
    }, 0)
  );
  const receiptGst = roundCostNZD((receiptSubtotal * effectiveGst) / 100);
  const costPending = order.items.some((item) => {
    const qty = Number(quantities[item.id]) || 0;
    const cost = Number(costs[item.id]) || 0;
    return qty > 0 && cost <= 0;
  });

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-ink/40 sm:items-center sm:p-4">
      <div className="flex max-h-[96vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-line bg-white text-ink shadow-none sm:rounded-xl">
        <div className="flex items-center justify-between gap-3 border-b border-line bg-surface px-4 py-3 text-ink">
          <div>
            <h3 className="text-sm font-bold">Record receipt</h3>
            <p className="text-[11px] text-muted">
              {order.orderNumber} · {order.supplier}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close receipt form"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-ink-2 hover:bg-raised hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs">
          {error && (
            <div className="rounded-xl border border-danger bg-danger-tint px-3 py-2 text-xs font-medium text-danger">
              {error}
            </div>
          )}
          <p className="text-[11px] text-muted">
            Enter what actually arrived and the supplier invoice cost ex GST. Only received
            quantities add to the job material cost.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className={labelClass}>Supplier invoice number</span>
              <input
                type="text"
                value={invoiceNumber}
                onChange={(event) => setInvoiceNumber(event.target.value)}
                placeholder="e.g. TRS-48210"
                className={inputClass}
              />
            </label>
            <label className="block">
              <span className={labelClass}>Invoice date</span>
              <input
                type="date"
                value={invoiceDate}
                onChange={(event) => setInvoiceDate(event.target.value)}
                className={inputClass}
              />
            </label>
          </div>

          <div className="space-y-2">
            {order.items.map((item) => {
              const already = received[item.id] || 0;
              const remaining = Math.max(0, Number(item.quantity) - already);
              return (
                <div key={item.id} className="rounded-xl border border-line bg-raised p-3 space-y-2">
                  <div>
                    <div className="font-semibold text-ink">{item.itemDescription}</div>
                    <div className="text-[11px] text-muted">
                      Ordered {item.quantity} {item.unit} · already received {already} · remaining{' '}
                      {remaining}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="mb-0.5 block text-xs font-semibold text-muted">
                        Received now ({item.unit})
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        inputMode="decimal"
                        value={quantities[item.id] ?? ''}
                        onChange={(event) =>
                          setQuantities((prev) => ({ ...prev, [item.id]: event.target.value }))
                        }
                        aria-label={`Received now for ${item.itemDescription}`}
                        className={inputClass}
                      />
                    </label>
                    <label className="block">
                      <span className="mb-0.5 block text-xs font-semibold text-muted">
                        Invoice unit cost ($ ex GST)
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        value={costs[item.id] ?? ''}
                        onChange={(event) =>
                          setCosts((prev) => ({ ...prev, [item.id]: event.target.value }))
                        }
                        aria-label={`Invoice unit cost for ${item.itemDescription}`}
                        placeholder="0.00"
                        className={inputClass}
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="rounded-xl border border-line bg-raised p-3 space-y-1">
            <div className="flex justify-between text-muted">
              <span>Receipt cost ex GST</span>
              <span className="font-mono font-bold tabular-nums">
                {formatNZDWithDecimals(receiptSubtotal)}
              </span>
            </div>
            <div className="flex justify-between text-muted">
              <span>GST ({effectiveGst}%)</span>
              <span className="font-mono tabular-nums">{formatNZDWithDecimals(receiptGst)}</span>
            </div>
            <div className="flex justify-between border-t border-line pt-1.5 font-bold text-ink">
              <span>Receipt total inc GST</span>
              <span className="font-mono tabular-nums">
                {formatNZDWithDecimals(roundCostNZD(receiptSubtotal + receiptGst))}
              </span>
            </div>
            {costPending && (
              <div className="flex items-center gap-1.5 rounded-lg border border-warning bg-warning-tint px-2 py-1.5 text-[11px] text-warning">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>Some received lines have no cost yet. This receipt will be marked cost pending.</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 border-t border-line bg-white p-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] flex-1 rounded-xl border border-line-strong bg-white text-xs font-bold text-ink"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              const lines = order.items
                .map((item) => ({
                  itemId: item.id,
                  quantity: Number(quantities[item.id]) || 0,
                  invoiceUnitCostNZD: Number(costs[item.id]) || undefined
                }))
                .filter((line) => line.quantity > 0);
              if (lines.length === 0) {
                setError('Enter a received quantity above zero for at least one line.');
                return;
              }
              const saveError = onSave({
                id: receiptId,
                invoiceNumber: invoiceNumber.trim() || undefined,
                invoiceDate: invoiceDate || undefined,
                lines
              });
              if (saveError) setError(saveError);
            }}
            className="min-h-[44px] flex-[2] rounded-xl bg-cobalt text-xs font-bold text-white hover:bg-cobalt-hover"
          >
            Save receipt
          </button>
        </div>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Cancel                                                              */
/* ------------------------------------------------------------------ */

const CancelPurchaseOrderModal: React.FC<{
  order: OnsiteMaterialOrder;
  onClose: () => void;
  onSave: (reason: string) => string | null;
}> = ({ order, onClose, onSave }) => {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-ink/40 sm:items-center sm:p-4">
      <div className="w-full max-w-md rounded-t-2xl border border-line bg-white p-4 text-ink shadow-none sm:rounded-xl">
        <h3 className="text-sm font-bold">Cancel {order.orderNumber}?</h3>
        <p className="mt-1 text-xs text-muted">
          Cancelled POs stay on the job for the record. They cannot be sent or receive goods.
        </p>
        {error && (
          <div className="mt-2 rounded-xl border border-danger bg-danger-tint px-3 py-2 text-xs text-danger">
            {error}
          </div>
        )}
        <label className="mt-3 block">
          <span className={labelClass}>Reason (optional)</span>
          <textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={2}
            placeholder="e.g. Supplier could not meet the date"
            className="w-full rounded-xl border border-line-strong bg-white px-3 py-2 text-sm text-ink focus:border-line focus:outline-none"
          />
        </label>
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] flex-1 rounded-xl border border-line-strong bg-white text-xs font-bold text-ink"
          >
            Keep PO
          </button>
          <button
            type="button"
            onClick={() => {
              const saveError = onSave(reason);
              if (saveError) setError(saveError);
            }}
            className="min-h-[44px] flex-1 rounded-xl bg-cobalt text-xs font-bold text-white hover:bg-cobalt-hover"
          >
            Cancel PO
          </button>
        </div>
      </div>
    </div>
  );
};
