import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import type { Project, Quote } from '../../types/crm';
import { getDefaults } from '../../lib/companySettings';
import { resolveBusinessDocumentBrand } from '../../lib/businessDetails';
import {
  buildSalesOrderLinesFromQuote,
  buildSalesOrderPayments,
  createSalesOrderDraft,
  listAllSalesOrders,
  moveSalesOrderStatus,
  recalculateSalesOrder,
  resolveSalesOrderGstPercent,
  salesOrderTotals,
  sendSalesOrder
} from '../salesOrders';
import { generateSalesOrderPdf } from '../salesOrderPdf';

const quote = {
  id: 'quote-so-1',
  quoteNumber: 'QT-1000',
  status: 'accepted',
  clientName: 'Aroha Brown',
  clientEmail: 'aroha@example.com',
  clientPhone: '021 555 0100',
  siteAddress: '12 Harbour Road, Auckland',
  subtotalNZD: 6000,
  gstNZD: 900,
  totalNZD: 6900,
  quoteRows: [
    { id: 'r1', description: 'Architectural standing seam roofing', quantity: 100, unit: 'm2', unitSellNZD: 50, totalNZD: 5000 },
    { id: 'r2', description: 'Parapet flashing', quantity: 10, unit: 'lm', unitSellNZD: 100, totalNZD: 1000 }
  ],
  proposalPaymentMilestones: [
    { stage: 'Deposit', percentage: 10, description: 'On acceptance' },
    { stage: 'Progress', percentage: 40, description: 'On roof installed' },
    { stage: 'Completion', percentage: 50, description: 'On handover' }
  ]
} as unknown as Quote;

const project = {
  id: 'proj-so-1',
  projectNumber: 'ARCH-1000',
  title: 'Harbour re-roof',
  clientName: 'Aroha Brown',
  clientEmail: 'aroha@example.com',
  siteAddress: '12 Harbour Road, Auckland'
} as Project;

// 1. Lines come from the accepted quote's saved sell lines, without changing quote pricing.
const lines = buildSalesOrderLinesFromQuote(quote);
assert.equal(lines.length, 2);
assert.equal(lines[0].description, 'Architectural standing seam roofing');
assert.equal(lines[0].totalNZD, 5000);
assert.equal(lines[1].totalNZD, 1000);

// 2. Deposit and payment schedule default from quote milestones against the inc-GST total.
const payments = buildSalesOrderPayments({
  quote,
  settings: getDefaults(),
  totalIncGstNZD: 6900
});
assert.equal(payments.depositNZD, 690);
assert.equal(payments.paymentSchedule.length, 3);
assert.deepEqual(payments.paymentSchedule.map((p) => p.amountNZD), [690, 2760, 3450]);

// 3. Creating a draft records its own parameters, totals, GST, deposit and schedule.
const draft = createSalesOrderDraft({
  orderNumber: 'SO-1000',
  quote,
  project,
  clientName: 'Aroha Brown',
  clientEmail: 'aroha@example.com',
  clientPhone: '021 555 0100',
  siteAddress: '12 Harbour Road, Auckland',
  orderDate: '2026-12-15',
  requiredDate: '2027-01-20',
  notes: 'Deliver roof sheets to site.',
  gstPercent: 15,
  lines,
  depositNZD: payments.depositNZD,
  depositDueDate: '2026-12-20',
  paymentSchedule: payments.paymentSchedule,
  nowIso: '2026-12-15T09:00:00.000Z'
});
assert.equal(draft.status, 'draft');
assert.equal(draft.orderNumber, 'SO-1000');
assert.equal(draft.quoteNumber, 'QT-1000');
assert.equal(draft.subtotalNZD, 6000);
assert.equal(draft.gstNZD, 900);
assert.equal(draft.totalNZD, 6900);
assert.equal(draft.depositNZD, 690);
assert.equal(draft.paymentSchedule.length, 3);
assert.equal(draft.clientName, 'Aroha Brown');
assert.equal(draft.siteAddress, '12 Harbour Road, Auckland');
assert.equal(draft.requiredDate, '2027-01-20');

const draftTotals = salesOrderTotals(draft);
assert.equal(draftTotals.balanceAfterDepositNZD, 6210);
assert.equal(draftTotals.scheduleTotalNZD, 6900);

