import React, { useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Compass,
  FileUp,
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
import { StageRail } from './StageRail';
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
import { useCompanySettings } from '../hooks/useCompanySettings';
import {
  addBusinessDaysIso,
  getEnabledDeliveryMethods,
  resolveDeliveryMethodById
} from '../lib/companySettings';
import { getPressableProps, recomputeSettleVariants, toolSwitchVariants } from '../ui/motion';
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
  onAddQuote: (newQuote: Quote) => void;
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

  const handlePrimaryCta = () => {
    if (activeStage === 'site_context') {
      onSelectStage('measure_model');
      return;
    }
    if (activeStage === 'takeoff_order') {
      handleQuickPushBomToQuote();
      return;
    }
    if (activeStage === 'quote_proposal' || activeStage === 'site_install') {
      onOpenClientPortal(project.id, stats.activeQuote?.id);
    }
  };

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

  const isMeasureCanvasActive = isShellActive && activeStage === 'measure_model';
  const totalConflicts =
    jobSignal.geometryConflictCount + jobSignal.flashingConflictCount;
  const severityColors =
    jobSignal.severity === 'blocked'
      ? { dot: 'bg-rose-500', text: 'text-rose-300', border: 'border-rose-500/35' }
      : jobSignal.severity === 'attention'
      ? { dot: 'bg-amber-400', text: 'text-amber-300', border: BENCH_BORDERS.subtle }
      : { dot: 'bg-emerald-400', text: 'text-emerald-300', border: BENCH_BORDERS.subtle };

  const handleOpenStreamMode = (
    mode:
      | 'measure'
      | 'aerial'
      | 'plan_triage'
      | 'flashings'
      | 'order'
      | 'quote'
      | 'site'
      | 'brief'
  ) => {
    if (mode === 'aerial') {
      setMeasureIntakeOverride('aerial');
      onSelectStage('measure_model');
      return;
    }
    if (mode === 'plan_triage') {
      setMeasureIntakeOverride('plan_triage');
      onSelectStage('measure_model');
      return;
    }
    if (mode === 'measure') {
      setMeasureIntakeOverride(null);
      onSelectStage('measure_model');
      return;
    }
    if (mode === 'flashings') onSelectStage('flashings');
    else if (mode === 'order') onSelectStage('takeoff_order');
    else if (mode === 'quote') onSelectStage('quote_proposal');
    else if (mode === 'site') onSelectStage('site_install');
    else if (mode === 'brief') onSelectStage('site_context');
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 h-full bg-[var(--bench-canvas)] overflow-hidden">
      <StageRail
        project={project}
        projects={projects}
        quotes={quotes}
        activeStage={activeStage}
        stats={stats}
        jobSignal={jobSignal}
        recentProjectIds={recentProjectIds}
        jobPickerOpenSignal={jobPickerOpenSignal}
        onSelectStage={onSelectStage}
        onSelectJob={onSelectJob}
        onBackToOperation={onBackToOperation}
        onQuickNewJob={onQuickNewJob}
        onPrimaryCta={handlePrimaryCta}
        onOpenCommandPalette={onOpenCommandPalette}
        onOpenClientPortal={() =>
          onOpenClientPortal(project.id, stats.activeQuote?.id)
        }
        onOpenAllJobs={onOpenAllJobs}
        onOpenSettings={onOpenSettings}
        onOpenAccount={onOpenAccount}
        onOpenLogTime={onOpenLogTime}
        onOpenOneDrive={onOpenOneDrive}
        onOpenSiteApprovals={onOpenSiteApprovals}
        onSwitchPersona={onSwitchPersona}
        pendingApprovalsCount={pendingApprovalsCount}
      />

      {/* Level 1 Signal Strip + Continuous Stream Mode Slots */}
      <motion.div
        key={`${project.id}-${jobSignal.severity}-${totalConflicts}-${jobSignal.completenessBlockerCount}-${jobSignal.nextAction.code}`}
        variants={recomputeSettleVariants}
        initial={reduced ? false : 'initial'}
        animate="settled"
        className={`${BENCH_SURFACES.chrome} border-b ${severityColors.border} px-2 sm:px-3.5 py-1.5 flex flex-wrap items-center justify-between gap-2 shrink-0 select-none`}
      >
        {/* Live Deterministic Signal Readout + Primary Next Action */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold shrink-0">
            <span
              aria-hidden="true"
              className={`w-2 h-2 rounded-[2px] ${severityColors.dot}`}
            />
            <span className={severityColors.text}>{jobSignal.severityLabel}</span>
          </span>

          <div className={`flex flex-wrap items-center gap-x-1.5 text-xs ${BENCH_TEXT.secondary} ${BENCH_TEXT.numeric}`}>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className={totalConflicts > 0 ? 'text-rose-300 font-semibold' : BENCH_TEXT.muted}>
              {totalConflicts} conflict{totalConflicts === 1 ? '' : 's'}
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span
              className={
                jobSignal.completenessBlockerCount > 0
                  ? 'text-amber-300 font-semibold'
                  : BENCH_TEXT.muted
              }
            >
              {jobSignal.completenessBlockerCount} blocker
              {jobSignal.completenessBlockerCount === 1 ? '' : 's'}
            </span>
            {jobSignal.quoteStatus && jobSignal.quoteStatus !== 'none' && (
              <>
                <span aria-hidden="true" className="text-slate-600 hidden sm:inline">·</span>
                <span className="hidden sm:inline font-sans text-slate-300">
                  Quote: {jobSignal.quoteStatus.replace(/_/g, ' ')}
                </span>
              </>
            )}
            {jobSignal.deliveryLabel ? (
              <>
                <span aria-hidden="true" className="text-slate-600 hidden sm:inline">·</span>
                <span
                  className={`hidden sm:inline font-sans ${
                    jobSignal.logisticsFlags.missingSiteAccessNote
                      ? 'text-amber-300'
                      : jobSignal.logisticsFlags.requiresCrane
                      ? 'text-sky-300'
                      : 'text-slate-300'
                  }`}
                >
                  {jobSignal.deliveryLabel}
                  {jobSignal.logisticsFlags.missingSiteAccessNote ? ' (no access note)' : ''}
                </span>
              </>
            ) : jobSignal.logisticsFlags.missingDeliveryMethod ? (
              <>
                <span aria-hidden="true" className="text-slate-600 hidden sm:inline">·</span>
                <span className="hidden sm:inline font-sans text-amber-300">
                  Delivery unset
                </span>
              </>
            ) : null}
            {jobSignal.timeSummaryLabel ? (
              <>
                <span aria-hidden="true" className="text-slate-600 hidden md:inline">·</span>
                <span
                  className={`hidden md:inline ${
                    jobSignal.timeSeverity === 'overdue'
                      ? 'text-rose-300 font-semibold'
                      : jobSignal.timeSeverity === 'due_soon'
                      ? 'text-sky-300'
                      : 'text-emerald-300'
                  }`}
                >
                  {jobSignal.timeSummaryLabel}
                </span>
              </>
            ) : jobSignal.scheduleLabel ? (
              <>
                <span aria-hidden="true" className="text-slate-600 hidden md:inline">·</span>
                <span className="hidden md:inline font-sans text-emerald-300">
                  {jobSignal.scheduleLabel}
                </span>
              </>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => {
              if (
                jobSignal.nextAction.code === 'set_delivery' ||
                jobSignal.nextAction.code === 'schedule_install'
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
            }}
            className={`min-h-[44px] sm:min-h-0 sm:h-7 px-2.5 rounded-md border ${
              jobSignal.severity === 'blocked'
                ? 'bg-rose-600/20 border-rose-500/50 text-rose-200 hover:bg-rose-600/30'
                : 'bg-sky-600/20 border-sky-500/45 text-sky-200 hover:bg-sky-600/30'
            } text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors shrink-0 ${BENCH_FOCUS_RING}`}
          >
            <span>{jobSignal.nextAction.label}</span>
            <ArrowRight className="w-3 h-3 shrink-0" />
          </button>

          <button
            type="button"
            onClick={openLogisticsSheet}
            title="Edit delivery method, roll-form due date & site dates"
            className={`min-h-[44px] sm:min-h-0 sm:h-7 px-2 rounded-md border ${BENCH_SURFACES.surface} ${
              jobSignal.logisticsFlags.missingDeliveryMethod ||
              jobSignal.logisticsFlags.missingSiteAccessNote
                ? 'border-amber-500/45 text-amber-200'
                : `${BENCH_BORDERS.hairline} ${BENCH_TEXT.secondary}`
            } hover:text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors shrink-0 ${BENCH_FOCUS_RING}`}
          >
            <Truck className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden xl:inline">Logistics</span>
          </button>
        </div>

        {/* Stream Mode Bar (Desktop full strip; Mobile keeps Aerial + Plan 1-tap alongside bottom rail) */}
        <div className="flex items-center gap-1 overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => handleOpenStreamMode('measure')}
            className={`hidden sm:inline-flex h-7 px-2.5 rounded-md text-xs font-medium items-center cursor-pointer border transition-colors ${BENCH_FOCUS_RING} ${
              activeStage === 'measure_model'
                ? `bg-sky-600/20 ${BENCH_BORDERS.active} text-white`
                : `${BENCH_SURFACES.surface} ${BENCH_BORDERS.hairline} ${BENCH_TEXT.secondary} hover:text-white`
            }`}
          >
            Measure
          </button>
          <button
            type="button"
            onClick={() => handleOpenStreamMode('aerial')}
            className={`min-h-[44px] sm:min-h-0 sm:h-7 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer border transition-colors ${BENCH_SURFACES.surface} ${BENCH_BORDERS.hairline} text-cyan-200 hover:text-white hover:border-cyan-400/50 ${BENCH_FOCUS_RING}`}
          >
            <Compass className="w-3.5 h-3.5 shrink-0" />
            <span>Aerial</span>
          </button>
          <button
            type="button"
            onClick={() => handleOpenStreamMode('plan_triage')}
            className={`min-h-[44px] sm:min-h-0 sm:h-7 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1 cursor-pointer border transition-colors ${BENCH_SURFACES.surface} ${BENCH_BORDERS.hairline} text-sky-200 hover:text-white hover:border-sky-400/50 ${BENCH_FOCUS_RING}`}
          >
            <FileUp className="w-3.5 h-3.5 shrink-0" />
            <span>Plan</span>
          </button>
          <button
            type="button"
            onClick={() => handleOpenStreamMode('flashings')}
            className={`hidden sm:inline-flex h-7 px-2.5 rounded-md text-xs font-medium items-center cursor-pointer border transition-colors ${BENCH_FOCUS_RING} ${
              activeStage === 'flashings'
                ? `bg-sky-600/20 ${BENCH_BORDERS.active} text-white`
                : `${BENCH_SURFACES.surface} ${BENCH_BORDERS.hairline} ${BENCH_TEXT.secondary} hover:text-white`
            }`}
          >
            Flashings
          </button>
          <button
            type="button"
            onClick={() => handleOpenStreamMode('order')}
            className={`hidden sm:inline-flex h-7 px-2.5 rounded-md text-xs font-medium items-center cursor-pointer border transition-colors ${BENCH_FOCUS_RING} ${
              activeStage === 'takeoff_order'
                ? `bg-sky-600/20 ${BENCH_BORDERS.active} text-white`
                : `${BENCH_SURFACES.surface} ${BENCH_BORDERS.hairline} ${BENCH_TEXT.secondary} hover:text-white`
            }`}
          >
            Order
          </button>
          <button
            type="button"
            onClick={() => handleOpenStreamMode('quote')}
            className={`hidden sm:inline-flex h-7 px-2.5 rounded-md text-xs font-medium items-center cursor-pointer border transition-colors ${BENCH_FOCUS_RING} ${
              activeStage === 'quote_proposal'
                ? `bg-sky-600/20 ${BENCH_BORDERS.active} text-white`
                : `${BENCH_SURFACES.surface} ${BENCH_BORDERS.hairline} ${BENCH_TEXT.secondary} hover:text-white`
            }`}
          >
            Quote
          </button>
          <button
            type="button"
            onClick={() => handleOpenStreamMode('site')}
            className={`hidden sm:inline-flex h-7 px-2.5 rounded-md text-xs font-medium items-center cursor-pointer border transition-colors ${BENCH_FOCUS_RING} ${
              activeStage === 'site_install'
                ? `bg-sky-600/20 ${BENCH_BORDERS.active} text-white`
                : `${BENCH_SURFACES.surface} ${BENCH_BORDERS.hairline} ${BENCH_TEXT.secondary} hover:text-white`
            }`}
          >
            Site
          </button>
          <button
            type="button"
            onClick={() => handleOpenStreamMode('brief')}
            className={`hidden lg:inline-flex h-7 px-2.5 rounded-md text-xs font-medium items-center cursor-pointer border transition-colors ${BENCH_FOCUS_RING} ${
              activeStage === 'site_context'
                ? `bg-sky-600/20 ${BENCH_BORDERS.active} text-white`
                : `${BENCH_SURFACES.surface} ${BENCH_BORDERS.hairline} ${BENCH_TEXT.secondary} hover:text-white`
            }`}
          >
            Brief
          </button>
        </div>
      </motion.div>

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
            />
          </motion.div>
        )}

        {activeStage === 'quote_proposal' && (
          <motion.div
            key="stage-quote-proposal"
            variants={toolSwitchVariants}
            initial={reduced ? false : 'initial'}
            animate="animate"
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain bg-[var(--bench-canvas)] text-slate-100 p-2.5 sm:p-4 space-y-2.5"
          >
            <div className={`max-w-7xl mx-auto ${BENCH_SURFACES.chrome} border ${BENCH_BORDERS.hairline} rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs`}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                <span className="font-semibold text-white">Quote Stream</span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className={`${BENCH_TEXT.numeric} ${BENCH_TEXT.secondary}`}>
                  {jobSignal.areaM2}m²
                </span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className={`${BENCH_TEXT.secondary} truncate`}>{project.profile}</span>
                {jobSignal.deliveryLabel && (
                  <>
                    <span aria-hidden="true" className="text-slate-600 hidden sm:inline">·</span>
                    <span className="hidden sm:inline text-sky-300">{jobSignal.deliveryLabel}</span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onSelectStage('measure_model')}
                  className={`min-h-[36px] sm:min-h-[28px] px-2.5 rounded-lg ${BENCH_SURFACES.surface} hover:bg-slate-800 border ${BENCH_BORDERS.hairline} ${BENCH_TEXT.secondary} hover:text-white font-medium cursor-pointer`}
                >
                  Measure
                </button>
                <button
                  type="button"
                  onClick={() => onSelectStage('takeoff_order')}
                  className={`min-h-[36px] sm:min-h-[28px] px-2.5 rounded-lg ${BENCH_SURFACES.surface} hover:bg-slate-800 border ${BENCH_BORDERS.hairline} ${BENCH_TEXT.secondary} hover:text-white font-medium cursor-pointer`}
                >
                  Order
                </button>
              </div>
            </div>

            <div className="max-w-7xl mx-auto bg-slate-50 text-slate-900 rounded-xl p-2.5 sm:p-5">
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
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain bg-[var(--bench-canvas)] text-slate-100 p-2.5 sm:p-4 space-y-3"
          >
            {/* Compact Today's Plan + Switcher Bar */}
            <div className="max-w-7xl mx-auto bg-[var(--bench-surface)] border border-[color:var(--bench-border)] rounded-xl p-3 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="grid grid-cols-2 sm:flex sm:items-center gap-1.5">
                  <motion.button
                    type="button"
                    {...getPressableProps(reduced)}
                    onClick={() => setInstallMode('progress')}
                    className={`min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      installMode === 'progress'
                        ? 'bg-sky-600 text-white'
                        : 'bg-[var(--bench-input)] text-slate-300 hover:text-white border border-[color:var(--bench-border)]'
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
                        ? 'bg-sky-600 text-white'
                        : 'bg-[var(--bench-input)] text-slate-300 hover:text-white border border-[color:var(--bench-border)]'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Field Sheet</span>
                  </motion.button>
                </div>

                {planSavedToast && (
                  <span className="text-xs text-emerald-400 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Updated Today&apos;s Plan for portal</span>
                  </span>
                )}
              </div>

              {/* Publish Today's Plan */}
              <form
                onSubmit={handlePublishTodaysPlan}
                className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-[color:var(--bench-border)]"
              >
                <input
                  type="text"
                  value={todayPlanText}
                  onChange={(e) => setTodayPlanText(e.target.value)}
                  placeholder="Today's plan for crew & portal..."
                  className="flex-1 min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-lg bg-[var(--bench-input)] border border-[color:var(--bench-border)] text-xs text-slate-100 placeholder-slate-400 focus:outline-none focus:border-sky-500"
                />
                <label className="flex items-center gap-2 text-xs text-slate-200 px-2 min-h-[44px] sm:min-h-0 sm:h-9 shrink-0 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sharePlanWithClient}
                    onChange={(e) => setSharePlanWithClient(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-600 bg-[var(--bench-input)]"
                  />
                  <span>Show on Client Portal</span>
                </label>
                <motion.button
                  type="submit"
                  {...getPressableProps(reduced)}
                  className="min-h-[44px] sm:min-h-0 sm:h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Post Update</span>
                </motion.button>
              </form>
            </div>

            <div className="max-w-7xl mx-auto bg-slate-50 text-slate-900 rounded-xl p-2.5 sm:p-5">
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
                        className="text-[10px] text-sky-300 hover:text-white cursor-pointer"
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
