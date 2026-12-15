import type { CompanySettings } from './companySettings';
import type { DocumentType, NumberAllocation, NumberPreview, NumberSettings } from '../server/numberingStore';
import { supabase } from './supabase';

export type { DocumentType, NumberAllocation, NumberPreview, NumberSettings };

export interface ExistingNumberLists {
  quote: string[];
  job: string[];
  po: string[];
  so: string[];
  invoice: string[];
  variation: string[];
}

function readJsonList(key: string): any[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Numbers already on this device, so the server starts after the highest one. */
export function collectLocalExistingNumbers(): ExistingNumberLists {
  const quotes = readJsonList('archtech_quotes');
  const projects = readJsonList('archtech_projects');
  const quote = quotes
    .map((q) => (typeof q?.quoteNumber === 'string' ? q.quoteNumber : ''))
    .filter(Boolean);
  const job = projects
    .map((p) => (typeof p?.projectNumber === 'string' ? p.projectNumber : ''))
    .filter(Boolean);
  const po: string[] = [];
  const invoice: string[] = [];
  const variation: string[] = [];
  const so: string[] = [];
  for (const project of projects) {
    for (const order of Array.isArray(project?.salesOrders) ? project.salesOrders : []) {
      if (typeof order?.orderNumber === 'string' && order.orderNumber) so.push(order.orderNumber);
    }
    for (const v of Array.isArray(project?.variations) ? project.variations : []) {
      if (typeof v?.variationNumber === 'string' && v.variationNumber) variation.push(v.variationNumber);
    }
    for (const order of Array.isArray(project?.materialOrders) ? project.materialOrders : []) {
      if (typeof order?.orderNumber === 'string' && order.orderNumber) po.push(order.orderNumber);
      if (typeof order?.invoiceNumber === 'string' && order.invoiceNumber) invoice.push(order.invoiceNumber);
    }
    for (const inv of Array.isArray(project?.invoices) ? project.invoices : []) {
      if (typeof inv?.invoiceNumber === 'string' && inv.invoiceNumber) invoice.push(inv.invoiceNumber);
    }
  }
  return { quote, job, po, so, invoice, variation };
}

/** Read the saved prefix and next number for each document type. */
export function buildNumberSettingsPayload(settings: CompanySettings): NumberSettings {
  const numbering = settings.toolSettings?.numbering;
  const commercial = settings.commercial;
  return {
    quote: {
      prefix: commercial?.quoteNumberPrefix || 'QT-',
      next: Number(commercial?.quoteNumberNext) || 1000
    },
    job: {
      prefix: numbering?.jobPrefix || 'ARCH-',
      next: Number(numbering?.jobNext) || 1000
    },
    po: {
      prefix: numbering?.poPrefix || 'PO-',
      next: Number(numbering?.poNext) || 1000
    },
    so: {
      prefix: numbering?.soPrefix || 'SO-',
      next: Number(numbering?.soNext) || 1000
    },
    invoice: {
      prefix: numbering?.invoicePrefix || 'INV-',
      next: Number(numbering?.invoiceNext) || 1000
    },
    variation: {
      prefix: numbering?.variationPrefix || 'VO-',
      next: Number(numbering?.variationNext) || 1000
    }
  };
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

async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    return (await response.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Ask the server for the real next numbers. This does not use any number. */
export async function previewServerNumbers(
  settings: CompanySettings,
  existing: ExistingNumberLists = collectLocalExistingNumbers()
): Promise<NumberPreview[]> {
  const response = await fetch('/api/numbers/preview', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(await authHeaders())
    },
    body: JSON.stringify({
      settings: buildNumberSettingsPayload(settings),
      existing
    })
  });
  const body = await readJson(response);
  if (!response.ok) {
    throw new Error(
      String(body.error || 'The number service could not be reached. Try again when online.')
    );
  }
  return Array.isArray(body.previews) ? (body.previews as NumberPreview[]) : [];
}

/** Issue one server number. Two people saving together cannot get the same number. */
export async function allocateServerNumber(
  type: DocumentType,
  settings: CompanySettings,
  existing: ExistingNumberLists = collectLocalExistingNumbers(),
  recordRef?: string
): Promise<NumberAllocation> {
  const response = await fetch('/api/numbers/allocate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(await authHeaders())
    },
    body: JSON.stringify({
      type,
      settings: buildNumberSettingsPayload(settings),
      existing,
      recordRef
    })
  });
  const body = await readJson(response);
  if (!response.ok) {
    throw new Error(
      String(body.error || 'A number could not be issued. Check your connection and try again.')
    );
  }
  const allocation = body.allocation as NumberAllocation | undefined;
  if (!allocation?.number) {
    throw new Error('The number service returned no number.');
  }
  return allocation;
}

/** Mark a number as void after a failed save. It will not be reused. */
export async function voidServerNumber(id: string, reason: string): Promise<void> {
  const response = await fetch(`/api/numbers/${encodeURIComponent(id)}/void`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(await authHeaders())
    },
    body: JSON.stringify({ reason })
  });
  if (!response.ok) {
    const body = await readJson(response);
    throw new Error(String(body.error || 'The void note could not be saved.'));
  }
}

export function failedNumberMessage(allocation: { number: string }, reason: string): string {
  return `Number ${allocation.number} was issued, but the save failed (${reason}). Number ${allocation.number} is void and will not be reused.`;
}
