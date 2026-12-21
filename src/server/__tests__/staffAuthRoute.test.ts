import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

const ENV_KEYS = [
  'VERCEL',
  'NODE_ENV',
  'SUPABASE_URL',
  'VITE_SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'VITE_SUPABASE_ANON_KEY'
];
const savedEnv: Record<string, string | undefined> = {};
for (const key of ENV_KEYS) {
  savedEnv[key] = process.env[key];
  delete process.env[key];
}

let authHeader = '';
let apiKeyHeader = '';
let profileLookups = 0;

const fakeSupabase = createServer((req: IncomingMessage, res: ServerResponse) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  if (url.pathname === '/auth/v1/user') {
    authHeader = String(req.headers.authorization || '');
    apiKeyHeader = String(req.headers.apikey || '');
    if (authHeader !== 'Bearer valid-staff-token') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Invalid token' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        id: 'staff-user-1',
        aud: 'authenticated',
        email: 'staff@example.com',
        role: 'authenticated'
      })
    );
    return;
  }

  if (url.pathname === '/rest/v1/profiles') {
    profileLookups += 1;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        id: 'staff-user-1',
        full_name: 'Test Admin',
        email: 'staff@example.com',
        role_default: 'admin',
        is_active: true,
        authority_overrides: null
      })
    );
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ message: 'Not found in fake Supabase' }));
});
fakeSupabase.listen(0, '127.0.0.1');
await once(fakeSupabase, 'listening');
const fakePort = (fakeSupabase.address() as AddressInfo).port;

process.env.VERCEL = '1';
process.env.SUPABASE_URL = `http://127.0.0.1:${fakePort}`;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test-key';

try {
  const { default: app } = await import('../../../server/apiApp');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  try {
    const missing = await fetch(`${baseUrl}/api/client-quotes/sync?ids=`);
    assert.equal(missing.status, 401);

    const invalid = await fetch(`${baseUrl}/api/client-quotes/sync?ids=`, {
      headers: { Authorization: 'Bearer invalid-token' }
    });
    assert.equal(invalid.status, 401);

    const valid = await fetch(`${baseUrl}/api/client-quotes/sync?ids=`, {
      headers: { Authorization: 'Bearer valid-staff-token' }
    });
    assert.equal(valid.status, 200);
    const body = (await valid.json()) as { ok: boolean; quotes: unknown[] };
    assert.equal(body.ok, true);
    assert.deepEqual(body.quotes, []);
    assert.equal(authHeader, 'Bearer valid-staff-token');
    assert.equal(apiKeyHeader, 'service-role-test-key');
    assert.equal(profileLookups, 1);

    console.log('staffAuthRoute tests passed');
  } finally {
    server.close();
  }
} finally {
  fakeSupabase.close();
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
}
