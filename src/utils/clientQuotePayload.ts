import type { Project, Quote } from '../types/crm';

/**
 * The client portal only needs a small, client-safe part of a project.
 * Internal notes, time entries, activity feeds and unshared documents stay
 * on the staff device and are never written to the public quote store.
 */
export function buildClientProject(quote: Quote, source?: Project): Project {
  const today = new Date().toISOString().split('T')[0];
  const currentAcceptedQuoteId = source?.currentAcceptedQuoteId;
  const project: Project = {
    id: quote.projectId || source?.id || `proj-${quote.id}`,
    projectNumber: source?.projectNumber || 'ARCH-QUOTE',
    title: source?.title || quote.title || 'Roofing Proposal',
    clientName: quote.clientName,
    clientEmail: quote.clientEmail,
    clientPhone: quote.clientPhone,
    architect: quote.architect || source?.architect || 'Archtech Architectural Studio',
    headContractor: source?.headContractor || 'Macrennie Commercial',
    siteAddress: quote.siteAddress,
    region: quote.region,
    roofAreaM2: quote.roofAreaM2,
    profile: quote.profile,
    material: quote.material,
    colorName: quote.colorName,
    windZone: quote.windZone,
    exposureZone: quote.exposureZone,
    contractValueNZD:
      quote.status === 'accepted'
        ? quote.totalNZD
        : source?.contractValueNZD || quote.totalNZD,
    startDate: source?.startDate || today,
    targetCompletionDate: source?.targetCompletionDate || quote.validUntil || today,
    progressPercent: source?.progressPercent || 0,
    status: source?.status || 'pre_construction',
    milestones: source?.milestones || [],
    photos: source?.photos || [],
    variations: source?.variations || [],
    ps3Status: source?.ps3Status || 'pending',
    ...(source?.jobStage ? { jobStage: source.jobStage } : {}),
    ...(source?.visibilitySettings ? { visibilitySettings: source.visibilitySettings } : {}),
    ...(source?.invoices ? { invoices: source.invoices } : {}),
    ...(source?.portalMessages ? { portalMessages: source.portalMessages } : {}),
    ...(source?.colourConfirmedAt ? { colourConfirmedAt: source.colourConfirmedAt } : {}),
    ...(source?.colourConfirmationNote
      ? { colourConfirmationNote: source.colourConfirmationNote }
      : {}),
    ...(source?.publicProgressNotes
      ? {
          publicProgressNotes: source.publicProgressNotes.filter(
            (note) => note.isPublicToClient
          )
        }
      : {}),
    ...(source?.clientDocuments
      ? {
          clientDocuments: source.clientDocuments.filter(
            (document) => document.sharedWithClient
          )
        }
      : {}),
    ...(source?.leadId ? { leadId: source.leadId } : {}),
    ...(currentAcceptedQuoteId || quote.status === 'accepted'
      ? { currentAcceptedQuoteId: currentAcceptedQuoteId || quote.id }
      : {}),
    clientAccountActivated: Boolean(source?.clientAccountActivated) || quote.status === 'accepted'
  } as Project;

  return project;
}

/**
 * Keys that must never reach a client link. This covers cost, markup and
 * margin data on the quote, its sections, rows and line items.
 */
const CLIENT_HIDDEN_KEYS = new Set([
  'clientToken',
  'clientManageToken',
  'costTotalNZD',
  'materialCostNZD',
  'flashingsCostNZD',
  'hardwareCostNZD',
  'freightCostNZD',
  'labourCostNZD',
  'markupAmountNZD',
  'markupPercent',
  'marginPercent',
  'markupMode',
  'categoryMarkups',
  'unitCostNZD',
  'costNZD',
  'costPerUnitNZD',
  'internalNotes',
  'sentAt',
  'followUpDays',
  'followUpDueDate',
  'followUpOwner',
  'nextAction',
  'lastContactAt',
  'lastContactNote',
  'clientReplies'
]);

function stripHiddenKeys(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) stripHiddenKeys(item);
    return;
  }
  if (!value || typeof value !== 'object') return;

  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (CLIENT_HIDDEN_KEYS.has(key)) {
      delete record[key];
    } else {
      stripHiddenKeys(record[key]);
    }
  }
}

/**
 * Makes a quote safe to store and return through a client link.
 * Staff-only keys, cost, markup and margin fields are removed at every level.
 */
export function buildClientQuote(source: Quote): Quote {
  const quote = JSON.parse(JSON.stringify(source)) as Quote;
  stripHiddenKeys(quote);

  const clientActions = new Set([
    'created',
    'sent',
    'viewed',
    'accepted',
    'declined',
    'expired',
    'superseded',
    'amendment_requested',
    'pricing_requested'
  ]);

  quote.auditTrail = (quote.auditTrail || [])
    .filter((entry) => clientActions.has(entry.action))
    .map((entry) => ({
      id: entry.id,
      timestamp: entry.timestamp,
      action: entry.action,
      actor: entry.actorType === 'client' ? entry.actor : 'Archtech',
      actorType: entry.actorType,
      details: entry.details,
      versionNumber: entry.versionNumber,
      ...(entry.actorType === 'client' && entry.ipAddress
        ? { ipAddress: entry.ipAddress }
        : {})
    }));

  return quote;
}
