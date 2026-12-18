import assert from 'node:assert/strict';
import {
  buildJobSignal,
  buildLeadSignal,
  buildOperationPulse,
  buildOperationPulseFromProjects,
  findLinkedProjectForLead
} from '../signals';
import {
  buildOpsFieldModel,
  computeOpsSummaryMetrics,
  sortJobEntitiesDeterministically
} from '../fieldModel';
import { INITIAL_LEADS, INITIAL_PROJECTS, INITIAL_QUOTES } from '../../data/initialData';
import { getDefaults as getDefaultCompanySettings } from '../../lib/companySettings';
import { Lead, Project, Quote } from '../../types/crm';

function makeBaseProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'test-proj-1',
    projectNumber: 'ARCH-TEST-01',
    title: 'Test Standing Seam Roof',
    clientName: 'Test Client',
    clientEmail: 'test@example.co.nz',
    architect: 'Studio Test',
    headContractor: 'Test Builders',
    siteAddress: '45 Harbour View Road, Auckland',
    region: 'Auckland',
    roofAreaM2: 240,
    roofPitchDegrees: 8,
    profile: 'Archtech Super Seam 38mm',
    material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
    colorName: 'FlaxPod',
    windZone: 'High',
    exposureZone: 'Zone C (Medium)',
    contractValueNZD: 72000,
    startDate: '2026-10-01',
    targetCompletionDate: '2026-12-01',
    progressPercent: 0,
    status: 'pre_construction',
    jobStage: 'enquiry_measure',
    milestones: [],
    variations: [],
    photos: [],
    ps3Status: 'pending',
    ...overrides
  };
}

function makeQuote(overrides: Partial<Quote> = {}): Quote {
  return {
    id: 'test-q-1',
    projectId: 'test-proj-1',
    quoteNumber: 'ARCH-Q-TEST-1',
    status: 'accepted',
    clientName: 'Test Client',
    clientEmail: 'test@example.co.nz',
    clientPhone: '+64 21 000 000',
    architect: 'Studio Test',
    siteAddress: '45 Harbour View Road, Auckland',
    region: 'Auckland',
    windZone: 'High',
    exposureZone: 'Zone C (Medium)',
    accessDifficulty: 'Single Storey Easy',
    scopeZones: [],
    flashings: [],
    hardwareItems: [],
    freightItems: [],
    labourItems: [],
    upgrades: [],
    roofAreaM2: 240,
    profile: 'Archtech Super Seam 38mm',
    material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
    colorName: 'FlaxPod',
    materialTotalNZD: 25000,
    flashingsTotalNZD: 5000,
    hardwareTotalNZD: 3000,
    freightTotalNZD: 800,
    labourTotalNZD: 24000,
    markupPercent: 20,
    marginPercent: 16.7,
    subtotalNZD: 62608.7,
    gstNZD: 9391.3,
    totalNZD: 72000,
    createdAt: '2026-10-01',
    expiresAt: '2026-10-31',
    ...overrides
  };
}

function makePlane(pitchDeg = 8) {
  return {
    id: 'plane-a',
    code: 'A',
    label: 'A',
    name: 'North Roof',
    color: '#3b82f6',
    planPolygon: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 6 },
      { x: 0, y: 6 }
    ],
    eaveEdgeId: 'e1',
    pitchDeg,
    underlapSide: 'left',
    slopeLength: 6.1,
    area: 61,
    edges: []
  };
}

// 1. Missing geometry -> severity 'attention', nextAction 'open_measure'
{
  const proj = makeBaseProject();
  const sig = buildJobSignal(proj, { quotes: [] });
  assert.equal(sig.hasGeometry, false);
  assert.equal(sig.severity, 'attention');
  assert.equal(sig.nextAction.code, 'open_measure');
  assert.equal(sig.nextAction.targetTool, 'measure_model');
}

