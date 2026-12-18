import type { Express, Response as ExpressResponse } from 'express';
import {
  LINZ_ATTRIBUTION,
  fetchLinzOutlinesServer,
  geocodeNzAddressServer,
  getLinzKeys,
  isValidNzCoord
} from '../mcp/linzServerHelpers';

/**
 * Shared handlers for the Aerial Roof Intake API.
 * Used by both the local Express server (server.ts) and the Vercel functions in api/.
 */

export interface IntakeApiResult {
  status: number;
  json?: unknown;
  body?: Buffer;
  headers?: Record<string, string>;
}

function jsonResult(status: number, json: unknown, headers?: Record<string, string>): IntakeApiResult {
  return { status, json, headers };
}

export function getLinzStatus(): IntakeApiResult {
  const { basemapsKey, dataKey } = getLinzKeys();
  return jsonResult(200, {
    hasBasemapsKey: Boolean(basemapsKey),
    hasDataKey: Boolean(dataKey),
    hasGoogleMapsKey: Boolean(
      (process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '').trim()
    ),
    dataLayer: 101290,
    attribution: LINZ_ATTRIBUTION
  });
}

export async function handleGoogleGeocode(rawQuery: string): Promise<IntakeApiResult> {
  const query = typeof rawQuery === 'string' ? rawQuery.trim() : '';
  if (query.length < 2 || query.length > 200) {
    return jsonResult(400, { error: 'Address query must be between 2 and 200 characters.' });
  }

  const googleMapsKey = (
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    process.env.GOOGLE_MAPS_API_KEY ||
    ''
  ).trim();
  if (!googleMapsKey) {
    return jsonResult(200, {
      available: false,
      fallbackToLinz: true,
      results: []
    });
  }

  const sanitizedQuery = query.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  try {
    const geocodeUrl =
      `https://geocode.googleapis.com/v4/geocode/address/${encodeURIComponent(sanitizedQuery)}` +
      `?regionCode=nz&languageCode=en`;

    const upstream = await fetch(geocodeUrl, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': googleMapsKey,
        'X-Goog-FieldMask':
          'results.placeId,results.location,results.formattedAddress,results.granularity',
        'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio'
      },
      signal: AbortSignal.timeout(7000)
    });

    const payload = (await upstream.json().catch(() => ({}))) as {
      error?: { code?: number; status?: string; message?: string };
      results?: Array<{
        placeId?: string;
        formattedAddress?: string;
        granularity?: string;
        location?: { latitude?: number; longitude?: number };
      }>;
    };

    if (
      upstream.status === 429 ||
      payload?.error?.status === 'RESOURCE_EXHAUSTED' ||
      payload?.error?.code === 429
    ) {
      return jsonResult(429, {
        available: false,
        quotaExceeded: true,
        error: payload?.error?.message || 'Google Maps Geocoding quota reached.',
        results: []
      });
    }

    if (!upstream.ok) {
      return jsonResult(200, {
        available: false,
        fallbackToLinz: true,
        error: payload?.error?.message || `google_geocode_${upstream.status}`,
        results: []
      });
    }

    const mapped = (payload.results || [])
      .map((item) => {
        const lat = Number(item.location?.latitude);
        const lng = Number(item.location?.longitude);
        if (!isValidNzCoord(lat, lng)) return null;
        return {
          label: item.formattedAddress || sanitizedQuery,
          lat,
          lng,
          source: 'google_geocode' as const,
          placeId: item.placeId || null,
          granularity: item.granularity || null,
          suburb: null,
          city: null
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    return jsonResult(200, {
      available: true,
      results: mapped
    });
  } catch (err) {
    console.warn('Google Geocoding API proxy failed, client may fall back to LINZ:', err);
    return jsonResult(200, {
      available: false,
      fallbackToLinz: true,
      results: []
    });
  }
}

export async function handleLinzGeocode(rawQuery: string): Promise<IntakeApiResult> {
  const query = typeof rawQuery === 'string' ? rawQuery.trim() : '';
  if (query.length < 2 || query.length > 200) {
    return jsonResult(400, { error: 'Address query must be between 2 and 200 characters.' });
  }

  const result = await geocodeNzAddressServer(query);
  return jsonResult(200, result);
}

export async function handleLinzOutlines(
  latRaw: unknown,
  lngRaw: unknown,
  radiusRaw?: unknown
): Promise<IntakeApiResult> {
  const lat = Number(latRaw ?? undefined);
  const lng = Number(lngRaw ?? undefined);
  const radiusParsed = radiusRaw !== undefined ? Number(radiusRaw) : 95;
  const radiusM = Number.isFinite(radiusParsed) ? Math.min(300, Math.max(20, radiusParsed)) : 95;

  if (!isValidNzCoord(lat, lng)) {
    return jsonResult(400, { error: 'Coordinates must lie within New Zealand bounds.' });
  }

  const result = await fetchLinzOutlinesServer({ lat, lng, radiusM });
  if (!result.available && result.httpStatus) {
    return jsonResult(result.httpStatus, {
      available: false,
      reason: result.reason,
      layerId: result.layerId,
      attribution: result.attribution,
      outlines: []
    });
  }

  return jsonResult(200, {
    available: result.available,
    reason: result.reason,
    layerId: result.layerId,
    attribution: result.attribution,
    outlines: result.outlines
  });
}

export async function handleLinzTile(
  zRaw: unknown,
  xRaw: unknown,
  yRaw: unknown
): Promise<IntakeApiResult> {
  const z = Number(zRaw);
  const x = Number(xRaw);
  const y = Number(yRaw);

  if (
    !Number.isInteger(z) ||
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    z < 12 ||
    z > 22
  ) {
    return jsonResult(400, { error: 'Invalid tile coordinates.' });
  }
  const maxIndex = 1 << z;
  if (x < 0 || y < 0 || x >= maxIndex || y >= maxIndex) {
    return jsonResult(400, { error: 'Tile index out of bounds.' });
  }

  const { basemapsKey } = getLinzKeys();
  if (!basemapsKey) {
    return jsonResult(503, { error: 'LINZ_BASEMAPS_API_KEY not configured on server.' });
  }

  try {
    const tileUrl = `https://basemaps.linz.govt.nz/v1/tiles/aerial/WebMercatorQuad/${z}/${x}/${y}.webp?api=${encodeURIComponent(basemapsKey)}`;
    const upstream = await fetch(tileUrl, { signal: AbortSignal.timeout(8000) });
    if (!upstream.ok) {
      return { status: upstream.status, body: Buffer.alloc(0) };
    }
    const contentType = upstream.headers.get('content-type') || 'image/webp';
    const buf = Buffer.from(await upstream.arrayBuffer());
    return {
      status: 200,
      body: buf,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=86400'
      }
    };
  } catch (err) {
    console.error('LINZ tile proxy error:', err);
    return { status: 502, body: Buffer.alloc(0) };
  }
}

