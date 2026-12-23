import type {
  OnsiteMaterialOrder,
  Project,
  PurchaseOrderReceipt,
  PurchaseOrderReceiptLine
} from '../types/crm';
import type { CompanySettings } from '../lib/companySettings';
import { buildOrderSourceFromProject } from './orderWriter';
import { roundCostNZD, receiptInvoiceCostNZD } from './materialOrderCost';

export interface DraftLineInput {
  id?: string;
  itemDescription: string;
  category?: string;
  quantity: number;
  unit: string;
  rateNZD?: number;
}

export interface CreatePurchaseOrderInput {
  project: Project;
  supplier: string;
  orderDate: string;
  requiredByDate?: string;
  notes?: string;
  deliveryDestination: 'site' | 'yard';
  deliveryAddress?: string;
  lines: DraftLineInput[];
  orderedBy: string;
  gstPercent?: number;
  nowIso?: string;
  priceBookRevision?: OnsiteMaterialOrder['priceBookRevision'];
}

export interface PurchaseOrderReceiptInput {
  id?: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  receivedAt?: string;
  lines: Array<{
    itemId: string;
    quantity: number;
    invoiceUnitCostNZD?: number;
  }>;
}

export interface PurchaseOrderSendInput {
  channel: string;
  sentTo: string;
  sentBy: string;
  note?: string;
  sentAt?: string;
}

