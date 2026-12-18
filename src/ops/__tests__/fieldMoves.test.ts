import assert from 'node:assert/strict';
import { JobSignal } from '../signals';
import {
  activeSnoozes,
  describeJobMove,
  nextSnoozeUntil,
  parseSnoozes,
  selectNextMoves,
  snoozeJob,
  snoozedJobIds,
  unsnoozeJob
} from '../fieldMoves';

function makeSignal(overrides: Partial<JobSignal> = {}): JobSignal {
  return {
    jobId: 'j-1',
    projectNumber: 'ARCH-TEST-1',
    title: 'Test Roof',
    address: '12 Test Street, Auckland',
    clientName: 'Test Client',
    stage: 'enquiry_measure',
    stageLabel: 'Enquiry & Measure',
    areaM2: 210,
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
    hasGeometry: false,
    flashingsReady: false,
    orderReady: false,
    contractValueNZD: 54000,
    logisticsFlags: {
      requiresCrane: false,
      requiresAccessNote: false,
      missingDeliveryMethod: false,
      missingSiteAccessNote: false
    },
    timeSeverity: 'none',
    isInMotion: false,
    nextAction: {
      code: 'open_measure',
      label: 'Model roof geometry',
      targetTool: 'measure_model'
    },
    ...overrides
  };
}

// Reason and action pair for the main next-move states.
{
  const measure = describeJobMove(makeSignal());
  assert.equal(measure.reason, 'Roof model not saved');
  assert.equal(measure.actionLabel, 'Model roof geometry');

  const flashingConflict = describeJobMove(
    makeSignal({
      severity: 'blocked',
      severityLabel: 'Blocked',
      flashingConflictCount: 2,
      nextAction: {
        code: 'resolve_conflicts',
        label: 'Resolve flashing conflicts',
        targetTool: 'flashings',
        flashingModeHint: 'assign'
      }
    })
  );
  assert.equal(flashingConflict.reason, '2 flashing conflicts to fix');
  assert.equal(flashingConflict.actionLabel, 'Resolve flashing conflicts');
  assert.equal(flashingConflict.tone, 'danger');

  const structural = describeJobMove(
    makeSignal({
      severity: 'blocked',
      severityLabel: 'Blocked',
      completenessBlockerCount: 1,
      nextAction: {
        code: 'resolve_conflicts',
        label: 'Assign structural flashings',
        targetTool: 'flashings',
        flashingModeHint: 'assign'
      }
    })
  );
  assert.equal(structural.reason, 'Structural flashings not assigned');
  assert.equal(structural.actionLabel, 'Assign structural flashings');

  const sendQuote = describeJobMove(
    makeSignal({
      nextAction: { code: 'open_quote', label: 'Send quote', targetTool: 'quote_proposal' }
    })
  );
  assert.equal(sendQuote.reason, 'Quote ready to send');
  assert.equal(sendQuote.actionLabel, 'Send quote');

  const accessNote = describeJobMove(
    makeSignal({
      logisticsFlags: {
        requiresCrane: false,
        requiresAccessNote: true,
        missingDeliveryMethod: false,
        missingSiteAccessNote: true
      },
      nextAction: { code: 'set_delivery', label: 'Add site access note', targetTool: 'site_install' }
    })
  );
  assert.equal(accessNote.reason, 'Site access note is empty');
  assert.equal(accessNote.actionLabel, 'Add site access note');
}

// Next moves rank to three and leave out snoozed jobs.
{
  const signals = [
    makeSignal({ jobId: 'a', projectNumber: 'ARCH-1', severity: 'blocked' }),
    makeSignal({ jobId: 'b', projectNumber: 'ARCH-2', severity: 'attention' }),
    makeSignal({ jobId: 'c', projectNumber: 'ARCH-3', severity: 'attention' }),
    makeSignal({ jobId: 'd', projectNumber: 'ARCH-4', severity: 'attention' })
  ];
  const all = selectNextMoves(signals, new Set());
  assert.deepEqual(
    all.map((s) => s.jobId),
    ['a', 'b', 'c']
  );
  const withoutB = selectNextMoves(signals, new Set(['b']));
  assert.deepEqual(
    withoutB.map((s) => s.jobId),
    ['a', 'c', 'd']
  );
  const healthy = makeSignal({ jobId: 'e', severity: 'healthy' });
  assert.equal(selectNextMoves([healthy], new Set()).length, 0);
}

// Snooze lasts until tomorrow, stays visible, and returns when it ends.
{
  const now = new Date(2026, 11, 18, 14, 30, 0, 0).getTime();
  const untilIso = nextSnoozeUntil(now);
  const until = new Date(untilIso);
  assert.equal(until.getFullYear(), 2026);
  assert.equal(until.getMonth(), 11);
  assert.equal(until.getDate(), 19);
  assert.equal(until.getHours(), 0);
  assert.equal(until.getMinutes(), 0);

  let list = snoozeJob([], 'job-a', now);
  list = snoozeJob(list, 'job-b', now);
  assert.equal(activeSnoozes(list, now + 1000).length, 2);
  assert.deepEqual(Array.from(snoozedJobIds(list, now + 1000)).sort(), ['job-a', 'job-b']);

  // Undo removes the most recent snooze only.
  list = unsnoozeJob(list, 'job-b');
  assert.deepEqual(Array.from(snoozedJobIds(list, now + 1000)), ['job-a']);

  // After midnight tomorrow the snooze expires and the job is due again.
  const afterMidnight = new Date(2026, 11, 19, 0, 0, 1, 0).getTime();
  assert.equal(activeSnoozes(list, afterMidnight).length, 0);
  assert.equal(snoozedJobIds(list, afterMidnight).size, 0);
}

// Stored snoozes survive bad or old payloads safely.
{
  assert.deepEqual(parseSnoozes(null), []);
  assert.deepEqual(parseSnoozes('not json'), []);
  assert.deepEqual(parseSnoozes('{"jobId":"x"}'), []);
  assert.deepEqual(
    parseSnoozes(JSON.stringify([{ jobId: 'x', untilIso: '2026-12-19T00:00:00.000Z' }])).length,
    1
  );
}

console.log('fieldMoves: ok');
