import { OnsiteMaterialOrder } from '../types/crm';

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

/** Sum of every line's real invoice cost, GST exclusive. */
export function orderInvoiceCostNZD(order: OnsiteMaterialOrder): number {
  return roundCostNZD(
    order.items.reduce((sum, line) => sum + lineInvoiceCostNZD(line), 0)
  );
}

/** True only when every line holds a real invoice unit cost. */
export function isOrderInvoiceCostComplete(order: OnsiteMaterialOrder): boolean {
  return (
    order.items.length > 0 &&
    order.items.every((line) => lineInvoiceCostNZD(line) > 0)
  );
}
