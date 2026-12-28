import { Lead, LeadStage, Project, Quote, QuoteStatus, JobWorkflowStage } from '../types/crm';
import {
  EaveHeightConstraintConflict,
  ExactRoofModelSnapshot,
  FlashingRebuildConflict,
  PitchRuleConflict,
  RoofAsset,
  RoofFlashingAssignment,
  RoofLevel,
  RoofPlane,
  TakeoffCompletenessReport,
  WallPlan
} from '../types/exactRoofing';
import { evaluateRoofCompliance } from '../data/nzRoofingProfiles';
import { getAssignableRoofLinesMultiLevel } from '../utils/exactRoofingEngine';
import { getQuotesForProject } from '../utils/projectScoping';
import { resolveJobContractValue } from '../utils/jobContract';
import { evaluateTakeoffCompleteness } from '../utils/takeoffCompleteness';
import { extractModelMetrics, getJobAddressHeadline, JobStageId } from '../utils/jobStages';
import {
  addBusinessDaysIso,
  CompanySettings,
  getDefaults as getDefaultCompanySettings,
  getShortDeliveryLabel,
  resolveDeliveryMethodById
} from '../lib/companySettings';

export type JobSignalSeverity = 'blocked' | 'attention' | 'healthy';

export type JobTimeSeverity = 'none' | 'upcoming' | 'due_soon' | 'overdue';

export interface JobLogisticsFlags {
  requiresCrane: boolean;
  requiresAccessNote: boolean;
  missingDeliveryMethod: boolean;
  missingSiteAccessNote: boolean;
}

export type JobNextActionCode =
  | 'resolve_conflicts'
  | 'open_measure'
  | 'open_aerial'
  | 'open_flashings'
  | 'open_order'
  | 'open_quote'
  | 'set_delivery'
  | 'schedule_install'
  | 'open_site';

export interface JobNextAction {
  code: JobNextActionCode;
  label: string;
  targetTool: JobStageId;
  intakeMode?: 'aerial' | 'plan_triage';
  flashingModeHint?: 'assign' | 'designer' | 'workshop';
}

export interface JobSignal {
  jobId: string;
  projectNumber: string;
  title: string;
  address?: string;
  clientName?: string;
  stage: JobWorkflowStage;
  stageLabel: string;
  status?: Project['status'];
  updatedAt?: string;

  areaM2: number;
  pitchDeg: number;
  profile: string;
  colorName: string;

  geometryConflictCount: number;
  flashingConflictCount: number;
  completenessBlockerCount: number;
  completenessWarningCount: number;
  conflictMessages: string[];
  severity: JobSignalSeverity;
  severityLabel: string;

  hasGeometry: boolean;
  flashingsReady: boolean;
  orderReady: boolean;
  quoteStatus?: QuoteStatus | 'none';
  contractValueNZD: number;
  portalLive?: boolean;

  scheduleLabel?: string;
  deliveryMethodId?: string | null;
  deliveryLabel?: string | null;
  rollFormDueAt?: string | null;
  installWindowStart?: string | null;
  installWindowEnd?: string | null;
  nextSiteEventDate?: string | null;
  logisticsFlags: JobLogisticsFlags;
  timeSeverity: JobTimeSeverity;
  timeSummaryLabel?: string | null;
  isInMotion: boolean;
  nextAction: JobNextAction;
}

export interface OperationPulseTotals {
  jobs: number;
  blocked: number;
  attention: number;
  healthy: number;
  inMotion: number;
  rollFormDue: number;
  logisticsAttention: number;
  siteThisWeek: number;
  overdueSchedule: number;
}

export interface OperationPulseBuckets {
  blocked: JobSignal[];
  attention: JobSignal[];
  inMotion: JobSignal[];
  fabOrOrder: JobSignal[];
  commercial: JobSignal[];
  siteUpcoming: JobSignal[];
  rollFormDue: JobSignal[];
  logisticsAttention: JobSignal[];
  siteThisWeek: JobSignal[];
  overdueSchedule: JobSignal[];
}

export interface OperationPulse {
  generatedAt: string;
  totals: OperationPulseTotals;
  buckets: OperationPulseBuckets;
  signals: JobSignal[];
}

export interface BuildJobSignalDerived {
  quotes?: Quote[];
  completenessReport?: TakeoffCompletenessReport;
  companySettings?: CompanySettings;
  nowIso?: string;
}

const WORKFLOW_STAGE_LABELS: Record<JobWorkflowStage, string> = {
  enquiry_measure: 'Measure',
  quoting: 'Quoting',
  quote_sent: 'Quote Sent',
  pre_start: 'Pre-Start',
  active_onsite: 'On-Site',
  qa_snagging: 'QA & Snagging',
  completed: 'Completed'
};

