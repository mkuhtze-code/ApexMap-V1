import { Lead, Project, Quote } from '../types/crm';
import {
  calculateValidityDate,
  formatQuoteNumber,
  getCommercialSettings
} from '../lib/commercial';

function quoteSortTimestamp(quote: Quote): number {
  const raw = quote.signedAt || quote.issueDate || quote.createdAt || '';
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Returns quotes belonging to a specific project, newest/highest-version first.
 * Never steals a quote whose `projectId` is explicitly assigned to a different job.
 */
export function getQuotesForProject(quotes: Quote[], project?: Project): Quote[] {
  if (!project) return quotes;

  const clientLower = (project.clientName || '').trim().toLowerCase();
  const addressLower = (project.siteAddress || '').trim().toLowerCase();

  const matched = quotes.filter((q) => {
    if (q.projectId) {
      return q.projectId === project.id;
    }
    const qClient = (q.clientName || '').trim().toLowerCase();
    const qAddr = (q.siteAddress || '').trim().toLowerCase();
    const sameClient = Boolean(clientLower && qClient && qClient === clientLower);
    const sameAddr = Boolean(addressLower && qAddr && qAddr === addressLower);
    return sameClient && sameAddr;
  });

  return [...matched].sort((a, b) => {
    const aSuperseded = a.status === 'superseded' ? 1 : 0;
    const bSuperseded = b.status === 'superseded' ? 1 : 0;
    if (aSuperseded !== bSuperseded) return aSuperseded - bSuperseded;

    const verDiff = (b.version || 1) - (a.version || 1);
    if (verDiff !== 0) return verDiff;

    return quoteSortTimestamp(b) - quoteSortTimestamp(a);
  });
}

/**
 * Resolves the active quote for a given project.
 * If `project` is supplied and has no matching quotes, returns `undefined`
 * (never falls back to another job's quote).
 */
export function resolveProjectScopedQuote(
  quotes: Quote[],
  project?: Project,
  preferredQuoteId?: string
): Quote | undefined {
  if (project) {
    const projectQuotes = getQuotesForProject(quotes, project);
    if (preferredQuoteId) {
      const preferred = projectQuotes.find((q) => q.id === preferredQuoteId);
      if (preferred) return preferred;
    }
    return projectQuotes[0];
  }

  if (preferredQuoteId) {
    const preferred = quotes.find((q) => q.id === preferredQuoteId);
    if (preferred) return preferred;
  }
  return quotes[0];
}

function buildStableQuoteNumber(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 9000;
  }
  return formatQuoteNumber(getCommercialSettings().quoteNumberNext + Math.abs(hash));
}

/**
 * Builds a clean draft quote strictly bound to `project`.
 * Uses empty spreadsheet rows/sections so no another-job defaults leak in.
 */
