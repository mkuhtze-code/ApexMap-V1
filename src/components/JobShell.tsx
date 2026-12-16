import React, { useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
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
  JobStageId
} from '../utils/jobStages';
import { JobBar } from './JobBar';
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
import { BENCH_BORDERS, BENCH_FOCUS_RING, BENCH_SURFACES, BENCH_TEXT } from '../ui/tokens';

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
  onOpenSettings?: () => void;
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
  onOpenSettings,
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
  onSwitchPersona
}) => {
  const reduced = useReducedMotion();
  const { supabaseUser, isLocalFallbackMode, activeRole, authorityOverrides } = useAuth();
  const hasSupabaseSession = Boolean(supabaseUser && !isLocalFallbackMode);
  const { crews, reload: reloadCrews } = useCrews();
  const [directory, setDirectory] = useState<DirectoryPerson[]>([]);
  const [assignOpen, setAssignOpen] = useState(false);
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
    <div className="flex-1 flex flex-col min-w-0 min-h-0 h-full bg-[var(--bench-canvas)] overflow-hidden">
      <JobBar
        project={project}
        flowSteps={jobFlow.steps}
        severity={jobSignal.severity}
        nextActionLabel={jobSignal.nextAction.label}
        contractValueNZD={stats.contractTotalNZD}
        pendingApprovalsCount={pendingApprovalsCount}
        assignedLabel={currentAssignment.label}
        canAssign={canAssignJob}
        onOpenAssign={() => setAssignOpen(true)}
        onBack={() => (onBackToOperation ? onBackToOperation() : onOpenAllJobs())}
        onNextAction={handleNextAction}
        onSearch={onOpenCommandPalette}
        onOpenClientPortal={() => onOpenClientPortal(project.id, stats.activeQuote?.id)}
        onOpenSiteApprovals={onOpenSiteApprovals}
        onOpenLogistics={openLogisticsSheet}
        onOpenLogTime={onOpenLogTime}
        onOpenOneDrive={onOpenOneDrive}
        onOpenAllJobs={onOpenAllJobs}
        onOpenSettings={onOpenSettings}
        onSwitchPersona={onSwitchPersona}
      />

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
              ? 'flex-1 min-h-0 p-0 sm:p-1.5 bg-[var(--bench-canvas)] flex flex-col overflow-hidden'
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
            className="flex-1 min-h-0 flex flex-col bg-[var(--bench-canvas)] overflow-hidden"
          >
            <FlashingsStreamShell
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
              onOpenSettings={onOpenSettings}
            />
          </motion.div>
        )}

        {activeStage === 'quote_proposal' && (
          <motion.div
            key="stage-quote-proposal"
            variants={toolSwitchVariants}
            initial={reduced ? false : 'initial'}
            animate="animate"
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain bg-paper text-ink p-2.5 sm:p-4 space-y-2.5"
          >
            <div className="max-w-7xl mx-auto bg-surface border border-line rounded-md px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                <span className="font-semibold text-ink">Quote</span>
                <span aria-hidden="true" className="text-muted">·</span>
                <span className="font-mono tabular-nums text-ink-2">
                  {jobSignal.areaM2} m²
                </span>
                <span aria-hidden="true" className="text-muted">·</span>
                <span className="text-ink-2 truncate">{project.profile}</span>
                {jobSignal.deliveryLabel && (
                  <>
                    <span aria-hidden="true" className="text-muted hidden sm:inline">·</span>
                    <span className="hidden sm:inline text-cobalt">{jobSignal.deliveryLabel}</span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onSelectStage('measure_model')}
                  className={`min-h-[44px] sm:min-h-[28px] px-3 rounded-md bg-raised hover:bg-sunken border border-line text-ink-2 font-medium cursor-pointer`}
                >
                  Measure
                </button>
                <button
                  type="button"
                  onClick={() => onSelectStage('takeoff_order')}
                  className={`min-h-[44px] sm:min-h-[28px] px-3 rounded-md bg-raised hover:bg-sunken border border-line text-ink-2 font-medium cursor-pointer`}
                >
                  Order
                </button>
              </div>
            </div>

            <div className="max-w-7xl mx-auto bg-paper text-ink rounded-md p-2.5 sm:p-5">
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
                onOpenSettings={onOpenSettings}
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
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain bg-paper text-ink p-2.5 sm:p-4 space-y-2.5"
          >
            {/* Compact Today's Plan + Switcher Bar */}
            <div className="max-w-7xl mx-auto bg-surface border border-line rounded-lg p-3 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="grid grid-cols-2 sm:flex sm:items-center gap-1.5">
                  <motion.button
                    type="button"
                    {...getPressableProps(reduced)}
                    onClick={() => setInstallMode('progress')}
                    className={`min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      installMode === 'progress'
                        ? 'bg-cobalt text-white'
                        : 'bg-raised text-ink-2 hover:text-ink border border-line'
                    }`}
                  >
                    <ClipboardList className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Progress &amp; QA</span>
                  </motion.button>
                  <motion.button
                    type="button"
                    {...getPressableProps(reduced)}
                    onClick={() => setInstallMode('field')}
                    className={`min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      installMode === 'field'
                        ? 'bg-cobalt text-white'
                        : 'bg-raised text-ink-2 hover:text-ink border border-line'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Field Sheet</span>
                  </motion.button>
                </div>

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
                className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-line"
              >
                <input
                  type="text"
                  value={todayPlanText}
                  onChange={(e) => setTodayPlanText(e.target.value)}
                  placeholder="Today's plan for crew & portal..."
                  className="flex-1 min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-md bg-raised border border-line text-xs text-ink placeholder:text-muted focus:outline-none focus:border-cobalt"
                />
                <label className="flex items-center gap-2 text-xs text-ink-2 px-2 min-h-[44px] sm:min-h-0 sm:h-9 shrink-0 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sharePlanWithClient}
                    onChange={(e) => setSharePlanWithClient(e.target.checked)}
                    className="w-4 h-4 rounded border-line-strong bg-surface accent-cobalt"
                  />
                  <span>Show on Client Portal</span>
                </label>
                <motion.button
                  type="submit"
                  {...getPressableProps(reduced)}
                  className="min-h-[44px] sm:min-h-0 sm:h-9 px-3.5 rounded-md bg-cobalt hover:bg-cobalt-hover text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Post Update</span>
                </motion.button>
              </form>
            </div>

            <div
              className={
                installMode === 'progress'
                  ? 'max-w-7xl mx-auto text-ink'
                  : 'max-w-7xl mx-auto bg-slate-50 text-slate-900 rounded-xl p-2.5 sm:p-5'
              }
            >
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

      {/* LOGISTICS & KEY CHECKPOINTS SHEET */}
      {isLogisticsOpen && (
        <div
          className="fixed inset-0 bg-slate-950/75 z-50 flex items-center justify-center p-3 sm:p-4"
          onClick={() => setIsLogisticsOpen(false)}
        >
          <form
            onSubmit={handleSaveLogistics}
            onClick={(e) => e.stopPropagation()}
            className={`${BENCH_SURFACES.elevated} rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl border ${BENCH_BORDERS.hairline} text-slate-100`}
          >
            <div className={`flex items-center justify-between border-b ${BENCH_BORDERS.subtle} pb-3`}>
              <div className="flex items-center gap-2">
                <Truck className="w-4 h-4 text-sky-400" />
                <div>
                  <h3 className="text-sm font-semibold text-white">Logistics &amp; Key Dates</h3>
                  <p className={`text-[11px] ${BENCH_TEXT.muted}`}>
                    {project.projectNumber} · {project.title}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsLogisticsOpen(false)}
                aria-label="Close modal"
                className={`min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] rounded-lg ${BENCH_SURFACES.surface} border ${BENCH_BORDERS.hairline} flex items-center justify-center ${BENCH_TEXT.secondary} hover:text-white cursor-pointer`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className={`text-[11px] font-semibold ${BENCH_TEXT.secondary} uppercase block mb-1`}>
                  Delivery Method
                </label>
                <select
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
                  className={`w-full min-h-[44px] sm:min-h-[36px] ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg px-2.5 text-white focus:outline-none focus:border-sky-500`}
                >
                  <option value="">Unassigned</option>
                  {enabledDeliveryMethods.map((method) => (
                    <option key={method.id} value={method.id}>
                      {method.label}
                      {method.requiresCraneBooking ? ' (Crane)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <label className={`text-[11px] font-semibold ${BENCH_TEXT.secondary} uppercase`}>
                      Roll-form Due
                    </label>
                    {draftDeliveryDate && (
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
                        className="text-[11px] text-sky-300 hover:text-white cursor-pointer"
                      >
                        Auto (-{companySettings.rollForming.defaultLeadDays}d)
                      </button>
                    )}
                  </div>
                  <input
                    type="date"
                    value={draftRollFormDueDate}
                    onChange={(e) => setDraftRollFormDueDate(e.target.value)}
                    className={`w-full min-h-[44px] sm:min-h-[36px] ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg px-2 ${BENCH_TEXT.numeric} text-white focus:outline-none focus:border-sky-500`}
                  />
                </div>

                <div>
                  <label className={`text-[11px] font-semibold ${BENCH_TEXT.secondary} uppercase block mb-1`}>
                    Delivery Date
                  </label>
                  <input
                    type="date"
                    value={draftDeliveryDate}
                    onChange={(e) => setDraftDeliveryDate(e.target.value)}
                    className={`w-full min-h-[44px] sm:min-h-[36px] ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg px-2 ${BENCH_TEXT.numeric} text-white focus:outline-none focus:border-sky-500`}
                  />
                </div>

                <div>
                  <label className={`text-[11px] font-semibold ${BENCH_TEXT.secondary} uppercase block mb-1`}>
                    Install Start
                  </label>
                  <input
                    type="date"
                    value={draftInstallStartDate}
                    onChange={(e) => setDraftInstallStartDate(e.target.value)}
                    className={`w-full min-h-[44px] sm:min-h-[36px] ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg px-2 ${BENCH_TEXT.numeric} text-white focus:outline-none focus:border-sky-500`}
                  />
                </div>
              </div>

              <div>
                <label className={`text-[11px] font-semibold ${BENCH_TEXT.secondary} uppercase block mb-1`}>
                  Site Access / Crane Note
                </label>
                <textarea
                  rows={2}
                  placeholder="Gate width, crane hardstand, overhead lines, drop zone..."
                  value={draftSiteAccessNote}
                  onChange={(e) => setDraftSiteAccessNote(e.target.value)}
                  className={`w-full ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg p-2.5 text-white placeholder-slate-500 focus:outline-none focus:border-sky-500`}
                />
              </div>
            </div>

            <div className={`flex justify-end gap-2 pt-2 border-t ${BENCH_BORDERS.subtle}`}>
              <button
                type="button"
                onClick={() => setIsLogisticsOpen(false)}
                className={`min-h-[44px] sm:min-h-[34px] px-3 rounded-lg border ${BENCH_BORDERS.hairline} ${BENCH_TEXT.secondary} hover:text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer`}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`min-h-[44px] sm:min-h-[34px] px-4 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer ${BENCH_FOCUS_RING}`}
              >
                Save Logistics
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
