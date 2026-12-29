import React, { useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ClipboardList,
  Layers,
  Send,
  Smartphone,
  Truck,
  X
} from 'lucide-react';
import {
  Lead,
  MasterPricingCatalogue,
  Project,
  ProjectProgressNote,
  Quote,
  SiteVisitInspection,
  TeamMember,
  CoilMaterial,
  RoofingProfile,
  FlashingProfile
} from '../types/crm';
import {
  EnvelopeRevisionKind,
  EnvelopeSnapshot,
  ExactRoofModelSnapshot,
  LayoutResult,
  RoofBomSummary,
  RoofFlashingAssignment,
  RoofPlane
} from '../types/exactRoofing';
import {
  computeJobSummaryStats,
  JOB_STAGES,
  JobStageId
} from '../utils/jobStages';
import { JobBar } from './JobBar';
import { UI_FOCUS_RING } from '../ui/tokens';
import { AssignJobSheet } from './AssignJobSheet';
import { useAuth } from '../contexts/AuthContext';
import { useCrews } from '../hooks/useCrews';
import { fetchTeamDirectory } from '../lib/teamsRepository';
import type { DirectoryPerson } from '../lib/teamTypes';
import { resolveProjectAssignment } from '../lib/jobAssignments';
import { resolveAuthority } from '../lib/teamAuthority';
import { SiteContextStage } from './SiteContextStage';
import { ExactRoofingHub } from './exactroofing/ExactRoofingHub';
import { FlashingsStreamShell, FlashingStreamMode } from './flashing/FlashingsStreamShell';
import { TakeoffOrderStage } from './TakeoffOrderStage';
import { QuoteBuilder } from './QuoteBuilder';
import { ProjectProgress } from './ProjectProgress';
import { OnsiteJobHub } from './OnsiteJobHub';
import { buildEnvelopeSnapshot } from '../utils/envelopeSnapshot';
import { buildRoofBillOfMaterials } from '../utils/exactRoofingBomBridge';
import { getAssignableRoofLinesMultiLevel } from '../utils/exactRoofingEngine';
import { buildJobSignal } from '../ops/signals';
import { deriveJobFlow } from '../utils/jobFlow';
import { useCompanySettings } from '../hooks/useCompanySettings';
import {
  addBusinessDaysIso,
  getEnabledDeliveryMethods,
  resolveDeliveryMethodById
} from '../lib/companySettings';
import { getPressableProps, toolSwitchVariants } from '../ui/motion';
import {
  Button,
  Checkbox,
  Field,
  Input,
  Modal,
  ModalFooter,
  SegmentedControl,
  Select,
  Textarea
} from '../ui/primitives';

interface Props {
  project: Project;
  projects: Project[];
  quotes: Quote[];
  leads: Lead[];
  catalogue: MasterPricingCatalogue;
  teamMembers: TeamMember[];
  inspections: SiteVisitInspection[];
  activeStage: JobStageId;
  activeMemberName: string;
  selectedQuoteId?: string;
  initialIntakeMode?: 'aerial' | 'plan_triage' | null;
  initialFlashingMode?: FlashingStreamMode | null;
  recentProjectIds?: string[];
  jobPickerOpenSignal?: number;
  isShellActive?: boolean;
  onClearInitialIntakeMode?: () => void;
  onClearInitialFlashingMode?: () => void;
  onSelectStage: (stage: JobStageId) => void;
  onSelectJob: (projectId: string) => void;
  onBackToOperation?: () => void;
  onQuickNewJob: () => void;
  onOpenAccount: () => void;
  onUpdateProject: (updated: Project) => void;
  onUpdateQuote: (updated: Quote) => void;
  onAddQuote: (newQuote: Quote) => Promise<Quote> | Quote;
  onAddInspection: (inspection: SiteVisitInspection) => void;
  onSaveFlashingToLibrary: (
    profile: FlashingProfile
  ) => 'saved' | 'duplicate' | 'storage-error';
  onPushBomToQuote: (opts: {
    targetQuoteId: string | 'new';
    profile: RoofingProfile;
    material: CoilMaterial;
    colorName: string;
    markupPercent: number;
    includeHardware: boolean;
    includeUnderlay: boolean;
    includeLabourEstimate: boolean;
    replaceExistingSections: boolean;
    revisionKind: EnvelopeRevisionKind;
    envelope: EnvelopeSnapshot;
    stillCaptureFailed?: boolean;
    bom: RoofBomSummary;
    snapshot: ExactRoofModelSnapshot;
    project?: Project;
  }) => void;
  onSaveRoofToProject: (
    planes: RoofPlane[],
    layout?: LayoutResult,
    flashingAssignments?: RoofFlashingAssignment[],
    snapshot?: ExactRoofModelSnapshot
  ) => void;
  onOpenCommandPalette: () => void;
  onOpenClientPortal: (projectId: string, quoteId?: string) => void;
  onOpenAllJobs: () => void;
  onOpenCatalogue: () => void;
  onOpenApprovals: () => void;
  onOpenLogTime: () => void;
  onOpenOneDrive: () => void;
  onOpenSiteApprovals: () => void;
  onSwitchPersona: () => void;
  onFlashingDesignerFocusChange?: (active: boolean) => void;
}