function stampRandom(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function posNumber(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

/** GST rate for a new PO from the current GST setting. Off means 0%. */
export function resolvePoGstPercent(settings?: Partial<CompanySettings> | null): number {
  if (!settings) return 15;
  if (settings.toolSettings?.quoting?.gstEnabled === false) return 0;
  const rate = Number(settings.commercial?.gstPercent);
  return Number.isFinite(rate) ? Math.min(50, Math.max(0, rate)) : 15;
}

export function purchaseOrderLineTotal(
  line: Pick<OnsiteMaterialOrder['items'][number], 'quantity' | 'rateNZD'>
): number {
  return roundCostNZD(posNumber(line.quantity) * posNumber(line.rateNZD));
}

export function purchaseOrderTotals(
  order: Pick<OnsiteMaterialOrder, 'items' | 'gstPercent'>,
  fallbackGstPercent = 15
): { subtotalExGst: number; gstPercent: number; gst: number; totalIncGst: number } {
  const subtotalExGst = roundCostNZD(
    (order.items || []).reduce((sum, line) => sum + purchaseOrderLineTotal(line), 0)
  );
  const rawRate = Number(order.gstPercent);
  const gstPercent = Number.isFinite(rawRate) ? rawRate : fallbackGstPercent;
  const gst = roundCostNZD((subtotalExGst * Math.max(0, gstPercent)) / 100);
  return {
    subtotalExGst,
    gstPercent,
    gst,
    totalIncGst: roundCostNZD(subtotalExGst + gst)
  };
}

/** Read the current take-off counts as PO lines. It never changes the take-off. */
export function buildPurchaseOrderLinesFromTakeoff(project: Project): DraftLineInput[] {
  const source = buildOrderSourceFromProject(project);
  if (!source) return [];
  const stamp = Date.now();
  return source.lines.map((line, index) => ({
    id: `po-line-${stamp}-${index + 1}`,
    itemDescription: line.description,
    category: line.category,
    quantity: line.quantity,
    unit: line.unit,
    rateNZD: 0
  }));
}

export function createPurchaseOrderDraft(input: CreatePurchaseOrderInput): OnsiteMaterialOrder {
  const nowIso = input.nowIso || new Date().toISOString();
  const source = buildOrderSourceFromProject(input.project);
  const items = (input.lines || [])
    .map((line, index) => {
      const quantity = posNumber(line.quantity);
      const rate = posNumber(line.rateNZD);
      return {
        id: line.id || `po-line-${Date.now()}-${index + 1}`,
        itemDescription: cleanText(line.itemDescription),
        category: cleanText(line.category) || 'Materials',
        quantity,
        unit: cleanText(line.unit) || 'ea',
        rateNZD: rate,
        lineTotalNZD: roundCostNZD(quantity * rate)
      };
    })
    .filter((line) => line.itemDescription);
  const manual = !source || items.length !== source.lines.length;
  const gstPercent =
    typeof input.gstPercent === 'number' && Number.isFinite(input.gstPercent)
      ? Math.min(50, Math.max(0, input.gstPercent))
      : 15;
  const deliveryDestination = input.deliveryDestination === 'yard' ? 'yard' : 'site';
  return {
    id: stampRandom('po'),
    orderNumber: '',
    ...(input.priceBookRevision ? { priceBookRevision: input.priceBookRevision } : {}),
    projectId: input.project.id,
    projectNumber: input.project.projectNumber,
    orderedBy: cleanText(input.orderedBy) || 'Archtech team',
    supplier: cleanText(input.supplier),
    orderDate: input.orderDate || nowIso.slice(0, 10),
    requiredByDate: cleanText(input.requiredByDate) || undefined,
    notes: cleanText(input.notes) || undefined,
    urgency: 'Standard Delivery',
    items,
    deliverySiteAddress:
      cleanText(input.deliveryAddress) ||
      (deliveryDestination === 'yard'
        ? 'Archtech yard'
        : input.project.siteAddress || ''),
    deliveryDestination,
    deliveryAddress:
      cleanText(input.deliveryAddress) ||
      (deliveryDestination === 'yard'
        ? 'Archtech yard'
        : input.project.siteAddress || ''),
    gstPercent,
    status: 'Draft',
    sourceKind: manual ? 'manual' : 'model',
    sourceFingerprint: source?.fingerprint,
    sourceRevision: source?.revision,
    sourceCapturedAt: source?.capturedAt || nowIso,
    sourceLines: items.map((item) => ({
      key: `po|${item.id}`,
      category: item.category,
      description: item.itemDescription,
      quantity: item.quantity,
      unit: item.unit
    }))
  };
}

export function purchaseOrderReceivedQuantities(
  order: Pick<OnsiteMaterialOrder, 'receipts'>
): Record<string, number> {
  const received: Record<string, number> = {};
  for (const receipt of order.receipts || []) {
    for (const line of receipt.lines || []) {
      const quantity = posNumber(line.quantity);
      received[line.itemId] = (received[line.itemId] || 0) + quantity;
    }
  }
  return received;
}

export function purchaseOrderAllReceived(order: OnsiteMaterialOrder): boolean {
  if (!order.items.length) return false;
  const received = purchaseOrderReceivedQuantities(order);
  return order.items.every(
    (item) => posNumber(item.quantity) > 0 && (received[item.id] || 0) >= posNumber(item.quantity) - 0.0001
  );
}

/** True when a received PO or receipt is missing any supplier invoice cost. */
export function purchaseOrderCostPending(order: OnsiteMaterialOrder): boolean {
  if ((order.receipts || []).some((receipt) => receipt.costPending)) return true;
  if (order.status === 'Received' && orderInvoiceCostForOrder(order) <= 0) return true;
  return false;
}

/** Cost of all receipts, or legacy item costs when no receipts exist. */
export function orderInvoiceCostForOrder(order: OnsiteMaterialOrder): number {
  if (Array.isArray(order.receipts)) {
    return roundCostNZD(
      order.receipts.reduce((sum, receipt) => sum + receiptInvoiceCostNZD(receipt), 0)
    );
  }
  return roundCostNZD(
    order.items.reduce((sum, line) => {
      const unit = posNumber(line.invoiceUnitCostNZD);
      const quantity = posNumber(line.quantity);
      return sum + (unit > 0 ? roundCostNZD(unit * quantity) : 0);
    }, 0)
  );
}

export function purchaseOrderTotalReceivedQuantity(order: OnsiteMaterialOrder): number {
  return roundCostNZD(
    Object.values(purchaseOrderReceivedQuantities(order)).reduce((sum, qty) => sum + qty, 0)
  );
}

/**
 * Add a receipt for what actually arrived. Each receipt has one id, so a
 * repeated save with the same id replaces it instead of double-counting cost.
 */
export function applyPurchaseOrderReceipt(
  order: OnsiteMaterialOrder,
  input: PurchaseOrderReceiptInput,
  receivedBy: string
): OnsiteMaterialOrder {
  if (order.status === 'Cancelled') {
    throw new Error('A cancelled purchase order cannot take a receipt.');
  }
  const itemById = new Map(order.items.map((item) => [item.id, item]));
  const lines: PurchaseOrderReceiptLine[] = [];
  for (const line of input.lines || []) {
    const item = itemById.get(line.itemId);
    if (!item) continue;
    const quantity = posNumber(line.quantity);
    if (quantity <= 0) continue;
    const unitCost = posNumber(line.invoiceUnitCostNZD);
    lines.push({
      itemId: item.id,
      itemDescription: item.itemDescription,
      unit: item.unit,
      quantity: roundCostNZD(quantity),
      invoiceUnitCostNZD: unitCost > 0 ? roundCostNZD(unitCost) : undefined
    });
  }
  if (lines.length === 0) {
    throw new Error('Enter how many items arrived. A receipt needs at least one received line.');
  }
  const gstPercentRaw = Number(order.gstPercent);
  const gstPercent = Number.isFinite(gstPercentRaw) ? Math.max(0, gstPercentRaw) : 15;
  const subtotalExGst = roundCostNZD(
    lines.reduce(
      (sum, line) =>
        sum +
        (line.invoiceUnitCostNZD && line.invoiceUnitCostNZD > 0
          ? roundCostNZD(line.invoiceUnitCostNZD * line.quantity)
          : 0),
      0
    )
  );
  const gst = roundCostNZD((subtotalExGst * gstPercent) / 100);
  const costPending = lines.some(
    (line) => !line.invoiceUnitCostNZD || line.invoiceUnitCostNZD <= 0
  );
  const receipt: PurchaseOrderReceipt = {
    id: cleanText(input.id) || stampRandom('rcpt'),
    receivedAt: input.receivedAt || new Date().toISOString(),
    receivedBy: cleanText(receivedBy) || 'Archtech team',
    invoiceNumber: cleanText(input.invoiceNumber) || undefined,
    invoiceDate: cleanText(input.invoiceDate) || undefined,
    lines,
    subtotalExGst,
    gst,
    totalIncGst: roundCostNZD(subtotalExGst + gst),
    costPending
  };
  const existingReceipts = order.receipts || [];
  const hasSameId = existingReceipts.some((entry) => entry.id === receipt.id);
  const receipts = hasSameId
    ? existingReceipts.map((entry) => (entry.id === receipt.id ? receipt : entry))
    : [...existingReceipts, receipt];

  const received = purchaseOrderReceivedQuantities({ receipts });
  const allReceived = order.items.every(
    (item) =>
      posNumber(item.quantity) > 0 &&
      (received[item.id] || 0) >= posNumber(item.quantity) - 0.0001
  );
  const anyReceived = Object.values(received).some((quantity) => quantity > 0);
  const status: OnsiteMaterialOrder['status'] = allReceived
    ? 'Received'
    : anyReceived
      ? 'Part received'
      : order.status;
  const totalCost = roundCostNZD(
    receipts.reduce((sum, entry) => sum + receiptInvoiceCostNZD(entry), 0)
  );
  return {
    ...order,
    receipts,
    status,
    invoiceNumber: receipt.invoiceNumber || order.invoiceNumber,
    invoiceDate: receipt.invoiceDate || order.invoiceDate,
    invoiceCostNZD: totalCost > 0 ? totalCost : undefined,
    receivedAt: receipt.receivedAt,
    receivedBy: receipt.receivedBy,
    items: order.items.map((item) => {
      const latest = [...lines].reverse().find((line) => line.itemId === item.id);
      return latest?.invoiceUnitCostNZD && latest.invoiceUnitCostNZD > 0
        ? { ...item, invoiceUnitCostNZD: latest.invoiceUnitCostNZD }
        : item;
    })
  };
}

/** Record who sent the PO, when, through what channel, and to whom. */
export function recordPurchaseOrderSend(
  order: OnsiteMaterialOrder,
  input: PurchaseOrderSendInput
): OnsiteMaterialOrder {
  if (order.status === 'Cancelled') {
    throw new Error('A cancelled purchase order cannot be sent.');
  }
  if (order.status === 'Received' || order.status === 'Part received') {
    throw new Error('This purchase order already has a receipt. Record a new PO for more goods.');
  }
  const channel = cleanText(input.channel);
  const sentTo = cleanText(input.sentTo);
  const sentBy = cleanText(input.sentBy);
  if (!channel) throw new Error('Choose how the PO was sent.');
  if (!sentTo) throw new Error('Add who the PO was sent to.');
  if (!sentBy) throw new Error('Add who sent the PO.');
  return {
    ...order,
    status: 'Sent',
    sentAt: input.sentAt || new Date().toISOString(),
    sentBy,
    sentChannel: channel,
    sentTo,
    sentNote: cleanText(input.note) || undefined
  };
}

export function cancelPurchaseOrder(
  order: OnsiteMaterialOrder,
  input: { cancelledBy: string; reason?: string; at?: string }
): OnsiteMaterialOrder {
  if (order.status === 'Received') {
    throw new Error('A fully received purchase order cannot be cancelled.');
  }
  return {
    ...order,
    status: 'Cancelled',
    cancelledAt: input.at || new Date().toISOString(),
    cancelledBy: cleanText(input.cancelledBy) || 'Archtech team',
    cancelReason: cleanText(input.reason) || undefined
  };
}

export function purchaseOrderCanEdit(order: OnsiteMaterialOrder): boolean {
  return order.status === 'Draft' || order.status === 'Ready to send' || order.status === 'Sent to The Roofing Store';
}

export function purchaseOrderStatusTone(status: OnsiteMaterialOrder['status']): string {
  switch (status) {
    case 'Received':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'Part received':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'Sent':
      return 'bg-sky-50 text-sky-700 border-sky-200';
    case 'Ready to send':
    case 'Sent to The Roofing Store':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    case 'Cancelled':
      return 'bg-slate-100 text-slate-600 border-slate-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}