// 2. Hard geometry/flashing/completeness conflicts override everything -> 'blocked' & 'resolve_conflicts'
{
  const proj = makeBaseProject({
    roofPlanModel: {
      planes: [makePlane(8)],
      flashingAssignments: [{ id: 'fa-1', lineId: 'l1' }],
      bom: { totalSheetCount: 16 },
      eaveHeightConflicts: [
        {
          id: 'ec-1',
          levelId: 'level-1',
          reason: 'corner_pin_mismatch',
          message: 'Corner pin mismatch 120mm',
          edgeIds: ['e1'],
          planeIds: ['plane-a'],
          discrepancyM: 0.12
        }
      ],
      flashingConflicts: []
    }
  });
  const sig = buildJobSignal(proj, { quotes: [makeQuote({ status: 'accepted' })] });
  assert.equal(sig.geometryConflictCount, 1);
  assert.equal(sig.severity, 'blocked');
  assert.equal(sig.nextAction.code, 'resolve_conflicts');
  assert.equal(sig.nextAction.label, 'Resolve eave conflicts');

  // Recomputing clears conflict -> immediately rebuilds to healthy
  const recomputedProj = {
    ...proj,
    roofPlanModel: {
      ...proj.roofPlanModel,
      eaveHeightConflicts: []
    }
  };
  const clearedSig = buildJobSignal(recomputedProj, { quotes: [makeQuote({ status: 'accepted' })] });
  assert.equal(clearedSig.geometryConflictCount, 0);
  assert.equal(clearedSig.severity, 'healthy');
  assert.equal(clearedSig.nextAction.code, 'open_site');
}

// 3. Flashing conflict priority when no eave conflict -> blocked + Resolve flashing conflicts
{
  const proj = makeBaseProject({
    roofPlanModel: {
      planes: [makePlane(8)],
      flashingAssignments: [],
      flashingConflicts: [
        {
          lineId: 'l-ridge',
          lineLabel: 'Main Ridge',
          previousKind: 'ridge',
          currentKind: 'apron',
          message: 'Line role changed from ridge to apron'
        }
      ]
    }
  });
  const sig = buildJobSignal(proj, { quotes: [] });
  assert.equal(sig.flashingConflictCount, 1);
  assert.equal(sig.severity, 'blocked');
  assert.equal(sig.nextAction.code, 'resolve_conflicts');
  assert.equal(sig.nextAction.label, 'Resolve flashing conflicts');
  assert.equal(sig.nextAction.targetTool, 'flashings');
  assert.equal(sig.nextAction.flashingModeHint, 'assign');
}

// 4. Deterministic nextAction progression chain: flashings -> order -> quote -> site
{
  const quoteDraft = makeQuote({ status: 'draft' });
  const quoteSent = makeQuote({ status: 'sent' });

  const stepFlashings = makeBaseProject({
    roofPlanModel: {
      planes: [makePlane(8)],
      flashingAssignments: []
    }
  });
  const sigFlash = buildJobSignal(stepFlashings, { quotes: [quoteDraft] });
  assert.equal(sigFlash.flashingsReady, false);
  assert.equal(sigFlash.severity, 'attention');
  assert.equal(sigFlash.nextAction.code, 'open_flashings');
  assert.equal(sigFlash.nextAction.targetTool, 'flashings');
  assert.equal(sigFlash.nextAction.flashingModeHint, 'assign');

  const stepOrder = makeBaseProject({
    roofPlanModel: {
      planes: [makePlane(8)],
      flashingAssignments: [{ id: 'fa-1', lineId: 'l1' }]
    }
  });
  const sigOrder = buildJobSignal(stepOrder, { quotes: [quoteDraft] });
  assert.equal(sigOrder.flashingsReady, true);
  assert.equal(sigOrder.orderReady, false);
  assert.equal(sigOrder.severity, 'attention');
  assert.equal(sigOrder.nextAction.code, 'open_order');

  const stepQuote = makeBaseProject({
    roofPlanModel: {
      planes: [makePlane(8)],
      flashingAssignments: [{ id: 'fa-1', lineId: 'l1' }],
      bom: { totalSheetCount: 20 }
    }
  });
  const sigQuote = buildJobSignal(stepQuote, { quotes: [quoteDraft] });
  assert.equal(sigQuote.orderReady, true);
  assert.equal(sigQuote.severity, 'attention');
  assert.equal(sigQuote.nextAction.code, 'open_quote');

  const sigHealthy = buildJobSignal(stepQuote, { quotes: [quoteSent] });
  assert.equal(sigHealthy.severity, 'healthy');
  assert.equal(sigHealthy.nextAction.code, 'open_site');
}

