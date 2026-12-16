import React, { useEffect, useState } from 'react';
import {
  Project,
  JobWorkflowStage,
  JobChecklistItem,
  ArchitecturalPlan,
  TeamMember,
  SiteProgressUpdateSubmission,
  Quote
} from '../types/crm';
import { ProjectEventRow, ProjectMemberRow } from '../types/database';
import { formatNZD, formatDate } from '../utils/formatters';
import { PlanMarkupTool } from './PlanMarkupTool';
import { PurchaseOrdersPanel } from './PurchaseOrdersPanel';
import { SalesOrdersPanel } from './SalesOrdersPanel';
import { JobCostingPanel } from './JobCostingPanel';
import { VariationsPanel } from './VariationsPanel';
import {
  approvedVariationSummary,
  latestVariationEditions,
  variationLabel as variationLabelText,
  normalizeVariationStatus,
  resolveVariationGstPercent
} from '../utils/variations';
import { mergeVariationClientStatuses } from '../utils/variationPayload';
import { fetchClientVariationStatuses } from '../lib/variationApi';
import { useCompanySettings } from '../hooks/useCompanySettings';
import {
  ExternalLink,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
  X,
  Check,
  Camera,
  Mail,
  Phone,
  FileText,
  ClipboardList,
  ReceiptText
} from 'lucide-react';
import { resolveJobContractValue } from '../utils/jobContract';
import { extractAcceptedQuoteLines, hasLiveJobOpenedActivity } from '../utils/liveJobCard';
import { RoofMapOffcutVisualizer } from './longrun/RoofMapOffcutVisualizer';
import { generateInitialLongRunData } from '../utils/longRunRoofEngine';
import { ProjectDrivePanel } from './ProjectDrivePanel';
import { useAuth } from '../contexts/AuthContext';
import { resolveAuthority } from '../lib/teamAuthority';
import {
  canApproveItem,
  canChangeStage,
  evaluateStageTransition,
  isClientRole,
  ROLE_LABELS,
  sanitizeExternalUrl
} from '../lib/authority';
import { formatDriveFolderUrl } from '../lib/googleDrive';
import { fetchProjectEvents, fetchProjectMembers } from '../lib/projectsRepository';
import { resolveProjectScopedQuote } from '../utils/projectScoping';

interface Props {
  projects: Project[];
  quotes?: Quote[];
  onUpdateProject: (updated: Project) => void;
  onOpenClientPortal: (projectId: string) => void;
  selectedProjectId?: string;
  onSelectProject?: (id: string) => void;
  teamMembers?: TeamMember[];
  onBackToJobs?: () => void;
  onOpenExactRoofing?: (projectId: string, options?: { openAerial?: boolean }) => void;
  onOpenQuoteSummary?: (quoteId?: string, projectId?: string) => void;
  onOpenApprovals?: () => void;
}

type TabType = 'overview' | 'checklist' | 'financials' | 'plans_photos' | 'roof_plan_map';

const STAGES_LIST: { key: JobWorkflowStage; label: string }[] = [
  { key: 'enquiry_measure', label: 'Enquiry & Measure' },
  { key: 'quoting', label: 'Quoting' },
  { key: 'quote_sent', label: 'Quote Sent' },
  { key: 'pre_start', label: 'Pre-Start' },
  { key: 'active_onsite', label: 'On-Site' },
  { key: 'qa_snagging', label: 'QA & Handover' },
  { key: 'completed', label: 'Completed' }
];

