import assert from 'node:assert/strict';
import type { Lead, Project, Quote } from '../../types/crm';
import type { OperationPulse } from '../../ops/signals';
import {
  buildDashboardReport,
  formatCompactNZD,
  type DashboardPeriod
} from '../dashboardReport';

const NOW = '2026-12-15T10:42:00.000Z';

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'p1',
    projectNumber: 'ARCH-2026-001',
    title: 'Test Job',
    clientName: 'Test Client',
    clientEmail: 'test@example.co.nz',
    siteAddress: '1 Test Road, Auckland',
    region: 'Auckland',
    roofAreaM2: 200,
    roofPitchDegrees: 8,
    profile: 'Archtech Super Seam 38mm',
    material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
    colorName: 'FlaxPod',
    windZone: 'High',
    exposureZone: 'Zone C (Medium)',
    contractValueNZD: 250000,
    startDate: '2026-10-01',
    targetCompletionDate: '2026-12-20',
    progressPercent: 40,
    status: 'in_progress',
    jobStage: 'active_onsite',
    milestones: [],
    variations: [],
    photos: [],
    ps3Status: 'pending',
    ...overrides
  } as Project;
}

function makeQuote(overrides: Partial<Quote> = {}): Quote {
  return {
    id: 'q1',
    projectId: 'p1',
    quoteNumber: 'ARCH-Q-001',
    status: 'sent',
    clientName: 'Test Client',
    clientEmail: 'test@example.co.nz',
    clientPhone: '+64 21 000 000',
    architect: 'Studio Test',
    siteAddress: '1 Test Road, Auckland',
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
    roofAreaM2: 200,
    profile: 'Archtech Super Seam 38mm',
    material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
    colorName: 'FlaxPod',
    materialTotalNZD: 0,
    flashingsTotalNZD: 0,
    hardwareTotalNZD: 0,
    freightTotalNZD: 0,
    labourTotalNZD: 0,
    markupPercent: 20,
    marginPercent: 16,
    subtotalNZD: 100000,
    gstNZD: 15000,
    totalNZD: 115000,
    createdAt: '2026-12-01',
    expiresAt: '2027-01-01',
    ...overrides
  } as Quote;
}

function makeLead(overrides: Partial<Lead> = {}): Lead {
  return {
    id: 'l1',
    clientName: 'Lead Client',
    email: 'lead@example.co.nz',
    phone: '+64 21 111 1111',
    projectAddress: '2 Lead Road, Auckland',
    region: 'Auckland',
    roofAreaM2: 180,
    pitchDegrees: 8,
    windZone: 'High',
    exposureZone: 'Zone C (Medium)',
    profilePreferred: 'Archtech Super Seam 38mm',
    materialPreferred: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
    estimatedValueNZD: 50000,
    stage: 'new_inquiry',
    createdAt: '2026-12-01',
    nextFollowUpDate: '2026-12-20',
    notes: [],
    ...overrides
  } as Lead;
}

function makePulse(): OperationPulse {
  return {
    generatedAt: NOW,
    totals: {
      jobs: 1,
      blocked: 0,
      attention: 1,
      healthy: 0,
      inMotion: 1,
      rollFormDue: 0,
      logisticsAttention: 0,
      siteThisWeek: 0,
      overdueSchedule: 1
    },
    buckets: {
      blocked: [],
      attention: [],
      inMotion: [],
      fabOrOrder: [],
      commercial: [],
      siteUpcoming: [],
      rollFormDue: [],
      logisticsAttention: [],
      siteThisWeek: [],
      overdueSchedule: []
    },
    signals: [
      {
        jobId: 'p2',
        projectNumber: 'ARCH-2026-002',
        title: 'Overdue Job',
        address: '3 Overdue Road',
        clientName: 'Overdue Client',
        stage: 'active_onsite',
        stageLabel: 'On-Site',
        areaM2: 200,
        pitchDeg: 8,
        profile: 'Archtech Super Seam 38mm',
        colorName: 'FlaxPod',
        geometryConflictCount: 0,
        flashingConflictCount: 0,
        completenessBlockerCount: 0,
        completenessWarningCount: 0,
        conflictMessages: [],
        severity: 'attention',
        severityLabel: 'Attention',
        hasGeometry: true,
        flashingsReady: true,
        orderReady: true,
        contractValueNZD: 250000,
        logisticsFlags: {
          requiresCrane: false,
          requiresAccessNote: false,
          missingDeliveryMethod: false,
          missingSiteAccessNote: false
        },
        timeSeverity: 'overdue',
        timeSummaryLabel: 'Install overdue 2d',
        isInMotion: true,
        nextAction: {
          code: 'schedule_install',
          label: 'Schedule install',
          targetTool: 'site_install'
        }
      }
    ]
  } as unknown as OperationPulse;
}