export function resolveJobWorkflowStage(project: Project): JobWorkflowStage {
  if (project.jobStage) return project.jobStage;
  if (project.status === 'completed') return 'completed';
  if (project.status === 'snagging') return 'qa_snagging';
  if (project.status === 'in_progress') return 'active_onsite';
  if (project.progressPercent > 20) return 'pre_start';
  return 'enquiry_measure';
}

function parseIsoDay(value?: string | null): string | null {
  if (!value || typeof value !== 'string') return null;
  const match = value.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  if (!match) return null;
  const iso = match[1];
  const ms = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(ms) ? iso : null;
}

function addCalendarDaysIso(isoDay: string, deltaDays: number): string {
  const ms = Date.parse(`${isoDay}T00:00:00Z`);
  if (!Number.isFinite(ms)) return isoDay;
  const d = new Date(ms);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function daysBetweenIso(fromIso: string, toIso: string): number {
  const fromMs = Date.parse(`${fromIso}T00:00:00Z`);
  const toMs = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) return 0;
  return Math.round((toMs - fromMs) / 86400000);
}

function formatCompactScheduleDate(dateStr?: string | null): string | undefined {
  if (!dateStr) return undefined;
  const trimmed = dateStr.trim();
  if (!trimmed) return undefined;
  const iso = parseIsoDay(trimmed);
  const parsed = iso ? new Date(`${iso}T00:00:00Z`) : new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return trimmed;
  return parsed.toLocaleDateString('en-NZ', {
    day: 'numeric',
    month: 'short',
    timeZone: iso ? 'UTC' : undefined
  });
}

function deriveScheduleLabel(project: Project): string | undefined {
  const upcomingEvent = (project.fieldSchedule || [])
    .filter((ev) => Boolean(ev?.date))
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  if (upcomingEvent) {
    const d = formatCompactScheduleDate(upcomingEvent.date);
    return d ? `${upcomingEvent.type} · ${d}` : upcomingEvent.type;
  }
  if (project.installStartDate) {
    const d = formatCompactScheduleDate(project.installStartDate);
    if (d) return `Install ${d}`;
  }
  if (project.deliveryDate) {
    const d = formatCompactScheduleDate(project.deliveryDate);
    if (d) return `Delivery ${d}`;
  }
  if (project.rollFormDueDate) {
    const d = formatCompactScheduleDate(project.rollFormDueDate);
    if (d) return `Roll-form ${d}`;
  }
  return undefined;
}

function deriveRawDeliveryMethodId(project: Project): string | null {
  if (project.deliveryMethodId) return project.deliveryMethodId;
  const hasHiabEvent = (project.fieldSchedule || []).some(
    (ev) => ev?.type === 'HIAB Crane Delivery'
  );
  if (hasHiabEvent) return 'hiab';
  const urgency = project.materialOrders?.[0]?.urgency;
  if (!urgency) return null;
  if (urgency === 'Urgent Same-Day HIAB') return 'hiab';
  if (urgency === 'Foreman Branch Collection') return 'customer_collect';
  return 'standard_truck';
}

function deriveCompletenessForModel(
  model: Record<string, any> | undefined,
  explicitReport?: TakeoffCompletenessReport
): TakeoffCompletenessReport | undefined {
  if (explicitReport) return explicitReport;
  if (!model) return undefined;

  const persisted = (model.completenessReport ||
    model.orderPack?.completenessReport) as TakeoffCompletenessReport | undefined;

  const levels: RoofLevel[] = Array.isArray(model.levels) ? model.levels : [];
  const planes: RoofPlane[] = Array.isArray(model.planes) ? model.planes : [];
  const assets: RoofAsset[] = Array.isArray(model.assets) ? model.assets : [];
  const assignments: RoofFlashingAssignment[] = Array.isArray(model.flashingAssignments)
    ? model.flashingAssignments
    : [];
  const flashingConflicts: FlashingRebuildConflict[] = Array.isArray(model.flashingConflicts)
    ? model.flashingConflicts
    : [];
  const pitchConflicts: PitchRuleConflict[] = Array.isArray(model.pitchConflicts)
    ? model.pitchConflicts
    : [];
  const wallPlan: WallPlan | null = model.wallPlan ?? null;
  const isFacesDirty = Boolean(model.isFacesDirty);

  if (levels.length === 0 && planes.length === 0) {
    return persisted;
  }

  const assignableLines =
    levels.length > 0 ? getAssignableRoofLinesMultiLevel(levels, planes, assets) : [];

  const areaSanity =
    model.envelopeSnapshot && model.envelopeSnapshot.areaSanityOk === false
      ? {
          ok: false,
          warning: model.orderPack?.totals?.areaSanityWarning || 'Area sanity check failed'
        }
      : model.orderPack?.totals?.areaSanityWarning
      ? {
          ok: false,
          warning: model.orderPack.totals.areaSanityWarning
        }
      : undefined;

  return evaluateTakeoffCompleteness({
    levels,
    planes,
    assignableLines,
    flashingAssignments: assignments,
    wallPlan,
    assets,
    areaSanity,
    outOfScopeLineIds: Array.isArray(model.outOfScopeLineIds) ? model.outOfScopeLineIds : [],
    outOfScopeKinds: Array.isArray(model.outOfScopeKinds) ? model.outOfScopeKinds : [],
    flashingConflicts,
    pitchConflicts,
    isFacesDirty
  });
}

