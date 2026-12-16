import type {
  AcceptedQuoteLine,
  AcceptedQuoteSnapshot,
  ActivityLogItem,
  JobChecklistItem,
  Project,
  Quote
} from '../types/crm';
import { formatNZD } from './formatters';

export const ACCEPTED_JOB_START_CHECKLIST: Array<
  Pick<JobChecklistItem, 'id' | 'label' | 'category' | 'notes' | 'required'>
> = [
  {
    id: 'start-access',
    label: 'Confirm site access, scaffold and edge protection',
    category: 'Pre-Start',
    notes: 'Confirm access route, parking, scaffold handover and fall protection.',
    required: true
  },
  {
    id: 'start-delivery',
    label: 'Confirm delivery method, coil allocation and dates',
    category: 'Pre-Start',
    notes: 'Check the delivery method, roll-form date and coil allocation.',
    required: true
  },
  {
    id: 'start-measure-order',
    label: 'Lock roof measure, flashings and order pack',
    category: 'Pre-Start',
    notes: 'Confirm the model revision and current order pack match the accepted quote.',
    required: true
  },
  {
    id: 'start-po',
    label: 'Raise supplier purchase order and check deposit',
    category: 'Pre-Start',
    notes: 'Issue the material PO and confirm the deposit is covered.',
    required: true
  },
  {
    id: 'start-sales-order',
    label: 'Raise sales order and confirm payment schedule',
    category: 'Pre-Start',
    notes: 'Issue the sales order from the accepted quote and payment schedule.',
    required: true
  },
  {
    id: 'start-crew',
    label: 'Book install crew and confirm start date',
    category: 'Pre-Start',
    notes: 'Assign the crew and confirm the install window with the client.',
    required: true
  }
];

const STAGE_ORDER = [
  'enquiry_measure',
  'quoting',
  'quote_sent',
  'pre_start',
  'active_onsite',
  'qa_snagging',
  'completed'
] as const;

