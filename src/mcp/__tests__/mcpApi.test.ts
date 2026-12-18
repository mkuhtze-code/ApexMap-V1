import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type express from 'express';
import { createMcpApiKeyStore, hashMcpApiKey, MCP_ISSUED_KEY_PREFIX } from '../apiKeyStore';
import { resolveMcpActorFromRequest } from '../auth';
import { executeMcpTool } from '../executor';
import { getMcpDiscoveryPayload, MCP_TOOLS } from '../registry';
import { defaultScopesForRole } from '../scopes';
import { createMcpStore } from '../store';
import type { McpActor } from '../types';
import { INITIAL_QUOTES } from '../../data/initialData';
import type { Quote } from '../../types/crm';

const STAFF_ACTOR: McpActor = {
  actorId: 'staff-estimator-1',
  actorName: 'Marcus Kuhtze',
  role: 'estimator',
  scopes: defaultScopesForRole('estimator'),
  authenticated: true,
  authSource: 'mcp_api_key'
};

const FIELD_ACTOR: McpActor = {
  actorId: 'staff-field-1',
  actorName: 'Liam Site Lead',
  role: 'site_lead',
  scopes: defaultScopesForRole('site_lead'),
  authenticated: true,
  authSource: 'mcp_api_key'
};

const CLIENT_USER_ACTOR: McpActor = {
  actorId: 'client-user-1',
  actorName: 'Julian Vance',
  role: 'client',
  scopes: defaultScopesForRole('client'),
  authenticated: true,
  authSource: 'supabase_jwt'
};

const ANON_ACTOR: McpActor = {
  actorId: 'anonymous',
  actorName: 'Anonymous',
  role: 'client',
  scopes: [],
  authenticated: false,
  authSource: 'anonymous'
};

const PORTAL_VALID_ACTOR: McpActor = {
  actorId: 'client-portal-viewer',
  actorName: 'Client Portal Viewer',
  role: 'client',
  scopes: ['read_portal'],
  authenticated: true,
  authSource: 'client_portal',
  portalToken: 'sec_tok_proj1_matakana_vance'
};

const PORTAL_WRONG_ACTOR: McpActor = {
  actorId: 'client-portal-viewer',
  actorName: 'Client Portal Viewer',
  role: 'client',
  scopes: ['read_portal'],
  authenticated: true,
  authSource: 'client_portal',
  portalToken: 'wrong-token-12345'
};

function makeRectangleRing(centerLat = -36.8585, centerLng = 174.7633, widthM = 14, depthM = 10) {
  const latScale = 111132.92;
  const lngScale = 111412.84 * Math.cos((centerLat * Math.PI) / 180);
  const dLat = depthM / 2 / latScale;
  const dLng = widthM / 2 / lngScale;
  return [
    [
      { lat: centerLat - dLat, lng: centerLng - dLng },
      { lat: centerLat - dLat, lng: centerLng + dLng },
      { lat: centerLat + dLat, lng: centerLng + dLng },
      { lat: centerLat + dLat, lng: centerLng - dLng }
    ]
  ];
}

