import { Project, Quote } from '../types/crm';
import {
  evaluateRoofCompliance,
  RoofComplianceEvaluation
} from '../data/nzRoofingProfiles';
import { getQuotesForProject } from './projectScoping';
import { resolveJobContractValue } from './jobContract';

export type JobStageId =
  | 'site_context'
  | 'measure_model'
  | 'flashings'
  | 'takeoff_order'
  | 'quote_proposal'
  | 'site_install';

export type ActiveToolId = JobStageId;

export interface JobStageMeta {
  id: JobStageId;
  order: number;
  label: string;
  shortLabel: string;
  toolLabel: string;
  shortcut?: string;
  description: string;
  primaryCtaLabel?: string;
}

export const JOB_STAGES: JobStageMeta[] = [
  {
    id: 'site_context',
    order: 1,
    label: 'Job Brief',
    shortLabel: 'Brief',
    toolLabel: 'Brief',
    description: 'Address, wind zone & profile spec',
    primaryCtaLabel: 'Measure'
  },
  {
    id: 'measure_model',
    order: 2,
    label: 'Measure',
    shortLabel: 'Measure',
    toolLabel: 'Measure',
    shortcut: 'M',
    description: 'Aerial, plan trace & 3D roof model'
  },
  {
    id: 'flashings',
    order: 3,
    label: 'Flashings',
    shortLabel: 'Flashings',
    toolLabel: 'Flashings',
    shortcut: 'F',
    description: '2D/3D flashing designer & cut list'
  },
  {
    id: 'takeoff_order',
    order: 4,
    label: 'Order',
    shortLabel: 'Order',
    toolLabel: 'Order',
    shortcut: 'O',
    description: 'Sheet lengths, coils & order pack',
    primaryCtaLabel: 'Quote'
  },
  {
    id: 'quote_proposal',
    order: 5,
    label: 'Quote',
    shortLabel: 'Quote',
    toolLabel: 'Quote',
    shortcut: 'Q',
    description: 'Pricing matrix & client proposal',
    primaryCtaLabel: 'Portal'
  },
  {
    id: 'site_install',
    order: 6,
    label: 'Site',
    shortLabel: 'Site',
    toolLabel: 'Site',
    shortcut: 'S',
    description: 'Crew plan, QA, photos & PS3',
    primaryCtaLabel: 'Portal'
  }
];

export const JOB_TOOLS = JOB_STAGES;

export type StageState = 'complete' | 'in_progress' | 'attention' | 'pending';

export interface StageStatusEntry {
  meta: JobStageMeta;
  state: StageState;
  badgeText?: string;
}

export interface JobSummaryStats {
  totalAreaM2: number;
  pitchDeg: number;
  maxRunM: number;
  planeCount: number;
  flashingRuleCount: number;
  materialOrderCount: number;
  activeQuote?: Quote;
  projectQuotes: Quote[];
  contractTotalNZD: number;
  compliance: RoofComplianceEvaluation;
  conflicts: string[];
  stageStatuses: Record<JobStageId, StageStatusEntry>;
  incompleteStageId: JobStageId;
}

const LAST_STAGE_STORAGE_KEY = 'archtech_job_last_stage_v1';
const RECENT_NAV_STORAGE_KEY = 'archtech_recent_nav_v1';

export interface RecentNavState {
  recentProjectIds: string[];
  recentTools: ActiveToolId[];
}

export function readRecentNav(): RecentNavState {
  try {
    const raw = localStorage.getItem(RECENT_NAV_STORAGE_KEY);
    if (!raw) return { recentProjectIds: [], recentTools: [] };
    const parsed = JSON.parse(raw) as Partial<RecentNavState>;
    const validIds = new Set<string>(JOB_STAGES.map((s) => s.id));
    return {
      recentProjectIds: Array.isArray(parsed.recentProjectIds)
        ? parsed.recentProjectIds.filter((id): id is string => typeof id === 'string')
        : [],
      recentTools: Array.isArray(parsed.recentTools)
        ? parsed.recentTools.filter((t): t is ActiveToolId => typeof t === 'string' && validIds.has(t))
        : []
    };
  } catch {
    return { recentProjectIds: [], recentTools: [] };
  }
}

