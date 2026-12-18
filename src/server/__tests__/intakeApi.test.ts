import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { registerIntakeRoutes } from '../intakeApi';
import statusApi from '../../../api/linz/status';
import geocodeApi from '../../../api/linz/geocode';
import outlinesApi from '../../../api/linz/outlines';
import googleGeocodeApi from '../../../api/google/geocode';
import tilesApi from '../../../api/linz/tiles/[z]/[x]/[y]';

const ENV_KEYS = [
  'LINZ_BASEMAPS_API_KEY',
  'LINZ_DATA_API_KEY',
  'VITE_GOOGLE_MAPS_API_KEY',
  'GOOGLE_MAPS_API_KEY'
];
const savedEnv: Record<string, string | undefined> = {};
for (const key of ENV_KEYS) {
  savedEnv[key] = process.env[key];
  delete process.env[key];
}

const realFetch = globalThis.fetch.bind(globalThis);
let mockedTileUrl = '';

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

  if (url.startsWith('https://data.linz.govt.nz/services;key=mock-data-key/wfs/layer-101290')) {
    return new Response(
      JSON.stringify({
        crs: { properties: { name: 'CRS:84' } },
        features: [
          {
            id: 'b1',
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [174.76, -36.85],
                  [174.7602, -36.85],
                  [174.7602, -36.8498],
                  [174.76, -36.8498],
                  [174.76, -36.85]
                ]
              ]
            },
            properties: { building_id: 'b1', name: 'Test House' }
          }
        ]
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }

  if (url.startsWith('https://basemaps.linz.govt.nz/v1/tiles/aerial/WebMercatorQuad/')) {
    mockedTileUrl = url;
    return new Response(new Uint8Array([9, 8, 7]), {
      status: 200,
      headers: { 'Content-Type': 'image/webp' }
    });
  }

  if (url.startsWith('https://geocode.googleapis.com/v4/geocode/address/')) {
    return new Response(
      JSON.stringify({
        results: [
          {
            placeId: 'place-1',
            formattedAddress: '1 Test Street, Auckland 1010, New Zealand',
            granularity: 'PREMISE',
            location: { latitude: -36.85, longitude: 174.76 }
          }
        ]
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }

  return realFetch(input, init);
}) as typeof fetch;

async function callApi(
  handler: { fetch: (request: Request) => Promise<Response> },
  url: string
): Promise<{ status: number; body: any }> {
  const res = await handler.fetch(new Request(`http://localhost${url}`));
  const text = await res.text();
  let body: any = text;
  try {
    body = JSON.parse(text);
  } catch {
    // Non-JSON (tile bytes) stays as raw text.
  }
  return { status: res.status, body };
}

const app = express();
registerIntakeRoutes(app);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const port = (server.address() as AddressInfo).port;

try {
  // 1. Status without keys: honest flags, stable shape.
  {
    const { status, body } = await callApi(statusApi, '/api/linz/status');
    assert.equal(status, 200);
    assert.equal(body.hasBasemapsKey, false);
    assert.equal(body.hasDataKey, false);
    assert.equal(body.hasGoogleMapsKey, false);
    assert.equal(body.dataLayer, 101290);
    assert.ok(body.attribution.includes('LINZ'));
  }

  // 2. Google geocode: validation, missing key fallback, and mapped results.
  {
    const short = await callApi(googleGeocodeApi, '/api/google/geocode?address=a');
    assert.equal(short.status, 400);

    const missing = await callApi(googleGeocodeApi, '/api/google/geocode?address=1%20Test%20Street');
    assert.equal(missing.status, 200);
    assert.equal(missing.body.available, false);
    assert.equal(missing.body.fallbackToLinz, true);
    assert.deepEqual(missing.body.results, []);

    process.env.VITE_GOOGLE_MAPS_API_KEY = 'mock-google-key';
    const mapped = await callApi(googleGeocodeApi, '/api/google/geocode?address=1%20Test%20Street');
    delete process.env.VITE_GOOGLE_MAPS_API_KEY;
    assert.equal(mapped.status, 200);
    assert.equal(mapped.body.available, true);
    assert.equal(mapped.body.results.length, 1);
    assert.equal(mapped.body.results[0].lat, -36.85);
    assert.equal(mapped.body.results[0].source, 'google_geocode');
  }

  // 3. LINZ geocode: query validation.
  {
    const bad = await callApi(geocodeApi, '/api/linz/geocode?q=a');
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error, 'Address query must be between 2 and 200 characters.');
  }

  // 4. Outlines: coordinate validation and missing key.
  {
    const badCoords = await callApi(outlinesApi, '/api/linz/outlines?lat=0&lng=0');
    assert.equal(badCoords.status, 400);

    const noKey = await callApi(outlinesApi, '/api/linz/outlines?lat=-36.85&lng=174.76');
    assert.equal(noKey.status, 200);
    assert.equal(noKey.body.available, false);
    assert.equal(noKey.body.reason, 'missing_linz_data_key');
    assert.equal(noKey.body.layerId, 101290);
    assert.deepEqual(noKey.body.outlines, []);
  }

  // 5. Tiles: coordinate validation and missing basemaps key.
  {
    const badZoom = await callApi(tilesApi, '/api/linz/tiles/11/1/1');
    assert.equal(badZoom.status, 400);

    const outOfBounds = await callApi(tilesApi, '/api/linz/tiles/19/999999/1');
    assert.equal(outOfBounds.status, 400);

    const noKey = await callApi(tilesApi, '/api/linz/tiles/19/2/3');
    assert.equal(noKey.status, 503);
    assert.ok(noKey.body.error.includes('LINZ_BASEMAPS_API_KEY'));
  }

  // 6. With keys set: outlines and tiles succeed through the Vercel handler and the Express router.
  process.env.LINZ_DATA_API_KEY = 'mock-data-key';
  process.env.LINZ_BASEMAPS_API_KEY = 'mock-basemaps-key';
  {
    const statusRes = await callApi(statusApi, '/api/linz/status');
    assert.equal(statusRes.body.hasDataKey, true);
    assert.equal(statusRes.body.hasBasemapsKey, true);

    const outlinesRes = await callApi(
      outlinesApi,
      '/api/linz/outlines?lat=-36.85&lng=174.76&radiusM=95'
    );
    assert.equal(outlinesRes.status, 200);
    assert.equal(outlinesRes.body.available, true);
    assert.equal(outlinesRes.body.outlines.length, 1);
    assert.ok(outlinesRes.body.outlines[0].areaM2 > 4);

    const tileRes = await callApi(tilesApi, '/api/linz/tiles/19/2/3');
    assert.equal(tileRes.status, 200);
    assert.ok(mockedTileUrl.includes('api=mock-basemaps-key'));
    assert.equal(tileRes.body, '\t\b\u0007');

    // Same paths through the local Express server (tsx server.ts route surface).
    const expressOutlines = await realFetch(
      `http://127.0.0.1:${port}/api/linz/outlines?lat=-36.85&lng=174.76`
    );
    assert.equal(expressOutlines.status, 200);
    const expressOutlinesBody = (await expressOutlines.json()) as { outlines: unknown[] };
    assert.equal(expressOutlinesBody.outlines.length, 1);

    const expressTile = await realFetch(`http://127.0.0.1:${port}/api/linz/tiles/19/2/3`);
    assert.equal(expressTile.status, 200);
    assert.equal(expressTile.headers.get('content-type'), 'image/webp');
    assert.equal(expressTile.headers.get('cache-control'), 'public, max-age=86400');

    const expressStatus = await realFetch(`http://127.0.0.1:${port}/api/linz/status`);
    assert.equal(expressStatus.status, 200);
    assert.equal(((await expressStatus.json()) as { hasDataKey: boolean }).hasDataKey, true);
  }

  console.log('intakeApi.test.ts passed');
} finally {
  server.close();
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  globalThis.fetch = realFetch;
}