function report(overrides: {
  quotes?: Quote[];
  projects?: Project[];
  leads?: Lead[];
  pulse?: OperationPulse | null;
  period?: DashboardPeriod;
}) {
  return buildDashboardReport({
    quotes: overrides.quotes || [],
    projects: overrides.projects || [],
    leads: overrides.leads || [],
    pulse: overrides.pulse ?? null,
    now: NOW,
    period: overrides.period || 'this_month'
  });
}

// 1. Empty data is honest: zeros, no invented win rate or average
{
  const empty = report({});
  assert.equal(empty.pipeline.valueExGst, 0);
  assert.equal(empty.pipeline.openQuoteCount, 0);
  assert.equal(empty.quotesOut.count, 0);
  assert.equal(empty.won.count, 0);
  assert.equal(empty.gpBooked.valueExGst, 0);
  assert.equal(empty.gpForecast.valueExGst, 0);
  assert.equal(empty.jobsInProgress.count, 0);
  assert.equal(empty.followUps.total, 0);
  assert.equal(empty.winRate.rate, null);
  assert.equal(empty.winRate.decisions, 0);
  assert.equal(empty.daysToAccept.averageDays, null);
  assert.equal(empty.periodStart, '2026-12-01');
  assert.equal(empty.periodEnd, '2026-12-15');
}

// 2. Pipeline counts open quotes plus unlinked open leads, never linked leads
{
  const linkedLead = makeLead({ id: 'l-linked', estimatedValueNZD: 999999 });
  const openLead = makeLead({ id: 'l-open', estimatedValueNZD: 50000 });
  const linkedQuote = makeQuote({ id: 'q-linked', leadId: 'l-linked', subtotalNZD: 100000 });
  const draftQuote = makeQuote({ id: 'q-draft', status: 'draft', subtotalNZD: 70000 });
  const r = report({
    quotes: [linkedQuote, draftQuote],
    leads: [linkedLead, openLead]
  });
  assert.equal(r.pipeline.openQuoteCount, 1);
  assert.equal(r.pipeline.openLeadCount, 1);
  assert.equal(r.pipeline.valueExGst, 150000);
  assert.equal(r.pipeline.quoteRows[0].amountExGst, 100000);
  assert.equal(r.pipeline.leadRows[0].estimatedValueExGst, 50000);
}

// 3. Quotes out: waiting uses the existing follow-up clock and client replies
{
  const waiting = makeQuote({
    id: 'q-waiting',
    followUpDueDate: '2026-12-10',
    subtotalNZD: 100000
  });
  const future = makeQuote({
    id: 'q-future',
    followUpDueDate: '2026-12-20',
    subtotalNZD: 50000
  });
  const replied = makeQuote({
    id: 'q-replied',
    followUpDueDate: '2026-12-10',
    subtotalNZD: 25000,
    clientReplies: [
      {
        id: 'reply-1',
        kind: 'question',
        message: 'Can you confirm the colour?',
        createdAt: '2026-12-11T09:00:00.000Z',
        version: 1
      }
    ]
  });
  const r = report({ quotes: [waiting, future, replied] });
  assert.equal(r.quotesOut.count, 3);
  assert.equal(r.quotesOut.valueExGst, 175000);
  assert.equal(r.quotesOut.waitingCount, 1);
}