export function recordRecentJob(projectId: string): RecentNavState {
  const current = readRecentNav();
  if (!projectId) return current;
  const next: RecentNavState = {
    recentProjectIds: [projectId, ...current.recentProjectIds.filter((id) => id !== projectId)].slice(0, 5),
    recentTools: current.recentTools
  };
  try {
    localStorage.setItem(RECENT_NAV_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function recordRecentTool(toolId: ActiveToolId): RecentNavState {
  const current = readRecentNav();
  const next: RecentNavState = {
    recentProjectIds: current.recentProjectIds,
    recentTools: [toolId, ...current.recentTools.filter((t) => t !== toolId)].slice(0, 5)
  };
  try {
    localStorage.setItem(RECENT_NAV_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function readLastStageForJob(projectId: string): JobStageId | null {
  try {
    const raw = localStorage.getItem(LAST_STAGE_STORAGE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, string>;
    const candidate = map?.[projectId];
    if (JOB_STAGES.some((s) => s.id === candidate)) {
      return candidate as JobStageId;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeLastStageForJob(projectId: string, stageId: JobStageId): void {
  try {
    const raw = localStorage.getItem(LAST_STAGE_STORAGE_KEY);
    const map: Record<string, string> = raw ? JSON.parse(raw) : {};
    map[projectId] = stageId;
    localStorage.setItem(LAST_STAGE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function getJobAddressHeadline(project: Project): string {
  const addr = (project.siteAddress || '').trim();
  if (addr) return addr.split(',')[0].trim();
  return project.title || project.projectNumber || 'Untitled Job';
}

export function extractModelMetrics(project: Project): {
  areaM2: number;
  pitchDeg: number;
  maxRunM: number;
  planeCount: number;
  flashingCount: number;
  hasPlanes: boolean;
  hasBom: boolean;
  eaveConflictsCount: number;
  flashingConflictsCount: number;
  pitchConflictsCount: number;
} {
  const model = project.roofPlanModel as Record<string, any> | undefined;
  const planes = Array.isArray(model?.planes) ? model.planes : [];
  const bom = model?.bom || model?.envelopeSnapshot?.bom;
  const assignments = Array.isArray(model?.flashingAssignments)
    ? model.flashingAssignments
    : [];

  const areaFromBom = Number(bom?.totalRoofAreaM2 || model?.envelopeSnapshot?.areaM2 || 0);
  const areaFromPlanes = planes.reduce(
    (sum: number, p: any) => sum + Number(p?.trueAreaM2 || p?.areaM2 || 0),
    0
  );
  const areaM2 = areaFromBom > 0 ? areaFromBom : areaFromPlanes > 0 ? areaFromPlanes : Number(project.roofAreaM2 || 0);

  const pitches = planes
    .map((p: any) => Number(p?.pitchDeg))
    .filter((n: number) => Number.isFinite(n) && n > 0);
  const pitchDeg =
    pitches.length > 0
      ? Math.min(...pitches)
      : Number(project.roofPitchDegrees || (model?.aerialMeasure?.pitchDeg ?? 0)) ||
        (project.profile?.toLowerCase().includes('corrugat') ? 15 : 6);

  const maxRunM = planes.reduce((max: number, p: any) => {
    const len = Number(p?.slopeLength || p?.slopeLengthM || 0);
    return len > max ? len : max;
  }, 0);

  const eaveConflicts = Array.isArray(model?.eaveHeightConflicts)
    ? model.eaveHeightConflicts.length
    : 0;
  const flashingConflicts = Array.isArray(model?.flashingConflicts)
    ? model.flashingConflicts.length
    : 0;
  const pitchConflicts = Array.isArray(model?.pitchConflicts)
    ? model.pitchConflicts.length
    : 0;

  return {
    areaM2: Math.round(areaM2 * 10) / 10,
    pitchDeg: Math.round(pitchDeg * 10) / 10,
    maxRunM: Math.round(maxRunM * 10) / 10,
    planeCount: planes.length,
    flashingCount: assignments.length + (project.flashingProfiles?.length || 0),
    hasPlanes: planes.length > 0,
    hasBom: Boolean(bom && Number(bom?.totalSheetCount || bom?.totalSheetsCount || 0) > 0),
    eaveConflictsCount: eaveConflicts,
    flashingConflictsCount: flashingConflicts,
    pitchConflictsCount: pitchConflicts
  };
}

export function computeJobSummaryStats(project: Project, quotes: Quote[]): JobSummaryStats {
  const projectQuotes = getQuotesForProject(quotes, project);
  const acceptedQuote = projectQuotes.find(
    (q) => q.id === project.currentAcceptedQuoteId || q.status === 'accepted'
  );
  const activeQuote = acceptedQuote || projectQuotes[0];

  const metrics = extractModelMetrics(project);

  const compliance = evaluateRoofCompliance({
    profileName: project.profile,
    materialName: project.material,
    windZone: project.windZone,
    exposureZone: project.exposureZone,
    pitchDeg: metrics.pitchDeg,
    maxRunM: metrics.maxRunM
  });

  const conflicts: string[] = [];
  if (compliance.pitchConflict || metrics.pitchConflictsCount > 0) {
    conflicts.push(
      `Pitch ${metrics.pitchDeg} ° < ${compliance.spec.minPitchDeg} ° min (${compliance.spec.displayName})`
    );
  }
  if (metrics.eaveConflictsCount > 0) {
    conflicts.push(`${metrics.eaveConflictsCount} eave conflict${metrics.eaveConflictsCount > 1 ? 's' : ''}`);
  }
  if (metrics.flashingConflictsCount > 0) {
    conflicts.push(`${metrics.flashingConflictsCount} flashing conflict${metrics.flashingConflictsCount > 1 ? 's' : ''}`);
  }

  const hasSiteContext = Boolean(project.siteAddress && project.profile && project.windZone);
  const hasFlashings = metrics.flashingCount > 0;
  const materialOrderCount = (project.materialOrders || []).length;
  const hasTakeoffOrder = metrics.hasBom || materialOrderCount > 0;
  const hasQuoteSentOrAccepted = Boolean(
    activeQuote && ['sent', 'viewed', 'viewed_by_client', 'accepted'].includes(activeQuote.status)
  );
  const isInstallStarted =
    project.status === 'in_progress' ||
    project.status === 'snagging' ||
    project.status === 'completed' ||
    project.jobStage === 'active_onsite' ||
    project.jobStage === 'qa_snagging' ||
    project.jobStage === 'completed' ||
    project.progressPercent > 0;

  let incompleteStageId: JobStageId = 'site_context';
  if (!hasSiteContext) {
    incompleteStageId = 'site_context';
  } else if (!metrics.hasPlanes && project.jobStage === 'enquiry_measure') {
    incompleteStageId = 'measure_model';
  } else if (project.jobStage === 'enquiry_measure' && !hasFlashings) {
    incompleteStageId = 'flashings';
  } else if (
    (project.jobStage === 'quoting' || project.jobStage === 'enquiry_measure') &&
    !hasTakeoffOrder
  ) {
    incompleteStageId = 'takeoff_order';
  } else if (!acceptedQuote && !isInstallStarted && (project.jobStage === 'quoting' || project.jobStage === 'quote_sent' || !hasQuoteSentOrAccepted)) {
    incompleteStageId = 'quote_proposal';
  } else if (isInstallStarted || acceptedQuote || project.jobStage === 'pre_start') {
    incompleteStageId = 'site_install';
  }

  const stageStatuses: Record<JobStageId, StageStatusEntry> = {
    site_context: {
      meta: JOB_STAGES[0],
      state: compliance.pitchConflict ? 'attention' : hasSiteContext ? 'complete' : 'in_progress',
      badgeText: compliance.pitchConflict ? 'Pitch' : undefined
    },
    measure_model: {
      meta: JOB_STAGES[1],
      state:
        metrics.eaveConflictsCount > 0
          ? 'attention'
          : metrics.hasPlanes
          ? 'complete'
          : hasSiteContext
          ? 'in_progress'
          : 'pending',
      badgeText: metrics.hasPlanes ? `${metrics.areaM2} m²` : undefined
    },
    flashings: {
      meta: JOB_STAGES[2],
      state: hasFlashings ? 'complete' : metrics.hasPlanes ? 'in_progress' : 'pending',
      badgeText: metrics.flashingCount > 0 ? `${metrics.flashingCount}` : undefined
    },
    takeoff_order: {
      meta: JOB_STAGES[3],
      state: hasTakeoffOrder ? 'complete' : metrics.hasPlanes ? 'in_progress' : 'pending',
      badgeText: materialOrderCount > 0 ? `${materialOrderCount}` : undefined
    },
    quote_proposal: {
      meta: JOB_STAGES[4],
      state: acceptedQuote
        ? 'complete'
        : hasQuoteSentOrAccepted || activeQuote
        ? 'in_progress'
        : 'pending',
      badgeText: acceptedQuote ? 'Signed' : activeQuote ? activeQuote.quoteNumber : undefined
    },
    site_install: {
      meta: JOB_STAGES[5],
      state:
        project.status === 'completed'
          ? 'complete'
          : isInstallStarted
          ? 'in_progress'
          : 'pending',
      badgeText: project.progressPercent > 0 ? `${project.progressPercent}%` : undefined
    }
  };

  return {
    totalAreaM2: metrics.areaM2,
    pitchDeg: metrics.pitchDeg,
    maxRunM: metrics.maxRunM,
    planeCount: metrics.planeCount,
    flashingRuleCount: metrics.flashingCount,
    materialOrderCount,
    activeQuote,
    projectQuotes,
    contractTotalNZD: resolveJobContractValue(project, projectQuotes).contractValueIncGst,
    compliance,
    conflicts,
    stageStatuses,
    incompleteStageId
  };
}

export function resolveDefaultStageForJob(project: Project, quotes: Quote[]): JobStageId {
  const lastVisited = readLastStageForJob(project.id);
  if (lastVisited) return lastVisited;
  return computeJobSummaryStats(project, quotes).incompleteStageId;
}