export function buildJobSignal(
  project: Project,
  derived: BuildJobSignalDerived = {}
): JobSignal {
  const quotes = derived.quotes || [];
  const model = (project.roofPlanModel || undefined) as
    | (ExactRoofModelSnapshot & Record<string, any>)
    | undefined;
  const metrics = extractModelMetrics(project);

  const eaveConflicts: EaveHeightConstraintConflict[] = Array.isArray(
    model?.eaveHeightConflicts
  )
    ? model!.eaveHeightConflicts
    : [];
  const flashingConflicts: FlashingRebuildConflict[] = Array.isArray(model?.flashingConflicts)
    ? model!.flashingConflicts
    : [];
  const pitchConflicts: PitchRuleConflict[] = Array.isArray(model?.pitchConflicts)
    ? model!.pitchConflicts
    : [];

  const hasExplicitPitchOrGeometry =
    metrics.hasPlanes || Number.isFinite(project.roofPitchDegrees);
  const compliance = evaluateRoofCompliance({
    profileName: project.profile,
    materialName: project.material,
    windZone: project.windZone,
    exposureZone: project.exposureZone,
    pitchDeg: metrics.pitchDeg,
    maxRunM: metrics.maxRunM
  });
  const compliancePitchConflict = hasExplicitPitchOrGeometry && compliance.pitchConflict;

  const completeness = deriveCompletenessForModel(model, derived.completenessReport);

  const geometryConflictCount =
    eaveConflicts.length +
    pitchConflicts.length +
    (compliancePitchConflict && pitchConflicts.length === 0 ? 1 : 0);
  const flashingConflictCount = flashingConflicts.length;

  // Avoid double-counting flashing/pitch conflicts that also appear as blockers inside completenessReport
  // while still surfacing structural completeness blockers (undetailed returns, unassigned structural flashings,
  // dirty faces, opening overlaps, area sanity, incomplete planes/penetrations).
  const rawBlockerCount = completeness?.blockersCount ?? 0;
  const conflictMessages: string[] = [];
  if (eaveConflicts.length > 0) {
    conflictMessages.push(
      `${eaveConflicts.length} eave conflict${eaveConflicts.length === 1 ? '' : 's'}`
    );
  }
  if (pitchConflicts.length > 0 || compliancePitchConflict) {
    const count = Math.max(1, pitchConflicts.length);
    conflictMessages.push(
      `Pitch ${metrics.pitchDeg} ° < ${compliance.spec.minPitchDeg} ° (${count})`
    );
  }
  if (flashingConflicts.length > 0) {
    conflictMessages.push(
      `${flashingConflicts.length} flashing conflict${flashingConflicts.length === 1 ? '' : 's'}`
    );
  }
  if (completeness && rawBlockerCount > 0) {
    const structuralBlockers = completeness.issues.filter(
      (issue) =>
        issue.severity === 'blocker' &&
        issue.category !== 'flashing_conflict' &&
        issue.category !== 'pitch_rule_conflict' &&
        issue.category !== 'eave_height_conflict'
    );
    structuralBlockers.slice(0, 2).forEach((issue) => conflictMessages.push(issue.title));
  }

  const completenessBlockerCount = completeness
    ? completeness.issues.filter(
        (issue) =>
          issue.severity === 'blocker' &&
          issue.category !== 'flashing_conflict' &&
          issue.category !== 'pitch_rule_conflict' &&
          issue.category !== 'eave_height_conflict'
      ).length
    : 0;
  const completenessWarningCount = completeness?.warningsCount ?? 0;

  const hasGeometry = metrics.hasPlanes;
  const hasAnyCustomFlashings = (project.flashingProfiles?.length ?? 0) > 0;
  const hasFlashingAssignments =
    (Array.isArray(model?.flashingAssignments) && model!.flashingAssignments.length > 0) ||
    hasAnyCustomFlashings;
  const unassignedStructuralFlashings = completeness?.unassignedFlashingsCount ?? 0;
  const flashingsReady =
    hasGeometry &&
    flashingConflictCount === 0 &&
    hasFlashingAssignments &&
    unassignedStructuralFlashings === 0;

  const bom = model?.bom || model?.envelopeSnapshot?.bom;
  const bomSheetCount = Number(
    (bom as Record<string, any> | undefined)?.totalSheetCount || bom?.totalSheetsCount || 0
  );
  const orderReady =
    hasGeometry &&
    (bomSheetCount > 0 ||
      Boolean(model?.orderPack) ||
      (project.materialOrders?.length ?? 0) > 0);

  const projectQuotes = getQuotesForProject(quotes, project);
  const acceptedQuote = projectQuotes.find(
    (q) => q.id === project.currentAcceptedQuoteId || q.status === 'accepted'
  );
  const activeQuote = acceptedQuote || projectQuotes[0];
  const quoteStatus: QuoteStatus | 'none' = activeQuote?.status ?? 'none';

  const stage = resolveJobWorkflowStage(project);
  const stageLabel = WORKFLOW_STAGE_LABELS[stage] || stage;
  const isCompleted = project.status === 'completed' || stage === 'completed';

  const hasHardConflicts =
    geometryConflictCount > 0 || flashingConflictCount > 0 || completenessBlockerCount > 0;

  const quoteAdvanced =
    quoteStatus === 'accepted' ||
    quoteStatus === 'sent' ||
    quoteStatus === 'viewed' ||
    quoteStatus === 'viewed_by_client';

  const isFullyReady =
    isCompleted ||
    (hasGeometry && flashingsReady && orderReady && quoteAdvanced && !hasHardConflicts);

  const severity: JobSignalSeverity = hasHardConflicts
    ? 'blocked'
    : isFullyReady
    ? 'healthy'
    : 'attention';

  const severityLabel =
    severity === 'blocked' ? 'Blocked' : severity === 'attention' ? 'Attention' : 'Healthy';

  const settings = derived.companySettings || getDefaultCompanySettings();
  const todayIso =
    parseIsoDay(derived.nowIso) || new Date().toISOString().slice(0, 10);

  const deliveryDateIso = parseIsoDay(project.deliveryDate);
  const explicitRollFormIso = parseIsoDay(project.rollFormDueDate);
  const rollFormEventIso =
    (project.fieldSchedule || [])
      .filter((ev) => ev?.type === 'Rollforming Start')
      .map((ev) => parseIsoDay(ev.date))
      .filter((d): d is string => Boolean(d))
      .sort()[0] || null;

  const rollFormDueAt: string | null =
    explicitRollFormIso ||
    rollFormEventIso ||
    (deliveryDateIso && !isCompleted
      ? addBusinessDaysIso(
          deliveryDateIso,
          -Math.max(0, settings.rollForming.defaultLeadDays),
          settings.schedule.workingDays
        )
      : null);

  const scheduledInstallEventIso =
    (project.fieldSchedule || [])
      .filter(
        (ev) =>
          ev?.type === 'HIAB Crane Delivery' ||
          ev?.type === 'Scaffold Inspection' ||
          ev?.type === 'Underlay Dry-In'
      )
      .map((ev) => parseIsoDay(ev.date))
      .filter((d): d is string => Boolean(d))
      .sort()[0] || null;

  const installWindowStart: string | null =
    parseIsoDay(project.installStartDate) || scheduledInstallEventIso || null;

  const explicitCompletionIso = parseIsoDay(project.estimatedCompletionDate);
  const targetCompletionIso = parseIsoDay(project.targetCompletionDate);
  const installWindowEnd: string | null =
    explicitCompletionIso || (installWindowStart ? targetCompletionIso : null);

  const rawDeliveryId = deriveRawDeliveryMethodId(project);
  const resolvedMethod = resolveDeliveryMethodById(settings, rawDeliveryId);
  const deliveryMethodId: string | null = resolvedMethod
    ? resolvedMethod.id
    : rawDeliveryId;
  const deliveryLabel: string | null = resolvedMethod
    ? getShortDeliveryLabel(resolvedMethod)
    : deliveryMethodId;

  const requiresCrane = Boolean(
    resolvedMethod?.requiresCraneBooking ||
      (project.fieldSchedule || []).some((ev) => ev?.type === 'HIAB Crane Delivery')
  );
  const requiresAccessNote = Boolean(resolvedMethod?.requiresAccessNote);
  const missingDeliveryMethod =
    !isCompleted &&
    !deliveryMethodId &&
    (stage === 'pre_start' ||
      stage === 'active_onsite' ||
      Boolean(deliveryDateIso) ||
      Boolean(installWindowStart) ||
      (project.materialOrders?.length ?? 0) > 0);
  const missingSiteAccessNote =
    !isCompleted &&
    requiresAccessNote &&
    !(project.siteAccessNote || '').trim();

  const logisticsFlags: JobLogisticsFlags = {
    requiresCrane,
    requiresAccessNote,
    missingDeliveryMethod,
    missingSiteAccessNote
  };

  // Next active site event date for this-week / upcoming matching
  const candidateSiteDates = [
    ...(project.fieldSchedule || []).map((ev) => parseIsoDay(ev?.date)),
    deliveryDateIso,
    installWindowStart
  ].filter((d): d is string => Boolean(d));
  const sortedSiteDates = Array.from(new Set(candidateSiteDates)).sort();
  const futureOrTodaySiteDate = sortedSiteDates.find((d) => d >= todayIso) || null;
  const nextSiteEventDate: string | null =
    futureOrTodaySiteDate || sortedSiteDates[0] || null;

  // Deterministic timeSeverity (missing dates never create fake overdue noise)
  let timeSeverity: JobTimeSeverity = 'none';
  let timeSummaryLabel: string | null = null;
  if (!isCompleted) {
    const activeDueDates: Array<{ iso: string; kind: string }> = [];
    if (
      rollFormDueAt &&
      stage !== 'active_onsite' &&
      stage !== 'qa_snagging' &&
      project.progressPercent < 30
    ) {
      activeDueDates.push({ iso: rollFormDueAt, kind: 'Roll-form' });
    }
    const orderReceived = (project.materialOrders || []).some(
      (o) => o.status === 'Received On Site'
    );
    if (deliveryDateIso && !orderReceived && project.progressPercent < 40) {
      activeDueDates.push({ iso: deliveryDateIso, kind: 'Delivery' });
    }
    if (
      installWindowStart &&
      stage !== 'active_onsite' &&
      stage !== 'qa_snagging' &&
      project.progressPercent === 0
    ) {
      activeDueDates.push({ iso: installWindowStart, kind: 'Install' });
    }
    if (installWindowEnd) {
      activeDueDates.push({ iso: installWindowEnd, kind: 'Completion' });
    }

    if (activeDueDates.length > 0) {
      const overdueItems = activeDueDates
        .filter((item) => item.iso < todayIso)
        .sort((a, b) => a.iso.localeCompare(b.iso));
      if (overdueItems.length > 0) {
        const daysLate = Math.max(1, daysBetweenIso(overdueItems[0].iso, todayIso));
        timeSeverity = 'overdue';
        timeSummaryLabel = `${overdueItems[0].kind} overdue ${daysLate}d`;
      } else {
        const soonest = activeDueDates
          .slice()
          .sort((a, b) => a.iso.localeCompare(b.iso))[0];
        const deltaDays = daysBetweenIso(todayIso, soonest.iso);
        if (deltaDays <= 3) {
          timeSeverity = 'due_soon';
          timeSummaryLabel =
            deltaDays === 0
              ? `${soonest.kind} today`
              : `${soonest.kind} in ${deltaDays}d`;
        } else {
          timeSeverity = 'upcoming';
          const shortDate = formatCompactScheduleDate(soonest.iso);
          timeSummaryLabel = shortDate
            ? `${soonest.kind} ${shortDate}`
            : soonest.kind;
        }
      }
    } else if (nextSiteEventDate && nextSiteEventDate >= todayIso) {
      const deltaDays = daysBetweenIso(todayIso, nextSiteEventDate);
      timeSeverity = deltaDays <= 3 ? 'due_soon' : 'upcoming';
      const shortDate = formatCompactScheduleDate(nextSiteEventDate);
      timeSummaryLabel = shortDate ? `Site ${shortDate}` : null;
    }
  }

  // Deterministic next-action priority chain (strict order: conflicts/geometry/flashings ALWAYS outrank schedule/logistics)
  let nextAction: JobNextAction;
  if (hasHardConflicts) {
    let label = 'Resolve takeoff blockers';
    let targetTool: JobStageId = 'measure_model';
    let flashingModeHint: JobNextAction['flashingModeHint'];
    if (eaveConflicts.length > 0) {
      label = 'Resolve eave conflicts';
    } else if (flashingConflictCount > 0) {
      label = 'Resolve flashing conflicts';
      targetTool = 'flashings';
      flashingModeHint = 'assign';
    } else if (pitchConflicts.length > 0 || compliancePitchConflict) {
      label = 'Resolve pitch compliance';
    } else if (unassignedStructuralFlashings > 0) {
      label = 'Assign structural flashings';
      targetTool = 'flashings';
      flashingModeHint = 'assign';
    }
    nextAction = {
      code: 'resolve_conflicts',
      label,
      targetTool,
      ...(flashingModeHint ? { flashingModeHint } : {})
    };
  } else if (isCompleted) {
    nextAction = {
      code: 'open_site',
      label: 'Review QA & handover',
      targetTool: 'site_install'
    };
  } else if (!hasGeometry) {
    nextAction = {
      code: 'open_measure',
      label: 'Model roof geometry',
      targetTool: 'measure_model'
    };
  } else if (!flashingsReady) {
    nextAction = {
      code: 'open_flashings',
      label: 'Assign & fold flashings',
      targetTool: 'flashings',
      flashingModeHint: 'assign'
    };
  } else if (!orderReady) {
    nextAction = {
      code: 'open_order',
      label: 'Verify order pack',
      targetTool: 'takeoff_order'
    };
  } else if (!quoteAdvanced) {
    nextAction = {
      code: 'open_quote',
      label: !activeQuote ? 'Generate quote' : 'Send quote',
      targetTool: 'quote_proposal'
    };
  } else if (missingDeliveryMethod || missingSiteAccessNote) {
    nextAction = {
      code: 'set_delivery',
      label: missingSiteAccessNote ? 'Add site access note' : 'Set delivery method',
      targetTool: 'site_install'
    };
  } else if (deliveryMethodId && !installWindowStart && stage === 'pre_start') {
    nextAction = {
      code: 'schedule_install',
      label: 'Schedule install window',
      targetTool: 'site_install'
    };
  } else {
    nextAction = {
      code: 'open_site',
      label:
        stage === 'active_onsite' || stage === 'qa_snagging'
          ? 'Open site progress'
          : 'Schedule & site prep',
      targetTool: 'site_install'
    };
  }

  const isInMotion =
    !isCompleted &&
    (project.status === 'in_progress' ||
      project.status === 'snagging' ||
      stage === 'active_onsite' ||
      stage === 'qa_snagging' ||
      stage === 'pre_start' ||
      project.progressPercent > 0);

  const scheduleLabel = deriveScheduleLabel(project);

  const contractValueNZD = resolveJobContractValue(project, quotes).contractValueIncGst;

  const updatedAt =
    model?.lastUpdatedAt ||
    (model as Record<string, any> | undefined)?.savedAt ||
    project.activityFeed?.[0]?.timestamp ||
    project.startDate;

  return {
    jobId: project.id,
    projectNumber: project.projectNumber,
    title: project.title,
    address: getJobAddressHeadline(project),
    clientName: project.clientName,
    stage,
    stageLabel,
    status: project.status,
    updatedAt,

    areaM2: metrics.areaM2,
    pitchDeg: metrics.pitchDeg,
    profile: project.profile,
    colorName: project.colorName,

    geometryConflictCount,
    flashingConflictCount,
    completenessBlockerCount,
    completenessWarningCount,
    conflictMessages,
    severity,
    severityLabel,

    hasGeometry,
    flashingsReady,
    orderReady,
    quoteStatus,
    contractValueNZD,
    portalLive: Boolean(project.clientAccountActivated || project.clientPortalToken),

    scheduleLabel,
    deliveryMethodId,
    deliveryLabel,
    rollFormDueAt,
    installWindowStart,
    installWindowEnd,
    nextSiteEventDate,
    logisticsFlags,
    timeSeverity,
    timeSummaryLabel,
    isInMotion,
    nextAction
  };
}

