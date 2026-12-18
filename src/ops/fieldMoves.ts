import { JobSignal } from './signals';

export type MoveTone = 'danger' | 'warning' | 'muted';

export interface JobMove {
  reason: string;
  actionLabel: string;
  tone: MoveTone;
}

export interface SnoozedJob {
  jobId: string;
  untilIso: string;
}

export const FIELD_SNOOZE_STORAGE_KEY = 'apex_field_snoozes_v1';

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

/**
 * Pairs the next-move reason with the action that fixes it.
 * The action label always comes from the existing signal next action, so routing stays unchanged.
 */
export function describeJobMove(signal: JobSignal): JobMove {
  const { nextAction } = signal;
  const label = nextAction.label;
  const conflicts = signal.geometryConflictCount + signal.flashingConflictCount;
  const baseTone: MoveTone =
    signal.severity === 'blocked'
      ? 'danger'
      : signal.stage === 'completed'
      ? 'muted'
      : 'warning';

  switch (nextAction.code) {
    case 'resolve_conflicts': {
      let reason = `${plural(signal.completenessBlockerCount || 1, 'takeoff blocker')} to fix`;
      if (/eave/i.test(label)) {
        reason = `${plural(signal.geometryConflictCount || 1, 'eave conflict')} to fix`;
      } else if (/structural/i.test(label)) {
        reason = 'Structural flashings not assigned';
      } else if (/flashing/i.test(label)) {
        reason = `${plural(signal.flashingConflictCount || 1, 'flashing conflict')} to fix`;
      } else if (/pitch/i.test(label)) {
        reason = 'Pitch compliance needs fixing';
      } else if (conflicts > 0) {
        reason = `${plural(conflicts, 'conflict')} to fix`;
      }
      return { reason, actionLabel: label, tone: 'danger' };
    }
    case 'open_measure':
      return { reason: 'Roof model not saved', actionLabel: label, tone: baseTone };
    case 'open_aerial':
      return { reason: 'No roof model yet', actionLabel: label, tone: baseTone };
    case 'open_flashings':
      return { reason: 'Flashings not assigned', actionLabel: label, tone: baseTone };
    case 'open_order':
      return { reason: 'Order pack not checked', actionLabel: label, tone: baseTone };
    case 'open_quote':
      return {
        reason: /send/i.test(label) ? 'Quote ready to send' : 'Quote not built',
        actionLabel: label,
        tone: baseTone
      };
    case 'set_delivery':
      return {
        reason: /access/i.test(label)
          ? 'Site access note is empty'
          : 'Delivery method is empty',
        actionLabel: label,
        tone: baseTone
      };
    case 'schedule_install':
      return { reason: 'Install window not scheduled', actionLabel: label, tone: baseTone };
    case 'open_site':
    default: {
      if (signal.stage === 'completed') {
        return { reason: 'Completed · review handover', actionLabel: label, tone: 'muted' };
      }
      if (
        (signal.timeSeverity === 'overdue' || signal.timeSeverity === 'due_soon') &&
        signal.timeSummaryLabel
      ) {
        return { reason: signal.timeSummaryLabel, actionLabel: label, tone: 'warning' };
      }
      if (signal.stage === 'active_onsite' || signal.stage === 'qa_snagging') {
        return { reason: 'Site work in progress', actionLabel: label, tone: baseTone };
      }
      return { reason: 'Site not scheduled yet', actionLabel: label, tone: baseTone };
    }
  }
}

/** Next moves: ranked jobs that need a move now, minus jobs snoozed until later. */
export function selectNextMoves(
  signals: JobSignal[],
  snoozedIds: Set<string>,
  limit = 3
): JobSignal[] {
  return signals
    .filter(
      (signal) =>
        signal.severity !== 'healthy' ||
        signal.timeSeverity === 'overdue' ||
        signal.timeSeverity === 'due_soon' ||
        signal.logisticsFlags.missingDeliveryMethod
    )
    .filter((signal) => !snoozedIds.has(signal.jobId))
    .slice(0, limit);
}

/** Snooze runs until local midnight at the start of tomorrow. */
export function nextSnoozeUntil(nowMs: number): string {
  const now = new Date(nowMs);
  const tomorrow = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    0
  );
  return tomorrow.toISOString();
}

export function snoozeJob(list: SnoozedJob[], jobId: string, nowMs: number): SnoozedJob[] {
  const untilIso = nextSnoozeUntil(nowMs);
  return [...list.filter((item) => item.jobId !== jobId), { jobId, untilIso }];
}

export function unsnoozeJob(list: SnoozedJob[], jobId: string): SnoozedJob[] {
  return list.filter((item) => item.jobId !== jobId);
}

export function activeSnoozes(list: SnoozedJob[], nowMs: number): SnoozedJob[] {
  return list.filter((item) => Date.parse(item.untilIso) > nowMs);
}

export function snoozedJobIds(list: SnoozedJob[], nowMs: number): Set<string> {
  return new Set(activeSnoozes(list, nowMs).map((item) => item.jobId));
}

export function parseSnoozes(raw: string | null): SnoozedJob[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SnoozedJob =>
        Boolean(item) &&
        typeof item.jobId === 'string' &&
        typeof item.untilIso === 'string' &&
        Number.isFinite(Date.parse(item.untilIso))
    );
  } catch {
    return [];
  }
}