function finiteNumber(value: unknown): number | undefined {
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Selling lines only. Cost, markup and margin are never copied to the job card. */
export function extractAcceptedQuoteLines(quote: Quote): AcceptedQuoteLine[] {
  const lines: AcceptedQuoteLine[] = [];
  const add = (line: AcceptedQuoteLine) => {
    if (line.description && Number.isFinite(line.totalNZD)) lines.push(line);
  };

  const rows = Array.isArray(quote.spreadsheetRows) && quote.spreadsheetRows.length
    ? quote.spreadsheetRows
    : quote.quoteRows || [];
  const sections = Array.isArray(quote.spreadsheetSections) && quote.spreadsheetSections.length
    ? quote.spreadsheetSections
    : quote.quoteSections || [];
  const sectionTitle = new Map(sections.map((section) => [section.id, section.title]));

  if (rows.length > 0) {
    for (const row of rows) {
      add({
        ...(sectionTitle.get(row.sectionId) ? { section: sectionTitle.get(row.sectionId) } : {}),
        description: text(row.description) || 'Quote line',
        ...(finiteNumber(row.quantity) !== undefined ? { quantity: Number(row.quantity) } : {}),
        ...(text(row.unit) ? { unit: text(row.unit) } : {}),
        totalNZD: finiteNumber(row.totalNZD) ?? 0
      });
      if (lines.length >= 200) break;
    }
  }

  if (lines.length === 0 && Array.isArray(quote.items) && quote.items.length > 0) {
    for (const item of quote.items) {
      add({
        description: text(item.description) || 'Quote line',
        quantity: Number(item.quantity) || 0,
        unit: text(item.unit),
        totalNZD: finiteNumber(item.totalNZD) ?? 0
      });
    }
  }

  if (lines.length === 0 && Array.isArray(quote.scopeZones) && quote.scopeZones.length > 0) {
    for (const zone of quote.scopeZones) {
      add({
        section: zone.application === 'Wall Cladding' ? 'Wall cladding' : 'Roofing',
        description: text(zone.title) || text(zone.profile) || 'Roof zone',
        quantity: Number(zone.areaM2) || 0,
        unit: 'm²',
        totalNZD: finiteNumber(zone.totalNZD) ?? 0
      });
    }
  }

  if (lines.length === 0) {
    for (const flashing of quote.flashings || []) {
      add({
        section: 'Flashings',
        description: text(flashing.name) || 'Flashing',
        quantity: Number(flashing.lengthLm) || 0,
        unit: 'lm',
        totalNZD: finiteNumber(flashing.totalNZD) ?? 0
      });
    }
    for (const item of quote.hardwareItems || []) {
      add({
        section: 'Hardware & underlay',
        description: text(item.name) || 'Hardware item',
        quantity: Number(item.quantity) || 0,
        unit: text(item.unit),
        totalNZD: finiteNumber(item.totalNZD) ?? 0
      });
    }
    for (const item of quote.freightItems || []) {
      add({
        section: 'Freight',
        description: text(item.description) || 'Freight',
        quantity: Number(item.quantity) || 0,
        unit: text(item.unit),
        totalNZD: finiteNumber(item.totalNZD) ?? 0
      });
    }
    for (const item of quote.labourItems || []) {
      add({
        section: 'Labour',
        description: text(item.title) || 'Labour',
        quantity: Number(item.quantity) || 0,
        unit: 'ea',
        totalNZD: finiteNumber(item.totalNZD) ?? 0
      });
    }
  }

  return lines;
}

export function buildAcceptedQuoteSnapshot(quote: Quote): AcceptedQuoteSnapshot {
  const subtotal = finiteNumber(quote.subtotalNZD);
  return {
    quoteId: quote.id,
    quoteNumber: quote.quoteNumber,
    version: Number(quote.version) || 1,
    totalNZD: Number(quote.totalNZD) || 0,
    ...(subtotal !== undefined ? { subtotalNZD: subtotal } : {}),
    ...(quote.acceptedBy?.timestamp
      ? { acceptedAt: quote.acceptedBy.timestamp }
      : quote.signedAt
        ? { acceptedAt: quote.signedAt }
        : {}),
    ...(quote.acceptedBy?.name || quote.clientName
      ? { acceptedByName: quote.acceptedBy?.name || quote.clientName }
      : {}),
    lines: extractAcceptedQuoteLines(quote)
  };
}

function startChecklistFor(existing: JobChecklistItem[]): JobChecklistItem[] {
  const seen = new Set(existing.map((item) => item.id));
  const next = [...existing];
  for (const item of ACCEPTED_JOB_START_CHECKLIST) {
    if (seen.has(item.id)) continue;
    next.push({ ...item, status: 'pending', completed: false });
  }
  return next;
}

/**
 * Opens the live job card when a quote is accepted.
 *
 * - Moves an early-stage job to Pre-Start. A job already further along stays put.
 * - Copies client details, site address and the accepted quote scope and value.
 * - Adds the start checklist without overwriting items already touched.
 * - Logs one job activity entry, so staff see the job opened by itself.
 *
 * Safe to call again: the checklist and activity use stable ids.
 */
export function openLiveJobCardOnAcceptance(
  project: Project,
  quote: Quote,
  opts?: { openedAt?: string; source?: 'client_link' | 'staff' }
): Project {
  if (quote.status !== 'accepted') return project;

  const openedAt =
    opts?.openedAt || quote.acceptedBy?.timestamp || new Date().toISOString();
  const currentStage = project.jobStage || 'enquiry_measure';
  const currentIndex = STAGE_ORDER.indexOf(currentStage as (typeof STAGE_ORDER)[number]);
  const preStartIndex = STAGE_ORDER.indexOf('pre_start');
  const jobStage =
    currentIndex < 0 || currentIndex < preStartIndex ? 'pre_start' : currentStage;
  const status =
    project.status === 'completed' || project.status === 'on_hold'
      ? project.status
      : jobStage === 'pre_start'
        ? 'pre_construction'
        : project.status;

  const snapshot = buildAcceptedQuoteSnapshot(quote);
  const checklist = startChecklistFor(project.customChecklist || []);
  const activityId = `auto-job-open-${quote.id}`;
  const existingFeed = project.activityFeed || [];
  const hasActivity = existingFeed.some((entry) => entry.id === activityId);
  const acceptedBy =
    quote.acceptedBy?.name || quote.clientName || project.clientName || 'the client';
  const activity: ActivityLogItem = {
    id: activityId,
    entityId: project.id,
    entityType: 'project',
    type: 'status_change',
    title: 'Job opened live from accepted quote',
    details: `Quote ${quote.quoteNumber}${
      quote.version && quote.version > 1 ? ` v${quote.version}.0` : ''
    } accepted by ${acceptedBy}${
      opts?.source === 'client_link' ? ' on the secure client link' : ''
    } for ${formatNZD(snapshot.totalNZD)} inc GST. The job moved to Pre-Start with a start checklist.`,
    author: 'Apex automation',
    timestamp: openedAt.replace('T', ' ').slice(0, 16)
  };
  const activityFeed = hasActivity ? existingFeed : [activity, ...existingFeed];

  const clientName = text(quote.clientName) || project.clientName;
  const clientEmail = text(quote.clientEmail) || project.clientEmail;
  const clientPhone = text(quote.clientPhone) || project.clientPhone;
  const siteAddress = text(quote.siteAddress) || project.siteAddress;
  const contractValueNZD = Number(quote.totalNZD) || project.contractValueNZD;
  const snapshotKey = JSON.stringify(snapshot);
  const currentSnapshotKey = project.acceptedQuoteSnapshot
    ? JSON.stringify(project.acceptedQuoteSnapshot)
    : '';

  const changed =
    project.jobStage !== jobStage ||
    project.status !== status ||
    project.clientName !== clientName ||
    project.clientEmail !== clientEmail ||
    project.clientPhone !== clientPhone ||
    project.siteAddress !== siteAddress ||
    project.currentAcceptedQuoteId !== quote.id ||
    project.contractValueNZD !== contractValueNZD ||
    !project.clientAccountActivated ||
    checklist.length !== (project.customChecklist || []).length ||
    !hasActivity ||
    currentSnapshotKey !== snapshotKey;

  if (!changed) return project;

  return {
    ...project,
    clientName,
    clientEmail,
    ...(clientPhone ? { clientPhone } : {}),
    siteAddress,
    ...(quote.title && !project.title ? { title: quote.title } : {}),
    jobStage,
    status,
    currentAcceptedQuoteId: quote.id,
    contractValueNZD,
    clientAccountActivated: true,
    acceptedQuoteSnapshot: snapshot,
    customChecklist: checklist,
    activityFeed
  };
}

/** True when the project carries the automatic live-job opening record. */
export function hasLiveJobOpenedActivity(project: Project): boolean {
  return (project.activityFeed || []).some((entry) =>
    entry.id.startsWith('auto-job-open-')
  );
}

/**
 * Builds the live job card when an accepted quote has no saved project yet.
 * Existing projects keep their number and data; this is only the create path.
 */
export function createProjectFromAcceptedQuote(
  quote: Quote,
  opts?: { openedAt?: string; source?: 'client_link' | 'staff' }
): Project {
  if (quote.status !== 'accepted') {
    throw new Error('Only an accepted quote can open a live job card.');
  }
  const openedAt = opts?.openedAt || quote.acceptedBy?.timestamp || new Date().toISOString();
  const base = {
    id: quote.projectId || 'proj-auto',
    projectNumber: 'ARCH-PROJ-AUTO',
    title: quote.title || `${quote.siteAddress || 'Roofing'} job`,
    clientName: quote.clientName || 'Client',
    clientEmail: quote.clientEmail || '',
    architect: quote.architect || 'Archtech Architectural Studio',
    headContractor: 'Macrennie Commercial',
    siteAddress: quote.siteAddress || 'Site address to confirm',
    region: 'Auckland',
    roofAreaM2: quote.roofAreaM2,
    profile: quote.profile,
    material: quote.material,
    colorName: quote.colorName,
    windZone: quote.windZone,
    exposureZone: quote.exposureZone,
    contractValueNZD: Number(quote.totalNZD) || 0,
    startDate: openedAt.slice(0, 10),
    targetCompletionDate: quote.validUntil || openedAt.slice(0, 10),
    progressPercent: 5,
    status: 'pre_construction',
    milestones: [],
    photos: [],
    variations: [],
    clientAccountActivated: true,
    currentAcceptedQuoteId: quote.id
  } as unknown as Project;
  return openLiveJobCardOnAcceptance(base, quote, {
    openedAt,
    source: opts?.source || 'staff'
  });
}