function conflictScore(signal: JobSignal): number {
  return (
    signal.geometryConflictCount * 3 +
    signal.flashingConflictCount * 2 +
    signal.completenessBlockerCount
  );
}

export function buildOperationPulse(
  signals: JobSignal[],
  nowIso: string = new Date().toISOString()
): OperationPulse {
  const todayIso = parseIsoDay(nowIso) || nowIso.slice(0, 10);
  const weekEndIso = addCalendarDaysIso(todayIso, 7);

  const isActive = (s: JobSignal) =>
    s.status !== 'completed' && s.stage !== 'completed';

  const blocked = signals
    .filter((s) => s.severity === 'blocked')
    .slice()
    .sort((a, b) => conflictScore(b) - conflictScore(a));

  const attention = signals.filter((s) => s.severity === 'attention');
  const inMotion = signals.filter((s) => s.isInMotion);
  const fabOrOrder = signals.filter(
    (s) =>
      isActive(s) &&
      (s.orderReady || Boolean(s.deliveryMethodId))
  );
  const commercial = signals.filter(
    (s) =>
      isActive(s) &&
      (s.quoteStatus === 'sent' ||
        s.quoteStatus === 'viewed' ||
        s.quoteStatus === 'viewed_by_client' ||
        s.stage === 'quote_sent' ||
        s.stage === 'quoting')
  );
  const siteUpcoming = signals.filter(
    (s) => isActive(s) && Boolean(s.scheduleLabel)
  );

  // Stage 4 deterministic time & logistics pulse buckets (missing dates => empty, never fake urgency)
  const rollFormDue = signals
    .filter(
      (s) =>
        isActive(s) &&
        s.stage !== 'qa_snagging' &&
        Boolean(s.rollFormDueAt) &&
        s.rollFormDueAt! <= weekEndIso
    )
    .slice()
    .sort((a, b) => (a.rollFormDueAt || '').localeCompare(b.rollFormDueAt || ''));

  const logisticsAttention = signals.filter(
    (s) =>
      isActive(s) &&
      (s.logisticsFlags.requiresCrane ||
        s.logisticsFlags.missingDeliveryMethod ||
        s.logisticsFlags.missingSiteAccessNote)
  );

  const siteThisWeek = signals
    .filter((s) => {
      if (!isActive(s)) return false;
      const startInWeek =
        Boolean(s.installWindowStart) &&
        s.installWindowStart! >= todayIso &&
        s.installWindowStart! <= weekEndIso;
      const eventInWeek =
        Boolean(s.nextSiteEventDate) &&
        s.nextSiteEventDate! >= todayIso &&
        s.nextSiteEventDate! <= weekEndIso;
      const spansThisWeek =
        Boolean(s.installWindowStart && s.installWindowEnd) &&
        s.installWindowStart! <= weekEndIso &&
        s.installWindowEnd! >= todayIso;
      return startInWeek || eventInWeek || spansThisWeek;
    })
    .slice()
    .sort((a, b) =>
      (a.nextSiteEventDate || a.installWindowStart || '').localeCompare(
        b.nextSiteEventDate || b.installWindowStart || ''
      )
    );

  const overdueSchedule = signals
    .filter((s) => isActive(s) && s.timeSeverity === 'overdue')
    .slice()
    .sort((a, b) =>
      (a.rollFormDueAt || a.installWindowStart || a.installWindowEnd || '').localeCompare(
        b.rollFormDueAt || b.installWindowStart || b.installWindowEnd || ''
      )
    );

  return {
    generatedAt: nowIso,
    totals: {
      jobs: signals.length,
      blocked: blocked.length,
      attention: attention.length,
      healthy: signals.filter((s) => s.severity === 'healthy').length,
      inMotion: inMotion.length,
      rollFormDue: rollFormDue.length,
      logisticsAttention: logisticsAttention.length,
      siteThisWeek: siteThisWeek.length,
      overdueSchedule: overdueSchedule.length
    },
    buckets: {
      blocked,
      attention,
      inMotion,
      fabOrOrder,
      commercial,
      siteUpcoming,
      rollFormDue,
      logisticsAttention,
      siteThisWeek,
      overdueSchedule
    },
    signals
  };
}

