import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const outDir = join(process.cwd(), '.vercel-check');
const outFile = join(outDir, 'api-function.mjs');
const savedVercelEnv = process.env.VERCEL;
process.env.VERCEL = '1';

mkdirSync(outDir, { recursive: true });
try {
  await build({
    entryPoints: [join(process.cwd(), 'api', '[...path].ts')],
    outfile: outFile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    packages: 'external',
    logLevel: 'silent'
  });

  const bundle = readFileSync(outFile, 'utf8');
  assert.ok(bundle.length > 10_000, 'The function artifact must contain the server app.');
  for (const route of [
    '/api/client-quotes/:quoteId/accept',
    '/api/client-variations/:variationId/approve',
    '/api/numbers/allocate',
    '/api/dashboard/home',
    '/api/ai/proposal-cover-letter'
  ]) {
    assert.ok(bundle.includes(route), `The function artifact is missing ${route}`);
  }
  assert.equal(
    bundle.includes('vite/dist/client/client.mjs'),
    false,
    'The Vercel function artifact must not include the Vite dev server.'
  );

  const loaded = (await import(`${pathToFileURL(outFile).href}?check=${Date.now()}`)) as {
    default?: { listen?: (port: number, host: string) => import('node:http').Server };
  };
  assert.ok(loaded.default?.listen, 'The function artifact must export the Express app.');

  const server = loaded.default.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  try {
    const status = await fetch(`${baseUrl}/api/linz/status`);
    assert.equal(status.status, 200, 'The bundled function must serve /api/linz/status.');

    const letter = await fetch(`${baseUrl}/api/ai/proposal-cover-letter`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ quote: { siteAddress: '1 Test Road' } })
    });
    assert.equal(letter.status, 200, 'The bundled function must serve AI routes.');

    const dashboard = await fetch(`${baseUrl}/api/dashboard/home`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    });
    assert.equal(dashboard.status, 200, 'The bundled function must serve dashboard routes.');

    const quote = await fetch(`${baseUrl}/api/client-quotes/not-found?token=wrong`);
    assert.equal(quote.status, 404, 'The bundled function must serve quote routes.');
    const quoteBody = (await quote.json()) as { ok?: boolean; error?: string };
    assert.equal(quoteBody.ok, false);
    assert.equal(typeof quoteBody.error, 'string');

    const variation = await fetch(`${baseUrl}/api/client-variations/not-found?token=wrong`);
    assert.equal(variation.status, 404, 'The bundled function must serve variation routes.');
    const variationBody = (await variation.json()) as { ok?: boolean; error?: string };
    assert.equal(variationBody.ok, false);

    const numbers = await fetch(`${baseUrl}/api/numbers/allocate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    });
    assert.equal(numbers.status, 401, 'The bundled function must keep the numbering auth check.');
  } finally {
    server.close();
  }

  console.log('Vercel API bundle check passed');
} finally {
  rmSync(outDir, { recursive: true, force: true });
  if (savedVercelEnv === undefined) delete process.env.VERCEL;
  else process.env.VERCEL = savedVercelEnv;
}