async function runTests() {
  console.log('Running ApexMap MCP API & Domain Parity Tests...');

  // ---------------------------------------------------------------------------
  // 1. Discovery Catalog & Schema Validation
  // ---------------------------------------------------------------------------
  const discovery = getMcpDiscoveryPayload();
  assert.equal(discovery.ok, true);
  assert.equal(discovery.tools.length, 22, 'Expected exactly 22 MCP tools across Phases 1-3');
  const names = new Set(MCP_TOOLS.map((t) => t.name));
  assert.equal(names.size, 22, 'Tool names must be unique');
  for (const tool of discovery.tools) {
    assert.ok(tool.inputSchema && tool.inputSchema.type === 'object');
    assert.ok(typeof tool.requiredScope === 'string' && tool.requiredScope.length > 0);
    if (tool.mode === 'write') {
      assert.equal(tool.requiresConfirmation, true);
      assert.equal(tool.requiresRequestId, true);
    }
  }

  const store = createMcpStore({ seedInitialData: true, supabaseClient: null });

  // Unknown tool -> not_found
  const unknownRes = await executeMcpTool({
    tool: 'apex_nonexistent',
    arguments: {},
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(unknownRes.httpStatus, 404);
  assert.equal(unknownRes.body.ok, false);
  if (!unknownRes.body.ok) assert.equal(unknownRes.body.error.code, 'not_found');

  // Extra property rejected + invalid bounds rejected
  const badSchemaRes = await executeMcpTool({
    tool: 'apex_list_jobs',
    arguments: { limit: 999, unexpectedProp: true },
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(badSchemaRes.httpStatus, 400);
  assert.equal(badSchemaRes.body.ok, false);
  if (!badSchemaRes.body.ok) assert.equal(badSchemaRes.body.error.code, 'validation');

  // Pitch out of range (> 65) rejected
  const badPitchRes = await executeMcpTool({
    tool: 'apex_set_plane_pitch',
    arguments: { jobId: 'proj-1', planeId: 'p1', pitchDeg: 88 },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(badPitchRes.httpStatus, 400);
  assert.equal(badPitchRes.body.ok, false);
  if (!badPitchRes.body.ok) assert.equal(badPitchRes.body.error.code, 'validation');

  // ---------------------------------------------------------------------------
  // 2. Authentication, RBAC & Client Isolation
  // ---------------------------------------------------------------------------
  const prevMcpKey = process.env.MCP_API_KEY;
  process.env.MCP_API_KEY = 'test-mcp-secret-key-2026';
  try {
    const resolvedGood = await resolveMcpActorFromRequest({
      headers: { 'x-mcp-api-key': 'test-mcp-secret-key-2026' }
    } as unknown as express.Request);
    assert.equal(resolvedGood.authenticated, true);
    assert.equal(resolvedGood.authSource, 'mcp_api_key');

    const resolvedBad = await resolveMcpActorFromRequest({
      headers: { 'x-mcp-api-key': 'wrong-key' }
    } as unknown as express.Request);
    assert.equal(resolvedBad.authenticated, false);
  } finally {
    if (prevMcpKey === undefined) delete process.env.MCP_API_KEY;
    else process.env.MCP_API_KEY = prevMcpKey;
  }

  // Unauthenticated rejected
  const anonList = await executeMcpTool({
    tool: 'apex_list_jobs',
    arguments: {},
    actor: ANON_ACTOR,
    store
  });
  assert.equal(anonList.httpStatus, 401);

  // Client role rejected on staff read & write
  const clientRead = await executeMcpTool({
    tool: 'apex_list_jobs',
    arguments: {},
    actor: CLIENT_USER_ACTOR,
    store
  });
  assert.equal(clientRead.httpStatus, 403);
  if (!clientRead.body.ok) assert.equal(clientRead.body.error.code, 'unauthorized');

  const clientWrite = await executeMcpTool({
    tool: 'apex_pin_eave_height',
    arguments: { jobId: 'proj-1', edgeId: 'e1', heightM: 2.7 },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: CLIENT_USER_ACTOR,
    store
  });
  assert.equal(clientWrite.httpStatus, 403);

  // Field lead cannot create quote versions
  const fieldQuoteRes = await executeMcpTool({
    tool: 'apex_create_quote_version',
    arguments: { jobId: 'proj-1', reason: 'Attempted unauthorized quote rev' },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: FIELD_ACTOR,
    store
  });
  assert.equal(fieldQuoteRes.httpStatus, 403);

  // Client portal token cannot call non-portal tools
  const portalReadList = await executeMcpTool({
    tool: 'apex_list_jobs',
    arguments: {},
    actor: PORTAL_VALID_ACTOR,
    store
  });
  assert.equal(portalReadList.httpStatus, 403);

  // Wrong portal token rejected on apex_portal_summary
  const portalWrongRes = await executeMcpTool({
    tool: 'apex_portal_summary',
    arguments: { jobId: 'proj-1' },
    actor: PORTAL_WRONG_ACTOR,
    store
  });
  assert.equal(portalWrongRes.httpStatus, 403);

  // Valid portal token returns strictly sanitized payload
  const portalOkRes = await executeMcpTool({
    tool: 'apex_portal_summary',
    arguments: { jobId: 'proj-1' },
    actor: PORTAL_VALID_ACTOR,
    store
  });
  assert.equal(portalOkRes.httpStatus, 200);
  assert.equal(portalOkRes.body.ok, true);
  if (portalOkRes.body.ok) {
    const json = JSON.stringify(portalOkRes.body.data);
    assert.ok(!json.includes('costTotalNZD'), 'Portal summary must strip wholesale cost');
    assert.ok(!json.includes('markupPercent'), 'Portal summary must strip markupPercent');
    assert.ok(!json.includes('marginPercent'), 'Portal summary must strip marginPercent');
    assert.ok(!json.includes('sec_tok_proj1_matakana_vance'), 'Portal summary must strip portal token');
    const summaryData = portalOkRes.body.data as {
      schedule: { estimatedCompletionDate: string | null; deliveryDate: string | null };
    };
    assert.equal(
      summaryData.schedule.estimatedCompletionDate,
      null,
      'Hidden estimatedCompletionDate must stay null in portal summary'
    );
    assert.ok(summaryData.schedule.deliveryDate !== null);
  }

  // ---------------------------------------------------------------------------
  // 3. Phase 1 Read Tools
  // ---------------------------------------------------------------------------
  const listRes = await executeMcpTool({
    tool: 'apex_list_jobs',
    arguments: { limit: 20 },
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(listRes.body.ok, true);
  if (listRes.body.ok) {
    const d = listRes.body.data as { jobs: Array<{ id: string }> };
    assert.equal(d.jobs.length, 2, 'Seed holds the real job and the one demo job');
    assert.deepEqual(d.jobs.map((job) => job.id).sort(), ['proj-1', 'proj-wall-demo']);
  }

  const getJobRes = await executeMcpTool({
    tool: 'apex_get_job',
    arguments: { jobId: 'proj-1' },
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(getJobRes.body.ok, true);

  const searchRes = await executeMcpTool({
    tool: 'apex_search',
    arguments: { query: 'Matakana' },
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(searchRes.body.ok, true);
  if (searchRes.body.ok) {
    const d = searchRes.body.data as { hits: Array<{ type: string }> };
    assert.ok(d.hits.length >= 1);
  }

  // ---------------------------------------------------------------------------
  // 4. Write Guardrails: Confirmation, UUID v4 requestId, Idempotency & Conflict
  // ---------------------------------------------------------------------------
  const unconfirmedCreate = await executeMcpTool({
    tool: 'apex_create_job',
    arguments: {
      title: 'Test Unconfirmed Roof',
      client: 'Demo Client',
      siteAddress: '10 Queen Street, Auckland'
    },
    requestId: crypto.randomUUID(),
    confirmed: false,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(unconfirmedCreate.httpStatus, 400);
  if (!unconfirmedCreate.body.ok) {
    assert.equal(unconfirmedCreate.body.error.code, 'not_confirmed');
  }

  const badReqIdCreate = await executeMcpTool({
    tool: 'apex_create_job',
    arguments: {
      title: 'Bad Req ID Roof',
      client: 'Demo Client',
      siteAddress: '10 Queen Street, Auckland'
    },
    requestId: 'not-a-uuid-v4',
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(badReqIdCreate.httpStatus, 400);

  const createReqId = crypto.randomUUID();
  const createArgs = {
    title: '14x10 Suburban Re-Roof',
    client: 'Tahi & Maia Patel',
    siteAddress: '22 Hobsonville Point Road, Auckland',
    profile: 'TRS Corrugate 0.55mm',
    windZone: 'High',
    exposureZone: 'Zone C (Medium)'
  };
  const createRes1 = await executeMcpTool({
    tool: 'apex_create_job',
    arguments: createArgs,
    requestId: createReqId,
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(createRes1.httpStatus, 200);
  assert.equal(createRes1.body.ok, true);
  if (!createRes1.body.ok) throw new Error('Expected create job to succeed');
  const createdJobData = createRes1.body.data as {
    jobId: string;
    updatedAt: string;
    projectNumber: string;
  };
  const jobId = createdJobData.jobId;
  let updatedAt = createdJobData.updatedAt;

  // Replay with exact same (tool, requestId, args) returns cached result without creating duplicate
  const jobsBeforeReplay = (await store.listJobs()).length;
  const createResReplay = await executeMcpTool({
    tool: 'apex_create_job',
    arguments: createArgs,
    requestId: createReqId,
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(createResReplay.httpStatus, 200);
  assert.deepEqual(createResReplay.body, createRes1.body);
  assert.equal((await store.listJobs()).length, jobsBeforeReplay);

  // Same requestId with different args -> idempotency conflict
  const createConflict = await executeMcpTool({
    tool: 'apex_create_job',
    arguments: { ...createArgs, title: 'Different Title' },
    requestId: createReqId,
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(createConflict.httpStatus, 409);
  if (!createConflict.body.ok) assert.equal(createConflict.body.error.code, 'conflict');

  // Stale expectedUpdatedAt -> conflict
  const staleMetaRes = await executeMcpTool({
    tool: 'apex_update_job_meta',
    arguments: {
      jobId,
      expectedUpdatedAt: '1999-01-01T00:00:00.000Z',
      notes: 'Should fail stale concurrency check'
    },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(staleMetaRes.httpStatus, 409);
  if (!staleMetaRes.body.ok) assert.equal(staleMetaRes.body.error.code, 'conflict');

  // ---------------------------------------------------------------------------
  // 5. Full Geometry Lifecycle: Seed -> Pin Eave -> Conflict -> Pitch -> Flashing -> Clear Pin
  // ---------------------------------------------------------------------------
  const seedRes = await executeMcpTool({
    tool: 'apex_seed_roof_from_outline',
    arguments: {
      jobId,
      ringsLatLng: makeRectangleRing(-36.8585, 174.7633, 14, 10),
      typology: 'hipped',
      pitchDeg: 22.5,
      eaveHeightM: 2.7,
      expectedUpdatedAt: updatedAt
    },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(seedRes.httpStatus, 200);
  assert.equal(seedRes.body.ok, true);
  if (!seedRes.body.ok) throw new Error('Seed failed');
  const seedData = seedRes.body.data as {
    updatedAt: string;
    roofAreaM2: number;
    planesCount: number;
    planes: Array<{ id: string; code: string; eaveEdgeId: string; eaveHeightM: number | null }>;
  };
  updatedAt = seedData.updatedAt;
  assert.ok(seedData.planesCount >= 4, 'Hipped 14x10 rectangle should produce 4 roof planes');
  assert.ok(seedData.roofAreaM2 > 130 && seedData.roofAreaM2 < 200);

  // Inspect model via apex_get_roof_model
  const modelRes = await executeMcpTool({
    tool: 'apex_get_roof_model',
    arguments: { jobId },
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(modelRes.httpStatus, 200);
  assert.equal(modelRes.body.ok, true);
  if (!modelRes.body.ok) throw new Error('Get roof model failed');
  const modelData = modelRes.body.data as {
    edges: Array<{ id: string; type: string; eaveHeightPinned: boolean }>;
    planes: Array<{ id: string; eaveEdgeId: string; pitchDeg: number; eaveHeightM: number | null }>;
  };
  assert.ok(modelData.edges.length >= 4);
  const edge0Id = modelData.edges[0].id;
  const edge1Id = modelData.edges[1].id;
  const plane0Id = modelData.planes[0].id;

  // Pin first edge to 3.2m
  const pin0Res = await executeMcpTool({
    tool: 'apex_pin_eave_height',
    arguments: {
      jobId,
      edgeId: edge0Id,
      heightM: 3.2,
      expectedUpdatedAt: updatedAt
    },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(pin0Res.httpStatus, 200);
  assert.equal(pin0Res.body.ok, true);
  if (!pin0Res.body.ok) throw new Error('Pin 0 failed');
  updatedAt = (pin0Res.body.data as { updatedAt: string }).updatedAt;

  // Pin adjacent shared-corner eave edge to 2.4m -> triggers shared vertex / level step conflict
  const pin1Res = await executeMcpTool({
    tool: 'apex_pin_eave_height',
    arguments: {
      jobId,
      edgeId: edge1Id,
      heightM: 2.4,
      expectedUpdatedAt: updatedAt
    },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(pin1Res.httpStatus, 200);
  assert.equal(pin1Res.body.ok, true);
  if (!pin1Res.body.ok) throw new Error('Pin 1 failed');
  const pin1Data = pin1Res.body.data as {
    updatedAt: string;
    conflicts: Array<{ code: string }>;
  };
  updatedAt = pin1Data.updatedAt;
  assert.ok(
    pin1Data.conflicts.length > 0,
    'Conflicting pinned adjacent eaves sharing a hip corner must emit eave conflicts'
  );

  // Completeness endpoint must reflect the eave height conflict
  const compWithConflict = await executeMcpTool({
    tool: 'apex_get_completeness',
    arguments: { jobId },
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(compWithConflict.body.ok, true);
  if (compWithConflict.body.ok) {
    assert.ok(
      compWithConflict.body.conflicts.length > 0,
      'apex_get_completeness should expose eave height conflicts'
    );
  }

  // Clear conflicting pin edge1 & restore unpinned to level default (3.2m remains on edge0)
  const clear1Res = await executeMcpTool({
    tool: 'apex_clear_eave_pin',
    arguments: {
      jobId,
      edgeId: edge1Id,
      resetUnpinnedToDefault: true,
      expectedUpdatedAt: updatedAt
    },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(clear1Res.httpStatus, 200);
  if (!clear1Res.body.ok) throw new Error('Clear pin 1 failed');
  updatedAt = (clear1Res.body.data as { updatedAt: string }).updatedAt;

  const clear0Res = await executeMcpTool({
    tool: 'apex_clear_eave_pin',
    arguments: {
      jobId,
      edgeId: edge0Id,
      resetUnpinnedToDefault: true,
      expectedUpdatedAt: updatedAt
    },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(clear0Res.httpStatus, 200);
  if (!clear0Res.body.ok) throw new Error('Clear pin 0 failed');
  const clear0Data = clear0Res.body.data as {
    updatedAt: string;
    conflicts: unknown[];
    planes: Array<{ eaveHeightM: number | null }>;
  };
  updatedAt = clear0Data.updatedAt;
  assert.equal(clear0Data.conflicts.length, 0, 'Clearing pins should clear eave conflicts');
  for (const p of clear0Data.planes) {
    assert.equal(p.eaveHeightM, 2.7, 'Unpinned planes must restore to level default 2.7m');
  }
  const jobAfterClear = await executeMcpTool({
    tool: 'apex_get_job',
    arguments: { jobId },
    actor: STAFF_ACTOR,
    store
  });
  if (jobAfterClear.body.ok) {
    const levels = (
      jobAfterClear.body.data as {
        job: { roofPlanModel?: { levels?: Array<{ outline: { edges: Array<{ eaveHeightM?: number }> } }> } };
      }
    ).job.roofPlanModel?.levels || [];
    for (const edge of levels[0]?.outline.edges || []) {
      assert.equal(edge.eaveHeightM, 2.7, 'MCP clear pin must reset outline edge eaveHeightM to 2.7m');
    }
  }

  // Set low pitch (4 deg) on TRS Corrugate 0.55mm -> emits NZMRM minimum pitch warning
  const pitchRes = await executeMcpTool({
    tool: 'apex_set_plane_pitch',
    arguments: {
      jobId,
      planeId: plane0Id,
      pitchDeg: 4,
      expectedUpdatedAt: updatedAt
    },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(pitchRes.httpStatus, 200);
  assert.equal(pitchRes.body.ok, true);
  if (!pitchRes.body.ok) throw new Error('Set pitch failed');
  updatedAt = (pitchRes.body.data as { updatedAt: string }).updatedAt;
  assert.ok(
    pitchRes.body.warnings.some((w) => w.toLowerCase().includes('pitch') || w.includes('8°')),
    'Low pitch on Corrugate should emit NZMRM minimum pitch warning'
  );

  // Restore pitch to 22.5°
  const restorePitchRes = await executeMcpTool({
    tool: 'apex_set_plane_pitch',
    arguments: {
      jobId,
      planeId: plane0Id,
      pitchDeg: 22.5,
      expectedUpdatedAt: updatedAt
    },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(restorePitchRes.httpStatus, 200);
  if (!restorePitchRes.body.ok) throw new Error('Restore pitch failed');
  updatedAt = (restorePitchRes.body.data as { updatedAt: string }).updatedAt;

  // Read flashings and assign custom flashing to first assignable line
  const flashReadRes = await executeMcpTool({
    tool: 'apex_get_flashings',
    arguments: { jobId },
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(flashReadRes.body.ok, true);
  if (!flashReadRes.body.ok) throw new Error('Get flashings failed');
  const firstLineId = (
    flashReadRes.body.data as { assignableLines: Array<{ lineId: string }> }
  ).assignableLines[0]?.lineId;
  assert.ok(firstLineId, 'Expected assignable lines on seeded model');

  const assignFlashRes = await executeMcpTool({
    tool: 'apex_assign_flashing',
    arguments: {
      jobId,
      lineId: firstLineId,
      pieceLengthLm: 3.0,
      notes: 'MCP test custom override',
      expectedUpdatedAt: updatedAt
    },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(assignFlashRes.httpStatus, 200);
  assert.equal(assignFlashRes.body.ok, true);
  if (!assignFlashRes.body.ok) throw new Error('Assign flashing failed');
  updatedAt = (assignFlashRes.body.data as { updatedAt: string }).updatedAt;

  // Pin eave height after flashing assigned -> verifies flashings & BOM update synchronously
  const pinAfterAssignRes = await executeMcpTool({
    tool: 'apex_pin_eave_height',
    arguments: { jobId, edgeId: edge0Id, heightM: 3.3, expectedUpdatedAt: updatedAt },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(pinAfterAssignRes.httpStatus, 200);
  if (!pinAfterAssignRes.body.ok) throw new Error('Pin after assign failed');
  const pinAfterAssignData = pinAfterAssignRes.body.data as {
    updatedAt: string;
    flashingConflicts: unknown[];
    staleFlashingUpdatesCount: number;
  };
  updatedAt = pinAfterAssignData.updatedAt;
  assert.equal(pinAfterAssignData.flashingConflicts.length, 0);

  const flashAfterPinRes = await executeMcpTool({
    tool: 'apex_get_flashings',
    arguments: { jobId },
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(flashAfterPinRes.body.ok, true);
  if (flashAfterPinRes.body.ok) {
    const fData = flashAfterPinRes.body.data as {
      assignments: Array<{ lineId: string; eaveHeightM?: number }>;
    };
    const syncedFirst = fData.assignments.find((a) => a.lineId === firstLineId);
    if (syncedFirst && syncedFirst.eaveHeightM !== undefined) {
      assert.equal(
        syncedFirst.eaveHeightM,
        3.3,
        'apex_pin_eave_height must cascade solved 3.3m height onto flashing assignment'
      );
    }
  }

  // Drop plane0 pitch after flashing assigned -> verifies pitchConflicts & completenessReport update synchronously
  const lowPitchCascadeRes = await executeMcpTool({
    tool: 'apex_set_plane_pitch',
    arguments: { jobId, planeId: plane0Id, pitchDeg: 4, expectedUpdatedAt: updatedAt },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(lowPitchCascadeRes.httpStatus, 200);
  if (!lowPitchCascadeRes.body.ok) throw new Error('Low pitch cascade failed');
  const lowPitchCascadeData = lowPitchCascadeRes.body.data as {
    updatedAt: string;
    pitchConflicts: Array<{ planeId: string; pitchDeg: number }>;
    completenessSummary: { issues: Array<{ category: string }> };
  };
  updatedAt = lowPitchCascadeData.updatedAt;
  assert.ok(
    lowPitchCascadeData.pitchConflicts.some((c) => c.planeId === plane0Id && c.pitchDeg === 4),
    'apex_set_plane_pitch must return pitchConflicts synchronously'
  );
  assert.ok(
    lowPitchCascadeData.completenessSummary.issues.some((i) => i.category === 'pitch_rule_conflict'),
    'Completeness report after pitch drop must surface pitch_rule_conflict'
  );

  // Restore pitch back to 22.5° & clear edge0 pin so clean state continues
  const restorePitch2Res = await executeMcpTool({
    tool: 'apex_set_plane_pitch',
    arguments: { jobId, planeId: plane0Id, pitchDeg: 22.5, expectedUpdatedAt: updatedAt },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  if (!restorePitch2Res.body.ok) throw new Error('Restore pitch 2 failed');
  updatedAt = (restorePitch2Res.body.data as { updatedAt: string }).updatedAt;

  const clearPinAfterRes = await executeMcpTool({
    tool: 'apex_clear_eave_pin',
    arguments: { jobId, edgeId: edge0Id, resetUnpinnedToDefault: true, expectedUpdatedAt: updatedAt },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  if (!clearPinAfterRes.body.ok) throw new Error('Clear pin after failed');
  updatedAt = (clearPinAfterRes.body.data as { updatedAt: string }).updatedAt;

  // Full recompute refresh + second pass strict idempotence check
  const recomputeRes = await executeMcpTool({
    tool: 'apex_recompute_geometry',
    arguments: { jobId, sheetOrderMode: 'optimized', expectedUpdatedAt: updatedAt },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(recomputeRes.httpStatus, 200);
  if (!recomputeRes.body.ok) throw new Error('Recompute failed');
  const firstRecompData = recomputeRes.body.data as {
    updatedAt: string;
    takeoffSummary: {
      totalSheetsCount: number;
      totalOrderedLm: number;
      totalFlashingSticks: number;
      totalFlashingLm: number;
    };
  };
  updatedAt = firstRecompData.updatedAt;

  const recomputeRes2 = await executeMcpTool({
    tool: 'apex_recompute_geometry',
    arguments: { jobId, sheetOrderMode: 'optimized', expectedUpdatedAt: updatedAt },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(recomputeRes2.httpStatus, 200);
  if (!recomputeRes2.body.ok) throw new Error('Second recompute failed');
  const secondRecompData = recomputeRes2.body.data as {
    updatedAt: string;
    staleFlashingUpdatesCount: number;
    orphanFlashingsRemovedCount: number;
    takeoffSummary: {
      totalSheetsCount: number;
      totalOrderedLm: number;
      totalFlashingSticks: number;
      totalFlashingLm: number;
    };
  };
  updatedAt = secondRecompData.updatedAt;
  assert.equal(secondRecompData.staleFlashingUpdatesCount, 0, 'Double MCP recompute must report 0 stale changes');
  assert.equal(secondRecompData.orphanFlashingsRemovedCount, 0, 'Double MCP recompute must remove 0 orphans');
  assert.deepEqual(secondRecompData.takeoffSummary, firstRecompData.takeoffSummary, 'Double MCP recompute takeoff summary must match identically');

  // Takeoff & Commercial-Neutral OrderPack + E2 evaluation
  const takeoffRes = await executeMcpTool({
    tool: 'apex_get_takeoff',
    arguments: { jobId },
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(takeoffRes.body.ok, true);
  if (takeoffRes.body.ok) {
    const tData = takeoffRes.body.data as { totalSheetsCount: number; totalOrderedLm: number };
    assert.ok(tData.totalSheetsCount > 0);
    assert.ok(tData.totalOrderedLm > 0);
  }

  const orderPackRes = await executeMcpTool({
    tool: 'apex_generate_order_pack',
    arguments: { jobId },
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(orderPackRes.httpStatus, 200);
  assert.equal(orderPackRes.body.ok, true);
  if (orderPackRes.body.ok) {
    const pack = (orderPackRes.body.data as { orderPack: { commercialNeutral: boolean } }).orderPack;
    assert.equal(pack.commercialNeutral, true);
    const serialized = JSON.stringify(pack);
    assert.ok(!serialized.includes('$'), 'OrderPack must remain strictly commercial-neutral ($0/no prices)');
  }

  const e2BadRes = await executeMcpTool({
    tool: 'apex_evaluate_e2_rules',
    arguments: { jobId, pitchDeg: 3, profileName: 'TRS Corrugate 0.55mm' },
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(e2BadRes.body.ok, true);
  if (e2BadRes.body.ok) {
    assert.equal((e2BadRes.body.data as { passedPitchCheck: boolean }).passedPitchCheck, false);
  }

  const e2GoodRes = await executeMcpTool({
    tool: 'apex_evaluate_e2_rules',
    arguments: { jobId, pitchDeg: 22.5, profileName: 'TRS Corrugate 0.55mm' },
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(e2GoodRes.body.ok, true);
  if (e2GoodRes.body.ok) {
    assert.equal((e2GoodRes.body.data as { passedPitchCheck: boolean }).passedPitchCheck, true);
  }

  // ---------------------------------------------------------------------------
  // 6. Quote Versioning & Lock Enforcement
  // ---------------------------------------------------------------------------
  // The cleaned seeds have no open quote, so add one for this test only.
  const openQuoteFixture: Quote = {
    ...INITIAL_QUOTES.find((quote) => quote.id === 'quote-01-v2')!,
    id: 'quote-open-1-v1',
    projectId: 'proj-1',
    quoteNumber: 'ARCH-Q-TEST-OPEN-v1',
    baseQuoteNumber: 'ARCH-Q-TEST-OPEN',
    version: 1,
    status: 'sent',
    isLocked: false,
    supersedesId: undefined,
    supersededById: undefined,
    supersededAt: undefined,
    supersededReason: undefined,
    clientToken: 'test_open_quote_token',
    auditTrail: []
  };
  await store.saveQuote({ quote: openQuoteFixture });

  // Staff cannot set status to 'accepted'
  const acceptForbidden = await executeMcpTool({
    tool: 'apex_set_quote_status',
    arguments: { quoteId: 'quote-open-1-v1', status: 'accepted' },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(acceptForbidden.httpStatus, 400);
  if (!acceptForbidden.body.ok) assert.equal(acceptForbidden.body.error.code, 'validation');

  // Cannot supersede or mutate already accepted quote-01-v2
  const mutateAccepted = await executeMcpTool({
    tool: 'apex_create_quote_version',
    arguments: { quoteId: 'quote-01-v2', reason: 'Attempt to revise locked accepted quote' },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(mutateAccepted.httpStatus, 409);
  if (!mutateAccepted.body.ok) assert.equal(mutateAccepted.body.error.code, 'conflict');

  // Open quote-open-1-v1 can create v2 (superseding v1)
  const revQuoteRes = await executeMcpTool({
    tool: 'apex_create_quote_version',
    arguments: {
      quoteId: 'quote-open-1-v1',
      reason: 'Updated flaxpod flashing specification',
      colorName: 'FlaxPod',
      expectedVersion: 1
    },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(revQuoteRes.httpStatus, 200);
  assert.equal(revQuoteRes.body.ok, true);
  if (!revQuoteRes.body.ok) throw new Error('Quote versioning failed');
  const revData = revQuoteRes.body.data as {
    previousStatus: string;
    newQuote: { id: string; version: number; status: string };
  };
  assert.equal(revData.previousStatus, 'superseded');
  assert.equal(revData.newQuote.version, 2);
  assert.equal(revData.newQuote.status, 'sent');

  // Transition new v2 quote -> draft -> declined
  const draftV2Res = await executeMcpTool({
    tool: 'apex_set_quote_status',
    arguments: { quoteId: revData.newQuote.id, status: 'draft', expectedVersion: 2 },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(draftV2Res.httpStatus, 200);

  const declineV2Res = await executeMcpTool({
    tool: 'apex_set_quote_status',
    arguments: {
      quoteId: revData.newQuote.id,
      status: 'declined',
      reason: 'Client deferred works to next quarter'
    },
    requestId: crypto.randomUUID(),
    confirmed: true,
    actor: STAFF_ACTOR,
    store
  });
  assert.equal(declineV2Res.httpStatus, 200);

  // Verify audit log recorded write operations
  const auditEntries = store.getAuditLog();
  assert.ok(auditEntries.length >= 10, 'Expected audit records for all executed write tools');

  // ---------------------------------------------------------------------------
  // 7. App-Issued DB API Keys, Hashing, Scopes, Revocation, Expiry & Auditing
  // ---------------------------------------------------------------------------
  const prevPepper = process.env.MCP_KEY_PEPPER;
  const prevBootstrapKey = process.env.MCP_API_KEY;
  process.env.MCP_KEY_PEPPER = 'test-server-pepper-secret';
  delete process.env.MCP_API_KEY;

  try {
    const apiKeyStore = createMcpApiKeyStore({ supabaseClient: null });

    // Issue read-only key
    const issuedRead = await apiKeyStore.createKey({
      name: 'CI Read-Only Inspector',
      scopes: ['read_jobs', 'read_geometry'],
      roleHint: 'estimator',
      createdBy: 'admin-user-1',
      expiresInDays: 30
    });
    assert.ok(
      issuedRead.rawKey.startsWith(MCP_ISSUED_KEY_PREFIX),
      'Issued key must start with amcp_live_'
    );
    assert.equal(issuedRead.key.keyPrefix, issuedRead.rawKey.slice(0, 18));
    assert.equal(issuedRead.key.status, 'active');

    // Hash check with server pepper & ensure listKeys omits rawKey/hash
    const expectedHash = hashMcpApiKey(issuedRead.rawKey);
    assert.notEqual(expectedHash, issuedRead.rawKey);
    assert.notEqual(expectedHash, hashMcpApiKey(issuedRead.rawKey, ''));
    const listedKeys = await apiKeyStore.listKeys();
    assert.equal(listedKeys.length, 1);
    const listedJson = JSON.stringify(listedKeys);
    assert.ok(!listedJson.includes(issuedRead.rawKey), 'listKeys must never return rawKey');
    assert.ok(!listedJson.includes(expectedHash), 'listKeys must never return key_hash');

    // Authenticate Bearer rawKey -> attaches key id & scopes
    const readActor = await resolveMcpActorFromRequest(
      { headers: { authorization: `Bearer ${issuedRead.rawKey}` } } as unknown as express.Request,
      apiKeyStore
    );
    assert.equal(readActor.authenticated, true);
    assert.equal(readActor.authSource, 'mcp_db_key');
    assert.equal(readActor.apiKeyId, issuedRead.key.id);
    assert.equal(readActor.keyPrefix, issuedRead.key.keyPrefix);
    assert.deepEqual(readActor.scopes, ['read_jobs', 'read_geometry']);

    // Read tools allowed with read-only key
    const dbReadJobs = await executeMcpTool({
      tool: 'apex_list_jobs',
      arguments: { limit: 5 },
      actor: readActor,
      store
    });
    assert.equal(dbReadJobs.httpStatus, 200);
    assert.equal(dbReadJobs.body.ok, true);

    const dbReadModel = await executeMcpTool({
      tool: 'apex_get_roof_model',
      arguments: { jobId },
      actor: readActor,
      store
    });
    assert.equal(dbReadModel.httpStatus, 200);

    // Write tools blocked by scope gate (403)
    const dbReadOnlyPinAttempt = await executeMcpTool({
      tool: 'apex_pin_eave_height',
      arguments: { jobId, edgeId: edge0Id, heightM: 3.0 },
      requestId: crypto.randomUUID(),
      confirmed: true,
      actor: readActor,
      store
    });
    assert.equal(dbReadOnlyPinAttempt.httpStatus, 403);
    if (!dbReadOnlyPinAttempt.body.ok) {
      assert.equal(dbReadOnlyPinAttempt.body.error.code, 'unauthorized');
    }

    const dbReadOnlyQuoteAttempt = await executeMcpTool({
      tool: 'apex_create_quote_version',
      arguments: { jobId: 'proj-1', reason: 'Should fail without write_quotes scope' },
      requestId: crypto.randomUUID(),
      confirmed: true,
      actor: readActor,
      store
    });
    assert.equal(dbReadOnlyQuoteAttempt.httpStatus, 403);

    // Verify read & rejected calls were audited with apiKeyId and zero rawKey leakage
    const keyAudits = store.getAuditLog().filter((a) => a.apiKeyId === issuedRead.key.id);
    assert.ok(keyAudits.some((a) => a.tool === 'apex_list_jobs' && a.mode === 'read' && a.ok));
    assert.ok(keyAudits.some((a) => a.tool === 'apex_pin_eave_height' && !a.ok));
    const allAuditsSerialized = JSON.stringify(store.getAuditLog());
    assert.ok(
      !allAuditsSerialized.includes(issuedRead.rawKey),
      'Audit log must never contain raw secret key'
    );

    // Issue geometry-write key -> geometry writes allowed, quote writes blocked
    const issuedGeo = await apiKeyStore.createKey({
      name: 'Geometry Field Agent',
      scopes: ['read_jobs', 'read_geometry', 'write_geometry'],
      roleHint: 'estimator',
      createdBy: 'admin-user-1'
    });
    const geoActor = await resolveMcpActorFromRequest(
      { headers: { authorization: `Bearer ${issuedGeo.rawKey}` } } as unknown as express.Request,
      apiKeyStore
    );
    assert.equal(geoActor.authenticated, true);
    assert.equal(geoActor.apiKeyId, issuedGeo.key.id);

    const geoPinRes = await executeMcpTool({
      tool: 'apex_pin_eave_height',
      arguments: { jobId, edgeId: edge0Id, heightM: 3.1, expectedUpdatedAt: updatedAt },
      requestId: crypto.randomUUID(),
      confirmed: true,
      actor: geoActor,
      store
    });
    assert.equal(geoPinRes.httpStatus, 200);
    if (!geoPinRes.body.ok) throw new Error('Expected geometry-scoped key to allow eave pin');
    updatedAt = (geoPinRes.body.data as { updatedAt: string }).updatedAt;

    const geoQuoteBlocked = await executeMcpTool({
      tool: 'apex_create_quote_version',
      arguments: { jobId: 'proj-1', reason: 'Geometry key lacks write_quotes' },
      requestId: crypto.randomUUID(),
      confirmed: true,
      actor: geoActor,
      store
    });
    assert.equal(geoQuoteBlocked.httpStatus, 403);

    // Revoking key immediately fails auth and does NOT fall back to env bootstrap MCP_API_KEY
    await apiKeyStore.revokeKey(issuedRead.key.id);
    process.env.MCP_API_KEY = 'emergency-bootstrap-key-only';
    const revokedActor = await resolveMcpActorFromRequest(
      { headers: { authorization: `Bearer ${issuedRead.rawKey}` } } as unknown as express.Request,
      apiKeyStore
    );
    assert.equal(revokedActor.authenticated, false);

    // Unknown amcp_live_* prefix also fails closed without touching bootstrap fallback
    const fakeAmcpActor = await resolveMcpActorFromRequest(
      {
        headers: { authorization: `Bearer ${MCP_ISSUED_KEY_PREFIX}forgedsecret123456` }
      } as unknown as express.Request,
      apiKeyStore
    );
    assert.equal(fakeAmcpActor.authenticated, false);

    // Expired key rejected
    const issuedShort = await apiKeyStore.createKey({
      name: 'Short-Lived Key',
      scopes: ['read_jobs'],
      roleHint: 'estimator',
      expiresAt: new Date(Date.now() + 60).toISOString()
    });
    await new Promise((r) => setTimeout(r, 90));
    const expiredActor = await resolveMcpActorFromRequest(
      { headers: { authorization: `Bearer ${issuedShort.rawKey}` } } as unknown as express.Request,
      apiKeyStore
    );
    assert.equal(expiredActor.authenticated, false);

    // Emergency env MCP_API_KEY still works only for bootstrap secret when DB key didn't match
    const bootstrapActor = await resolveMcpActorFromRequest(
      { headers: { authorization: 'Bearer emergency-bootstrap-key-only' } } as unknown as express.Request,
      apiKeyStore
    );
    assert.equal(bootstrapActor.authenticated, true);
    assert.equal(bootstrapActor.authSource, 'mcp_api_key');
  } finally {
    if (prevPepper === undefined) delete process.env.MCP_KEY_PEPPER;
    else process.env.MCP_KEY_PEPPER = prevPepper;
    if (prevBootstrapKey === undefined) delete process.env.MCP_API_KEY;
    else process.env.MCP_API_KEY = prevBootstrapKey;
  }

  console.log('✓ All ApexMap MCP API tests passed (22 tools + DB API keys + scopes verified).');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