export function buildOperationPulseFromProjects(
  projects: Project[],
  quotes: Quote[],
  companySettings?: CompanySettings,
  nowIso?: string
): OperationPulse {
  const effectiveNow = nowIso || new Date().toISOString();
  const signals = projects.map((project) =>
    buildJobSignal(project, { quotes, companySettings, nowIso: effectiveNow })
  );
  return buildOperationPulse(signals, effectiveNow);
}

export type LeadNextActionMode = 'open_job' | 'create_quote' | 'advance_stage';

export interface LeadSignal {
  leadId: string;
  clientName: string;
  address: string;
  stage: LeadStage;
  stageLabel: string;
  severity: JobSignalSeverity;
  severityLabel: string;
  isOverdue: boolean;
  daysOverdue: number;
  followUpLabel: string;
  linkedJobId?: string;
  linkedJobNumber?: string;
  linkedJobSignal?: JobSignal;
  nextAction: {
    label: string;
    mode: LeadNextActionMode;
    targetJobId?: string;
    targetTool?: JobStageId;
    intakeMode?: 'aerial' | 'plan_triage';
  };
}

const LEAD_STAGE_LABELS: Record<LeadStage, string> = {
  new_inquiry: 'New Enquiry',
  site_measure: 'Site Measure',
  quoting: 'Quoting',
  quote_sent: 'Quote Sent',
  contract_signed: 'Signed',
  in_production: 'In Production',
  won: 'Won',
  lost: 'Lost'
};

