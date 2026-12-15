import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { INITIAL_PROJECTS, INITIAL_QUOTES } from '../../data/initialData';
import type { Project, Quote } from '../../types/crm';
import { buildJobCostReport } from '../../utils/jobCostReport';
import { registerHomeDashboardRoutes } from '../homeDashboardRoutes';

// Force the local device path. This test must not read a developer's live Supabase.
for (const key of [
  'SUPABASE_URL',
  'VITE_SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'VITE_SUPABASE_ANON_KEY'
]) {
  delete process.env[key];
}

function monthRange(now: Date): { from: string; to: string } {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const from = `${year}-${String(month + 1).padStart(2, '0')}-01`;
  const last = new Date(Date.UTC(year, month + 1, 0));
  return { from, to: last.toISOString().slice(0, 10) };
}

const app = express();
app.use(express.json());
registerHomeDashboardRoutes(app);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const port = (server.address() as AddressInfo).port;

try {
  const matakana = INITIAL_PROJECTS.find((project) =>
    project.siteAddress.includes('88 Matakana Valley Road')
  );
  const accepted = INITIAL_QUOTES.find((quote) => quote.id === 'quote-01-v2');
  assert.ok(matakana, '88 Matakana Valley Road must be in the repo data');
  assert.ok(accepted, 'the accepted Matakana quote must be in the repo data');

  // Move only the acceptance date into the current month so the home GP card
  // includes this job. The quote and job numbers stay the repo numbers.
  const now = new Date();
  const acceptedAt = now.toISOString();
  const quote = {
    ...accepted,
    acceptedBy: {
      ...accepted.acceptedBy,
      timestamp: acceptedAt
    },
    signedAt: acceptedAt.slice(0, 10)
  } as Quote;
  const project = {
    ...matakana,
    currentAcceptedQuoteId: quote.id
  } as Project;

  const response = await fetch(`http://127.0.0.1:${port}/api/dashboard/home`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ device: { projects: [project], quotes: [quote] } })
  });
  assert.equal(response.status, 200);
  const body = (await response.json()) as {
    ok: boolean;
    source: string;
    dashboard: {
      grossProfit: {
        valueExGst: number;
        rows: Array<{ projectId?: string; valueExGst?: number; gpPercent?: number }>;
      };
    };
  };
  assert.equal(body.ok, true);
  assert.equal(body.source, 'device');

  const range = monthRange(now);
  const report = buildJobCostReport([project], [quote], undefined, range);
  const expected = report.rows.find((row) => row.project.id === project.id);
  assert.ok(expected, 'the job cost report must include 88 Matakana Valley Road');

  const homeRow = body.dashboard.grossProfit.rows.find(
    (row) => row.projectId === project.id
  );
  assert.ok(homeRow, 'the home dashboard must include 88 Matakana Valley Road');
  assert.equal(homeRow.valueExGst, expected.costing.forecastGpExGst);
  assert.equal(homeRow.gpPercent, expected.costing.forecastGpPercent);
  assert.equal(body.dashboard.grossProfit.valueExGst, report.totals.forecastGpExGst);

  // The fill endpoints exist and fail safely when no server store is set up.
  const countResponse = await fetch(
    `http://127.0.0.1:${port}/api/dashboard/quote-facts/backfill`
  );
  assert.equal(countResponse.status, 503);
  const fillResponse = await fetch(
    `http://127.0.0.1:${port}/api/dashboard/quote-facts/backfill`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }
  );
  assert.equal(fillResponse.status, 503);

  console.log('homeDashboardRoute tests passed');
} finally {
  server.close();
}