// 5. Completeness report blockers force 'blocked' even with 0 raw conflicts
{
  const proj = makeBaseProject({
    roofPlanModel: {
      planes: [makePlane(8)],
      flashingAssignments: [{ id: 'fa-1', lineId: 'l1' }],
      bom: { totalSheetCount: 12 }
    }
  });
  const sig = buildJobSignal(proj, {
    quotes: [makeQuote({ status: 'accepted' })],
    completenessReport: {
      isComplete: false,
      canLockMeasure: false,
      blockersCount: 1,
      warningsCount: 0,
      totalIssuesCount: 1,
      undetailedWallsCount: 1,
      undetailedReturnsCount: 1,
      unassignedFlashingsCount: 0,
      incompletePlanesCount: 0,
      incompletePenetrationsCount: 0,
      issues: [
        {
          id: 'ret-1',
          category: 'undetailed_return',
          severity: 'blocker',
          title: 'Return Wall R1 needs cladding',
          detail: 'Assign wall cladding'
        }
      ]
    }
  });
  assert.equal(sig.completenessBlockerCount, 1);
  assert.equal(sig.severity, 'blocked');
  assert.equal(sig.nextAction.code, 'resolve_conflicts');
}

// 6. OperationPulse buckets + empty siteUpcoming when no dates exist
{
  const noDatesProject = makeBaseProject({
    id: 'p-nodates',
    deliveryDate: undefined,
    installStartDate: undefined,
    fieldSchedule: undefined
  });
  const pulseEmptySchedule = buildOperationPulseFromProjects([noDatesProject], []);
  assert.equal(pulseEmptySchedule.totals.jobs, 1);
  assert.equal(pulseEmptySchedule.buckets.siteUpcoming.length, 0);

  const scheduledProject = makeBaseProject({
    id: 'p-sched',
    status: 'in_progress',
    jobStage: 'active_onsite',
    progressPercent: 45,
    installStartDate: '2026-11-04',
    roofPlanModel: {
      planes: [makePlane(8)],
      flashingAssignments: [{ id: 'fa-1', lineId: 'l1' }],
      bom: { totalSheetCount: 18 }
    }
  });
  const pulse = buildOperationPulse([
    buildJobSignal(noDatesProject),
    buildJobSignal(scheduledProject, { quotes: [makeQuote({ projectId: 'p-sched', status: 'accepted' })] })
  ]);
  assert.equal(pulse.totals.jobs, 2);
  assert.equal(pulse.totals.attention, 1);
  assert.equal(pulse.totals.healthy, 1);
  assert.equal(pulse.totals.inMotion, 1);
  assert.equal(pulse.buckets.siteUpcoming.length, 1);
  assert.equal(pulse.buckets.fabOrOrder.length, 1);
}

// 7. Fixture smoke check on INITIAL_PROJECTS + INITIAL_QUOTES
{
  const pulse = buildOperationPulseFromProjects(INITIAL_PROJECTS, INITIAL_QUOTES);
  assert.equal(pulse.totals.jobs, INITIAL_PROJECTS.length);
  assert.equal(pulse.totals.jobs, 2, 'Seed holds the real job and the one demo job');
  assert.ok(pulse.totals.inMotion >= 1, 'Expected the real in-progress job to be inMotion');
  const realSignal = pulse.signals.find((s) => s.title === 'Matakana Coastal Ridge Residence');
  assert.ok(realSignal, 'Expected the real job signal');
  assert.equal(realSignal.status, 'in_progress');
  const demoSignal = pulse.signals.find((s) => s.title.startsWith('Wall Render Demo'));
  assert.ok(demoSignal, 'Expected the one demo job signal');
  assert.equal(pulse.signals.length, 2, 'No removed sample job creates a signal');
}