export const ProjectProgress: React.FC<Props> = ({
  projects,
  quotes = [],
  onUpdateProject,
  onOpenClientPortal,
  selectedProjectId: externalSelectedId,
  onSelectProject: externalOnSelect,
  teamMembers = [],
  onBackToJobs,
  onOpenExactRoofing,
  onOpenQuoteSummary,
  onOpenApprovals
}) => {
  const { activeRole, authorityOverrides, profile } = useAuth();
  const companySettings = useCompanySettings();
  const [internalSelectedId, setInternalSelectedId] = useState<string>(projects[0]?.id || '');
  const selectedProjectId = externalSelectedId || internalSelectedId;
  const setSelectedProjectId = (id: string) => {
    if (externalOnSelect) externalOnSelect(id);
    setInternalSelectedId(id);
  };

  const selectedProject = projects.find((p) => p.id === selectedProjectId) || projects[0];

  const [activeTab, setActiveTab] = useState<TabType>('overview');
  const [activeMarkupPlan, setActiveMarkupPlan] = useState<ArchitecturalPlan | null>(null);
  const [stageNotice, setStageNotice] = useState<string | null>(null);
  const [showAllScopeLines, setShowAllScopeLines] = useState(false);
  const [operationalEvents, setOperationalEvents] = useState<ProjectEventRow[]>([]);
  const [projectMembers, setProjectMembers] = useState<ProjectMemberRow[]>([]);

  const [isRecordSiteProgressOpen, setIsRecordSiteProgressOpen] = useState(false);
  const [siteNotes, setSiteNotes] = useState('');
  const [siteProposedPercent, setSiteProposedPercent] = useState<number>(
    selectedProject?.progressPercent || 30
  );
  const [sitePhotoUrl, setSitePhotoUrl] = useState('');

  useEffect(() => {
    setActiveTab('overview');
    setShowAllScopeLines(false);
  }, [selectedProject?.id]);

  const variationSyncKey = (selectedProject?.variations || [])
    .map((v) => `${v.id}:${v.status}:${v.approvedAt || ''}:${v.supersededAt || ''}`)
    .join('|');

  // Keep the job copy in step with client variation approvals and declines.
  useEffect(() => {
    if (!selectedProject) return;
    let cancelled = false;
    const ids = (selectedProject.variations || [])
      .filter((v) => Boolean(v.clientToken) && (v.status === 'sent' || v.status === 'draft'))
      .map((v) => v.id);
    if (ids.length === 0) return;
    const run = async () => {
      try {
        const statuses = await fetchClientVariationStatuses(ids);
        if (cancelled || statuses.length === 0) return;
        const merged = mergeVariationClientStatuses(selectedProject.variations || [], statuses);
        if (merged.changed) {
          onUpdateProject({ ...selectedProject, variations: merged.variations });
        }
      } catch {
        // Keep the office copy as it is. The next sync tries again.
      }
    };
    void run();
    const timer = window.setInterval(() => void run(), 15000);
    window.addEventListener('focus', run);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', run);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProject?.id, variationSyncKey, onUpdateProject]);

  useEffect(() => {
    if (!selectedProject?.id) return;
    let cancelled = false;
    Promise.all([
      fetchProjectEvents(selectedProject.id, { isClient: isClientRole(activeRole) }),
      fetchProjectMembers(selectedProject.id)
    ]).then(([evRows, memRows]) => {
      if (cancelled) return;
      setOperationalEvents(evRows);
      setProjectMembers(memRows);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedProject?.id, selectedProject?.jobStage, selectedProject?.roofAreaM2, activeRole]);

  if (!selectedProject) {
    return <div className="p-8 text-center text-slate-500">No jobs available.</div>;
  }

  const currentStage: JobWorkflowStage = selectedProject.jobStage || 'enquiry_measure';
  const currentStageIndex = STAGES_LIST.findIndex((s) => s.key === currentStage);
  const nextStageDef =
    currentStageIndex >= 0 && currentStageIndex < STAGES_LIST.length - 1
      ? STAGES_LIST[currentStageIndex + 1]
      : null;

  const authority = resolveAuthority(activeRole, authorityOverrides);
  const canMoveStage = authority.changeStage;

  const nextStageCheck = nextStageDef
    ? evaluateStageTransition({
        fromStage: currentStage,
        toStage: nextStageDef.key,
        role: activeRole,
        enforceStrictSequence: true
      })
    : null;

  const handleChangeStage = (nextStage: JobWorkflowStage) => {
    const check = evaluateStageTransition({
      fromStage: currentStage,
      toStage: nextStage,
      role: activeRole,
      enforceStrictSequence: true
    });
    if (!check.allowed) {
      setStageNotice(check.reason || 'Stage transition is blocked by workflow or role rules.');
      return;
    }
    setStageNotice(null);
    const stageIndex = STAGES_LIST.findIndex((s) => s.key === nextStage);
    const updated: Project = {
      ...selectedProject,
      jobStage: nextStage,
      status:
        nextStage === 'completed'
          ? 'completed'
          : nextStage === 'qa_snagging'
          ? 'snagging'
          : nextStage === 'active_onsite'
          ? 'in_progress'
          : 'pre_construction',
      progressPercent:
        nextStage === 'completed'
          ? 100
          : Math.max(selectedProject.progressPercent, (stageIndex + 1) * 14),
      activityFeed: [
        {
          id: `act-${Date.now()}`,
          entityId: selectedProject.id,
          entityType: 'project',
          type: 'milestone',
          title: `Moved to ${STAGES_LIST.find((s) => s.key === nextStage)?.label}`,
          details: 'Stage updated on Job Home.',
          author: profile?.full_name || teamMembers[0]?.name || 'Operations',
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
        },
        ...(selectedProject.activityFeed || [])
      ]
    };
    onUpdateProject(updated);
  };

  const handleToggleMilestone = (milestoneId: string) => {
    const today = new Date().toISOString().split('T')[0];
    const updatedMilestones = (selectedProject.milestones || []).map((m) => {
      if (m.id === milestoneId) {
        const nextState = !m.completed;
        return {
          ...m,
          completed: nextState,
          completedAt: nextState ? today : undefined,
          inspectorName: nextState
            ? teamMembers[0]?.name || 'Marcus Kuhtze (LBP)'
            : undefined
        };
      }
      return m;
    });

    const total = updatedMilestones.length || 1;
    const completed = updatedMilestones.filter((m) => m.completed).length;
    const calculatedProgress = Math.round((completed / total) * 100);

    const updated: Project = {
      ...selectedProject,
      milestones: updatedMilestones,
      progressPercent: calculatedProgress,
      activityFeed: [
        {
          id: `act-${Date.now()}`,
          entityId: selectedProject.id,
          entityType: 'project',
          type: 'milestone',
          title: `Milestone updated: ${
            updatedMilestones.find((m) => m.id === milestoneId)?.title
          }`,
          details: `Progress now ${calculatedProgress}%.`,
          author: teamMembers[0]?.name || 'Supervisor',
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
        },
        ...(selectedProject.activityFeed || [])
      ]
    };

    onUpdateProject(updated);
  };

  const handleToggleChecklistItem = (itemId: string) => {
    const today = new Date().toISOString().split('T')[0];
    const currentList: JobChecklistItem[] = selectedProject.customChecklist || [];
    const updatedList = currentList.map((item) => {
      if (item.id === itemId) {
        const nextState = !item.completed;
        return {
          ...item,
          completed: nextState,
          status: (nextState ? 'pass' : 'pending') as 'pass' | 'pending',
          completedAt: nextState ? today : undefined,
          inspectorName: nextState
            ? teamMembers[0]?.name || 'Marcus Kuhtze (LBP)'
            : undefined
        };
      }
      return item;
    });

    onUpdateProject({
      ...selectedProject,
      customChecklist: updatedList
    });
  };

  const handleRecordSiteProgressSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const submission: SiteProgressUpdateSubmission = {
      id: `sub-${Date.now()}`,
      projectId: selectedProject.id,
      submittedAt: new Date().toISOString(),
      submittedBy: teamMembers[0]?.name || 'Marcus Kuhtze',
      proposedProgressPercent: siteProposedPercent,
      notes: siteNotes.trim(),
      photoUrls: sitePhotoUrl.trim() ? [sitePhotoUrl.trim()] : [],
      approvalStatus: 'pending',
      publishedToClient: false
    };

    onUpdateProject({
      ...selectedProject,
      siteUpdateSubmissions: [submission, ...(selectedProject.siteUpdateSubmissions || [])]
    });
    setIsRecordSiteProgressOpen(false);
    setSiteNotes('');
    setSitePhotoUrl('');
  };

  const gstSettingPercent = resolveVariationGstPercent(companySettings);
  const contract = resolveJobContractValue(selectedProject, quotes, companySettings);
  const variationSummary = approvedVariationSummary(selectedProject, gstSettingPercent);
  const approvedVariations = variationSummary.records;
  const latestVariations = latestVariationEditions(selectedProject.variations || []);
  const pendingVariations = latestVariations.filter(
    (v) => normalizeVariationStatus(v.status) === 'sent'
  );
  const totalContract = contract.baseIncGst;
  const variationsTotal = contract.approvedVariationsExGst;
  const variationsIncGst = contract.approvedVariationsIncGst;
  const adjustedContract = contract.contractValueIncGst;
  const linkedQuote =
    contract.acceptedQuote || resolveProjectScopedQuote(quotes, selectedProject);
  const isAcceptedJob = Boolean(
    linkedQuote?.status === 'accepted' || selectedProject.currentAcceptedQuoteId
  );
  const jobIsLive = Boolean(
    isAcceptedJob ||
      hasLiveJobOpenedActivity(selectedProject) ||
      currentStage === 'pre_start'
  );
  const acceptedSnapshot =
    selectedProject.acceptedQuoteSnapshot &&
    (!linkedQuote || selectedProject.acceptedQuoteSnapshot.quoteId === linkedQuote.id)
      ? selectedProject.acceptedQuoteSnapshot
      : undefined;
  const acceptedLines = acceptedSnapshot?.lines?.length
    ? acceptedSnapshot.lines
    : linkedQuote && linkedQuote.status === 'accepted'
      ? extractAcceptedQuoteLines(linkedQuote)
      : [];
  const acceptedQuoteNumber =
    acceptedSnapshot?.quoteNumber || (isAcceptedJob ? linkedQuote?.quoteNumber : undefined);
  const acceptedAt =
    acceptedSnapshot?.acceptedAt || linkedQuote?.acceptedBy?.timestamp || selectedProject.startDate;
  const acceptedByName =
    acceptedSnapshot?.acceptedByName || linkedQuote?.acceptedBy?.name || linkedQuote?.clientName;

  const pendingSiteSubmissions = (selectedProject.siteUpdateSubmissions || []).filter(
    (s) => s.approvalStatus === 'pending'
  );

  // Roof model summary
  const roofModel = selectedProject.roofPlanModel;
  const hasRoofModel = Boolean(roofModel && ((roofModel.planes?.length || 0) > 0 || roofModel.bom));
  const roofModelStatus = roofModel?.measureLocked
    ? 'Measured & locked'
    : hasRoofModel
    ? roofModel?.aerialMeasure
      ? 'LINZ Aerial takeoff (pitch assumed)'
      : 'Takeoff modeled'
    : roofModel?.aerialMeasure
    ? 'LINZ Aerial envelope seeded'
    : 'Not modeled yet';

  // Drive URL check
  const safeDriveUrl = sanitizeExternalUrl(
    selectedProject.driveFolderUrl ||
      (selectedProject.driveFolderId
        ? formatDriveFolderUrl(selectedProject.driveFolderId)
        : null)
  );

  // Single deterministic Next Action for this job
  const computeNextAction = (): {
    title: string;
    detail: string;
    ctaLabel: string;
    onClick: () => void;
  } => {
    if (pendingSiteSubmissions.length > 0) {
      return {
        title: `Review ${pendingSiteSubmissions.length} pending site update${
          pendingSiteSubmissions.length > 1 ? 's' : ''
        }`,
        detail: 'Field notes or photos are waiting for manager approval before client release.',
        ctaLabel: 'Review Approvals',
        onClick: () => {
          if (onOpenApprovals) onOpenApprovals();
          else setActiveTab('checklist');
        }
      };
    }

    if (currentStage === 'enquiry_measure' && !hasRoofModel) {
      return {
        title: 'Complete roof measure & takeoff',
        detail: 'Import architectural PDFs or sketch the roof envelope in ExactRoofing Studio.',
        ctaLabel: 'Open ExactRoofing Studio',
        onClick: () => {
          if (onOpenExactRoofing) onOpenExactRoofing(selectedProject.id);
          else setActiveTab('roof_plan_map');
        }
      };
    }

    if (
      (currentStage === 'enquiry_measure' || currentStage === 'quoting') &&
      (!linkedQuote || linkedQuote.status === 'draft')
    ) {
      return {
        title: linkedQuote
          ? `Review and send quote ${linkedQuote.quoteNumber}`
          : 'Build commercial quote from takeoff',
        detail: linkedQuote
          ? `${formatNZD(linkedQuote.totalNZD)} incl. GST · ${linkedQuote.profile}`
          : `${selectedProject.roofAreaM2} m² · ${selectedProject.profile}`,
        ctaLabel: linkedQuote ? 'Review Quote' : 'Open Quotes',
        onClick: () => {
          if (onOpenQuoteSummary) onOpenQuoteSummary(linkedQuote?.id, selectedProject.id);
        }
      };
    }

    if (currentStage === 'quote_sent' || linkedQuote?.status === 'sent') {
      return {
        title: 'Awaiting client quote acceptance',
        detail: linkedQuote
          ? `${linkedQuote.quoteNumber} sent · ${formatNZD(linkedQuote.totalNZD)} incl. GST`
          : 'Share the interactive proposal link with the client.',
        ctaLabel: 'Preview Client Portal',
        onClick: () => onOpenClientPortal(selectedProject.id)
      };
    }

    if (currentStage === 'pre_start') {
      const openStartItem = (selectedProject.customChecklist || []).find(
        (item) => item.category === 'Pre-Start' && !item.completed
      );
      if (openStartItem) {
        return {
          title: `Start checklist: ${openStartItem.label}`,
          detail:
            openStartItem.notes ||
            'Work through the start checklist so the job is ready for install.',
          ctaLabel: 'Open Start Checklist',
          onClick: () => setActiveTab('checklist')
        };
      }
      return {
        title: 'Confirm pre-start measure lock & order pack',
        detail: 'Verify site dimensions, flashings, and coil allocation before install starts.',
        ctaLabel: 'Open ExactRoofing Studio',
        onClick: () => {
          if (onOpenExactRoofing) onOpenExactRoofing(selectedProject.id);
          else setActiveTab('checklist');
        }
      };
    }

    if (currentStage === 'active_onsite') {
      return {
        title: 'Log on-site installation progress',
        detail: 'Record tray fixing, seaming photos, and milestone sign-offs for the client.',
        ctaLabel: 'Log Site Update',
        onClick: () => setIsRecordSiteProgressOpen(true)
      };
    }

    if (currentStage === 'qa_snagging') {
      return {
        title: 'Complete final QA & LBP sign-off',
        detail: 'Verify remaining NZBC E2/AS1 checklist items prior to PS3 handover.',
        ctaLabel: 'Open QA Checklist',
        onClick: () => setActiveTab('checklist')
      };
    }

    return {
      title: 'Job complete & handover archived',
      detail: 'All stages and warranties are complete. View files and PS3 documentation.',
      ctaLabel: 'Open Files & Drive',
      onClick: () => setActiveTab('plans_photos')
    };
  };

  const currentStageDef = STAGES_LIST[currentStageIndex] || STAGES_LIST[0];
  const stageStepNumber = currentStageIndex >= 0 ? currentStageIndex + 1 : 1;
  const milestones = selectedProject.milestones || [];
  const milestonesCompleted = milestones.filter((m) => m.completed).length;
  const checklistItems = selectedProject.customChecklist || [];
  const checklistCompleted = checklistItems.filter((c) => c.completed).length;
  const targetCompletionDate =
    selectedProject.estimatedCompletionDate ||
    selectedProject.targetCompletionDate ||
    '2026-05-15';

  const nextAction = computeNextAction();
  const startChecklist = checklistItems.filter((item) => item.category === 'Pre-Start');
  const qaChecklist = checklistItems.filter((item) => item.category !== 'Pre-Start');
  const startChecklistDone = startChecklist.filter((item) => item.completed).length;
  const jobActivityEntries = [
    ...(selectedProject.activityFeed || []).map((entry) => ({
      id: entry.id,
      title: entry.title,
      details: entry.details as string | undefined,
      author: entry.author as string | undefined,
      timestamp: entry.timestamp,
      automatic: entry.author === 'Apex automation'
    })),
    ...operationalEvents.slice(0, 5).map((event) => ({
      id: `op-${event.id}`,
      title: event.title,
      details: undefined as string | undefined,
      author: undefined as string | undefined,
      timestamp: event.created_at.slice(0, 10),
      automatic: false
    }))
  ];

  return (
    <div className="space-y-3 sm:space-y-4 text-ink">
      {/* JOB HEADER */}
      <header className="overflow-hidden rounded-lg border border-line bg-surface shadow-[0_1px_2px_rgba(22,24,27,0.04)]">
        <div className="flex items-center justify-between gap-2 border-b border-line bg-raised/60 px-3.5 py-2.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            {onBackToJobs ? (
              <button
                type="button"
                onClick={onBackToJobs}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-md text-xs font-semibold text-ink-2 transition-colors hover:text-ink cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>All Jobs</span>
              </button>
            ) : (
              <span className="text-xs font-medium text-muted">Job workspace</span>
            )}
            <span aria-hidden="true" className="text-line-strong">
              /
            </span>
            <span className="truncate font-mono text-[11px] font-medium tabular-nums text-muted">
              {selectedProject.projectNumber}
            </span>
            {jobIsLive && (
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-success-tint px-2 py-0.5 text-[11px] font-semibold text-success">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-success" />
                Live job
              </span>
            )}
          </div>

          <select
            aria-label="Switch active job"
            value={selectedProject.id}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="min-h-9 max-w-[132px] cursor-pointer rounded-md border border-line bg-surface px-2 text-[11px] font-medium text-ink-2 focus:outline-none focus:ring-2 focus:ring-cobalt/30 sm:max-w-xs sm:text-xs"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.projectNumber} · {p.title}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-4 p-3.5 sm:p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0 space-y-1.5">
              <h1 className="break-words text-[24px] font-bold leading-[1.15] tracking-tight text-ink sm:text-3xl">
                {selectedProject.siteAddress || selectedProject.title}
              </h1>
              <p className="text-sm text-muted">
                {selectedProject.title}
                {selectedProject.region ? ` · ${selectedProject.region}` : ''}
              </p>
              <div className="flex flex-col gap-1.5 pt-1 text-[13px] text-ink-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4">
                <span className="font-semibold text-ink">{selectedProject.clientName}</span>
                {selectedProject.clientEmail && (
                  <a
                    href={`mailto:${selectedProject.clientEmail}`}
                    className="inline-flex min-h-8 items-center gap-1.5 text-ink-2 hover:text-cobalt"
                  >
                    <Mail className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
                    <span className="break-all">{selectedProject.clientEmail}</span>
                  </a>
                )}
                {selectedProject.clientPhone && (
                  <a
                    href={`tel:${selectedProject.clientPhone}`}
                    className="inline-flex min-h-8 items-center gap-1.5 font-mono text-xs tabular-nums text-ink-2 hover:text-cobalt"
                  >
                    <Phone className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
                    <span>{selectedProject.clientPhone}</span>
                  </a>
                )}
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setIsRecordSiteProgressOpen(true)}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-md border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink-2 transition-colors hover:bg-raised cursor-pointer sm:min-h-9 sm:flex-none"
              >
                <Camera className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                <span>Log update</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenClientPortal(selectedProject.id)}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-md border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink-2 transition-colors hover:bg-raised cursor-pointer sm:min-h-9 sm:flex-none"
              >
                <ExternalLink className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                <span>Client portal</span>
              </button>
            </div>
          </div>

          <div className="space-y-3 border-t border-line pt-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                  Status
                </span>
                <span className="rounded-full bg-cobalt-tint px-2.5 py-1 text-xs font-semibold text-cobalt">
                  {currentStageDef.label}
                </span>
                <span className="font-mono text-[11px] tabular-nums text-muted">
                  Stage {stageStepNumber} of {STAGES_LIST.length} · {selectedProject.progressPercent}% complete
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Job stage"
                  value={currentStage}
                  disabled={!canMoveStage}
                  onChange={(e) => handleChangeStage(e.target.value as JobWorkflowStage)}
                  className={`min-h-11 rounded-md border border-line px-3 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-cobalt/30 sm:min-h-9 ${
                    canMoveStage
                      ? 'cursor-pointer bg-raised text-ink'
                      : 'cursor-not-allowed bg-sunken text-muted'
                  }`}
                >
                  {STAGES_LIST.map((stage) => {
                    const check = evaluateStageTransition({
                      fromStage: currentStage,
                      toStage: stage.key,
                      role: activeRole,
                      enforceStrictSequence: true
                    });
                    return (
                      <option
                        key={stage.key}
                        value={stage.key}
                        disabled={stage.key !== currentStage && !check.allowed}
                      >
                        Stage: {stage.label}
                      </option>
                    );
                  })}
                </select>

                {nextStageDef && nextStageCheck?.allowed && (
                  <button
                    type="button"
                    onClick={() => handleChangeStage(nextStageDef.key)}
                    className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-cobalt px-3.5 text-xs font-semibold text-white transition-colors hover:bg-cobalt-hover sm:min-h-9"
                  >
                    <span>Advance to {nextStageDef.label}</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            <div aria-label="Lifecycle progress" className="grid grid-cols-7 gap-1.5 sm:gap-2">
              {STAGES_LIST.map((stage, idx) => {
                const isCompleted = idx < currentStageIndex;
                const isCurrent = idx === currentStageIndex;
                return (
                  <div key={stage.key} className="min-w-0 space-y-1.5">
                    <div
                      className={`h-1.5 rounded-full transition-colors ${
                        isCurrent
                          ? 'bg-cobalt'
                          : isCompleted
                            ? 'bg-cobalt/40'
                            : 'bg-sunken'
                      }`}
                    />
                    <span
                      className={`hidden truncate text-[11px] sm:block ${
                        isCurrent
                          ? 'font-semibold text-ink'
                          : isCompleted
                            ? 'font-medium text-ink-2'
                            : 'text-muted'
                      }`}
                    >
                      {stage.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {stageNotice && (
            <div className="flex items-center justify-between gap-3 rounded-md border border-warning/20 bg-warning-tint p-3 text-xs text-warning">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{stageNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setStageNotice(null)}
                className="cursor-pointer p-1 text-warning hover:opacity-70"
                aria-label="Dismiss stage notice"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </header>

      {/* STICKY JOB TABS */}
      <nav
        aria-label="Job sections"
        className="sticky -top-2.5 z-30 -mx-2.5 border-b border-line bg-paper/95 px-2.5 pt-1 backdrop-blur sm:-top-4 sm:mx-0 sm:px-0"
      >
        <div className="flex items-center gap-0.5 overflow-x-auto sm:gap-2">
          {(
            [
              { id: 'overview' as TabType, label: 'Overview' },
              { id: 'checklist' as TabType, label: 'Start & QA' },
              { id: 'financials' as TabType, label: 'Commercials' },
              { id: 'plans_photos' as TabType, label: 'Files' }
            ]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 text-[13px] font-semibold transition-colors sm:px-3.5 ${
                activeTab === tab.id
                  ? 'border-cobalt text-ink'
                  : 'border-transparent text-muted hover:text-ink'
              }`}
            >
              <span>{tab.label}</span>
              {tab.id === 'financials' && pendingVariations.length > 0 && (
                <span className="rounded-full bg-warning-tint px-1.5 py-0.5 font-mono text-[10px] text-warning">
                  {pendingVariations.length}
                </span>
              )}
            </button>
          ))}
        </div>
      </nav>

      {/* TAB 1: JOB OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-3 sm:space-y-4">
          {isAcceptedJob && (
            <div className="flex flex-col gap-2.5 rounded-lg border border-cobalt/20 bg-cobalt-tint px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-4">
              <div className="flex min-w-0 items-start gap-2.5">
                <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-cobalt" />
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-ink">
                    Opened live from accepted quote{' '}
                    {acceptedQuoteNumber || linkedQuote?.quoteNumber || ''}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-2">
                    {acceptedByName ? `Accepted by ${acceptedByName}` : 'Accepted by the client'}
                    {acceptedAt ? ` · ${formatDate(acceptedAt)}` : ''}
                    {' · '}Stage Pre-Start
                  </p>
                </div>
              </div>
              {onOpenQuoteSummary && linkedQuote && (
                <button
                  type="button"
                  onClick={() => onOpenQuoteSummary(linkedQuote.id, selectedProject.id)}
                  className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-md bg-surface px-3.5 text-xs font-semibold text-cobalt transition-colors hover:bg-raised cursor-pointer sm:min-h-9"
                >
                  <span>View accepted quote</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          <section aria-label="Next action and contract value" className="grid grid-cols-1 gap-3 sm:gap-4 lg:grid-cols-12">
            <div className="flex flex-col justify-between gap-4 rounded-lg border border-line bg-surface p-4 sm:p-5 lg:col-span-5">
              <div className="space-y-1.5">
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-cobalt">
                  Next action · {currentStageDef.label}
                </span>
                <h2 className="text-balance text-[17px] font-bold tracking-tight text-ink sm:text-lg">
                  {nextAction.title}
                </h2>
                <p className="text-[13px] leading-relaxed text-ink-2">{nextAction.detail}</p>
              </div>
              <button
                type="button"
                onClick={nextAction.onClick}
                className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-cobalt px-4 text-[13px] font-semibold text-white transition-colors hover:bg-cobalt-hover sm:w-auto sm:self-start"
              >
                <span>{nextAction.ctaLabel}</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-col overflow-hidden rounded-lg border border-line bg-surface lg:col-span-7">
              <div className="grid grid-cols-1 divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                <div className="p-4">
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted">
                    Accepted quote
                  </span>
                  <span className="mt-1.5 block font-mono text-xl font-bold tabular-nums text-ink">
                    {formatNZD(contract.baseIncGst)}
                  </span>
                  <span className="mt-1 block truncate text-xs text-muted">
                    {acceptedQuoteNumber || linkedQuote?.quoteNumber || 'No accepted quote'}
                    {isAcceptedJob ? ' · inc GST' : ''}
                  </span>
                </div>
                <div className="p-4">
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted">
                    Approved variations
                  </span>
                  <span className="mt-1.5 block font-mono text-xl font-bold tabular-nums text-ink">
                    +{formatNZD(contract.approvedVariationsIncGst)}
                  </span>
                  <span className="mt-1 block text-xs text-muted">
                    {contract.approvedVariationCount > 0
                      ? `${contract.approvedVariationCount} approved · inc GST`
                      : 'None approved'}
                  </span>
                </div>
                <div className="bg-raised/50 p-4">
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-cobalt">
                    Contract value
                  </span>
                  <span className="mt-1.5 block font-mono text-xl font-bold tabular-nums text-cobalt sm:text-2xl">
                    {formatNZD(adjustedContract)}
                  </span>
                  <span className="mt-1 block text-xs text-muted">Inc GST</span>
                </div>
              </div>
              <p className="mt-auto border-t border-line bg-raised/60 px-4 py-2 text-[11px] text-muted">
                Contract value = accepted quote + approved variations. An approved variation updates this figure once.
              </p>
            </div>
          </section>

          <section aria-label="Linked records" className="space-y-2.5 rounded-lg border border-line bg-surface p-3.5 sm:p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-1">
              <h3 className="text-[13px] font-semibold text-ink">Linked records</h3>
              <span className="text-[11px] text-muted">Accepted quote · Purchase orders · Sales order</span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {linkedQuote && onOpenQuoteSummary ? (
                <button
                  type="button"
                  onClick={() => onOpenQuoteSummary(linkedQuote.id, selectedProject.id)}
                  className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-md border border-line bg-raised/50 px-3 py-2.5 text-left transition-colors hover:border-line-strong hover:bg-raised"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-cobalt-tint text-cobalt">
                    <FileText className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted">
                      Accepted quote
                    </span>
                    <span className="block truncate text-[13px] font-semibold text-ink">
                      {linkedQuote.quoteNumber} · {isAcceptedJob ? 'Accepted' : linkedQuote.status}
                    </span>
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
                </button>
              ) : (
                <div className="flex min-h-14 items-center gap-3 rounded-md border border-dashed border-line bg-raised/30 px-3 py-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-sunken text-muted">
                    <FileText className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted">
                      Accepted quote
                    </span>
                    <span className="block text-[13px] font-medium text-muted">Not accepted yet</span>
                  </span>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  const el = document.getElementById('job-purchase-orders');
                  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-md border border-line bg-raised/50 px-3 py-2.5 text-left transition-colors hover:border-line-strong hover:bg-raised"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-cobalt-tint text-cobalt">
                  <ClipboardList className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted">
                    Purchase orders
                  </span>
                  <span className="block truncate text-[13px] font-semibold text-ink">
                    {(selectedProject.materialOrders || []).length > 0
                      ? `${selectedProject.materialOrders?.length} on this job`
                      : 'Raise on job card'}
                  </span>
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => {
                  const el = document.getElementById('job-sales-order');
                  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  else setActiveTab('financials');
                }}
                className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-md border border-line bg-raised/50 px-3 py-2.5 text-left transition-colors hover:border-line-strong hover:bg-raised"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-cobalt-tint text-cobalt">
                  <ReceiptText className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted">
                    Sales order
                  </span>
                  <span className="block truncate text-[13px] font-semibold text-ink">
                    {(selectedProject.salesOrders || []).length > 0
                      ? `${selectedProject.salesOrders?.length} on this job`
                      : linkedQuote?.status === 'accepted'
                        ? 'Ready from accepted quote'
                        : 'Not raised yet'}
                  </span>
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
              </button>
            </div>
          </section>

          <div className="grid grid-cols-1 items-start gap-3 sm:gap-4 lg:grid-cols-12">
            <div className="min-w-0 space-y-3 sm:space-y-4 lg:col-span-8">
              {/* ACCEPTED QUOTE SCOPE */}
              <section id="job-accepted-quote" className="scroll-mt-16 overflow-hidden rounded-lg border border-line bg-surface">
                <div className="flex items-start justify-between gap-3 border-b border-line px-3.5 py-3 sm:px-4">
                  <div className="min-w-0">
                    <h3 className="text-[13px] font-semibold text-ink">Accepted quote scope</h3>
                    <p className="mt-0.5 text-xs text-muted">
                      {acceptedQuoteNumber
                        ? `${acceptedQuoteNumber}${acceptedSnapshot?.version ? ` · v${acceptedSnapshot.version}.0` : ''}`
                        : 'No accepted quote linked'}
                    </p>
                  </div>
                  {acceptedLines.length > 0 && (
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted">
                      {acceptedLines.length} line{acceptedLines.length === 1 ? '' : 's'}
                    </span>
                  )}
                </div>

                {acceptedLines.length > 0 ? (
                  <>
                    <div className="divide-y divide-line">
                      {(showAllScopeLines ? acceptedLines : acceptedLines.slice(0, 8)).map((line, idx, visible) => {
                        const showSection = Boolean(
                          line.section && line.section !== visible[idx - 1]?.section
                        );
                        return (
                          <div
                            key={`${line.description}-${idx}`}
                            className="flex items-start justify-between gap-3 px-3.5 py-2.5 sm:px-4"
                          >
                            <div className="min-w-0">
                              {showSection && (
                                <span className="mb-0.5 block text-[10px] font-semibold uppercase tracking-wider text-cobalt">
                                  {line.section}
                                </span>
                              )}
                              <p className="break-words text-[13px] font-medium text-ink">
                                {line.description}
                              </p>
                              {(line.quantity !== undefined || line.unit) && (
                                <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted">
                                  {line.quantity !== undefined ? line.quantity : ''}
                                  {line.unit ? ` ${line.unit}` : ''}
                                </p>
                              )}
                            </div>
                            <span className="shrink-0 font-mono text-[13px] font-semibold tabular-nums text-ink">
                              {formatNZD(line.totalNZD)}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {acceptedLines.length > 8 && (
                      <button
                        type="button"
                        onClick={() => setShowAllScopeLines((open) => !open)}
                        className="min-h-11 w-full cursor-pointer border-t border-line bg-raised/50 px-3.5 text-xs font-semibold text-cobalt transition-colors hover:bg-raised"
                      >
                        {showAllScopeLines
                          ? 'Show fewer lines'
                          : `Show all ${acceptedLines.length} quote lines`}
                      </button>
                    )}

                    <div className="space-y-1 border-t border-line bg-raised/50 px-3.5 py-3 sm:px-4">
                      {acceptedSnapshot?.subtotalNZD !== undefined && (
                        <>
                          <div className="flex items-center justify-between gap-3 text-xs text-ink-2">
                            <span>Subtotal ex GST</span>
                            <span className="font-mono tabular-nums">
                              {formatNZD(acceptedSnapshot.subtotalNZD)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-3 text-xs text-ink-2">
                            <span>GST</span>
                            <span className="font-mono tabular-nums">
                              {formatNZD(Math.max(0, contract.baseIncGst - acceptedSnapshot.subtotalNZD))}
                            </span>
                          </div>
                        </>
                      )}
                      <div className="flex items-baseline justify-between gap-3 pt-1 text-sm font-bold text-ink">
                        <span>Accepted total inc GST</span>
                        <span className="font-mono tabular-nums">{formatNZD(contract.baseIncGst)}</span>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="px-3.5 py-5 text-xs text-muted sm:px-4">
                    {isAcceptedJob
                      ? 'No scope lines were stored with this accepted quote.'
                      : 'Accept a quote to copy its scope lines and total onto the live job card.'}
                  </div>
                )}
              </section>

              {/* START CHECKLIST */}
              <section id="job-start-checklist" className="scroll-mt-16 overflow-hidden rounded-lg border border-line bg-surface">
                <div className="flex items-start justify-between gap-3 border-b border-line px-3.5 py-3 sm:px-4">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-cobalt-tint text-cobalt">
                      <ClipboardList className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-[13px] font-semibold text-ink">Start checklist</h3>
                      <p className="mt-0.5 text-xs text-muted">
                        {startChecklist.length > 0
                          ? `${startChecklistDone} of ${startChecklist.length} done before install`
                          : 'Start items appear when the quote is accepted'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('checklist')}
                    className="inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1 text-xs font-semibold text-cobalt hover:text-cobalt-hover"
                  >
                    <span>All checklists</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                {startChecklist.length > 0 && (
                  <>
                    <div className="h-1.5 bg-sunken">
                      <div
                        className="h-full rounded-r-full bg-cobalt transition-[width]"
                        style={{
                          width: `${Math.round((startChecklistDone / startChecklist.length) * 100)}%`
                        }}
                      />
                    </div>
                    <div className="divide-y divide-line">
                      {startChecklist.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleToggleChecklistItem(item.id)}
                          aria-pressed={Boolean(item.completed)}
                          className="flex min-h-[52px] w-full cursor-pointer items-start gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-raised sm:px-4"
                        >
                          <span
                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                              item.completed
                                ? 'border-cobalt bg-cobalt text-white'
                                : 'border-line-strong bg-surface'
                            }`}
                          >
                            {item.completed && <Check className="h-3 w-3" aria-hidden="true" />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span
                              className={`block text-[13px] font-medium leading-snug ${
                                item.completed ? 'text-muted line-through' : 'text-ink'
                              }`}
                            >
                              {item.label}
                            </span>
                            {item.notes && !item.completed && (
                              <span className="mt-0.5 block text-[11px] leading-relaxed text-muted">
                                {item.notes}
                              </span>
                            )}
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </section>

              {/* PURCHASE ORDERS */}
              <div id="job-purchase-orders" className="scroll-mt-16 rounded-lg border border-line bg-surface p-3.5 sm:p-4">
                <PurchaseOrdersPanel
                  project={selectedProject}
                  companySettings={companySettings}
                  activeMemberName={profile?.full_name || teamMembers[0]?.name || 'Archtech team'}
                  onUpdateProject={onUpdateProject}
                />
              </div>

              {/* SALES ORDER */}
              {((selectedProject.salesOrders || []).length > 0 || linkedQuote?.status === 'accepted') && (
                <div id="job-sales-order" className="scroll-mt-16 rounded-lg border border-line bg-surface p-3.5 sm:p-4">
                  <SalesOrdersPanel
                    project={selectedProject}
                    linkedQuote={linkedQuote}
                    onUpdateProject={onUpdateProject}
                  />
                </div>
              )}

              {/* LIVE COSTING & GP (kept as built) */}
              <div id="job-costing" className="scroll-mt-16 rounded-lg border border-line bg-surface p-3.5 sm:p-4">
                <JobCostingPanel
                  project={selectedProject}
                  quotes={quotes}
                  onUpdateProject={onUpdateProject}
                />
              </div>
            </div>

            {/* SIDEBAR: ACTIVITY & JOB LINKS */}
            <aside className="min-w-0 space-y-3 sm:space-y-4 lg:col-span-4">
              <section aria-label="Job activity" className="rounded-lg border border-line bg-surface p-3.5 sm:p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[13px] font-semibold text-ink">Job activity</h3>
                  <span className="font-mono text-[11px] tabular-nums text-muted">
                    {jobActivityEntries.length} entr{jobActivityEntries.length === 1 ? 'y' : 'ies'}
                  </span>
                </div>

                {jobActivityEntries.length > 0 ? (
                  <ol className="mt-3 space-y-3.5 border-l border-line pl-3.5">
                    {jobActivityEntries.slice(0, 6).map((entry) => (
                      <li key={entry.id} className="relative">
                        <span
                          aria-hidden="true"
                          className={`absolute -left-[19px] top-1.5 h-2 w-2 rounded-full ring-2 ring-surface ${
                            entry.automatic ? 'bg-cobalt' : 'bg-line-strong'
                          }`}
                        />
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-[13px] font-semibold leading-snug text-ink">
                            {entry.title}
                          </p>
                          <span className="shrink-0 font-mono text-[10px] tabular-nums text-muted">
                            {entry.timestamp}
                          </span>
                        </div>
                        {entry.details && (
                          <p className="mt-1 text-xs leading-relaxed text-ink-2">{entry.details}</p>
                        )}
                        {entry.author && (
                          <p className="mt-1 text-[11px] font-medium text-muted">{entry.author}</p>
                        )}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="mt-2 text-xs text-muted">No activity logged yet.</p>
                )}
              </section>

              <section aria-label="Job contacts" className="space-y-3 rounded-lg border border-line bg-surface p-3.5 sm:p-4">
                <h3 className="text-[13px] font-semibold text-ink">Job contacts</h3>
                <div className="space-y-1.5 text-xs text-ink-2">
                  <div className="font-semibold text-ink">{selectedProject.clientName}</div>
                  {selectedProject.clientPhone && (
                    <a
                      href={`tel:${selectedProject.clientPhone}`}
                      className="flex min-h-8 items-center gap-1.5 font-mono tabular-nums hover:text-cobalt"
                    >
                      <Phone className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                      {selectedProject.clientPhone}
                    </a>
                  )}
                  {selectedProject.clientEmail && (
                    <a
                      href={`mailto:${selectedProject.clientEmail}`}
                      className="flex min-h-8 items-center gap-1.5 break-all hover:text-cobalt"
                    >
                      <Mail className="h-3.5 w-3.5 shrink-0 text-muted" aria-hidden="true" />
                      {selectedProject.clientEmail}
                    </a>
                  )}
                  {selectedProject.architect && <div>Architect: {selectedProject.architect}</div>}
                  {selectedProject.headContractor && (
                    <div>Builder: {selectedProject.headContractor}</div>
                  )}
                  {projectMembers.length > 0 && (
                    <div className="pt-1 text-muted">
                      Assigned:{' '}
                      {projectMembers
                        .map((m) => m.profile?.full_name || m.profile?.email || 'Member')
                        .join(' · ')}
                    </div>
                  )}
                </div>
              </section>

              <section aria-label="Studio and files" className="divide-y divide-line rounded-lg border border-line bg-surface">
                <div className="flex items-center justify-between gap-3 p-3.5 sm:p-4">
                  <div className="min-w-0">
                    <h3 className="text-[13px] font-semibold text-ink">Roof measure &amp; takeoff</h3>
                    <p className="mt-0.5 truncate text-xs text-muted">
                      {selectedProject.profile} · {selectedProject.material} · {roofModelStatus}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('roof_plan_map')}
                      className="hidden min-h-9 cursor-pointer items-center rounded-md px-2 text-xs font-semibold text-ink-2 hover:bg-raised sm:inline-flex"
                    >
                      2D map
                    </button>
                    {onOpenExactRoofing && (
                      <button
                        type="button"
                        onClick={() => onOpenExactRoofing(selectedProject.id)}
                        className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md border border-line bg-raised px-3 text-xs font-semibold text-ink transition-colors hover:bg-sunken sm:min-h-9"
                      >
                        <span>Open studio</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 p-3.5 sm:p-4">
                  <div className="min-w-0">
                    <h3 className="text-[13px] font-semibold text-ink">Commercial quote &amp; variations</h3>
                    <p className="mt-0.5 truncate text-xs text-muted">
                      {linkedQuote ? `${linkedQuote.quoteNumber} · ` : ''}
                      {selectedProject.variations?.length || 0} variation
                      {(selectedProject.variations?.length || 0) === 1 ? '' : 's'}
                      {variationsTotal > 0 ? ` · +${formatNZD(variationsIncGst)} approved` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('financials')}
                      className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-line bg-raised px-3 text-xs font-semibold text-ink transition-colors hover:bg-sunken sm:min-h-9"
                    >
                      Variations
                    </button>
                    {onOpenQuoteSummary && (
                      <button
                        type="button"
                        onClick={() => onOpenQuoteSummary(linkedQuote?.id, selectedProject.id)}
                        className="hidden min-h-9 cursor-pointer items-center gap-1 rounded-md px-2 text-xs font-semibold text-cobalt hover:text-cobalt-hover sm:inline-flex"
                      >
                        <span>{linkedQuote ? 'Review quote' : 'Open quotes'}</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 p-3.5 sm:p-4">
                  <div className="min-w-0">
                    <h3 className="text-[13px] font-semibold text-ink">Google Drive &amp; drawings</h3>
                    <p className="mt-0.5 truncate text-xs text-muted">
                      {safeDriveUrl
                        ? 'Job folder linked for consent PDFs, site photos and order packs.'
                        : 'No Google Drive folder linked yet.'}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {safeDriveUrl && (
                      <a
                        href={safeDriveUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-xs font-semibold text-cobalt hover:text-cobalt-hover sm:min-h-9"
                      >
                        <span>Drive</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveTab('plans_photos')}
                      className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-line bg-raised px-3 text-xs font-semibold text-ink transition-colors hover:bg-sunken sm:min-h-9"
                    >
                      Files
                    </button>
                  </div>
                </div>
              </section>
            </aside>
          </div>
        </div>
      )}

      {/* TAB 2: START CHECKLIST, QA & MILESTONES */}
      {activeTab === 'checklist' && (
        <div className="grid grid-cols-1 gap-3 sm:gap-4 lg:grid-cols-2">
          <section className="overflow-hidden rounded-lg border border-line bg-surface lg:col-span-2">
            <div className="flex items-start justify-between gap-3 border-b border-line px-3.5 py-3 sm:px-4">
              <div>
                <h3 className="text-[13px] font-semibold text-ink">Start checklist</h3>
                <p className="mt-0.5 text-xs text-muted">
                  Complete these before the job moves to install
                </p>
              </div>
              {startChecklist.length > 0 && (
                <span className="font-mono text-xs tabular-nums text-ink-2">
                  {startChecklistDone}/{startChecklist.length}
                </span>
              )}
            </div>
            {startChecklist.length > 0 ? (
              <div className="divide-y divide-line">
                {startChecklist.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleToggleChecklistItem(item.id)}
                    aria-pressed={Boolean(item.completed)}
                    className="flex min-h-[52px] w-full cursor-pointer items-start gap-3 px-3.5 py-3 text-left transition-colors hover:bg-raised sm:px-4"
                  >
                    <span
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                        item.completed
                          ? 'border-cobalt bg-cobalt text-white'
                          : 'border-line-strong bg-surface'
                      }`}
                    >
                      {item.completed && <Check className="h-3 w-3" aria-hidden="true" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block text-[13px] font-semibold ${
                          item.completed ? 'text-muted line-through' : 'text-ink'
                        }`}
                      >
                        {item.label}
                      </span>
                      {item.notes && (
                        <span className="mt-0.5 block text-xs leading-relaxed text-muted">
                          {item.notes}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-muted">
                      {item.completed ? 'Done' : 'To do'}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="px-3.5 py-5 text-xs text-muted sm:px-4">
                No start checklist items yet. Accept a quote to create them.
              </p>
            )}
          </section>

          <section className="space-y-3 rounded-lg border border-line bg-surface p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[13px] font-semibold text-ink">Delivery milestones</h3>
              <span className="text-[11px] text-muted">
                {milestones.length > 0 ? `${milestonesCompleted}/${milestones.length} done` : 'No milestones'}
              </span>
            </div>

            <div className="divide-y divide-line">
              {(selectedProject.milestones || []).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleToggleMilestone(m.id)}
                  className="flex min-h-[48px] w-full cursor-pointer items-start justify-between gap-3 py-3 text-left group"
                >
                  <span className="flex items-start gap-2.5">
                    <span
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors ${
                        m.completed
                          ? 'bg-success text-white'
                          : 'border-2 border-line-strong group-hover:border-cobalt'
                      }`}
                    >
                      {m.completed && <Check className="h-3 w-3" aria-hidden="true" />}
                    </span>
                    <span>
                      <span
                        className={`block text-xs font-semibold ${
                          m.completed ? 'text-muted line-through' : 'text-ink'
                        }`}
                      >
                        {m.title}
                      </span>
                      {m.description && (
                        <span className="mt-0.5 block text-[11px] text-muted">{m.description}</span>
                      )}
                      {m.completed && m.inspectorName && (
                        <span className="mt-0.5 block text-[10px] text-success">
                          Verified by {m.inspectorName} · {m.completedAt}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-muted">
                    {m.completed ? 'Done' : 'Pending'}
                  </span>
                </button>
              ))}
              {milestones.length === 0 && (
                <p className="py-3 text-xs text-muted">No delivery milestones yet.</p>
              )}
            </div>
          </section>

          <section className="space-y-3 rounded-lg border border-line bg-surface p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-[13px] font-semibold text-ink">NZBC E2/AS1 QA checklist</h3>
                <p className="mt-0.5 text-xs text-muted">LBP supervised verification checkpoints</p>
              </div>
              {qaChecklist.length > 0 && (
                <span className="font-mono text-xs tabular-nums text-ink-2">
                  {qaChecklist.filter((c) => c.completed).length}/{qaChecklist.length}
                </span>
              )}
            </div>

            <div className="divide-y divide-line">
              {qaChecklist.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleToggleChecklistItem(item.id)}
                  aria-pressed={Boolean(item.completed)}
                  className="flex min-h-[52px] w-full cursor-pointer items-start justify-between gap-3 px-1 py-3 text-left transition-colors hover:bg-raised"
                >
                  <span className="flex items-start gap-3">
                    <span
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors ${
                        item.completed ? 'bg-success text-white' : 'border-2 border-line-strong'
                      }`}
                    >
                      {item.completed && <Check className="h-3 w-3" aria-hidden="true" />}
                    </span>
                    <span>
                      <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted">
                        {item.category}
                      </span>
                      <span className="mt-0.5 block text-xs font-semibold text-ink">
                        {item.label}
                      </span>
                      {item.notes && (
                        <span className="mt-0.5 block text-[11px] text-muted">{item.notes}</span>
                      )}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-muted">
                    {item.completed ? 'Pass' : 'Pending'}
                  </span>
                </button>
              ))}
              {qaChecklist.length === 0 && (
                <p className="py-3 text-xs text-muted">
                  Site QA checkpoints will appear here as the job moves on site.
                </p>
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: COMMERCIALS & VARIATIONS */}
      {activeTab === 'financials' && (
        <div className="space-y-3 sm:space-y-4">
          <div className="grid grid-cols-1 divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <div className="p-4">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted">
                Accepted quote
              </span>
              <span className="mt-1 block font-mono text-xl font-bold tabular-nums text-ink">
                {formatNZD(totalContract)}
              </span>
              <span className="mt-0.5 block text-[11px] text-muted">
                {acceptedQuoteNumber ? `${acceptedQuoteNumber} · inc GST` : 'Base contract'}
              </span>
            </div>
            <div className="p-4">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted">
                Approved variations
              </span>
              <span className="mt-1 block font-mono text-xl font-bold tabular-nums text-ink">
                +{formatNZD(variationsIncGst)}
              </span>
              <span className="mt-0.5 block text-[11px] text-muted">
                {approvedVariations.length} approved · {formatNZD(variationsTotal)} ex GST
              </span>
            </div>
            <div className="bg-raised/50 p-4">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-cobalt">
                Contract value
              </span>
              <span className="mt-1 block font-mono text-xl font-bold tabular-nums text-cobalt">
                {formatNZD(adjustedContract)}
              </span>
              <span className="mt-0.5 block text-[11px] text-muted">
                {pendingVariations.length} sent waiting for client
              </span>
            </div>
          </div>

          <div id="job-cost-report" className="scroll-mt-16 rounded-lg border border-line bg-surface p-3.5 sm:p-4">
            <JobCostingPanel
              project={selectedProject}
              quotes={quotes}
              onUpdateProject={onUpdateProject}
            />
          </div>

          <div className="rounded-lg border border-line bg-surface p-3.5 sm:p-4">
            <VariationsPanel
              project={selectedProject}
              linkedQuote={linkedQuote}
              onUpdateProject={onUpdateProject}
            />
          </div>
        </div>
      )}

      {/* TAB 4: FILES & TEAM */}
      {activeTab === 'plans_photos' && (
        <div className="space-y-3 sm:space-y-4">
          <div className="rounded-lg border border-line bg-surface p-3.5 sm:p-4">
            <ProjectDrivePanel project={selectedProject} onUpdateProject={onUpdateProject} />
          </div>

          <section className="space-y-4 rounded-lg border border-line bg-surface p-3.5 sm:p-4">
            <h3 className="text-[13px] font-semibold text-ink">
              Architectural drawings &amp; roof plan
            </h3>

            {activeMarkupPlan ? (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => setActiveMarkupPlan(null)}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-xs font-semibold text-cobalt"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Back to plans overview</span>
                </button>
                <PlanMarkupTool
                  project={selectedProject}
                  plan={activeMarkupPlan}
                  memberName={teamMembers[0]?.name || 'Marcus Kuhtze'}
                  onUpdateProject={onUpdateProject}
                  onClose={() => setActiveMarkupPlan(null)}
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
                {(selectedProject.architecturalPlans || []).map((plan) => (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => setActiveMarkupPlan(plan)}
                    className="cursor-pointer rounded-lg border border-line bg-raised p-3 text-left transition-colors hover:bg-sunken group"
                  >
                    <span className="flex aspect-video items-center justify-center overflow-hidden rounded-md border border-line bg-surface p-2">
                      <span className="font-mono text-xs font-semibold text-muted group-hover:text-cobalt">
                        {plan.sheetNumber} · {plan.title}
                      </span>
                    </span>
                    <span className="mt-2.5 block truncate text-xs font-bold text-ink group-hover:text-cobalt">
                      {plan.title}
                    </span>
                    <span className="mt-0.5 block font-mono text-[11px] text-muted">
                      Rev {plan.revision} · {plan.scale}
                    </span>
                  </button>
                ))}
                {(selectedProject.architecturalPlans || []).length === 0 && (
                  <p className="text-xs text-muted sm:col-span-2 md:col-span-3">
                    No architectural drawings linked yet.
                  </p>
                )}
              </div>
            )}
          </section>

          <section className="space-y-4 rounded-lg border border-line bg-surface p-3.5 sm:p-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-[13px] font-semibold text-ink">Site photos</h3>
                <p className="mt-0.5 text-xs text-muted">
                  Progress photos captured on site during framing, underlay, tray lay and seaming.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsRecordSiteProgressOpen(true)}
                className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md bg-cobalt px-3.5 text-xs font-semibold text-white transition-colors hover:bg-cobalt-hover sm:min-h-9"
              >
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add site photo</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {(selectedProject.photos || []).map((photo) => (
                <div key={photo.id} className="overflow-hidden rounded-lg border border-line bg-raised">
                  <div className="relative aspect-square overflow-hidden bg-sunken">
                    <img
                      src={photo.url}
                      alt={photo.caption}
                      className="h-full w-full object-cover"
                      onError={(e) => {
                        (e.target as HTMLElement).style.display = 'none';
                      }}
                    />
                  </div>
                  <div className="p-2.5 text-xs">
                    <p className="truncate font-medium text-ink">{photo.caption}</p>
                    <span className="mt-0.5 block font-mono text-[10px] text-muted">
                      {photo.takenAt}
                    </span>
                  </div>
                </div>
              ))}
              {(selectedProject.photos || []).length === 0 && (
                <p className="text-xs text-muted sm:col-span-2 md:col-span-4">
                  No site photos yet.
                </p>
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 5 (On-demand disclosure): 2D OFFCUT MAP */}
      {activeTab === 'roof_plan_map' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Job Overview</span>
            </button>
          </div>
          <RoofMapOffcutVisualizer
            project={selectedProject}
            projects={projects}
            initialStage={
              selectedProject?.roofPlanModel?.stage ||
              (selectedProject?.roofPlanModel?.measureLocked ? 'installing' : 'measuring')
            }
            onSelectProject={setSelectedProjectId}
            facets={
              selectedProject.roofMapFacets && selectedProject.roofMapFacets.length > 0
                ? selectedProject.roofMapFacets
                : generateInitialLongRunData(selectedProject).facets
            }
            onUpdateFacets={(updatedFacets) => {
              onUpdateProject({
                ...selectedProject,
                roofMapFacets: updatedFacets
              });
            }}
            onUpdateProject={onUpdateProject}
            embedded={true}
            profileKey="trapezoidal_5rib"
            gauge="0.55mm"
            colorName={selectedProject.colorName || 'FlaxPod'}
            isManagerView={true}
            onSaveToProject={(updatedFacets, planModel) => {
              onUpdateProject({
                ...selectedProject,
                roofMapFacets: updatedFacets,
                roofPlanModel: planModel,
                roofAreaM2: planModel?.bom?.totalRoofAreaM2 || selectedProject.roofAreaM2
              });
            }}
          />
        </div>
      )}

      {/* Log Site Update Modal */}
      {isRecordSiteProgressOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Log Site Progress Update</h3>
              <button
                type="button"
                onClick={() => setIsRecordSiteProgressOpen(false)}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleRecordSiteProgressSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Proposed Progress %
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="5"
                    value={siteProposedPercent}
                    onChange={(e) => setSiteProposedPercent(Number(e.target.value))}
                    className="flex-1 cursor-pointer accent-slate-900"
                  />
                  <span className="font-mono font-bold text-slate-900 w-12 text-right tabular-nums">
                    {siteProposedPercent}%
                  </span>
                </div>
              </div>
              <div>
                <label className="block text-slate-700 font-semibold mb-1">Daily Site Notes *</label>
                <textarea
                  rows={3}
                  required
                  placeholder="e.g. Underlay completed across main pitch. Standing seam trays rollformed and 60% fixed."
                  value={siteNotes}
                  onChange={(e) => setSiteNotes(e.target.value)}
                  className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-slate-800"
                />
              </div>
              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Site Photo URL (Optional)
                </label>
                <input
                  type="text"
                  placeholder="https://... or photo file URL"
                  value={sitePhotoUrl}
                  onChange={(e) => setSitePhotoUrl(e.target.value)}
                  className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-slate-800 font-mono text-[11px]"
                />
              </div>
              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsRecordSiteProgressOpen(false)}
                  className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Submit for Approval
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
