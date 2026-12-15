import type {
  ClientQuoteReply,
  ClientQuoteReplyKind,
  Project,
  Quote,
  QuoteStatus
} from '../types/crm';
import { supabase } from './supabase';

export interface SharedClientQuote {
  quote: Quote;
  project: Project;
  replies?: ClientQuoteReply[];
}

export interface ClientQuoteStatusUpdate {
  id: string;
  status: QuoteStatus;
  version?: number;
  publishedAt?: string;
  acceptedAt?: string;
  acceptedBy?: Quote['acceptedBy'];
  viewedAt?: string;
  updatedAt: string;
  expiresAt: string;
  revokedAt?: string;
  supersededAt?: string;
  supersededByQuoteId?: string;
  supersededByVersion?: number;
  replies?: ClientQuoteReply[];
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

/** Save or refresh the client copy of a quote on the server. */
export async function publishClientQuote(
  quote: Quote,
  project?: Project
): Promise<SharedClientQuote> {
  const response = await fetch('/api/client-quotes', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(await authHeaders())
    },
    body: JSON.stringify({ quote, project })
  });
  const body = await readJson(response);
  if (!response.ok) {
    throw new Error(String(body.error || 'The client quote link could not be saved.'));
  }
  return {
    quote: body.quote as Quote,
    project: body.project as Project,
    ...(Array.isArray(body.replies) ? { replies: body.replies as ClientQuoteReply[] } : {})
  };
}

/** Load a shared quote only when the id and token both match. */
export async function fetchClientQuote(
  quoteId: string,
  token: string
): Promise<SharedClientQuote | null> {
  const response = await fetch(
    `/api/client-quotes/${encodeURIComponent(quoteId)}?token=${encodeURIComponent(token)}`,
    { headers: { Accept: 'application/json' } }
  );
  if (response.status === 404) return null;
  const body = await readJson(response);
  if (!response.ok) {
    throw new Error(String(body.error || 'The client quote could not be loaded.'));
  }
  return {
    quote: body.quote as Quote,
    project: body.project as Project,
    ...(Array.isArray(body.replies) ? { replies: body.replies as ClientQuoteReply[] } : {})
  };
}

/** Save a client reply on the server so it survives refresh and reaches staff. */
export async function submitClientQuoteReply(params: {
  quoteId: string;
  token: string;
  kind: ClientQuoteReplyKind;
  message?: string;
  replyId?: string;
  authorName?: string;
  authorEmail?: string;
  photoName?: string;
  photoDataUrl?: string;
}): Promise<SharedClientQuote> {
  const response = await fetch(
    `/api/client-quotes/${encodeURIComponent(params.quoteId)}/replies`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: params.token,
        kind: params.kind,
        message: params.message,
        replyId: params.replyId,
        authorName: params.authorName,
        authorEmail: params.authorEmail,
        photoName: params.photoName,
        photoDataUrl: params.photoDataUrl
      })
    }
  );
  const body = await readJson(response);
  if (!response.ok) {
    throw new Error(String(body.error || 'Your reply could not be saved.'));
  }
  return {
    quote: body.quote as Quote,
    project: body.project as Project,
    ...(Array.isArray(body.replies) ? { replies: body.replies as ClientQuoteReply[] } : {})
  };
}

/** Accept a quote on the server so the token and client IP are checked there. */
export async function acceptClientQuote(params: {
  quoteId: string;
  token: string;
  clientName: string;
  clientEmail: string;
  notes?: string;
}): Promise<SharedClientQuote> {
  const response = await fetch(
    `/api/client-quotes/${encodeURIComponent(params.quoteId)}/accept`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: params.token,
        clientName: params.clientName,
        clientEmail: params.clientEmail,
        notes: params.notes
      })
    }
  );
  const body = await readJson(response);
  if (!response.ok) {
    throw new Error(String(body.error || 'The quote could not be accepted.'));
  }
  return {
    quote: body.quote as Quote,
    project: body.project as Project,
    ...(Array.isArray(body.replies) ? { replies: body.replies as ClientQuoteReply[] } : {})
  };
}

/** Staff-only: revoke a client link. The old link stops working. */
export async function revokeClientQuote(
  quoteId: string,
  manageToken: string
): Promise<void> {
  const response = await fetch(
    `/api/client-quotes/${encodeURIComponent(quoteId)}/revoke`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(await authHeaders())
      },
      body: JSON.stringify({ manageToken })
    }
  );
  const body = await readJson(response);
  if (!response.ok) {
    throw new Error(String(body.error || 'The client link could not be revoked.'));
  }
}

/** Staff-only: read client activity for published quotes. */
export async function fetchClientQuoteStatuses(
  quoteIds: string[]
): Promise<ClientQuoteStatusUpdate[]> {
  if (quoteIds.length === 0) return [];
  const query = encodeURIComponent(quoteIds.slice(0, 100).join(','));
  const response = await fetch(`/api/client-quotes/sync?ids=${query}`, {
    headers: {
      Accept: 'application/json',
      ...(await authHeaders())
    }
  });
  if (!response.ok) return [];
  const body = await readJson(response);
  return Array.isArray(body.quotes) ? (body.quotes as ClientQuoteStatusUpdate[]) : [];
}