export function buildBlankDraftQuoteForProject(
  project: Project,
  overrides?: Partial<Quote>
): Quote {
  const today = new Date().toISOString().split('T')[0];
  const validUntil = calculateValidityDate(today);
  const commercial = getCommercialSettings();
  const cleanId = `q-draft-${project.id}`;

  return {
    id: overrides?.id || cleanId,
    quoteNumber: overrides?.quoteNumber || buildStableQuoteNumber(project.id),
    projectId: project.id,
    title: project.title,
    clientName: project.clientName,
    clientEmail: project.clientEmail || '',
    clientPhone: project.clientPhone || '',
    architect: project.architect || '',
    siteAddress: project.siteAddress,
    region: project.region || 'Auckland',
    windZone: project.windZone || 'High',
    exposureZone: project.exposureZone || 'Zone C (Medium)',
    accessDifficulty: 'Two Storey Standard',
    category: project.category || 'New Residential Build',
    profile: project.profile || 'Archtech Super Seam 38mm',
    material: project.material || 'The Roofing Store MagnaFlow®',
    colorName: project.colorName || 'FlaxPod',
    roofAreaM2: project.roofAreaM2 || 0,
    status: 'draft',
    version: 1,
    revision: 'Rev A',
    createdAt: today,
    validUntil,
    expiresAt: validUntil,
    scopeZones: [],
    flashings: [],
    hardwareItems: [],
    freightItems: [],
    labourItems: [],
    upgrades: [],
    materialTotalNZD: 0,
    flashingsTotalNZD: 0,
    hardwareTotalNZD: 0,
    freightTotalNZD: 0,
    labourTotalNZD: 0,
    subtotalNZD: 0,
    costTotalNZD: 0,
    gstNZD: 0,
    totalNZD: 0,
    markupPercent: commercial.defaultMarkupPercent,
    marginPercent: commercial.defaultMarginPercent,
    notes: '',
    spreadsheetSections: [
      {
        id: `sec-1-${project.id}`,
        title: '1. Roof Envelope & Supply',
        colorTag: 'border-l-slate-700',
        sectionType: 'roof',
        defaultProfile: project.profile || 'Archtech Super Seam 38mm',
        defaultMaterial: project.material || 'The Roofing Store MagnaFlow®',
        defaultPanSizeMm: 450,
        totalM2: project.roofAreaM2 || 0
      }
    ],
    spreadsheetRows: [],
    quoteSections: [],
    quoteRows: [],
    ...overrides
  };
}

/**
 * Builds a clean draft quote strictly bound to a Lead enquiry.
 */
export function buildBlankDraftQuoteFromLead(lead: Lead): Quote {
  const today = new Date().toISOString().split('T')[0];
  const validUntil = calculateValidityDate(today);
  const commercial = getCommercialSettings();

  return {
    id: `q-lead-${lead.id}`,
    leadId: lead.id,
    quoteNumber: buildStableQuoteNumber(lead.id),
    title: lead.companyOrArchitect
      ? `${lead.clientName} — ${lead.companyOrArchitect}`
      : `${lead.clientName} Roofing Quote`,
    clientName: lead.clientName,
    clientEmail: lead.email || '',
    clientPhone: lead.phone || '',
    architect: lead.companyOrArchitect || '',
    siteAddress: lead.projectAddress,
    region: lead.region || 'Auckland',
    windZone: lead.windZone || 'High',
    exposureZone: lead.exposureZone || 'Zone C (Medium)',
    accessDifficulty: 'Two Storey Standard',
    category: lead.category || 'Architectural Bespoke',
    profile: lead.profilePreferred || 'Archtech Super Seam 38mm',
    material: lead.materialPreferred || 'The Roofing Store MagnaFlow®',
    colorName: 'FlaxPod',
    roofAreaM2: lead.roofAreaM2 || 0,
    status: 'draft',
    version: 1,
    revision: 'Rev A',
    createdAt: today,
    validUntil,
    expiresAt: validUntil,
    scopeZones: [],
    flashings: [],
    hardwareItems: [],
    freightItems: [],
    labourItems: [],
    upgrades: [],
    materialTotalNZD: 0,
    flashingsTotalNZD: 0,
    hardwareTotalNZD: 0,
    freightTotalNZD: 0,
    labourTotalNZD: 0,
    subtotalNZD: 0,
    costTotalNZD: 0,
    gstNZD: 0,
    totalNZD: 0,
    markupPercent: commercial.defaultMarkupPercent,
    marginPercent: commercial.defaultMarginPercent,
    notes: Array.isArray(lead.notes) ? lead.notes.join('\n') : '',
    spreadsheetSections: [
      {
        id: `sec-1-${lead.id}`,
        title: '1. Roof Envelope & Supply',
        colorTag: 'border-l-slate-700',
        sectionType: 'roof',
        defaultProfile: lead.profilePreferred || 'Archtech Super Seam 38mm',
        defaultMaterial: lead.materialPreferred || 'The Roofing Store MagnaFlow®',
        defaultPanSizeMm: 450,
        totalM2: lead.roofAreaM2 || 0
      }
    ],
    spreadsheetRows: [],
    quoteSections: [],
    quoteRows: []
  };
}
