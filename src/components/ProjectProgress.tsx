import React, { useEffect, useState } from 'react';
import {
  Project,
  ProjectVariation,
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
import { useCompanySettings } from '../hooks/useCompanySettings';
import {
  Plus,
  ExternalLink,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
  X,
  Check,
  Camera
} from 'lucide-react';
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
  const [operationalEvents, setOperationalEvents] = useState<ProjectEventRow[]>([]);
  const [projectMembers, setProjectMembers] = useState<ProjectMemberRow[]>([]);

  const [isAddVariationOpen, setIsAddVariationOpen] = useState(false);
  const [newVarTitle, setNewVarTitle] = useState('');
  const [newVarDesc, setNewVarDesc] = useState('');
  const [newVarAmount, setNewVarAmount] = useState<number>(1500);

  const [isRecordSiteProgressOpen, setIsRecordSiteProgressOpen] = useState(false);
  const [siteNotes, setSiteNotes] = useState('');
  const [siteProposedPercent, setSiteProposedPercent] = useState<number>(
    selectedProject?.progressPercent || 30
  );
  const [sitePhotoUrl, setSitePhotoUrl] = useState('');

  useEffect(() => {
    setActiveTab('overview');
  }, [selectedProject?.id]);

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
  const canDecideVariations = authority.approveItems;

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

  const handleApproveVariation = (variationId: string) => {
    const today = new Date().toISOString().split('T')[0];
    const updatedVars = (selectedProject.variations || []).map((v) =>
      v.id === variationId ? { ...v, status: 'approved' as const, approvedAt: today } : v
    );
    onUpdateProject({ ...selectedProject, variations: updatedVars });
  };

  const handleDeclineVariation = (variationId: string) => {
    const updatedVars = (selectedProject.variations || []).map((v) =>
      v.id === variationId ? { ...v, status: 'declined' as const } : v
    );
    onUpdateProject({ ...selectedProject, variations: updatedVars });
  };

  const handleAddVariationSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newVarTitle.trim()) return;
    const newVar: ProjectVariation = {
      id: `var-${Date.now()}`,
      title: newVarTitle.trim(),
      description: newVarDesc.trim(),
      amountNZD: Number(newVarAmount) || 0,
      status: 'pending_client',
      requestedAt: new Date().toISOString().split('T')[0]
    };
    onUpdateProject({
      ...selectedProject,
      variations: [...(selectedProject.variations || []), newVar]
    });
    setIsAddVariationOpen(false);
    setNewVarTitle('');
    setNewVarDesc('');
    setNewVarAmount(1500);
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

  const totalContract = selectedProject.contractValueNZD || 0;
  const approvedVariations = (selectedProject.variations || []).filter(
    (v) => v.status === 'approved'
  );
  const pendingVariations = (selectedProject.variations || []).filter(
    (v) => v.status === 'pending_client'
  );
  const variationsTotal = approvedVariations.reduce((sum, v) => sum + v.amountNZD, 0);
  const adjustedContract = totalContract + variationsTotal;

  const pendingSiteSubmissions = (selectedProject.siteUpdateSubmissions || []).filter(
    (s) => s.approvalStatus === 'pending'
  );

  // Linked quote lookup (strictly scoped to selectedProject — never steals another job's quote)
  const linkedQuote = resolveProjectScopedQuote(quotes, selectedProject);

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

  return (
    <div className="space-y-8">
      {/* 1. SPACIOUS JOB HEADER & PROMINENT PROJECT STATUS */}
      <div className="bg-white rounded-xl border border-slate-200/90 shadow-xs p-6 sm:p-7 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {onBackToJobs ? (
            <button
              type="button"
              onClick={onBackToJobs}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>All Jobs</span>
            </button>
          ) : (
            <span className="text-xs font-medium text-slate-400">Job Workspace</span>
          )}

          <select
            aria-label="Switch active job"
            value={selectedProject.id}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="text-xs font-medium bg-slate-50 border border-slate-200 text-slate-700 rounded-lg px-3 py-1.5 focus:outline-none cursor-pointer max-w-xs"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.projectNumber} · {p.title}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5">
          <div className="min-w-0 space-y-1.5">
            <div className="text-xs sm:text-sm text-slate-500 font-medium truncate">
              <span className="font-mono text-slate-700">{selectedProject.projectNumber}</span>
              {' · '}
              <span>{selectedProject.clientName}</span>
              {' · '}
              <span>{selectedProject.siteAddress}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
              {selectedProject.title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsRecordSiteProgressOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Camera className="w-3.5 h-3.5 text-slate-500" />
              <span>Log Update</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenClientPortal(selectedProject.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5 text-slate-500" />
              <span>Client Portal</span>
            </button>
          </div>
        </div>

        {/* Prominent Project Status & Lifecycle Track */}
        <div className="pt-5 border-t border-slate-100 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="text-xs font-medium text-slate-500 block">Project Status</span>
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <span className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
                  {currentStageDef.label}
                </span>
                <span className="text-xs text-slate-500 font-mono tabular-nums">
                  Stage {stageStepNumber} of {STAGES_LIST.length}
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="text-xs font-medium text-slate-600 font-mono tabular-nums">
                  {selectedProject.progressPercent}% complete
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <select
                aria-label="Job stage"
                value={currentStage}
                disabled={!canMoveStage}
                onChange={(e) => handleChangeStage(e.target.value as JobWorkflowStage)}
                className={`text-xs font-semibold rounded-lg px-3 py-2 border border-slate-200 focus:outline-none ${
                  canMoveStage
                    ? 'bg-slate-50 text-slate-800 cursor-pointer'
                    : 'bg-slate-100 text-slate-400 cursor-not-allowed'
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
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>Advance to {nextStageDef.label}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div
            aria-label="Lifecycle progress"
            className="grid grid-cols-7 gap-2 pt-1"
          >
            {STAGES_LIST.map((stage, idx) => {
              const isCompleted = idx < currentStageIndex;
              const isCurrent = idx === currentStageIndex;
              return (
                <div key={stage.key} className="space-y-1.5 min-w-0">
                  <div
                    className={`h-1.5 rounded-full transition-colors ${
                      isCompleted
                        ? 'bg-slate-900'
                        : isCurrent
                        ? 'bg-sky-600'
                        : 'bg-slate-200'
                    }`}
                  />
                  <span
                    className={`hidden sm:block text-[11px] truncate ${
                      isCurrent
                        ? 'font-semibold text-slate-900'
                        : isCompleted
                        ? 'font-medium text-slate-600'
                        : 'text-slate-400'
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
          <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>{stageNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setStageNotice(null)}
              className="text-amber-700 hover:text-amber-950 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* 2. PROGRESSIVE DISCLOSURE TABS */}
      <div className="flex items-center gap-2 border-b border-slate-200 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          className={`px-4 py-3 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'overview'
              ? 'border-slate-900 text-slate-900'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          Overview
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('checklist')}
          className={`px-4 py-3 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'checklist'
              ? 'border-slate-900 text-slate-900'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          QA &amp; Schedule
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('financials')}
          className={`px-4 py-3 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'financials'
              ? 'border-slate-900 text-slate-900'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          Commercials &amp; Variations
          {pendingVariations.length > 0 ? ` (${pendingVariations.length})` : ''}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('plans_photos')}
          className={`px-4 py-3 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'plans_photos'
              ? 'border-slate-900 text-slate-900'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          Files &amp; Team
        </button>
      </div>

      {/* TAB 1: COMMAND SURFACE & LOW-DENSITY JOB HOME */}
      {activeTab === 'overview' && (
        <div className="space-y-8">
          {/* Command Surface: Focal Next Action + Key Metrics Strip */}
          <section aria-label="Job command surface" className="space-y-4">
            <div className="bg-slate-900 text-white rounded-xl shadow-sm p-6 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="space-y-1.5 max-w-2xl">
                <span className="text-xs font-semibold tracking-wide text-sky-300 block">
                  Next Action · {currentStageDef.label}
                </span>
                <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white text-balance">
                  {nextAction.title}
                </h2>
                <p className="text-sm text-slate-300 leading-relaxed">{nextAction.detail}</p>
              </div>
              <button
                type="button"
                onClick={nextAction.onClick}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-xs"
              >
                <span>{nextAction.ctaLabel}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="bg-white rounded-xl border border-slate-200/90 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
              <div className="p-5 sm:p-6 space-y-1">
                <span className="text-xs font-medium text-slate-500 block">
                  {linkedQuote ? `${linkedQuote.quoteNumber} (Incl. GST)` : 'Contract Value'}
                </span>
                <span className="text-xl sm:text-2xl font-bold font-mono text-slate-900 tabular-nums block">
                  {formatNZD(linkedQuote ? linkedQuote.totalNZD : adjustedContract)}
                </span>
                <span className="text-xs text-slate-500 block capitalize">
                  {linkedQuote
                    ? `${linkedQuote.status}${
                        variationsTotal > 0 ? ` · +${formatNZD(variationsTotal)} variations` : ''
                      }`
                    : variationsTotal > 0
                    ? `+${formatNZD(variationsTotal)} approved variations`
                    : 'Base contract'}
                </span>
              </div>

              <div className="p-5 sm:p-6 space-y-1">
                <span className="text-xs font-medium text-slate-500 block">
                  Roof Area &amp; Pitch
                </span>
                <span className="text-xl sm:text-2xl font-bold font-mono text-slate-900 tabular-nums block">
                  {selectedProject.roofAreaM2} m² · {selectedProject.roofPitchDegrees || 4}°
                </span>
                <span className="text-xs text-slate-500 block truncate">
                  {roofModel?.bom?.totalSheetsCount
                    ? `${roofModel.bom.totalSheetsCount} sheets · ${roofModelStatus}`
                    : `${selectedProject.profile} · ${roofModelStatus}`}
                </span>
              </div>

              <div className="p-5 sm:p-6 space-y-1">
                <span className="text-xs font-medium text-slate-500 block">Delivery &amp; QA</span>
                <span className="text-xl sm:text-2xl font-bold font-mono text-slate-900 tabular-nums block">
                  {milestones.length > 0
                    ? `${milestonesCompleted}/${milestones.length} milestones`
                    : `${selectedProject.progressPercent}%`}
                </span>
                <span className="text-xs text-slate-500 block tabular-nums">
                  {checklistItems.length > 0
                    ? `${checklistCompleted}/${checklistItems.length} QA items passed`
                    : `${selectedProject.progressPercent}% overall progress`}
                </span>
              </div>

              <div className="p-5 sm:p-6 space-y-1">
                <span className="text-xs font-medium text-slate-500 block">
                  Target Completion
                </span>
                <span className="text-xl sm:text-2xl font-bold font-mono text-slate-900 tabular-nums block">
                  {formatDate(targetCompletionDate)}
                </span>
                <span className="text-xs text-slate-500 block tabular-nums">
                  {pendingVariations.length > 0
                    ? `${pendingVariations.length} pending variation${
                        pendingVariations.length > 1 ? 's' : ''
                      }`
                    : `${(selectedProject.architecturalPlans || []).length} drawings · ${
                        (selectedProject.photos || []).length
                      } photos`}
                </span>
              </div>
            </div>
          </section>

          {/* Supporting Workspace: Calm 2-Column Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left: Primary Job Workspaces */}
            <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200/90 shadow-xs divide-y divide-slate-100">
              {/* Row 1: ExactRoofing Studio & Takeoff */}
              <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      ExactRoofing Studio &amp; Takeoff
                    </h3>
                    <span className="text-xs text-slate-500">· {roofModelStatus}</span>
                  </div>
                  <p className="text-xs text-slate-500">
                    {selectedProject.profile} · {selectedProject.material} ·{' '}
                    {selectedProject.colorName}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  {onOpenExactRoofing && (
                    <button
                      type="button"
                      onClick={() => onOpenExactRoofing(selectedProject.id, { openAerial: true })}
                      className="text-xs font-medium text-sky-700 hover:text-sky-900 cursor-pointer whitespace-nowrap"
                    >
                      Measure from aerial
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTab('roof_plan_map')}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                  >
                    2D offcut map
                  </button>
                  {onOpenExactRoofing && (
                    <button
                      type="button"
                      onClick={() => onOpenExactRoofing(selectedProject.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span>Open Studio</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Row 2: Quote & Commercials */}
              <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Commercial Quote &amp; Variations
                    </h3>
                    <span className="text-xs text-slate-500 capitalize">
                      · {linkedQuote ? linkedQuote.status : 'No quote linked'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 font-mono tabular-nums">
                    {linkedQuote ? `${linkedQuote.quoteNumber} · ` : ''}
                    {selectedProject.variations?.length || 0} variation
                    {(selectedProject.variations?.length || 0) === 1 ? '' : 's'}
                    {variationsTotal > 0 ? ` (+${formatNZD(variationsTotal)} approved)` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveTab('financials')}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                  >
                    View variations
                  </button>
                  {onOpenQuoteSummary && (
                    <button
                      type="button"
                      onClick={() => onOpenQuoteSummary(linkedQuote?.id, selectedProject.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <span>{linkedQuote ? 'Review Quote' : 'Open Quotes'}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Purchase orders for this job */}
              <div className="p-4 sm:p-6 border-t border-slate-100 bg-slate-50/70">
                <PurchaseOrdersPanel
                  project={selectedProject}
                  companySettings={companySettings}
                  activeMemberName={profile?.full_name || teamMembers[0]?.name || 'Archtech team'}
                  onUpdateProject={onUpdateProject}
                />
              </div>

              {/* Row 3: Google Drive & Drawings */}
              <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Google Drive &amp; Drawings
                  </h3>
                  <p className="text-xs text-slate-500">
                    {safeDriveUrl
                      ? 'Job Drive folder linked for consent PDFs, site photos, and order packs.'
                      : 'No Google Drive folder linked yet.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  {safeDriveUrl && (
                    <a
                      href={safeDriveUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-900 whitespace-nowrap"
                    >
                      <span>Open Drive</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTab('plans_photos')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>Manage Files</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Right: Team & Recent Activity */}
            <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200/90 shadow-xs p-6 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold text-slate-900 text-sm">Team &amp; Recent Activity</h3>
                <span className="text-xs text-slate-400 tabular-nums">
                  {projectMembers.length > 0
                    ? `${projectMembers.length} members`
                    : 'Core stakeholders'}
                </span>
              </div>

              <div className="text-xs text-slate-600 pt-3 border-t border-slate-100 leading-relaxed space-y-1.5">
                <div>
                  <span>Client: {selectedProject.clientName}</span>
                  {selectedProject.architect && (
                    <span> · Architect: {selectedProject.architect}</span>
                  )}
                  {selectedProject.headContractor && (
                    <span> · Builder: {selectedProject.headContractor}</span>
                  )}
                </div>
                {projectMembers.length > 0 && (
                  <div className="text-slate-500">
                    Assigned:{' '}
                    {projectMembers
                      .map((m) => m.profile?.full_name || m.profile?.email || 'Member')
                      .join(' · ')}
                  </div>
                )}
              </div>

              <div className="divide-y divide-slate-100 text-xs">
                {operationalEvents.length > 0 ? (
                  operationalEvents.slice(0, 5).map((ev) => (
                    <div key={ev.id} className="py-3 flex items-center justify-between gap-3">
                      <span className="font-medium text-slate-800 truncate">{ev.title}</span>
                      <span className="text-[11px] text-slate-400 font-mono shrink-0 tabular-nums">
                        {ev.created_at.slice(0, 10)}
                      </span>
                    </div>
                  ))
                ) : (selectedProject.activityFeed || []).length > 0 ? (
                  (selectedProject.activityFeed || []).slice(0, 5).map((act) => (
                    <div key={act.id} className="py-3 flex items-center justify-between gap-3">
                      <span className="font-medium text-slate-800 truncate">{act.title}</span>
                      <span className="text-[11px] text-slate-400 font-mono shrink-0 tabular-nums">
                        {act.timestamp}
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-slate-400 py-4">No recent activity logged.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: QA & SCHEDULE (Milestones + Checklist) */}
      {activeTab === 'checklist' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900 text-sm">Delivery Milestones</h3>
              <span className="text-xs text-slate-400">Click to toggle</span>
            </div>

            <div className="divide-y divide-slate-100">
              {(selectedProject.milestones || []).map((m) => (
                <div
                  key={m.id}
                  onClick={() => handleToggleMilestone(m.id)}
                  className="py-3 flex items-start justify-between gap-3 cursor-pointer group"
                >
                  <div className="flex items-start gap-2.5">
                    <div
                      className={`mt-0.5 w-4 h-4 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                        m.completed
                          ? 'bg-emerald-600 text-white'
                          : 'border-2 border-slate-300 group-hover:border-slate-500'
                      }`}
                    >
                      {m.completed && <Check className="w-3 h-3" />}
                    </div>
                    <div>
                      <div
                        className={`text-xs font-semibold ${
                          m.completed ? 'line-through text-slate-400' : 'text-slate-800'
                        }`}
                      >
                        {m.title}
                      </div>
                      {m.description && (
                        <p className="text-[11px] text-slate-500 mt-0.5">{m.description}</p>
                      )}
                      {m.completed && m.inspectorName && (
                        <span className="text-[10px] text-emerald-700 block mt-0.5">
                          Verified by {m.inspectorName} · {m.completedAt}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="text-[11px] font-mono text-slate-500 shrink-0">
                    {m.completed ? 'Done' : 'Pending'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">NZBC E2/AS1 QA Checklist</h3>
                <p className="text-xs text-slate-500">
                  LBP supervised verification checkpoints
                </p>
              </div>
              {selectedProject.customChecklist && (
                <span className="text-xs font-mono text-slate-600 tabular-nums">
                  {selectedProject.customChecklist.filter((c) => c.completed).length}/
                  {selectedProject.customChecklist.length}
                </span>
              )}
            </div>

            <div className="divide-y divide-slate-100">
              {(selectedProject.customChecklist || []).map((item) => (
                <div
                  key={item.id}
                  onClick={() => handleToggleChecklistItem(item.id)}
                  className="py-3 flex items-start justify-between gap-4 cursor-pointer hover:bg-slate-50/60 transition-colors px-2 rounded-lg"
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`mt-0.5 w-4 h-4 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                        item.completed ? 'bg-emerald-600 text-white' : 'border-2 border-slate-300'
                      }`}
                    >
                      {item.completed && <Check className="w-3 h-3" />}
                    </div>
                    <div>
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                        {item.category}
                      </span>
                      <span className="text-xs font-semibold text-slate-900 block mt-0.5">
                        {item.label}
                      </span>
                      {item.notes && (
                        <p className="text-[11px] text-slate-500 mt-0.5">{item.notes}</p>
                      )}
                    </div>
                  </div>
                  <span className="text-[11px] font-mono text-slate-500 shrink-0">
                    {item.completed ? 'Pass' : 'Pending'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: COMMERCIALS & VARIATIONS */}
      {activeTab === 'financials' && (
        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
            <div className="p-4">
              <span className="text-xs font-medium text-slate-500 block">Original Contract</span>
              <span className="text-xl font-bold text-slate-900 font-mono mt-1 block tabular-nums">
                {formatNZD(totalContract)}
              </span>
            </div>
            <div className="p-4">
              <span className="text-xs font-medium text-slate-500 block">Approved Variations</span>
              <span className="text-xl font-bold text-emerald-700 font-mono mt-1 block tabular-nums">
                +{formatNZD(variationsTotal)}
              </span>
              <span className="text-[11px] text-slate-400">{approvedVariations.length} approved</span>
            </div>
            <div className="p-4">
              <span className="text-xs font-medium text-slate-500 block">Adjusted Total</span>
              <span className="text-xl font-bold text-slate-900 font-mono mt-1 block tabular-nums">
                {formatNZD(adjustedContract)}
              </span>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Project Variations</h3>
                <p className="text-xs text-slate-500">
                  Site additions, detailing changes, and approved client upgrades.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddVariationOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Variation</span>
              </button>
            </div>

            <div className="divide-y divide-slate-100">
              {(selectedProject.variations || []).map((v) => (
                <div
                  key={v.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900">{v.title}</span>
                      <span className="text-[11px] font-mono text-slate-500 capitalize">
                        · {v.status.replace('_', ' ')}
                      </span>
                    </div>
                    {v.description && (
                      <p className="text-slate-500 text-[11px] mt-0.5">{v.description}</p>
                    )}
                    <span className="text-[10px] text-slate-400 font-mono mt-0.5 block">
                      Requested: {v.requestedAt}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono font-bold text-slate-900 tabular-nums">
                      {formatNZD(v.amountNZD)}
                    </span>

                    {v.status === 'pending_client' && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={!canDecideVariations}
                          onClick={() => handleApproveVariation(v.id)}
                          title={
                            canDecideVariations
                              ? 'Approve variation'
                              : `Role "${ROLE_LABELS[activeRole]}" cannot approve items`
                          }
                          className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                            canDecideVariations
                              ? 'text-white bg-emerald-600 hover:bg-emerald-700 cursor-pointer'
                              : 'text-slate-400 bg-slate-100 cursor-not-allowed'
                          }`}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={!canDecideVariations}
                          onClick={() => handleDeclineVariation(v.id)}
                          title={
                            canDecideVariations
                              ? 'Decline variation'
                              : `Role "${ROLE_LABELS[activeRole]}" cannot decline items`
                          }
                          className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                            canDecideVariations
                              ? 'text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 cursor-pointer'
                              : 'text-slate-400 bg-slate-100 cursor-not-allowed'
                          }`}
                        >
                          Decline
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {(!selectedProject.variations || selectedProject.variations.length === 0) && (
                <p className="text-slate-400 py-4 text-center">
                  No variations requested on this job.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: FILES & TEAM */}
      {activeTab === 'plans_photos' && (
        <div className="space-y-6">
          <ProjectDrivePanel project={selectedProject} onUpdateProject={onUpdateProject} />

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <h3 className="font-bold text-slate-900 text-sm">
              Architectural Drawings &amp; Roof Plan
            </h3>

            {activeMarkupPlan ? (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => setActiveMarkupPlan(null)}
                  className="text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  ← Back to plans overview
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
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                {(selectedProject.architecturalPlans || []).map((plan) => (
                  <div
                    key={plan.id}
                    onClick={() => setActiveMarkupPlan(plan)}
                    className="p-3 bg-slate-50 hover:bg-slate-100/70 rounded-xl border border-slate-200 cursor-pointer group transition-all"
                  >
                    <div className="aspect-video bg-white rounded-lg border border-slate-200 overflow-hidden flex items-center justify-center p-2">
                      <span className="font-mono text-xs font-semibold text-slate-500 group-hover:text-sky-700">
                        {plan.sheetNumber} · {plan.title}
                      </span>
                    </div>
                    <div className="mt-2.5">
                      <span className="font-bold text-xs text-slate-900 block group-hover:text-sky-700 truncate">
                        {plan.title}
                      </span>
                      <span className="text-[11px] text-slate-400 block font-mono">
                        Rev {plan.revision} · {plan.scale}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Site Photos</h3>
                <p className="text-xs text-slate-500">
                  Progress photos captured on site during framing, underlay, tray lay, and seaming.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsRecordSiteProgressOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Add Site Photo</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {(selectedProject.photos || []).map((photo) => (
                <div
                  key={photo.id}
                  className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50"
                >
                  <div className="aspect-square bg-slate-200 relative overflow-hidden">
                    <img
                      src={photo.url}
                      alt={photo.caption}
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        (e.target as HTMLElement).style.display = 'none';
                      }}
                    />
                  </div>
                  <div className="p-2.5 text-xs">
                    <p className="text-slate-800 font-medium truncate">{photo.caption}</p>
                    <span className="text-[10px] text-slate-400 font-mono block mt-0.5">
                      {photo.takenAt}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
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

      {/* Add Variation Modal */}
      {isAddVariationOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Add Project Variation</h3>
              <button
                type="button"
                onClick={() => setIsAddVariationOpen(false)}
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddVariationSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-700 font-semibold mb-1">Variation Title *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Parapet Flashing Extension (Additional 18 lm)"
                  value={newVarTitle}
                  onChange={(e) => setNewVarTitle(e.target.value)}
                  className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-slate-800"
                />
              </div>
              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Description / Scope Notes
                </label>
                <textarea
                  rows={2}
                  placeholder="Specify profile, material, and reason for variation..."
                  value={newVarDesc}
                  onChange={(e) => setNewVarDesc(e.target.value)}
                  className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-slate-800"
                />
              </div>
              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Variation Amount (NZD)
                </label>
                <input
                  type="number"
                  step="50"
                  value={newVarAmount}
                  onChange={(e) => setNewVarAmount(Number(e.target.value))}
                  className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none font-mono tabular-nums"
                />
              </div>
              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAddVariationOpen(false)}
                  className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Submit Variation
                </button>
              </div>
            </form>
          </div>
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
