import { OnsiteMaterialOrder, Project, PurchaseOrderReceipt } from '../types/crm';

type MaterialOrderLine = OnsiteMaterialOrder['items'][number];

/** Rounds a money value to cents. */
export function roundCostNZD(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

/**
 * Real supplier invoice cost for one order line, GST exclusive.
 * A line without an entered unit cost returns 0, so it never adds a fake cost.
 */
export function lineInvoiceCostNZD(line: MaterialOrderLine): number {
  const unit = Number(line.invoiceUnitCostNZD);
  const quantity = Number(line.quantity);
  if (!Number.isFinite(unit) || unit <= 0) return 0;
  if (!Number.isFinite(quantity) || quantity <= 0) return 0;
  return roundCostNZD(unit * quantity);
}

/** Cost of one receipt, GST exclusive, from its received quantities and invoice unit costs. */
export function receiptInvoiceCostNZD(receipt: PurchaseOrderReceipt): number {
  if (!receipt || !Array.isArray(receipt.lines)) return 0;
  return roundCostNZD(
    receipt.lines.reduce((sum, line) => {
      const unit = Number(line.invoiceUnitCostNZD);
      const quantity = Number(line.quantity);
      if (!Number.isFinite(unit) || unit <= 0) return sum;
      if (!Number.isFinite(quantity) || quantity <= 0) return sum;
      return sum + roundCostNZD(unit * quantity);
    }, 0)
  );
}

/**
 * Real supplier material cost for an order, GST exclusive.
 * Receipts are the source when any exist (including partial receipts); legacy
 * orders without receipts fall back to their item invoice costs.
 */
export function orderInvoiceCostNZD(order: OnsiteMaterialOrder): number {
  if (Array.isArray(order.receipts)) {
    return roundCostNZD(
      order.receipts.reduce((sum, receipt) => sum + receiptInvoiceCostNZD(receipt), 0)
    );
  }
  return roundCostNZD(
    order.items.reduce((sum, line) => sum + lineInvoiceCostNZD(line), 0)
  );
}

/** Real material cost on a job, GST exclusive, from its supplier orders and receipts. */
export function jobMaterialCostNZD(project: Pick<Project, 'materialOrders'>): number {
  return roundCostNZD(
    (project.materialOrders || []).reduce((sum, order) => sum + orderInvoiceCostNZD(order), 0)
  );
}
