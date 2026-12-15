import { Quote, QuoteStatus, QuoteAuditEntry, MasterPricingCatalogue, RoofingProfile, CoilMaterial, Project } from '../types/crm';
import { regenerateQuoteVersionWithMatrix } from './pricingMatrix';
import { calculateValidityDate, getCommercialSettings } from '../lib/commercial';
import { addCalendarDaysIso, normalizeFollowUpDays } from './quoteFollowUp';

/**
 * Calculates the validity date from issueDate, using the company's validity days
 * (Commercial settings). Defaults to 30 days.
 */
export function calculateQuoteValidUntil(issueDateStr?: string): string {
  return calculateValidityDate(issueDateStr);
}

/**
 * Checks if an open quote has surpassed its 30-day validity window
 */
export function isQuoteExpired(quote: Quote): boolean {
  // Accepted, declined, superseded, or cancelled quotes have definitive non-expired terminal states
  if (['accepted', 'superseded', 'cancelled', 'declined'].includes(quote.status)) {
    return false;
  }
  
  const expiryDate = quote.validUntil || quote.expiresAt;
  if (!expiryDate) return false;
  
  const expiryTime = new Date(expiryDate).getTime() + 24 * 60 * 60 * 1000 - 1; // End of expiry day
  return Date.now() > expiryTime;
}

/**
 * Returns effective status, automatically resolving open quotes past 30 days as 'expired'
 */
export function getEffectiveQuoteStatus(quote: Quote): QuoteStatus {
  if (['accepted', 'superseded', 'cancelled', 'declined'].includes(quote.status)) {
    return quote.status;
  }
  if (isQuoteExpired(quote)) {
    return 'expired';
  }
  if (quote.status === 'viewed_by_client') {
    return 'viewed';
  }
  return quote.status;
}

/**
 * Returns integer days remaining until expiry (positive if valid, negative if expired)
 */