function sendExpressResult(res: ExpressResponse, result: IntakeApiResult): void {
  res.status(result.status);
  if (result.headers) {
    for (const [key, value] of Object.entries(result.headers)) {
      res.setHeader(key, value);
    }
  }
  if (result.json !== undefined) {
    res.json(result.json);
    return;
  }
  res.send(result.body ?? Buffer.alloc(0));
}

export function registerIntakeRoutes(app: Express): void {
  app.get('/api/linz/status', (_req, res) => {
    sendExpressResult(res, getLinzStatus());
  });

  app.get('/api/google/geocode', async (req, res) => {
    const rawQuery = typeof req.query.address === 'string' ? req.query.address : '';
    sendExpressResult(res, await handleGoogleGeocode(rawQuery));
  });

  app.get('/api/linz/geocode', async (req, res) => {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q : '';
    sendExpressResult(res, await handleLinzGeocode(rawQuery));
  });

  app.get('/api/linz/outlines', async (req, res) => {
    sendExpressResult(
      res,
      await handleLinzOutlines(req.query.lat, req.query.lng, req.query.radiusM)
    );
  });

  app.get('/api/linz/tiles/:z/:x/:y', async (req, res) => {
    sendExpressResult(res, await handleLinzTile(req.params.z, req.params.x, req.params.y));
  });
}

function toWebResponse(result: IntakeApiResult): Response {
  const headers = new Headers(result.headers);
  if (result.json !== undefined) {
    headers.set('Content-Type', 'application/json; charset=utf-8');
    return new Response(JSON.stringify(result.json), {
      status: result.status,
      headers
    });
  }
  return new Response(result.body ? new Uint8Array(result.body) : null, {
    status: result.status,
    headers
  });
}

/**
 * Vercel Web Standard fetch handler. Routes by the original request pathname so
 * /api/linz/* and /api/google/* keep the same URLs as the Express server.
 */
export async function handleIntakeRequest(request: Request): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return toWebResponse(jsonResult(405, { error: 'Method not allowed.' }));
  }

  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/+$/, '');
  const params = url.searchParams;

  if (pathname === '/api/linz/status') {
    return toWebResponse(getLinzStatus());
  }
  if (pathname === '/api/google/geocode') {
    return toWebResponse(await handleGoogleGeocode(params.get('address') ?? ''));
  }
  if (pathname === '/api/linz/geocode') {
    return toWebResponse(await handleLinzGeocode(params.get('q') ?? ''));
  }
  if (pathname === '/api/linz/outlines') {
    return toWebResponse(
      await handleLinzOutlines(
        params.get('lat') ?? undefined,
        params.get('lng') ?? undefined,
        params.get('radiusM') ?? undefined
      )
    );
  }

  const tileMatch = pathname.match(/^\/api\/linz\/tiles\/([^/]+)\/([^/]+)\/([^/]+)$/);
  if (tileMatch) {
    return toWebResponse(await handleLinzTile(tileMatch[1], tileMatch[2], tileMatch[3]));
  }

  return toWebResponse(jsonResult(404, { error: 'Not found.' }));
}
