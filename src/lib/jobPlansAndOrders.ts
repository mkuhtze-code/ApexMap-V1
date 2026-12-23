/**
 * Stage 2 of moving job data out of projects.metadata.
 *
 * Layout/roof lay plans, sales orders and purchase orders move into one
 * additive table each. The old metadata keys stay in place during the move.
 * Reads prefer the table rows and fall back to the blob. Writes keep both in
 * step. A job that only has blob data reads as "revision unknown".
 */
import type {
  JobDataRevisionStatus,
  OnsiteMaterialOrder,
  Project,
  ProjectSalesOrder
} from '../types/crm';
import type {
  JobLayoutPlanInsert,
  JobLayoutPlanRow,
  JobPurchaseOrderInsert,
  JobPurchaseOrderRow,
  JobSalesOrderInsert,
  JobSalesOrderRow,
  ProjectRow
} from '../types/database';

export const JOB_LAYOUT_PLANS_TABLE = 'job_layout_plans';
export const JOB_SALES_ORDERS_TABLE = 'job_sales_orders';
export const JOB_PURCHASE_ORDERS_TABLE = 'job_purchase_orders';

export interface ResolvedJobLayoutPlans {
  model: Record<string, unknown> | undefined;
  tableModels: Record<string, unknown>[];
  tableCount: number;
  revisionStatus: JobDataRevisionStatus;
  blobOnly: boolean;
}

export interface ResolvedJobSalesOrders {
  orders: ProjectSalesOrder[];
  tableOrders: ProjectSalesOrder[];
  tableCount: number;
  blobOnlyOrderIds: string[];
  revisionStatus: JobDataRevisionStatus;
  blobOnly: boolean;
}

export interface ResolvedJobPurchaseOrders {
  orders: OnsiteMaterialOrder[];
  tableOrders: OnsiteMaterialOrder[];
  tableCount: number;
  blobOnlyOrderIds: string[];
  revisionStatus: JobDataRevisionStatus;
  blobOnly: boolean;
}

export interface ResolvedProjectJobData {
  project: Project;
  layoutPlanRevisionStatus?: JobDataRevisionStatus;
  salesOrdersRevisionStatus?: JobDataRevisionStatus;
  purchaseOrdersRevisionStatus?: JobDataRevisionStatus;
  layoutPlans: ResolvedJobLayoutPlans;
  salesOrders: ResolvedJobSalesOrders;
  purchaseOrders: ResolvedJobPurchaseOrders;
}

export interface JobLayoutPlanBackfillPlan {
  inserts: JobLayoutPlanInsert[];
  blobPlanCount: number;
  alreadyPresent: number;
  projectsWithBlobPlans: number;
}

export interface JobSalesOrderBackfillPlan {
  inserts: JobSalesOrderInsert[];
  blobOrderCount: number;
  alreadyPresent: number;
  projectsWithBlobOrders: number;
}

export interface JobPurchaseOrderBackfillPlan {
  inserts: JobPurchaseOrderInsert[];
  blobOrderCount: number;
  alreadyPresent: number;
  projectsWithBlobOrders: number;
}

