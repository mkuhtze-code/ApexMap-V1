import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type express from 'express';
import { INITIAL_PROJECTS, INITIAL_QUOTES } from '../../data/initialData';
import { resolveAuthority } from '../../lib/teamAuthority';
import {
  COST_FIELD_KEYS,
  redactHomeDashboardCosts,
  redactProjectCosts,
  stripCostFields
} from '../../lib/projectCostRedaction';
import { requireStaffActor } from '../../server/staffAuth';
import { executeMcpTool } from '../../mcp/executor';
import { defaultScopesForRole } from '../../mcp/scopes';
import { createMcpStore } from '../../mcp/store';
import type { McpActor } from '../../mcp/types';
import type { Project, Quote } from '../../types/crm';
import { buildHomeDashboard } from '../homeDashboard';

async function runServerAuthorityTests() {
  // 1. Cost redaction is recursive and does not change the input.
  assert.ok(COST_FIELD_KEYS.includes('jobCostEntries'));
  assert.ok(COST_FIELD_KEYS.includes('costTotalNZD'));
  assert.ok(COST_FIELD_KEYS.includes('forecastGpExGst'));

  const source = {
    contractValueNZD: 10000,
    costTotalNZD: 6000,
    jobCostEntries: [{ id: 'jc-1', amountExGstNZD: 500 }],
    nested: {
      unitCostNZD: 12,
      materialTotalNZD: 2500,
      markupPercent: 15,
      marginPercent: 12,
      keep: 'yes'
    },
    quotes: [
      {
        quoteNumber: 'QT-1',
        costTotalNZD: 4000,
        marginPercent: 20,
        unitCostNZD: 3,
        subtotalNZD: 5000
      }
    ]
  };
  const cleaned = stripCostFields(source) as unknown as Record<string, unknown>;
  assert.equal(cleaned.contractValueNZD, 10000);
  assert.equal('costTotalNZD' in cleaned, false);
  assert.equal('jobCostEntries' in cleaned, false);
  const nested = cleaned.nested as Record<string, unknown>;
  assert.equal(nested.materialTotalNZD, 2500);
  assert.equal(nested.keep, 'yes');
  assert.equal('unitCostNZD' in nested, false);
  assert.equal('markupPercent' in nested, false);
  assert.equal('marginPercent' in nested, false);
  const cleanedQuote = (cleaned.quotes as Array<Record<string, unknown>>)[0];
  assert.equal(cleanedQuote.subtotalNZD, 5000);
  assert.equal('costTotalNZD' in cleanedQuote, false);
  assert.equal('unitCostNZD' in cleanedQuote, false);
  assert.equal(source.costTotalNZD, 6000, 'input must not be mutated');
  assert.equal(source.jobCostEntries.length, 1, 'input array must not be mutated');

  // Project redaction strips embedded quote and job costs, but keeps sell value.
  const projectWithCosts = {
    ...INITIAL_PROJECTS[0],
    contractValueNZD: 123456,
    jobCostEntries: [
      { id: 'jc-2', category: 'other', description: 'Subbie', amountExGstNZD: 1000, date: '2026-12-01' }
    ],
    quotes: [
      {
        ...INITIAL_QUOTES[0],
        costTotalNZD: 1000,
        marginPercent: 20,
        materialCostNZD: 500
      }
    ]
  } as unknown as Project;
  const safeProject = redactProjectCosts(projectWithCosts);
  assert.equal(safeProject.contractValueNZD, 123456);
  assert.equal((safeProject as unknown as Record<string, unknown>).jobCostEntries, undefined);
  const safeQuote = (safeProject as unknown as {
    quotes?: Array<Record<string, unknown>>;
  }).quotes?.[0];
  assert.ok(safeQuote);
  assert.equal(safeQuote?.subtotalNZD, INITIAL_QUOTES[0].subtotalNZD);
  assert.equal(safeQuote?.totalNZD, INITIAL_QUOTES[0].totalNZD);
  assert.equal('costTotalNZD' in (safeQuote || {}), false);
  assert.equal('marginPercent' in (safeQuote || {}), false);
  assert.equal('materialCostNZD' in (safeQuote || {}), false);
  assert.equal(
    (
      projectWithCosts as unknown as {
        quotes?: Array<{ costTotalNZD?: number }>;
      }
    ).quotes?.[0]?.costTotalNZD,
    1000,
    'original project quote must keep its cost'
  );

  // 2. Home dashboard redacts GP, costs and PO values when viewCosts is off.
  const built = buildHomeDashboard({
    projects: INITIAL_PROJECTS,
    quotes: INITIAL_QUOTES,
    now: '2026-12-16T00:00:00.000Z',
    source: 'demo'
  });
  const redacted = redactHomeDashboardCosts(built);
  assert.equal(redacted.grossProfit.valueExGst, 0);
  assert.equal(redacted.grossProfit.rows.length, 0);
  assert.equal(redacted.grossProfit.percent, null);
  assert.equal(redacted.belowMinimumGp.rows.length, 0);
  assert.equal(redacted.gpTrend.months.length, 0);
  assert.equal(redacted.gpTrend.hasActivity, false);
  assert.equal(redacted.posAwaiting.valueExGst, 0);
  assert.equal(redacted.posLate.valueExGst, 0);
  assert.ok(
    redacted.notes.some((note) => note.toLowerCase().includes('hidden for your access')),
    'redacted dashboard must explain why figures are hidden'
  );
  assert.equal(redacted.pipeline.count, built.pipeline.count, 'sell pipeline stays visible');
  for (const row of [...redacted.posAwaiting.rows, ...redacted.posLate.rows]) {
    assert.equal('valueExGst' in row, false, 'PO row value must be removed');
  }

  // 3. Staff auth local fallback is refused in a hosted/production runtime.
  const savedEnv = {
    SUPABASE_URL: process.env.SUPABASE_URL,
    VITE_SUPABASE_URL: process.env.VITE_SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    VITE_SUPABASE_ANON_KEY: process.env.VITE_SUPABASE_ANON_KEY,
    VERCEL: process.env.VERCEL,
    VERCEL_ENV: process.env.VERCEL_ENV,
    NODE_ENV: process.env.NODE_ENV
  };
  for (const key of [
    'SUPABASE_URL',
    'VITE_SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'VITE_SUPABASE_ANON_KEY',
    'VERCEL',
    'VERCEL_ENV'
  ]) {
    delete process.env[key];
  }
  process.env.NODE_ENV = 'development';
  try {
    const local = await requireStaffActor({ headers: {} } as unknown as express.Request);
    assert.equal(local.ok, true);
    if (local.ok) {
      assert.equal(local.actor.mode, 'local');
      assert.equal(local.actor.authority.manageSettings, true);
    }

    process.env.VERCEL = '1';
    process.env.VERCEL_ENV = 'production';
    const blocked = await requireStaffActor({ headers: {} } as unknown as express.Request);
    assert.equal(blocked.ok, false, 'local admin fallback must be blocked on Vercel');
  } finally {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }

  // 4. MCP staff JWT respects authority switches, job scope and cost redaction.
  const store = createMcpStore({ seedInitialData: true, supabaseClient: null });
  const scopedOverrides = {
    viewAllJobs: false,
    viewCosts: false,
    createJobs: false,
    changeStage: true
  };
  const scopedActor: McpActor = {
    actorId: 'scoped-estimator-1',
    actorName: 'Scoped Estimator',
    role: 'estimator',
    scopes: defaultScopesForRole('estimator'),
    authenticated: true,
    authSource: 'supabase_jwt',
    authority: resolveAuthority('estimator', scopedOverrides),
    authorityOverrides: scopedOverrides,
    crewIds: []
  };

  const emptyList = await executeMcpTool({
    tool: 'apex_list_jobs',
    arguments: {},
    actor: scopedActor,
    store
  });
  assert.equal(emptyList.httpStatus, 200);
  if (emptyList.body.ok) {
    const data = emptyList.body.data as { jobs: Array<{ id: string }> };
    assert.equal(data.jobs.length, 0, 'scoped actor with no assignments sees no seeded jobs');
  }

  const hiddenGet = await executeMcpTool({
    tool: 'apex_get_job',
    arguments: { jobId: 'proj-1' },
    actor: scopedActor,
    store
  });
  assert.equal(hiddenGet.httpStatus, 403, 'scoped actor cannot read an unassigned job');

  const deniedCreate = await executeMcpTool({
    tool: 'apex_create_job',
    arguments: {
      title: 'Blocked Scoped Job',
      client: 'Scope Client',
      siteAddress: '1 Scope Street, Auckland'
    },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: scopedActor,
    store
  });
  assert.equal(deniedCreate.httpStatus, 403, 'createJobs off blocks job creation');

  const base = INITIAL_PROJECTS[0];
  const visible = await store.createJob({
    actorId: scopedActor.actorId,
    project: {
      ...base,
      id: crypto.randomUUID(),
      projectNumber: 'ARCH-TEST-900',
      title: 'Scoped Estimator Job',
      clientName: 'Scope Client',
      siteAddress: '1 Scope Street, Auckland',
      jobStage: 'enquiry_measure',
      createdBy: scopedActor.actorId
    } as Project
  });

  const scopedList = await executeMcpTool({
    tool: 'apex_list_jobs',
    arguments: {},
    actor: scopedActor,
    store
  });
  assert.equal(scopedList.httpStatus, 200);
  if (scopedList.body.ok) {
    const data = scopedList.body.data as { jobs: Array<{ id: string }> };
    assert.deepEqual(
      data.jobs.map((job) => job.id),
      [visible.project.id],
      'created job is in scope for the scoped actor'
    );
  }

  const stageMove = await executeMcpTool({
    tool: 'apex_update_job_meta',
    arguments: {
      jobId: visible.project.id,
      expectedUpdatedAt: visible.updatedAt,
      jobStage: 'quoting'
    },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: scopedActor,
    store
  });
  assert.equal(stageMove.httpStatus, 200, 'changeStage on stays usable with createJobs off');

  const coreEditDenied = await executeMcpTool({
    tool: 'apex_update_job_meta',
    arguments: {
      jobId: visible.project.id,
      expectedUpdatedAt: (stageMove.body.ok
        ? (stageMove.body.data as { updatedAt: string }).updatedAt
        : visible.updatedAt),
      title: 'Renamed Without Create Jobs'
    },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: scopedActor,
    store
  });
  assert.equal(coreEditDenied.httpStatus, 403, 'core job edits require createJobs');

  const costQuote = {
    ...INITIAL_QUOTES[0],
    id: 'quote-scoped-test',
    projectId: visible.project.id,
    quoteNumber: 'QT-TEST-900',
    title: 'Scoped Quote',
    status: 'sent' as Quote['status'],
    version: 1,
    isLocked: false,
    totalNZD: 10000,
    subtotalNZD: 8695.65,
    costTotalNZD: 6000,
    marginPercent: 40,
    markupPercent: 66
  };
  await store.saveQuote({ quote: costQuote });
  const quoteRead = await executeMcpTool({
    tool: 'apex_get_quote',
    arguments: { jobId: visible.project.id },
    actor: scopedActor,
    store
  });
  assert.equal(quoteRead.httpStatus, 200);
  assert.equal(quoteRead.body.ok, true);
  if (quoteRead.body.ok) {
    const serialized = JSON.stringify(quoteRead.body.data);
    assert.ok(!serialized.includes('costTotalNZD'), 'MCP JWT read must strip cost total');
    assert.ok(!serialized.includes('marginPercent'), 'MCP JWT read must strip margin');
    assert.ok(!serialized.includes('markupPercent'), 'MCP JWT read must strip markup');
  }

  console.log('serverAuthority tests passed');
}

runServerAuthorityTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
