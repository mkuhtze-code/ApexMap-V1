import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileText,
  Loader2,
  Plus,
  Send,
  X
} from 'lucide-react';
import type { Project, ProjectSalesOrder, Quote, SalesOrderStatus } from '../types/crm';
import { useCompanySettings } from '../hooks/useCompanySettings';
import { useAuth } from '../contexts/AuthContext';
import { resolveBusinessDocumentBrand } from '../lib/businessDetails';
import {
  allocateServerNumber,
  collectLocalExistingNumbers,
  failedNumberMessage,
  voidServerNumber
} from '../lib/numberingApi';
import {
  buildSalesOrderLinesFromQuote,
  buildSalesOrderPayments,
  cleanSalesOrderLines,
  cleanSalesOrderPayments,
  createSalesOrderDraft,
  moveSalesOrderStatus,
  recalculateSalesOrder,
  resolveSalesOrderGstPercent,
  salesOrderDisplayStatus,
  salesOrderTotals,
  sendSalesOrder,
  type SalesOrderLineInput,
  type SalesOrderPaymentInput
} from '../utils/salesOrders';
import { generateSalesOrderPdf } from '../utils/salesOrderPdf';
import { usePriceBookRuntime } from '../hooks/usePriceBookGate';
import {
  checkOrderLinesPriceBook,
  checkPriceBook,
  checkQuotePriceBook,
  checkSalesOrderPriceBook,
  getPriceBookRevision,
  priceBookBlockedMessage
} from '../utils/priceBookGate';
import { PriceBookStop } from './PriceBookStop';
import { formatNZD } from '../utils/formatters';
import { roundCostNZD } from '../utils/materialOrderCost';

interface Props {
  project: Project;
  linkedQuote?: Quote;
  onUpdateProject: (project: Project) => void;
}

interface FormLine extends SalesOrderLineInput {
  key: string;
}

interface FormPayment extends SalesOrderPaymentInput {
  key: string;
}