// 4. Won, GP booked, approved variations and missing cost coverage
{
  const p2 = makeProject({
    id: 'p2',
    projectNumber: 'ARCH-2026-002',
    jobStage: 'active_onsite',
    contractValueNZD: 250000,
    variations: [
      {
        id: 'v1',
        title: 'Extra flashing',
        description: 'Added apron',
        amountNZD: 10000,
        status: 'approved',
        requestedAt: '2026-12-03'
      },
      {
        id: 'v2',
        title: 'Pending change',
        description: 'Not approved',
        amountNZD: 5000,
        status: 'pending_client',
        requestedAt: '2026-12-04'
      }
    ]
  });
  const p3 = makeProject({
    id: 'p3',
    projectNumber: 'ARCH-2026-003',
    jobStage: 'completed',
    status: 'completed'
  });
  const accepted = makeQuote({
    id: 'q-accepted',
    projectId: 'p2',
    status: 'accepted',
    subtotalNZD: 200000,
    costTotalNZD: 150000,
    sentAt: '2026-12-01',
    acceptedBy: {
      name: 'Client',
      email: 'client@example.co.nz',
      timestamp: '2026-12-05T10:00:00.000Z'
    }
  });
  const missingCost = makeQuote({
    id: 'q-missing-cost',
    projectId: 'p3',
    status: 'accepted',
    subtotalNZD: 80000,
    sentAt: '2026-12-02',
    acceptedBy: {
      name: 'Client',
      email: 'client@example.co.nz',
      timestamp: '2026-12-10T10:00:00.000Z'
    }
  });
  const oldWin = makeQuote({
    id: 'q-old',
    projectId: 'p-old',
    status: 'accepted',
    subtotalNZD: 90000,
    acceptedBy: {
      name: 'Client',
      email: 'client@example.co.nz',
      timestamp: '2026-11-30T10:00:00.000Z'
    }
  });
  const r = report({
    quotes: [accepted, missingCost, oldWin],
    projects: [p2, p3]
  });
  assert.equal(r.won.count, 2);
  assert.equal(r.won.valueExGst, 290000);
  assert.equal(r.gpBooked.valueExGst, 60000);
  assert.equal(r.gpBooked.knownCostCount, 1);
  assert.equal(r.gpBooked.missingCostCount, 1);
  assert.equal(r.daysToAccept.averageDays, 6);
  assert.equal(r.daysToAccept.acceptedCount, 2);
  assert.equal(r.daysToAccept.missingDateCount, 0);

  const last30 = report({
    quotes: [accepted, missingCost, oldWin],
    projects: [p2, p3],
    period: 'last_30_days'
  });
  assert.equal(last30.won.count, 3);
  assert.equal(last30.won.valueExGst, 380000);
}

