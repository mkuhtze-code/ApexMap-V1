import type { Project, ProjectVariation, VariationApprovalRecord, VariationLineItem } from '../types/crm';
import {
  variationGroupId,
  variationLabel,
  variationTotals,
  variationVersion,
  type VariationDisplayStatus
} from './variations';

/**
 * Client-safe variation data. Fields are chosen one by one so internal cost,
 * margin, notes or pricing data can never reach the client link.
 */
export interface ClientVariationView {
  id: string;
  groupId: string;
  variationNumber: string;
  label: string;
  version: number;
  title: string;
  description: string;
  reason: string;
  clientName: string;
  siteAddress: string;
  status: VariationDisplayStatus;
  lines: VariationLineItem[];
  subtotalExGst: number;
  gstPercent: number;
  gstNZD: number;
  totalIncGstNZD: number;
  requestedAt: string;
  sentAt?: string;
  viewedAt?: string;
  approvedAt?: string;
  approvedBy?: VariationApprovalRecord;
  declinedAt?: string;
  declinedByName?: string;
  declinedByEmail?: string;
  declinedReason?: string;
  declinedIpAddress?: string;
}

export interface SharedClientVariation {
  variation: ClientVariationView;
  publishedAt: string;
  updatedAt: string;
  expiresAt: string;
  supersededAt?: string;
  supersededByVariationId?: string;
  supersededByLabel?: string;
}

export interface ClientVariationStatus {
  id: string;
  groupId: string;
  version: number;
  label: string;
  status: VariationDisplayStatus;
  viewedAt?: string;
  approvedAt?: string;
  approvedBy?: VariationApprovalRecord;
  declinedAt?: string;
  declinedByName?: string;
  declinedByEmail?: string;
  declinedReason?: string;
  declinedIpAddress?: string;
  supersededAt?: string;
  supersededByVariationId?: string;
  supersededByLabel?: string;
  updatedAt: string;
}

export function buildClientVariation(
  variation: ProjectVariation,
  project?: Pick<Project, 'clientName' | 'siteAddress'>,
  fallbackGstPercent = 15
): ClientVariationView {
  const status =
    variation.status === 'approved' || variation.status === 'declined' ? variation.status : 'sent';
  const totals = variationTotals(variation, fallbackGstPercent);
  const lines = (variation.lines || []).map((line) => ({
    id: line.id,
    description: line.description,
    quantity: line.quantity,
    unit: line.unit,
    rateNZD: line.rateNZD,
    totalNZD: line.kind === 'remove' ? -Math.abs(line.totalNZD) : Math.abs(line.totalNZD),
    kind: line.kind
  }));
  return {
    id: variation.id,
    groupId: variationGroupId(variation),
    variationNumber: variation.variationNumber || 'VO-DRAFT',
    label: variationLabel(variation),
    version: variationVersion(variation),
    title: variation.title,
    description: variation.description || '',
    reason: variation.reason || '',
    clientName: project?.clientName || '',
    siteAddress: project?.siteAddress || '',
    status,
    lines,
    subtotalExGst: totals.subtotalExGst,
    gstPercent: totals.gstPercent,
    gstNZD: totals.gstNZD,
    totalIncGstNZD: totals.totalIncGstNZD,
    requestedAt: variation.requestedAt,
    ...(variation.sentAt ? { sentAt: variation.sentAt } : {}),
    ...(variation.viewedAt ? { viewedAt: variation.viewedAt } : {}),
    ...(variation.approvedAt ? { approvedAt: variation.approvedAt } : {}),
    ...(variation.approvedBy ? { approvedBy: variation.approvedBy } : {}),
    ...(variation.declinedAt ? { declinedAt: variation.declinedAt } : {}),
    ...(variation.declinedByName ? { declinedByName: variation.declinedByName } : {}),
    ...(variation.declinedByEmail ? { declinedByEmail: variation.declinedByEmail } : {}),
    ...(variation.declinedReason ? { declinedReason: variation.declinedReason } : {}),
    ...(variation.declinedIpAddress ? { declinedIpAddress: variation.declinedIpAddress } : {})
  };
}

/** Stable fingerprint of what the client was sent. A change forces a new version. */
export function variationContentFingerprint(variation: ClientVariationView): string {
  return JSON.stringify({
    groupId: variation.groupId,
    variationNumber: variation.variationNumber,
    version: variation.version,
    title: variation.title,
    description: variation.description,
    reason: variation.reason,
    clientName: variation.clientName,
    siteAddress: variation.siteAddress,
    lines: variation.lines.map((line) => ({
      description: line.description,
      quantity: line.quantity,
      unit: line.unit,
      rateNZD: line.rateNZD,
      kind: line.kind
    })),
    subtotalExGst: variation.subtotalExGst,
    gstPercent: variation.gstPercent,
    gstNZD: variation.gstNZD,
    totalIncGstNZD: variation.totalIncGstNZD
  });
}

/** Fields staff copy back from the server status or a loaded client link. */
export function variationSyncFields(
  shared: SharedClientVariation | ClientVariationStatus
): Partial<ProjectVariation> {
  const v = 'variation' in shared ? shared.variation : shared;
  return {
    status: v.status,
    ...(v.viewedAt ? { viewedAt: v.viewedAt } : {}),
    ...(v.approvedAt ? { approvedAt: v.approvedAt } : {}),
    ...(v.approvedBy ? { approvedBy: v.approvedBy } : {}),
    ...(v.declinedAt ? { declinedAt: v.declinedAt } : {}),
    ...(v.declinedByName ? { declinedByName: v.declinedByName } : {}),
    ...(v.declinedByEmail ? { declinedByEmail: v.declinedByEmail } : {}),
    ...(v.declinedReason ? { declinedReason: v.declinedReason } : {}),
    ...(v.declinedIpAddress ? { declinedIpAddress: v.declinedIpAddress } : {}),
    ...(shared.supersededAt ? { supersededAt: shared.supersededAt } : {}),
    ...(shared.supersededByVariationId ? { supersededById: shared.supersededByVariationId } : {})
  };
}

/** Merge server client activity into local variation records. */
export function mergeVariationClientStatuses(
  variations: ProjectVariation[],
  statuses: ClientVariationStatus[]
): { changed: boolean; variations: ProjectVariation[] } {
  let changed = false;
  const byId = new Map(statuses.map((status) => [status.id, status]));
  const merged = variations.map((variation) => {
    const status = byId.get(variation.id);
    if (!status) return variation;
    const fields = variationSyncFields(status);
    const next: ProjectVariation = { ...variation, ...fields };
    const same =
      variation.status === next.status &&
      variation.approvedAt === next.approvedAt &&
      variation.declinedAt === next.declinedAt &&
      variation.viewedAt === next.viewedAt &&
      variation.approvedBy?.name === next.approvedBy?.name &&
      variation.approvedBy?.approvedAt === next.approvedBy?.approvedAt &&
      variation.declinedReason === next.declinedReason &&
      variation.supersededAt === next.supersededAt &&
      variation.supersededById === next.supersededById;
    if (!same) {
      changed = true;
      return next;
    }
    return variation;
  });
  return { changed, variations: merged };
}