interface OrderEditor {
  mode: 'create' | 'edit-draft';
  base?: ProjectSalesOrder;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  siteAddress: string;
  orderDate: string;
  requiredDate: string;
  notes: string;
  lines: FormLine[];
  depositNZD: number;
  depositDueDate: string;
  paymentSchedule: FormPayment[];
  quoteId?: string;
  quoteNumber?: string;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function newKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function emptyLine(): FormLine {
  return { key: newKey('soline'), description: '', quantity: 1, unit: 'ea', rateNZD: 0 };
}

function emptyPayment(): FormPayment {
  return { key: newKey('sopay'), label: '', amountNZD: 0, dueDate: '' };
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

function formatDay(value?: string): string {
  if (!value) return '—';
  const date = new Date(value.length <= 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
}

function statusPillClass(status: SalesOrderStatus): string {
  if (status === 'complete') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  if (status === 'in_progress') return 'border-sky-200 bg-sky-50 text-sky-700';
  if (status === 'accepted') return 'border-indigo-200 bg-indigo-50 text-indigo-700';
  if (status === 'sent') return 'border-blue-200 bg-blue-50 text-blue-700';
  if (status === 'cancelled') return 'border-rose-200 bg-rose-50 text-rose-700';
  return 'border-slate-200 bg-slate-100 text-slate-600';
}

export const SalesOrdersPanel: React.FC<Props> = ({ project, linkedQuote, onUpdateProject }) => {
  const companySettings = useCompanySettings();
  const { profile } = useAuth();
  const projectRef = useRef(project);
  projectRef.current = project;
  const gstPercent = resolveSalesOrderGstPercent(companySettings);
  const [message, setMessage] = useState<{ text: string; type: 'ok' | 'error' } | null>(null);
  const [editor, setEditor] = useState<OrderEditor | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sendId, setSendId] = useState<string | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pdfBusyId, setPdfBusyId] = useState<string | null>(null);

  const [sendBy, setSendBy] = useState('');
  const [sendChannel, setSendChannel] = useState('Email');
  const [sendTo, setSendTo] = useState('');
  const [sendNote, setSendNote] = useState('');
  const [cancelReason, setCancelReason] = useState('');

  const orders = useMemo(
    () =>
      [...(project.salesOrders || [])].sort((a, b) =>
        String(b.orderDate || '').localeCompare(String(a.orderDate || ''))
      ),
    [project.salesOrders]
  );
  const selected = selectedId ? orders.find((order) => order.id === selectedId) || null : null;
  const sendOrder = sendId ? orders.find((order) => order.id === sendId) || null : null;
  const cancelOrder = cancelId ? orders.find((order) => order.id === cancelId) || null : null;
  const acceptedQuote = linkedQuote?.status === 'accepted' ? linkedQuote : undefined;
  const priceBookRuntime = usePriceBookRuntime();
  const priceBookBaseGate = checkPriceBook(priceBookRuntime.catalogue, priceBookRuntime);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(null), 6000);
    return () => window.clearTimeout(timer);
  }, [message]);

  const persistOrder = (nextOrder: ProjectSalesOrder) => {
    onUpdateProject({
      ...projectRef.current,
      salesOrders: (projectRef.current.salesOrders || []).map((order) =>
        order.id === nextOrder.id ? nextOrder : order
      )
    });
  };

  const openCreate = () => {
    if (!acceptedQuote) {
      setMessage({
        text: 'Accept a quote first. A sales order is raised from an accepted quote.',
        type: 'error'
      });
      return;
    }
    const quoteGate = checkQuotePriceBook(acceptedQuote, priceBookRuntime.catalogue, priceBookRuntime);
    if (!quoteGate.ok) {
      setMessage({ text: priceBookBlockedMessage(quoteGate), type: 'error' });
      return;
    }
    const lines = buildSalesOrderLinesFromQuote(acceptedQuote);
    const subtotal = roundCostNZD(lines.reduce((sum, line) => sum + line.totalNZD, 0));
    const totalInc = roundCostNZD(subtotal * (1 + gstPercent / 100));
    const payments = buildSalesOrderPayments({
      quote: acceptedQuote,
      settings: companySettings,
      totalIncGstNZD: totalInc
    });
    setEditor({
      mode: 'create',
      clientName: project.clientName || acceptedQuote.clientName,
      clientEmail: project.clientEmail || acceptedQuote.clientEmail || '',
      clientPhone: project.clientPhone || acceptedQuote.clientPhone || '',
      siteAddress: project.siteAddress || acceptedQuote.siteAddress || '',
      orderDate: todayIso(),
      requiredDate: project.installStartDate || project.deliveryDate || '',
      notes: '',
      lines: (lines.length > 0 ? lines : [emptyLine()]).map((line) => ({
        key: line.id || newKey('soline'),
        id: line.id,
        description: line.description,
        quantity: line.quantity,
        unit: line.unit,
        rateNZD: line.rateNZD
      })),
      depositNZD: payments.depositNZD,
      depositDueDate: '',
      paymentSchedule: payments.paymentSchedule.map((payment) => ({
        key: newKey('sopay'),
        label: payment.label,
        amountNZD: payment.amountNZD,
        dueDate: '',
        notes: payment.notes
      })),
      quoteId: acceptedQuote.id,
      quoteNumber: acceptedQuote.quoteNumber
    });
  };

  const openEditDraft = (order: ProjectSalesOrder) => {
    setEditor({
      mode: 'edit-draft',
      base: order,
      clientName: order.clientName,
      clientEmail: order.clientEmail || '',
      clientPhone: order.clientPhone || '',
      siteAddress: order.siteAddress,
      orderDate: order.orderDate,
      requiredDate: order.requiredDate || '',
      notes: order.notes || '',
      lines: (order.lines.length > 0 ? order.lines : [emptyLine()]).map((line) => ({
        key: line.id || newKey('soline'),
        id: line.id,
        description: line.description,
        quantity: line.quantity,
        unit: line.unit,
        rateNZD: line.rateNZD
      })),
      depositNZD: order.depositNZD || 0,
      depositDueDate: order.depositDueDate || '',
      paymentSchedule: (order.paymentSchedule || []).map((payment) => ({
        key: payment.id || newKey('sopay'),
        id: payment.id,
        label: payment.label,
        amountNZD: payment.amountNZD,
        dueDate: payment.dueDate || '',
        notes: payment.notes || ''
      })),
      quoteId: order.quoteId,
      quoteNumber: order.quoteNumber
    });
    setSelectedId(null);
  };

  const updateLine = (key: string, patch: Partial<FormLine>) => {
    setEditor((current) =>
      current
        ? { ...current, lines: current.lines.map((line) => (line.key === key ? { ...line, ...patch } : line)) }
        : current
    );
  };

  const updatePayment = (key: string, patch: Partial<FormPayment>) => {
    setEditor((current) =>
      current
        ? {
            ...current,
            paymentSchedule: current.paymentSchedule.map((payment) =>
              payment.key === key ? { ...payment, ...patch } : payment
            )
          }
        : current
    );
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editor) return;
    const lines = cleanSalesOrderLines(editor.lines);
    if (!editor.clientName.trim() || !editor.siteAddress.trim()) {
      setMessage({ text: 'Enter the client and site for this sales order.', type: 'error' });
      return;
    }
    if (lines.length === 0) {
      setMessage({ text: 'Add at least one line with a description, quantity and rate.', type: 'error' });
      return;
    }
    const lineGate = checkOrderLinesPriceBook(lines, priceBookRuntime.catalogue, priceBookRuntime);
    if (!lineGate.ok) {
      setMessage({ text: priceBookBlockedMessage(lineGate), type: 'error' });
      return;
    }
    const payments = cleanSalesOrderPayments(editor.paymentSchedule);
    const common = {
      clientName: editor.clientName.trim(),
      clientEmail: editor.clientEmail.trim(),
      clientPhone: editor.clientPhone.trim(),
      siteAddress: editor.siteAddress.trim(),
      orderDate: editor.orderDate || todayIso(),
      requiredDate: editor.requiredDate.trim(),
      notes: editor.notes.trim(),
      gstPercent,
      lines,
      depositNZD: editor.depositNZD,
      depositDueDate: editor.depositDueDate,
      paymentSchedule: payments,
      priceBookRevision:
        editor.base?.priceBookRevision || getPriceBookRevision(priceBookRuntime.catalogue)
    };

    setSaving(true);
    setMessage(null);
    if (editor.mode === 'edit-draft' && editor.base) {
      try {
        const next = recalculateSalesOrder(
          {
            ...editor.base,
            ...common,
            ...(editor.quoteId ? { quoteId: editor.quoteId } : {}),
            ...(editor.quoteNumber ? { quoteNumber: editor.quoteNumber } : {})
          },
          gstPercent
        );
        persistOrder(next);
        setEditor(null);
        setMessage({ text: `Draft ${next.orderNumber} updated.`, type: 'ok' });
      } catch (error) {
        setMessage({
          text: error instanceof Error ? error.message : 'The sales order could not be saved.',
          type: 'error'
        });
      } finally {
        setSaving(false);
      }
      return;
    }

    let allocation: Awaited<ReturnType<typeof allocateServerNumber>> | null = null;
    try {
      allocation = await allocateServerNumber(
        'so',
        companySettings,
        collectLocalExistingNumbers(),
        `salesOrder:${project.id}`
      );
      const draft = createSalesOrderDraft({
        ...common,
        orderNumber: allocation.number,
        quote: acceptedQuote,
        project: projectRef.current
      });
      onUpdateProject({
        ...projectRef.current,
        salesOrders: [...(projectRef.current.salesOrders || []), draft]
      });
      setEditor(null);
      setMessage({
        text: `Sales order ${draft.orderNumber} saved as Draft with server number ${allocation.number}.`,
        type: 'ok'
      });
    } catch (error) {
      const text = error instanceof Error ? error.message : 'The sales order could not be saved.';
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
  };

  const openSendModal = (order: ProjectSalesOrder) => {
    setSendId(order.id);
    setSendBy(profile?.full_name || '');
    setSendChannel('Email');
    setSendTo(order.clientEmail || order.clientName || '');
    setSendNote('');
    setSelectedId(null);
  };

  const handleConfirmSend = (event: React.FormEvent) => {
    event.preventDefault();
    if (!sendOrder) return;
    if (!sendBy.trim()) {
      setMessage({ text: 'Enter who sent the sales order.', type: 'error' });
      return;
    }
    const sendGate = checkSalesOrderPriceBook(
      sendOrder,
      priceBookRuntime.catalogue,
      priceBookRuntime
    );
    if (!sendGate.ok) {
      setMessage({ text: priceBookBlockedMessage(sendGate), type: 'error' });
      return;
    }
    try {
      const stampedOrder = sendOrder.priceBookRevision
        ? sendOrder
        : { ...sendOrder, priceBookRevision: getPriceBookRevision(priceBookRuntime.catalogue) };
      const next = sendSalesOrder(stampedOrder, {
        sentBy: sendBy.trim(),
        sentChannel: sendChannel,
        sentTo: sendTo.trim(),
        sendNote: sendNote.trim()
      });
      persistOrder(next);
      setSendId(null);
      setMessage({ text: `${next.orderNumber} marked Sent.`, type: 'ok' });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : 'The sales order could not be sent.', type: 'error' });
    }
  };

  const handleStatusMove = (order: ProjectSalesOrder, nextStatus: SalesOrderStatus, reason?: string) => {
    try {
      const next = moveSalesOrderStatus(order, nextStatus, { cancelReason: reason });
      persistOrder(next);
      setCancelId(null);
      setCancelReason('');
      setMessage({
        text: `${next.orderNumber} is now ${salesOrderDisplayStatus(next.status)}.`,
        type: 'ok'
      });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : 'The status could not be changed.', type: 'error' });
    }
  };

  const downloadPdf = async (order: ProjectSalesOrder) => {
    setPdfBusyId(order.id);
    setMessage(null);
    try {
      const brand = resolveBusinessDocumentBrand(companySettings);
      const bytes = await generateSalesOrderPdf({ order, project: projectRef.current, brand });
      const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${order.orderNumber || 'sales-order'}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : 'The PDF could not be made.',
        type: 'error'
      });
    } finally {
      setPdfBusyId(null);
    }
  };

  const editorTotals = editor
    ? salesOrderTotals(
        {
          lines: cleanSalesOrderLines(editor.lines),
          gstPercent,
          depositNZD: editor.depositNZD,
          paymentSchedule: cleanSalesOrderPayments(editor.paymentSchedule)
        },
        gstPercent
      )
    : null;

  if (!priceBookBaseGate.ok) {
    return (
      <PriceBookStop
        result={priceBookBaseGate}
        action="Building or sending sales orders is stopped until the shared price book is ready."
      />
    );
  }

  return (
    <div className="space-y-4" data-testid="sales-orders-panel">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-slate-900 text-sm">Sales orders</h3>
          <p className="text-xs text-slate-500">
            Raised from an accepted quote. Each order has its own dates, lines, GST, deposit and
            payment schedule.
          </p>
          {project.salesOrdersRevisionStatus === 'revision unknown' && (
            <p
              className="mt-1 text-[11px] font-semibold text-amber-700"
              data-testid="sales-orders-revision-unknown"
            >
              Revision unknown — these sales orders are still read from the old job record. The
              table backfill has not reached this job yet.
            </p>
          )}
        </div>
        {acceptedQuote && (
          <button
            type="button"
            onClick={openCreate}
            className="shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New sales order</span>
          </button>
        )}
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

      {orders.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">
          {acceptedQuote
            ? `No sales orders yet. Tap New sales order to raise one from accepted quote ${acceptedQuote.quoteNumber}.`
            : 'No sales orders yet. Accept a quote for this job, then raise a sales order from it.'}
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
        {orders.map((order) => (
          <div key={order.id} className="p-3 sm:p-4 space-y-2.5" data-testid={`sales-order-card-${order.orderNumber}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-xs font-bold text-slate-900">{order.orderNumber}</span>
                  <span
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusPillClass(order.status)}`}
                  >
                    {salesOrderDisplayStatus(order.status)}
                  </span>
                </div>
                <div className="text-sm font-semibold text-slate-900 mt-0.5 break-words">
                  {order.clientName}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 break-words">
                  {order.siteAddress}
                </div>
                {order.quoteNumber && (
                  <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                    From quote {order.quoteNumber}
                  </div>
                )}
              </div>
              <div className="text-right shrink-0">
                <div className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                  {formatNZD(order.totalNZD)}
                </div>
                <div className="text-[10px] text-slate-400">inc GST</div>
              </div>
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
              <span>Ordered {formatDay(order.orderDate)}</span>
              <span>Required {formatDay(order.requiredDate)}</span>
              {order.sentAt && (
                <span>
                  Sent {formatStamp(order.sentAt)} by {order.sentBy || 'staff'}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedId(order.id)}
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Open
              </button>
              <button
                type="button"
                onClick={() => void downloadPdf(order)}
                disabled={pdfBusyId === order.id}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
              >
                {pdfBusyId === order.id ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <FileText className="w-3 h-3" />
                )}
                PDF
              </button>
              {order.status === 'draft' && (
                <>
                  <button
                    type="button"
                    onClick={() => openEditDraft(order)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Edit draft
                  </button>
                  <button
                    type="button"
                    onClick={() => openSendModal(order)}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                  >
                    <Send className="w-3 h-3" /> Send
                  </button>
                </>
              )}
              {order.status === 'sent' && (
                <button
                  type="button"
                  onClick={() => handleStatusMove(order, 'accepted')}
                  className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                >
                  Mark accepted
                </button>
              )}
              {order.status === 'accepted' && (
                <button
                  type="button"
                  onClick={() => handleStatusMove(order, 'in_progress')}
                  className="rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 cursor-pointer"
                >
                  Start work
                </button>
              )}
              {order.status === 'in_progress' && (
                <button
                  type="button"
                  onClick={() => handleStatusMove(order, 'complete')}
                  className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  Mark complete
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Create / edit modal */}
      {editor && (
        <div className="fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-2xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-2xl max-h-[94dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white shadow-xl">
            <div className="sticky top-0 z-10 bg-white border-b border-slate-100 px-4 py-3 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editor.mode === 'create' ? 'Raise a sales order' : `Edit draft ${editor.base?.orderNumber || ''}`}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {editor.mode === 'create'
                    ? `From accepted quote ${editor.quoteNumber || acceptedQuote?.quoteNumber || ''}. Lines come from the quote.`
                    : 'Draft only. Lines, dates, GST, deposit and schedule can still change.'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close sales order form"
                onClick={() => setEditor(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-4 space-y-4" data-testid="sales-order-form">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="so-client">
                    Client *
                  </label>
                  <input
                    id="so-client"
                    type="text"
                    required
                    value={editor.clientName}
                    onChange={(event) => setEditor({ ...editor, clientName: event.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="so-email">
                    Client email
                  </label>
                  <input
                    id="so-email"
                    type="email"
                    value={editor.clientEmail}
                    onChange={(event) => setEditor({ ...editor, clientEmail: event.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="so-phone">
                    Client phone
                  </label>
                  <input
                    id="so-phone"
                    type="text"
                    value={editor.clientPhone}
                    onChange={(event) => setEditor({ ...editor, clientPhone: event.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="so-site">
                    Site *
                  </label>
                  <input
                    id="so-site"
                    type="text"
                    required
                    value={editor.siteAddress}
                    onChange={(event) => setEditor({ ...editor, siteAddress: event.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="so-order-date">
                    Order date *
                  </label>
                  <input
                    id="so-order-date"
                    type="date"
                    required
                    value={editor.orderDate}
                    onChange={(event) => setEditor({ ...editor, orderDate: event.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="so-required-date">
                    Required date
                  </label>
                  <input
                    id="so-required-date"
                    type="date"
                    value={editor.requiredDate}
                    onChange={(event) => setEditor({ ...editor, requiredDate: event.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="so-notes">
                  Notes
                </label>
                <textarea
                  id="so-notes"
                  rows={2}
                  value={editor.notes}
                  onChange={(event) => setEditor({ ...editor, notes: event.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">Lines</span>
                  <button
                    type="button"
                    onClick={() => setEditor({ ...editor, lines: [...editor.lines, emptyLine()] })}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                  >
                    <Plus className="w-3 h-3" /> Add line
                  </button>
                </div>
                {editor.lines.map((line, index) => (
                  <div
                    key={line.key}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-2"
                    data-testid={`sales-order-line-${index + 1}`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        aria-label={`Sales order line ${index + 1} description`}
                        placeholder="Line description *"
                        value={line.description}
                        onChange={(event) => updateLine(line.key, { description: event.target.value })}
                        className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm"
                      />
                      {editor.lines.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Remove sales order line ${index + 1}`}
                          onClick={() =>
                            setEditor({ ...editor, lines: editor.lines.filter((item) => item.key !== line.key) })
                          }
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide">
                        Qty
                        <input
                          type="number"
                          min={0}
                          step="any"
                          aria-label={`Sales order line ${index + 1} quantity`}
                          value={line.quantity}
                          onChange={(event) => updateLine(line.key, { quantity: Number(event.target.value) })}
                          className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm font-mono"
                        />
                      </label>
                      <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide">
                        Unit
                        <input
                          type="text"
                          aria-label={`Sales order line ${index + 1} unit`}
                          value={line.unit}
                          onChange={(event) => updateLine(line.key, { unit: event.target.value })}
                          className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
                        />
                      </label>
                      <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide">
                        Rate ex GST
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          aria-label={`Sales order line ${index + 1} rate`}
                          value={line.rateNZD}
                          onChange={(event) => updateLine(line.key, { rateNZD: Number(event.target.value) })}
                          className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm font-mono"
                        />
                      </label>
                    </div>
                    <div className="text-right font-mono text-xs font-semibold text-slate-700 tabular-nums">
                      Line total {formatNZD(roundCostNZD(Number(line.quantity) * Number(line.rateNZD)))} ex GST
                    </div>
                  </div>
                ))}
              </div>

              {editorTotals && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Subtotal ex GST</span>
                    <span className="font-mono font-semibold tabular-nums">{formatNZD(editorTotals.subtotalNZD)}</span>
                  </div>
                  <div className="flex justify-between text-xs text-slate-500">
                    <span>GST ({editorTotals.gstPercent}%)</span>
                    <span className="font-mono tabular-nums">{formatNZD(editorTotals.gstNZD)}</span>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-1 font-bold">
                    <span>Total inc GST</span>
                    <span className="font-mono tabular-nums">{formatNZD(editorTotals.totalNZD)}</span>
                  </div>
                  <div className="flex justify-between text-xs text-slate-600 pt-1">
                    <span>Balance after deposit</span>
                    <span className="font-mono tabular-nums">{formatNZD(editorTotals.balanceAfterDepositNZD)}</span>
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-slate-200 p-3 space-y-3">
                <div className="text-xs font-semibold text-slate-700">Deposit or payment schedule</div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1" htmlFor="so-deposit">
                      Deposit (NZD inc GST)
                    </label>
                    <input
                      id="so-deposit"
                      type="number"
                      min={0}
                      step="0.01"
                      value={editor.depositNZD}
                      onChange={(event) => setEditor({ ...editor, depositNZD: Number(event.target.value) })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1" htmlFor="so-deposit-date">
                      Deposit due
                    </label>
                    <input
                      id="so-deposit-date"
                      type="date"
                      value={editor.depositDueDate}
                      onChange={(event) => setEditor({ ...editor, depositDueDate: event.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-600">Payment schedule lines</span>
                    <button
                      type="button"
                      onClick={() =>
                        setEditor({ ...editor, paymentSchedule: [...editor.paymentSchedule, emptyPayment()] })
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700"
                    >
                      <Plus className="w-3 h-3" /> Add payment
                    </button>
                  </div>
                  {editor.paymentSchedule.map((payment, index) => (
                    <div
                      key={payment.key}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-2 space-y-1.5"
                      data-testid={`sales-order-payment-${index + 1}`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          aria-label={`Payment ${index + 1} label`}
                          placeholder="e.g. Deposit / Progress / Completion"
                          value={payment.label}
                          onChange={(event) => updatePayment(payment.key, { label: event.target.value })}
                          className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
                        />
                        <button
                          type="button"
                          aria-label={`Remove payment ${index + 1}`}
                          onClick={() =>
                            setEditor({
                              ...editor,
                              paymentSchedule: editor.paymentSchedule.filter((item) => item.key !== payment.key)
                            })
                          }
                          className="p-1 rounded-lg text-slate-400 hover:text-rose-700"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide">
                          Amount inc GST
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            aria-label={`Payment ${index + 1} amount`}
                            value={payment.amountNZD}
                            onChange={(event) => updatePayment(payment.key, { amountNZD: Number(event.target.value) })}
                            className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm font-mono"
                          />
                        </label>
                        <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide">
                          Due date
                          <input
                            type="date"
                            aria-label={`Payment ${index + 1} due date`}
                            value={payment.dueDate || ''}
                            onChange={(event) => updatePayment(payment.key, { dueDate: event.target.value })}
                            className="mt-0.5 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
                          />
                        </label>
                      </div>
                    </div>
                  ))}
                  {editorTotals && editor.paymentSchedule.length > 0 && (
                    <p className="text-[11px] text-slate-500">
                      Schedule total {formatNZD(editorTotals.scheduleTotalNZD)} of {formatNZD(editorTotals.totalNZD)} inc GST.
                    </p>
                  )}
                </div>
              </div>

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
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />}
                  {editor.mode === 'create' ? 'Save draft' : 'Save sales order'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detail modal */}
      {selected && (
        <div className="fixed inset-0 z-[65] bg-slate-900/50 backdrop-blur-2xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-2xl max-h-[94dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white shadow-xl">
            <div className="sticky top-0 z-10 bg-[#0B1526] text-white px-4 py-3 flex items-start justify-between gap-3 rounded-t-2xl">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-bold">{selected.orderNumber}</span>
                  <span
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusPillClass(selected.status)}`}
                  >
                    {salesOrderDisplayStatus(selected.status)}
                  </span>
                </div>
                <div className="text-xs text-slate-300 truncate mt-0.5">
                  {selected.clientName} · {selected.siteAddress}
                </div>
              </div>
              <button
                type="button"
                aria-label="Close sales order details"
                onClick={() => setSelectedId(null)}
                className="p-1 rounded-lg text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-4 text-sm" data-testid="sales-order-detail">
              <div className="rounded-xl border border-slate-200 p-3 space-y-1.5 text-xs">
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Client</span>
                  <span className="font-semibold text-slate-900 text-right">{selected.clientName}</span>
                </div>
                {selected.clientEmail && (
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Email</span>
                    <span className="text-slate-900 text-right break-all">{selected.clientEmail}</span>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Site</span>
                  <span className="text-slate-900 text-right">{selected.siteAddress}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Order date</span>
                  <span className="text-slate-900">{formatDay(selected.orderDate)}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Required date</span>
                  <span className="text-slate-900">{formatDay(selected.requiredDate)}</span>
                </div>
                {selected.quoteNumber && (
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Accepted quote</span>
                    <span className="font-mono text-slate-900">{selected.quoteNumber}</span>
                  </div>
                )}
                {selected.sentAt && (
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Sent</span>
                    <span className="text-slate-900 text-right">
                      {formatStamp(selected.sentAt)} by {selected.sentBy || 'staff'}
                      {selected.sentChannel ? ` · ${selected.sentChannel}` : ''}
                      {selected.sentTo ? ` · ${selected.sentTo}` : ''}
                    </span>
                  </div>
                )}
                {selected.acceptedAt && (
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Accepted</span>
                    <span className="text-slate-900">{formatStamp(selected.acceptedAt)}</span>
                  </div>
                )}
                {selected.startedAt && (
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Work started</span>
                    <span className="text-slate-900">{formatStamp(selected.startedAt)}</span>
                  </div>
                )}
                {selected.completedAt && (
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Complete</span>
                    <span className="text-slate-900">{formatStamp(selected.completedAt)}</span>
                  </div>
                )}
                {selected.cancelledAt && (
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Cancelled</span>
                    <span className="text-rose-700">{formatStamp(selected.cancelledAt)}</span>
                  </div>
                )}
              </div>

              {selected.notes && (
                <div>
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1">Notes</div>
                  <p className="text-sm text-slate-700 whitespace-pre-line">{selected.notes}</p>
                </div>
              )}

              <div>
                <div className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1.5">Lines</div>
                <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {selected.lines.map((line) => (
                    <div key={line.id} className="p-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 break-words">{line.description}</div>
                        <div className="text-xs text-slate-500 font-mono mt-0.5">
                          {line.quantity} {line.unit} × {formatNZD(line.rateNZD)}
                        </div>
                      </div>
                      <div className="font-mono text-sm font-bold shrink-0 tabular-nums">
                        {formatNZD(line.totalNZD)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {(() => {
                const totals = salesOrderTotals(selected);
                return (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-1.5 text-sm">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Subtotal ex GST</span>
                      <span className="font-mono font-semibold tabular-nums">{formatNZD(totals.subtotalNZD)}</span>
                    </div>
                    <div className="flex justify-between text-xs text-slate-500">
                      <span>GST ({totals.gstPercent}%)</span>
                      <span className="font-mono tabular-nums">{formatNZD(totals.gstNZD)}</span>
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold">
                      <span>Total inc GST</span>
                      <span className="font-mono tabular-nums">{formatNZD(totals.totalNZD)}</span>
                    </div>
                    {selected.depositNZD > 0 && (
                      <div className="flex justify-between text-xs text-slate-600 pt-1">
                        <span>Deposit{selected.depositDueDate ? ` · due ${formatDay(selected.depositDueDate)}` : ''}</span>
                        <span className="font-mono tabular-nums">{formatNZD(totals.depositNZD)}</span>
                      </div>
                    )}
                    {selected.depositNZD > 0 && (
                      <div className="flex justify-between text-xs text-slate-600">
                        <span>Balance after deposit</span>
                        <span className="font-mono tabular-nums">{formatNZD(totals.balanceAfterDepositNZD)}</span>
                      </div>
                    )}
                  </div>
                );
              })()}

              {selected.paymentSchedule.length > 0 && (
                <div>
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-1.5">
                    Payment schedule
                  </div>
                  <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
                    {selected.paymentSchedule.map((payment) => (
                      <div key={payment.id} className="p-2.5 flex items-start justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900">{payment.label}</div>
                          {payment.dueDate && <div className="text-slate-500">Due {formatDay(payment.dueDate)}</div>}
                          {payment.notes && <div className="text-slate-500 break-words">{payment.notes}</div>}
                        </div>
                        <div className="font-mono font-semibold text-slate-900 tabular-nums shrink-0">
                          {formatNZD(payment.amountNZD)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selected.cancelReason && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                  Cancelled: {selected.cancelReason}
                </div>
              )}

              <div className="flex flex-wrap gap-2 pb-2">
                <button
                  type="button"
                  onClick={() => void downloadPdf(selected)}
                  disabled={pdfBusyId === selected.id}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-semibold text-slate-700 disabled:opacity-60"
                >
                  {pdfBusyId === selected.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileText className="w-3.5 h-3.5" />
                  )}
                  Print PDF
                </button>
                {selected.status === 'draft' && (
                  <>
                    <button
                      type="button"
                      onClick={() => openEditDraft(selected)}
                      className="rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-semibold text-slate-700"
                    >
                      Edit draft
                    </button>
                    <button
                      type="button"
                      onClick={() => openSendModal(selected)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2.5 text-xs font-semibold text-white"
                    >
                      <Send className="w-3.5 h-3.5" /> Send sales order
                    </button>
                  </>
                )}
                {selected.status === 'sent' && (
                  <button
                    type="button"
                    onClick={() => handleStatusMove(selected, 'accepted')}
                    className="flex-1 rounded-xl bg-indigo-600 px-3 py-2.5 text-xs font-semibold text-white"
                  >
                    Mark accepted
                  </button>
                )}
                {selected.status === 'accepted' && (
                  <button
                    type="button"
                    onClick={() => handleStatusMove(selected, 'in_progress')}
                    className="flex-1 rounded-xl bg-sky-600 px-3 py-2.5 text-xs font-semibold text-white"
                  >
                    Start work
                  </button>
                )}
                {selected.status === 'in_progress' && (
                  <button
                    type="button"
                    onClick={() => handleStatusMove(selected, 'complete')}
                    className="flex-1 rounded-xl bg-emerald-600 px-3 py-2.5 text-xs font-semibold text-white"
                  >
                    Mark complete
                  </button>
                )}
                {selected.status !== 'complete' && selected.status !== 'cancelled' && (
                  <button
                    type="button"
                    onClick={() => {
                      setCancelId(selected.id);
                      setCancelReason('');
                      setSelectedId(null);
                    }}
                    className="rounded-xl border border-rose-200 px-3 py-2.5 text-xs font-semibold text-rose-700"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Send modal */}
      {sendOrder && (
        <div className="fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-2xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md max-h-[94dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white shadow-xl">
            <div className="px-4 py-3 border-b border-slate-100 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Record send</h3>
                <p className="text-[11px] text-slate-500 font-mono">
                  {sendOrder.orderNumber} · {sendOrder.clientName}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close send sales order"
                onClick={() => setSendId(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmSend} className="p-4 space-y-3" data-testid="sales-order-send-form">
              <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900">
                Apex does not email the client. Print or send the PDF in your own email, then record
                who sent it and when.
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="so-sent-by">
                  Sent by *
                </label>
                <input
                  id="so-sent-by"
                  type="text"
                  required
                  value={sendBy}
                  onChange={(event) => setSendBy(event.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="so-channel">
                  Channel
                </label>
                <select
                  id="so-channel"
                  value={sendChannel}
                  onChange={(event) => setSendChannel(event.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                >
                  <option>Email</option>
                  <option>Print</option>
                  <option>Client portal</option>
                  <option>Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="so-sent-to">
                  Sent to (name or email)
                </label>
                <input
                  id="so-sent-to"
                  type="text"
                  value={sendTo}
                  onChange={(event) => setSendTo(event.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="so-send-note">
                  Note (optional)
                </label>
                <textarea
                  id="so-send-note"
                  rows={2}
                  value={sendNote}
                  onChange={(event) => setSendNote(event.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex gap-2 pb-2">
                <button
                  type="button"
                  onClick={() => setSendId(null)}
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-semibold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-[2] rounded-xl bg-sky-600 px-3 py-2.5 text-xs font-semibold text-white"
                >
                  Save send record
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cancel modal */}
      {cancelOrder && (
        <div className="fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-2xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white shadow-xl">
            <div className="px-4 py-3 border-b border-slate-100 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Cancel sales order</h3>
                <p className="text-[11px] text-slate-500 font-mono">
                  {cancelOrder.orderNumber} · {cancelOrder.clientName}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close cancel sales order"
                onClick={() => setCancelId(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <p className="text-xs text-slate-600">
                The order stays in the list as Cancelled. This cannot be undone.
              </p>
              <textarea
                rows={2}
                aria-label="Cancel reason"
                placeholder="Reason (optional)"
                value={cancelReason}
                onChange={(event) => setCancelReason(event.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="flex gap-2 pb-2">
                <button
                  type="button"
                  onClick={() => setCancelId(null)}
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-semibold text-slate-600"
                >
                  Keep order
                </button>
                <button
                  type="button"
                  onClick={() => handleStatusMove(cancelOrder, 'cancelled', cancelReason)}
                  className="flex-1 rounded-xl bg-rose-600 px-3 py-2.5 text-xs font-semibold text-white"
                >
                  Cancel order
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