// 8. LeadSignal linking & deterministic severity
{
  const linkedProj = makeBaseProject({
    id: 'proj-linked-1',
    leadId: 'lead-custom-1',
    projectNumber: 'ARCH-LINK-01',
    siteAddress: '10 Ridgeline Way, Wanaka',
    roofPlanModel: {
      planes: [makePlane(8)],
      flashingAssignments: [],
      flashingConflicts: [
        {
          lineId: 'l-eave',
          lineLabel: 'West Eave',
          previousKind: 'eave',
          currentKind: 'barge',
          message: 'Edge role changed'
        }
      ]
    }
  });

  const leadCustom: Lead = {
    id: 'lead-custom-1',
    clientName: 'Taylor Family',
    email: 'taylor@example.co.nz',
    phone: '+64 21 111 222',
    projectAddress: '10 Ridgeline Way, Wanaka',
    region: 'Wanaka',
    roofAreaM2: 240,
    pitchDegrees: 8,
    windZone: 'High',
    exposureZone: 'Zone C (Medium)',
    profilePreferred: 'Archtech Super Seam 38mm',
    materialPreferred: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
    estimatedValueNZD: 75000,
    stage: 'quote_sent',
    createdAt: '2026-10-01',
    nextFollowUpDate: '2026-11-10',
    notes: []
  };

  const leadSig = buildLeadSignal(leadCustom, [linkedProj], {
    quotes: [],
    nowIso: '2026-10-15T10:00:00Z'
  });
  assert.equal(leadSig.linkedJobId, 'proj-linked-1');
  assert.equal(leadSig.severity, 'blocked');
  assert.equal(leadSig.nextAction.mode, 'open_job');
  assert.equal(leadSig.nextAction.label, 'Resolve flashing conflicts');

  // Overdue follow-up (> 7 days) without linked job -> blocked
  const overdueLeadSig = buildLeadSignal(
    {
      ...leadCustom,
      id: 'lead-overdue',
      projectAddress: '99 Unlinked Lane, Albany',
      email: 'unlinked@example.co.nz',
      nextFollowUpDate: '2026-10-01'
    },
    [linkedProj],
    { nowIso: '2026-10-20T10:00:00Z' }
  );
  assert.equal(overdueLeadSig.linkedJobId, undefined);
  assert.equal(overdueLeadSig.isOverdue, true);
  assert.equal(overdueLeadSig.severity, 'blocked');

  // Seeded INITIAL_LEADS match INITIAL_PROJECTS by address/email (e.g. lead-1 -> proj-1)
  const vanceLead = INITIAL_LEADS.find((l) => l.id === 'lead-1');
  assert.ok(vanceLead);
  const matchedVance = findLinkedProjectForLead(vanceLead, INITIAL_PROJECTS);
  assert.equal(matchedVance?.id, 'proj-1');
}

