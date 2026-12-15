import type { CompanySettings } from './companySettings';
import { supabase } from './supabase';
import type { Project, Quote } from '../types/crm';
import type { HomeDashboard, HomeSource } from '../utils/homeDashboard';

const CACHE_KEY = 'archtech_home_dashboard_v1';

/**
 * Only the fields the server needs are sent in local/device mode. No totals or
 * reports are calculated here; the server builds every number.
 */
export function pickProjectForDashboard(project: Project): Project {
  return {
    id: project.id,
    projectNumber: project.projectNumber,
    title: project.title,
    clientName: project.clientName,
    siteAddress: project.siteAddress,
    contractValueNZD: project.contractValueNZD,
    startDate: project.startDate,
    targetCompletionDate: project.targetCompletionDate,
    status: project.status,
    jobStage: project.jobStage,
    installStartDate: project.installStartDate,
    deliveryDate: project.deliveryDate,
    estimatedCompletionDate: project.estimatedCompletionDate,
    currentAcceptedQuoteId: project.currentAcceptedQuoteId,
    invoices: project.invoices || [],
    variations: project.variations || [],
    timeEntries: project.timeEntries || [],
    jobCostEntries: project.jobCostEntries || [],
    materialOrders: project.materialOrders || [],
    salesOrders: project.salesOrders || [],
    fieldSchedule: project.fieldSchedule || []
  } as Project;
}

export function pickQuoteForDashboard(quote: Quote): Quote {
  return {
    id: quote.id,
    projectId: quote.projectId,
    quoteNumber: quote.quoteNumber,
    baseQuoteNumber: quote.baseQuoteNumber,
    version: quote.version,
    status: quote.status,
    clientName: quote.clientName,
    siteAddress: quote.siteAddress,
    subtotalNZD: quote.subtotalNZD,
    costTotalNZD: quote.costTotalNZD,
    totalNZD: quote.totalNZD,
    issueDate: quote.issueDate,
    validUntil: quote.validUntil,
    sentAt: quote.sentAt,
    createdAt: quote.createdAt,
    followUpDays: quote.followUpDays,
    followUpDueDate: quote.followUpDueDate,
    nextAction: quote.nextAction,
    lastContactAt: quote.lastContactAt,
    acceptedBy: quote.acceptedBy,
    signedAt: quote.signedAt,
    declinedReason: quote.declinedReason,
    auditTrail: (quote.auditTrail || []).map((entry) => ({
      id: entry.id,
      timestamp: entry.timestamp,
      action: entry.action,
      actor: '',
      actorType: 'system' as const,
      details: '',
      versionNumber: entry.versionNumber
    })),
    clientReplies: (quote.clientReplies || []).map((reply) => ({
      id: reply.id,
      kind: reply.kind,
      message: '',
      createdAt: reply.createdAt,
      version: reply.version
    }))
  } as unknown as Quote;
}

function pickSettingsForDashboard(settings: CompanySettings): Partial<CompanySettings> {
  return {
    commercial: { gstPercent: settings.commercial.gstPercent } as CompanySettings['commercial'],
    toolSettings: settings.toolSettings
  } as Partial<CompanySettings>;
}

export function readCachedHomeDashboard(): HomeDashboard | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { dashboard?: HomeDashboard };
    const dashboard = parsed?.dashboard;
    if (!dashboard || typeof dashboard.asAt !== 'string' || !dashboard.pipeline) return null;
    return dashboard;
  } catch {
    return null;
  }
}

export function writeCachedHomeDashboard(dashboard: HomeDashboard): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ dashboard, cachedAt: new Date().toISOString() }));
  } catch {
    // Cache is optional. The live response still shows.
  }
}

async function authHeaders(): Promise<Record<string, string>> {
  if (!supabase) return {};
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export interface QuoteFactsFillResult {
  filled: number;
  failed: number;
  unfillable: number;
}

/** Fill missing quote facts from full quotes already saved on the server. */
export async function fillQuoteFacts(): Promise<QuoteFactsFillResult> {
  const response = await fetch('/api/dashboard/quote-facts/backfill', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(await authHeaders())
    },
    body: '{}'
  });
  let parsed: Record<string, unknown> = {};
  try {
    parsed = (await response.json()) as Record<string, unknown>;
  } catch {
    parsed = {};
  }
  if (!response.ok || parsed.ok !== true) {
    throw new Error(
      typeof parsed.error === 'string' && parsed.error
        ? parsed.error
        : 'The quote facts could not be filled.'
    );
  }
  return {
    filled: Number(parsed.filled) || 0,
    failed: Number(parsed.failed) || 0,
    unfillable: Number(parsed.unfillable) || 0
  };
}

export async function fetchHomeDashboard(input: {
  mode: 'stored' | 'device';
  projects?: Project[];
  quotes?: Quote[];
  settings?: CompanySettings;
}): Promise<{ dashboard: HomeDashboard; source: HomeSource }> {
  const body =
    input.mode === 'device'
      ? {
          device: {
            projects: (input.projects || []).map(pickProjectForDashboard),
            quotes: (input.quotes || []).map(pickQuoteForDashboard),
            ...(input.settings ? { settings: pickSettingsForDashboard(input.settings) } : {})
          }
        }
      : {};
  const response = await fetch('/api/dashboard/home', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(input.mode === 'stored' ? await authHeaders() : {})
    },
    body: JSON.stringify(body)
  });
  let parsed: Record<string, unknown> = {};
  try {
    parsed = (await response.json()) as Record<string, unknown>;
  } catch {
    parsed = {};
  }
  if (!response.ok || parsed.ok !== true || !parsed.dashboard) {
    throw new Error(
      typeof parsed.error === 'string' && parsed.error
        ? parsed.error
        : 'The home dashboard could not be loaded.'
    );
  }
  return {
    dashboard: parsed.dashboard as HomeDashboard,
    source: (parsed.source as HomeSource) || (parsed.dashboard as HomeDashboard).source
  };
}
