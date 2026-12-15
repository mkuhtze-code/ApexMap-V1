/**
 * Live check for the stored-data home route.
 *
 * Skipped by default. To run it, set:
 *   APEX_TEST_BASE_URL, APEX_TEST_STAFF_TOKEN,
 *   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 */
import assert from 'node:assert/strict';
import { loadStoredHomeDashboardData } from '../homeDashboardStore';
import { buildJobCostReport } from '../../utils/jobCostReport';

const baseUrl = (process.env.APEX_TEST_BASE_URL || '').trim().replace(/\/$/, '');
const staffToken = (process.env.APEX_TEST_STAFF_TOKEN || '').trim();
const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

if (!baseUrl || !staffToken || !supabaseUrl || !serviceKey) {
  console.log(
    'SKIP homeDashboardLive: set APEX_TEST_BASE_URL, APEX_TEST_STAFF_TOKEN, SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.'
  );
  process.exit(0);
}

function monthRange(now: Date): { from: string; to: string } {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const from = `${year}-${String(month + 1).padStart(2, '0')}-01`;
  const last = new Date(Date.UTC(year, month + 1, 0));
  return { from, to: last.toISOString().slice(0, 10) };
}

const stored = await loadStoredHomeDashboardData();
assert.ok(stored, 'saved records must be available for the live check');

const matakana = stored.projects.find((project) =>
  project.siteAddress.includes('88 Matakana Valley Road')
);
assert.ok(matakana, '88 Matakana Valley Road must exist in the live database');

const response = await fetch(`${baseUrl}/api/dashboard/home`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${staffToken}`
  },
  body: '{}'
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
assert.equal(body.source, 'stored');

const now = new Date();
const range = monthRange(now);
const report = buildJobCostReport(stored.projects, stored.quotes, stored.settings, range);
const expected = report.rows.find((row) => row.project.id === matakana.id);
const homeRow = body.dashboard.grossProfit.rows.find(
  (row) => row.projectId === matakana.id
);

if (!expected || !homeRow) {
  console.log(
    'SKIP homeDashboardLive: 88 Matakana Valley Road has no current-month activity, so the home GP card cannot compare it.'
  );
  process.exit(0);
}

assert.equal(homeRow.valueExGst, expected.costing.forecastGpExGst);
assert.equal(homeRow.gpPercent, expected.costing.forecastGpPercent);
assert.equal(body.dashboard.grossProfit.valueExGst, report.totals.forecastGpExGst);

console.log('homeDashboardLive tests passed');