export function getDaysUntilExpiry(quote: Quote): number {
  const expiryDate = quote.validUntil || quote.expiresAt;
  if (!expiryDate) return getCommercialSettings().quoteValidityDays;
  const expiryTime = new Date(expiryDate).getTime();
  const diffMs = expiryTime - Date.now();
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

/**
 * Generates a unique client link token from a cryptographic random source.
 * The token is the only secret that protects a shared quote.
 */
export function generateClientQuoteToken(quoteId: string, version: number): string {
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const randomSuffix = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `sec_${quoteId.replace(/[^a-zA-Z0-9]/g, '')}_v${version}_${randomSuffix}`;
}

/**
 * Generates the staff-only key that allows a published quote copy to change.
 * The client link never carries this key.
 */
export function generateQuoteManageToken(quoteId: string, version: number): string {
  const bytes = new Uint8Array(32);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const randomSuffix = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `mg_${quoteId.replace(/[^a-zA-Z0-9]/g, '')}_v${version}_${randomSuffix}`;
}

/** Adds a staff-only update key when a quote does not have one yet. */
export function ensureQuoteManageToken(quote: Quote): Quote {
  if (quote.clientManageToken) return quote;
  return {
    ...quote,
    clientManageToken: generateQuoteManageToken(quote.id, quote.version || 1)
  };
}

/**
 * Immutability check: Price matrix updates apply ONLY to open quotes. NEVER to accepted quotes.
 */
export function canApplyPriceMatrix(quote: Quote): boolean {
  const eff = getEffectiveQuoteStatus(quote);
  return ['draft', 'sent', 'viewed', 'viewed_by_client', 'expired'].includes(eff) && !quote.isLocked;
}

/**
 * Creates a brand new immutable version of a quote (v+1) and marks previous version Superseded
 */
export function createNewQuoteVersion(
  previousQuote: Quote,
  reason: string,
  actor: string = 'Marcus Kuhtze (Staff)',
  changes?: Partial<Quote>
): { newQuote: Quote; updatedPreviousQuote: Quote } {
  const nowIso = new Date().toISOString();
  const todayDate = nowIso.split('T')[0];
  const currentVersion = previousQuote.version || 1;
  const nextVersion = currentVersion + 1;
  
  // Base quote number (strip any existing -v1, -v2 suffix)
  const baseNumber = previousQuote.baseQuoteNumber || previousQuote.quoteNumber.replace(/-v\d+.*$/, '');
  const newQuoteNumber = `${baseNumber}-v${nextVersion}`;
  const newQuoteId = `q-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

  const auditEntrySuper: QuoteAuditEntry = {
    id: `aud-${Date.now()}-sup`,
    timestamp: nowIso,
    action: 'superseded',
    actor,
    actorType: 'staff',
    details: `Superseded by Version ${nextVersion} (${newQuoteNumber}). Reason: ${reason}`,
    versionNumber: currentVersion
  };

  const updatedPreviousQuote: Quote = {
    ...previousQuote,
    status: 'superseded',
    isLocked: true,
    supersededById: newQuoteId,
    supersededAt: todayDate,
    supersededReason: reason,
    auditTrail: [auditEntrySuper, ...(previousQuote.auditTrail || [])]
  };

  const auditEntryCreated: QuoteAuditEntry = {
    id: `aud-${Date.now()}-crt`,
    timestamp: nowIso,
    action: 'created',
    actor,
    actorType: 'staff',
    details: `Version ${nextVersion} created from ${previousQuote.quoteNumber}. ${reason}`,
    versionNumber: nextVersion
  };

  const validUntil = calculateQuoteValidUntil(todayDate);

  const newQuote: Quote = {
    ...previousQuote,
    ...changes,
    id: newQuoteId,
    quoteNumber: newQuoteNumber,
    baseQuoteNumber: baseNumber,
    version: nextVersion,
    versionLabel: `v${nextVersion}.0`,
    revision: `Rev ${String.fromCharCode(64 + nextVersion)}`,
    status: 'sent',
    isLocked: false,
    issueDate: todayDate,
    validUntil,
    createdAt: todayDate,
    expiresAt: validUntil,
    clientToken: generateClientQuoteToken(newQuoteId, nextVersion),
    supersedesId:
      previousQuote.status === 'draft' || previousQuote.status === 'superseded'
        ? previousQuote.supersedesId || previousQuote.id
        : previousQuote.id,
    supersededById: undefined,
    supersededAt: undefined,
    supersededReason: undefined,
    clientSignature: undefined,
    signedAt: undefined,
    acceptedBy: undefined,
    declinedReason: undefined,
    clientAmendmentRequest: undefined,
    sentAt: nowIso,
    followUpDays: normalizeFollowUpDays(previousQuote.followUpDays),
    followUpDueDate: addCalendarDaysIso(
      todayDate,
      normalizeFollowUpDays(previousQuote.followUpDays)
    ),
    followUpOwner: previousQuote.followUpOwner,
    nextAction: previousQuote.nextAction,
    lastContactAt: undefined,
    lastContactNote: undefined,
    clientReplies: undefined,
    auditTrail: [auditEntryCreated, ...(previousQuote.auditTrail || [])]
  };

  return { newQuote, updatedPreviousQuote };
}

/**
 * Re-prices eligible open quote line items against current Master Matrix Pricing
 */
/**
 * Creates the next numbered quote as a draft. The currently issued version
 * stays untouched and keeps its live client link until the draft is issued.
 */
export function createDraftRevisionFromIssuedQuote(
  previousQuote: Quote,
  reason: string,
  actor: string = 'Marcus Kuhtze (Staff)',
  changes?: Partial<Quote>
): Quote {
  const nowIso = new Date().toISOString();
  const todayDate = nowIso.split('T')[0];
  const currentVersion = previousQuote.version || 1;
  const nextVersion = currentVersion + 1;
  const baseNumber = previousQuote.baseQuoteNumber || previousQuote.quoteNumber.replace(/-v\d+.*$/, '');
  const newQuoteNumber = `${baseNumber}-v${nextVersion}`;
  const newQuoteId = `q-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const expiresAt = calculateQuoteValidUntil(todayDate);

  const auditEntry: QuoteAuditEntry = {
    id: `aud-${Date.now()}-drf`,
    timestamp: nowIso,
    action: 'created',
    actor,
    actorType: 'staff',
    details: `Draft Version ${nextVersion} created from ${previousQuote.quoteNumber}. ${reason}`,
    versionNumber: nextVersion
  };

  return {
    ...previousQuote,
    ...changes,
    id: newQuoteId,
    quoteNumber: newQuoteNumber,
    baseQuoteNumber: baseNumber,
    version: nextVersion,
    versionLabel: `v${nextVersion}.0`,
    revision: `Rev ${String.fromCharCode(64 + nextVersion)}`,
    status: 'draft',
    isLocked: false,
    issueDate: undefined,
    validUntil: undefined,
    createdAt: todayDate,
    expiresAt,
    clientToken: undefined,
    supersedesId:
      previousQuote.status === 'draft' || previousQuote.status === 'superseded'
        ? previousQuote.supersedesId || previousQuote.id
        : previousQuote.id,
    supersededById: undefined,
    supersededAt: undefined,
    supersededReason: undefined,
    clientSignature: undefined,
    signedAt: undefined,
    acceptedBy: undefined,
    declinedReason: undefined,
    clientAmendmentRequest: undefined,
    sentAt: undefined,
    followUpDays: normalizeFollowUpDays(previousQuote.followUpDays),
    followUpDueDate: undefined,
    followUpOwner: previousQuote.followUpOwner,
    nextAction: previousQuote.nextAction,
    lastContactAt: undefined,
    lastContactNote: undefined,
    clientReplies: undefined,
    auditTrail: [auditEntry, ...(previousQuote.auditTrail || [])]
  };
}

export function recalculateQuoteWithMatrix(
  quote: Quote,
  catalogue: MasterPricingCatalogue,
  actor: string = 'Staff (Price Matrix Engine)'
): { newQuote: Quote; updatedPreviousQuote?: Quote } {
  if (!canApplyPriceMatrix(quote)) {
    throw new Error('Price matrix updates can only be applied to open quotes (Sent, Viewed, Expired). Accepted quotes are legally locked.');
  }

  return regenerateQuoteVersionWithMatrix({
    previousQuote: quote,
    reason: `Price matrix schedule refreshed (${new Date().toISOString().slice(0, 10)}). Rates re-calculated from the shared rate source.`,
    actor
  });
}

/**
 * Auto-recalculates a new version when switching profile or material while keeping exact quantities identical
 */
export function switchQuoteMaterialAndProfile(
  quote: Quote,
  targetProfile: RoofingProfile,
  targetMaterial: CoilMaterial,
  catalogue: MasterPricingCatalogue,
  targetColor: string = quote.colorName || 'FlaxPod',
  actor: string = 'Marcus Kuhtze (Staff)'
): { newQuote: Quote; updatedPreviousQuote: Quote } {
  if (!canApplyPriceMatrix(quote)) {
    throw new Error('Price matrix updates can only be applied to open quotes. Accepted quotes are legally locked.');
  }

  const reason = `Specification updated to ${targetProfile} in ${targetMaterial} (${targetColor}). Quantities preserved (${quote.roofAreaM2} m²). Rates recalculated from the shared rate source.`;

  return regenerateQuoteVersionWithMatrix({
    previousQuote: quote,
    targetProfile,
    targetMaterial,
    targetColor,
    reason,
    actor
  });
}

/**
 * Handles client acceptance of a quote, locking it and producing an audit entry
 */
export function acceptQuoteByClient(
  quote: Quote,
  clientName: string,
  clientEmail: string,
  notes?: string,
  project?: Project,
  context?: { ipAddress?: string }
): { updatedQuote: Quote; updatedProject: Project } {
  if (isQuoteExpired(quote)) {
    const days = getCommercialSettings().quoteValidityDays;
    throw new Error(`Quote has passed its ${days}-day validity window and is expired. Please request current pricing.`);
  }

  const nowIso = new Date().toISOString();
  const ipAddress = context?.ipAddress?.trim() || undefined;
  const auditEntry: QuoteAuditEntry = {
    id: `aud-${Date.now()}-acc`,
    timestamp: nowIso,
    action: 'accepted',
    actor: `${clientName} (Client)`,
    actorType: 'client',
    details: `Quote ${quote.quoteNumber} (Version ${quote.version || 1}) digitally accepted for $${quote.totalNZD.toLocaleString('en-NZ', { minimumFractionDigits: 2 })} NZD. Quote locked.`,
    versionNumber: quote.version || 1,
    ...(ipAddress ? { ipAddress } : {})
  };

  const updatedQuote: Quote = {
    ...quote,
    status: 'accepted',
    isLocked: true,
    clientSignature: clientName,
    signedAt: nowIso.split('T')[0],
    acceptedBy: {
      name: clientName,
      email: clientEmail,
      timestamp: nowIso,
      ...(ipAddress ? { ipAddress } : {}),
      notes
    },
    auditTrail: [auditEntry, ...(quote.auditTrail || [])]
  };

  const updatedProject: Project = project ? {
    ...project,
    contractValueNZD: quote.totalNZD,
    currentAcceptedQuoteId: quote.id,
    clientAccountActivated: true
  } : ({
    id: quote.projectId || 'proj-auto',
    projectNumber: 'ARCH-PROJ-AUTO',
    title: quote.title,
    clientName: clientName,
    clientEmail: clientEmail,
    architect: quote.architect || 'Archtech Architectural Studio',
    headContractor: 'Macrennie Commercial',
    siteAddress: quote.siteAddress || 'Site Address',
    region: 'Auckland',
    roofAreaM2: quote.roofAreaM2,
    profile: quote.profile,
    material: quote.material,
    colorName: quote.colorName,
    windZone: quote.windZone,
    exposureZone: quote.exposureZone,
    contractValueNZD: quote.totalNZD,
    startDate: nowIso.split('T')[0],
    targetCompletionDate: calculateQuoteValidUntil(nowIso.split('T')[0]),
    progressPercent: 5,
    status: 'pre_construction',
    milestones: [],
    photos: [],
    variations: [],
    clientAccountActivated: true,
    currentAcceptedQuoteId: quote.id
  } as unknown as Project);

  return { updatedQuote, updatedProject };
}