// 4. Status rules: send records who and when, then status moves forward in order.
assert.throws(() => moveSalesOrderStatus(draft, 'accepted'), /Send the sales order/);
const sent = sendSalesOrder(draft, {
  sentBy: 'Marcus Kuhtze',
  sentChannel: 'Email',
  sentTo: 'aroha@example.com',
  sentAt: '2026-12-15T10:00:00.000Z'
});
assert.equal(sent.status, 'sent');
assert.equal(sent.sentBy, 'Marcus Kuhtze');
assert.equal(sent.sentChannel, 'Email');
assert.equal(sent.sentTo, 'aroha@example.com');
assert.equal(sent.sentAt, '2026-12-15T10:00:00.000Z');
assert.throws(() => sendSalesOrder(sent, { sentBy: 'X', sentChannel: 'Email' }), /Only a draft/);
const accepted = moveSalesOrderStatus(sent, 'accepted', { nowIso: '2026-12-16T10:00:00.000Z' });
assert.equal(accepted.status, 'accepted');
assert.equal(accepted.acceptedAt, '2026-12-16T10:00:00.000Z');
assert.throws(() => moveSalesOrderStatus(accepted, 'complete'), /Start the sales order/);
const inProgress = moveSalesOrderStatus(accepted, 'in_progress', { nowIso: '2026-12-17T10:00:00.000Z' });
assert.equal(inProgress.status, 'in_progress');
assert.equal(inProgress.startedAt, '2026-12-17T10:00:00.000Z');
const complete = moveSalesOrderStatus(inProgress, 'complete', { nowIso: '2027-01-25T10:00:00.000Z' });
assert.equal(complete.status, 'complete');
assert.equal(complete.completedAt, '2027-01-25T10:00:00.000Z');
assert.throws(() => moveSalesOrderStatus(complete, 'cancelled'), /cannot be cancelled/);

// Cancel works before completion and keeps the record.
const cancelled = moveSalesOrderStatus(sent, 'cancelled', {
  cancelReason: 'Client postponed.',
  nowIso: '2026-12-16T09:00:00.000Z'
});
assert.equal(cancelled.status, 'cancelled');
assert.equal(cancelled.cancelReason, 'Client postponed.');
assert.ok(cancelled.cancelledAt);

// 5. Editing a draft recalculates totals, GST and deposit cap.
const edited = recalculateSalesOrder(
  { ...draft, lines: [{ ...draft.lines[0], rateNZD: 55 }, draft.lines[1]], depositNZD: 99999 },
  15
);
assert.equal(edited.subtotalNZD, 6500);
assert.equal(edited.gstNZD, 975);
assert.equal(edited.totalNZD, 7475);
assert.equal(edited.depositNZD, 7475, 'Deposit cannot exceed the order total');

// 6. GST off gives 0% from settings.
const gstOff = resolveSalesOrderGstPercent({
  toolSettings: { quoting: { gstEnabled: false } },
  commercial: { gstPercent: 15 }
} as unknown as Parameters<typeof resolveSalesOrderGstPercent>[0]);
assert.equal(gstOff, 0);
const noGst = recalculateSalesOrder({ ...draft, gstPercent: gstOff }, gstOff);
assert.equal(noGst.gstNZD, 0);
assert.equal(noGst.totalNZD, 6000);

// 7. The sales orders list shows the client with every order.
const rows = listAllSalesOrders([
  { ...project, salesOrders: [draft] },
  { ...project, id: 'proj-2', salesOrders: [complete] }
]);
assert.equal(rows.length, 2);
assert.ok(rows.every((row) => row.order.clientName === 'Aroha Brown'));
assert.deepEqual(rows.map((row) => row.order.orderNumber).sort(), ['SO-1000', 'SO-1000']);

// 8. The Archtech PDF builds from saved business details.
async function checkPdf() {
  const brand = resolveBusinessDocumentBrand(getDefaults());
  const bytes = await generateSalesOrderPdf({ order: sent, project, brand });
  assert.ok(bytes.length > 1000, 'PDF should have content');
  assert.equal(Buffer.from(bytes.slice(0, 5)).toString('utf8'), '%PDF-');
  const loaded = await PDFDocument.load(bytes);
  assert.ok(loaded.getPageCount() >= 1);
  console.log('salesOrders tests passed');
}
checkPdf().catch((error) => {
  console.error(error);
  process.exit(1);
});