// 9. Stage 4 deterministic time & logistics pulse + CompanySettings defaults
{
  const settings = getDefaultCompanySettings();

  // 9a. Missing dates NEVER create fake overdue noise
  const unscheduledProj = makeBaseProject({
    id: 'p-unsched',
    deliveryDate: undefined,
    rollFormDueDate: undefined,
    installStartDate: undefined,
    targetCompletionDate: '',
    fieldSchedule: undefined
  });
  const unschedPulse = buildOperationPulseFromProjects(
    [unscheduledProj],
    [],
    settings,
    '2026-10-15T09:00:00Z'
  );
  const unschedSig = unschedPulse.signals[0];
  assert.equal(unschedSig.timeSeverity, 'none');
  assert.equal(unschedSig.rollFormDueAt, null);
  assert.equal(unschedSig.installWindowStart, null);
  assert.equal(unschedPulse.totals.rollFormDue, 0);
  assert.equal(unschedPulse.totals.siteThisWeek, 0);
  assert.equal(unschedPulse.totals.overdueSchedule, 0);

  // 9b. Roll-form due date skips non-working weekend days from deliveryDate - defaultLeadDays
  // Monday 2026-10-19 minus 3 working days (Mon-Fri) -> Wednesday 2026-10-14
  const rollFormProj = makeBaseProject({
    id: 'p-rollform',
    jobStage: 'pre_start',
    deliveryMethodId: 'hiab',
    deliveryDate: '2026-10-19',
    installStartDate: '2026-10-20',
    targetCompletionDate: '2026-10-24',
    roofPlanModel: {
      planes: [makePlane(8)],
      flashingAssignments: [{ id: 'fa-1', lineId: 'l1' }],
      bom: { totalSheetCount: 22 }
    }
  });
  const pulseOct15 = buildOperationPulseFromProjects(
    [rollFormProj],
    [makeQuote({ projectId: 'p-rollform', status: 'accepted' })],
    settings,
    '2026-10-15T08:00:00Z'
  );
  const rfSig = pulseOct15.signals[0];
  assert.equal(rfSig.rollFormDueAt, '2026-10-14');
  assert.equal(rfSig.deliveryLabel, 'HIAB Crane');
  assert.equal(rfSig.logisticsFlags.requiresCrane, true);
  assert.equal(rfSig.logisticsFlags.missingSiteAccessNote, true);
  assert.equal(rfSig.timeSeverity, 'overdue');
  assert.equal(rfSig.nextAction.code, 'set_delivery');
  assert.equal(pulseOct15.totals.rollFormDue, 1);
  assert.equal(pulseOct15.totals.logisticsAttention, 1);
  assert.equal(pulseOct15.totals.overdueSchedule, 1);
  assert.equal(pulseOct15.totals.siteThisWeek, 1);

  // 9c. Adding siteAccessNote clears missingSiteAccessNote and keeps site/crane status clean
  const notedCraneProj = {
    ...rollFormProj,
    id: 'p-crane-noted',
    deliveryDate: '2026-10-23', // rollFormDueAt -> Tue 2026-10-20
    installStartDate: '2026-10-21',
    siteAccessNote: '4.2m gate width, level hardstand on north drive'
  };
  const notedPulse = buildOperationPulseFromProjects(
    [notedCraneProj],
    [makeQuote({ projectId: 'p-crane-noted', status: 'accepted' })],
    settings,
    '2026-10-15T08:00:00Z'
  );
  const notedSig = notedPulse.signals[0];
  assert.equal(notedSig.logisticsFlags.requiresCrane, true);
  assert.equal(notedSig.logisticsFlags.missingSiteAccessNote, false);
  assert.equal(notedSig.nextAction.code, 'open_site');
  assert.equal(notedPulse.totals.siteThisWeek, 1);
  assert.equal(notedPulse.totals.overdueSchedule, 0);

  // 9d. Geometry / flashing conflicts ALWAYS outrank delivery/logistics/schedule actions
  const conflictWithLogistics = {
    ...rollFormProj,
    id: 'p-conflict-priority',
    roofPlanModel: {
      ...rollFormProj.roofPlanModel,
      flashingConflicts: [
        {
          lineId: 'l-apron',
          lineLabel: 'Upper Apron',
          previousKind: 'ridge',
          currentKind: 'apron',
          message: 'Edge changed role'
        }
      ]
    }
  };
  const conflictSig = buildJobSignal(conflictWithLogistics, {
    quotes: [makeQuote({ projectId: 'p-conflict-priority', status: 'accepted' })],
    companySettings: settings,
    nowIso: '2026-10-15T08:00:00Z'
  });
  assert.equal(conflictSig.severity, 'blocked');
  assert.equal(conflictSig.nextAction.code, 'resolve_conflicts');
  assert.equal(conflictSig.nextAction.targetTool, 'flashings');
}