// 5. GP forecast: in-hand accepted GP plus open quote GP weighted by win rate
{
  const p2 = makeProject({ id: 'p2', jobStage: 'active_onsite' });
  const accepted = makeQuote({
    id: 'q-accepted',
    projectId: 'p2',
    status: 'accepted',
    subtotalNZD: 200000,
    costTotalNZD: 150000,
    acceptedBy: {
      name: 'Client',
      email: 'client@example.co.nz',
      timestamp: '2026-12-05T10:00:00.000Z'
    }
  });
  const declined = makeQuote({
    id: 'q-declined',
    status: 'declined',
    auditTrail: [
      {
        id: 'aud-declined',
        timestamp: '2026-12-08T10:00:00.000Z',
        action: 'declined',
        actor: 'Client',
        actorType: 'client',
        details: 'Declined',
        versionNumber: 1
      }
    ]
  });
  const open = makeQuote({
    id: 'q-open',
    status: 'sent',
    subtotalNZD: 100000,
    costTotalNZD: 70000
  });
  const r = report({ quotes: [accepted, declined, open], projects: [p2] });
  assert.equal(r.winRate.accepted, 1);
  assert.equal(r.winRate.declined, 1);
  assert.equal(r.winRate.rate, 0.5);
  assert.equal(r.gpForecast.inHandExGst, 50000);
  assert.equal(r.gpForecast.pipelineUnweightedExGst, 30000);
  assert.equal(r.gpForecast.pipelineWeightedExGst, 15000);
  assert.equal(r.gpForecast.valueExGst, 65000);
  assert.equal(r.gpForecast.winRateUsed, 0.5);

  const noDecisions = report({ quotes: [open], projects: [] });
  assert.equal(noDecisions.winRate.rate, null);
  assert.equal(noDecisions.gpForecast.valueExGst, 30000);
  assert.equal(noDecisions.gpForecast.pipelineWeightedExGst, 0);
}

// 6. Jobs in progress and follow-ups from quotes, overdue jobs and leads
{
  const p2 = makeProject({ id: 'p2', jobStage: 'active_onsite', contractValueNZD: 250000 });
  const p3 = makeProject({
    id: 'p3',
    jobStage: 'qa_snagging',
    status: 'snagging',
    contractValueNZD: 80000
  });
  const p4 = makeProject({ id: 'p4', jobStage: 'completed', status: 'completed' });
  const waiting = makeQuote({
    id: 'q-waiting',
    followUpDueDate: '2026-12-10',
    subtotalNZD: 100000
  });
  const lead = makeLead({ id: 'l-overdue', nextFollowUpDate: '2026-12-01' });
  const r = report({
    quotes: [waiting],
    projects: [p2, p3, p4],
    leads: [lead],
    pulse: makePulse()
  });
  assert.equal(r.jobsInProgress.count, 2);
  assert.equal(r.jobsInProgress.valueExGst, 330000);
  assert.equal(r.followUps.quoteCount, 1);
  assert.equal(r.followUps.jobCount, 1);
  assert.equal(r.followUps.leadCount, 1);
  assert.equal(r.followUps.total, 3);
  assert.ok(r.followUps.rows.some((row) => row.kind === 'job' && row.label === 'ARCH-2026-002'));
}

// 7. Win rate excludes open quotes and counts missing decision dates honestly
{
  const accepted = makeQuote({
    id: 'q-a',
    status: 'accepted',
    acceptedBy: {
      name: 'Client',
      email: 'client@example.co.nz',
      timestamp: '2026-12-05T10:00:00.000Z'
    }
  });
  const declined = makeQuote({
    id: 'q-d',
    status: 'declined',
    auditTrail: [
      {
        id: 'aud-d',
        timestamp: '2026-12-06T10:00:00.000Z',
        action: 'declined',
        actor: 'Client',
        actorType: 'client',
        details: 'Declined',
        versionNumber: 1
      }
    ]
  });
  const open = makeQuote({ id: 'q-open', status: 'sent' });
  const missingDate = makeQuote({ id: 'q-missing-date', status: 'accepted' });
  const r = report({ quotes: [accepted, declined, open, missingDate] });
  assert.equal(r.winRate.accepted, 1);
  assert.equal(r.winRate.declined, 1);
  assert.equal(r.winRate.decisions, 2);
  assert.equal(r.winRate.rate, 0.5);
  assert.equal(r.winRate.missingDecisionDateCount, 1);
}

// 8. Compact money for the headline row
assert.equal(formatCompactNZD(0), '$0');
assert.equal(formatCompactNZD(950), '$950');
assert.equal(formatCompactNZD(1200), '$1.2k');
assert.equal(formatCompactNZD(482000), '$482k');
assert.equal(formatCompactNZD(1200000), '$1.2m');

console.log('dashboardReport tests passed');
