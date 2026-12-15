import type { Project, ProjectVariation } from '../types/crm';
import type {
  ClientVariationStatus,
  SharedClientVariation
} from '../utils/variationPayload';
import { supabase } from './supabase';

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

/** Staff-only: publish a sent variation edition so the client can open the link. */
export async function publishClientVariation(
  variation: ProjectVariation,
  project?: Project
): Promise<SharedClientVariation> {
  const response = await fetch('/api/client-variations', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(await authHeaders())
    },
    body: JSON.stringify({ variation, project })
  });
  const body = await readJson(response);
  if (!response.ok) {
    throw new Error(String(body.error || 'The variation link could not be saved.'));
  }
  return body as unknown as SharedClientVariation;
}

/** Load a shared variation only when the id and token both match. */
export async function fetchClientVariation(
  variationId: string,
  token: string
): Promise<SharedClientVariation | null> {
  const response = await fetch(
    `/api/client-variations/${encodeURIComponent(variationId)}?token=${encodeURIComponent(token)}`,
    { headers: { Accept: 'application/json' } }
  );
  if (response.status === 404) return null;
  const body = await readJson(response);
  if (!response.ok) {
    throw new Error(String(body.error || 'The variation could not be loaded.'));
  }
  return body as unknown as SharedClientVariation;
}

export async function approveClientVariation(params: {
  variationId: string;
  token: string;
  clientName: string;
  clientEmail: string;
  termsAgreed: boolean;
  note?: string;
}): Promise<SharedClientVariation> {
  const response = await fetch(
    `/api/client-variations/${encodeURIComponent(params.variationId)}/approve`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: params.token,
        clientName: params.clientName,
        clientEmail: params.clientEmail,
        termsAgreed: params.termsAgreed,
        note: params.note
      })
    }
  );
  const body = await readJson(response);
  if (!response.ok) {
    throw new Error(String(body.error || 'The variation could not be approved.'));
  }
  return body as unknown as SharedClientVariation;
}

export async function declineClientVariation(params: {
  variationId: string;
  token: string;
  clientName?: string;
  clientEmail?: string;
  reason?: string;
}): Promise<SharedClientVariation> {
  const response = await fetch(
    `/api/client-variations/${encodeURIComponent(params.variationId)}/decline`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: params.token,
        clientName: params.clientName,
        clientEmail: params.clientEmail,
        reason: params.reason
      })
    }
  );
  const body = await readJson(response);
  if (!response.ok) {
    throw new Error(String(body.error || 'The variation could not be declined.'));
  }
  return body as unknown as SharedClientVariation;
}

/** Staff-only: read client activity for sent variation editions. */
export async function fetchClientVariationStatuses(
  variationIds: string[]
): Promise<ClientVariationStatus[]> {
  if (variationIds.length === 0) return [];
  const query = encodeURIComponent(variationIds.slice(0, 100).join(','));
  const response = await fetch(`/api/client-variations/sync?ids=${query}`, {
    headers: { Accept: 'application/json', ...(await authHeaders()) }
  });
  if (!response.ok) return [];
  const body = await readJson(response);
  return Array.isArray(body.variations) ? (body.variations as ClientVariationStatus[]) : [];
}