// 10. OpsField spatial partitioning, deterministic sorting & linked lead halo attachment
{
  const settings = getDefaultCompanySettings();
  const blockedGeoProj = makeBaseProject({
    id: 'p-field-blocked',
    projectNumber: 'ARCH-F-01',
    siteAddress: '10 Summit Ridge, Auckland',
    jobStage: 'enquiry_measure',
    roofPlanModel: {
      planes: [makePlane(8)],
      geometryConflicts: ['Eave datum mismatch on west gable'],
      flashingConflicts: [{ lineId: 'l1', message: 'Orphan ridge edge' }]
    }
  });
  const overdueCraneProj = makeBaseProject({
    id: 'p-field-overdue',
    projectNumber: 'ARCH-F-02',
    siteAddress: '22 Wharf Lane, Auckland',
    jobStage: 'pre_start',
    deliveryMethodId: 'hiab',
    deliveryDate: '2026-10-16',
    installStartDate: '2026-10-18',
    roofPlanModel: {
      planes: [makePlane(8)],
      flashingAssignments: [{ id: 'fa-1', lineId: 'l1' }],
      bom: { totalSheetCount: 16 }
    }
  });
  const cleanCommercialProj = makeBaseProject({
    id: 'p-field-clean',
    leadId: 'lead-linked',
    projectNumber: 'ARCH-F-03',
    siteAddress: '35 Kowhai Grove, Auckland',
    jobStage: 'quote_sent',
    deliveryMethodId: 'ute',
    siteAccessNote: 'Clear flat driveway',
    roofPlanModel: {
      planes: [makePlane(8)],
      flashingAssignments: [{ id: 'fa-2', lineId: 'l2' }],
      bom: { totalSheetCount: 14 }
    }
  });

  const fieldProjects = [cleanCommercialProj, overdueCraneProj, blockedGeoProj];
  const fieldQuotes: Quote[] = [
    makeQuote({ id: 'q-clean', projectId: 'p-field-clean', status: 'sent', totalNZD: 54000 }),
    makeQuote({ id: 'q-overdue', projectId: 'p-field-overdue', status: 'accepted', totalNZD: 68000 })
  ];
  const fieldLeads: Lead[] = [
    {
      id: 'lead-linked',
      clientName: 'Linked Homeowner',
      email: 'linked@example.co.nz',
      phone: '021 111 222',
      projectAddress: '35 Kowhai Grove, Auckland',
      region: 'Auckland',
      roofAreaM2: 240,
      pitchDegrees: 8,
      windZone: 'High',
      exposureZone: 'Zone C (Medium)',
      profilePreferred: 'Archtech Super Seam 38mm',
      materialPreferred: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
      estimatedValueNZD: 54000,
      stage: 'quote_sent',
      createdAt: '2026-10-01',
      nextFollowUpDate: '2026-10-20',
      notes: ['Linked by leadId']
    },
    {
      id: 'lead-unlinked',
      clientName: 'New Enquiry Client',
      email: 'newlead@example.co.nz',
      phone: '021 333 444',
      projectAddress: '88 Hobsonville Point, Auckland',
      region: 'Auckland',
      roofAreaM2: 195,
      pitchDegrees: 10,
      windZone: 'High',
      exposureZone: 'Zone C (Medium)',
      profilePreferred: 'Archtech Super Seam 38mm',
      materialPreferred: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
      estimatedValueNZD: 48000,
      stage: 'new_inquiry',
      createdAt: '2026-10-10',
      nextFollowUpDate: '2026-10-20',
      notes: ['Needs site measure']
    }
  ];

  const fieldPulse = buildOperationPulseFromProjects(
    fieldProjects,
    fieldQuotes,
    settings,
    '2026-10-15T08:00:00Z'
  );

  // Blocked outranks overdue which outranks attention/ready
  const sorted = sortJobEntitiesDeterministically(fieldPulse.signals);
  assert.deepEqual(
    sorted.map((s) => s.jobId),
    ['p-field-blocked', 'p-field-overdue', 'p-field-clean']
  );

  // 'all' partitions blocked+overdue into priorityEntities and leaves non-priority in activeEntities (no duplicates)
  const allModel = buildOpsFieldModel({
    pulse: fieldPulse,
    leads: fieldLeads,
    projects: fieldProjects,
    quotes: fieldQuotes,
    companySettings: settings,
    filter: 'all',
    query: '',
    nowIso: '2026-10-15T08:00:00Z'
  });
  assert.deepEqual(
    allModel.priorityEntities.map((s) => s.jobId),
    ['p-field-blocked', 'p-field-overdue']
  );
  assert.deepEqual(
    allModel.activeEntities.map((s) => s.jobId),
    ['p-field-clean']
  );
  assert.equal(allModel.linkedLeadByJobId.get('p-field-clean')?.leadId, 'lead-linked');
  assert.deepEqual(
    allModel.unlinkedLeads.map((l) => l.leadId),
    ['lead-unlinked']
  );
  assert.equal(allModel.filterCounts.all, 3);
  assert.equal(allModel.filterCounts.leads, 2);

  // Narrow filters return exact matching sets in activeEntities/priorityEntities
  const logisticsModel = buildOpsFieldModel({
    pulse: fieldPulse,
    leads: fieldLeads,
    projects: fieldProjects,
    quotes: fieldQuotes,
    companySettings: settings,
    filter: 'logistics',
    query: '',
    nowIso: '2026-10-15T08:00:00Z'
  });
  assert.ok(logisticsModel.allMatchingEntities.some((s) => s.jobId === 'p-field-overdue'));
  assert.equal(logisticsModel.checkpoints.craneAndDelivery.length >= 1, true);

  const leadsFilterModel = buildOpsFieldModel({
    pulse: fieldPulse,
    leads: fieldLeads,
    projects: fieldProjects,
    quotes: fieldQuotes,
    companySettings: settings,
    filter: 'leads',
    query: 'Hobsonville',
    nowIso: '2026-10-15T08:00:00Z'
  });
  assert.equal(leadsFilterModel.matchingLeads.length, 1);
  assert.equal(leadsFilterModel.matchingLeads[0].leadId, 'lead-unlinked');
}