export interface JobDataBackfillPlan {
  layoutPlans: JobLayoutPlanBackfillPlan;
  salesOrders: JobSalesOrderBackfillPlan;
  purchaseOrders: JobPurchaseOrderBackfillPlan;
  inserts: Array<
    JobLayoutPlanInsert | JobSalesOrderInsert | JobPurchaseOrderInsert
  >;
  scannedProjects: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function posNumber(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function finiteNumber(value: unknown): number | null {
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function cleanDate(value: unknown): string | null {
  const text = cleanText(value);
  if (!text) return null;
  const match = text.match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : text;
}

function revisionStamp(stamp: unknown): string | null {
  const record = asRecord(stamp);
  if (!record) return null;
  const label = cleanText(record.label);
  if (label) return label;
  const revision = record.revision;
  if (revision !== undefined && revision !== null && String(revision).trim()) {
    return `Rev ${String(revision).trim()}`;
  }
  return cleanText(record.date) || null;
}

function stableBackfillId(jobId: string, kind: string, itemId: string): string {
  // Stable UUID-shaped id so a dry run and a real run match in tests.
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  const input = `${jobId}:${kind}:${itemId}`;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = Math.imul(b ^ (code + i), 0x85ebca6b) >>> 0;
  }
  const hex = (value: number) => value.toString(16).padStart(8, '0');
  const raw = `${hex(a)}${hex(b)}${hex(a ^ b)}${hex((a + b) >>> 0)}`;
  return `${raw.slice(0, 8)}-${raw.slice(8, 12)}-4${raw.slice(13, 16)}-8${raw.slice(17, 20)}-${raw.slice(20, 32)}`;
}

function payloadRecord(value: unknown): Record<string, unknown> {
  return asRecord(value) ? { ...(value as Record<string, unknown>) } : {};
}

/* ------------------------------------------------------------------ */
/* Layout / roof lay plans                                            */
/* ------------------------------------------------------------------ */

export function extractBlobLayoutPlan(metadata: unknown): Record<string, unknown> | null {
  const meta = asRecord(metadata);
  if (!meta) return null;
  const model = asRecord(meta.roofPlanModel);
  return model && Object.keys(model).length > 0 ? model : null;
}

export function extractProjectBlobLayoutPlan(
  project: Project | null | undefined
): Record<string, unknown> | null {
  if (!project) return null;
  return extractBlobLayoutPlan(project as unknown as Record<string, unknown>);
}

export function layoutPlanIdForModel(model: Record<string, unknown>): string {
  return cleanText(model.planId) || cleanText(model.id) || 'roof-lay';
}

export function layoutPlanRevisionForModel(model: Record<string, unknown>): string {
  const envelope = asRecord(model.envelopeSnapshot);
  const envelopeRevision = envelope?.revision;
  if (envelopeRevision !== undefined && envelopeRevision !== null && String(envelopeRevision).trim()) {
    return String(envelopeRevision);
  }
  if (model.revision !== undefined && model.revision !== null && String(model.revision).trim()) {
    return String(model.revision);
  }
  return 'current';
}

export function layoutPlanKey(jobId: string, planId: string, revision: string): string {
  return `${jobId}|${planId}|${revision}`;
}

function layoutSheetCount(model: Record<string, unknown>): number {
  const layout = asRecord(model.layout);
  const offcutPlan = asRecord(layout?.offcutPlan);
  const envelope = asRecord(model.envelopeSnapshot);
  const bom = asRecord(model.bom);
  const candidates = [
    offcutPlan?.sheetsUsed,
    envelope?.totalSheets,
    layout?.totalSheets,
    Array.isArray(layout?.parents) ? layout?.parents.length : undefined,
    bom?.totalSheetsCount
  ];
  for (const candidate of candidates) {
    const num = finiteNumber(candidate);
    if (num !== null && num >= 0) return Math.round(num);
  }
  return 0;
}

function layoutStartFaceCode(model: Record<string, unknown>): string | null {
  const layout = asRecord(model.layout);
  const offcutPlan = asRecord(layout?.offcutPlan);
  const envelope = asRecord(model.envelopeSnapshot);
  const envelopeOffcut = asRecord(asRecord(envelope?.orderPack)?.offcutPlan);
  const siteOverride = asRecord(model.siteOverride);
  const candidates = [
    offcutPlan?.startFaceCode,
    layout?.startFaceCode,
    envelopeOffcut?.startFaceCode,
    siteOverride?.startFaceCode
  ];
  for (const candidate of candidates) {
    const text = cleanText(candidate);
    if (text) return text;
  }
  return null;
}

function layoutRoofAreaM2(model: Record<string, unknown>): number | null {
  const envelope = asRecord(model.envelopeSnapshot);
  const bom = asRecord(model.bom);
  const candidates = [envelope?.areaM2, bom?.totalRoofAreaM2, model.roofAreaM2];
  for (const candidate of candidates) {
    const num = finiteNumber(candidate);
    if (num !== null) return roundMoney(num);
  }
  return null;
}

export function layoutPlanToJobLayoutPlanRow(
  jobId: string,
  model: Record<string, unknown>,
  opts?: { savedAt?: string; createdAt?: string; updatedAt?: string }
): JobLayoutPlanInsert {
  const envelope = asRecord(model.envelopeSnapshot);
  const savedAt =
    opts?.savedAt ||
    cleanText(model.lastUpdatedAt) ||
    cleanText(envelope?.createdAt) ||
    new Date().toISOString();
  const stage = cleanText(model.stage) || 'measuring';
  return {
    job_id: jobId,
    plan_id: layoutPlanIdForModel(model),
    revision: layoutPlanRevisionForModel(model),
    status: model.measureLocked ? 'locked' : 'draft',
    stage,
    sheet_count: layoutSheetCount(model),
    roof_area_m2: layoutRoofAreaM2(model),
    start_face_code: layoutStartFaceCode(model),
    saved_at: savedAt,
    payload: model,
    created_at: opts?.createdAt || savedAt,
    updated_at: opts?.updatedAt || savedAt
  };
}

/** Turn a job_layout_plans row back into the app's roofPlanModel shape. */
export function jobLayoutPlanRowToModel(row: JobLayoutPlanRow): Record<string, unknown> {
  return payloadRecord(row.payload);
}

export function mergeJobLayoutPlans(
  jobId: string,
  tableRows: JobLayoutPlanRow[],
  blobModel: Record<string, unknown> | null | undefined
): ResolvedJobLayoutPlans {
  const safeRows = Array.isArray(tableRows) ? tableRows.filter(Boolean) : [];
  const sortedRows = [...safeRows].sort((a, b) => {
    const aTime = Date.parse(a.saved_at || a.updated_at || a.created_at || '') || 0;
    const bTime = Date.parse(b.saved_at || b.updated_at || b.created_at || '') || 0;
    if (bTime !== aTime) return bTime - aTime;
    return String(b.revision || '').localeCompare(String(a.revision || ''));
  });
  const tableModels = sortedRows.map(jobLayoutPlanRowToModel);
  const blob = blobModel && Object.keys(blobModel).length > 0 ? blobModel : null;
  const blobOnly = sortedRows.length === 0 && blob !== null;
  return {
    model: tableModels[0] || blob || undefined,
    tableModels,
    tableCount: sortedRows.length,
    revisionStatus: blobOnly ? 'revision unknown' : 'known',
    blobOnly
  };
}

/* ------------------------------------------------------------------ */
/* Sales orders                                                       */
/* ------------------------------------------------------------------ */

function asSalesOrder(value: unknown): ProjectSalesOrder | null {
  const record = asRecord(value);
  if (!record) return null;
  if (!cleanText(record.id) && !cleanText(record.orderNumber)) return null;
  return record as unknown as ProjectSalesOrder;
}

export function extractBlobSalesOrders(metadata: unknown): ProjectSalesOrder[] {
  const meta = asRecord(metadata);
  if (!meta) return [];
  const raw = meta.salesOrders;
  if (!Array.isArray(raw)) return [];
  return raw.map(asSalesOrder).filter((order): order is ProjectSalesOrder => order !== null);
}

export function extractProjectBlobSalesOrders(
  project: Project | null | undefined
): ProjectSalesOrder[] {
  if (!project) return [];
  const raw = project.salesOrders;
  if (Array.isArray(raw)) {
    return raw.map(asSalesOrder).filter((order): order is ProjectSalesOrder => order !== null);
  }
  return extractBlobSalesOrders(project as unknown as Record<string, unknown>);
}

export function salesOrderKey(jobId: string, orderId: string): string {
  return `${jobId}|${orderId}`;
}

export function salesOrderTotalsFromOrder(order: Partial<ProjectSalesOrder>): {
  subtotalNZD: number;
  gstPercent: number;
  gstNZD: number;
  totalNZD: number;
  depositNZD: number;
} {
  const computedSubtotal = roundMoney(
    (order.lines || []).reduce((sum, line) => {
      const lineTotal = finiteNumber(line.totalNZD);
      if (lineTotal !== null) return sum + lineTotal;
      return sum + posNumber(line.quantity) * posNumber(line.rateNZD);
    }, 0)
  );
  const rawGst = Number(order.gstPercent);
  const gstPercent = Number.isFinite(rawGst) ? Math.max(0, rawGst) : 15;
  const computedGst = roundMoney((computedSubtotal * gstPercent) / 100);
  const computedTotal = roundMoney(computedSubtotal + computedGst);
  const subtotalNZD = finiteNumber(order.subtotalNZD) ?? computedSubtotal;
  const gstNZD = finiteNumber(order.gstNZD) ?? computedGst;
  const totalNZD = finiteNumber(order.totalNZD) ?? computedTotal;
  const depositNZD = finiteNumber(order.depositNZD) ?? 0;
  return { subtotalNZD, gstPercent, gstNZD, totalNZD, depositNZD };
}

export function salesOrderToJobSalesOrderRow(
  jobId: string,
  order: ProjectSalesOrder
): JobSalesOrderInsert {
  const totals = salesOrderTotalsFromOrder(order);
  const nowIso = new Date().toISOString();
  return {
    job_id: jobId,
    order_id: cleanText(order.id) || cleanText(order.orderNumber),
    order_number: cleanText(order.orderNumber) || cleanText(order.id),
    client_name: cleanText(order.clientName) || null,
    quote_id: cleanText(order.quoteId) || null,
    quote_number: cleanText(order.quoteNumber) || null,
    status: cleanText(order.status) || 'draft',
    order_date: cleanDate(order.orderDate),
    required_date: cleanDate(order.requiredDate),
    revision: revisionStamp(order.priceBookRevision),
    gst_percent: totals.gstPercent,
    subtotal_nzd: roundMoney(totals.subtotalNZD),
    gst_nzd: roundMoney(totals.gstNZD),
    total_nzd: roundMoney(totals.totalNZD),
    deposit_nzd: roundMoney(totals.depositNZD),
    sent_at: cleanText(order.sentAt) || null,
    accepted_at: cleanText(order.acceptedAt) || null,
    started_at: cleanText(order.startedAt) || null,
    completed_at: cleanText(order.completedAt) || null,
    cancelled_at: cleanText(order.cancelledAt) || null,
    payload: { ...order, projectId: order.projectId || jobId },
    created_at: order.createdAt || nowIso,
    updated_at: order.updatedAt || order.createdAt || nowIso
  };
}

export function jobSalesOrderRowToOrder(row: JobSalesOrderRow): ProjectSalesOrder {
  const payload = payloadRecord(row.payload) as unknown as Partial<ProjectSalesOrder>;
  const payloadTotals = salesOrderTotalsFromOrder(payload);
  return {
    ...(payload as ProjectSalesOrder),
    id: cleanText(payload.id) || row.order_id,
    projectId: cleanText(payload.projectId) || row.job_id,
    orderNumber: cleanText(payload.orderNumber) || row.order_number,
    clientName: cleanText(payload.clientName) || row.client_name || '',
    siteAddress: cleanText(payload.siteAddress) || '',
    orderDate: cleanText(payload.orderDate) || row.order_date || '',
    ...(cleanText(payload.requiredDate) || row.required_date
      ? { requiredDate: cleanText(payload.requiredDate) || row.required_date || undefined }
      : {}),
    status: (cleanText(payload.status) || row.status || 'draft') as ProjectSalesOrder['status'],
    gstPercent: payload.gstPercent ?? row.gst_percent ?? 15,
    subtotalNZD:
      finiteNumber(payload.subtotalNZD) ?? (finiteNumber(row.subtotal_nzd) ?? payloadTotals.subtotalNZD),
    gstNZD: finiteNumber(payload.gstNZD) ?? (finiteNumber(row.gst_nzd) ?? payloadTotals.gstNZD),
    totalNZD: finiteNumber(payload.totalNZD) ?? (finiteNumber(row.total_nzd) ?? payloadTotals.totalNZD),
    depositNZD:
      finiteNumber(payload.depositNZD) ?? (finiteNumber(row.deposit_nzd) ?? payloadTotals.depositNZD),
    lines: Array.isArray(payload.lines) ? payload.lines : [],
    paymentSchedule: Array.isArray(payload.paymentSchedule) ? payload.paymentSchedule : [],
    ...(cleanText(payload.quoteId) || row.quote_id
      ? { quoteId: cleanText(payload.quoteId) || row.quote_id || undefined }
      : {}),
    ...(cleanText(payload.sentAt) || row.sent_at
      ? { sentAt: cleanText(payload.sentAt) || row.sent_at || undefined }
      : {}),
    ...(cleanText(payload.acceptedAt) || row.accepted_at
      ? { acceptedAt: cleanText(payload.acceptedAt) || row.accepted_at || undefined }
      : {}),
    ...(cleanText(payload.startedAt) || row.started_at
      ? { startedAt: cleanText(payload.startedAt) || row.started_at || undefined }
      : {}),
    ...(cleanText(payload.completedAt) || row.completed_at
      ? { completedAt: cleanText(payload.completedAt) || row.completed_at || undefined }
      : {}),
    ...(cleanText(payload.cancelledAt) || row.cancelled_at
      ? { cancelledAt: cleanText(payload.cancelledAt) || row.cancelled_at || undefined }
      : {})
  };
}

export function mergeJobSalesOrders(
  jobId: string,
  tableRows: JobSalesOrderRow[],
  blobOrders: ProjectSalesOrder[]
): ResolvedJobSalesOrders {
  const safeRows = Array.isArray(tableRows) ? tableRows.filter(Boolean) : [];
  const tableOrders = safeRows.map(jobSalesOrderRowToOrder);
  const tableIds = new Set(tableOrders.map((order) => order.id));
  const blobExtras = (Array.isArray(blobOrders) ? blobOrders : [])
    .map(asSalesOrder)
    .filter((order): order is ProjectSalesOrder => order !== null)
    .filter((order) => !order.id || !tableIds.has(order.id))
    .map((order) => ({ ...order, projectId: order.projectId || jobId }));
  const blobOnly = safeRows.length === 0 && blobExtras.length > 0;
  const revisionStatus: JobDataRevisionStatus =
    blobOnly || blobExtras.length > 0 ? 'revision unknown' : 'known';
  return {
    orders: [...tableOrders, ...blobExtras],
    tableOrders,
    tableCount: safeRows.length,
    blobOnlyOrderIds: blobExtras.map((order) => order.id),
    revisionStatus,
    blobOnly
  };
}

/* ------------------------------------------------------------------ */
/* Purchase orders                                                    */
/* ------------------------------------------------------------------ */

function normalizeLegacyPurchaseOrder(value: unknown): OnsiteMaterialOrder | null {
  const record = asRecord(value);
  if (!record) return null;
  const id = cleanText(record.id) || cleanText(record.poNumber) || cleanText(record.orderNumber);
  if (!id) return null;
  const orderNumber =
    cleanText(record.orderNumber) || cleanText(record.poNumber) || cleanText(record.id);
  return {
    ...(record as unknown as OnsiteMaterialOrder),
    id,
    orderNumber,
    supplier: cleanText(record.supplier) || 'Supplier',
    projectId: cleanText(record.projectId) || '',
    projectNumber: cleanText(record.projectNumber) || '',
    orderedBy: cleanText(record.orderedBy) || '',
    orderDate: cleanDate(record.orderDate) || '',
    urgency: (record.urgency as OnsiteMaterialOrder['urgency']) || 'Standard Delivery',
    items: Array.isArray(record.items)
      ? (record.items as OnsiteMaterialOrder['items'])
      : Array.isArray(record.lines)
        ? (record.lines as OnsiteMaterialOrder['items'])
        : [],
    deliverySiteAddress: cleanText(record.deliverySiteAddress) || '',
    status: (cleanText(record.status) || 'Draft') as OnsiteMaterialOrder['status']
  } as OnsiteMaterialOrder;
}

export function extractBlobPurchaseOrders(metadata: unknown): OnsiteMaterialOrder[] {
  const meta = asRecord(metadata);
  if (!meta) return [];
  const combined: OnsiteMaterialOrder[] = [];
  const seen = new Set<string>();
  for (const source of [meta.materialOrders, meta.purchaseOrders]) {
    if (!Array.isArray(source)) continue;
    for (const raw of source) {
      const order = normalizeLegacyPurchaseOrder(raw);
      if (!order || seen.has(order.id)) continue;
      seen.add(order.id);
      combined.push(order);
    }
  }
  return combined;
}

export function extractProjectBlobPurchaseOrders(
  project: Project | null | undefined
): OnsiteMaterialOrder[] {
  if (!project) return [];
  return extractBlobPurchaseOrders(project as unknown as Record<string, unknown>);
}

export function purchaseOrderKey(jobId: string, orderId: string): string {
  return `${jobId}|${orderId}`;
}

export function purchaseOrderTotalsFromOrder(order: Partial<OnsiteMaterialOrder>): {
  subtotalExGst: number;
  gstPercent: number;
  gst: number;
  totalIncGst: number;
} {
  const computedSubtotal = roundMoney(
    (order.items || []).reduce((sum, line) => {
      const stored = finiteNumber(line.lineTotalNZD);
      const lineTotal =
        stored !== null ? stored : roundMoney(posNumber(line.quantity) * posNumber(line.rateNZD));
      return sum + lineTotal;
    }, 0)
  );
  const rawGst = Number(order.gstPercent);
  const gstPercent = Number.isFinite(rawGst) ? Math.max(0, rawGst) : 15;
  const computedGst = roundMoney((computedSubtotal * gstPercent) / 100);
  const computedTotal = roundMoney(computedSubtotal + computedGst);
  const legacy = order as Record<string, unknown>;
  const storedSubtotal =
    finiteNumber(order.subtotalExGst) ?? finiteNumber(legacy.subtotal_ex_gst);
  const storedGst = finiteNumber(order.gst) ?? finiteNumber(legacy.gst_nzd);
  const storedTotal =
    finiteNumber(order.totalIncGst) ?? finiteNumber(legacy.total_inc_gst);
  const subtotalExGst = computedSubtotal > 0 ? computedSubtotal : storedSubtotal ?? 0;
  const gst = computedSubtotal > 0 ? computedGst : storedGst ?? roundMoney((subtotalExGst * gstPercent) / 100);
  const totalIncGst = computedSubtotal > 0 ? computedTotal : storedTotal ?? roundMoney(subtotalExGst + gst);
  return { subtotalExGst, gstPercent, gst, totalIncGst };
}

export function purchaseOrderToJobPurchaseOrderRow(
  jobId: string,
  order: OnsiteMaterialOrder
): JobPurchaseOrderInsert {
  const totals = purchaseOrderTotalsFromOrder(order);
  const nowIso = new Date().toISOString();
  return {
    job_id: jobId,
    order_id: cleanText(order.id) || cleanText(order.orderNumber),
    order_number: cleanText(order.orderNumber) || cleanText(order.id),
    supplier: cleanText(order.supplier) || null,
    status: cleanText(order.status) || 'Draft',
    order_date: cleanDate(order.orderDate),
    required_by_date: cleanDate(order.requiredByDate),
    revision:
      cleanText(order.sourceRevision) || revisionStamp(order.priceBookRevision),
    gst_percent: totals.gstPercent,
    subtotal_nzd: roundMoney(totals.subtotalExGst),
    gst_nzd: roundMoney(totals.gst),
    total_nzd: roundMoney(totals.totalIncGst),
    sent_at: cleanText(order.sentAt) || null,
    received_at: cleanText(order.receivedAt) || null,
    cancelled_at: cleanText(order.cancelledAt) || null,
    payload: { ...order, projectId: order.projectId || jobId },
    created_at: cleanText(order.orderDate) ? `${cleanText(order.orderDate).slice(0, 10)}T00:00:00.000Z` : nowIso,
    updated_at:
      cleanText(order.sentAt) ||
      cleanText(order.receivedAt) ||
      cleanText(order.cancelledAt) ||
      nowIso
  };
}

export function jobPurchaseOrderRowToOrder(row: JobPurchaseOrderRow): OnsiteMaterialOrder {
  const payload = payloadRecord(row.payload) as unknown as Partial<OnsiteMaterialOrder>;
  const totals = purchaseOrderTotalsFromOrder(payload);
  return {
    ...(payload as OnsiteMaterialOrder),
    id: cleanText(payload.id) || row.order_id,
    projectId: cleanText(payload.projectId) || row.job_id,
    projectNumber: cleanText(payload.projectNumber) || '',
    orderNumber: cleanText(payload.orderNumber) || row.order_number,
    supplier: cleanText(payload.supplier) || row.supplier || 'Supplier',
    status: (cleanText(payload.status) || row.status || 'Draft') as OnsiteMaterialOrder['status'],
    orderDate: cleanText(payload.orderDate) || row.order_date || '',
    ...(cleanText(payload.requiredByDate) || row.required_by_date
      ? { requiredByDate: cleanText(payload.requiredByDate) || row.required_by_date || undefined }
      : {}),
    orderedBy: cleanText(payload.orderedBy) || '',
    urgency: (payload.urgency as OnsiteMaterialOrder['urgency']) || 'Standard Delivery',
    items: Array.isArray(payload.items) ? payload.items : [],
    deliverySiteAddress: cleanText(payload.deliverySiteAddress) || '',
    gstPercent: payload.gstPercent ?? row.gst_percent ?? 15,
    ...(finiteNumber(payload.subtotalExGst) === null
      ? { subtotalExGst: finiteNumber(row.subtotal_nzd) ?? totals.subtotalExGst }
      : {}),
    ...(finiteNumber(payload.gst) === null
      ? { gst: finiteNumber(row.gst_nzd) ?? totals.gst }
      : {}),
    ...(finiteNumber(payload.totalIncGst) === null
      ? { totalIncGst: finiteNumber(row.total_nzd) ?? totals.totalIncGst }
      : {}),
    ...(cleanText(payload.sourceRevision) || row.revision
      ? { sourceRevision: cleanText(payload.sourceRevision) || row.revision || undefined }
      : {}),
    ...(cleanText(payload.sentAt) || row.sent_at
      ? { sentAt: cleanText(payload.sentAt) || row.sent_at || undefined }
      : {}),
    ...(cleanText(payload.receivedAt) || row.received_at
      ? { receivedAt: cleanText(payload.receivedAt) || row.received_at || undefined }
      : {}),
    ...(cleanText(payload.cancelledAt) || row.cancelled_at
      ? { cancelledAt: cleanText(payload.cancelledAt) || row.cancelled_at || undefined }
      : {})
  };
}

export function mergeJobPurchaseOrders(
  jobId: string,
  tableRows: JobPurchaseOrderRow[],
  blobOrders: OnsiteMaterialOrder[]
): ResolvedJobPurchaseOrders {
  const safeRows = Array.isArray(tableRows) ? tableRows.filter(Boolean) : [];
  const tableOrders = safeRows.map(jobPurchaseOrderRowToOrder);
  const tableIds = new Set(tableOrders.map((order) => order.id));
  const blobExtras = (Array.isArray(blobOrders) ? blobOrders : [])
    .map(normalizeLegacyPurchaseOrder)
    .filter((order): order is OnsiteMaterialOrder => order !== null)
    .filter((order) => !order.id || !tableIds.has(order.id))
    .map((order) => ({ ...order, projectId: order.projectId || jobId }));
  const blobOnly = safeRows.length === 0 && blobExtras.length > 0;
  const revisionStatus: JobDataRevisionStatus =
    blobOnly || blobExtras.length > 0 ? 'revision unknown' : 'known';
  return {
    orders: [...tableOrders, ...blobExtras],
    tableOrders,
    tableCount: safeRows.length,
    blobOnlyOrderIds: blobExtras.map((order) => order.id),
    revisionStatus,
    blobOnly
  };
}

/* ------------------------------------------------------------------ */
/* Project resolve                                                    */
/* ------------------------------------------------------------------ */

export interface JobDataTableRows {
  layoutRows?: JobLayoutPlanRow[];
  salesOrderRows?: JobSalesOrderRow[];
  purchaseOrderRows?: JobPurchaseOrderRow[];
}

/**
 * Resolve one job from table rows first and the legacy blob second. Any data
 * that only exists in the blob marks that part of the job "revision unknown".
 */
export function resolveProjectJobData(
  project: Project,
  rows: JobDataTableRows
): ResolvedProjectJobData {
  const blobPlan = extractProjectBlobLayoutPlan(project);
  const layoutPlans = mergeJobLayoutPlans(project.id, rows.layoutRows || [], blobPlan);
  const salesOrders = mergeJobSalesOrders(
    project.id,
    rows.salesOrderRows || [],
    extractProjectBlobSalesOrders(project)
  );
  const purchaseOrders = mergeJobPurchaseOrders(
    project.id,
    rows.purchaseOrderRows || [],
    extractProjectBlobPurchaseOrders(project)
  );

  const hasLayout = layoutPlans.tableCount > 0 || layoutPlans.blobOnly;
  const hasSales = salesOrders.orders.length > 0;
  const hasPurchase = purchaseOrders.orders.length > 0;

  const nextProject: Project = {
    ...project,
    ...(layoutPlans.model ? { roofPlanModel: layoutPlans.model } : {}),
    ...(hasSales ? { salesOrders: salesOrders.orders } : {}),
    ...(hasPurchase ? { materialOrders: purchaseOrders.orders } : {}),
    ...(hasLayout ? { layoutPlanRevisionStatus: layoutPlans.revisionStatus } : {}),
    ...(hasSales ? { salesOrdersRevisionStatus: salesOrders.revisionStatus } : {}),
    ...(hasPurchase ? { purchaseOrdersRevisionStatus: purchaseOrders.revisionStatus } : {})
  };

  return {
    project: nextProject,
    ...(hasLayout ? { layoutPlanRevisionStatus: layoutPlans.revisionStatus } : {}),
    ...(hasSales ? { salesOrdersRevisionStatus: salesOrders.revisionStatus } : {}),
    ...(hasPurchase ? { purchaseOrdersRevisionStatus: purchaseOrders.revisionStatus } : {}),
    layoutPlans,
    salesOrders,
    purchaseOrders
  };
}

/** Rows to write for a job, keeping the full blob payload in each row. */
export function projectToStage2Rows(
  jobId: string,
  project: Project,
  opts?: { nowIso?: string }
): {
  layoutRows: JobLayoutPlanInsert[];
  salesOrderRows: JobSalesOrderInsert[];
  purchaseOrderRows: JobPurchaseOrderInsert[];
} {
  const layoutRows: JobLayoutPlanInsert[] = [];
  const blobPlan = extractProjectBlobLayoutPlan(project);
  if (blobPlan) {
    layoutRows.push(layoutPlanToJobLayoutPlanRow(jobId, blobPlan, { savedAt: opts?.nowIso }));
  }
  return {
    layoutRows,
    salesOrderRows: extractProjectBlobSalesOrders(project)
      .filter((order) => cleanText(order.id) || cleanText(order.orderNumber))
      .map((order) => salesOrderToJobSalesOrderRow(jobId, order)),
    purchaseOrderRows: extractProjectBlobPurchaseOrders(project)
      .filter((order) => cleanText(order.id) || cleanText(order.orderNumber))
      .map((order) => purchaseOrderToJobPurchaseOrderRow(jobId, order))
  };
}

/** Best-effort status after a write: missing table leaves the flag unknown. */
export function stage2StatusAfterWrite(
  project: Project,
  saved: { layout: boolean; sales: boolean; purchase: boolean }
): Pick<
  Project,
  'layoutPlanRevisionStatus' | 'salesOrdersRevisionStatus' | 'purchaseOrdersRevisionStatus'
> {
  const hasLayout = Boolean(extractProjectBlobLayoutPlan(project));
  const hasSales = extractProjectBlobSalesOrders(project).length > 0;
  const hasPurchase = extractProjectBlobPurchaseOrders(project).length > 0;
  return {
    ...(hasLayout
      ? {
          layoutPlanRevisionStatus: (saved.layout
            ? 'known'
            : 'revision unknown') as JobDataRevisionStatus
        }
      : {}),
    ...(hasSales
      ? {
          salesOrdersRevisionStatus: (saved.sales
            ? 'known'
            : 'revision unknown') as JobDataRevisionStatus
        }
      : {}),
    ...(hasPurchase
      ? {
          purchaseOrdersRevisionStatus: (saved.purchase
            ? 'known'
            : 'revision unknown') as JobDataRevisionStatus
        }
      : {})
  };
}

/* ------------------------------------------------------------------ */
/* Backfill planning                                                  */
/* ------------------------------------------------------------------ */

function envelopeHistoryModels(blobPlan: Record<string, unknown>): Array<{
  model: Record<string, unknown>;
  planId: string;
  revision: string;
  savedAt: string;
}> {
  const planId = layoutPlanIdForModel(blobPlan);
  const history = Array.isArray(blobPlan.envelopeHistory) ? blobPlan.envelopeHistory : [];
  const rows: Array<{ model: Record<string, unknown>; planId: string; revision: string; savedAt: string }> = [];
  for (const entry of history) {
    const snapshot = asRecord(entry);
    if (!snapshot) continue;
    const model = asRecord(snapshot.model);
    if (!model) continue;
    const revision = snapshot.revision !== undefined && snapshot.revision !== null
      ? String(snapshot.revision)
      : layoutPlanRevisionForModel(model);
    const savedAt = cleanText(snapshot.createdAt) || cleanText(model.lastUpdatedAt) || new Date().toISOString();
    rows.push({ model, planId, revision, savedAt });
  }
  return rows;
}

function planLayoutBackfill(
  projectRows: ProjectRow[],
  existingRows: JobLayoutPlanRow[]
): JobLayoutPlanBackfillPlan {
  const existingKeys = new Set(
    (existingRows || []).map((row) => layoutPlanKey(row.job_id, row.plan_id, row.revision))
  );
  const inserts: JobLayoutPlanInsert[] = [];
  let blobPlanCount = 0;
  let alreadyPresent = 0;
  let projectsWithBlobPlans = 0;

  for (const projectRow of projectRows || []) {
    if (!projectRow?.id) continue;
    const blobPlan = extractBlobLayoutPlan(projectRow.metadata);
    if (!blobPlan) continue;
    projectsWithBlobPlans += 1;

    const candidates: Array<{
      model: Record<string, unknown>;
      planId: string;
      revision: string;
      savedAt: string;
    }> = [
      {
        model: blobPlan,
        planId: layoutPlanIdForModel(blobPlan),
        revision: layoutPlanRevisionForModel(blobPlan),
        savedAt:
          cleanText(blobPlan.lastUpdatedAt) ||
          cleanText(asRecord(blobPlan.envelopeSnapshot)?.createdAt) ||
          '2026-01-01T00:00:00.000Z'
      },
      ...envelopeHistoryModels(blobPlan)
    ];

    const seenThisJob = new Set<string>();
    for (const candidate of candidates) {
      const key = layoutPlanKey(projectRow.id, candidate.planId, candidate.revision);
      blobPlanCount += 1;
      if (existingKeys.has(key) || seenThisJob.has(key)) {
        alreadyPresent += 1;
        continue;
      }
      const row = layoutPlanToJobLayoutPlanRow(projectRow.id, candidate.model, {
        savedAt: candidate.savedAt,
        createdAt: candidate.savedAt,
        updatedAt: candidate.savedAt
      });
      row.plan_id = candidate.planId;
      row.revision = candidate.revision;
      row.id = stableBackfillId(projectRow.id, 'layout', `${candidate.planId}:${candidate.revision}`);
      inserts.push(row);
      existingKeys.add(key);
      seenThisJob.add(key);
    }
  }
  return { inserts, blobPlanCount, alreadyPresent, projectsWithBlobPlans };
}

function planSalesBackfill(
  projectRows: ProjectRow[],
  existingRows: JobSalesOrderRow[]
): JobSalesOrderBackfillPlan {
  const existingKeys = new Set(
    (existingRows || []).map((row) => salesOrderKey(row.job_id, row.order_id))
  );
  const inserts: JobSalesOrderInsert[] = [];
  let blobOrderCount = 0;
  let alreadyPresent = 0;
  let projectsWithBlobOrders = 0;

  for (const projectRow of projectRows || []) {
    if (!projectRow?.id) continue;
    const blobOrders = extractBlobSalesOrders(projectRow.metadata);
    if (blobOrders.length > 0) projectsWithBlobOrders += 1;
    for (const order of blobOrders) {
      const orderId = cleanText(order.id) || cleanText(order.orderNumber);
      if (!orderId || !cleanText(order.orderNumber)) continue;
      blobOrderCount += 1;
      const key = salesOrderKey(projectRow.id, orderId);
      if (existingKeys.has(key)) {
        alreadyPresent += 1;
        continue;
      }
      const row = salesOrderToJobSalesOrderRow(projectRow.id, order);
      row.order_id = orderId;
      row.id = stableBackfillId(projectRow.id, 'sales', orderId);
      inserts.push(row);
      existingKeys.add(key);
    }
  }
  return { inserts, blobOrderCount, alreadyPresent, projectsWithBlobOrders };
}

function planPurchaseBackfill(
  projectRows: ProjectRow[],
  existingRows: JobPurchaseOrderRow[]
): JobPurchaseOrderBackfillPlan {
  const existingKeys = new Set(
    (existingRows || []).map((row) => purchaseOrderKey(row.job_id, row.order_id))
  );
  const inserts: JobPurchaseOrderInsert[] = [];
  let blobOrderCount = 0;
  let alreadyPresent = 0;
  let projectsWithBlobOrders = 0;

  for (const projectRow of projectRows || []) {
    if (!projectRow?.id) continue;
    const blobOrders = extractBlobPurchaseOrders(projectRow.metadata);
    if (blobOrders.length > 0) projectsWithBlobOrders += 1;
    for (const order of blobOrders) {
      const orderId = cleanText(order.id) || cleanText(order.orderNumber);
      if (!orderId || !cleanText(order.orderNumber)) continue;
      blobOrderCount += 1;
      const key = purchaseOrderKey(projectRow.id, orderId);
      if (existingKeys.has(key)) {
        alreadyPresent += 1;
        continue;
      }
      const row = purchaseOrderToJobPurchaseOrderRow(projectRow.id, order);
      row.order_id = orderId;
      row.id = stableBackfillId(projectRow.id, 'purchase', orderId);
      inserts.push(row);
      existingKeys.add(key);
    }
  }
  return { inserts, blobOrderCount, alreadyPresent, projectsWithBlobOrders };
}

export function planJobDataBackfill(
  projectRows: ProjectRow[],
  existing: {
    layoutRows?: JobLayoutPlanRow[];
    salesOrderRows?: JobSalesOrderRow[];
    purchaseOrderRows?: JobPurchaseOrderRow[];
  }
): JobDataBackfillPlan {
  const layoutPlans = planLayoutBackfill(projectRows, existing.layoutRows || []);
  const salesOrders = planSalesBackfill(projectRows, existing.salesOrderRows || []);
  const purchaseOrders = planPurchaseBackfill(projectRows, existing.purchaseOrderRows || []);
  return {
    layoutPlans,
    salesOrders,
    purchaseOrders,
    inserts: [...layoutPlans.inserts, ...salesOrders.inserts, ...purchaseOrders.inserts],
    scannedProjects: (projectRows || []).length
  };
}

function materializeLayoutRow(
  insert: JobLayoutPlanInsert,
  nowIso: string
): JobLayoutPlanRow {
  return {
    id: insert.id || stableBackfillId(insert.job_id, 'layout', `${insert.plan_id}:${insert.revision}`),
    job_id: insert.job_id,
    plan_id: insert.plan_id,
    revision: insert.revision,
    status: insert.status ?? 'draft',
    stage: insert.stage ?? 'measuring',
    sheet_count: insert.sheet_count ?? 0,
    roof_area_m2: insert.roof_area_m2 ?? null,
    start_face_code: insert.start_face_code ?? null,
    saved_at: insert.saved_at || nowIso,
    payload: insert.payload,
    created_at: insert.created_at || nowIso,
    updated_at: insert.updated_at || nowIso
  };
}

function materializeSalesRow(
  insert: JobSalesOrderInsert,
  nowIso: string
): JobSalesOrderRow {
  return {
    id: insert.id || stableBackfillId(insert.job_id, 'sales', insert.order_id),
    job_id: insert.job_id,
    order_id: insert.order_id,
    order_number: insert.order_number,
    client_name: insert.client_name ?? null,
    quote_id: insert.quote_id ?? null,
    quote_number: insert.quote_number ?? null,
    status: insert.status ?? 'draft',
    order_date: insert.order_date ?? null,
    required_date: insert.required_date ?? null,
    revision: insert.revision ?? null,
    gst_percent: insert.gst_percent ?? 15,
    subtotal_nzd: insert.subtotal_nzd ?? 0,
    gst_nzd: insert.gst_nzd ?? 0,
    total_nzd: insert.total_nzd ?? 0,
    deposit_nzd: insert.deposit_nzd ?? 0,
    sent_at: insert.sent_at ?? null,
    accepted_at: insert.accepted_at ?? null,
    started_at: insert.started_at ?? null,
    completed_at: insert.completed_at ?? null,
    cancelled_at: insert.cancelled_at ?? null,
    payload: insert.payload,
    created_at: insert.created_at || nowIso,
    updated_at: insert.updated_at || nowIso
  };
}

function materializePurchaseRow(
  insert: JobPurchaseOrderInsert,
  nowIso: string
): JobPurchaseOrderRow {
  return {
    id: insert.id || stableBackfillId(insert.job_id, 'purchase', insert.order_id),
    job_id: insert.job_id,
    order_id: insert.order_id,
    order_number: insert.order_number,
    supplier: insert.supplier ?? null,
    status: insert.status ?? 'Draft',
    order_date: insert.order_date ?? null,
    required_by_date: insert.required_by_date ?? null,
    revision: insert.revision ?? null,
    gst_percent: insert.gst_percent ?? 15,
    subtotal_nzd: insert.subtotal_nzd ?? 0,
    gst_nzd: insert.gst_nzd ?? 0,
    total_nzd: insert.total_nzd ?? 0,
    sent_at: insert.sent_at ?? null,
    received_at: insert.received_at ?? null,
    cancelled_at: insert.cancelled_at ?? null,
    payload: insert.payload,
    created_at: insert.created_at || nowIso,
    updated_at: insert.updated_at || nowIso
  };
}

/** In-memory apply with the same conflict rules as the SQL migration. */
export function applyJobDataBackfillToMemory(
  projectRows: ProjectRow[],
  existing: {
    layoutRows?: JobLayoutPlanRow[];
    salesOrderRows?: JobSalesOrderRow[];
    purchaseOrderRows?: JobPurchaseOrderRow[];
  },
  nowIso: string = new Date().toISOString()
): {
  layoutRows: JobLayoutPlanRow[];
  salesOrderRows: JobSalesOrderRow[];
  purchaseOrderRows: JobPurchaseOrderRow[];
  inserted: number;
  insertedLayoutPlans: number;
  insertedSalesOrders: number;
  insertedPurchaseOrders: number;
  skipped: number;
} {
  const plan = planJobDataBackfill(projectRows, existing);
  const layoutRows = [...(existing.layoutRows || [])];
  const salesOrderRows = [...(existing.salesOrderRows || [])];
  const purchaseOrderRows = [...(existing.purchaseOrderRows || [])];
  const layoutKeys = new Set(
    layoutRows.map((row) => layoutPlanKey(row.job_id, row.plan_id, row.revision))
  );
  const salesKeys = new Set(
    salesOrderRows.map((row) => salesOrderKey(row.job_id, row.order_id))
  );
  const purchaseKeys = new Set(
    purchaseOrderRows.map((row) => purchaseOrderKey(row.job_id, row.order_id))
  );
  let insertedLayoutPlans = 0;
  let insertedSalesOrders = 0;
  let insertedPurchaseOrders = 0;
  let skipped = 0;

  for (const insert of plan.layoutPlans.inserts) {
    const key = layoutPlanKey(insert.job_id, insert.plan_id, insert.revision);
    if (layoutKeys.has(key)) {
      skipped += 1;
      continue;
    }
    layoutRows.push(materializeLayoutRow(insert, nowIso));
    layoutKeys.add(key);
    insertedLayoutPlans += 1;
  }
  for (const insert of plan.salesOrders.inserts) {
    const key = salesOrderKey(insert.job_id, insert.order_id);
    if (salesKeys.has(key)) {
      skipped += 1;
      continue;
    }
    salesOrderRows.push(materializeSalesRow(insert, nowIso));
    salesKeys.add(key);
    insertedSalesOrders += 1;
  }
  for (const insert of plan.purchaseOrders.inserts) {
    const key = purchaseOrderKey(insert.job_id, insert.order_id);
    if (purchaseKeys.has(key)) {
      skipped += 1;
      continue;
    }
    purchaseOrderRows.push(materializePurchaseRow(insert, nowIso));
    purchaseKeys.add(key);
    insertedPurchaseOrders += 1;
  }

  return {
    layoutRows,
    salesOrderRows,
    purchaseOrderRows,
    inserted: insertedLayoutPlans + insertedSalesOrders + insertedPurchaseOrders,
    insertedLayoutPlans,
    insertedSalesOrders,
    insertedPurchaseOrders,
    skipped
  };
}
