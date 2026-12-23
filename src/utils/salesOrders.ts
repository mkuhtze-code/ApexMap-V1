import type { CompanySettings } from '../lib/companySettings';
import type {
  Project,
  ProjectSalesOrder,
  Quote,
  SalesOrderLine,
  SalesOrderPaymentLine,
  SalesOrderStatus
} from '../types/crm';
import { roundCostNZD } from './materialOrderCost';

export interface SalesOrderLineInput {
  id?: string;
  description: string;
  quantity: number;
  unit: string;
  rateNZD: number;
}

export interface SalesOrderPaymentInput {
  id?: string;
  label: string;
  amountNZD: number;
  dueDate?: string;
  notes?: string;
}

export interface SalesOrderDraftInput {
  orderNumber: string;
  quote?: Quote;
  project?: Project;
  clientName: string;
  clientEmail?: string;
  clientPhone?: string;
  siteAddress: string;
  orderDate: string;
  requiredDate?: string;
  notes?: string;
  gstPercent: number;
  lines: SalesOrderLineInput[];
  depositNZD?: number;
  depositDueDate?: string;
  paymentSchedule?: SalesOrderPaymentInput[];
  nowIso?: string;
  priceBookRevision?: ProjectSalesOrder['priceBookRevision'];
}

export interface SalesOrderSendInput {
  sentBy: string;
  sentTo?: string;
  sentChannel: string;
  sendNote?: string;
  sentAt?: string;
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function positiveNumber(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function newId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function resolveSalesOrderGstPercent(settings?: Partial<CompanySettings> | null): number {
  if (!settings) return 15;
  if (settings.toolSettings?.quoting?.gstEnabled === false) return 0;
  const rate = Number(settings.commercial?.gstPercent);
  return Number.isFinite(rate) ? Math.min(50, Math.max(0, rate)) : 15;
}

export function salesOrderLineTotal(
  line: Pick<SalesOrderLine, 'quantity' | 'rateNZD'>
): number {
  return roundCostNZD(positiveNumber(line.quantity) * positiveNumber(line.rateNZD));
}

export function cleanSalesOrderLines(lines: SalesOrderLineInput[] | SalesOrderLine[]): SalesOrderLine[] {
  return (lines || [])
    .map((line) => {
      const quantity = positiveNumber(line.quantity);
      const rateNZD = roundCostNZD(positiveNumber(line.rateNZD));
      return {
        id: cleanText(line.id) || newId('soline'),
        description: cleanText(line.description),
        quantity,
        unit: cleanText(line.unit) || 'ea',
        rateNZD,
        totalNZD: roundCostNZD(quantity * rateNZD)
      };
    })
    .filter((line) => line.description && line.quantity > 0);
}

export function cleanSalesOrderPayments(
  payments: SalesOrderPaymentInput[] | SalesOrderPaymentLine[]
): SalesOrderPaymentLine[] {
  return (payments || [])
    .map((payment) => ({
      id: cleanText(payment.id) || newId('sopay'),
      label: cleanText(payment.label),
      amountNZD: roundCostNZD(positiveNumber(payment.amountNZD)),
      ...(cleanText(payment.dueDate) ? { dueDate: cleanText(payment.dueDate) } : {}),
      ...(cleanText(payment.notes) ? { notes: cleanText(payment.notes) } : {})
    }))
    .filter((payment) => payment.label && payment.amountNZD > 0);
}

export function salesOrderTotals(
  order: Pick<ProjectSalesOrder, 'lines' | 'gstPercent' | 'depositNZD' | 'paymentSchedule'>,
  fallbackGstPercent = 15
): {
  subtotalNZD: number;
  gstPercent: number;
  gstNZD: number;
  totalNZD: number;
  depositNZD: number;
  balanceAfterDepositNZD: number;
  scheduleTotalNZD: number;
} {
  const subtotalNZD = roundCostNZD(
    (order.lines || []).reduce((sum, line) => sum + salesOrderLineTotal(line), 0)
  );
  const rawRate = Number(order.gstPercent);
  const gstPercent = Number.isFinite(rawRate) ? Math.max(0, rawRate) : fallbackGstPercent;
  const gstNZD = roundCostNZD((subtotalNZD * gstPercent) / 100);
  const totalNZD = roundCostNZD(subtotalNZD + gstNZD);
  const depositRaw = Number(order.depositNZD);
  const depositNZD = Math.min(totalNZD, roundCostNZD(Number.isFinite(depositRaw) ? Math.max(0, depositRaw) : 0));
  const scheduleTotalNZD = roundCostNZD(
    (order.paymentSchedule || []).reduce((sum, payment) => sum + positiveNumber(payment.amountNZD), 0)
  );
  return {
    subtotalNZD,
    gstPercent,
    gstNZD,
    totalNZD,
    depositNZD,
    balanceAfterDepositNZD: roundCostNZD(Math.max(0, totalNZD - depositNZD)),
    scheduleTotalNZD
  };
}

/** Default sales order lines from the accepted quote's saved sell lines (read only). */
export function buildSalesOrderLinesFromQuote(quote: Quote): SalesOrderLine[] {
  const rows = quote.quoteRows?.length ? quote.quoteRows : quote.spreadsheetRows || [];
  if (rows.length > 0) {
    const lines = cleanSalesOrderLines(
      rows
        .filter((row) => !row.isOptionalUpgrade && positiveNumber(row.quantity) > 0)
        .map((row) => ({
          description: row.description || row.itemCode || 'Quote line',
          quantity: row.quantity,
          unit: row.unit || 'ea',
          rateNZD: positiveNumber(row.unitSellNZD) || positiveNumber(row.totalNZD) / positiveNumber(row.quantity)
        }))
        .filter((line) => line.rateNZD > 0)
    );
    if (lines.length > 0) return lines;
  }
  const fallbackTotal = roundCostNZD(Number(quote.subtotalNZD) || 0);
  if (fallbackTotal > 0) {
    return cleanSalesOrderLines([
      {
        description: `Accepted quote ${quote.quoteNumber} scope`,
        quantity: 1,
        unit: 'job',
        rateNZD: fallbackTotal
      }
    ]);
  }
  return [];
}

/** Build a payment schedule from quote milestones or the saved company default. */
export function buildSalesOrderPayments(input: {
  quote?: Quote;
  settings?: Partial<CompanySettings> | null;
  totalIncGstNZD: number;
}): { depositNZD: number; paymentSchedule: SalesOrderPaymentInput[] } {
  const milestones =
    input.quote?.proposalPaymentMilestones?.length
      ? input.quote.proposalPaymentMilestones
      : input.settings?.proposal?.paymentMilestones || [];
  const total = positiveNumber(input.totalIncGstNZD);
  const schedule: SalesOrderPaymentInput[] = [];
  let deposit = 0;
  for (const milestone of milestones) {
    const percent = positiveNumber(milestone.percentage);
    if (percent <= 0) continue;
    const amount = roundCostNZD((total * percent) / 100);
    if (amount <= 0) continue;
    const label = cleanText(milestone.stage) || cleanText(milestone.description) || 'Payment';
    schedule.push({
      label,
      amountNZD: amount,
      ...(cleanText(milestone.description) ? { notes: cleanText(milestone.description) } : {})
    });
    if (deposit === 0 && /deposit/i.test(label)) deposit = amount;
  }
  return { depositNZD: deposit, paymentSchedule: schedule };
}

export function createSalesOrderDraft(input: SalesOrderDraftInput): ProjectSalesOrder {
  const now = input.nowIso || new Date().toISOString();
  const lines = cleanSalesOrderLines(input.lines);
  const paymentSchedule = cleanSalesOrderPayments(input.paymentSchedule || []);
  const draftBase: ProjectSalesOrder = {
    id: newId('so'),
    orderNumber: cleanText(input.orderNumber),
    ...(input.quote ? { quoteId: input.quote.id, quoteNumber: input.quote.quoteNumber } : {}),
    ...(input.priceBookRevision ? { priceBookRevision: input.priceBookRevision } : {}),
    ...(input.project?.id ? { projectId: input.project.id } : {}),
    clientName: cleanText(input.clientName),
    ...(cleanText(input.clientEmail) ? { clientEmail: cleanText(input.clientEmail) } : {}),
    ...(cleanText(input.clientPhone) ? { clientPhone: cleanText(input.clientPhone) } : {}),
    siteAddress: cleanText(input.siteAddress),
    orderDate: cleanText(input.orderDate) || now.slice(0, 10),
    ...(cleanText(input.requiredDate) ? { requiredDate: cleanText(input.requiredDate) } : {}),
    ...(cleanText(input.notes) ? { notes: cleanText(input.notes) } : {}),
    lines,
    gstPercent: Math.max(0, Number(input.gstPercent) || 0),
    subtotalNZD: 0,
    gstNZD: 0,
    totalNZD: 0,
    depositNZD: 0,
    ...(cleanText(input.depositDueDate) ? { depositDueDate: cleanText(input.depositDueDate) } : {}),
    paymentSchedule,
    status: 'draft',
    createdAt: now,
    updatedAt: now
  };
  const totals = salesOrderTotals(
    { ...draftBase, depositNZD: input.depositNZD || 0 },
    draftBase.gstPercent
  );
  return {
    ...draftBase,
    subtotalNZD: totals.subtotalNZD,
    gstNZD: totals.gstNZD,
    totalNZD: totals.totalNZD,
    depositNZD: totals.depositNZD
  };
}

/** Recalculate a sales order after its lines, deposit or schedule change. */
export function recalculateSalesOrder(
  order: ProjectSalesOrder,
  fallbackGstPercent = 15
): ProjectSalesOrder {
  const lines = cleanSalesOrderLines(order.lines || []);
  const paymentSchedule = cleanSalesOrderPayments(order.paymentSchedule || []);
  const totals = salesOrderTotals(
    { ...order, lines, paymentSchedule },
    fallbackGstPercent
  );
  return {
    ...order,
    lines,
    paymentSchedule,
    subtotalNZD: totals.subtotalNZD,
    gstNZD: totals.gstNZD,
    totalNZD: totals.totalNZD,
    depositNZD: totals.depositNZD,
    updatedAt: new Date().toISOString()
  };
}

export function sendSalesOrder(
  order: ProjectSalesOrder,
  input: SalesOrderSendInput
): ProjectSalesOrder {
  if (order.status !== 'draft') {
    throw new Error('Only a draft sales order can be sent.');
  }
  const now = input.sentAt || new Date().toISOString();
  return {
    ...order,
    status: 'sent',
    sentAt: now,
    sentBy: cleanText(input.sentBy) || 'Staff',
    ...(cleanText(input.sentTo) ? { sentTo: cleanText(input.sentTo) } : {}),
    sentChannel: cleanText(input.sentChannel) || 'Email',
    ...(cleanText(input.sendNote) ? { sendNote: cleanText(input.sendNote) } : {}),
    updatedAt: now
  };
}

const STATUS_ORDER: SalesOrderStatus[] = [
  'draft',
  'sent',
  'accepted',
  'in_progress',
  'complete'
];

export function moveSalesOrderStatus(
  order: ProjectSalesOrder,
  nextStatus: SalesOrderStatus,
  details?: { cancelReason?: string; nowIso?: string }
): ProjectSalesOrder {
  const now = details?.nowIso || new Date().toISOString();
  if (nextStatus === 'cancelled') {
    if (order.status === 'complete' || order.status === 'cancelled') {
      throw new Error('A complete or cancelled sales order cannot be cancelled.');
    }
    return {
      ...order,
      status: 'cancelled',
      cancelledAt: now,
      ...(cleanText(details?.cancelReason) ? { cancelReason: cleanText(details?.cancelReason) } : {}),
      updatedAt: now
    };
  }
  if (order.status === 'cancelled' || order.status === 'complete') {
    throw new Error('A complete or cancelled sales order cannot change status.');
  }
  if (order.status === nextStatus) return order;
  const currentIndex = STATUS_ORDER.indexOf(order.status);
  const nextIndex = STATUS_ORDER.indexOf(nextStatus);
  if (nextIndex <= currentIndex) {
    throw new Error('Sales order status can only move forward.');
  }
  if (nextStatus === 'accepted' && order.status !== 'sent') {
    throw new Error('Send the sales order before it is accepted.');
  }
  if (nextStatus === 'in_progress' && order.status !== 'accepted') {
    throw new Error('Mark the sales order accepted before work starts.');
  }
  if (nextStatus === 'complete' && order.status !== 'in_progress') {
    throw new Error('Start the sales order before marking it complete.');
  }
  return {
    ...order,
    status: nextStatus,
    ...(nextStatus === 'accepted' ? { acceptedAt: now } : {}),
    ...(nextStatus === 'in_progress' ? { startedAt: now } : {}),
    ...(nextStatus === 'complete' ? { completedAt: now } : {}),
    updatedAt: now
  };
}

export function salesOrderDisplayStatus(status: SalesOrderStatus): string {
  switch (status) {
    case 'sent':
      return 'Sent';
    case 'accepted':
      return 'Accepted';
    case 'in_progress':
      return 'In progress';
    case 'complete':
      return 'Complete';
    case 'cancelled':
      return 'Cancelled';
    default:
      return 'Draft';
  }
}

/** All sales orders across jobs, newest order date first, with client name visible. */
export function listAllSalesOrders(
  projects: Project[]
): Array<{ project: Project; order: ProjectSalesOrder }> {
  const rows: Array<{ project: Project; order: ProjectSalesOrder }> = [];
  for (const project of projects || []) {
    for (const order of project.salesOrders || []) {
      rows.push({ project, order });
    }
  }
  return rows.sort((a, b) =>
    String(b.order.orderDate || '').localeCompare(String(a.order.orderDate || ''))
  );
}
