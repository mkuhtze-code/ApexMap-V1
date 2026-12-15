import type { CompanySettings } from '../lib/companySettings';
import type { Project, ProjectVariation, VariationLineItem } from '../types/crm';
import { roundCostNZD } from './materialOrderCost';

export type VariationDisplayStatus = 'draft' | 'sent' | 'approved' | 'declined';

export interface VariationLineInput {
  id?: string;
  description: string;
  quantity: number;
  unit: string;
  rateNZD: number;
  kind: 'add' | 'remove';
}

export interface VariationDraftInput {
  variationNumber: string;
  title: string;
  description?: string;
  reason: string;
  lines: VariationLineInput[];
  gstPercent: number;
  sourceType?: 'job' | 'quote';
  quoteId?: string;
  quoteNumber?: string;
  requestedAt?: string;
}

export interface VariationTotals {
  subtotalExGst: number;
  gstPercent: number;
  gstNZD: number;
  totalIncGstNZD: number;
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

export function variationVersion(variation: Pick<ProjectVariation, 'version'>): number {
  const version = Number(variation.version);
  return Number.isFinite(version) && version >= 1 ? Math.floor(version) : 1;
}

export function variationGroupId(variation: Pick<ProjectVariation, 'id' | 'groupId'>): string {
  return cleanText(variation.groupId) || variation.id;
}

export function variationLabel(
  variation: Pick<ProjectVariation, 'variationNumber' | 'version' | 'title'>
): string {
  const base = cleanText(variation.variationNumber) || 'VO-DRAFT';
  const version = variationVersion(variation);
  return version > 1 ? `${base}-v${version}` : base;
}

export function normalizeVariationStatus(
  status: ProjectVariation['status'] | undefined
): VariationDisplayStatus {
  if (status === 'approved' || status === 'declined' || status === 'sent') return status;
  // Older jobs used pending_client for a variation that had not been sent.
  return 'draft';
}

export function variationLineSignedTotal(
  line: Pick<VariationLineItem, 'kind' | 'quantity' | 'rateNZD'>
): number {
  const amount = roundCostNZD(positiveNumber(line.quantity) * positiveNumber(line.rateNZD));
  return line.kind === 'remove' ? -amount : amount;
}

export function cleanVariationLines(lines: VariationLineInput[] | VariationLineItem[]): VariationLineItem[] {
  return (lines || [])
    .map((line) => ({
      id: cleanText(line.id) || newId('vline'),
      description: cleanText(line.description),
      quantity: positiveNumber(line.quantity),
      unit: cleanText(line.unit) || 'ea',
      rateNZD: roundCostNZD(positiveNumber(line.rateNZD)),
      kind: line.kind === 'remove' ? ('remove' as const) : ('add' as const),
      totalNZD: 0
    }))
    .filter((line) => line.description && line.quantity > 0)
    .map((line) => ({ ...line, totalNZD: variationLineSignedTotal(line) }));
}

export function variationSubtotalExGst(
  variation: Pick<ProjectVariation, 'lines' | 'amountNZD'>
): number {
  if (Array.isArray(variation.lines) && variation.lines.length > 0) {
    return roundCostNZD(
      variation.lines.reduce((sum, line) => sum + variationLineSignedTotal(line), 0)
    );
  }
  const amount = Number(variation.amountNZD);
  return Number.isFinite(amount) ? roundCostNZD(amount) : 0;
}

export function variationTotals(
  variation: Pick<ProjectVariation, 'lines' | 'amountNZD' | 'gstPercent' | 'gstAmountNZD'>,
  fallbackGstPercent = 15
): VariationTotals {
  const subtotalExGst = variationSubtotalExGst(variation);
  const hasLines = Array.isArray(variation.lines) && variation.lines.length > 0;
  const storedRate = Number(variation.gstPercent);
  const gstPercent =
    Number.isFinite(storedRate) && (hasLines || variation.gstPercent !== undefined)
      ? Math.max(0, storedRate)
      : hasLines
        ? Math.max(0, fallbackGstPercent)
        : 0;
  const storedGst = Number(variation.gstAmountNZD);
  const gstNZD =
    Number.isFinite(storedGst) && variation.gstAmountNZD !== undefined
      ? roundCostNZD(storedGst)
      : roundCostNZD((subtotalExGst * gstPercent) / 100);
  return {
    subtotalExGst,
    gstPercent,
    gstNZD,
    totalIncGstNZD: roundCostNZD(subtotalExGst + gstNZD)
  };
}

/** GST rate for a new variation from the current GST setting. Off means 0%. */
export function resolveVariationGstPercent(settings?: Partial<CompanySettings> | null): number {
  if (!settings) return 15;
  if (settings.toolSettings?.quoting?.gstEnabled === false) return 0;
  const rate = Number(settings.commercial?.gstPercent);
  return Number.isFinite(rate) ? Math.min(50, Math.max(0, rate)) : 15;
}

export function createVariationDraft(input: VariationDraftInput): ProjectVariation {
  const id = newId('var');
  const lines = cleanVariationLines(input.lines);
  const totals = variationTotals(
    { lines, amountNZD: 0, gstPercent: input.gstPercent },
    input.gstPercent
  );
  const now = input.requestedAt || new Date().toISOString();
  return {
    id,
    groupId: id,
    variationNumber: cleanText(input.variationNumber),
    title: cleanText(input.title),
    description: cleanText(input.description),
    reason: cleanText(input.reason),
    sourceType: input.sourceType || 'job',
    ...(input.quoteId ? { quoteId: input.quoteId } : {}),
    ...(input.quoteNumber ? { quoteNumber: input.quoteNumber } : {}),
    lines,
    amountNZD: totals.subtotalExGst,
    gstPercent: totals.gstPercent,
    gstAmountNZD: totals.gstNZD,
    totalIncGstNZD: totals.totalIncGstNZD,
    status: 'draft',
    version: 1,
    requestedAt: now,
    createdAt: now,
    updatedAt: now
  };
}

/** A later edit makes a new version. The old edition and its signed record stay untouched. */
export function createVariationVersion(
  previous: ProjectVariation,
  input: Omit<VariationDraftInput, 'variationNumber'>,
  nowIso: string = new Date().toISOString()
): ProjectVariation {
  const lines = cleanVariationLines(input.lines);
  const gstPercent = input.gstPercent ?? previous.gstPercent ?? 15;
  const totals = variationTotals({ lines, amountNZD: 0, gstPercent }, gstPercent);
  const version = variationVersion(previous) + 1;
  const id = newId('var');
  return {
    id,
    groupId: variationGroupId(previous),
    variationNumber: previous.variationNumber,
    title: cleanText(input.title),
    description: cleanText(input.description),
    reason: cleanText(input.reason),
    sourceType: input.sourceType || previous.sourceType || 'job',
    ...(input.quoteId || previous.quoteId ? { quoteId: input.quoteId || previous.quoteId } : {}),
    ...(input.quoteNumber || previous.quoteNumber
      ? { quoteNumber: input.quoteNumber || previous.quoteNumber }
      : {}),
    lines,
    amountNZD: totals.subtotalExGst,
    gstPercent: totals.gstPercent,
    gstAmountNZD: totals.gstNZD,
    totalIncGstNZD: totals.totalIncGstNZD,
    status: 'draft',
    version,
    requestedAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
    supersedesId: previous.id,
    ...(previous.clientManageToken ? { clientManageToken: previous.clientManageToken } : {})
  };
}

export function markVariationSent(
  variation: ProjectVariation,
  tokens: { clientToken?: string; clientManageToken?: string },
  nowIso: string = new Date().toISOString()
): ProjectVariation {
  return {
    ...variation,
    status: 'sent',
    sentAt: variation.sentAt || nowIso,
    updatedAt: nowIso,
    ...(tokens.clientToken ? { clientToken: tokens.clientToken } : {}),
    ...(tokens.clientManageToken ? { clientManageToken: tokens.clientManageToken } : {})
  };
}

export function applyVariationApproval(
  variation: ProjectVariation,
  approval: NonNullable<ProjectVariation['approvedBy']>,
  nowIso: string = approval.approvedAt
): ProjectVariation {
  return {
    ...variation,
    status: 'approved',
    approvedAt: approval.approvedAt,
    approvedBy: { ...approval, version: variationVersion(variation) },
    viewedAt: variation.viewedAt || approval.approvedAt,
    updatedAt: nowIso
  };
}

export function applyVariationDecline(
  variation: ProjectVariation,
  decline: {
    name?: string;
    email?: string;
    reason?: string;
    ipAddress?: string;
    declinedAt: string;
  }
): ProjectVariation {
  return {
    ...variation,
    status: 'declined',
    declinedAt: decline.declinedAt,
    declinedByName: decline.name || undefined,
    declinedByEmail: decline.email || undefined,
    declinedReason: decline.reason || undefined,
    declinedIpAddress: decline.ipAddress || undefined,
    updatedAt: decline.declinedAt
  };
}

/** Latest edition of each variation (group). */
export function latestVariationEditions(variations: ProjectVariation[]): ProjectVariation[] {
  const byGroup = new Map<string, ProjectVariation>();
  for (const variation of variations || []) {
    const key = variationGroupId(variation);
    const current = byGroup.get(key);
    if (!current || variationVersion(variation) >= variationVersion(current)) {
      byGroup.set(key, variation);
    }
  }
  return Array.from(byGroup.values());
}

/**
 * Approved variations that add to the job value. Each variation uses its latest
 * approved edition, so approving v2 replaces v1 without counting both.
 */
export function approvedVariationEditions(variations: ProjectVariation[]): ProjectVariation[] {
  const byGroup = new Map<string, ProjectVariation>();
  for (const variation of variations || []) {
    if (normalizeVariationStatus(variation.status) !== 'approved') continue;
    const key = variationGroupId(variation);
    const current = byGroup.get(key);
    if (!current || variationVersion(variation) > variationVersion(current)) {
      byGroup.set(key, variation);
    }
  }
  return Array.from(byGroup.values());
}

export function approvedVariationSummary(
  project: Pick<Project, 'variations'> | ProjectVariation[] | undefined,
  fallbackGstPercent = 15
): { records: ProjectVariation[]; totals: VariationTotals } {
  const variations = Array.isArray(project) ? project : project?.variations || [];
  const records = approvedVariationEditions(variations);
  const totals = records.reduce<VariationTotals>(
    (sum, variation) => {
      const row = variationTotals(variation, fallbackGstPercent);
      return {
        subtotalExGst: roundCostNZD(sum.subtotalExGst + row.subtotalExGst),
        gstPercent: row.gstPercent,
        gstNZD: roundCostNZD(sum.gstNZD + row.gstNZD),
        totalIncGstNZD: roundCostNZD(sum.totalIncGstNZD + row.totalIncGstNZD)
      };
    },
    { subtotalExGst: 0, gstPercent: fallbackGstPercent, gstNZD: 0, totalIncGstNZD: 0 }
  );
  return { records, totals };
}

export function approvedVariationsAmountExGst(project?: Pick<Project, 'variations'>): number {
  return approvedVariationSummary(project).totals.subtotalExGst;
}

/** Client link tokens follow the same pattern as client quote links. */
export function generateVariationToken(variationId: string, version: number): string {
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  const suffix = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `var_${variationId.replace(/[^a-zA-Z0-9]/g, '')}_v${version}_${suffix}`;
}

export function generateVariationManageToken(variationId: string, version: number): string {
  return generateVariationToken(variationId, version).replace(/^var_/, 'varmgr_');
}

export function variationClientUrl(variation: ProjectVariation, origin: string): string {
  const token = variation.clientToken || '';
  return `${origin}/?variationId=${encodeURIComponent(variation.id)}&token=${encodeURIComponent(token)}`;
}