function normalizeAddressKey(address?: string): string {
  if (!address) return '';
  return address.split(',')[0].trim().toLowerCase().replace(/\s+/g, ' ');
}

export function findLinkedProjectForLead(
  lead: Lead,
  projects: Project[]
): Project | undefined {
  const byLeadId = projects.find((p) => p.leadId && p.leadId === lead.id);
  if (byLeadId) return byLeadId;

  const leadAddrKey = normalizeAddressKey(lead.projectAddress);
  const leadEmailKey = lead.email?.trim().toLowerCase() || '';

  if (leadAddrKey) {
    const byAddr = projects.find(
      (p) => normalizeAddressKey(p.siteAddress) === leadAddrKey
    );
    if (byAddr) return byAddr;
  }

  if (leadEmailKey) {
    const byEmail = projects.find(
      (p) => p.clientEmail?.trim().toLowerCase() === leadEmailKey
    );
    if (byEmail) return byEmail;
  }

  return undefined;
}

export function buildLeadSignal(
  lead: Lead,
  projects: Project[] = [],
  options: {
    quotes?: Quote[];
    linkedSignalsByJobId?: Map<string, JobSignal>;
    companySettings?: CompanySettings;
    nowIso?: string;
  } = {}
): LeadSignal {
  const nowDate = (options.nowIso || new Date().toISOString()).slice(0, 10);
  const linkedProject = findLinkedProjectForLead(lead, projects);
  const linkedJobSignal = linkedProject
    ? options.linkedSignalsByJobId?.get(linkedProject.id) ||
      buildJobSignal(linkedProject, {
        quotes: options.quotes || [],
        companySettings: options.companySettings
      })
    : undefined;

  const isTerminalStage = lead.stage === 'won' || lead.stage === 'lost';
  const followUpIso = (lead.nextFollowUpDate || '').slice(0, 10);
  let daysOverdue = 0;
  if (!isTerminalStage && followUpIso) {
    const nowMs = Date.parse(`${nowDate}T00:00:00Z`);
    const dueMs = Date.parse(`${followUpIso}T00:00:00Z`);
    if (Number.isFinite(nowMs) && Number.isFinite(dueMs) && nowMs > dueMs) {
      daysOverdue = Math.floor((nowMs - dueMs) / 86400000);
    }
  }
  const isOverdue = daysOverdue > 0;
  const followUpLabel = followUpIso
    ? formatCompactScheduleDate(followUpIso) || followUpIso
    : 'No follow-up';

  const missingCoreScope =
    !lead.projectAddress.trim() ||
    lead.roofAreaM2 <= 0 ||
    (!lead.email.trim() && !lead.phone.trim());

  let severity: JobSignalSeverity;
  if (linkedJobSignal?.severity === 'blocked' || (isOverdue && daysOverdue > 7 && !linkedJobSignal)) {
    severity = 'blocked';
  } else if (
    linkedJobSignal?.severity === 'attention' ||
    isOverdue ||
    missingCoreScope ||
    lead.stage === 'new_inquiry' ||
    lead.stage === 'site_measure' ||
    lead.stage === 'quoting'
  ) {
    severity = 'attention';
  } else {
    severity = 'healthy';
  }

  const severityLabel =
    severity === 'blocked' ? 'Blocked' : severity === 'attention' ? 'Attention' : 'Healthy';

  let nextAction: LeadSignal['nextAction'];
  if (linkedProject && linkedJobSignal) {
    nextAction = {
      label:
        linkedJobSignal.severity === 'blocked'
          ? linkedJobSignal.nextAction.label
          : `Open ${linkedProject.projectNumber}`,
      mode: 'open_job',
      targetJobId: linkedProject.id,
      targetTool: linkedJobSignal.nextAction.targetTool,
      intakeMode: linkedJobSignal.nextAction.intakeMode
    };
  } else if (lead.stage === 'quoting' || lead.stage === 'site_measure') {
    nextAction = {
      label: 'Create quote',
      mode: 'create_quote'
    };
  } else if (lead.stage === 'new_inquiry') {
    nextAction = {
      label: 'Advance / quote',
      mode: 'create_quote'
    };
  } else {
    nextAction = {
      label: 'Review enquiry',
      mode: 'advance_stage'
    };
  }

  return {
    leadId: lead.id,
    clientName: lead.clientName,
    address: lead.projectAddress,
    stage: lead.stage,
    stageLabel: LEAD_STAGE_LABELS[lead.stage] || lead.stage,
    severity,
    severityLabel,
    isOverdue,
    daysOverdue,
    followUpLabel,
    linkedJobId: linkedProject?.id,
    linkedJobNumber: linkedProject?.projectNumber,
    linkedJobSignal,
    nextAction
  };
}