export const JobShell: React.FC<Props> = ({
  project,
  projects,
  quotes,
  leads,
  catalogue,
  teamMembers,
  inspections,
  activeStage,
  activeMemberName,
  selectedQuoteId,
  initialIntakeMode,
  initialFlashingMode,
  recentProjectIds = [],
  jobPickerOpenSignal = 0,
  isShellActive = true,
  onClearInitialIntakeMode,
  onClearInitialFlashingMode,
  onSelectStage,
  onSelectJob,
  onBackToOperation,
  onQuickNewJob,
  onOpenAccount,
  onUpdateProject,
  onUpdateQuote,
  onAddQuote,
  onAddInspection,
  onSaveFlashingToLibrary,
  onPushBomToQuote,
  onSaveRoofToProject,
  onOpenCommandPalette,
  onOpenClientPortal,
  onOpenAllJobs,
  onOpenCatalogue,
  onOpenApprovals,
  onOpenLogTime,
  onOpenOneDrive,
  onOpenSiteApprovals,
  onSwitchPersona,
  onFlashingDesignerFocusChange
}) => {
  const reduced = useReducedMotion();
  const { supabaseUser, isLocalFallbackMode, activeRole, authorityOverrides } = useAuth();
  const hasSupabaseSession = Boolean(supabaseUser && !isLocalFallbackMode);
  const { crews, reload: reloadCrews } = useCrews();
  const [directory, setDirectory] = useState<DirectoryPerson[]>([]);
  const [assignOpen, setAssignOpen] = useState(false);
  const [stagesSheetOpen, setStagesSheetOpen] = useState(false);
  const canAssignJob = resolveAuthority(activeRole, authorityOverrides).manageTeam;
  const [measureIntakeOverride, setMeasureIntakeOverride] = useState<
    'aerial' | 'plan_triage' | null
  >(null);
  const [flashingMode, setFlashingMode] = useState<FlashingStreamMode>(() => {
    if (initialFlashingMode) return initialFlashingMode;
    const model = (project.roofPlanModel || {}) as Record<string, any>;
    const hasAssignments = Array.isArray(model.flashingAssignments) && model.flashingAssignments.length > 0;
    const hasConflicts = Array.isArray(model.flashingConflicts) && model.flashingConflicts.length > 0;
    return hasAssignments || hasConflicts ? 'assign' : 'designer';
  });
  const [selectedFlashingId, setSelectedFlashingId] = useState<string | null>(() => {
    const firstCustom = project.flashingProfiles?.[0]?.id;
    if (firstCustom) return firstCustom;
    const model = (project.roofPlanModel || {}) as Record<string, any>;
    const firstAssigned = Array.isArray(model.flashingAssignments)
      ? model.flashingAssignments[0]?.profileId
      : undefined;
    return firstAssigned || null;
  });
  const [selectedFlashingLineId, setSelectedFlashingLineId] = useState<string | null>(null);
  const designerFocus = activeStage === 'flashings' && flashingMode === 'designer' && isShellActive;
  const [installMode, setInstallMode] = useState<'progress' | 'field'>('progress');
  const [todayPlanText, setTodayPlanText] = useState('');
  const [sharePlanWithClient, setSharePlanWithClient] = useState(true);
  const [planSavedToast, setPlanSavedToast] = useState(false);

  useEffect(() => {
    if (!initialFlashingMode) return;
    setFlashingMode(initialFlashingMode);
    onClearInitialFlashingMode?.();
  }, [initialFlashingMode, onClearInitialFlashingMode]);

  useEffect(() => {
    onFlashingDesignerFocusChange?.(designerFocus);
    return () => onFlashingDesignerFocusChange?.(false);
  }, [designerFocus, onFlashingDesignerFocusChange]);

  useEffect(() => {
    if (!stagesSheetOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setStagesSheetOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stagesSheetOpen]);

  useEffect(() => {
    setSelectedFlashingLineId(null);
    const firstCustom = project.flashingProfiles?.[0]?.id;
    const model = (project.roofPlanModel || {}) as Record<string, any>;
    const firstAssigned = Array.isArray(model.flashingAssignments)
      ? model.flashingAssignments[0]?.profileId
      : undefined;
    setSelectedFlashingId(firstCustom || firstAssigned || null);
  }, [project.id]);

  const companySettings = useCompanySettings();
  const enabledDeliveryMethods = useMemo(
    () => getEnabledDeliveryMethods(companySettings),
    [companySettings]
  );

  const [isLogisticsOpen, setIsLogisticsOpen] = useState(false);
  const [draftDeliveryMethodId, setDraftDeliveryMethodId] = useState('');
  const [draftRollFormDueDate, setDraftRollFormDueDate] = useState('');
  const [draftDeliveryDate, setDraftDeliveryDate] = useState('');
  const [draftInstallStartDate, setDraftInstallStartDate] = useState('');
  const [draftSiteAccessNote, setDraftSiteAccessNote] = useState('');

  const openLogisticsSheet = () => {
    const resolvedMethod = project.deliveryMethodId
      ? resolveDeliveryMethodById(companySettings, project.deliveryMethodId)
      : undefined;
    setDraftDeliveryMethodId(resolvedMethod?.id || project.deliveryMethodId || '');
    setDraftRollFormDueDate(project.rollFormDueDate || '');
    setDraftDeliveryDate(project.deliveryDate || '');
    setDraftInstallStartDate(project.installStartDate || '');
    setDraftSiteAccessNote(project.siteAccessNote || '');
    setIsLogisticsOpen(true);
  };

  const handleSaveLogistics = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateProject({
      ...project,
      deliveryMethodId: draftDeliveryMethodId || undefined,
      rollFormDueDate: draftRollFormDueDate || undefined,
      deliveryDate: draftDeliveryDate || undefined,
      installStartDate: draftInstallStartDate || undefined,
      siteAccessNote: draftSiteAccessNote.trim() || undefined
    });
    setIsLogisticsOpen(false);
  };

  const stats = useMemo(
    () => computeJobSummaryStats(project, quotes),
    [project, quotes]
  );

  const jobSignal = useMemo(
    () => buildJobSignal(project, { quotes, companySettings }),
    [project, quotes, companySettings]
  );

  const jobFlow = useMemo(
    () => deriveJobFlow(project, quotes),
    [project, quotes]
  );

  const pendingApprovalsCount = useMemo(
    () =>
      projects.reduce(
        (sum, p) =>
          sum + (p.siteUpdateSubmissions || []).filter((s) => s.approvalStatus === 'pending').length,
        0
      ),
    [projects]
  );

  const effectiveIntake = initialIntakeMode ?? measureIntakeOverride;

  const handlePublishTodaysPlan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!todayPlanText.trim()) return;
    const entry: ProjectProgressNote = {
      id: `note-${Date.now()}`,
      date: new Date().toISOString().split('T')[0],
      author: activeMemberName,
      title: project.jobStage === 'completed' ? 'Handover Note' : "Today's plan",
      note: todayPlanText.trim(),
      isPublicToClient: sharePlanWithClient
    };
    onUpdateProject({
      ...project,
      publicProgressNotes: [entry, ...(project.publicProgressNotes || [])]
    });
    setTodayPlanText('');
    setPlanSavedToast(true);
    setTimeout(() => setPlanSavedToast(false), 3000);
  };

  const handleQuickPushBomToQuote = () => {
    const model = (project.roofPlanModel || {}) as Record<string, any>;
    const planes: RoofPlane[] = Array.isArray(model.planes) ? model.planes : [];
    if (planes.length === 0) {
      onSelectStage('quote_proposal');
      return;
    }
    const levels = Array.isArray(model.levels) ? model.levels : [];
    const layout = model.layout || null;
    const assignments = Array.isArray(model.flashingAssignments)
      ? model.flashingAssignments
      : [];
    const assets = Array.isArray(model.assets) ? model.assets : [];
    const assignableLines =
      levels.length > 0
        ? getAssignableRoofLinesMultiLevel(levels, planes, assets)
        : [];
    const bom = buildRoofBillOfMaterials({
      planes,
      levels,
      layout,
      assignments,
      assignableLines,
      assets
    });
    const orderPack = model.orderPack;
    if (!orderPack) {
      onSelectStage('quote_proposal');
      return;
    }
    const snapshotModel: ExactRoofModelSnapshot = {
      ...(model as ExactRoofModelSnapshot),
      planes,
      levels,
      layout,
      flashingAssignments: assignments,
      bom
    };
    const envelope = buildEnvelopeSnapshot({
      kind: 'measured',
      revision: (model.envelopeSnapshot?.revision || 0) + 1,
      model: snapshotModel,
      bom,
      orderPack,
      areaSanity: { ok: true }
    });
    onPushBomToQuote({
      targetQuoteId: stats.activeQuote?.id || 'new',
      profile: project.profile,
      material: project.material,
      colorName: project.colorName,
      markupPercent: stats.activeQuote?.markupPercent ?? 25,
      includeHardware: true,
      includeUnderlay: true,
      includeLabourEstimate: true,
      replaceExistingSections: true,
      revisionKind: 'measured',
      envelope,
      bom,
      snapshot: {
        ...snapshotModel,
        envelopeSnapshot: envelope
      },
      project
    });
    onSelectStage('quote_proposal');
  };

  useEffect(() => {
    let cancelled = false;
    fetchTeamDirectory({ hasSupabaseSession, localTeamMembers: teamMembers }).then((list) => {
      if (!cancelled) setDirectory(list);
    });
    return () => {
      cancelled = true;
    };
  }, [hasSupabaseSession, teamMembers]);

  const currentAssignment = useMemo(
    () => resolveProjectAssignment(project, directory, crews),
    [project, directory, crews]
  );

  const isMeasureCanvasActive = isShellActive && activeStage === 'measure_model';
  const handleNextAction = () => {
    if (
      jobSignal.nextAction.code === "set_delivery" ||
      jobSignal.nextAction.code === "schedule_install"
    ) {
      openLogisticsSheet();
      return;
    }
    if (jobSignal.nextAction.intakeMode) {
      setMeasureIntakeOverride(jobSignal.nextAction.intakeMode);
    } else {
      setMeasureIntakeOverride(null);
    }
    if (jobSignal.nextAction.flashingModeHint) {
      setFlashingMode(jobSignal.nextAction.flashingModeHint);
    }
    onSelectStage(jobSignal.nextAction.targetTool);
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 h-full bg-paper overflow-hidden">
      {designerFocus ? (
        <header
          data-testid="flashing-designer-bar"
          className="shrink-0 border-b border-line bg-surface max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11"
        >
          <div className="flex h-12 min-w-0 items-center gap-1.5 px-2">
            <button
              type="button"
              onClick={() => (onBackToOperation ? onBackToOperation() : onOpenAllJobs())}
              className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-ink-2 hover:bg-raised hover:text-ink"
              aria-label="Back"
              title="Back"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    jobSignal.severity === 'blocked'
                      ? 'bg-danger'
                      : jobSignal.severity === 'attention'
                      ? 'bg-warning'
                      : 'bg-success'
                  }`}
                />
                <span className="truncate text-xs font-semibold text-ink">
                  {project.projectNumber} · {(project.siteAddress || project.title || 'Job').split(',')[0].trim()}
                </span>
              </div>
              <span className="block truncate text-[11px] leading-4 text-muted">
                Flashings · Flashing designer
              </span>
            </div>
            <button
              type="button"
              onClick={() => setStagesSheetOpen(true)}
              aria-haspopup="dialog"
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold text-ink-2 hover:bg-raised hover:text-ink"
            >
              <Layers className="h-4 w-4 shrink-0" />
              <span>Stages</span>
            </button>
          </div>
        </header>
      ) : (
      <JobBar
        project={project}
        flowSteps={jobFlow.steps}
        severity={jobSignal.severity}
        nextActionLabel={jobSignal.nextAction.label}
        contractValueNZD={stats.contractTotalNZD || jobSignal.contractValueNZD || project.contractValueNZD || 0}
        pendingApprovalsCount={pendingApprovalsCount}
        assignedLabel={currentAssignment.label}
        canAssign={canAssignJob}
        onOpenAssign={() => setAssignOpen(true)}
        onBack={() => (onBackToOperation ? onBackToOperation() : onOpenAllJobs())}
        onNextAction={handleNextAction}
        onOpenClientPortal={() => onOpenClientPortal(project.id, stats.activeQuote?.id)}
        onOpenSiteApprovals={onOpenSiteApprovals}
        onOpenLogistics={openLogisticsSheet}
        onOpenLogTime={onOpenLogTime}
        onOpenOneDrive={onOpenOneDrive}
        onSwitchPersona={onSwitchPersona}
      />
      )}

      {/* One flat, permanent stage row owned by the job shell. */}
      {!designerFocus && (
      <nav
        aria-label="Job stages"
        data-testid="job-stage-bar"
        className="shrink-0 border-b border-line bg-surface"
      >
        <div className="grid grid-cols-6 gap-0.5 p-1">
          {JOB_STAGES.map((stage) => {
            const active = activeStage === stage.id;
            return (
              <button
                key={stage.id}
                type="button"
                onClick={() => onSelectStage(stage.id)}
                aria-current={active ? 'step' : undefined}
                title={stage.description}
                className={`min-h-11 min-w-0 cursor-pointer rounded-md border px-0.5 text-center text-[11px] font-semibold leading-tight transition-colors sm:text-xs md:text-[13px] ${
                  active
                    ? 'border-cobalt bg-cobalt-tint text-cobalt'
                    : 'border-transparent text-ink-2 hover:bg-raised hover:text-ink'
                } ${UI_FOCUS_RING}`}
              >
                <span className="block truncate">{stage.toolLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
      )}

      {stagesSheetOpen && (
        <div
          className="fixed inset-0 z-[95] flex items-end justify-center bg-ink/50 sm:items-center sm:p-4"
          onClick={() => setStagesSheetOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Job stages and actions"
            className="max-h-[86dvh] w-full overflow-y-auto rounded-t-2xl border border-line bg-surface pb-[env(safe-area-inset-bottom)] sm:max-w-md sm:rounded-lg sm:pb-0 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-line bg-surface px-4 py-3">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-ink">Stages and job actions</h2>
                <p className="mt-0.5 truncate font-mono text-xs text-muted">
                  {project.projectNumber} · {(project.siteAddress || project.title || 'Job').split(',')[0].trim()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStagesSheetOpen(false)}
                aria-label="Close stages and actions"
                className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-raised hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-4 p-3">
              <section className="space-y-1.5">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted">Stages</h3>
                <div className="grid grid-cols-2 gap-1.5">
                  {JOB_STAGES.map((stage) => {
                    const active = activeStage === stage.id;
                    return (
                      <button
                        key={stage.id}
                        type="button"
                        onClick={() => {
                          setStagesSheetOpen(false);
                          onSelectStage(stage.id);
                        }}
                        aria-current={active ? 'step' : undefined}
                        className={`min-h-11 rounded-lg border px-2 text-left text-xs font-semibold ${
                          active
                            ? 'border-cobalt bg-cobalt-tint text-cobalt'
                            : 'border-line bg-paper text-ink-2 hover:bg-raised hover:text-ink'
                        }`}
                      >
                        {stage.toolLabel}
                      </button>
                    );
                  })}
                </div>
              </section>
              <section className="space-y-1.5">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted">Flashing tools</h3>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'assign', label: 'Assign' },
                      { id: 'designer', label: 'Design' },
                      { id: 'workshop', label: 'Workshop' }
                    ] as const
                  ).map((tool) => (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => {
                        setStagesSheetOpen(false);
                        setFlashingMode(tool.id);
                      }}
                      className={`min-h-11 rounded-lg border px-2 text-xs font-semibold ${
                        flashingMode === tool.id
                          ? 'border-cobalt bg-cobalt-tint text-cobalt'
                          : 'border-line bg-paper text-ink-2 hover:bg-raised hover:text-ink'
                      }`}
                    >
                      {tool.label}
                    </button>
                  ))}
                </div>
              </section>
              <Button
                type="button"
                variant="primary"
                className="w-full min-h-11"
                onClick={() => {
                  setStagesSheetOpen(false);
                  handleNextAction();
                }}
              >
                <span className="truncate">{jobSignal.nextAction.label}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
              </Button>
              <section className="space-y-1.5">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-muted">Job actions</h3>
                <div className="divide-y divide-line rounded-lg border border-line bg-paper">
                  {[
                    { label: 'Back to Ops Field', onClick: onBackToOperation },
                    { label: 'All jobs', onClick: onOpenAllJobs },
                    { label: 'Client portal', onClick: () => onOpenClientPortal(project.id) },
                    {
                      label: `Site approvals${pendingApprovalsCount ? ` (${pendingApprovalsCount})` : ''}`,
                      onClick: onOpenSiteApprovals
                    },
                    { label: 'Logistics and dates', onClick: openLogisticsSheet },
                    ...(canAssignJob
                      ? [{ label: 'Assign job', onClick: () => setAssignOpen(true) }]
                      : []),
                    { label: 'Log site hours', onClick: onOpenLogTime },
                    { label: 'OneDrive sync', onClick: onOpenOneDrive },
                    { label: 'Preview client view', onClick: onSwitchPersona }
                  ].map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => {
                        setStagesSheetOpen(false);
                        item.onClick?.();
                      }}
                      className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left text-xs font-semibold text-ink hover:bg-raised"
                    >
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              </section>
            </div>
          </div>
        </div>
      )}

      {assignOpen && (
        <AssignJobSheet
          project={project}
          teamMembers={teamMembers}
          onAssign={(next) => {
            onUpdateProject({
              ...project,
              assignedProfileId: next.profileId || undefined,
              assignedCrewId: next.crewId || undefined
            });
            void reloadCrews();
          }}
          onClose={() => setAssignOpen(false)}
        />
      )}

      {/* Embedded Workspace: Measure canvas stays persistently mounted via CSS visibility */}
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col relative">
        <div
          aria-hidden={!isMeasureCanvasActive}
          className={
            activeStage === 'measure_model'
              ? 'flex-1 min-h-0 p-0 sm:p-1.5 bg-paper flex flex-col overflow-hidden'
              : 'hidden'
          }
        >
          <ExactRoofingHub
            embedded
            isHostActive={isMeasureCanvasActive}
            project={project}
            projects={projects}
            quotes={quotes}
            activeQuote={stats.activeQuote}
            activeMemberName={activeMemberName}
            onUpdateProject={onUpdateProject}
            onUpdateQuote={onUpdateQuote}
            onPushBomToQuote={(opts) => {
              onPushBomToQuote(opts);
              onSelectStage('quote_proposal');
            }}
            onOpenFlashingOrders={() => {
              setFlashingMode('workshop');
              onSelectStage('flashings');
            }}
            initialIntakeMode={effectiveIntake}
            onClearInitialIntakeMode={() => {
              setMeasureIntakeOverride(null);
              onClearInitialIntakeMode?.();
            }}
            onSaveToProject={onSaveRoofToProject}
          />
        </div>

        {activeStage === 'site_context' && (
          <motion.div
            key="stage-site-context"
            variants={toolSwitchVariants}
            initial={reduced ? false : 'initial'}
            animate="animate"
            className="flex-1 min-h-0 flex flex-col overflow-hidden"
          >
            <SiteContextStage
              project={project}
              onUpdateProject={onUpdateProject}
              onLaunchMeasure={(intake) => {
                setMeasureIntakeOverride(intake ?? null);
                onSelectStage('measure_model');
              }}
            />
          </motion.div>
        )}

        {activeStage === 'flashings' && (
          <motion.div
            key="stage-flashings"
            variants={toolSwitchVariants}
            initial={reduced ? false : 'initial'}
            animate="animate"
            className="flex-1 min-h-0 flex flex-col bg-paper overflow-hidden"
          >
            <FlashingsStreamShell
              compact={designerFocus}
              project={project}
              projects={projects}
              activeMemberName={activeMemberName}
              mode={flashingMode}
              onChangeMode={setFlashingMode}
              selectedFlashingId={selectedFlashingId}
              onSelectFlashingId={setSelectedFlashingId}
              selectedLineId={selectedFlashingLineId}
              onSelectLineId={setSelectedFlashingLineId}
              onUpdateProject={onUpdateProject}
              onSaveToLibrary={onSaveFlashingToLibrary}
              onOpenMeasure={() => onSelectStage('measure_model')}
            />
          </motion.div>
        )}

        {activeStage === 'takeoff_order' && (
          <motion.div
            key="stage-takeoff-order"
            variants={toolSwitchVariants}
            initial={reduced ? false : 'initial'}
            animate="animate"
            className="flex-1 min-h-0 flex flex-col overflow-hidden"
          >
            <TakeoffOrderStage
              project={project}
              activeQuote={stats.activeQuote}
              activeMemberName={activeMemberName}
              onUpdateProject={onUpdateProject}
              onOpenMeasureModel={() => onSelectStage('measure_model')}
              onOpenFlashings={() => onSelectStage('flashings')}
              onPushToQuote={handleQuickPushBomToQuote}
              onOpenQuoteStage={() => onSelectStage('quote_proposal')}
                  />
          </motion.div>
        )}

        {activeStage === 'quote_proposal' && (
          <motion.div
            key="stage-quote-proposal"
            variants={toolSwitchVariants}
            initial={reduced ? false : 'initial'}
            animate="animate"
            className="app-page flex-1 min-h-0 overflow-y-auto overscroll-contain bg-paper text-ink space-y-2.5"
          >
            <div className="bg-paper text-ink">
              <QuoteBuilder
                quotes={quotes}
                leads={leads}
                projects={projects}
                catalogue={catalogue}
                onUpdateQuote={onUpdateQuote}
                onAddQuote={onAddQuote}
                onUpdateProject={onUpdateProject}
                onNavigateToCatalogue={onOpenCatalogue}
                onOpenClientPortalQuote={(quoteId, projId) =>
                  onOpenClientPortal(projId || project.id, quoteId)
                }
                initialQuoteId={selectedQuoteId || stats.activeQuote?.id}
                initialProjectId={project.id}
                        onOpenLiveJobCard={() => onSelectStage('site_install')}
              />
            </div>
          </motion.div>
        )}

        {activeStage === 'site_install' && (
          <motion.div
            key="stage-site-install"
            variants={toolSwitchVariants}
            initial={reduced ? false : 'initial'}
            animate="animate"
            className="app-page flex-1 min-h-0 overflow-y-auto overscroll-contain bg-paper text-ink space-y-2.5"
          >
            {/* Compact Today's Plan + Switcher Bar */}
            <div className="rounded-lg border border-line bg-surface p-3 space-y-2.5">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <SegmentedControl
                  label="Site workspace"
                  size="sm"
                  value={installMode}
                  onChange={(next) => setInstallMode(next as 'progress' | 'field')}
                  options={[
                    {
                      id: 'progress',
                      label: 'Progress & QA',
                      icon: <ClipboardList aria-hidden="true" className="h-3.5 w-3.5" />
                    },
                    {
                      id: 'field',
                      label: 'Field Sheet',
                      icon: <Smartphone aria-hidden="true" className="h-3.5 w-3.5" />
                    }
                  ]}
                />

                {planSavedToast && (
                  <span className="text-xs text-success flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Updated Today&apos;s Plan for portal</span>
                  </span>
                )}
              </div>

              {/* Publish Today's Plan */}
              <form
                onSubmit={handlePublishTodaysPlan}
                className="flex flex-col gap-2 border-t border-line pt-2"
              >
                <Input
                  type="text"
                  value={todayPlanText}
                  onChange={(e) => setTodayPlanText(e.target.value)}
                  placeholder="Today's plan for crew & portal..."
                  aria-label="Today's plan for crew and portal"
                  className="min-w-0 flex-1 text-xs"
                />
                <div className="flex items-center justify-between gap-2">
                  <Checkbox
                    label="Show on Client Portal"
                    checked={sharePlanWithClient}
                    onChange={(e) => setSharePlanWithClient(e.target.checked)}
                    className="shrink-0 text-xs text-ink-2"
                  />
                  <Button type="submit" variant="secondary" size="sm" className="shrink-0">
                    <Send aria-hidden="true" className="h-3.5 w-3.5" />
                    <span>Post Update</span>
                  </Button>
                </div>
              </form>
            </div>

            <div className="text-ink">
              {installMode === 'progress' ? (
                <ProjectProgress
                  projects={projects}
                  quotes={quotes}
                  onUpdateProject={onUpdateProject}
                  onOpenClientPortal={(id) =>
                    onOpenClientPortal(id, stats.activeQuote?.id)
                  }
                  selectedProjectId={project.id}
                  teamMembers={teamMembers}
                  onOpenExactRoofing={(_, opts) => {
                    if (opts?.openAerial) setMeasureIntakeOverride('aerial');
                    onSelectStage('measure_model');
                  }}
                  onOpenQuoteSummary={() => onSelectStage('quote_proposal')}
                  onOpenApprovals={onOpenApprovals}
                />
              ) : (
                <OnsiteJobHub
                  embedded
                  lockJob
                  projects={projects}
                  onUpdateProject={onUpdateProject}
                  initialProjectId={project.id}
                  teamMembers={teamMembers}
                  inspections={inspections}
                  onAddInspection={onAddInspection}
                  onOpenAdvanced={() => setInstallMode('progress')}
                />
              )}
            </div>
          </motion.div>
        )}
      </div>

      <Modal
        open={isLogisticsOpen}
        onClose={() => setIsLogisticsOpen(false)}
        title="Logistics and key dates"
        description={`${project.projectNumber} · ${project.title}`}
        icon={<Truck aria-hidden="true" className="h-4 w-4 text-cobalt" />}
      >
        <form onSubmit={handleSaveLogistics} className="space-y-4">
          <Field label="Delivery method" htmlFor="logistics-delivery-method">
            <Select
              id="logistics-delivery-method"
              value={draftDeliveryMethodId}
              onChange={(e) => {
                const nextId = e.target.value;
                const method = resolveDeliveryMethodById(companySettings, nextId);
                setDraftDeliveryMethodId(nextId);
                if (
                  method?.requiresAccessNote &&
                  !draftSiteAccessNote.trim() &&
                  companySettings.delivery.defaultSiteAccessNote.trim()
                ) {
                  setDraftSiteAccessNote(companySettings.delivery.defaultSiteAccessNote.trim());
                }
              }}
            >
              <option value="">Unassigned</option>
              {enabledDeliveryMethods.map((method) => (
                <option key={method.id} value={method.id}>
                  {method.label}
                  {method.requiresCraneBooking ? ' (Crane)' : ''}
                </option>
              ))}
            </Select>
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field
              label="Roll-form due"
              htmlFor="logistics-rollform-due"
              labelAction={
                draftDeliveryDate ? (
                  <button
                    type="button"
                    onClick={() =>
                      setDraftRollFormDueDate(
                        addBusinessDaysIso(
                          draftDeliveryDate,
                          -Math.max(0, companySettings.rollForming.defaultLeadDays),
                          companySettings.schedule.workingDays
                        )
                      )
                    }
                    className="cursor-pointer text-xs font-semibold text-cobalt hover:underline"
                  >
                    Auto (-{companySettings.rollForming.defaultLeadDays}d)
                  </button>
                ) : undefined
              }
            >
              <Input
                id="logistics-rollform-due"
                type="date"
                value={draftRollFormDueDate}
                onChange={(e) => setDraftRollFormDueDate(e.target.value)}
                className="font-mono tabular-nums"
              />
            </Field>

            <Field label="Delivery date" htmlFor="logistics-delivery-date">
              <Input
                id="logistics-delivery-date"
                type="date"
                value={draftDeliveryDate}
                onChange={(e) => setDraftDeliveryDate(e.target.value)}
                className="font-mono tabular-nums"
              />
            </Field>

            <Field label="Install start" htmlFor="logistics-install-start">
              <Input
                id="logistics-install-start"
                type="date"
                value={draftInstallStartDate}
                onChange={(e) => setDraftInstallStartDate(e.target.value)}
                className="font-mono tabular-nums"
              />
            </Field>
          </div>

          <Field label="Site access / crane note" htmlFor="logistics-site-access">
            <Textarea
              id="logistics-site-access"
              rows={2}
              placeholder="Gate width, crane hardstand, overhead lines, drop zone..."
              value={draftSiteAccessNote}
              onChange={(e) => setDraftSiteAccessNote(e.target.value)}
            />
          </Field>

          <ModalFooter>
            <Button
              variant="secondary"
              onClick={() => setIsLogisticsOpen(false)}
              className="w-full sm:w-auto"
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" className="w-full sm:w-auto">
              Save logistics
            </Button>
          </ModalFooter>
        </form>
      </Modal>
    </div>
  );
};
