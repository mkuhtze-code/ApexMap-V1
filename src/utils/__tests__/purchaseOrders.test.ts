import assert from 'node:assert/strict';
import { INITIAL_PROJECTS } from '../../data/initialData';
import { normalizeCompanySettings } from '../../lib/companySettings';
import { resolveBusinessDocumentBrand } from '../../lib/businessDetails';
import {
  applyPurchaseOrderReceipt,
  buildPurchaseOrderLinesFromTakeoff,
  cancelPurchaseOrder,
  createPurchaseOrderDraft,
  orderInvoiceCostForOrder,
  purchaseOrderCanEdit,
  purchaseOrderCostPending,
  purchaseOrderTotals,
  recordPurchaseOrderSend,
  resolvePoGstPercent
} from '../purchaseOrders';
import {
  jobMaterialCostNZD,
  orderInvoiceCostNZD
} from '../materialOrderCost';
import { generatePurchaseOrderPdf } from '../purchaseOrderPdf';
import { buildOrderSourceFromProject } from '../orderWriter';

async function main() {
  const demo = INITIAL_PROJECTS.find((p) => p.projectNumber === 'DEMO-WALL-001')!;
  const sourceBefore = buildOrderSourceFromProject(demo);
  assert.ok(sourceBefore, 'demo take-off exists');

  // 1. PO lines read current take-off counts and do not change the project or take-off.
  const projectSnapshot = JSON.stringify(demo);
  const takeoffLines = buildPurchaseOrderLinesFromTakeoff(demo);
  assert.ok(takeoffLines.length > 0, 'take-off lines are available for the PO');
  assert.equal(takeoffLines.length, sourceBefore.lines.length);
  assert.equal(JSON.stringify(demo), projectSnapshot, 'reading counts must not change the project');
  const sourceAfter = buildOrderSourceFromProject(demo);
  assert.equal(sourceAfter?.fingerprint, sourceBefore.fingerprint, 'take-off fingerprint is unchanged');

  // 2. GST comes from the GST setting; off means 0%.
  const gstOn = normalizeCompanySettings({ commercial: { gstPercent: 15 }, toolSettings: { quoting: { gstEnabled: true } } });
  const gstOff = normalizeCompanySettings({ commercial: { gstPercent: 15 }, toolSettings: { quoting: { gstEnabled: false } } });
  assert.equal(resolvePoGstPercent(gstOn), 15);
  assert.equal(resolvePoGstPercent(gstOff), 0);

  // 3. Draft PO fields: supplier, dates, notes, delivery, lines with qty/unit/rate/total.
  const draft = createPurchaseOrderDraft({
    project: demo,
    supplier: 'The Roofing Store (Albany)',
    orderDate: '2026-12-15',
    requiredByDate: '2026-12-18',
    notes: 'Crane on site at 7am.',
    deliveryDestination: 'site',
    deliveryAddress: demo.siteAddress,
    lines: [
      { id: 'l1', itemDescription: 'Long-run sheets', category: 'Long-Run Sheets', quantity: 10, unit: 'sheets', rateNZD: 100 },
      { id: 'l2', itemDescription: 'Barge flashings', category: 'Flashings', quantity: 2, unit: 'sticks', rateNZD: 50 }
    ],
    orderedBy: 'Tester',
    gstPercent: 15,
    nowIso: '2026-12-15T00:00:00.000Z'
  });
  assert.equal(draft.status, 'Draft');
  assert.equal(draft.orderNumber, '', 'number is issued by the server when saved');
  assert.equal(draft.supplier, 'The Roofing Store (Albany)');
  assert.equal(draft.orderDate, '2026-12-15');
  assert.equal(draft.requiredByDate, '2026-12-18');
  assert.equal(draft.notes, 'Crane on site at 7am.');
  assert.equal(draft.deliveryDestination, 'site');
  assert.equal(draft.items[0].rateNZD, 100);
  assert.equal(draft.items[0].lineTotalNZD, 1000);
  assert.equal(draft.items[1].lineTotalNZD, 100);
  assert.deepEqual(purchaseOrderTotals(draft), {
    subtotalExGst: 1100,
    gstPercent: 15,
    gst: 165,
    totalIncGst: 1265
  });
  const noGstDraft = { ...draft, gstPercent: 0 };
  assert.deepEqual(purchaseOrderTotals(noGstDraft), {
    subtotalExGst: 1100,
    gstPercent: 0,
    gst: 0,
    totalIncGst: 1100
  });
  const yardDraft = createPurchaseOrderDraft({
    project: demo,
    supplier: 'The Roofing Store (Albany)',
    orderDate: '2026-12-15',
    deliveryDestination: 'yard',
    deliveryAddress: 'Albany Rollforming Bay',
    lines: [{ itemDescription: 'Screws', quantity: 1, unit: 'box', rateNZD: 80 }],
    orderedBy: 'Tester',
    gstPercent: 15,
    nowIso: '2026-12-15T00:00:00.000Z'
  });
  assert.equal(yardDraft.deliveryDestination, 'yard');
  assert.equal(yardDraft.deliveryAddress, 'Albany Rollforming Bay');

  // 4. Send needs evidence and records who sent it and when.
  assert.throws(() => recordPurchaseOrderSend(draft, { channel: '', sentTo: 'supplier', sentBy: 'Tester' }));
  assert.throws(() => recordPurchaseOrderSend(draft, { channel: 'Email', sentTo: '', sentBy: 'Tester' }));
  const sent = recordPurchaseOrderSend(draft, {
    channel: 'Email',
    sentTo: 'orders@roofingstore.co.nz',
    sentBy: 'Tester',
    note: 'Sent PO PDF',
    sentAt: '2026-12-15T01:00:00.000Z'
  });
  assert.equal(sent.status, 'Sent');
  assert.equal(sent.sentBy, 'Tester');
  assert.equal(sent.sentAt, '2026-12-15T01:00:00.000Z');
  assert.equal(sent.sentChannel, 'Email');
  assert.equal(sent.sentTo, 'orders@roofingstore.co.nz');
  assert.equal(purchaseOrderCanEdit(sent), false, 'a sent PO cannot be edited in place');
  assert.equal(sent.orderNumber, draft.orderNumber, 'send keeps the issued number');

  // 5. Partial receipt records arrival and invoice cost, and becomes job material cost.
  const withNumber = { ...sent, orderNumber: 'PO-1000' };
  const partialReceipt = applyPurchaseOrderReceipt(
    withNumber,
    {
      id: 'receipt-1',
      invoiceNumber: 'TRS-48210',
      invoiceDate: '2026-12-16',
      receivedAt: '2026-12-16T03:00:00.000Z',
      lines: [{ itemId: 'l1', quantity: 4, invoiceUnitCostNZD: 95 }]
    },
    'Tester'
  );
  assert.equal(partialReceipt.status, 'Part received');
  assert.equal(partialReceipt.receipts?.length, 1);
  assert.equal(partialReceipt.receipts?.[0].costPending, false);
  assert.equal(partialReceipt.receipts?.[0].subtotalExGst, 380);
  assert.equal(partialReceipt.receipts?.[0].gst, 57);
  assert.equal(partialReceipt.receipts?.[0].totalIncGst, 437);
  assert.equal(orderInvoiceCostNZD(partialReceipt), 380);
  assert.equal(jobMaterialCostNZD({ materialOrders: [partialReceipt] }), 380);
  assert.equal(purchaseOrderCostPending(partialReceipt), false);
  // Same receipt saved twice must not double-count cost.
  const replayed = applyPurchaseOrderReceipt(
    partialReceipt,
    {
      id: 'receipt-1',
      invoiceNumber: 'TRS-48210',
      invoiceDate: '2026-12-16',
      receivedAt: '2026-12-16T03:00:00.000Z',
      lines: [{ itemId: 'l1', quantity: 4, invoiceUnitCostNZD: 95 }]
    },
    'Tester'
  );
  assert.equal(replayed.receipts?.length, 1, 'same receipt id replaces, never doubles');
  assert.equal(orderInvoiceCostNZD(replayed), 380);

  // 6. Second receipt finishes the PO and adds its real cost to the job.
  const complete = applyPurchaseOrderReceipt(
    partialReceipt,
    {
      id: 'receipt-2',
      invoiceNumber: 'TRS-48211',
      invoiceDate: '2026-12-17',
      receivedAt: '2026-12-17T03:00:00.000Z',
      lines: [
        { itemId: 'l1', quantity: 6, invoiceUnitCostNZD: 95 },
        { itemId: 'l2', quantity: 2, invoiceUnitCostNZD: 40 }
      ]
    },
    'Tester'
  );
  assert.equal(complete.status, 'Received');
  assert.equal(complete.receipts?.length, 2);
  assert.equal(complete.receipts?.[1].subtotalExGst, 570 + 80);
  assert.equal(orderInvoiceCostNZD(complete), 380 + 650);
  assert.equal(jobMaterialCostNZD({ materialOrders: [complete] }), 1030);
  assert.equal(orderInvoiceCostForOrder(complete), 1030);

  // 7. Receipt with no cost is visibly cost pending and never invents a cost.
  const pending = applyPurchaseOrderReceipt(
    withNumber,
    {
      id: 'receipt-pending',
      lines: [{ itemId: 'l1', quantity: 2 }]
    },
    'Tester'
  );
  assert.equal(pending.receipts?.[0].costPending, true);
  assert.equal(orderInvoiceCostNZD(pending), 0);
  assert.equal(purchaseOrderCostPending(pending), true);

  // 8. Cancelled POs keep the record and cannot send or receive.
  const cancelled = cancelPurchaseOrder(draft, {
    cancelledBy: 'Tester',
    reason: 'Supplier missed date',
    at: '2026-12-15T02:00:00.000Z'
  });
  assert.equal(cancelled.status, 'Cancelled');
  assert.equal(cancelled.cancelReason, 'Supplier missed date');
  assert.throws(() =>
    recordPurchaseOrderSend(cancelled, { channel: 'Email', sentTo: 'supplier', sentBy: 'Tester' })
  );
  assert.throws(() =>
    applyPurchaseOrderReceipt(cancelled, { lines: [{ itemId: 'l1', quantity: 1 }] }, 'Tester')
  );

  // 9. PDF is a real PDF using business details from settings.
  const brand = resolveBusinessDocumentBrand(gstOn);
  const pdf = await generatePurchaseOrderPdf({
    order: { ...withNumber, orderNumber: 'PO-1000' },
    project: demo,
    brand,
    terms: gstOn.toolSettings.ordering.poNotes
  });
  assert.ok(pdf instanceof Uint8Array);
  assert.ok(pdf.length > 1000, 'PDF has content');
  assert.equal(Buffer.from(pdf.slice(0, 5)).toString('ascii'), '%PDF-');

  console.log('purchaseOrders tests passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