// 11. Summary metrics, single-surface lane partitioning & conflict-clearing reactivity
{
  const settings = getDefaultCompanySettings();
  const conflictProj = makeBaseProject({
    id: 'p-lane-blocked',
    projectNumber: 'ARCH-L-01',
    siteAddress: '14 Ridgecrest Ave, Auckland',
    jobStage: 'enquiry_measure',
    roofPlanModel: {
      planes: [makePlane(8)],
      flashingAssignments: [{ id: 'fa-1', lineId: 'l1' }],
      bom: { totalSheetCount: 16 },
      eaveHeightConflicts: [
        {
          id: 'ec-1',
          levelId: 'level-1',
          reason: 'corner_pin_mismatch',
          message: 'Corner pin mismatch',
          edgeIds: ['e1'],
          planeIds: ['plane-a'],
          discrepancyM: 0.15
        }
      ],
      flashingConflicts: [
        {
          lineId: 'l-apron',
          lineLabel: 'Upper Apron',
          previousKind: 'ridge',
          currentKind: 'apron',
          message: 'Edge changed role'
        }
      ]
    }
  });
  const dueProj = makeBaseProject({
    id: 'p-lane-due',
    projectNumber: 'ARCH-L-02',
    siteAddress: '28 Coastline Rd, Auckland',
    jobStage: 'pre_start',
    deliveryMethodId: 'hiab',
    siteAccessNote: 'Clear driveway',
    deliveryDate: '2026-10-22', // rollFormDueAt -> 2026-10-19 (within 7d of 2026-10-15)
    installStartDate: '2026-10-21',
    roofPlanModel: {
      planes: [makePlane(8)],
      flashingAssignments: [{ id: 'fa-1', lineId: 'l1' }],
      bom: { totalSheetCount: 18 }
    }
  });
  const quoteProj = makeBaseProject({
    id: 'p-lane-quote',
    projectNumber: 'ARCH-L-03',
    siteAddress: '42 Tui Crescent, Auckland',
    jobStage: 'quote_sent',
    roofPlanModel: {
      planes: [makePlane(8)],
      flashingAssignments: [{ id: 'fa-1', lineId: 'l1' }],
      bom: { totalSheetCount: 14 }
    }
  });
  const activeProj = makeBaseProject({
    id: 'p-lane-active',
    projectNumber: 'ARCH-L-04',
    siteAddress: '77 Domain Terrace, Auckland',
    status: 'in_progress',
    jobStage: 'active_onsite',
    deliveryMethodId: 'standard_truck',
    progressPercent: 55,
    roofPlanModel: {
      planes: [makePlane(8)],
      flashingAssignments: [{ id: 'fa-1', lineId: 'l1' }],
      bom: { totalSheetCount: 24 }
    }
  });

  const laneQuotes: Quote[] = [
    makeQuote({ id: 'ql-1', projectId: 'p-lane-blocked', status: 'accepted', totalNZD: 50000 }),
    makeQuote({ id: 'ql-2', projectId: 'p-lane-due', status: 'accepted', totalNZD: 60000 }),
    makeQuote({ id: 'ql-3', projectId: 'p-lane-quote', status: 'sent', totalNZD: 45000 }),
    makeQuote({ id: 'ql-4', projectId: 'p-lane-active', status: 'accepted', totalNZD: 75000 })
  ];
  const laneProjects = [conflictProj, dueProj, quoteProj, activeProj];

  const pulse1 = buildOperationPulseFromProjects(
    laneProjects,
    laneQuotes,
    settings,
    '2026-10-15T08:00:00Z'
  );
  const model1 = buildOpsFieldModel({
    pulse: pulse1,
    leads: [],
    projects: laneProjects,
    quotes: laneQuotes,
    companySettings: settings,
    filter: 'all',
    query: '',
    nowIso: '2026-10-15T08:00:00Z'
  });

  assert.equal(model1.summary.blockedJobs, 1);
  assert.equal(model1.summary.conflictsTotal, 2); // 1 eave + 1 flashing
  assert.equal(model1.summary.quotesAwaiting, 1);
  assert.equal(model1.summary.dueThisWeek, 1);

  assert.deepEqual(
    model1.lanes.blocked.map((s) => s.jobId),
    ['p-lane-blocked']
  );
  assert.deepEqual(
    model1.lanes.dueLogistics.map((s) => s.jobId),
    ['p-lane-due']
  );
  assert.deepEqual(
    model1.lanes.quotes.map((s) => s.jobId),
    ['p-lane-quote']
  );
  assert.deepEqual(
    model1.lanes.active.map((s) => s.jobId),
    ['p-lane-active']
  );

  // Clearing conflicts after recompute immediately moves job out of blocked and zeroes conflict sum
  const clearedProjects = laneProjects.map((p) =>
    p.id === 'p-lane-blocked'
      ? {
          ...p,
          roofPlanModel: {
            ...p.roofPlanModel,
            eaveHeightConflicts: [],
            flashingConflicts: []
          }
        }
      : p
  );
  const pulse2 = buildOperationPulseFromProjects(
    clearedProjects,
    laneQuotes,
    settings,
    '2026-10-15T08:00:00Z'
  );
  const summary2 = computeOpsSummaryMetrics(pulse2, []);
  assert.equal(summary2.blockedJobs, 0);
  assert.equal(summary2.conflictsTotal, 0);
}

console.log('✓ signals.test.ts passed');
